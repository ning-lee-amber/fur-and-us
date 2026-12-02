import { requireSession } from '../../../lib/auth.js';
import { notify, vapidConfig } from '../../../lib/push.js';
import { error, json, sameOrigin } from '../../../lib/util.js';

// Send a test notification to all of this person's phones.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;
  if (!vapidConfig(env)) return error('通知功能還沒設定好', 500, auth.headers);
  await notify(env, [auth.s.user.id], null, {
    title: 'Habits Together',
    body: '測試通知：貓咪收到了，通知設定成功 🐾',
    url: '/#settings',
    tag: 'test',
  });
  return json({ ok: true }, 200, auth.headers);
}
