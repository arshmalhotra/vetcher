#!/usr/bin/env node
// Vetcher server. No dependencies: `node server.js`, then open the printed URL.
// Serves the web app and the data (venues.json + regions.json + geocodes + photos) and, when saving
// is on, stores both people's votes in data/votes.json.

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { loadVenues, loadRegions, loadGeocodes, loadAirports, loadTravel, loadRates, ROOT, PHOTOS_DIR, MANIFEST_FILE, VENUES_FILE, REGIONS_FILE, FIXES_FILE, GEOCODES_FILE, TRAVEL_FILE, RATES_FILE, LOCAL_GEOCODES_FILE, LOCAL_TRAVEL_FILE } from './lib/venues.mjs';
import { loadSettings, SETTINGS_FILE, LOCAL_SETTINGS_FILE } from './lib/settings.mjs';

const PORT = +(process.env.PORT || 4321);
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const VOTES_FILE = path.join(DATA_DIR, 'votes.json');
// Saving is OFF unless the server is started with SAVE=1 (npm run start:save).
// While it is off the server stores nothing and every browser tab keeps its own throwaway session.
const SAVING = process.env.SAVE === '1';
const VOTERS = ['a', 'b'];

// What a vote may look like in each of the three stages.
const VALID = {
  regions: (v) => v === 'yes' || v === 'no',
  venues: (v) => v && Number.isInteger(v.events) && v.events >= 0 && v.events <= loadSettings().events.max, // 0 = rejected
  clusters: (v) => v === 'yes' || v === 'no',
};
const STAGES = Object.keys(VALID);

// state = { voters: { a: "Name", b: "Name" }, regions: { a: { [key]: vote }, b: {} }, venues: {...}, clusters: {...} }
const emptyVotes = () => ({ a: {}, b: {} });
let state = { voters: { a: '', b: '' }, regions: emptyVotes(), venues: emptyVotes(), clusters: emptyVotes() };
if (SAVING && existsSync(VOTES_FILE)) state = { ...state, ...JSON.parse(readFileSync(VOTES_FILE, 'utf8')) };
function saveState() {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = VOTES_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(state, null, 1));
  renameSync(tmp, VOTES_FILE);
}

// The data files are re-read whenever one of them changes on disk, so edits show up on refresh.
const cache = { stamp: '', data: null };
const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);
function getData() {
  const stamp = [VENUES_FILE, REGIONS_FILE, FIXES_FILE, GEOCODES_FILE, TRAVEL_FILE, RATES_FILE, MANIFEST_FILE, LOCAL_GEOCODES_FILE, LOCAL_TRAVEL_FILE, SETTINGS_FILE, LOCAL_SETTINGS_FILE].map(mtime).join(':');
  if (stamp !== cache.stamp) {
    const manifest = existsSync(MANIFEST_FILE) ? JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) : {};
    const geo = loadGeocodes({ local: true });
    const photos = (key) => (manifest[key]?.photos || []).map((p) => ({ url: `photos/${key}/${p.file}`, src: p.src })); // relative to <base href>
    const travel = loadTravel({ local: true });
    const rates = loadRates();
    // Travel times are only used while they still match the venue's current location.
    const at = (key) => (geo[key]?.lat != null ? `${geo[key].lat},${geo[key].lng}` : null);
    const venues = loadVenues().map((v) => {
      const d = travel.drives[v.key];
      const drive = d?.min != null && d.at === at(v.key) ? { airport: d.airport, min: d.min, km: d.km } : null;
      // A rate in venues.json wins; otherwise fall back to one researched separately (rates.json).
      const researched = !v.estNightlyRate && rates[v.key] ? rates[v.key] : null; // may have no rate, only a note why
      return { ...v, lat: geo[v.key]?.lat ?? null, lng: geo[v.key]?.lng ?? null, photos: photos(v.key), drive, estNightlyRate: v.estNightlyRate || researched?.rate || null, rateNote: researched ? researched.basis || 'web search' : null };
    });
    // Real walking minutes between nearby venues, keyed "keyA|keyB" (sorted).
    const walks = Object.fromEntries(Object.entries(travel.walks).filter(([k, w]) => w.min != null && w.at === k.split('|').map(at).join('|')).map(([k, w]) => [k, w.min]));
    const regions = loadRegions(venues).map((r) => ({ ...r, photos: photos(`region--${r.key}`) }));
    cache.data = { venues, regions, walks, airports: loadAirports() };
    cache.stamp = stamp;
  }
  return cache.data;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const redirect = (res, to) => res.writeHead(302, { location: to }).end();
