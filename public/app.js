// Venue Tinder front end. Plain DOM, no build step.
//
// Three stages, each person voting separately:
//   1. Regions   like / pass. A region is only eliminated when both people pass on it.
//   2. Venues    reject (0 events) or say how many events you could hold there:
//                1-3 = part of a walkable cluster, 4-5 = single venue for everything.
//                Venues where the two of you landed in different categories come back once for review.
//   3. Clusters  built from the venues: a hub hotel plus considered venues within walking distance. Yes / no.

const app = document.getElementById('app');
const WALK_MIN = 10; // longest walk, in minutes of real walking route, for two venues to share a cluster
const WALK_KM = 0.65; // fallback when no walking route is on file: straight-line distance treated as walkable
const MINOR_AIRPORTS = ['STS', 'SAF', 'MRY', 'CHO', 'FLG', 'SWF', 'HPN', 'ISP', 'TVC', 'YTZ', 'ELM'];
const STAGES = ['regions', 'venues', 'clusters'];

let venues = [], regions = [], airports = {}, walks = {};
let venueBy = {}, regionBy = {};
let state = { voters: { a: '', b: '' }, regions: { a: {}, b: {} }, venues: { a: {}, b: {} }, clusters: { a: {}, b: {} } };
// Who is signed in on this device: 'a' | 'b' | null.
let me = null;
// When the server runs without saving (the default), everything lives in this browser tab only:
// accounts and votes go to sessionStorage and disappear when the tab is closed.
let saving = false;
const TEST_KEY = 'venueTinder.testSession.v2';
const store = () => (saving ? localStorage : sessionStorage);
let view = 'swipe'; // 'swipe' | 'lists'
let listStage = 'regions';
let listTab = {};
let detailEl = null, modalEl = null, topCard = null;
let D = null; // derived progress for the signed-in person, rebuilt on every render
const history = []; // for undo: [{ stage, key, prev }]

// ---------- helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(3)) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const api = async (path, body) => {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
};
// Sends a change to the server, or applies it to the tab-only test session when saving is off.
async function save(path, body) {
  if (saving) return api(path, body);
  if (path === '/api/voters') for (const id of ['a', 'b']) if (body[id]?.trim() && !state.voters[id]) state.voters[id] = body[id].trim().slice(0, 40);
  if (path === '/api/vote') {
    if (body.value === null) delete state[body.stage][body.voter][body.key];
    else state[body.stage][body.voter][body.key] = body.value;
  }
  sessionStorage.setItem(TEST_KEY, JSON.stringify(state));
  return state;
}
const refreshState = async () => (saving ? api('/api/state').catch(() => state) : state);
const otherOf = (who) => (who === 'a' ? 'b' : 'a');
const other = () => otherOf(me);
const nameOf = (who) => state.voters[who] || 'Your partner';
const has = (x) => x != null && String(x).trim() !== '';
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fmt = (x) => (x == null ? '–' : (Math.round(x * 10) / 10).toString());
const plural = (n, word, suffix = 's') => `${n} ${word}${n === 1 ? '' : suffix}`;
function km(a, b) {
  const rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
// Walking time between two venues: the routed time from travel.json when there is one, otherwise an
// estimate from straight-line distance (1.3x for real streets, 80 m per minute).
function walkBetween(a, b) {
  const routed = walks[[a.key, b.key].sort().join('|')];
  const d = km([a.lat, a.lng], [b.lat, b.lng]);
  if (routed != null) return { min: routed, real: true, ok: routed <= WALK_MIN };
  return { min: Math.max(1, Math.round((d * 1.3) / 0.08)), real: false, ok: d <= WALK_KM };
}
const walkText = (w) => `${w.real ? '' : '~'}${w.min} min walk`;

// ---------- votes ----------
const regionVote = (who, key) => state.regions[who]?.[key] ?? null; // 'yes' | 'no'
const venueVote = (who, key) => state.venues[who]?.[key] ?? null; // { events, reviewed }
const eventsOf = (who, key) => venueVote(who, key)?.events ?? null;
const clusterVote = (who, key) => state.clusters[who]?.[key] ?? null; // 'yes' | 'no'
const category = (events) => (events == null ? null : events === 0 ? 'no' : events <= 3 ? 'cluster' : 'single');
const eventsLabel = (events) => (events == null ? 'not rated' : events === 0 ? 'Rejected' : plural(events, 'event'));
const yesNoLabel = (v) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'not voted');
const voteClass = (v) => (v == null ? '' : v === 'yes' || v > 0 ? 'yes' : 'no');

// 'both' | 'mine' | 'theirs' (liked by one or both), 'out' (both passed), 'pending' (someone hasn't voted)
function regionStatus(key, who = me) {
  const m = regionVote(who, key), t = regionVote(otherOf(who), key);
  if (!m || !t) return 'pending';
  if (m === 'yes' && t === 'yes') return 'both';
  return m === 'yes' ? 'mine' : t === 'yes' ? 'theirs' : 'out';
}

// Clusters: every considered venue that has rooms and is in someone's 1-3 pile acts as a hub, joined by every
// other considered venue within walking distance. A + B and B + A are deliberately both produced.
function computeClusters(active) {
  const considered = active.filter((v) => eventsOf('a', v.key) > 0 && eventsOf('b', v.key) > 0 && v.lat != null);
  const clusters = [];
  for (const hub of considered) {
    const inClusterPile = ['a', 'b'].some((w) => category(eventsOf(w, hub.key)) === 'cluster');
    if (!hub.hasLodging || !inClusterPile) continue;
    const members = considered
      .filter((v) => v !== hub)
      .map((v) => ({ venue: v, walk: walkBetween(hub, v) }))
      .filter((m) => m.walk.ok)
      .sort((x, y) => x.walk.min - y.walk.min);
    if (!members.length) continue;
    clusters.push({ key: [hub.key, ...members.map((m) => m.venue.key).sort()].join('+'), hub, members, region: regionBy[hub.regionKey] });
  }
  return clusters;
}

