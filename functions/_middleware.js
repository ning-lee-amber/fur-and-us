import { error } from '../lib/util.js';

// Turns unexpected exceptions into a JSON error instead of Cloudflare's error page.
export async function onRequest(context) {
  try {
    return await context.next();
  } catch (e) {
    console.error(e);
    return error('伺服器發生錯誤，請稍後再試', 500);
  }
}
