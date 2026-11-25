import { requireSession } from '../../../lib/auth.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Stop notifications on this phone.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  const body = (await readJson(request)) || {};
  if (typeof body.endpoint !== 'string') return error('資料格式不正確', 400, auth.headers);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(body.endpoint, auth.s.user.id).run();
  return json({ ok: true }, 200, auth.headers);
}
