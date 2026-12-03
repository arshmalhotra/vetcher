// Building clusters: a hub hotel plus the other considered venues within walking distance.
import { regionBy, settings } from './store.js';
import { eventsOf, category } from './votes.js';
import { walkBetween } from './geo.js';

// Clusters: every venue you're both considering that is in someone's cluster pile (and has rooms, unless
// clusters.hubNeedsRooms is off) acts as a hub, joined by every other considered venue within walking distance
// (clusters.walkMinutes). A + B and B + A are deliberately both produced.
export function computeClusters(active) {
  const considered = active.filter((v) => eventsOf('a', v.key) > 0 && eventsOf('b', v.key) > 0 && v.lat != null);
  const clusters = [];
  for (const hub of considered) {
    const inClusterPile = ['a', 'b'].some((w) => category(eventsOf(w, hub.key)) === 'cluster');
    if ((settings.clusters.hubNeedsRooms && !hub.hasLodging) || !inClusterPile) continue;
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

export function clusterPhotos(c) {
  // Hub first, then round-robin through the other venues, labelled so you know whose space you're looking at.
  const sets = [c.hub, ...c.members.map((m) => m.venue)].map((v) => v.photos.map((p) => ({ ...p, label: v.name })));
  const out = [];
  for (let i = 0; out.length < 10 && sets.some((s) => s[i]); i++) for (const s of sets) if (s[i] && out.length < 10) out.push(s[i]);
  return out;
}
