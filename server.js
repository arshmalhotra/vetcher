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
import { verifyToken, signToken, readCookie, sessionCookie } from './lib/auth.mjs';
import { randomBytes } from 'node:crypto';

const PORT = +(process.env.PORT || 4321);
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const VOTES_FILE = path.join(DATA_DIR, 'votes.json');
// Saving is OFF unless the server is started with SAVE=1 (npm run start:save).
// While it is off the server stores nothing and every browser tab keeps its own throwaway session.
const SAVING = process.env.SAVE === '1';
// PREVIEW=1 (with saving off): start from what's saved in data/ (your real votes, sharing, family ratings) but
// still write nothing. Votes you change stay in the browser tab; sharing and ratings stay in memory until restart.
const PREVIEW = !SAVING && process.env.PREVIEW === '1';
const VOTERS = ['a', 'b'];

// ---------- who is signing in ----------
// settings auth.mode "names": the original two-account sign-in (type your name), everything open.
// auth.mode "token": the wedding site's signed `session` cookie decides who you are and what you can open
// (README: Family portal and demo). DEV_LOGIN=1 adds a stand-in login page for testing; never enable it when deployed.
const DEV_LOGIN = process.env.DEV_LOGIN === '1';
const SECRET = process.env.SESSION_SECRET || (DEV_LOGIN ? randomBytes(32).toString('hex') : '');
const DEV_GUESTS = {
  a: { sub: '00000000-0000-4000-8000-00000000000a', name: 'Couple A', tags: ['vetcher-admin'] },
  b: { sub: '00000000-0000-4000-8000-00000000000b', name: 'Couple B', tags: ['vetcher-admin'] },
  mom: { sub: '00000000-0000-4000-8000-0000000000f1', name: 'Test Mom', tags: ['vetcher-family'] },
  dad: { sub: '00000000-0000-4000-8000-0000000000f2', name: 'Test Dad', tags: ['vetcher-family'] },
  guest: { name: 'Guest', tags: [] },
};
const ADMIN = 'vetcher-admin', FAMILY = 'vetcher-family';

// The couple's guest UUIDs, mapped to voters a and b (settings auth.couple; the dev guests when testing).
function coupleIds(settings) {
  const c = settings.auth.couple;
  return { a: c.a || (DEV_LOGIN ? DEV_GUESTS.a.sub : null), b: c.b || (DEV_LOGIN ? DEV_GUESTS.b.sub : null) };
}

// { mode, sub, name, tags, voter } for whoever sent the request, or null when nobody valid is signed in.
function identify(req, settings) {
  if (settings.auth.mode === 'names') return { mode: 'names', sub: null, name: null, tags: [ADMIN, FAMILY], voter: null };
  const t = verifyToken(readCookie(req, 'session'), SECRET);
  if (!t) return null;
  const c = coupleIds(settings);
  const voter = !t.sub ? null : t.sub === c.a ? 'a' : t.sub === c.b ? 'b' : null;
  return { mode: 'token', sub: t.sub || null, name: t.name || 'Guest', tags: t.tags, voter };
}

// Which tags open which paths (after basePath is stripped). The first match wins.
const ANY = [ADMIN, FAMILY];
const ACCESS = [
  [/^\/(family(\/|$)|api\/family)/, [FAMILY]],
  [/^\/demo(\/|$)/, ANY],
  [/^\/(api\/(data|config)$|css\/|vendor\/|core\/|components\/|views\/|photos\/|[\w-]+\.js$)/, ANY],
  [/.*/, [ADMIN]],
];
const needs = (p) => ACCESS.find(([re]) => re.test(p))[1];
const loginUrl = (settings) => (DEV_LOGIN ? `${settings.basePath}/dev-login` : settings.auth.loginUrl);

function notAvailable(res) {
  res.writeHead(403, { 'content-type': MIME['.html'] }).end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not available</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;display:grid;place-content:center;min-height:90vh;text-align:center;color:#23201d;background:#faf6f1;padding:24px}a{color:#c2553f;font-weight:600}</style>
<h1>Not available</h1><p>This page isn't available for your account.</p><p><a href="/">Back to the site</a></p>`);
}

