// Venues: the second stage. Pass = 0 events; "consider" asks how many events (up to clusters.maxEventsPerVenue
// = cluster pile, more = single-venue candidate). A match means you both landed in the same category.
// With clusters off it's a plain yes / no.
import { h } from '../core/dom.js';
import { venueBy, regionBy, me, D, settings } from '../core/store.js';
import { has, fmt, plural } from '../core/format.js';
import { other, nameOf, eventsOf, eventsLabel, category, regionStatus } from '../core/votes.js';
import { nearestAirport } from '../core/geo.js';
import { defineKind } from '../core/kinds.js';
import { section, fact, flag, kv, scoreBars, linkChip } from '../components/detail-parts.js';
import { directionsMap } from '../components/map.js';
import { canShare, isShared, setSharing, shareButton } from '../components/share.js';
import { feedbackSection } from '../components/feedback.js';
import { render } from '../core/ui.js';

// ---------- shared with the other views ----------
// Whether a venue's largest space holds the guest count in settings: 'fits', 'small', 'unknown' (no capacity
// on file) or null when no guest count is set.
export function capacityFit(v) {
  if (!settings.guestCount) return null;
  if (!v.maxCapacity) return 'unknown';
  return v.maxCapacity >= settings.guestCount ? 'fits' : 'small';
}
const capacityFact = (v) => {
  const fit = capacityFit(v), n = settings.guestCount;
  return fit === 'fits' ? fact(`Fits ${n} guests`, 'good') : fit === 'small' ? fact(`Too small for ${n} guests`, 'bad') : fit === 'unknown' ? fact('Capacity unknown') : null;
};
export const lodgingPill = (v) => (v.hasLodging ? `Hotel · ${v.rooms} rooms` : v.hasLodging === false ? 'Event venue · no rooms' : 'Venue');
export const placeLine = (v) => [v.city, v.region].filter(Boolean).join(' · ');
export function regionFlag(v) {
  const s = regionStatus(v.regionKey);
  return s === 'mine' ? 'Only you liked this region' : s === 'theirs' ? `Only ${nameOf(other())} liked this region` : null;
}
export function mismatchFlag(v) {
  const m = eventsOf(me, v.key), t = eventsOf(other(), v.key);
  if (m == null || t == null || category(m) === category(t)) return null;
  const said = (e) => (e === 0 ? 'no' : settings.clusters.enabled ? plural(e, 'event') : 'yes');
  return `${nameOf(other())} said ${said(t)} · you said ${said(m)}`;
}
export function gettingThere(v) {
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

// Researched rate notes look like "KAYAK - most expensive month July $674/night - https://...": show the URL as a link.
function rateNote(note) {
  if (!note) return null;
  const url = (note.match(/https?:\/\/\S+/) || [])[0];
  const text = note.replace(/\s*-?\s*https?:\/\/\S+/, '').trim();
  return h('p', { class: 'note' }, 'Researched separately: ', text, url ? [' · ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'source')] : null);
}

export function venueDetail(v) {
  const links = (v.photoLinks || []).filter((u) => typeof u === 'string' && /^https?:/i.test(u));
  const documented = /^documented/i.test(v.indianWeddings || '');
  return [
    h('div', { class: 'facts' }, fact(lodgingPill(v)), fact(`★ ${fmt(v.score)}`), has(v.estNightlyRate) ? fact(`🛏 ${v.estNightlyRate} / night`) : null, documented ? fact('Indian weddings hosted', 'good') : null, capacityFact(v)),
    [mismatchFlag(v), regionFlag(v)].filter(Boolean).map(flag),
    shareButton('venue', v),
    feedbackSection({ kind: 'venue', key: v.key }),
    section('About', h('p', { class: 'bio' }, v.summary), has(v.type) ? h('p', { class: 'note' }, v.type) : null),
    section('Estimated nightly rate', h('p', { class: 'bio' }, has(v.estNightlyRate) ? v.estNightlyRate : v.rateNote ? 'No standard nightly rate.' : v.hasLodging ? 'Not researched yet.' : 'No rooms on site; guests would stay nearby.'), rateNote(v.rateNote)),
    gettingThere(v),
    section('The fine print', kv([['Rooms', v.rooms], ['Largest space', v.maxCapacity ? `${v.maxCapacity} guests` : null], ['Capacity notes', v.capacityNote], ['Indian weddings', v.indianWeddings], ['Found via', v.source]])),
    section('Scores', scoreBars([['Overall', v.score], ['Indoor backup', v.indoor], ['Visuals', v.visuals], ['Activities', v.activities], ['Access', v.access]])),
    section('More photos and sources', links.length ? h('div', { class: 'links' }, links.map((u) => linkChip(new URL(u).hostname.replace(/^www\./i, '').toLowerCase(), u))) : null),
  ];
}

function venueLists() {
  const o = other(), their = nameOf(o);
  const ev = (who, v) => eventsOf(who, v.key);
  const both = (v, cat) => category(ev(me, v)) === cat && category(ev(o, v)) === cat;
  const clustered = new Set(D.clusters.flatMap((c) => [c.hub.key, ...c.members.map((m) => m.venue.key)]));
  const { enabled, maxEventsPerVenue: split } = settings.clusters, max = settings.events.max;
  const span = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
  return {
    items: D.active.map((v) => ({ kind: 'venue', key: v.key })),
    // By region (so you can piece together your own clusters), best score first within each.
    sort: (x, y) => venueBy[x.key].region.localeCompare(venueBy[y.key].region) || venueBy[y.key].score - venueBy[x.key].score,
    group: (i) => venueBy[i.key].region,
    tabs: [
      ['single', enabled ? 'All-in-one' : 'Both yes', enabled ? `You both said ${span(split + 1, max)} events: single-venue candidates.` : 'You both said yes.', (i) => both(venueBy[i.key], 'single')],
      enabled && ['cluster', 'Cluster pile', `You both said ${span(1, Math.min(split, max))} events: these get combined into clusters.`, (i) => both(venueBy[i.key], 'cluster')],
      ['mismatch', 'Mismatched', 'You put these in different categories.', (i) => D.mismatches.includes(venueBy[i.key])],
      ['mine', 'My picks', 'Everything you’d hold at least one event at.', (i) => ev(me, venueBy[i.key]) > 0],
      ['theirs', `${their}’s picks`, `Everything ${their} would hold at least one event at (that you have rated too).`, (i) => ev(me, venueBy[i.key]) != null && ev(o, venueBy[i.key]) > 0],
      enabled && ['orphans', 'No cluster nearby', 'In the cluster pile, but nothing else you’re considering is within walking distance (or it has no known location).', (i) => D.clusters.length > 0 && both(venueBy[i.key], 'cluster') && !clustered.has(i.key)],
      ['no', 'Rejected', 'You said no. Tap to change your mind.', (i) => ev(me, venueBy[i.key]) === 0],
      canShare() && ['shared', 'Shared with family', 'Your family can rate these on the family page.', (i) => isShared(i)],
    ].filter(Boolean),
    // All-in-one venues can all be shared at once; everything else is shared one by one from its details.
    action: (tabId, rows) => {
      if (tabId !== 'single' || !canShare() || !rows.length) return null;
      const todo = rows.filter((i) => !isShared(i));
      return h('button', { class: 'share-btn' + (todo.length ? '' : ' on'), disabled: !todo.length, onclick: async () => { await setSharing(todo.map((i) => ({ kind: 'venue', key: i.key })), true); render(); } }, todo.length ? `Share all ${todo.length} with family` : '✓ All shared with family');
    },
  };
}

defineKind('venue', {
  stage: 'venues',
  get: (key) => venueBy[key],
  vote: eventsOf,
  label: eventsLabel,
  card: (v) => ({ photos: v.photos, pill: lodgingPill(v), title: v.name, lines: ['📍 ' + placeLine(v)], flags: [mismatchFlag(v), regionFlag(v)].filter(Boolean) }),
  get yesStamp() {
    return settings.clusters.enabled ? 'CONSIDER' : 'YES';
  },
  heading: (v, spec) => ({ title: spec.title, sub: '📍 ' + placeLine(v) }),
  detail: venueDetail,
  listLine: (v) => `${placeLine(v)} · ${fmt(v.score)}`,
  lists: venueLists,
});
