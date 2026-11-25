import { requireSession } from '../../../lib/auth.js';
import { loadState } from '../../../lib/state.js';
import { cleanInt, cleanName, SWATCHES } from '../../../lib/validate.js';
import { error, json, now, readJson, sameOrigin } from '../../../lib/util.js';

// Add a cat.
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return error('來源不正確', 403);
  const auth = await requireSession(env, request);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const name = cleanName(body?.name);
  if (!name) return error('貓咪名字要是 1 到 20 個字', 400, auth.headers);
  const color = cleanInt(body?.color ?? 0, 0, SWATCHES - 1) ?? 0;

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM cats WHERE archived = 0').first();
  if (count.n >= 20) return error('貓咪最多 20 隻', 400, auth.headers);
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM cats').first();
  await env.DB.prepare('INSERT INTO cats (name, color, sort_order, created_at) VALUES (?, ?, ?, ?)')
    .bind(name, color, max.m + 1, now())
    .run();
  return json(await loadState(env, auth.s.user), 200, auth.headers);
}
