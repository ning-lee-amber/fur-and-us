// Dates in Taiwan time (UTC+8, no daylight saving), as YYYY-MM-DD.
const TW_OFFSET = 8 * 60 * 60 * 1000;

export const todayTW = () => new Date(Date.now() + TW_OFFSET).toISOString().slice(0, 10);
