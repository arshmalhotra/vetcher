#!/usr/bin/env node
// Downloads 10 photos per venue (photos/<key>/NN.jpg) and 8 per region (photos/region--<key>/NN.jpg),
// and writes photos/manifest.json. Photo sets for venues that are no longer in venues.json are deleted.
//
//   node scripts/fetch-photos.mjs                 fetch anything missing or made under older rules
//   node scripts/fetch-photos.mjs --only <key>    just these (comma separated keys; regions are "region--<key>")
//   node scripts/fetch-photos.mjs --force         refetch everything
//   node scripts/fetch-photos.mjs --limit 5       stop after N sets (for testing)
//   node scripts/fetch-photos.mjs --restore       re-download exactly the photos listed in photos/manifest.json
//                                                 (e.g. on a fresh clone, where only the manifest is checked in)
//
// Venue photos are meant to show the venue itself (spaces, grounds, rooms, outside) so you can picture
// your own plans in it. At most WEDDING_MAX of the 10 are allowed to be wedding photos; everything else
// comes from searches without "wedding" in them, and candidates that look like wedding shots (by URL or
// by coming from a wedding directory or photographer page) are kept out of those slots.
//
// Hand-picked links in muse/photos.json are used first (venuePhotos for the venue slots, weddingPhotos for the
// wedding slots); running this again after filling it in refetches just the venues whose links changed.
//
// Search engine: Brave Search API if BRAVE_API_KEY is set (official API, https://brave.com/search/api/).
// Without a key, only the hand-picked links and venue pages are used. Extra engines can be plugged in locally
// from private/search-engines.mjs (git-ignored; export an object of async (query) => [{ url, page }]).
// Each photo's source URL and engine are recorded in the manifest.
// Images are resized with macOS `sips`.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadVenues, loadRegions, PHOTOS_DIR, MANIFEST_FILE, PHOTOS_PER_VENUE, PHOTOS_PER_REGION } from '../lib/venues.mjs';

const run = promisify(execFile);
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

const RULES = 6; // bump when the selection rules change, so older sets get refetched
const WEDDING_MAX = 6; // of 10: the rest show the building, grounds and rooms
const SPACE_POOL = 8; // venue-shot candidates to compare before keeping the most distinct ones
const WEDDING_SPARE = 3; // extra wedding candidates to download in case some turn out to be near-duplicates
const NEAR_DUP = 0.35; // Vision feature-print distance below which two photos count as "the same shot"
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_DIM = 1200;
const CONCURRENCY = 6;
const BLOCKED_HOSTS = /(fbsbx|facebook|instagram|alamy|shutterstock|gettyimages|istockphoto|dreamstime|123rf|depositphotos|agefotostock|tiktok|ytimg|youtube|gstatic|bing\.net|redfin|zillow|realtor\.com|trulia|homes\.com|agilitywriter|aiimage|midjourney)/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|avif)(\?|$)/i;
// Signs that a photo is of a wedding rather than of the venue.
const WEDDING_WORDS = /wedding|bride|groom|couple|ceremony|reception|engage|elope|mehndi|mehendi|sangeet|baraat|haldi|shaadi|nuptial|vows|bridal|newlywed|marriage|mariage|boda|hochzeit/i;
const WEDDING_HOSTS = /weddingwire|theknot|xogrp|zola|herecomestheguide|hctg-images|wedding-spot|weddingspot|partyslate|junebugweddings|stylemepretty|pinimg|pinterest|eventective|weddinghero|wezoree|showit|weddingmaps|marthastewart|brides\.com|shaadi|wedmegood|maharani/i;
const looksLikeWedding = (u) => WEDDING_WORDS.test(u) || WEDDING_HOSTS.test(u);

mkdirSync(PHOTOS_DIR, { recursive: true });
const manifest = existsSync(MANIFEST_FILE) ? JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) : {};
const saveManifest = () => {
  writeFileSync(MANIFEST_FILE + '.tmp', JSON.stringify(manifest, null, 1));
  renameSync(MANIFEST_FILE + '.tmp', MANIFEST_FILE);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, { timeout = 15000, accept = '*/*', headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept, 'accept-language': 'en-US,en;q=0.9', ...headers }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}
const decodeEntities = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x2F;/gi, '/');

