import { getAccessIdentity } from '../../../lib/access.js';
import { clearSessionCookie, deleteAllSessions } from '../../../lib/session.js';
import { error, json, sameOrigin } from '../../../lib/util.js';

// Recovery: after Google login, log this person out everywhere (for a lost phone).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const id = await getAccessIdentity(request, env);
  if (!id) return error('請先用 Google 登入', 401);
  if (!id.allowed) return error('這個 Google 帳號沒有使用權限', 403);

  const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(id.email).first();
  const count = user ? await deleteAllSessions(env, user.id) : 0;
  return json({ ok: true, count }, 200, { 'set-cookie': clearSessionCookie() });
}
