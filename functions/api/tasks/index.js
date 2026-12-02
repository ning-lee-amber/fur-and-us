import { requireEditor } from '../../../lib/auth.js';
import { loadState } from '../../../lib/state.js';
import { cleanIcon, cleanInt, cleanName } from '../../../lib/validate.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

const DEFAULT_ICON = { cat: '🐾', chore: '🏠', habit: '⭐' };

// Add a custom care item (done for every cat), chore, or habit.
// Habits are stored like chores (once a day, not per cat) with habit = 1.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const group = ['cat', 'chore', 'habit'].includes(body?.kind) ? body.kind : null;
  const name = cleanName(body?.name, 10);
  const interval = cleanInt(body?.intervalDays ?? 1, 1, 60);
  if (!group) return error('請選擇類型', 400, auth.headers);
  if (!name) return error('項目名稱要是 1 到 10 個字', 400, auth.headers);
  if (interval === null) return error('天數要是 1 到 60', 400, auth.headers);
  const icon = cleanIcon(body?.icon) ?? DEFAULT_ICON[group];
  const kind = group === 'cat' ? 'cat' : 'chore';
  const habit = group === 'habit' ? 1 : 0;
  const optional = body?.optional === true ? 1 : 0;
  // Recording time / distance only for chores and habits.
  const timed = kind === 'chore' && body?.timed === true ? 1 : 0;
  const trackDistance = timed && body?.trackDistance === true ? 1 : 0;

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM tasks WHERE archived = 0').first();
  if (count.n >= 40) return error('項目太多了', 400, auth.headers);
  // Custom items get ids from 1000 so they never collide with the built-in ones.
  const ids = await env.DB.prepare('SELECT MAX(MAX(id), 999) AS id FROM tasks').first();
  const order = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS so FROM tasks WHERE kind = ? AND habit = ?')
    .bind(kind, habit)
    .first();
  await env.DB.prepare(
    `INSERT INTO tasks (id, kind, name, icon, interval_days, habit, optional, timed, track_distance, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(ids.id + 1, kind, name, icon, interval, habit, optional, timed, trackDistance, order.so + 1, now())
    .run();
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
