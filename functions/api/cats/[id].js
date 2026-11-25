import { requireSession } from '../../../lib/auth.js';
import { loadState } from '../../../lib/state.js';
import { cleanInt, cleanName, SWATCHES } from '../../../lib/validate.js';
import { error, json, readJson, sameOrigin } from '../../../lib/util.js';

// Rename, recolour, or remove (archive) a cat. Archived cats keep their history.
export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const id = Number(params.id);
  const cat = await env.DB.prepare('SELECT id FROM cats WHERE id = ?').bind(id).first();
  if (!cat) return error('找不到這隻貓咪', 404, auth.headers);

  const body = (await readJson(request)) || {};
  const sets = [];
  const vals = [];
  if ('name' in body) {
    const name = cleanName(body.name);
    if (!name) return error('貓咪名字要是 1 到 20 個字', 400, auth.headers);
    sets.push('name = ?');
    vals.push(name);
  }
  if ('color' in body) {
    const color = cleanInt(body.color, 0, SWATCHES - 1);
    if (color === null) return error('顏色不正確', 400, auth.headers);
    sets.push('color = ?');
    vals.push(color);
  }
  if ('archived' in body) {
    sets.push('archived = ?');
    vals.push(body.archived ? 1 : 0);
  }
  if (!sets.length) return error('沒有要修改的內容', 400, auth.headers);

  await env.DB.prepare(`UPDATE cats SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