// The stand-in login (DEV_LOGIN=1): pick a made-up guest and get the same cookie the wedding site would set.
function devLogin(req, res, settings) {
  const url = new URL(req.url, 'http://localhost');
  const back = url.searchParams.get('return') || `${settings.basePath}/`;
  const as = url.searchParams.get('as');
  const https = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  if (as === 'out') return res.writeHead(302, { 'set-cookie': sessionCookie('', 0, https), location: `${settings.basePath}/dev-login` }).end();
  if (as && DEV_GUESTS[as]) {
    const g = DEV_GUESTS[as], now = Math.floor(Date.now() / 1000);
    const token = signToken({ ...(g.sub ? { sub: g.sub, guests: [g.sub] } : {}), name: g.name, tags: g.tags, iat: now, exp: now + 30 * 86400 }, SECRET);
    return res.writeHead(302, { 'set-cookie': sessionCookie(token, 30 * 86400, https), location: back.startsWith('/') ? back : '/' }).end();
  }
  const links = Object.entries(DEV_GUESTS).map(([k, g]) => `<li><a href="?as=${k}&return=${encodeURIComponent(back)}">${g.name}</a> <small>${g.tags.join(', ') || 'no tags'}</small></li>`).join('');
  res.writeHead(200, { 'content-type': MIME['.html'] }).end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test login</title>
<style>body{font-family:-apple-system,system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px}li{margin:10px 0}small{color:#888}</style>
<h1>Test login</h1><p>Stand-in for the wedding site's login (DEV_LOGIN=1). Pick who to be:</p><ul>${links}</ul><p><a href="?as=out">Sign out</a></p>`);
}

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
if ((SAVING || PREVIEW) && existsSync(VOTES_FILE)) state = { ...state, ...JSON.parse(readFileSync(VOTES_FILE, 'utf8')) };
function writeJson(file, value) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 1));
  renameSync(file + '.tmp', file);
}
const saveState = () => writeJson(VOTES_FILE, state);

