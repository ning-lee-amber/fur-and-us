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

-- Phase 2: cats, care items and chores, and who did what on which day.

CREATE TABLE IF NOT EXISTS cats (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  color      INTEGER NOT NULL DEFAULT 0,     -- index into the app's Morandi swatches
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- kind 'cat' = done for every cat (梳毛, 刷牙…); kind 'chore' = done once for the home (清貓砂, 掃地…).
CREATE TABLE IF NOT EXISTS tasks (
  id            INTEGER PRIMARY KEY,
  kind          TEXT    NOT NULL CHECK (kind IN ('cat', 'chore')),
  name          TEXT    NOT NULL,
  icon          TEXT    NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 1,  -- remind when not done for longer than this
  sort_order    INTEGER NOT NULL DEFAULT 0,
  archived      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

INSERT OR IGNORE INTO tasks (id, kind, name, icon, interval_days, sort_order, created_at) VALUES
  (1,  'cat',   '梳毛',   '🪮', 2, 1, unixepoch()),
  (2,  'cat',   '刷牙',   '🦷', 1, 2, unixepoch()),
  (3,  'cat',   '零食',   '🍤', 1, 3, unixepoch()),
  (4,  'cat',   '摸摸',   '🤲', 1, 4, unixepoch()),
  (5,  'cat',   '陪玩',   '🧶', 1, 5, unixepoch()),
  (11, 'chore', '清貓砂', '🪣', 1, 1, unixepoch()),
  (12, 'chore', '倒垃圾', '🗑️', 1, 2, unixepoch()),
  (13, 'chore', '整理桌面', '🗂️', 2, 3, unixepoch()),
  (14, 'chore', '掃地',   '🧹', 2, 4, unixepoch()),
  (15, 'chore', '洗衣服', '👕', 3, 5, unixepoch()),
  (16, 'chore', '清浴室', '🛁', 7, 6, unixepoch());

-- One row per item, cat and day it was done. cat_id is 0 for chores.
CREATE TABLE IF NOT EXISTS logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER NOT NULL REFERENCES tasks(id),
  cat_id     INTEGER NOT NULL DEFAULT 0,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  done_date  TEXT    NOT NULL,                -- YYYY-MM-DD, Taiwan time
  created_at INTEGER NOT NULL,
  UNIQUE (task_id, cat_id, done_date)
);
CREATE INDEX IF NOT EXISTS logs_date ON logs(done_date);

-- Phase 4: phone notifications.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT    NOT NULL UNIQUE,
  p256dh     TEXT    NOT NULL,
  auth       TEXT    NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions(user_id);

-- Each person's choices: done = tell me when the other person ticks something; nightly = 8pm overdue reminder.
CREATE TABLE IF NOT EXISTS push_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  done    INTEGER NOT NULL DEFAULT 1,
  nightly INTEGER NOT NULL DEFAULT 1
);

-- The last tick already reported to the other person, so a burst of ticks becomes one notification.
CREATE TABLE IF NOT EXISTS push_marks (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_log_id INTEGER NOT NULL DEFAULT 0
);
