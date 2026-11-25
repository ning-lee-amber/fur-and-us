import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { clearChallengeCookie, takeChallenge } from '../../../lib/challenge.js';
import { createSession } from '../../../lib/session.js';
import { b64urlToBytes, error, json, now, readJson, sameOrigin, siteOrigin } from '../../../lib/util.js';

// Step 2 of Face ID login: check the signed challenge, then start a session.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const origin = siteOrigin(request, env);
  const clear = { 'set-cookie': clearChallengeCookie() };

  const body = await readJson(request);
  if (!body || typeof body.id !== 'string') return error('資料格式不正確', 400, clear);

  const challenge = await takeChallenge(env, request, 'login');
  if (!challenge) return error('登入逾時，請再試一次', 400, clear);

  const cred = await env.DB.prepare(
    `SELECT c.id, c.public_key, c.counter, c.transports, c.user_id, u.webauthn_user_id
       FROM credentials c JOIN users u ON u.id = c.user_id
      WHERE c.id = ?`
  )
    .bind(body.id)
    .first();
  if (!cred) return error('這個 Face ID 金鑰還沒有註冊，請先到設定頁建立', 401, clear);

  const userHandle = body.response?.userHandle;
  if (userHandle && userHandle !== cred.webauthn_user_id) return error('Face ID 金鑰不符', 401, clear);

  let result;
  try {
    result = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: env.RP_ID,
      requireUserVerification: true,
      credential: {
        id: cred.id,
        publicKey: b64urlToBytes(cred.public_key),
        counter: cred.counter,
        transports: cred.transports ? JSON.parse(cred.transports) : undefined,
      },
    });
  } catch (e) {
    console.error('login verify failed', e);
    return error('Face ID 驗證失敗', 401, clear);
  }
  if (!result.verified) return error('Face ID 驗證失敗', 401, clear);

  await env.DB.prepare('UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?')
    .bind(result.authenticationInfo.newCounter, now(), cred.id)
    .run();

  const sessionCookie = await createSession(env, cred.user_id, request);
  return json({ ok: true }, 200, { 'set-cookie': [clearChallengeCookie(), sessionCookie] });
}
