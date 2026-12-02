import { requireEditor } from '../../../lib/auth.js';
import { checkDate, cleanEntry, describeEntry, syncDayLog } from '../../../lib/entries.js';
import { notify, othersThan } from '../../../lib/push.js';
import { loadState } from '../../../lib/state.js';
import { todayTW } from '../../../lib/time.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Add a record for a timed habit: { taskId, date?, start: 'HH:MM', minutes, distanceKm? }.
export async function onRequestPost({ request, env, waitUntil }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const task = await env.DB.prepare('SELECT id, name, track_distance FROM tasks WHERE id = ? AND timed = 1 AND archived = 0')
    .bind(Number(body?.taskId))
    .first();
  if (!task) return error('找不到這個項目', 404, auth.headers);

  const today = todayTW();
  const date = body.date === undefined ? today : body.date;
  const dateError = checkDate(date, today);
  if (dateError) return error(dateError, 400, auth.headers);
  const { value, error: fieldError } = cleanEntry(body, task);
  if (fieldError) return error(fieldError, 400, auth.headers);

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM habit_entries WHERE task_id = ? AND done_date = ?').bind(task.id, date).first();
  if (count.n >= 10) return error('同一天最多記 10 筆', 400, auth.headers);

  await env.DB.prepare(
    'INSERT INTO habit_entries (task_id, user_id, done_date, start_time, minutes, distance_km, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(task.id, auth.s.user.id, date, value.start, value.minutes, value.distance, now())
    .run();
  await syncDayLog(env, task.id, date, auth.s.user.id);

  // Tell the other person right away (not for 補記).
  if (date === today) {
    const text = describeEntry({ start_time: value.start, minutes: value.minutes, distance_km: value.distance });
    waitUntil(
      othersThan(env, auth.s.user.id)
        .then((ids) => notify(env, ids, 'done', { title: 'Habits Together', body: `${auth.s.user.name} ${task.name}了（${text}）`, url: '/', tag: `entry-${task.id}` }))
        .catch((e) => console.warn(e))
    );
  }
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
