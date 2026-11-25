import { clearSessionCookie, deleteAllSessions, getSession } from '../../lib/session.js';
import { error, json, sameOrigin } from '../../lib/util.js';

// Logs this person out on every device (for example after losing a phone).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const s = await getSession(env, request);
  if (!s) return error('尚未登入', 401, { 'set-cookie': clearSessionCookie() });
  const count = await deleteAllSessions(env, s.user.id);
  return json({ ok: true, count }, 200, { 'set-cookie': clearSessionCookie() });
}