// A stable pseudo-random number per venue, used to shuffle the venue deck. Change SHUFFLE_SEED to reshuffle.
const SHUFFLE_SEED = 'venue-tinder-1';
function shuffleRank(key) {
  let h = 2166136261;
  for (const ch of SHUFFLE_SEED + key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// Where `who` is in the process and what is left for them to do.
function derive(who) {
  const o = otherOf(who);
  const d = { who };
  d.regionsLeft = regions.filter((r) => !regionVote(who, r.key));
  d.partnerRegionsLeft = regions.filter((r) => !regionVote(o, r.key)).length;
  const rank = { both: 0, mine: 1, theirs: 2 };
  d.active = venues
    .filter((v) => regionStatus(v.regionKey, who) in rank)
    // Regions you both liked first, then yours, then your partner's; shuffled within each group. The shuffle is
    // fixed per venue (not re-rolled on every refresh), so the deck doesn't jump around between sessions.
    .sort((x, y) => rank[regionStatus(x.regionKey, who)] - rank[regionStatus(y.regionKey, who)] || shuffleRank(x.key) - shuffleRank(y.key));
  d.venuesLeft = d.active.filter((v) => !venueVote(who, v.key));
  d.partnerVenuesLeft = d.active.filter((v) => !venueVote(o, v.key)).length;
  const mismatched = (v) => eventsOf(who, v.key) != null && eventsOf(o, v.key) != null && category(eventsOf(who, v.key)) !== category(eventsOf(o, v.key));
  d.mismatches = d.active.filter(mismatched);
  d.reviewLeft = d.mismatches.filter((v) => !venueVote(who, v.key).reviewed);
  d.partnerReviewLeft = d.mismatches.filter((v) => !venueVote(o, v.key).reviewed).length;
  const venuesSettled = !d.regionsLeft.length && !d.partnerRegionsLeft && !d.venuesLeft.length && !d.partnerVenuesLeft && !d.reviewLeft.length && !d.partnerReviewLeft;
  d.clusters = venuesSettled ? computeClusters(d.active) : [];
  d.clustersLeft = d.clusters.filter((c) => !clusterVote(who, c.key));

  const step = (stage, items, done, total) => ({ stage, waiting: false, items, done, total });
  const wait = (stage, text) => ({ stage, waiting: true, text, items: [] });
  if (d.regionsLeft.length) d.now = step('regions', d.regionsLeft.map((r) => ({ kind: 'region', key: r.key })), regions.length - d.regionsLeft.length, regions.length);
  else if (d.partnerRegionsLeft) d.now = wait('regions', `${nameOf(o)} still has ${plural(d.partnerRegionsLeft, 'region')} to go. Venues open up once you have both finished regions.`);
  else if (d.venuesLeft.length) d.now = step('venues', d.venuesLeft.map((v) => ({ kind: 'venue', key: v.key })), d.active.length - d.venuesLeft.length, d.active.length);
  else if (d.partnerVenuesLeft) d.now = wait('venues', `${nameOf(o)} still has ${plural(d.partnerVenuesLeft, 'venue')} to rate. After that you'll each review any venues you rated differently.`);
  else if (d.reviewLeft.length) d.now = { ...step('venues', d.reviewLeft.map((v) => ({ kind: 'venue', key: v.key })), d.mismatches.length - d.reviewLeft.length, d.mismatches.length), review: true };
  else if (d.partnerReviewLeft) d.now = wait('venues', `${nameOf(o)} still has ${plural(d.partnerReviewLeft, 'mismatch', 'es')} to review. Clusters are built once that's done.`);
  else if (d.clustersLeft.length) d.now = step('clusters', d.clustersLeft.map((c) => ({ kind: 'cluster', key: c.key })), d.clusters.length - d.clustersLeft.length, d.clusters.length);
  else d.now = { stage: 'done', waiting: false, items: [] };
  return d;
}

async function castVote(stage, key, value, record = true) {
  const prev = state[stage][me][key] ?? null;
  if (stage === 'venues' && value) {
    // Re-rating a venue your partner has already rated means you've seen their answer: that counts as the review.
    value = { events: value.events, reviewed: value.reviewed ?? (prev != null && eventsOf(other(), key) != null) };
  }
  if (record) history.push({ stage, key, prev });
  if (value === null) delete state[stage][me][key];
  else state[stage][me][key] = value;
  try {
    state = await save('/api/vote', { voter: me, stage, key, value });
  } catch (err) {
    alert('Could not save that: ' + err.message);
  }
}
async function undo() {
  const last = history.pop();
  if (!last) return;
  await castVote(last.stage, last.key, last.prev, false);
  render();
}

// ---------- item lookups shared by cards, details and lists ----------
const clusterByKey = (key) => D.clusters.find((c) => c.key === key);
const getItem = ({ kind, key }) => (kind === 'region' ? regionBy[key] : kind === 'venue' ? venueBy[key] : clusterByKey(key));
function nearestAirport(v) {
  const region = regionBy[v.regionKey];
  let codes = (region.airports || []).filter((c) => airports[c]);
  if (codes.some((c) => !MINOR_AIRPORTS.includes(c))) codes = codes.filter((c) => !MINOR_AIRPORTS.includes(c));
  if (!codes.length) return null;
  if (v.drive) return { code: v.drive.airport, name: airports[v.drive.airport]?.[0], minutes: v.drive.min, miles: Math.round(v.drive.km * 0.621), real: true };
  if (v.lat == null) return { code: codes[0], name: airports[codes[0]][0] };
  const best = codes.map((code) => ({ code, name: airports[code][0], km: km([v.lat, v.lng], [airports[code][1], airports[code][2]]) })).sort((x, y) => x.km - y.km)[0];
  const road = best.km * 1.35, speed = road < 25 ? 40 : road < 90 ? 65 : 85;
  return { ...best, miles: Math.round(best.km * 0.621), minutes: Math.max(10, Math.round(((road / speed) * 60) / 5) * 5) };
}
function clusterPhotos(c) {
  // Hub first, then round-robin through the other venues, labelled so you know whose space you're looking at.
  const sets = [c.hub, ...c.members.map((m) => m.venue)].map((v) => v.photos.map((p) => ({ ...p, label: v.name })));
  const out = [];
  for (let i = 0; out.length < 10 && sets.some((s) => s[i]); i++) for (const s of sets) if (s[i] && out.length < 10) out.push(s[i]);
  return out;
}
const lodgingPill = (v) => (v.hasLodging ? `Hotel · ${v.rooms} rooms` : v.hasLodging === false ? 'Event venue · no rooms' : 'Venue');
const placeLine = (v) => [v.city, v.region].filter(Boolean).join(' · ');
function regionFlag(v) {
  const s = regionStatus(v.regionKey);
  return s === 'mine' ? 'Only you liked this region' : s === 'theirs' ? `Only ${nameOf(other())} liked this region` : null;
}
function mismatchFlag(v) {
  const m = eventsOf(me, v.key), t = eventsOf(other(), v.key);
  if (m == null || t == null || category(m) === category(t)) return null;
  const said = (e) => (e === 0 ? 'no' : plural(e, 'event'));
  return `${nameOf(other())} said ${said(t)} · you said ${said(m)}`;
}

// ---------- photo card ----------
function cardSpec({ kind, key }) {
  if (kind === 'region') {
    const r = regionBy[key];
    return { photos: r.photos, pill: `Region · ${plural(r.stats.count, 'venue')}`, title: r.name, lines: [r.hasAirport ? '✈ Has airport' : r.transit ? '🚗 No airport in town' : null, r.transit].filter(Boolean) };
  }
  if (kind === 'venue') {
    const v = venueBy[key];
    return { photos: v.photos, pill: lodgingPill(v), title: v.name, lines: ['📍 ' + placeLine(v)], flags: [mismatchFlag(v), regionFlag(v)].filter(Boolean) };
  }
  const c = clusterByKey(key);
  return {
    photos: clusterPhotos(c), labelled: true, pill: `Cluster · ${plural(c.members.length + 1, 'venue')}`, title: c.hub.name,
    lines: ['+ ' + c.members.map((m) => m.venue.name).join(' + '), '📍 ' + placeLine(c.hub)],
    flags: [regionFlag(c.hub)].filter(Boolean),
  };
}
function makeCard(item) {
  const spec = cardSpec(item);
  let index = 0;
  const photos = spec.photos || [];
  const img = h('img', { class: 'photo', alt: '', draggable: 'false' });
  const bars = h('div', { class: 'bars' }, photos.length > 1 ? photos.map(() => h('i')) : []);
  const shot = h('div', { class: 'shot-label' });
  const el = h(
    'div',
    { class: 'card' },
    photos.length ? img : h('div', { class: 'placeholder' }, 'No photos yet'),
    bars,
    spec.labelled && photos.length ? shot : null,
    h('div', { class: 'shade' }),
    h(
      'div',
      { class: 'meta' },
      (spec.flags || []).map((f) => h('div', { class: 'flag' }, '⚑ ' + f)),
      h('div', { class: 'pill' }, spec.pill),
      h('h2', {}, spec.title),
      spec.lines.map((line, i) => h('div', { class: i === 0 ? 'region' : 'sub' }, line))
    ),
    h('div', { class: 'stamp yes' }, item.kind === 'venue' ? 'CONSIDER' : 'YES'),
    h('div', { class: 'stamp no' }, 'NOPE')
  );
  const show = (i) => {
    if (!photos.length) return;
    index = Math.max(0, Math.min(photos.length - 1, i));
    img.src = photos[index].url;
    [...bars.children].forEach((b, n) => b.classList.toggle('on', n === index));
    shot.textContent = photos[index].label || '';
    if (photos[index + 1]) new Image().src = photos[index + 1].url;
  };
  show(0);
  return { el, item, step: (d) => show(index + d) };
}

// ---------- rating ----------
// Venues: "consider" asks how many events. Everything else is a plain yes / no.
function askEvents(v, current, onPick, onCancel) {
  closeModal();
  const pick = (n) => { closeModal(); onPick(n); };
  const btn = (n) => h('button', { class: 'num' + (current === n ? ' on' : ''), onclick: () => pick(n) }, String(n));
  modalEl = h(
    'div',
    { class: 'modal-wrap', onclick: (e) => { if (e.target === modalEl) { closeModal(); onCancel?.(); } } },
    h(
      'div',
      { class: 'modal' },
      h('h3', {}, 'How many events could you see here?'),
      h('p', {}, v.name),
      h('div', { class: 'num-group' }, h('div', { class: 'nums' }, btn(1), btn(2), btn(3)), h('small', {}, 'One stop in a walkable cluster of venues')),
      h('div', { class: 'num-group' }, h('div', { class: 'nums' }, btn(4), btn(5)), h('small', {}, 'Single venue for (nearly) everything. 4 usually means all but the welcome party.')),
      h('button', { class: 'btn ghost', onclick: () => { closeModal(); onCancel?.(); } }, 'Cancel')
    )
  );
  document.body.append(modalEl);
}
function closeModal() {
  modalEl?.remove();
  modalEl = null;
}
// Resolves a yes/no gesture on an item into a stored vote. Calls done(false) if the person backed out.
function rate(item, yes, done) {
  const stage = item.kind + 's';
  if (item.kind !== 'venue') return castVote(stage, item.key, yes ? 'yes' : 'no').then(() => done(true));
  if (!yes) return castVote('venues', item.key, { events: 0 }).then(() => done(true));
  askEvents(venueBy[item.key], eventsOf(me, item.key), (n) => castVote('venues', item.key, { events: n }).then(() => done(true)), () => done(false));
}

function flyOut(card, yes) {
  card.leaving = true;
  card.el.querySelector(yes ? '.stamp.yes' : '.stamp.no').style.opacity = 1;
  card.el.classList.add('fly');
  card.el.style.transform = yes ? 'translate(140%, -6%) rotate(24deg)' : 'translate(-140%, -6%) rotate(-24deg)';
}
function resetCard(card) {
  card.el.classList.add('settle');
  card.el.style.transform = '';
  card.el.querySelectorAll('.stamp').forEach((s) => (s.style.opacity = 0));
}
function swipeTop(yes) {
  if (!topCard || topCard.leaving || modalEl) return;
  const card = topCard;
  const needsModal = card.item.kind === 'venue' && yes;
  if (!needsModal) flyOut(card, yes);
  rate(card.item, yes, (voted) => {
    if (!voted) return resetCard(card);
    if (needsModal) flyOut(card, yes);
    setTimeout(render, 260);
  });
}

function attachDrag(card) {
  const el = card.el;
  let start = null;
  const yesStamp = el.querySelector('.stamp.yes'), noStamp = el.querySelector('.stamp.no');
  el.addEventListener('pointerdown', (e) => {
    if (card.leaving || e.target.closest('.info-btn')) return;
    start = { x: e.clientX, y: e.clientY };
    el.setPointerCapture(e.pointerId);
    el.classList.remove('settle');
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    yesStamp.style.opacity = Math.max(0, Math.min(1, dx / 100));
    noStamp.style.opacity = Math.max(0, Math.min(1, -dx / 100));
  });
  const end = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    if (Math.hypot(dx, dy) < 8) {
      // A tap: the bottom of the card opens the details, the rest flips through photos.
      const r = el.getBoundingClientRect();
      if (e.clientY > r.bottom - r.height * 0.28) openDetail(card.item);
      else card.step(e.clientX < r.left + r.width / 2 ? -1 : 1);
      el.style.transform = '';
      return;
    }
    if (dx > 110) return swipeTop(true);
    if (dx < -110) return swipeTop(false);
    resetCard(card);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- swipe view ----------
const STAGE_TITLE = { regions: 'Regions', venues: 'Venues', clusters: 'Clusters' };
function stepper() {
  const current = D.now.stage === 'done' ? 3 : STAGES.indexOf(D.now.stage);
  return h('div', { class: 'stepper' }, STAGES.map((s, i) => h('span', { class: i < current ? 'done' : i === current ? 'on' : '' }, `${i + 1} ${STAGE_TITLE[s]}`)));
}
function testFill(who, label) {
  if (saving) return null;
  return h('button', { class: 'test-fill', onclick: () => randomFill(who) }, label);
}
function swipeView() {
  const now = D.now;
  const deck = h('div', { class: 'deck' });
  topCard = null;
  if (now.stage === 'done') {
    deck.append(h('div', { class: 'empty' }, h('b', {}, 'That’s everything'), D.clusters.length ? 'You’ve both been through every region, venue and cluster.' : 'No clusters came out of your venue picks, so there is nothing left to vote on.', h('button', { class: 'btn', onclick: () => go('lists') }, 'See the results')));
    return h('div', { class: 'deck-view' }, stepper(), deck);
  }
  if (now.waiting) {
    deck.append(h('div', { class: 'empty' }, h('b', {}, state.voters[other()] ? `Waiting for ${nameOf(other())}` : 'Waiting for your partner to sign in'), state.voters[other()] ? now.text : 'The second account hasn’t been created yet. The next stage opens once you have both finished this one.', saving ? h('button', { class: 'btn ghost', onclick: async () => { state = await refreshState(); render(); } }, 'Check again') : h('p', {}, 'Test mode: tap your name to sign out and sign in as the other person, or:'), state.voters[other()] ? testFill(other(), `Test: fill in ${nameOf(other())}’s side at random`) : null));
    return h('div', { class: 'deck-view' }, stepper(), deck);
  }
  if (now.items[1]) {
    const behind = makeCard(now.items[1]);
    behind.el.classList.add('behind');
    deck.append(behind.el);
  }
  topCard = makeCard(now.items[0]);
  topCard.el.append(h('button', { class: 'info-btn', 'aria-label': 'Details', onclick: () => openDetail(now.items[0]) }, 'i'));
  attachDrag(topCard);
  deck.append(topCard.el);
  const what = now.review ? 'mismatches reviewed' : `${now.stage} done`;
  return h(
    'div',
    { class: 'deck-view' },
    stepper(),
    now.review ? h('div', { class: 'review-note' }, `You and ${nameOf(other())} rated these differently. Have another look, then rate again (the same answer is fine).`) : null,
    deck,
    h('div', { class: 'progress' }, `${now.done} of ${now.total} ${what}`, testFill(me, 'Test: fill in the rest at random')),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'act undo', title: 'Undo', disabled: !history.length, onclick: undo }, '↺'),
      h('button', { class: 'act no', title: 'No (←)', onclick: () => swipeTop(false) }, '✕'),
      h('button', { class: 'act yes', title: 'Yes (→)', onclick: () => swipeTop(true) }, '♥'),
      h('div', { class: 'spacer' })
    )
  );
}

