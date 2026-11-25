import { requireSession } from '../../../lib/auth.js';
import { getPrefs } from '../../../lib/push.js';
import { json } from '../../../lib/util.js';

// What the settings screen needs: the public key to subscribe with, and this person's choices.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const devices = (await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').bind(auth.s.user.id).first()).n;
  return json(
    { publicKey: env.VAPID_PUBLIC_KEY || null, prefs: await getPrefs(env, auth.s.user.id), devices },
    200,
    auth.headers
  );
}
