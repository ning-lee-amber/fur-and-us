import { getSession } from '../../lib/session.js';
import { json } from '../../lib/util.js';

// Who is logged in on this device.
export async function onRequestGet({ request, env }) {
  const s = await getSession(env, request);
  if (!s) return json({ loggedIn: false }, 401);
  return json(
    { loggedIn: true, user: { name: s.user.name, email: s.user.email }, session: { expiresAt: s.session.expiresAt } },
    200,
    s.setCookie ? { 'set-cookie': s.setCookie } : {}
  );
}
