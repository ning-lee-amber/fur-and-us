// Login sessions: a random token in an HttpOnly cookie, its SHA-256 hash in D1.
// Each use pushes the expiry out again, so a session only ends after a full year without opening the app.
import { cookie, getCookie, now, randomToken, sha256 } from './util.js';

export const SESSION_COOKIE = '__Host-sid';
const DAY = 24 * 60 * 60;
export const SESSION_SECONDS = 365 * DAY;

export async function createSession(env, userId, request) {
  const token = randomToken();
  const t = now();
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(await sha256(token), userId, t, t + SESSION_SECONDS, (request.headers.get('user-agent') || '').slice(0, 200))
    .run();
  return cookie(SESSION_COOKIE, token, SESSION_SECONDS);
}

// Returns { user, session, setCookie } or null. setCookie is set when the expiry was extended.
export async function getSession(env, request) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT s.token_hash, s.expires_at, s.created_at, u.id AS user_id, u.name, u.email, u.viewer
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`
  )
    .bind(hash)
    .first();
  const t = now();
  if (!row) return null;
  if (row.expires_at <= t) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    return null;
  }

  let setCookie = null;
  let expiresAt = row.expires_at;
  // Extend at most once a day to avoid a database write on every request.
  if (row.expires_at - t < SESSION_SECONDS - DAY) {
    expiresAt = t + SESSION_SECONDS;
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(expiresAt, hash).run();
    setCookie = cookie(SESSION_COOKIE, token, SESSION_SECONDS);
  }

  return {
    user: { id: row.user_id, name: row.name, email: row.email, viewer: row.viewer === 1 },
    session: { hash, createdAt: row.created_at, expiresAt },
    setCookie,
  };
}

export async function deleteSession(env, hash) {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
}

export async function deleteAllSessions(env, userId) {
  const r = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  return r.meta?.changes ?? 0;
}

export const clearSessionCookie = () => cookie(SESSION_COOKIE, '', 0);