// ---------- image search ----------
const engines = {
  async brave(query) {
    const res = await get('https://api.search.brave.com/res/v1/images/search?' + new URLSearchParams({ q: query, count: '50', safesearch: 'strict' }), {
      accept: 'application/json',
      headers: { 'x-subscription-token': process.env.BRAVE_API_KEY },
    });
    return ((await res.json()).results || []).map((r) => ({ url: r.properties?.url, page: r.url || '' })).filter((r) => r.url);
  },
};
const LOCAL_ENGINES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'private', 'search-engines.mjs');
if (existsSync(LOCAL_ENGINES)) Object.assign(engines, (await import(LOCAL_ENGINES)).default);
const ENGINE = process.env.BRAVE_API_KEY ? 'brave' : Object.keys(engines).find((e) => e !== 'brave') || null;
let searchChain = Promise.resolve(); // one search at a time, politely spaced
function imageSearch(query) {
  if (!ENGINE) return Promise.resolve([]);
  const job = searchChain.then(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const results = await engines[ENGINE](query, { get, decodeEntities });
        if (results.length) return results;
      } catch {}
      await sleep(1500 * (attempt + 1));
    }
    return [];
  });
  searchChain = job.then(() => sleep(ENGINE === 'brave' ? 1100 : 400));
  return job;
}

async function ogImage(pageUrl) {
  try {
    const res = await get(pageUrl, { accept: 'text/html', timeout: 12000 });
    if (!/html/.test(res.headers.get('content-type') || '')) return null;
    const html = (await res.text()).slice(0, 400000);
    const m = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    return m ? new URL(decodeEntities(m[1]), pageUrl).href : null;
  } catch {
    return null;
  }
}

// Downloads one image, validates it, converts to a web-sized JPEG. Returns null if unusable.
// Photos already on disk from an earlier run, by source URL, so re-runs don't download them again.
const onDisk = new Map();
for (const [key, entry] of Object.entries(manifest)) for (const p of entry.photos || []) onDisk.set(p.src, path.join(PHOTOS_DIR, key, p.file));

