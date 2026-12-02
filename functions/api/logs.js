import { requireEditor } from '../../lib/auth.js';
import { loadState } from '../../lib/state.js';
import { BACKFILL_DAYS, daysAgo, isDate, todayTW } from '../../lib/time.js';
import { error, json, now, readJson, sameOrigin } from '../../lib/util.js';
import { notifyPartnerOfTicks } from '../../lib/reminders.js';

// Tick (done = true) or untick (done = false) an item for a day. Either person can untick.
export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const taskId = Number(body?.taskId);
  const catId = Number(body?.catId ?? 0);
  if (!Number.isInteger(taskId) || !Number.isInteger(catId) || typeof body?.done !== 'boolean')
    return error('資料格式不正確', 400, auth.headers);

  const task = await env.DB.prepare('SELECT kind, timed FROM tasks WHERE id = ? AND archived = 0').bind(taskId).first();
  if (!task) return error('找不到這個項目', 404, auth.headers);
  // Items that record time are ticked by adding a record (/api/entries), not here.
  if (task.timed) return error('這個項目要記錄時間，請點開填寫', 400, auth.headers);
  if (task.kind === 'chore' && catId !== 0) return error('家事不用選貓咪', 400, auth.headers);
  if (task.kind === 'cat') {
    const cat = await env.DB.prepare('SELECT id FROM cats WHERE id = ? AND archived = 0').bind(catId).first();
    if (!cat) return error('找不到這隻貓咪', 404, auth.headers);
  }

  // Ticks are for today, or a missed day within the last week.
  const today = todayTW();
  const date = body.date === undefined ? today : body.date;
  if (!isDate(date)) return error('日期格式不正確', 400, auth.headers);
  const ago = daysAgo(date, today);
  if (ago < 0) return error('不能記未來的日子', 400, auth.headers);
  if (ago > BACKFILL_DAYS) return error(`只能補記 ${BACKFILL_DAYS + 1} 天內的紀錄`, 400, auth.headers);

  if (body.done) {
    const r = await env.DB.prepare('INSERT OR IGNORE INTO logs (task_id, cat_id, user_id, done_date, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(taskId, catId, auth.s.user.id, date, now())
      .run();
    // Tell the other person, after a short wait so a burst of ticks becomes one notification. Not for 補記.
    if (r.meta.changes && date === today) waitUntil(notifyPartnerOfTicks(env, auth.s.user, r.meta.last_row_id).catch((e) => console.warn(e)));
  } else {
    await env.DB.prepare('DELETE FROM logs WHERE task_id = ? AND cat_id = ? AND done_date = ?').bind(taskId, catId, date).run();
  }
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
