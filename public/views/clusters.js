// Clusters: the third stage (unless turned off in settings). A hub hotel plus the venues you're both considering within walking distance
// (built in core/clusters.js). Yes or no; the same group can come up once per hub.
import { h } from '../core/dom.js';
import { me, D } from '../core/store.js';
import { has, plural } from '../core/format.js';
import { other, nameOf, eventsOf, clusterVote, yesNoLabel } from '../core/votes.js';
import { walkText } from '../core/geo.js';
import { clusterPhotos } from '../core/clusters.js';
import { defineKind } from '../core/kinds.js';
import { section, fact, flag } from '../components/detail-parts.js';
import { dotMap } from '../components/map.js';
import { openDetail } from '../components/detail-sheet.js';
import { placeLine, regionFlag, gettingThere } from './venues.js';
import { canShare, isShared, shareButton } from '../components/share.js';
import { feedbackSection } from '../components/feedback.js';

function clusterDetail(c) {
  const hub = c.hub, o = other();
  const all = [{ venue: hub }, ...c.members];
  const far = Math.max(...c.members.map((m) => m.walk.min));
  const allReal = c.members.every((m) => m.walk.real);
  const total = (who) => all.reduce((n, m) => n + (eventsOf(who, m.venue.key) || 0), 0);
  return [
    h('div', { class: 'facts' }, fact(plural(all.length, 'venue')), hub.hasLodging ? fact(`Stay at ${hub.name}`) : null, has(hub.estNightlyRate) ? fact(`🛏 ${hub.estNightlyRate} / night`) : null, fact(`All within ${allReal ? '' : '~'}${far} min walk`, 'good')),
    regionFlag(hub) ? flag(regionFlag(hub)) : null,
    shareButton('cluster', c),
    feedbackSection({ kind: 'cluster', key: c.key }),
    section('About', h('p', { class: 'bio' }, `${hub.hasLodging ? `Everyone stays at ${hub.name} (${hub.rooms} rooms)` : `Centred on ${hub.name} (no rooms on site)`} and walks to ${c.members.length === 1 ? c.members[0].venue.name : `${c.members.length} other venues`}, the farthest about ${far} minutes away. Between them you rated enough space for ${total(me)} events (you) and ${total(o)} (${nameOf(o)}).`), h('p', { class: 'bio' }, hub.summary)),
    section(
      'Venues and how many events you each picked',
      h(
        'div',
        { class: 'table' },
        h('div', { class: 'trow head' }, h('span', {}, 'Venue'), h('b', {}, 'You'), h('b', {}, nameOf(o))),
        all.map((m) => h('button', { class: 'trow', onclick: () => openDetail({ kind: 'venue', key: m.venue.key }) }, h('span', {}, m.venue.name, h('small', {}, !m.walk ? (m.venue.hasLodging ? `Hub · ${m.venue.rooms} rooms` : 'Hub') : `${walkText(m.walk)}${m.venue.hasLodging ? ` · ${m.venue.rooms} rooms` : ''}`)), h('b', {}, String(eventsOf(me, m.venue.key))), h('b', {}, String(eventsOf(o, m.venue.key)))))
      )
    ),
    section('Hub hotel nightly rate', h('p', { class: 'bio' }, has(hub.estNightlyRate) ? `${hub.estNightlyRate} at ${hub.name}` : `Not researched yet for ${hub.name}.`)),
    section('Where everything is', dotMap(all.map((m) => ({ lat: m.venue.lat, lng: m.venue.lng, label: m.venue.name, hub: m.venue === hub }))), h('p', { class: 'note' }, allReal ? 'Red is the hub hotel. Walking times follow real walking routes (OpenStreetMap).' : 'Red is the hub hotel. Times marked ~ are estimated from straight-line distance.')),
    gettingThere(hub),
  ];
}

const hubOf = (item) => D.clusters.find((c) => c.key === item.key).hub;

function clusterLists() {
  const o = other(), their = nameOf(o);
  return {
    items: D.clusters.map((c) => ({ kind: 'cluster', key: c.key })),
    sort: (x, y) => hubOf(x).region.localeCompare(hubOf(y).region) || hubOf(x).name.localeCompare(hubOf(y).name),
    group: (i) => hubOf(i).region,
    tabs: [
      ['both', 'Matches', 'You both said yes to these clusters.', (i) => clusterVote(me, i.key) === 'yes' && clusterVote(o, i.key) === 'yes'],
      ['mine', 'My yeses', 'Every cluster you said yes to.', (i) => clusterVote(me, i.key) === 'yes'],
      ['theirs', `${their}’s yeses`, `Clusters ${their} said yes to (that you have voted on too).`, (i) => clusterVote(me, i.key) && clusterVote(o, i.key) === 'yes'],
      canShare() && ['shared', 'Shared with family', 'Your family can rate these on the family page, as a whole.', (i) => isShared(i)],
      ['all', 'All', D.clusters.length ? 'Every cluster built from your venue picks.' : 'Clusters are built once you have both finished venues and reviewed any mismatches.', () => true],
    ].filter(Boolean),
  };
}

defineKind('cluster', {
  stage: 'clusters',
  get: (key) => D.clusters.find((c) => c.key === key),
  vote: clusterVote,
  label: yesNoLabel,
  // Hub first in the title, the walkable venues on the next line.
  card: (c) => ({
    photos: clusterPhotos(c), labelled: true, pill: `Cluster · ${plural(c.members.length + 1, 'venue')}`, title: c.hub.name,
    lines: ['+ ' + c.members.map((m) => m.venue.name).join(' + '), '📍 ' + placeLine(c.hub)],
    flags: [regionFlag(c.hub)].filter(Boolean),
  }),
  yesStamp: 'YES',
  heading: (c, spec) => ({ title: `${spec.title} ${spec.lines[0]}`, sub: '📍 ' + placeLine(c.hub) }),
  detail: clusterDetail,
  listLine: (c, spec) => spec.lines[0],
  lists: clusterLists,
});
