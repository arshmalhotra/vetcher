// The family portal (/family/): rate the venues and clusters the couple shared, on the aspects in settings.json
// (family.ratingAspects), with notes. Only the couple sees the answers. Needs token login, since that's how one
// family member is told from another (README: Family portal and demo).
//
// Two screens: the list of shared items, and one item's page (photos, details, your rating). The item on show
// is in the URL hash (#venue:<key>), so the phone's back button works.
import { h } from './core/dom.js';
import { api } from './core/api.js';
import { venueBy, setData, setSettings, setWho } from './core/store.js';
import { plural } from './core/format.js';
import { walkBetween, walkText } from './core/geo.js';
import { clusterPhotos } from './core/clusters.js';
import { photoCard } from './components/card.js';
import { section, fact } from './components/detail-parts.js';
import { dotMap } from './components/map.js';
import { regionStats } from './views/regions.js';
import { venueDetail, placeLine, lodgingPill, gettingThere } from './views/venues.js';

const app = document.getElementById('app');
let fam = null; // { name, couple, aspects, shared, mine }
const idOf = (i) => `${i.kind}:${i.key}`;
// Links to an item (or back to the list with ''). Spelled out from the base, because a bare '#…' would resolve
// against <base href> and leave the family page.
const linkTo = (id) => 'family/#' + id;

// A shared item with its venues looked up. Clusters come with their hub and walkable venues.
function resolve(item) {
  if (item.kind === 'venue') return venueBy[item.key] ? { ...item, venue: venueBy[item.key] } : null;
  const hub = venueBy[item.hub];
  const members = item.members.map((k) => venueBy[k]).filter(Boolean).map((venue) => ({ venue, walk: walkBetween(hub, venue) }));
  return hub ? { ...item, hub, members } : null;
}
const titleOf = (r) => (r.kind === 'venue' ? r.venue.name : `${r.hub.name} + ${r.members.map((m) => m.venue.name).join(' + ')}`);
const regionOf = (r) => (r.kind === 'venue' ? r.venue : r.hub).region;
const photosOf = (r) => (r.kind === 'venue' ? r.venue.photos : clusterPhotos(r));
const items = () => fam.shared.map(resolve).filter(Boolean);
const ratingOf = (r) => fam.mine[idOf(r)];
const isRated = (r) => Object.keys(ratingOf(r)?.scores || {}).length > 0;

// ---------- the list ----------
function listScreen() {
  const all = items().sort((x, y) => regionOf(x).localeCompare(regionOf(y)) || titleOf(x).localeCompare(titleOf(y)));
  const done = all.filter(isRated).length;
  const couple = fam.couple.length ? fam.couple.join(' & ') : 'The couple';
  const rows = [];
  let heading = null;
  for (const r of all) {
    if (regionOf(r) !== heading) rows.push(h('div', { class: 'group' }, (heading = regionOf(r))));
    const photo = photosOf(r)[0];
    rows.push(
      h(
        'a',
        { class: 'row', href: linkTo(idOf(r)) },
        photo ? h('img', { src: photo.url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }),
        h(
          'div',
          { class: 'body' },
          h('h3', {}, titleOf(r)),
          h('div', { class: 'region' }, r.kind === 'cluster' ? `Cluster · ${plural(r.members.length + 1, 'venue')} within walking distance` : placeLine(r.venue)),
          h('div', { class: 'votes' }, isRated(r) ? h('span', { class: 'vote-tag yes' }, '✓ Rated') : h('span', { class: 'vote-tag' }, 'Not rated yet'))
        )
      )
    );
  }
  return h(
    'div',
    { class: 'family' },
    h('header', { class: 'fam-head' }, h('h1', {}, `Hi, ${fam.name}`), h('p', {}, `${couple} shortlisted these places for the wedding and would love your thoughts. Rate each one on ${fam.aspects.map((a) => a.category.toLowerCase()).join(', ')}, and add a note if you like. Only they see your answers.`), h('div', { class: 'fam-progress' }, all.length ? `${done} of ${all.length} rated` : '')),
    all.length ? h('div', { class: 'list' }, rows) : h('p', { class: 'hint' }, 'Nothing has been shared with you yet. Check back soon.')
  );
}

// ---------- one item ----------
function clusterBody(r) {
  const all = [{ venue: r.hub }, ...r.members];
  const far = Math.max(...r.members.map((m) => m.walk.min));
  return [
    h('div', { class: 'facts' }, fact(plural(all.length, 'venue')), r.hub.hasLodging ? fact(`Stay at ${r.hub.name}`) : null, fact(`All within ${r.members.every((m) => m.walk.real) ? '' : '~'}${far} min walk`, 'good')),
    section('About', h('p', { class: 'bio' }, `A group of venues close enough to walk between, so different events can happen in different places. ${r.hub.hasLodging ? `Everyone would stay at ${r.hub.name}.` : ''}`), h('p', { class: 'bio' }, r.hub.summary)),
    section('The venues', h('div', { class: 'table' }, all.map((m) => h('div', { class: 'trow' }, h('span', {}, m.venue.name, h('small', {}, [m.walk ? walkText(m.walk) : 'Main venue', lodgingPill(m.venue)].join(' · ')), m.venue.summary ? h('small', {}, m.venue.summary) : null))))),
    section('Where everything is', dotMap(all.map((m) => ({ lat: m.venue.lat, lng: m.venue.lng, label: m.venue.name, hub: m.venue === r.hub })))),
    gettingThere(r.hub),
  ];
}

