import { getAccessIdentity } from '../../lib/access.js';
import { createSession } from '../../lib/session.js';
import { now, randomToken } from '../../lib/util.js';

// Google login for phones that cannot use Face ID passkeys (for example when passkeys go to a company app).
// It sits under /setup, so Cloudflare Access has already required Google login and the allowed-email policy.
// It grants nothing beyond what /setup already allows: anyone who can reach it could register a passkey anyway.
const page = (title, body, status) =>
  new Response(
    `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/css/style.css"></head><body><main class="wrap"><section class="card"><h2>${title}</h2><p>${body}</p><p><a href="/">回Habits Together 首頁</a></p></section></main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
  );

export async function onRequestGet({ request, env }) {
  const id = await getAccessIdentity(request, env);
  if (!id) return page('需要 Google 登入', '請重新整理頁面，再用 Google 登入一次。', 401);
  if (!id.allowed) return page('沒有使用權限', '這個 Google 帳號不在允許名單裡。', 403);

  let user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(id.email).first();
  if (!user) {
    user = await env.DB.prepare(
      'INSERT INTO users (email, name, webauthn_user_id, created_at) VALUES (?, ?, ?, ?) RETURNING id'
    )
      .bind(id.email, id.email.split('@')[0], randomToken(16), now())
      .first();
  }

  const sessionCookie = await createSession(env, user.id, request);
  return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': sessionCookie, 'cache-control': 'no-store' } });
}
