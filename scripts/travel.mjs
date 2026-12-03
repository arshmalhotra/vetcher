#!/usr/bin/env node
// Real travel times from OpenStreetMap routing (routing.openstreetmap.de), written to travel.json:
//   walks   walking time between every pair of venues close enough to walk between (used to build clusters)
//   drives  driving time to each venue from the nearest major airport of its region
// Run after scripts/geocode.mjs. Only missing or moved venues are looked up again.

import { writeFileSync, renameSync } from 'node:fs';
import { loadVenues, loadRegions, loadGeocodes, loadAirports, loadTravel, km, TRAVEL_FILE } from '../lib/venues.mjs';
import { loadSettings } from '../lib/settings.mjs';

const geo = loadGeocodes();
const airports = loadAirports();
const venues = loadVenues().map((v) => ({ ...v, at: geo[v.key]?.lat != null ? [geo[v.key].lat, geo[v.key].lng] : null })).filter((v) => v.at);
const regions = Object.fromEntries(loadRegions().map((r) => [r.key, r]));
const out = loadTravel();
const sig = (v) => v.at.join(',');
// Pairs worth routing: anything that could be within clusters.walkMinutes on foot (walking is under 100 m a
// minute, and routes are never shorter than the straight line), and at least 1 km.
const { walkMinutes, fallbackWalkKm } = loadSettings().clusters;
const NEAR_KM = Math.max(1, walkMinutes * 0.1, fallbackWalkKm);
const pairKey = (a, b) => [a.key, b.key].sort().join('|');

// Two free servers (foot and car), each with its own queue. The foot server is tightly rate-limited,
// so requests are spaced well apart and a refusal means waiting a minute before trying again.
const SPACING = { foot: 6000, car: 2000 };
const chains = { foot: Promise.resolve(), car: Promise.resolve() };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const osrm = (profile, service, points, query = '') => {
  const job = chains[profile].then(async () => {
    const mode = profile === 'foot' ? 'foot' : 'driving';
    const url = `https://routing.openstreetmap.de/routed-${profile}/${service}/v1/${mode}/${points.map((p) => `${p[1]},${p[0]}`).join(';')}?${query}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'user-agent': 'venue-shortlist/1.0' }, signal: AbortSignal.timeout(45000) });
        const text = await res.text();
        if (text.startsWith('{')) {
          const body = JSON.parse(text);
          return body.code === 'Ok' ? body : null;
        }
      } catch {}
      await sleep(60000); // refused or timed out: back off
    }
    save();
    console.log(`The ${profile} routing server keeps refusing requests. Progress is saved; run this again later to continue.`);
    process.exit(2);
  });
  chains[profile] = job.catch(() => {}).then(() => sleep(SPACING[profile]));
  return job;
};
function save() { writeFileSync(TRAVEL_FILE + '.tmp', JSON.stringify(out)); renameSync(TRAVEL_FILE + '.tmp', TRAVEL_FILE); }

// Drop anything that refers to venues that are gone or have moved.
const current = Object.fromEntries(venues.map((v) => [v.key, sig(v)]));
for (const [k, d] of Object.entries(out.drives)) if (current[k] !== d.at) delete out.drives[k];
for (const [k, w] of Object.entries(out.walks)) { const [a, b] = k.split('|'); if (`${current[a]}|${current[b]}` !== w.at) delete out.walks[k]; }

async function walks() {
  // One request per venue, covering all of its neighbours that are not known yet.
  let n = 0;
  for (const v of venues) {
    const near = venues.filter((o) => o !== v && km(v.at, o.at) <= NEAR_KM && !out.walks[pairKey(v, o)]);
    if (!near.length) continue;
    const t = await osrm('foot', 'table', [v.at, ...near.map((o) => o.at)], 'sources=0&annotations=duration,distance');
    near.forEach((o, i) => {
      const [a, b] = [v, o].sort((x, y) => (x.key < y.key ? -1 : 1));
      const secs = t?.durations?.[0]?.[i + 1];
      out.walks[pairKey(v, o)] = { min: secs == null ? null : Math.max(1, Math.round(secs / 60)), m: t?.distances?.[0]?.[i + 1] == null ? null : Math.round(t.distances[0][i + 1]), at: `${sig(a)}|${sig(b)}` };
    });
    save();
    if (++n % 10 === 0) console.log(`walks: ${Object.keys(out.walks).length} pairs so far`);
  }
  console.log(`walks: done, ${Object.keys(out.walks).length} pairs`);
}

async function drives() {
  // From the closest major airport listed for the venue's region.
  let n = 0;
  for (const v of venues) {
    if (out.drives[v.key]) continue;
    let codes = (regions[v.regionKey].airports || []).filter((c) => airports[c]);
    const minor = (c) => airports[c][3] === 'minor'; // small regional airports only count when there's nothing bigger
    if (codes.some((c) => !minor(c))) codes = codes.filter((c) => !minor(c));
    if (!codes.length) continue;
    const code = codes.sort((x, y) => km(v.at, airports[x].slice(1)) - km(v.at, airports[y].slice(1)))[0];
    const r = await osrm('car', 'route', [airports[code].slice(1), v.at], 'overview=false');
    const route = r?.routes?.[0];
    out.drives[v.key] = { airport: code, min: route ? Math.round(route.duration / 60) : null, km: route ? Math.round(route.distance / 100) / 10 : null, at: sig(v) };
    save();
    if (++n % 50 === 0) console.log(`drives: ${Object.keys(out.drives).length} so far`);
  }
  console.log(`drives: done, ${Object.keys(out.drives).length} venues`);
}

await Promise.all([walks(), drives()]);
save();
