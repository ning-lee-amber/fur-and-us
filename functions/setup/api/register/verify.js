import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { getAccessIdentity } from '../../../../lib/access.js';
import { clearChallengeCookie, takeChallenge } from '../../../../lib/challenge.js';
import { createSession } from '../../../../lib/session.js';
import { bytesToB64url, error, json, now, readJson, sameOrigin, siteOrigin } from '../../../../lib/util.js';

// Step 2 of creating a Face ID passkey: verify it and save its public key.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const origin = siteOrigin(request, env);
  const clear = { 'set-cookie': clearChallengeCookie() };

  const id = await getAccessIdentity(request, env);
  if (!id) return error('請先用 Google 登入', 401, clear);
  if (!id.allowed) return error('這個 Google 帳號沒有使用權限', 403, clear);

  const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(id.email).first();
  const challenge = await takeChallenge(env, request, 'register');
  if (!user || !challenge || challenge.user_id !== user.id) return error('設定逾時，請再試一次', 400, clear);

  const body = await readJson(request);
  if (!body) return error('資料格式不正確', 400, clear);

  let result;
  try {
    result = await verifyRegistrationResponse({
      response: body,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: env.RP_ID,
      requireUserVerification: true,
    });
  } catch (e) {
    console.error('register verify failed', e);
    return error('Face ID 設定失敗', 400, clear);
  }
  if (!result.verified) return error('Face ID 設定失敗', 400, clear);

  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
  await env.DB.prepare(
    `INSERT INTO credentials (id, user_id, public_key, counter, transports, device_type, backed_up, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      credential.id,
      user.id,
      bytesToB64url(credential.publicKey),
      credential.counter,
      credential.transports ? JSON.stringify(credential.transports) : null,
      credentialDeviceType,
      credentialBackedUp ? 1 : 0,
      now()
    )
    .run();

  // Also log in this browser, so Safari can be used right away.
  const sessionCookie = await createSession(env, user.id, request);
  return json({ ok: true }, 200, { 'set-cookie': [clearChallengeCookie(), sessionCookie] });
}
