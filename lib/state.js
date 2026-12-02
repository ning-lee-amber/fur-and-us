// Everything the Today and Settings screens need, in one read.
import { todayTW } from './time.js';

export async function loadState(env, me) {
  const today = todayTW();
  const [users, cats, tasks, todayLogs, last, todayEntries] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, viewer FROM users ORDER BY id'),
    env.DB.prepare('SELECT id, name, color, archived, created_at FROM cats ORDER BY archived, sort_order, id'),
    env.DB.prepare(
      'SELECT id, kind, name, icon, interval_days, habit, optional, timed, track_distance, archived, created_at FROM tasks ORDER BY archived, kind, habit, sort_order, id'
    ),
    env.DB.prepare('SELECT task_id, cat_id, user_id, created_at FROM logs WHERE done_date = ?').bind(today),
    // The most recent time each item (per cat) was done, and by whom.
    env.DB.prepare(
      `SELECT task_id, cat_id, done_date, user_id FROM (
         SELECT task_id, cat_id, done_date, user_id,
                ROW_NUMBER() OVER (PARTITION BY task_id, cat_id ORDER BY done_date DESC, created_at DESC) AS rn
           FROM logs)
        WHERE rn = 1`
    ),
    // Detailed habit records (跑步 07:30, 45 分鐘…) for today.
    env.DB.prepare(
      'SELECT id, task_id, user_id, start_time, minutes, distance_km FROM habit_entries WHERE done_date = ? ORDER BY start_time, id'
    ).bind(today),
  ]);
  return {
    today,
    me: { id: me.id, name: me.name, viewer: !!me.viewer },
    users: users.results,
    cats: cats.results,
    tasks: tasks.results,
    todayLogs: todayLogs.results,
    last: last.results,
    todayEntries: todayEntries.results,
  };
}