// Test mode only: random answers for whatever stage `who` is on, so the later stages can be tried quickly.
function randomFill(who) {
  const d = derive(who);
  const pick = (...weighted) => { let r = Math.random(); for (const [p, v] of weighted) if ((r -= p) < 0) return v; return weighted.at(-1)[1]; };
  for (const item of d.now.items) {
    if (item.kind === 'region') state.regions[who][item.key] = pick([0.6, 'yes'], [0.4, 'no']);
    else if (item.kind === 'cluster') state.clusters[who][item.key] = pick([0.5, 'yes'], [0.5, 'no']);
    else if (d.now.review) state.venues[who][item.key].reviewed = true;
    else state.venues[who][item.key] = { events: pick([0.35, 0], [0.15, 1], [0.15, 2], [0.15, 3], [0.1, 4], [0.1, 5]), reviewed: false };
  }
  sessionStorage.setItem(TEST_KEY, JSON.stringify(state));
  history.length = 0;
  render();
}

// ---------- lists ----------
// Your partner's answer only shows on things you have already voted on yourself.
const seen = { region: (k) => regionVote(me, k), venue: (k) => venueVote(me, k), cluster: (k) => clusterVote(me, k) };
function listDefs() {
  const o = other(), their = nameOf(o);
  const ev = (who, v) => eventsOf(who, v.key);
  const both = (v, cat) => category(ev(me, v)) === cat && category(ev(o, v)) === cat;
  const clustered = new Set(D.clusters.flatMap((c) => [c.hub.key, ...c.members.map((m) => m.venue.key)]));
  return {
    regions: {
      items: regions.map((r) => ({ kind: 'region', key: r.key })),
      sort: (x, y) => regionBy[y.key].stats.score - regionBy[x.key].stats.score,
      tabs: [
        ['both', 'Both liked', 'You both want to look here. These venues come first.', (i) => regionStatus(i.key) === 'both'],
        ['mine', 'Only me', `You liked these, ${their} passed. Their venues are still in the deck, flagged.`, (i) => regionStatus(i.key) === 'mine'],
        ['theirs', `Only ${their}`, `${their} liked these, you passed. Their venues are still in the deck, flagged.`, (i) => regionStatus(i.key) === 'theirs'],
        ['out', 'Eliminated', 'You both passed. Venues here are dropped.', (i) => regionStatus(i.key) === 'out'],
        ['pending', 'Undecided', 'One of you hasn’t voted on these yet.', (i) => regionStatus(i.key) === 'pending' && regionVote(me, i.key)],
      ],
    },
    venues: {
      items: D.active.map((v) => ({ kind: 'venue', key: v.key })),
      sort: (x, y) => venueBy[y.key].score - venueBy[x.key].score,
      tabs: [
        ['single', 'All-in-one', 'You both said 4–5 events: single-venue candidates.', (i) => both(venueBy[i.key], 'single')],
        ['cluster', 'Cluster pile', 'You both said 1–3 events: these get combined into clusters.', (i) => both(venueBy[i.key], 'cluster')],
        ['mismatch', 'Mismatched', 'You put these in different categories.', (i) => D.mismatches.includes(venueBy[i.key])],
        ['mine', 'My picks', 'Everything you’d hold at least one event at.', (i) => ev(me, venueBy[i.key]) > 0],
        ['theirs', `${their}’s picks`, `Everything ${their} would hold at least one event at (that you have rated too).`, (i) => ev(me, venueBy[i.key]) != null && ev(o, venueBy[i.key]) > 0],
        ['orphans', 'No cluster nearby', 'In the 1–3 pile, but nothing else you’re considering is within walking distance (or it has no known location).', (i) => D.clusters.length > 0 && both(venueBy[i.key], 'cluster') && !clustered.has(i.key)],
        ['no', 'Rejected', 'You said no. Tap to change your mind.', (i) => ev(me, venueBy[i.key]) === 0],
      ],
    },
    clusters: {
      items: D.clusters.map((c) => ({ kind: 'cluster', key: c.key })),
      sort: () => 0,
      tabs: [
        ['both', 'Matches', 'You both said yes to these clusters.', (i) => clusterVote(me, i.key) === 'yes' && clusterVote(o, i.key) === 'yes'],
        ['mine', 'My yeses', 'Every cluster you said yes to.', (i) => clusterVote(me, i.key) === 'yes'],
        ['theirs', `${their}’s yeses`, `Clusters ${their} said yes to (that you have voted on too).`, (i) => clusterVote(me, i.key) && clusterVote(o, i.key) === 'yes'],
        ['all', 'All', D.clusters.length ? 'Every cluster built from your venue picks.' : 'Clusters are built once you have both finished venues and reviewed any mismatches.', () => true],
      ],
    },
  };
}
function voteTags(item) {
  const tag = (who) => {
    const hidden = who !== me && !seen[item.kind](item.key);
    const v = item.kind === 'region' ? regionVote(who, item.key) : item.kind === 'venue' ? eventsOf(who, item.key) : clusterVote(who, item.key);
    const text = hidden ? 'hidden until you vote' : item.kind === 'venue' ? eventsLabel(v) : yesNoLabel(v);
    return h('span', { class: 'vote-tag ' + (hidden ? '' : voteClass(v)) }, `${nameOf(who)}: ${text}`);
  };
  return h('div', { class: 'votes' }, tag(me), tag(other()));
}
function listRow(item) {
  const spec = cardSpec(item);
  const obj = getItem(item);
  const sub = item.kind === 'region' ? `${plural(obj.stats.count, 'venue')} · avg ${fmt(obj.stats.score)}` : item.kind === 'venue' ? `${placeLine(obj)} · ${fmt(obj.score)}` : spec.lines[0];
  return h('button', { class: 'row', onclick: () => openDetail(item) }, spec.photos[0] ? h('img', { src: spec.photos[0].url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }), h('div', { class: 'body' }, h('h3', {}, spec.title), h('div', { class: 'region' }, sub), voteTags(item)));
}
function listsView() {
  const defs = listDefs();
  const def = defs[listStage];
  const tabId = def.tabs.some((t) => t[0] === listTab[listStage]) ? listTab[listStage] : def.tabs[0][0];
  const rowsFor = (t) => def.items.filter(t[3]);
  const tab = def.tabs.find((t) => t[0] === tabId);
  const rows = rowsFor(tab).sort(def.sort);
  return h(
    'div',
    { class: 'lists' },
    h('div', { class: 'stepper pick' }, STAGES.map((s) => h('button', { class: s === listStage ? 'on' : '', onclick: () => { listStage = s; render(); } }, STAGE_TITLE[s]))),
    h('div', { class: 'chips' }, def.tabs.map((t) => h('button', { class: 'chip' + (t[0] === tabId ? ' on' : ''), onclick: () => { listTab[listStage] = t[0]; render(); } }, t[1], h('span', {}, String(rowsFor(t).length))))),
    h('div', { class: 'list' }, h('div', { class: 'hint' }, tab[2]), rows.length ? rows.map(listRow) : h('div', { class: 'hint' }, 'Nothing here yet.'))
  );
}

