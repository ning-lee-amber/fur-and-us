import { requireSession } from '../../../lib/auth.js';
import { isAllowedEndpoint } from '../../../lib/webpush.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Save this phone's push subscription (after the person tapped 開啟通知 and allowed it).
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = (await readJson(request)) || {};
  const { endpoint, keys } = body;
  const b64 = /^[A-Za-z0-9_-]+$/;
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !isAllowedEndpoint(endpoint)) return error('通知位址不正確', 400, auth.headers);
  if (typeof keys?.p256dh !== 'string' || !b64.test(keys.p256dh) || keys.p256dh.length > 200) return error('通知金鑰不正確', 400, auth.headers);
  if (typeof keys?.auth !== 'string' || !b64.test(keys.auth) || keys.auth.length > 100) return error('通知金鑰不正確', 400, auth.headers);

  const count = (await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').bind(auth.s.user.id).first()).n;
  if (count >= 10) return error('已開啟通知的裝置太多了', 400, auth.headers);

  await env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
       user_agent = excluded.user_agent`
  )
    .bind(auth.s.user.id, endpoint, keys.p256dh, keys.auth, (request.headers.get('user-agent') || '').slice(0, 200), now())
    .run();
  return json({ ok: true }, 200, auth.headers);
}
