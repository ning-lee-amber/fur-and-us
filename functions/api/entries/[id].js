import { requireEditor } from '../../../lib/auth.js';
import { checkDate, cleanEntry, syncDayLog } from '../../../lib/entries.js';
import { loadState } from '../../../lib/state.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

async function findEntry(env, id) {
  return env.DB.prepare(
    `SELECT e.id, e.task_id, e.done_date, t.track_distance
       FROM habit_entries e JOIN tasks t ON t.id = e.task_id WHERE e.id = ?`
  )
    .bind(id)
    .first();
}

// Change a record's start time, minutes or distance (within the last 7 days).
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const entry = await findEntry(env, Number(params.id));
  if (!entry) return error('找不到這筆紀錄', 404, auth.headers);
  const dateError = checkDate(entry.done_date);
  if (dateError) return error('超過 7 天的紀錄不能修改', 400, auth.headers);

  const { value, error: fieldError } = cleanEntry(await readJson(request), entry);
  if (fieldError) return error(fieldError, 400, auth.headers);
  await env.DB.prepare('UPDATE habit_entries SET start_time = ?, minutes = ?, distance_km = ? WHERE id = ?')
    .bind(value.start, value.minutes, value.distance, entry.id)
    .run();
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}

// Remove a record. If it was the day's last one, the day is no longer ticked.
export async function onRequestDelete({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const entry = await findEntry(env, Number(params.id));
  if (!entry) return error('找不到這筆紀錄', 404, auth.headers);
  if (checkDate(entry.done_date)) return error('超過 7 天的紀錄不能刪除', 400, auth.headers);

  await env.DB.prepare('DELETE FROM habit_entries WHERE id = ?').bind(entry.id).run();
  await syncDayLog(env, entry.task_id, entry.done_date, auth.s.user.id);
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