// ---------- details ----------
const section = (title, ...kids) => (kids.flat(3).some(Boolean) ? h('section', {}, h('h2', {}, title), kids) : null);
const fact = (text, cls = '') => h('span', { class: 'fact ' + cls }, text);
const kv = (pairs) => h('div', { class: 'kv' }, pairs.filter(([, v]) => has(v)).map(([k, v]) => h('div', {}, h('b', {}, k), String(v))));
const scoreBars = (pairs) => h('div', { class: 'scores' }, pairs.filter(([, v]) => v != null).map(([label, v]) => h('div', { class: 'score' }, label, h('div', { class: 'track' }, h('i', { style: `width:${(v / 5) * 100}%` })), h('b', {}, fmt(v)))));
const linkChip = (text, href) => h('a', { class: 'fact', href, target: '_blank', rel: 'noopener' }, text + ' ↗');

// A Leaflet map with one dot per venue. `points` = [{ lat, lng, label, hub }]
function dotMap(points) {
  points = points.filter((p) => p.lat != null);
  if (!points.length || !window.L) return null;
  const el = h('div', { class: 'map' });
  setTimeout(() => {
    const map = L.map(el, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    for (const p of points) {
      L.circleMarker([p.lat, p.lng], { radius: p.hub ? 10 : 7, color: '#fff', weight: 2, fillColor: p.hub ? '#c2553f' : '#2f6f9e', fillOpacity: 1 }).addTo(map).bindTooltip(p.label, { permanent: points.length <= 6, direction: 'top', offset: [0, -8] });
    }
    map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])).pad(0.25), { maxZoom: 16 });
  }, 60);
  return el;
}
// Google Maps driving directions from the airport, embedded.
function directionsMap(v, airport) {
  const dest = encodeURIComponent(v.lat != null ? `${v.name}, ${v.city || regionBy[v.regionKey].place}` : v.geocodeQuery || v.name);
  const from = airport ? encodeURIComponent(`${airport.code} airport`) : null;
  return [
    h('iframe', { class: 'map', loading: 'lazy', referrerpolicy: 'no-referrer', title: 'Map', src: from ? `https://www.google.com/maps?saddr=${from}&daddr=${dest}&output=embed` : `https://www.google.com/maps?q=${dest}&output=embed` }),
    h('div', { class: 'map-row' }, linkChip('Open in Google Maps', from ? `https://www.google.com/maps/dir/?api=1&origin=${from}&destination=${dest}&travelmode=driving` : `https://www.google.com/maps/search/?api=1&query=${dest}`)),
  ];
}
// Researched rate notes look like "KAYAK - most expensive month July $674/night - https://...": show the URL as a link.
function rateNote(note) {
  if (!note) return null;
  const url = (note.match(/https?:\/\/\S+/) || [])[0];
  const text = note.replace(/\s*-?\s*https?:\/\/\S+/, '').trim();
  return h('p', { class: 'note' }, 'Researched separately: ', text, url ? [' · ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'source')] : null);
}
function gettingThere(v) {
  const region = regionBy[v.regionKey];
  const a = nearestAirport(v);
  const hardness = v.access >= 4.5 ? 'Very easy' : v.access >= 3.5 ? 'Easy' : v.access >= 2.5 ? 'Takes some effort' : 'Hard';
  return section(
    'Getting there',
    h('div', { class: 'facts' }, fact(`${hardness} · access ${fmt(v.access)}/5`, v.access >= 3.5 ? 'good' : v.access < 2.5 ? 'bad' : 'warn'), a?.minutes ? fact(a.real ? `${a.minutes} min drive from ${a.code} (${a.miles} mi)` : `≈ ${a.minutes} min drive from ${a.code} (estimate)`) : null),
    region.transit ? h('p', { class: 'note' }, `${region.name}: ${region.transit}`) : null,
    directionsMap(v, a)
  );
}

function regionDetail(r) {
  const s = r.stats;
  const list = venues.filter((v) => v.regionKey === r.key).sort((x, y) => y.score - x.score);
  return [
    h('div', { class: 'facts' }, fact(plural(s.count, 'venue')), fact(`★ ${fmt(s.score)} average`), r.hasAirport ? fact('✈ Has airport', 'good') : r.transit ? fact('No airport in town', 'warn') : null, s.rate ? fact(`🛏 ${s.rate}`) : null),
    section('About this region', r.blurb ? h('p', { class: 'bio' }, r.blurb) : null),
    section('Getting there', r.transit ? h('p', { class: 'bio' }, r.transit) : h('p', { class: 'note' }, 'No travel notes for this region yet (add it to regions.json).'), s.drive ? h('p', { class: 'note' }, `Routed drive from the nearest major airport to your ${s.drive.n} located venues here: typically ${s.drive.median} min (shortest ${s.drive.min}, longest ${s.drive.max}).`) : null),
    section(
      'What’s on your list here',
      kv([
        ['Venues', `${s.count} total · ${s.lodging} with rooms on site · ${s.count - s.lodging} event-only or unknown`],
        ['Indian weddings', `${s.documented} documented at the venue · ${s.directories} more listed on Indian-wedding directories`],
        ['Can fit everyone', s.fits ? `${s.fits} confirmed to fit all guests` : null],
        ['Nightly rates', s.rate ? `${s.rate} (from the ${s.rated} venues with a researched rate)` : 'Not researched yet'],
        ['Where', s.cities],
      ])
    ),
    section('Average scores', scoreBars([['Overall', s.score], ['Indoor backup', s.indoor], ['Visuals', s.visuals], ['Activities', s.activities], ['Access', s.access]])),
    section('Top venues', h('div', { class: 'table' }, list.slice(0, 6).map((v) => h('button', { class: 'trow', onclick: () => openDetail({ kind: 'venue', key: v.key }) }, h('span', {}, v.name), h('b', {}, fmt(v.score)))))),
    section('Map', dotMap(list.map((v) => ({ lat: v.lat, lng: v.lng, label: v.name })))),
  ];
}
function venueDetail(v) {
  const links = (v.photoLinks || []).filter((u) => typeof u === 'string' && /^https?:/i.test(u));
  const documented = /^documented/i.test(v.indianWeddings || '');
  return [
    h('div', { class: 'facts' }, fact(lodgingPill(v)), fact(`★ ${fmt(v.score)}`), has(v.estNightlyRate) ? fact(`🛏 ${v.estNightlyRate} / night`) : null, documented ? fact('Indian weddings hosted', 'good') : null, v.fitsAllGuests ? fact('Fits all guests', 'good') : null),
    [mismatchFlag(v), regionFlag(v)].filter(Boolean).map((f) => h('div', { class: 'flag block' }, '⚑ ' + f)),
    section('About', h('p', { class: 'bio' }, v.summary), has(v.type) ? h('p', { class: 'note' }, v.type) : null),
    section('Estimated nightly rate', h('p', { class: 'bio' }, has(v.estNightlyRate) ? v.estNightlyRate : v.rateNote ? 'No standard nightly rate.' : v.hasLodging ? 'Not researched yet.' : 'No rooms on site; guests would stay nearby.'), rateNote(v.rateNote)),
    gettingThere(v),
    section('The fine print', kv([['Rooms', v.rooms], ['Largest space', v.maxCapacity ? `${v.maxCapacity} guests` : null], ['Capacity notes', v.capacityNote], ['Indian weddings', v.indianWeddings], ['Found via', v.source]])),
    section('Scores', scoreBars([['Overall', v.score], ['Indoor backup', v.indoor], ['Visuals', v.visuals], ['Activities', v.activities], ['Access', v.access]])),
    section('More photos and sources', links.length ? h('div', { class: 'links' }, links.map((u) => linkChip(new URL(u).hostname.replace(/^www\./i, '').toLowerCase(), u))) : null),
  ];
}
function clusterDetail(c) {
  const hub = c.hub, o = other();
  const all = [{ venue: hub }, ...c.members];
  const far = Math.max(...c.members.map((m) => m.walk.min));
  const allReal = c.members.every((m) => m.walk.real);
  const total = (who) => all.reduce((n, m) => n + (eventsOf(who, m.venue.key) || 0), 0);
  return [
    h('div', { class: 'facts' }, fact(plural(all.length, 'venue')), fact(`Stay at ${hub.name}`), has(hub.estNightlyRate) ? fact(`🛏 ${hub.estNightlyRate} / night`) : null, fact(`All within ${allReal ? '' : '~'}${far} min walk`, 'good')),
    regionFlag(hub) ? h('div', { class: 'flag block' }, '⚑ ' + regionFlag(hub)) : null,
    section('About', h('p', { class: 'bio' }, `Everyone stays at ${hub.name} (${hub.rooms} rooms) and walks to ${c.members.length === 1 ? c.members[0].venue.name : `${c.members.length} other venues`}, the farthest about ${far} minutes away. Between them you rated enough space for ${total(me)} events (you) and ${total(o)} (${nameOf(o)}).`), h('p', { class: 'bio' }, hub.summary)),
    section(
      'Venues and how many events you each picked',
      h(
        'div',
        { class: 'table' },
        h('div', { class: 'trow head' }, h('span', {}, 'Venue'), h('b', {}, 'You'), h('b', {}, nameOf(o))),
        all.map((m) => h('button', { class: 'trow', onclick: () => openDetail({ kind: 'venue', key: m.venue.key }) }, h('span', {}, m.venue.name, h('small', {}, !m.walk ? `Hub · ${m.venue.rooms} rooms` : `${walkText(m.walk)}${m.venue.hasLodging ? ` · ${m.venue.rooms} rooms` : ''}`)), h('b', {}, String(eventsOf(me, m.venue.key))), h('b', {}, String(eventsOf(o, m.venue.key)))))
      )
    ),
    section('Hub hotel nightly rate', h('p', { class: 'bio' }, has(hub.estNightlyRate) ? `${hub.estNightlyRate} at ${hub.name}` : `Not researched yet for ${hub.name}.`)),
    section('Where everything is', dotMap(all.map((m) => ({ lat: m.venue.lat, lng: m.venue.lng, label: m.venue.name, hub: m.venue === hub }))), h('p', { class: 'note' }, allReal ? 'Red is the hub hotel. Walking times follow real walking routes (OpenStreetMap).' : 'Red is the hub hotel. Times marked ~ are estimated from straight-line distance.')),
    gettingThere(hub),
  ];
}

const detailStack = [];
function openDetail(item) {
  if (!getItem(item)) return;
  if (detailEl) detailStack.push(detailEl.item);
  showDetail(item);
}
function showDetail(item) {
  detailEl?.remove();
  const obj = getItem(item);
  const spec = cardSpec(item);
  const card = makeCard(item);
  card.el.addEventListener('click', (e) => {
    const r = card.el.getBoundingClientRect();
    card.step(e.clientX < r.left + r.width / 2 ? -1 : 1);
  });
  const mine = item.kind === 'region' ? regionVote(me, item.key) : item.kind === 'venue' ? eventsOf(me, item.key) : clusterVote(me, item.key);
  const theirs = item.kind === 'region' ? regionVote(other(), item.key) : item.kind === 'venue' ? eventsOf(other(), item.key) : clusterVote(other(), item.key);
  const label = (v) => (item.kind === 'venue' ? eventsLabel(v) : yesNoLabel(v));
  const vote = (yes) => rate(item, yes, (voted) => voted && closeDetail(true));
  const body = item.kind === 'region' ? regionDetail(obj) : item.kind === 'venue' ? venueDetail(obj) : clusterDetail(obj);
  detailEl = h(
    'div',
    { class: 'detail' },
    h(
      'div',
      { class: 'scroll' },
      h('div', { class: 'hero' }, card.el, h('button', { class: 'close', 'aria-label': 'Back', onclick: () => closeDetail() }, detailStack.length ? '←' : '↓')),
      h('div', { class: 'content' }, h('h1', {}, item.kind === 'cluster' ? `${spec.title} ${spec.lines[0]}` : spec.title), h('div', { class: 'region' }, item.kind === 'region' ? 'Region' : '📍 ' + placeLine(item.kind === 'venue' ? obj : obj.hub)), body)
    ),
    mine != null ? h('div', { class: 'partner-note' }, `You: ${label(mine)} · ${nameOf(other())}: ${label(theirs)}`) : null,
    h('div', { class: 'actions' }, h('button', { class: 'act no' + (mine === 'no' || mine === 0 ? ' on' : ''), onclick: () => vote(false) }, '✕'), h('button', { class: 'act yes' + (mine === 'yes' || mine > 0 ? ' on' : ''), onclick: () => vote(true) }, item.kind === 'venue' && mine > 0 ? String(mine) : '♥'))
  );
  detailEl.item = item;
  document.body.append(detailEl);
}
function closeDetail(all = false) {
  if (!detailEl) return;
  const back = all ? null : detailStack.pop();
  if (all) detailStack.length = 0;
  if (back) return showDetail(back);
  detailEl.remove();
  detailEl = null;
  render();
}

// ---------- sign in ----------
// No passwords: typing a name pulls up that account. There are two accounts; a new name claims a free one.
const sameName = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
function signInView() {
  const input = h('input', { placeholder: 'Your name', autocomplete: 'off', autocapitalize: 'words' });
  const msg = h('p', {});
  let pending = null; // name waiting for "create this account?" confirmation
  const button = h('button', { class: 'btn', type: 'submit' }, 'Continue');
  input.addEventListener('input', () => { pending = null; msg.textContent = ''; button.textContent = 'Continue'; });
  return h(
    'form',
    {
      class: 'setup',
      onsubmit: async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        state = await refreshState();
        const existing = ['a', 'b'].find((id) => state.voters[id] && sameName(state.voters[id], name));
        if (existing) return setMe(existing);
        const free = ['a', 'b'].find((id) => !state.voters[id]);
        if (!free) return void (msg.textContent = `No account called “${name}”. The two accounts are ${state.voters.a} and ${state.voters.b}.`);
        if (pending !== name) {
          pending = name;
          msg.textContent = `No account called “${name}” yet.`;
          button.textContent = `Create “${name}”`;
          return;
        }
        try {
          state = await save('/api/voters', { [free]: name });
          setMe(free);
        } catch (err) {
          msg.textContent = err.message;
        }
      },
    },
    h('h1', {}, '💍 Venue Tinder'),
    h('p', {}, 'Regions first, then venues, then clusters. Vote separately and see where you agree.'),
    input,
    button,
    msg,
    saving ? null : h('p', { class: 'test-note' }, 'Test mode: nothing is saved. Accounts and votes last until you close this tab.')
  );
}
function setMe(id) {
  me = id;
  if (id) store().setItem('venueTinder.me', id);
  else store().removeItem('venueTinder.me');
  history.length = 0;
  view = 'swipe';
  render();
}

// ---------- shell ----------
async function go(next) {
  view = next;
  state = await refreshState();
  if (next === 'lists' && D && D.now.stage !== 'done') listStage = D.now.stage;
  render();
}
function render() {
  if (!me || !state.voters[me]) {
    app.replaceChildren(signInView());
    app.querySelector('input')?.focus();
    return;
  }
  D = derive(me);
  app.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('button', { class: 'who', title: 'Sign out', onclick: () => { if (confirm(`Sign out of ${state.voters[me]}’s account?`)) setMe(null); } }, h('span', { class: 'avatar' }, state.voters[me][0].toUpperCase()), state.voters[me]),
      h('nav', { class: 'tabs' }, h('button', { class: view === 'swipe' ? 'on' : '', onclick: () => go('swipe') }, 'Swipe'), h('button', { class: view === 'lists' ? 'on' : '', onclick: () => go('lists') }, 'Lists'))
    ),
    saving ? null : h('div', { class: 'test-banner' }, 'Test mode · nothing is saved'),
    view === 'swipe' ? swipeView() : listsView()
  );
}

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  if (modalEl) {
    if (e.key === 'Escape') modalEl.click();
    else if (/^[1-5]$/.test(e.key)) [...modalEl.querySelectorAll('.num')].find((b) => b.textContent === e.key)?.click();
    return;
  }
  if (detailEl) {
    if (e.key === 'Escape') closeDetail();
    return;
  }
  if (view !== 'swipe' || !topCard) return;
  const keys = { ArrowRight: () => swipeTop(true), ArrowLeft: () => swipeTop(false), ' ': () => topCard.step(1), Enter: () => openDetail(topCard.item), i: () => openDetail(topCard.item), z: undo, Backspace: undo };
  if (keys[e.key]) (e.preventDefault(), keys[e.key]());
});

