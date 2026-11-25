import { clearSessionCookie, deleteSession, getSession } from '../../lib/session.js';
import { error, json, sameOrigin } from '../../lib/util.js';

// Logs out this device only.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const s = await getSession(env, request);
  if (s) await deleteSession(env, s.session.hash);
  return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
}
