// Input checks shared by the API routes. Each returns the cleaned value or null.

export function cleanName(v, max = 20) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && [...s].length <= max ? s : null;
}

export function cleanIcon(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s && [...s].length <= 4 ? s : null;
}

export function cleanInt(v, min, max) {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export const SWATCHES = 6; // number of cat colours the app offers
