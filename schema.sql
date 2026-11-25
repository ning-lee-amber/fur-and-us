-- Phase 1: login only (users, passkeys, sessions, one-time challenges).
-- Every statement is safe to run again on an existing database.

CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  email            TEXT    NOT NULL UNIQUE,
  name             TEXT    NOT NULL,
  webauthn_user_id TEXT    NOT NULL UNIQUE,  -- random id given to the passkey, not the email
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (
  id           TEXT    PRIMARY KEY,           -- passkey credential id (base64url)
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key   TEXT    NOT NULL,              -- base64url
  counter      INTEGER NOT NULL DEFAULT 0,
  transports   TEXT,                          -- JSON array
  device_type  TEXT,
  backed_up    INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS credentials_user ON credentials(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,             -- SHA-256 of the cookie value; the raw token is never stored
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS challenges (
  id         TEXT    PRIMARY KEY,
  challenge  TEXT    NOT NULL,
  purpose    TEXT    NOT NULL,                -- 'register' or 'login'
  user_id    INTEGER,
  expires_at INTEGER NOT NULL
);
