// Where each person is in the three stages, what's left for them, and what they're waiting on.
import { regions, venues, state, history, settings } from './store.js';
import { TEST_KEY } from './api.js';
import { plural } from './format.js';
import { render } from './ui.js';
import { otherOf, nameOf, regionVote, venueVote, eventsOf, clusterVote, category, regionStatus } from './votes.js';
import { computeClusters } from './clusters.js';

// A stable pseudo-random number per venue, so a shuffled deck doesn't jump around between sessions.
// With `who`, each person gets their own order; without, everyone gets the same one. Change SHUFFLE_SEED to reshuffle.
const SHUFFLE_SEED = 'venue-tinder-1';
export function shuffleRank(key, who = '') {
  let h = 2166136261;
  for (const ch of SHUFFLE_SEED + who + key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const byScore = (x, y) => (y.score ?? 0) - (x.score ?? 0) || x.name.localeCompare(y.name);
// Order of the venue deck (venues.order): best score first, or shuffled separately for each person, since you
// rate venues on your own.
const deckOrder = (who) => (settings.venues.order === 'score' ? byScore : (x, y) => shuffleRank(x.key, who) - shuffleRank(y.key, who));
// Mismatch review and clusters are things you go through together, so they're in the same order for both.
const sharedOrder = (x, y) => (settings.venues.order === 'score' ? byScore(x, y) : shuffleRank(x.key) - shuffleRank(y.key));

// Where `who` is in the process and what is left for them to do.
export function derive(who) {
  const o = otherOf(who);
  const d = { who };
  d.regionsLeft = regions.filter((r) => !regionVote(who, r.key));
  d.partnerRegionsLeft = regions.filter((r) => !regionVote(o, r.key)).length;
  const rank = { both: 0, mine: 1, theirs: 2 };
  d.active = venues
    .filter((v) => regionStatus(v.regionKey, who) in rank)
    // Regions you both liked first, then yours, then your partner's; in deck order within each group.
    .sort((x, y) => rank[regionStatus(x.regionKey, who)] - rank[regionStatus(y.regionKey, who)] || deckOrder(who)(x, y));
  d.venuesLeft = d.active.filter((v) => !venueVote(who, v.key));
  d.partnerVenuesLeft = d.active.filter((v) => !venueVote(o, v.key)).length;
  const mismatched = (v) => eventsOf(who, v.key) != null && eventsOf(o, v.key) != null && category(eventsOf(who, v.key)) !== category(eventsOf(o, v.key));
  d.mismatches = d.active.filter(mismatched).sort(sharedOrder);
  // venues.reviewMismatches: false skips the review; mismatches still show up in Lists.
  const review = settings.venues.reviewMismatches;
  d.reviewLeft = review ? d.mismatches.filter((v) => !venueVote(who, v.key).reviewed) : [];
  d.partnerReviewLeft = review ? d.mismatches.filter((v) => !venueVote(o, v.key).reviewed).length : 0;
  const venuesSettled = !d.regionsLeft.length && !d.partnerRegionsLeft && !d.venuesLeft.length && !d.partnerVenuesLeft && !d.reviewLeft.length && !d.partnerReviewLeft;
  d.clusters = venuesSettled && settings.clusters.enabled ? computeClusters([...d.active].sort(sharedOrder)) : [];
  d.clustersLeft = d.clusters.filter((c) => !clusterVote(who, c.key));

  const step = (stage, items, done, total) => ({ stage, waiting: false, items, done, total });
  const wait = (stage, text) => ({ stage, waiting: true, text, items: [] });
  // regions.swipeEnabled: false shows the regions as a checklist (views/region-picker.js) instead of a deck.
  if (d.regionsLeft.length) d.now = { ...step('regions', d.regionsLeft.map((r) => ({ kind: 'region', key: r.key })), regions.length - d.regionsLeft.length, regions.length), picker: !settings.regions.swipeEnabled };
  else if (d.partnerRegionsLeft) d.now = wait('regions', `${nameOf(o)} still has ${plural(d.partnerRegionsLeft, 'region')} to go. Venues open up once you have both finished regions.`);
  else if (d.venuesLeft.length) d.now = step('venues', d.venuesLeft.map((v) => ({ kind: 'venue', key: v.key })), d.active.length - d.venuesLeft.length, d.active.length);
  else if (d.partnerVenuesLeft) d.now = wait('venues', `${nameOf(o)} still has ${plural(d.partnerVenuesLeft, 'venue')} to rate.${settings.venues.reviewMismatches ? ' After that you’ll each review any venues you rated differently.' : ''}`);
  else if (d.reviewLeft.length) d.now = { ...step('venues', d.reviewLeft.map((v) => ({ kind: 'venue', key: v.key })), d.mismatches.length - d.reviewLeft.length, d.mismatches.length), review: true };
  else if (d.partnerReviewLeft) d.now = wait('venues', `${nameOf(o)} still has ${plural(d.partnerReviewLeft, 'mismatch', 'es')} to review.${settings.clusters.enabled ? ' Clusters are built once that’s done.' : ''}`);
  else if (d.clustersLeft.length) d.now = step('clusters', d.clustersLeft.map((c) => ({ kind: 'cluster', key: c.key })), d.clusters.length - d.clustersLeft.length, d.clusters.length);
  else d.now = { stage: 'done', waiting: false, items: [] };
  return d;
}

// Test mode only: random answers for whatever stage `who` is on, so the later stages can be tried quickly.
export function randomFill(who) {
  const d = derive(who);
  const pick = (...weighted) => { let r = Math.random(); for (const [p, v] of weighted) if ((r -= p) < 0) return v; return weighted.at(-1)[1]; };
  for (const item of d.now.items) {
    if (item.kind === 'region') state.regions[who][item.key] = pick([0.6, 'yes'], [0.4, 'no']);
    else if (item.kind === 'cluster') state.clusters[who][item.key] = pick([0.5, 'yes'], [0.5, 'no']);
    else if (d.now.review) state.venues[who][item.key].reviewed = true;
    else {
      // About a third rejected, the rest spread evenly over 1..max events.
      const max = settings.events.max;
      state.venues[who][item.key] = { events: pick([0.35, 0], ...Array.from({ length: max }, (_, i) => [0.65 / max, i + 1])), reviewed: false };
    }
  }
  sessionStorage.setItem(TEST_KEY, JSON.stringify(state));
  history.length = 0;
  render();
}
