-- Adds detailed records for habits like 跑步: start time, how long, and (optionally) distance.
-- Several records per day are allowed. Run ONCE on an existing database (after the habits migration):
--   npx wrangler d1 execute fur-and-us-db --remote --file=migrations/2026-12-02-habit-entries.sql

-- timed = 1: tapping the item asks for start time and minutes instead of just ticking.
ALTER TABLE tasks ADD COLUMN timed INTEGER NOT NULL DEFAULT 0;
-- track_distance = 1: also ask for distance (km). Only meaningful when timed = 1.
ALTER TABLE tasks ADD COLUMN track_distance INTEGER NOT NULL DEFAULT 0;

-- One row per session. The day also gets a normal row in `logs` (kept in sync by the API),
-- so the red marks, calendar and 8pm reminder keep working unchanged.
CREATE TABLE IF NOT EXISTS habit_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     INTEGER NOT NULL REFERENCES tasks(id),
  user_id     INTEGER NOT NULL REFERENCES users(id),
  done_date   TEXT    NOT NULL,              -- YYYY-MM-DD, Taiwan time
  start_time  TEXT    NOT NULL,              -- HH:MM
  minutes     INTEGER NOT NULL,
  distance_km REAL,                          -- NULL when not recorded
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS habit_entries_date ON habit_entries(done_date);
