// Distances, walking times between venues, and the drive from the nearest airport.
import { walks, airports, regionBy } from './store.js';

export const WALK_MIN = 10; // longest walk, in minutes of real walking route, for two venues to share a cluster
export const WALK_KM = 0.65; // fallback when no walking route is on file: straight-line distance treated as walkable

export function km(a, b) {
  const rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// Walking time between two venues: the routed time from travel.json when there is one, otherwise an
// estimate from straight-line distance (1.3x for real streets, 80 m per minute).
export function walkBetween(a, b) {
  const routed = walks[[a.key, b.key].sort().join('|')];
  const d = km([a.lat, a.lng], [b.lat, b.lng]);
  if (routed != null) return { min: routed, real: true, ok: routed <= WALK_MIN };
  return { min: Math.max(1, Math.round((d * 1.3) / 0.08)), real: false, ok: d <= WALK_KM };
}
export const walkText = (w) => `${w.real ? '' : '~'}${w.min} min walk`;

// The closest major airport to a venue and the drive from it: routed (travel.json) when on file, else estimated.
export function nearestAirport(v) {
  const region = regionBy[v.regionKey];
  let codes = (region.airports || []).filter((c) => airports[c]);
  // Small regional airports (marked "minor" in lib/airports.json) only count when the region has nothing bigger.
  const minor = (c) => airports[c][3] === 'minor';
  if (codes.some((c) => !minor(c))) codes = codes.filter((c) => !minor(c));
  if (!codes.length) return null;
  if (v.drive) return { code: v.drive.airport, name: airports[v.drive.airport]?.[0], minutes: v.drive.min, miles: Math.round(v.drive.km * 0.621), real: true };
  if (v.lat == null) return { code: codes[0], name: airports[codes[0]][0] };
  const best = codes.map((code) => ({ code, name: airports[code][0], km: km([v.lat, v.lng], [airports[code][1], airports[code][2]]) })).sort((x, y) => x.km - y.km)[0];
  const road = best.km * 1.35, speed = road < 25 ? 40 : road < 90 ? 65 : 85;
  return { ...best, miles: Math.round(best.km * 0.621), minutes: Math.max(10, Math.round(((road / speed) * 60) / 5) * 5) };
}