async function grab(url, dest, hashes) {
  const tmp = dest + '.part';
  try {
    if (!/^https?:/i.test(url) || BLOCKED_HOSTS.test(new URL(url).hostname) || /\.(svg|gif)(\?|$)/i.test(url)) return null;
    let buf;
    const local = onDisk.get(url);
    if (local && existsSync(local)) buf = readFileSync(local);
    else {
      const res = await get(url, { accept: 'image/avif,image/webp,image/*,*/*;q=0.8' });
      // Some hosts (e.g. S3 buckets) send real images as application/octet-stream; sips decides below.
      if (!/^(image\/|application\/octet-stream|binary\/octet-stream)/.test(res.headers.get('content-type') || '')) return null;
      buf = Buffer.from(await res.arrayBuffer());
    }
    if (buf.length < 10_000 || buf.length > 30_000_000) return null;
    const hash = createHash('sha1').update(buf).digest('hex');
    if (hashes.has(hash)) return null;
    writeFileSync(tmp, buf);
    const { stdout } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', tmp]);
    const w = +(stdout.match(/pixelWidth: (\d+)/) || [])[1];
    const h = +(stdout.match(/pixelHeight: (\d+)/) || [])[1];
    // Big enough for a phone card: long side 600+, short side 400+ (portrait shots welcome).
    if (!w || !h || Math.max(w, h) < 600 || Math.min(w, h) < 400 || w / h > 2.5 || w / h < 0.5) return null;
    const resize = Math.max(w, h) > MAX_DIM ? ['-Z', String(MAX_DIM)] : [];
    await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', ...resize, tmp, '--out', dest]);
    hashes.add(hash);
    return { w, h };
  } catch {
    return null;
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Visual similarity via Apple Vision (scripts/similarity.swift, compiled on first use). Returns a distance
// matrix for the given files, or null if the helper isn't available (then photos are kept in order).
const SIM_BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '.similarity');
let simReady = null;
async function similarity(files) {
  if (files.length < 2) return null;
  simReady ??= (async () => {
    const src = SIM_BIN.replace(/\.similarity$/, 'similarity.swift');
    if (existsSync(SIM_BIN) && statSync(SIM_BIN).mtimeMs > statSync(src).mtimeMs) return true;
    try {
      await run('swiftc', ['-O', src, '-o', SIM_BIN]);
      return true;
    } catch {
      console.log('   (could not compile scripts/similarity.swift; skipping the near-duplicate check)');
      return false;
    }
  })();
  if (!(await simReady)) return null;
  return new Promise((resolve) => {
    const child = execFile(SIM_BIN, { maxBuffer: 1 << 24 }, (err, stdout) => {
      try {
        resolve(err ? null : JSON.parse(stdout).g);
      } catch {
        resolve(null);
      }
    });
    child.stdin.end(JSON.stringify({ g: files }));
  });
}
const dist = (m, i, j) => (m && m[i][j] >= 0 ? m[i][j] : 1);

// Keeps `count` of the candidates (indexes into the matrix), most distinct first: start with the first
// candidate (the best-ranked pick), then repeatedly add whichever is least like everything kept so far.
function mostDistinct(m, candidates, count, alreadyKept = []) {
  const kept = [...alreadyKept];
  const chosen = [];
  const left = [...candidates];
  while (chosen.length < count && left.length) {
    let best = 0;
    if (kept.length) {
      let bestScore = -1;
      left.forEach((c, i) => {
        const score = Math.min(...kept.map((k) => dist(m, c, k)));
        if (score > bestScore + 1e-9) (bestScore = score), (best = i);
      });
    }
    const [c] = left.splice(best, 1);
    chosen.push(c);
    kept.push(c);
  }
  return chosen.sort((a, b) => a - b); // back in ranked order
}

// item = { key, name, kind, want, links, spaceQueries, weddingQueries }
async function processItem(item) {
  // Build into a scratch folder and only swap it in at the end, so a failed run keeps the old photos.
  const dir = path.join(PHOTOS_DIR, item.key);
  const work = dir + '.new';
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });

  // Curated links from venues.json: wedding-ish pages feed the wedding slots, the rest the venue slots.
  const links = (item.links || []).filter((u) => typeof u === 'string' && /^https?:/i.test(u));
  const curated = (
    await Promise.all(
      links.map(async (u) => {
        const img = IMAGE_EXT.test(u) ? u : await ogImage(u);
        return img ? { url: img, page: u, via: 'photoLinks' } : null;
      })
    )
  ).filter(Boolean);

  const search = async (queries, enough) => {
    const out = [];
    for (const q of queries) {
      out.push(...(await imageSearch(q)).map((r) => ({ ...r, via: ENGINE })));
      if (out.length >= enough) break;
    }
    return out;
  };
  const isWedding = (c) => looksLikeWedding(c.url) || looksLikeWedding(c.page || '');

  const weddingMax = item.kind === 'venue' ? WEDDING_MAX : 0;
  // Hand-picked links from muse/photos.json go first and are trusted as labelled.
  const hand = (list, via) => (list || []).filter((u) => /^https?:/i.test(u || '')).map((url) => ({ url, page: null, via }));
  const pools = {
    space: [...hand(item.handVenue, 'muse'), ...curated.filter((c) => !isWedding(c))],
    wedding: [...hand(item.handWedding, 'muse'), ...curated.filter(isWedding)],
  };

  const hashes = new Set();
  const used = new Set();
  const picked = { space: [], wedding: [] };
  let counter = 0;
  const fill = async (pool, want) => {
    while (picked[pool].length < want && pools[pool].length) {
      const batch = [];
      while (batch.length < want - picked[pool].length && pools[pool].length) {
        const c = pools[pool].shift();
        const bare = c.url.split('?')[0];
        if (rejected.has(c.url)) continue;
        if (!used.has(bare)) (used.add(bare), batch.push(c));
      }
      const results = await Promise.all(
        batch.map(async (c) => {
          const file = `t${++counter}.jpg`;
          const ok = await grab(c.url, path.join(work, file), hashes);
          return ok ? { file, src: c.url, page: c.page || null, via: c.via, wedding: pool === 'wedding', ...ok } : null;
        })
      );
      picked[pool].push(...results.filter(Boolean));
    }
  };
  // Hand-picked and curated links first; only search when they don't fill the set. Venues download a few
  // more candidates than they need so near-duplicate shots can be dropped.
  const spaceSlots = item.want - weddingMax;
  const spaceWant = item.kind === 'venue' ? Math.max(spaceSlots, SPACE_POOL) : item.want;
  const weddingWant = weddingMax ? weddingMax + WEDDING_SPARE : 0;
  await fill('wedding', weddingWant);
  await fill('space', spaceWant);
  // Venues never fall back to web search: its results were too often unrelated (hazmat suits, snakes,
  // world maps). A short set, or an empty "No photos yet" card, beats a wrong one. Regions still search.
  const useSearch = item.kind !== 'venue';
  if (useSearch && picked.wedding.length < weddingMax && item.weddingQueries.length) {
    pools.wedding.push(...(await search(item.weddingQueries, 30)));
    await fill('wedding', weddingMax);
  }
  if (useSearch && picked.space.length < spaceSlots) {
    pools.space.push(...(await search(item.spaceQueries, item.want * 5)).filter((c) => !isWedding(c)));
    await fill('space', spaceSlots);
  }
  // Never pad the venue slots with extra wedding photos; a short set is better than an influenced one.

  // Pick the most distinct venue shots, then wedding shots that don't repeat anything already kept.
  if (item.kind === 'venue') {
    const all = [...picked.space, ...picked.wedding];
    const m = await similarity(all.map((p) => path.join(work, p.file)));
    const spaceIdx = picked.space.map((_, i) => i);
    const keepSpace = mostDistinct(m, spaceIdx, spaceSlots);
    const wedIdx = picked.wedding.map((_, i) => picked.space.length + i);
    const keepWed = [];
    const px = (i) => (all[i].w || 0) * (all[i].h || 0);
    const dupes = [];
    for (const w of wedIdx) {
      // A repeat of a venue shot is dropped. A repeat of a kept wedding shot keeps whichever copy is larger,
      // in the earlier one's place; the other becomes a dupe.
      if (keepSpace.some((k) => dist(m, w, k) < NEAR_DUP)) { dupes.push(w); continue; }
      const twin = keepWed.findIndex((k) => dist(m, w, k) < NEAR_DUP);
      if (twin >= 0) {
        if (px(w) > px(keepWed[twin])) { dupes.push(keepWed[twin]); keepWed[twin] = w; } else dupes.push(w);
        continue;
      }
      if (keepWed.length < weddingMax) keepWed.push(w);
    }
    // No padding with near-duplicates: a repeat shot leaves its slot empty for a new hand-picked link.
    item.weddingDupes = dupes.map((w) => all[w].src);
    const order = new Map(keepWed.map((w, i) => [w, i]));
    keepWed.sort((a, b) => order.get(a) - order.get(b));
    picked.space = keepSpace.map((i) => all[i]);
    picked.wedding = keepWed.map((i) => all[i]);
  }

  // Venue shots first; the wedding photos go to the end of the carousel.
  const ordered = [...picked.space, ...picked.wedding].slice(0, item.want);
  const photos = ordered.map((p, i) => {
    const file = String(i + 1).padStart(2, '0') + '.jpg';
    renameSync(path.join(work, p.file), path.join(work, file));
    return { file, src: p.src, page: p.page, via: p.via, wedding: p.wedding, w: p.w, h: p.h };
  });
  for (const f of readdirSync(work)) if (f.startsWith('t')) rmSync(path.join(work, f), { force: true });

  if (photos.length || !existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
    renameSync(work, dir);
    manifest[item.key] = { name: item.name, rules: RULES, hand: item.handSig, photos, ...(item.weddingDupes?.length ? { weddingDupes: item.weddingDupes } : {}) };
    saveManifest();
  } else {
    rmSync(work, { recursive: true, force: true });
  }
  return photos.length;
}

