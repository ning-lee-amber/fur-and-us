-- Adds: Habits section, "非必要" (optional) items, and view-only people.
-- Run ONCE on an existing database (after schema.sql on a brand-new one):
--   npx wrangler d1 execute fur-and-us-db --remote --file=migrations/2026-12-02-habits-optional-viewer.sql

-- habit = 1: shown in the 習慣 Habits section (stored as kind 'chore': done once a day, not per cat).
ALTER TABLE tasks ADD COLUMN habit INTEGER NOT NULL DEFAULT 0;
-- optional = 1: never turns red, never in the 8pm reminder, not counted in the calendar shading.
ALTER TABLE tasks ADD COLUMN optional INTEGER NOT NULL DEFAULT 0;
-- viewer = 1: can see everything but cannot tick or change settings (except own name and notifications).
ALTER TABLE users ADD COLUMN viewer INTEGER NOT NULL DEFAULT 0;