// What the couple shared with family, and what family thought of it. Kept apart from the votes:
//   shared:  [{ kind: 'venue', key }, { kind: 'cluster', key, hub, members: [venue keys] }]
//   ratings: { [guest UUID]: { name, items: { 'venue:<key>': { scores: { [category]: 1-5 }, notes, updated } } } }
// Clusters are stored with their venues, since family can't see the votes they're worked out from.
// In test mode this lives in memory only (until the server restarts).
const FAMILY_FILE = path.join(DATA_DIR, 'family.json');
let family = { shared: [], ratings: {} };
if ((SAVING || PREVIEW) && existsSync(FAMILY_FILE)) family = { ...family, ...JSON.parse(readFileSync(FAMILY_FILE, 'utf8')) };
const saveFamily = () => SAVING && writeJson(FAMILY_FILE, family);
const itemId = (i) => `${i.kind}:${i.key}`;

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
// `page` tells the app which page it is (the demo reuses index.html).
function servePage(res, file, base, page = 'app') {
  const html = readFileSync(path.join(PUBLIC_DIR, file), 'utf8').replace('<base href="/" />', `<base href="${base}/" />\n    <meta name="vetcher-page" content="${page}" />`);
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

    const settings = loadSettings();
    if (DEV_LOGIN && settings.auth.mode === 'token' && p === '/dev-login') return devLogin(req, res, settings);
    const me = identify(req, settings);
    const isApi = p.startsWith('/api/');
    if (!me) return isApi ? sendJson(res, 401, { error: 'Not signed in' }) : redirect(res, `${loginUrl(settings)}?return=${encodeURIComponent(req.url)}`);
    if (!needs(p).some((t) => me.tags.includes(t))) return isApi ? sendJson(res, 403, { error: 'Not available for your account' }) : notAvailable(res);

    if (p === '/api/data' && req.method === 'GET') return sendJson(res, 200, getData());
    if (p === '/api/config' && req.method === 'GET') {
      const { auth, ...shared } = settings; // the guest UUIDs stay on the server
      return sendJson(res, 200, { saving: SAVING, settings: shared, who: { mode: me.mode, name: me.name, tags: me.tags, voter: me.voter } });
    }
    if (p === '/api/state' && req.method === 'GET') return sendJson(res, 200, state);
    // In test mode votes live in the browser tab, so the server refuses them; family data is kept in memory instead.
    if ((p === '/api/vote' || p === '/api/voters') && req.method === 'POST' && !SAVING) return sendJson(res, 403, { error: 'Saving is turned off' });

    // The family portal: what's shared, the rating aspects, and your own ratings (never anyone else's).
    if (p.startsWith('/api/family') && !me.sub) return sendJson(res, 403, { error: 'The family page needs a personal login' });
    if (p === '/api/family' && req.method === 'GET') {
      return sendJson(res, 200, { name: me.name, couple: [state.voters.a, state.voters.b].filter(Boolean), aspects: settings.family.ratingAspects, shared: family.shared, mine: family.ratings[me.sub]?.items || {} });
    }
    // POST { item: { kind, key }, scores: { [category]: 1-5 }, notes } saves your rating of one shared item.
    if (p === '/api/family/rating' && req.method === 'POST') {
      const { item, scores = {}, notes = '' } = await readBody(req);
      if (!item || !family.shared.some((s) => s.kind === item.kind && s.key === item.key)) return sendJson(res, 400, { error: 'That isn’t shared' });
      const categories = settings.family.ratingAspects.map((a) => a.category);
      const clean = Object.fromEntries(Object.entries(scores).filter(([c, n]) => categories.includes(c) && Number.isInteger(n) && n >= 1 && n <= 5));
      if (categories.some((c) => !(c in clean))) return sendJson(res, 400, { error: 'Every category needs a score (notes are optional)' });
      if (typeof notes !== 'string' || notes.length > 4000) return sendJson(res, 400, { error: 'Notes are too long' });
      const mine = (family.ratings[me.sub] ??= { name: me.name, items: {} });
      mine.name = me.name;
      mine.items[itemId(item)] = { scores: clean, notes: notes.trim(), updated: new Date().toISOString() };
      saveFamily();
      return sendJson(res, 200, mine.items);
    }

    // Everyone's ratings, for the couple.
    if (p === '/api/feedback' && req.method === 'GET') return sendJson(res, 200, family.ratings);

    // Share with family (the couple only). POST { items: [...], on: true | false } adds or removes items.
    if (p === '/api/shared' && req.method === 'GET') return sendJson(res, 200, family.shared);
    if (p === '/api/shared' && req.method === 'POST') {
      const { items, on } = await readBody(req);
      const ok = (i) => i && (i.kind === 'venue' || (i.kind === 'cluster' && typeof i.hub === 'string' && Array.isArray(i.members))) && typeof i.key === 'string';
      if (!Array.isArray(items) || !items.every(ok)) return sendJson(res, 400, { error: 'Bad items' });
      const ids = new Set(items.map(itemId));
      family.shared = family.shared.filter((i) => !ids.has(itemId(i)));
      if (on) family.shared.push(...items.map(({ kind, key, hub, members }) => (kind === 'cluster' ? { kind, key, hub, members } : { kind, key })));
      saveFamily();
      return sendJson(res, 200, family.shared);
    }

    if (p === '/api/voters' && req.method === 'POST') {
      const body = await readBody(req);
      // Accounts are claimed once; a name can't be overwritten from the sign-in screen.
      // With token login you can only name your own account.
      for (const id of me.mode === 'token' ? [me.voter].filter(Boolean) : VOTERS) {
        if (typeof body[id] === 'string' && body[id].trim() && !state.voters[id]) state.voters[id] = body[id].trim().slice(0, 40);
      }
      saveState();
      return sendJson(res, 200, state);
    }

    if (p === '/api/vote' && req.method === 'POST') {
      const { voter, stage, key, value } = await readBody(req);
      if (!VOTERS.includes(voter) || !STAGES.includes(stage) || typeof key !== 'string' || !key) return sendJson(res, 400, { error: 'Bad vote' });
      if (me.mode === 'token' && voter !== me.voter) return sendJson(res, 403, { error: 'You can only vote as yourself' });
      if (value === null) delete state[stage][voter][key];
      else if (VALID[stage](value)) state[stage][voter][key] = stage === 'venues' ? { events: value.events, reviewed: !!value.reviewed } : value;
      else return sendJson(res, 400, { error: 'Bad vote value' });
      saveState();
      return sendJson(res, 200, state);
    }

    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
    if (p.startsWith('/photos/')) return serveFile(res, PHOTOS_DIR, p.slice('/photos/'.length), 'public, max-age=3600');
    if (p === '/' || p === '/index.html') return servePage(res, 'index.html', base);
    if (p === '/demo') return redirect(res, `${base}/demo/`);
    if (p === '/demo/') return servePage(res, 'index.html', base, 'demo');
    if (p === '/family') return redirect(res, `${base}/family/`);
    if (p === '/family/') return servePage(res, 'family.html', base);
    return serveFile(res, PUBLIC_DIR, p.slice(1), 'no-cache');
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

// Check the settings and data once now, so a broken settings file stops the server with a clear message.
// They're read again on every request that needs them, so edits apply on the next page load without a restart.
try {
  const settings = loadSettings();
  getData();
  if (settings.auth.mode === 'token' && !SECRET) throw new Error('settings auth.mode is "token" but SESSION_SECRET is not set (the secret shared with the wedding site).');
  if (DEV_LOGIN && settings.auth.mode === 'token') console.log(`DEV_LOGIN is on: test login at ${settings.basePath}/dev-login (never enable this when deployed)`);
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
  console.log(SAVING ? `\nVotes are saved to ${path.relative(ROOT, VOTES_FILE)}\n` : PREVIEW ? `\nPREVIEW: starting from what's saved in ${path.relative(ROOT, DATA_DIR)}/, but nothing is saved.\n` : '\nTEST MODE: nothing is saved. Start with SAVE=1 (npm run start:save) to keep votes.\n');
});