function ratingForm(r, onSaved) {
  const saved = ratingOf(r) || { scores: {}, notes: '' };
  const scores = { ...saved.scores };
  const status = h('span', { class: 'fam-status' }, isRated(r) ? 'Saved' : '');
  const notes = h('textarea', { rows: '4', placeholder: 'Anything you loved, or anything that worries you?' });
  notes.value = saved.notes || '';
  const saveBtn = h('button', { class: 'btn', onclick: save });
  const paint = () => {
    // Every category needs a score before it can be saved; notes are optional.
    const missing = fam.aspects.filter((a) => !scores[a.category]).length;
    saveBtn.disabled = missing > 0;
    saveBtn.textContent = missing ? `Save (${plural(missing, 'score')} to go)` : 'Save';
  };
  const aspect = (a) => {
    const btns = [1, 2, 3, 4, 5].map((n) => h('button', { class: 'score-btn' + (scores[a.category] === n ? ' on' : ''), 'aria-label': `${a.category} ${n} of 5`, onclick: () => { scores[a.category] = n; btns.forEach((b, i) => b.classList.toggle('on', i + 1 === n)); status.textContent = ''; paint(); } }, String(n)));
    return h('div', { class: 'aspect' }, h('div', { class: 'aspect-name' }, a.category), h('p', { class: 'note' }, a.description), h('div', { class: 'score-btns' }, btns));
  };
  async function save() {
    saveBtn.disabled = true;
    try {
      fam.mine = await api('/api/family/rating', { item: { kind: r.kind, key: r.key }, scores, notes: notes.value });
      status.textContent = 'Saved';
      onSaved();
    } catch (err) {
      status.textContent = 'Couldn’t save: ' + err.message;
    }
    paint();
  }
  notes.addEventListener('input', () => (status.textContent = ''));
  paint();
  return h('section', { class: 'rate', id: 'rate' }, h('h2', {}, 'Your rating'), fam.aspects.map(aspect), h('div', { class: 'aspect' }, h('div', { class: 'aspect-name' }, 'Notes'), notes), h('div', { class: 'rate-actions' }, saveBtn, status));
}

function itemScreen(r) {
  const card = photoCard({ photos: photosOf(r), pill: r.kind === 'cluster' ? 'Cluster' : lodgingPill(r.venue), title: titleOf(r), lines: [], labelled: r.kind === 'cluster' }, '');
  card.el.addEventListener('click', (e) => { const b = card.el.getBoundingClientRect(); card.step(e.clientX < b.left + b.width / 2 ? -1 : 1); });
  const next = () => items().find((x) => !isRated(x) && idOf(x) !== idOf(r));
  const after = h('div', { class: 'fam-next' });
  const showNext = () => {
    const n = next();
    after.replaceChildren(n ? h('a', { class: 'btn ghost', href: linkTo(idOf(n)) }, 'Next: ' + titleOf(n)) : h('a', { class: 'btn ghost', href: linkTo('') }, 'Back to the list'));
  };
  if (isRated(r)) showNext();
  return h(
    'div',
    { class: 'detail fam-item' },
    h(
      'div',
      { class: 'scroll' },
      h('div', { class: 'hero' }, card.el, h('a', { class: 'close', href: linkTo(''), 'aria-label': 'Back to the list' }, '←')),
      h(
        'div',
        { class: 'content' },
        h('h1', {}, titleOf(r)),
        h('div', { class: 'region' }, '📍 ' + placeLine(r.kind === 'venue' ? r.venue : r.hub)),
        h('div', { class: 'share-row' }, h('a', { class: 'share-btn', href: '#rate', onclick: (e) => (e.preventDefault(), document.getElementById('rate').scrollIntoView({ behavior: 'smooth' })) }, isRated(r) ? 'Your rating ↓' : 'Rate it ↓')),
        r.kind === 'venue' ? venueDetail(r.venue) : clusterBody(r),
        ratingForm(r, showNext),
        after
      )
    )
  );
}

function render() {
  const id = decodeURIComponent(location.hash.slice(1));
  const r = id && items().find((x) => idOf(x) === id);
  app.replaceChildren(r ? itemScreen(r) : listScreen());
  if (!r) window.scrollTo(0, 0);
}

(async function init() {
  try {
    const [data, config] = await Promise.all([api('/api/data'), api('/api/config')]);
    setSettings(config.settings);
    setWho(config.who);
    if (config.who.mode !== 'token') {
      app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Family page'), h('p', {}, 'This page needs token login (settings auth.mode "token"), so each family member can be told apart.')));
      return;
    }
    setData({ venues: data.venues, airports: data.airports, walks: data.walks, regions: data.regions.map((r) => ({ ...r, stats: regionStats(r, data.venues) })) });
    fam = await api('/api/family');
    addEventListener('hashchange', render);
    render();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Can’t load'), h('p', {}, err.message)));
  }
})();