const venues = loadVenues();
// muse/photos.json: { "<venue key>": { venuePhotos: [url, ...], weddingPhotos: [url, ...] } }, filled in by hand.
const HAND_FILE = path.join(path.dirname(PHOTOS_DIR), 'muse', 'photos.json');
const handPicked = existsSync(HAND_FILE) ? JSON.parse(readFileSync(HAND_FILE, 'utf8')) : {};
// muse/rejected-photos.json: image URLs reviewed and found wrong (logos, maps, unrelated shots). Never used.
const REJECTED_FILE = path.join(path.dirname(HAND_FILE), 'rejected-photos.json');
const rejected = new Set(existsSync(REJECTED_FILE) ? JSON.parse(readFileSync(REJECTED_FILE, 'utf8')) : []);
const items = [
  ...loadRegions(venues).map((r) => ({
    key: `region--${r.key}`, name: r.name, kind: 'area', want: PHOTOS_PER_REGION, links: [],
    spaceQueries: [r.photoQuery, `${r.place} scenery`, `${r.place} landscape travel`], weddingQueries: [],
  })),
  ...venues.map((v) => {
    const place = v.city || v.region.replace(/[/(].*/, '').trim();
    const name = v.name.replace(/\s*\([^)]*\)/g, '');
    const spaceQueries = [`${name} ${place}`, `${name} ${place} ballroom event space`, `${name} ${place} exterior grounds`];
    if (v.hasLodging) spaceQueries.push(`${name} ${place} hotel lobby room`);
    const handVenue = (handPicked[v.key]?.venuePhotos || []).filter(Boolean);
    const handWedding = [...(handPicked[v.key]?.weddingPhotos || []), ...(handPicked[v.key]?.extraPhotos || [])].filter(Boolean);
    const handSig = handVenue.length || handWedding.length ? createHash('sha1').update(JSON.stringify([handVenue, handWedding])).digest('hex').slice(0, 10) : null;
    return { key: v.key, name: v.name, kind: 'venue', want: PHOTOS_PER_VENUE, links: v.photoLinks, spaceQueries, weddingQueries: [`${name} ${place} wedding`, `${name} ${place} wedding reception ceremony`], handVenue, handWedding, handSig };
  }),
];

