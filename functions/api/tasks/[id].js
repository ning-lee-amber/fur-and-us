import { requireEditor } from '../../../lib/auth.js';
import { loadState } from '../../../lib/state.js';
import { cleanIcon, cleanInt, cleanName } from '../../../lib/validate.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Edit an item's name, icon, "every N days", 非必要 or section, or hide (archive) / bring back an item.
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireEditor(env, request);
  if (auth.response) return auth.response;

  const id = Number(params.id);
  const task = await env.DB.prepare('SELECT id, kind FROM tasks WHERE id = ?').bind(id).first();
  if (!task) return error('找不到這個項目', 404, auth.headers);

  const body = (await readJson(request)) || {};
  const sets = [];
  const vals = [];
  if ('name' in body) {
    const name = cleanName(body.name, 10);
    if (!name) return error('項目名稱要是 1 到 10 個字', 400, auth.headers);
    sets.push('name = ?');
    vals.push(name);
  }
  if ('icon' in body) {
    const icon = cleanIcon(body.icon);
    if (!icon) return error('圖示要是 1 個表情符號', 400, auth.headers);
    sets.push('icon = ?');
    vals.push(icon);
  }
  if ('intervalDays' in body) {
    const n = cleanInt(body.intervalDays, 1, 60);
    if (n === null) return error('天數要是 1 到 60', 400, auth.headers);
    sets.push('interval_days = ?');
    vals.push(n);
  }
  // Chores and habits can move between the two sections; care items stay per cat.
  if ('habit' in body && task.kind === 'chore') {
    sets.push('habit = ?');
    vals.push(body.habit ? 1 : 0);
  }
  // Recording time / distance is for chores and habits (done once per home, not per cat).
  if ('timed' in body && task.kind === 'chore') {
    sets.push('timed = ?');
    vals.push(body.timed ? 1 : 0);
  }
  if ('trackDistance' in body && task.kind === 'chore') {
    sets.push('track_distance = ?');
    vals.push(body.trackDistance ? 1 : 0);
  }
  if ('optional' in body) {
    sets.push('optional = ?');
    vals.push(body.optional ? 1 : 0);
  }
  if ('archived' in body) {
    sets.push('archived = ?');
    vals.push(body.archived ? 1 : 0);
  }
  if (!sets.length) return error('沒有要修改的內容', 400, auth.headers);

  await env.DB.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
