// Shared guard for API routes that need a logged-in person.
import { getSession } from './session.js';
import { error } from './util.js';

// Returns { s, headers } for a valid session, or { response } to send back as-is.
// `headers` carries the refreshed session cookie when the expiry was extended.
export async function requireSession(env, request) {
  const s = await getSession(env, request);
  if (!s) return { response: error('尚未登入', 401) };
  return { s, headers: s.setCookie ? { 'set-cookie': s.setCookie } : {} };
}

// Like requireSession, but people in view-only mode (viewer) are turned away.
export async function requireEditor(env, request) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth;
  if (auth.s.user.viewer) return { response: error('你目前是觀看模式，只能看不能修改', 403, auth.headers) };
  return auth;
}