// Remove photo sets that no longer belong to anything.
const valid = new Set(items.map((i) => i.key));
for (const key of Object.keys(manifest)) if (!valid.has(key)) delete manifest[key];
for (const d of readdirSync(PHOTOS_DIR, { withFileTypes: true })) {
  if (d.isDirectory() && !valid.has(d.name)) rmSync(path.join(PHOTOS_DIR, d.name), { recursive: true, force: true });
}
saveManifest();

if (flag('--restore')) {
  const jobs = Object.entries(manifest).flatMap(([key, entry]) =>
    (entry.photos || []).filter((p) => !existsSync(path.join(PHOTOS_DIR, key, p.file))).map((p) => ({ key, p }))
  );
  console.log(`${jobs.length} photos to restore`);
  const failed = [];
  let restored = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let job; (job = jobs.shift()); ) {
        mkdirSync(path.join(PHOTOS_DIR, job.key), { recursive: true });
        if (await grab(job.p.src, path.join(PHOTOS_DIR, job.key, job.p.file), new Set())) restored++;
        else failed.push(`${job.key}/${job.p.file}  ${job.p.src}`);
      }
    })
  );
  console.log(`Restored ${restored}.` + (failed.length ? ` ${failed.length} links no longer work (run without --restore to refill those sets):\n  ${failed.join('\n  ')}` : ''));
  process.exit(0);
}

const only = opt('--only')?.split(',');
const limit = +(opt('--limit') || Infinity);
const todo = items
  .filter((i) => {
    if (only) return only.includes(i.key);
    if (flag('--force')) return true;
    const m = manifest[i.key];
    if (!m || !existsSync(path.join(PHOTOS_DIR, i.key, '01.jpg'))) return true;
    // Regions were never wedding-heavy, so keep them. Venues are redone under new rules or new hand-picked links.
    return i.kind === 'venue' && (m.rules !== RULES || (m.hand || null) !== i.handSig);
  })
  .slice(0, limit);

console.log(`${todo.length} of ${items.length} photo sets to fetch (search: ${ENGINE || 'off, hand-picked links only'})`);
let done = 0;
const short = [];
const queue = [...todo];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let item; (item = queue.shift()); ) {
      let n = 0;
      try {
        n = await processItem(item);
      } catch (e) {
        console.log(`   ! ${item.key}: ${e.message}`);
      }
      if (n < item.want) short.push(`${item.key} (${n})`);
      const w = manifest[item.key]?.photos.filter((p) => p.wedding).length ?? 0;
      console.log(`[${++done}/${todo.length}] ${String(n).padStart(2)} photos (${w} wedding)  ${item.name}`);
    }
  })
);
console.log(short.length ? `\nCame up short (${short.length}): ${short.join(', ')}` : '\nEverything has a full set.');
