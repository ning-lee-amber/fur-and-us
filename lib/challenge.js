// One-time WebAuthn challenges, kept in D1 for 5 minutes and deleted when used.
import { cookie, getCookie, now, randomToken } from './util.js';

const CHALLENGE_COOKIE = '__Host-chal';
const TTL = 5 * 60;

export async function saveChallenge(env, challenge, purpose, userId = null) {
  const id = randomToken(16);
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(t),
    env.DB.prepare('INSERT INTO challenges (id, challenge, purpose, user_id, expires_at) VALUES (?, ?, ?, ?, ?)').bind(
      id,
      challenge,
      purpose,
      userId,
      t + TTL
    ),
  ]);
  return cookie(CHALLENGE_COOKIE, id, TTL);
}

// Returns the challenge row (and deletes it) or null if missing, expired, or for another purpose.
export async function takeChallenge(env, request, purpose) {
  const id = getCookie(request, CHALLENGE_COOKIE);
  if (!id) return null;
  const row = await env.DB.prepare('DELETE FROM challenges WHERE id = ? RETURNING challenge, purpose, user_id, expires_at')
    .bind(id)
    .first();
  if (!row || row.purpose !== purpose || row.expires_at < now()) return null;
  return row;
}

export const clearChallengeCookie = () => cookie(CHALLENGE_COOKIE, '', 0);
