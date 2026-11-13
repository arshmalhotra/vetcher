#!/usr/bin/env node
// Looks up coordinates for every venue and writes geocodes.json. Clusters (venues within walking
// distance of each other) and the maps depend on this.
//
//   node scripts/geocode.mjs            look up venues that are new or whose name/city changed
//   node scripts/geocode.mjs --retry    also retry venues that could not be found last time
//   node scripts/geocode.mjs --fresh    look everything up again (hand-placed coordinates are kept)
//   node scripts/geocode.mjs --esri     also try Esri's ArcGIS geocoder first (often better on hotel names, but
//                                       Esri's terms don't allow storing its free results, so don't publish them)
//
// Uses OpenStreetMap (Nominatim, then Photon) by default; data © OpenStreetMap contributors, ODbL. A result is only
// accepted if it lands inside the venue's region (regions.json: center + radiusKm). To place one by hand,
// add it to manual-locations.json (see below) and run this again.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { loadVenues, loadRegions, loadGeocodes, km, GEOCODES_FILE, ROOT } from '../lib/venues.mjs';

const UA = 'venue-shortlist-geocoder/1.0';
const retry = process.argv.includes('--retry');
const fresh = process.argv.includes('--fresh');
const PROVIDERS = process.argv.includes('--esri') ? ['arcgis', 'nominatim', 'photon'] : ['nominatim', 'photon'];
const venues = loadVenues();
const regions = Object.fromEntries(loadRegions(venues).map((r) => [r.key, r]));
const out = loadGeocodes();
for (const key of Object.keys(out)) if (!venues.some((v) => v.key === key) || (fresh && !out[key].manual)) delete out[key];


