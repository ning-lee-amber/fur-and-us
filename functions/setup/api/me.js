import { getAccessIdentity } from '../../../lib/access.js';
import { error, json } from '../../../lib/util.js';

// Who passed Google login on /setup, and what they already have set up.
export async function onRequestGet({ request, env }) {
  const id = await getAccessIdentity(request, env);
  if (!id) return error('請先用 Google 登入', 401);
  if (!id.allowed) return json({ email: id.email, allowed: false });

  const user = await env.DB.prepare('SELECT id, name FROM users WHERE email = ?').bind(id.email).first();
  let passkeys = 0;
  let sessions = 0;
  if (user) {
    passkeys = (await env.DB.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?').bind(user.id).first()).n;
    sessions = (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > unixepoch()')
      .bind(user.id)
      .first()).n;
  }
  return json({ email: id.email, allowed: true, name: user?.name ?? null, passkeys, sessions });
}
