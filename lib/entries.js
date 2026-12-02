// Detailed habit records (start time, minutes, distance). Several per day are allowed.
import { BACKFILL_DAYS, daysAgo, isDate, todayTW } from './time.js';
import { now } from './util.js';

// Checks and cleans the form fields. Returns { value } or { error }.
export function cleanEntry(body, task) {
  const start = typeof body?.start === 'string' ? body.start.trim() : '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return { error: '開始時間格式不正確' };
  const minutes = Number(body?.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) return { error: '持續時間要是 1 到 600 分鐘' };
  let distance = null;
  if (task.track_distance && body?.distanceKm !== undefined && body?.distanceKm !== null && body?.distanceKm !== '') {
    const d = Number(body.distanceKm);
    if (!Number.isFinite(d) || d <= 0 || d > 300) return { error: '距離要是 0 到 300 公里' };
    distance = Math.round(d * 100) / 100;
  }
  return { value: { start, minutes, distance } };
}

// Same rule as ticking: today, or up to 6 days back.
export function checkDate(date, today = todayTW()) {
  if (!isDate(date)) return '日期格式不正確';
  const ago = daysAgo(date, today);
  if (ago < 0) return '不能記未來的日子';
  if (ago > BACKFILL_DAYS) return `只能補記 ${BACKFILL_DAYS + 1} 天內的紀錄`;
  return null;
}

// Keep the day's row in `logs` in step with the entries, so red marks and the calendar keep working.
export async function syncDayLog(env, taskId, date, userId) {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM habit_entries WHERE task_id = ? AND done_date = ?').bind(taskId, date).first();
  if (n.n > 0) {
    await env.DB.prepare('INSERT OR IGNORE INTO logs (task_id, cat_id, user_id, done_date, created_at) VALUES (?, 0, ?, ?, ?)')
      .bind(taskId, userId, date, now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM logs WHERE task_id = ? AND cat_id = 0 AND done_date = ?').bind(taskId, date).run();
  }
}

// "07:30 開始，45 分鐘，5.2 公里"
export function describeEntry(e) {
  return `${e.start_time} 開始，${e.minutes} 分鐘${e.distance_km ? `，${e.distance_km} 公里` : ''}`;
}
