// Dates in Taiwan time (UTC+8, no daylight saving), as YYYY-MM-DD.
const TW_OFFSET = 8 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export const todayTW = () => new Date(Date.now() + TW_OFFSET).toISOString().slice(0, 10);

// How many days back a missed tick can still be added or removed (today counts as 0).
export const BACKFILL_DAYS = 6; // today plus the 6 days before = 7 days

export function daysAgo(date, today = todayTW()) {
  return Math.round((Date.parse(today) - Date.parse(date)) / DAY);
}

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
