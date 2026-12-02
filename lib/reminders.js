// The two kinds of notifications this app sends.
import { allUserIds, notify, othersThan } from './push.js';
import { todayTW } from './time.js';

const DAY = 86400000;
const twDate = (unixSeconds) => new Date(unixSeconds * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

// Wait this long after a tick so that several ticks in a row become one notification.
export const BATCH_SECONDS = 20;

// Called (in the background) after someone ticks something for today.
// Only the newest tick in a burst sends; it reports everything this person ticked since their last notification.
export async function notifyPartnerOfTicks(env, user, logId) {
  await new Promise((r) => setTimeout(r, BATCH_SECONDS * 1000));

  // Timed habits (跑步…) send their own notification with the details, so they are left out here.
  const newest = await env.DB.prepare(
    'SELECT MAX(l.id) AS id FROM logs l JOIN tasks t ON t.id = l.task_id WHERE l.user_id = ? AND t.timed = 0'
  )
    .bind(user.id)
    .first();
  if (newest.id !== logId) return; // a later tick will send the combined notification

  const since = await env.DB.prepare('SELECT last_log_id FROM push_marks WHERE user_id = ?').bind(user.id).first();
  const rows = await env.DB.prepare(
    `SELECT l.task_id, l.cat_id, t.name AS task, t.kind, c.name AS cat
       FROM logs l JOIN tasks t ON t.id = l.task_id LEFT JOIN cats c ON c.id = l.cat_id
      WHERE l.user_id = ? AND l.id > ? AND l.id <= ? AND l.done_date = ? AND t.timed = 0
      ORDER BY l.id`
  )
    .bind(user.id, since?.last_log_id ?? 0, logId, todayTW())
    .all();
  await env.DB.prepare(
    'INSERT INTO push_marks (user_id, last_log_id) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET last_log_id = excluded.last_log_id'
  )
    .bind(user.id, logId)
    .run();
  if (!rows.results.length) return;

  const body =
    rows.results.length === 1
      ? `${user.name} ${describe(rows.results)}了`
      : `${user.name} 完成了 ${rows.results.length} 項：${describe(rows.results)}`;
  await notify(env, await othersThan(env, user.id), 'done', { title: 'Habits Together', body, url: '/', tag: `done-${user.id}` });
}

// "梳毛（咕咕、小花）、掃地": groups care items by task, listing the cats.
export function describe(items) {
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.task)) groups.set(it.task, []);
    if (it.kind === 'cat' && it.cat) groups.get(it.task).push(it.cat);
  }
  const parts = [...groups].map(([task, cats]) => (cats.length ? `幫${cats.join('、')}${task}` : task));
  return parts.join('、');
}

// Items not done for longer than their "every N days", the same rule the app uses for red marks (非必要 items never count).
export async function overdueItems(env) {
  const today = todayTW();
  const [cats, tasks, last] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, created_at FROM cats WHERE archived = 0 ORDER BY sort_order, id'),
    env.DB.prepare('SELECT id, kind, name, interval_days, created_at FROM tasks WHERE archived = 0 AND optional = 0 ORDER BY kind, habit, sort_order, id'),
    env.DB.prepare('SELECT task_id, cat_id, MAX(done_date) AS d FROM logs GROUP BY task_id, cat_id'),
  ]);
  const lastDone = new Map(last.results.map((l) => [`${l.task_id}:${l.cat_id}`, l.d]));
  const out = [];
  for (const t of tasks.results) {
    const targets = t.kind === 'cat' ? cats.results : [null];
    for (const cat of targets) {
      const since = lastDone.get(`${t.id}:${cat ? cat.id : 0}`) ?? twDate(Math.max(t.created_at, cat ? cat.created_at : 0));
      const days = daysBetween(since, today);
      if (days > t.interval_days) out.push({ task: t.name, kind: t.kind, cat: cat?.name ?? null, days });
    }
  }
  return out;
}

// The 8pm reminder: one notification listing what is overdue, or nothing at all.
export async function sendNightlyReminder(env) {
  const items = await overdueItems(env);
  if (!items.length) return { sent: false, items: 0 };

  const chores = items.filter((i) => i.kind === 'chore').map((i) => (i.days > 99 ? i.task : `${i.task}（已 ${i.days} 天）`));
  const care = new Map();
  for (const i of items.filter((x) => x.kind === 'cat')) {
    if (!care.has(i.task)) care.set(i.task, []);
    care.get(i.task).push(i.cat);
  }
  const careParts = [...care].map(([task, cats]) => `${task}（${cats.join('、')}）`);
  const body = `該做了：${[...chores, ...careParts].join('、')}`;
  await notify(env, await allUserIds(env), 'nightly', { title: 'Habits Together', body, url: '/', tag: 'nightly' });
  return { sent: true, items: items.length, body };
}