const getJson = async (url, params) => {
  const res = await fetch(`${url}?${new URLSearchParams(params)}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

let osmChain = Promise.resolve(); // OpenStreetMap services ask for at most one request per second
const politely = (fn) => {
  const job = osmChain.then(fn, fn);
  osmChain = job.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1100)));
  return job;
};

const providers = {
  async arcgis(q, near, address = false) {
    const r = await getJson('https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates', { singleLine: q, f: 'json', maxLocations: 3, outFields: 'Addr_type' });
    return (r.candidates || []).filter((c) => (address ? c.score >= 80 : c.attributes.Addr_type === 'POI' && c.score >= 85)).map((c) => ({ lat: c.location.y, lng: c.location.x, label: c.address }));
  },
  nominatim: (q, near, address = false) => politely(async () => (await getJson('https://nominatim.openstreetmap.org/search', { q, format: 'json', limit: 5, addressdetails: 1 })).filter((c) => address || !['boundary', 'place', 'highway'].includes(c.class)).map((c) => ({ lat: +c.lat, lng: +c.lon, label: c.display_name, name: c.name || c.display_name.split(',')[0], kind: c.class, house: c.address?.house_number }))),
  photon: (q, near, address = false) => politely(async () => (await getJson('https://photon.komoot.io/api/', { q, limit: 5, ...(near ? { lat: near[0], lon: near[1] } : {}) })).features.filter((f) => address ? f.properties.type !== 'city' : !['city', 'state', 'county', 'country', 'street', 'district', 'locality'].includes(f.properties.type)).map((f) => ({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label: [f.properties.name, f.properties.city].filter(Boolean).join(', '), name: f.properties.name || '', kind: f.properties.osm_key, house: f.properties.housenumber }))),
};

// manual-locations.json: { "<venue key>": "<street address>" } or "<lat>, <lng>". Addresses are looked up
// once and always win over the automatic lookup. An empty string means "still needs a location".
const MANUAL_FILE = path.join(ROOT, 'manual-locations.json');
const manual = existsSync(MANUAL_FILE) ? JSON.parse(readFileSync(MANUAL_FILE, 'utf8')) : {};
for (const [key, raw] of Object.entries(manual)) {
  const value = String(typeof raw === 'object' && raw ? raw.location || '' : raw || '').trim();
  if (!value || !venues.some((v) => v.key === key)) continue;
  if (out[key]?.manual && out[key].from === value && !(fresh && out[key].source !== 'manual-coords' && !PROVIDERS.includes(out[key].via))) continue; // already done
  const coords = value.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  let hit = coords ? { lat: +coords[1], lng: +coords[2], label: value } : null;
  if (!hit) {
    // A street address only counts if the result has the same house number: OpenStreetMap otherwise happily
    // returns the middle of the road, which can be miles from the venue on a long rural road.
    const number = value.match(/^\s*(\d+[a-z]?)\s/i)?.[1];
    for (const name of PROVIDERS) {
      try {
        const c = (await providers[name](value, null, true)).find((c) => name === 'arcgis' || !number || String(c.house || '').toLowerCase() === number.toLowerCase());
        if (c) { hit = { ...c, via: name }; break; }
      } catch {}
    }
  }
  if (hit) out[key] = { lat: +hit.lat.toFixed(6), lng: +hit.lng.toFixed(6), label: hit.label.slice(0, 90), source: coords ? 'manual-coords' : 'manual', ...(hit.via ? { via: hit.via } : {}), manual: true, from: value, q: out[key]?.q };
  else console.log(`Could not look up the address for ${key}: ${value}`);
}

// OpenStreetMap search is fuzzy ("St. Regis" finds an "Office of the Registrar", "Tanque Verde Ranch" a creek),
// so an OSM hit only counts if it is a building or venue of some sort and its name has most of the venue's
// distinctive words. Esri results are already filtered to points of interest with a high match score.
const VENUE_KINDS = new Set(['tourism', 'amenity', 'leisure', 'building', 'historic', 'club', 'craft', 'shop', 'landuse']);
const GENERIC = new Set('the and at of on by a an hotel hotels resort resorts spa inn lodge club house ranch venue venues event events center centre ballroom ballrooms banquet banquets catering collection country golf winery vineyard vineyards estate gardens garden hall room rooms mansion curio autograph luxury tribute conference special marriott hilton hyatt westin sheraton renaissance auberge'.split(' '));
const words = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
function looksLike(v, hit) {
  if (hit.kind === undefined) return true; // Esri, or a hand-placed point
  if (!VENUE_KINDS.has(hit.kind)) return false;
  const want = [...new Set(words(v.name.replace(/\([^)]*\)/g, ' ')).filter((w) => !GENERIC.has(w) && w.length > 1))];
  const have = new Set(words(hit.name));
  if (!want.length) return words(v.name).every((w) => have.has(w));
  return want.filter((w) => have.has(w)).length / want.length >= 0.6;
}

async function locate(v) {
  const region = regions[v.regionKey];
  const q = `${v.name}, ${v.city || region.place}`;
  const prev = out[v.key];
  if (prev && (prev.manual || (prev.q === q && (prev.lat != null || !retry)))) return prev;
  // Every result must land inside the venue's region, even when a city is given: chain and "Plaza"-type
  // names otherwise match the wrong side of the world, and a few venues carry the wrong city.
  const near = (c) => !region.center || km(region.center, [c.lat, c.lng]) <= (region.radiusKm || 150) * 1.3;
  // Try the full name first, then without parentheticals / "by Brand" suffixes, then against the region.
  const short = v.name.replace(/\([^)]*\)/g, ' ').replace(/,? by \w+$/i, '').replace(/\s[-/]\s.*$/, '').replace(/\s+/g, ' ').trim();
  const attempts = [...new Set([q, `${short}, ${v.city || region.place}`, `${short}, ${region.place}`, short])];
  for (const attempt of attempts) {
    for (const name of PROVIDERS) {
      try {
        const hit = (await providers[name](attempt, region.center)).find((c) => near(c) && looksLike(v, c));
        if (hit) return { lat: +hit.lat.toFixed(6), lng: +hit.lng.toFixed(6), label: hit.label.slice(0, 90), source: name, q };
      } catch {}
    }
  }
  return { lat: null, lng: null, q };
}

const save = () => { writeFileSync(GEOCODES_FILE + '.tmp', JSON.stringify(out, null, 1)); renameSync(GEOCODES_FILE + '.tmp', GEOCODES_FILE); };
const queue = [...venues];
let done = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let v; (v = queue.shift()); ) {
      out[v.key] = await locate(v);
      if (++done % 25 === 0) (save(), console.log(`${done}/${venues.length}`));
    }
  })
);
save();
const missing = venues.filter((v) => out[v.key].lat == null);
console.log(`\nLocated ${venues.length - missing.length} of ${venues.length} venues.`);
if (missing.length) console.log('No location (these cannot join clusters until added to manual-locations.json):\n' + missing.map((v) => `  ${v.key}  —  ${out[v.key].q}`).join('\n'));
