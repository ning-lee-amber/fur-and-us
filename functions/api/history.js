import { requireSession } from '../../lib/auth.js';
import { error, json } from '../../lib/util.js';

// Every tick and habit record in one month (?month=YYYY-MM). The page works out the calendar shades and totals.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const month = new URL(request.url).searchParams.get('month') || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return error('月份格式不正確', 400, auth.headers);
  const from = `${month}-01`;
  const to = `${month}-31`;

  const [logs, entries] = await env.DB.batch([
    env.DB.prepare(
      `SELECT task_id, cat_id, user_id, done_date, created_at FROM logs
        WHERE done_date >= ? AND done_date <= ? ORDER BY done_date, created_at`
    ).bind(from, to),
    env.DB.prepare(
      `SELECT id, task_id, user_id, done_date, start_time, minutes, distance_km FROM habit_entries
        WHERE done_date >= ? AND done_date <= ? ORDER BY done_date, start_time, id`
    ).bind(from, to),
  ]);
  return json({ month, logs: logs.results, entries: entries.results }, 200, auth.headers);
}
