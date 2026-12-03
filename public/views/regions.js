// Regions: the first stage. Like or pass (or tick them off a list, with regions.swipeEnabled: false); a region is eliminated when you both
// pass, or when either of you does with regions.eliminateWhen "either".
import { h } from '../core/dom.js';
import { regions, venues, regionBy, me, settings } from '../core/store.js';
import { has, avg, fmt, plural } from '../core/format.js';
import { other, nameOf, regionVote, regionStatus, yesNoLabel } from '../core/votes.js';
import { defineKind } from '../core/kinds.js';
import { section, fact, kv, scoreBars } from '../components/detail-parts.js';
import { dotMap } from '../components/map.js';
import { openDetail } from '../components/detail-sheet.js';
import { capacityFit } from './venues.js';

// Summary numbers for a region's card and details, worked out once at start-up.
export function regionStats(r, venues) {
  const list = venues.filter((v) => v.regionKey === r.key);
  const mean = (f) => avg(list.map((v) => v[f]).filter((x) => typeof x === 'number'));
  const rates = list.flatMap((v) => (String(v.estNightlyRate || '').match(/\d[\d,]*/g) || []).map((n) => +n.replace(/,/g, '')));
  const cities = Object.entries(list.reduce((m, v) => (v.city ? ((m[v.city] = (m[v.city] || 0) + 1), m) : m), {})).sort((x, y) => y[1] - x[1]);
  const drives = list.map((v) => v.drive?.min).filter((x) => x != null).sort((x, y) => x - y);
  return {
    drive: drives.length ? { median: drives[Math.floor(drives.length / 2)], min: drives[0], max: drives.at(-1), n: drives.length } : null,
    count: list.length, lodging: list.filter((v) => v.hasLodging).length,
    fit: { fits: list.filter((v) => capacityFit(v) === 'fits').length, small: list.filter((v) => capacityFit(v) === 'small').length, unknown: list.filter((v) => capacityFit(v) === 'unknown').length },
    documented: list.filter((v) => /^documented/i.test(v.indianWeddings || '')).length, directories: list.filter((v) => /^listed/i.test(v.indianWeddings || '')).length,
    score: mean('score'), indoor: mean('indoor'), visuals: mean('visuals'), activities: mean('activities'), access: mean('access'),
    rate: rates.length ? `$${Math.min(...rates)}–${Math.max(...rates)} a night` : null, rated: list.filter((v) => has(v.estNightlyRate)).length,
    cities: cities.length ? cities.slice(0, 6).map(([c, n]) => `${c} (${n})`).join(', ') + (cities.length > 6 ? ` and ${cities.length - 6} more` : '') : null,
  };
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
        ['Fits your guests', settings.guestCount ? [`${s.fit.fits} fit ${settings.guestCount} guests`, s.fit.small && `${s.fit.small} too small`, s.fit.unknown && `${s.fit.unknown} capacity unknown`].filter(Boolean).join(' · ') : null],
        ['Nightly rates', s.rate ? `${s.rate} (from the ${s.rated} venues with a researched rate)` : 'Not researched yet'],
        ['Where', s.cities],
      ])
    ),
    section('Average scores', scoreBars([['Overall', s.score], ['Indoor backup', s.indoor], ['Visuals', s.visuals], ['Activities', s.activities], ['Access', s.access]])),
    section('Top venues', h('div', { class: 'table' }, list.slice(0, 6).map((v) => h('button', { class: 'trow', onclick: () => openDetail({ kind: 'venue', key: v.key }) }, h('span', {}, v.name), h('b', {}, fmt(v.score)))))),
    section('Map', dotMap(list.map((v) => ({ lat: v.lat, lng: v.lng, label: v.name })))),
  ];
}

function regionLists() {
  const their = nameOf(other());
  return {
    items: regions.map((r) => ({ kind: 'region', key: r.key })),
    sort: (x, y) => regionBy[y.key].stats.score - regionBy[x.key].stats.score,
    tabs: [
      ['both', 'Both liked', 'You both want to look here. These venues come first.', (i) => regionStatus(i.key) === 'both'],
      ['mine', 'Only me', `You liked these, ${their} passed. Their venues are still in the deck, flagged.`, (i) => regionStatus(i.key) === 'mine'],
      ['theirs', `Only ${their}`, `${their} liked these, you passed. Their venues are still in the deck, flagged.`, (i) => regionStatus(i.key) === 'theirs'],
      ['out', 'Eliminated', settings.regions.eliminateWhen === 'either' ? 'At least one of you passed. Venues here are dropped.' : 'You both passed. Venues here are dropped.', (i) => regionStatus(i.key) === 'out'],
      ['pending', 'Undecided', 'One of you hasn’t voted on these yet.', (i) => regionStatus(i.key) === 'pending' && regionVote(me, i.key)],
    ],
  };
}

defineKind('region', {
  stage: 'regions',
  get: (key) => regionBy[key],
  vote: regionVote,
  label: yesNoLabel,
  card: (r) => ({ photos: r.photos, pill: `Region · ${plural(r.stats.count, 'venue')}`, title: r.name, lines: [r.hasAirport ? '✈ Has airport' : r.transit ? '🚗 No airport in town' : null, r.transit].filter(Boolean) }),
  yesStamp: 'YES',
  heading: (r, spec) => ({ title: spec.title, sub: 'Region' }),
  detail: regionDetail,
  listLine: (r) => `${plural(r.stats.count, 'venue')} · avg ${fmt(r.stats.score)}`,
  lists: regionLists,
});
