// Settings that change how the app behaves (see "Settings" in the README for what each one does).
// settings.json holds the defaults and is checked in; settings.local.json, if present, overrides any of them
// for your copy only (it's git-ignored). Only list the values you want to change there, e.g.
//   { "events": { "max": 3 } }
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './venues.mjs';

export const SETTINGS_FILE = path.join(ROOT, 'settings.json');
export const LOCAL_SETTINGS_FILE = path.join(ROOT, 'settings.local.json');

// Every setting, with a check and what to tell you when the check fails.
const RULES = {
  basePath: [(v) => v === '' || (typeof v === 'string' && /^\/[a-z0-9/_-]*[a-z0-9_-]$/i.test(v)), '"" (serve at the root) or a path like "/vetcher" (no trailing slash)'],
  'events.max': [(v) => Number.isInteger(v) && v >= 1 && v <= 9, 'a whole number from 1 to 9'],
  'clusters.enabled': [(v) => typeof v === 'boolean', 'true or false'],
  'clusters.maxEventsPerVenue': [(v) => Number.isInteger(v) && v >= 1 && v <= 9, 'a whole number from 1 to 9'],
  'clusters.walkMinutes': [(v) => typeof v === 'number' && v > 0 && v <= 60, 'a number of minutes, up to 60'],
  'clusters.fallbackWalkKm': [(v) => typeof v === 'number' && v >= 0 && v <= 5, 'a distance in km, up to 5'],
  'clusters.hubNeedsRooms': [(v) => typeof v === 'boolean', 'true or false'],
  'regions.swipeEnabled': [(v) => typeof v === 'boolean', 'true or false'],
  'regions.eliminateWhen': [(v) => v === 'both' || v === 'either', '"both" or "either"'],
  'venues.order': [(v) => v === 'shuffled' || v === 'score', '"shuffled" or "score"'],
  'venues.reviewMismatches': [(v) => typeof v === 'boolean', 'true or false'],
  'family.ratingAspects': [(v) => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x.category === 'string' && x.category.trim() && typeof x.description === 'string'), 'a list of { "category": ..., "description": ... } (at least one)'],
  'auth.mode': [(v) => v === 'names' || v === 'token', '"names" (type your name to sign in) or "token" (the wedding site\'s signed cookie, see docs/login-handoff.md)'],
  'auth.loginUrl': [(v) => typeof v === 'string' && v.startsWith('/'), 'a path on the same site, like "/login"'],
  'auth.couple.a': [(v) => v === null || typeof v === 'string', 'the first voter\'s guest UUID from the wedding site, or null'],
  'auth.couple.b': [(v) => v === null || typeof v === 'string', 'the second voter\'s guest UUID from the wedding site, or null'],
  guestCount: [(v) => v === null || (Number.isInteger(v) && v > 0), 'a number of guests, or null to hide capacity checks'],
};

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(base[k]) ? merge(base[k], v) : v;
  return out;
}
const lookup = (obj, dotted) => dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

export function loadSettings() {
  const settings = merge(readJson(SETTINGS_FILE), readJson(LOCAL_SETTINGS_FILE));
  const problems = Object.entries(RULES)
    .filter(([key, [ok]]) => !ok(lookup(settings, key)))
    .map(([key, [, want]]) => `${key} should be ${want} (it is ${JSON.stringify(lookup(settings, key))})`);
  if (problems.length) throw new Error('Problem with settings.json / settings.local.json:\n  ' + problems.join('\n  '));
  return settings;
}
