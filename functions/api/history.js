import { requireSession } from '../../lib/auth.js';
import { error, json } from '../../lib/util.js';

// Every tick in one month (?month=YYYY-MM). The page works out the calendar shades and totals from these.
export async function onRequestGet({ request, env }) {
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const month = new URL(request.url).searchParams.get('month') || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return error('月份格式不正確', 400, auth.headers);

  const rows = await env.DB.prepare(
    `SELECT task_id, cat_id, user_id, done_date, created_at FROM logs
      WHERE done_date >= ? AND done_date <= ? ORDER BY done_date, created_at`
  )
    .bind(`${month}-01`, `${month}-31`)
    .all();
  return json({ month, logs: rows.results }, 200, auth.headers);
}
