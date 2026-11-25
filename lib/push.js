// Sends notifications to people's phones, respecting each person's on/off choices.
import { sendPush } from './webpush.js';

// done = the other person ticked something; nightly = the 8pm "these are overdue" reminder.
export const PREF_KEYS = ['done', 'nightly'];

export function vapidConfig(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateJwk: JSON.parse(env.VAPID_PRIVATE_JWK),
    subject: env.VAPID_SUBJECT || 'https://fur-and-us.pages.dev',
  };
}

export async function getPrefs(env, userId) {
  const row = await env.DB.prepare('SELECT done, nightly FROM push_prefs WHERE user_id = ?').bind(userId).first();
  return Object.fromEntries(PREF_KEYS.map((k) => [k, row ? row[k] === 1 : true]));
}

// Send `payload` ({ title, body, url, tag }) to every phone of `userIds` that wants `type` (null = always).
export async function notify(env, userIds, type, payload) {
  const vapid = vapidConfig(env);
  if (!vapid || !userIds.length) return;

  const placeholders = userIds.map(() => '?').join(',');
  const prefCheck =
    type && PREF_KEYS.includes(type)
      ? `AND COALESCE((SELECT ${type} FROM push_prefs p WHERE p.user_id = s.user_id), 1) = 1`
      : '';
  const subs = await env.DB.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s WHERE s.user_id IN (${placeholders}) ${prefCheck}`
  )
    .bind(...userIds)
    .all();

  await Promise.all(
    subs.results.map(async (sub) => {
      try {
        const status = await sendPush(sub, payload, vapid);
        // The phone turned notifications off or removed the app: forget this subscription.
        if (status === 404 || status === 410) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
        } else if (status >= 400) {
          console.warn('push rejected', status, new URL(sub.endpoint).host);
        }
      } catch (e) {
        console.warn('push failed', e);
      }
    })
  );
}

export async function allUserIds(env) {
  const r = await env.DB.prepare('SELECT id FROM users').all();
  return r.results.map((u) => u.id);
}

// Everyone except `userId` (the other person).
export async function othersThan(env, userId) {
  const r = await env.DB.prepare('SELECT id FROM users WHERE id != ?').bind(userId).all();
  return r.results.map((u) => u.id);
}