const notFound = (res) => res.writeHead(404).end('Not found');

// An HTML page with its <base href> pointed at basePath, so its relative URLs work wherever the app is served.
function servePage(res, file, base) {
  const html = readFileSync(path.join(PUBLIC_DIR, file), 'utf8').replace('<base href="/" />', `<base href="${base}/" />`);
  res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }).end(html);
}

function serveFile(res, baseDir, relPath, cacheControl) {
  const file = path.normalize(path.join(baseDir, relPath));
  if (!file.startsWith(baseDir + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': cacheControl });
  createReadStream(file).pipe(res);
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error('Body too large');
  }
  return JSON.parse(raw || '{}');
}

const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    // Everything lives under settings basePath (e.g. /vetcher when it runs inside the wedding website).
    const base = loadSettings().basePath;
    if (base) {
      if (p === base) return redirect(res, base + '/');
      if (!p.startsWith(base + '/')) return notFound(res);
      p = p.slice(base.length);
    }

    if (p === '/api/data' && req.method === 'GET') return sendJson(res, 200, getData());
    if (p === '/api/config' && req.method === 'GET') return sendJson(res, 200, { saving: SAVING, settings: loadSettings() });
    if (p === '/api/state' && req.method === 'GET') return sendJson(res, 200, state);
    if (p.startsWith('/api/') && req.method === 'POST' && !SAVING) return sendJson(res, 403, { error: 'Saving is turned off' });

    if (p === '/api/voters' && req.method === 'POST') {
      const body = await readBody(req);
      // Accounts are claimed once; a name can't be overwritten from the sign-in screen.
      for (const id of VOTERS) {
        if (typeof body[id] === 'string' && body[id].trim() && !state.voters[id]) state.voters[id] = body[id].trim().slice(0, 40);
      }
      saveState();
      return sendJson(res, 200, state);
    }

    if (p === '/api/vote' && req.method === 'POST') {
      const { voter, stage, key, value } = await readBody(req);
      if (!VOTERS.includes(voter) || !STAGES.includes(stage) || typeof key !== 'string' || !key) return sendJson(res, 400, { error: 'Bad vote' });
      if (value === null) delete state[stage][voter][key];
      else if (VALID[stage](value)) state[stage][voter][key] = stage === 'venues' ? { events: value.events, reviewed: !!value.reviewed } : value;
      else return sendJson(res, 400, { error: 'Bad vote value' });
      saveState();
      return sendJson(res, 200, state);
    }

    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
    if (p.startsWith('/photos/')) return serveFile(res, PHOTOS_DIR, p.slice('/photos/'.length), 'public, max-age=3600');
    if (p === '/' || p === '/index.html') return servePage(res, 'index.html', base);
    return serveFile(res, PUBLIC_DIR, p.slice(1), 'no-cache');
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

// Check the settings and data once now, so a broken settings file stops the server with a clear message.
// They're read again on every request that needs them, so edits apply on the next page load without a restart.
try {
  loadSettings();
  getData();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nVetcher is running\n\n  On this computer:   http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) console.log(`  On the network:     http://${net.address}:${PORT}`);
    }
  }
  console.log(SAVING ? `\nVotes are saved to ${path.relative(ROOT, VOTES_FILE)}\n` : '\nTEST MODE: nothing is saved. Start with SAVE=1 (npm run start:save) to keep votes.\n');
});
