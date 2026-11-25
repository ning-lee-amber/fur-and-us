import { generateRegistrationOptions } from '@simplewebauthn/server';
import { getAccessIdentity } from '../../../../lib/access.js';
import { saveChallenge } from '../../../../lib/challenge.js';
import { b64urlToBytes, error, json, now, randomToken, readJson, sameOrigin, siteOrigin } from '../../../../lib/util.js';

// Step 1 of creating a Face ID passkey. Only reachable after Google login through Cloudflare Access.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  siteOrigin(request, env);

  const id = await getAccessIdentity(request, env);
  if (!id) return error('請先用 Google 登入', 401);
  if (!id.allowed) return error('這個 Google 帳號沒有使用權限', 403);

  const body = (await readJson(request)) || {};
  const requested = typeof body.name === 'string' ? body.name.trim().slice(0, 20) : '';

  let user = await env.DB.prepare('SELECT id, name, webauthn_user_id FROM users WHERE email = ?').bind(id.email).first();
  if (!user) {
    const name = requested || id.email.split('@')[0];
    user = await env.DB.prepare(
      'INSERT INTO users (email, name, webauthn_user_id, created_at) VALUES (?, ?, ?, ?) RETURNING id, name, webauthn_user_id'
    )
      .bind(id.email, name, randomToken(16), now())
      .first();
  } else if (requested && requested !== user.name) {
    await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(requested, user.id).run();
    user.name = requested;
  }

  const existing = await env.DB.prepare('SELECT id, transports FROM credentials WHERE user_id = ?').bind(user.id).all();

  const options = await generateRegistrationOptions({
    rpName: env.RP_NAME,
    rpID: env.RP_ID,
    userName: id.email,
    userDisplayName: user.name,
    userID: b64urlToBytes(user.webauthn_user_id),
    attestationType: 'none',
    excludeCredentials: existing.results.map((c) => ({
      id: c.id,
      transports: c.transports ? JSON.parse(c.transports) : undefined,
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });

  const setCookie = await saveChallenge(env, options.challenge, 'register', user.id);
  return json(options, 200, { 'set-cookie': setCookie });
}
