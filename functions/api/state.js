import { requireSession } from '../../lib/auth.js';
import { loadState } from '../../lib/state.js';
import { json } from '../../lib/util.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
