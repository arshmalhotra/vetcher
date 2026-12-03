// Small formatting helpers shared across the app.
export const has = (x) => x != null && String(x).trim() !== '';
export const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const fmt = (x) => (x == null ? '–' : (Math.round(x * 10) / 10).toString());
export const plural = (n, word, suffix = 's') => `${n} ${word}${n === 1 ? '' : suffix}`;
