import { requireSession } from '../../lib/auth.js';
import { loadState } from '../../lib/state.js';
import { todayTW } from '../../lib/time.js';
import { error, json, now, readJson, sameOrigin } from '../../lib/util.js';

// Tick (done = true) or untick (done = false) an item for today. Either person can untick.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const taskId = Number(body?.taskId);
  const catId = Number(body?.catId ?? 0);
  if (!Number.isInteger(taskId) || !Number.isInteger(catId) || typeof body?.done !== 'boolean')
    return error('資料格式不正確', 400, auth.headers);

  const task = await env.DB.prepare('SELECT kind FROM tasks WHERE id = ? AND archived = 0').bind(taskId).first();
  if (!task) return error('找不到這個項目', 404, auth.headers);
  if (task.kind === 'chore' && catId !== 0) return error('家事不用選貓咪', 400, auth.headers);
  if (task.kind === 'cat') {
    const cat = await env.DB.prepare('SELECT id FROM cats WHERE id = ? AND archived = 0').bind(catId).first();
    if (!cat) return error('找不到這隻貓咪', 404, auth.headers);
  }

  const today = todayTW();
  if (body.done) {
    await env.DB.prepare('INSERT OR IGNORE INTO logs (task_id, cat_id, user_id, done_date, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(taskId, catId, auth.s.user.id, today, now())
      .run();
  } else {
    await env.DB.prepare('DELETE FROM logs WHERE task_id = ? AND cat_id = ? AND done_date = ?').bind(taskId, catId, today).run();
  }
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