// Pick up the other person's progress while you're waiting on them or reading the lists.
setInterval(async () => {
  if (!saving || !me || detailEl || modalEl || document.hidden || !(view === 'lists' || D?.now.waiting)) return;
  const fresh = await api('/api/state').catch(() => null);
  if (fresh && JSON.stringify(fresh) !== JSON.stringify(state)) (state = fresh), render();
}, 15000);

function regionStats(r) {
  const list = venues.filter((v) => v.regionKey === r.key);
  const mean = (f) => avg(list.map((v) => v[f]).filter((x) => typeof x === 'number'));
  const rates = list.flatMap((v) => (String(v.estNightlyRate || '').match(/\d[\d,]*/g) || []).map((n) => +n.replace(/,/g, '')));
  const cities = Object.entries(list.reduce((m, v) => (v.city ? ((m[v.city] = (m[v.city] || 0) + 1), m) : m), {})).sort((x, y) => y[1] - x[1]);
  const drives = list.map((v) => v.drive?.min).filter((x) => x != null).sort((x, y) => x - y);
  return {
    drive: drives.length ? { median: drives[Math.floor(drives.length / 2)], min: drives[0], max: drives.at(-1), n: drives.length } : null,
    count: list.length, lodging: list.filter((v) => v.hasLodging).length, fits: list.filter((v) => v.fitsAllGuests).length,
    documented: list.filter((v) => /^documented/i.test(v.indianWeddings || '')).length, directories: list.filter((v) => /^listed/i.test(v.indianWeddings || '')).length,
    score: mean('score'), indoor: mean('indoor'), visuals: mean('visuals'), activities: mean('activities'), access: mean('access'),
    rate: rates.length ? `$${Math.min(...rates)}–${Math.max(...rates)} a night` : null, rated: list.filter((v) => has(v.estNightlyRate)).length,
    cities: cities.length ? cities.slice(0, 6).map(([c, n]) => `${c} (${n})`).join(', ') + (cities.length > 6 ? ` and ${cities.length - 6} more` : '') : null,
  };
}

(async function init() {
  try {
    let data, config;
    [data, state, config] = await Promise.all([api('/api/data'), api('/api/state'), api('/api/config')]);
    ({ venues, airports, walks } = data);
    venueBy = Object.fromEntries(venues.map((v) => [v.key, v]));
    // Biggest decisions first: regions with the most venues lead the deck.
    regions = data.regions.map((r) => ({ ...r, stats: regionStats(r) })).sort((x, y) => y.stats.count - x.stats.count);
    regionBy = Object.fromEntries(regions.map((r) => [r.key, r]));
    saving = config.saving;
    if (!saving) {
      const session = JSON.parse(sessionStorage.getItem(TEST_KEY) || 'null');
      if (session) state = session;
    }
    const fromLink = new URLSearchParams(location.search).get('me');
    me = ['a', 'b'].includes(fromLink) ? fromLink : store().getItem('venueTinder.me');
    render();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Can’t load'), h('p', {}, err.message)));
  }
})();
