// Reading and casting votes. Each person's votes are kept separately; "me" is whoever is signed in here.
import { state, me, history, settings, setState } from './store.js';
import { save } from './api.js';
import { plural } from './format.js';
import { render } from './ui.js';

export const otherOf = (who) => (who === 'a' ? 'b' : 'a');
export const other = () => otherOf(me);
export const nameOf = (who) => state.voters[who] || 'Your partner';

export const regionVote = (who, key) => state.regions[who]?.[key] ?? null; // 'yes' | 'no'
export const venueVote = (who, key) => state.venues[who]?.[key] ?? null; // { events, reviewed }
export const eventsOf = (who, key) => venueVote(who, key)?.events ?? null;
export const clusterVote = (who, key) => state.clusters[who]?.[key] ?? null; // 'yes' | 'no'
// A venue rating: 0 = rejected, up to clusters.maxEventsPerVenue = the cluster pile, more = all-in-one.
// With clusters off a venue is a plain yes (stored as events.max) or no.
export const category = (events) => (events == null ? null : events === 0 ? 'no' : settings.clusters.enabled && events <= settings.clusters.maxEventsPerVenue ? 'cluster' : 'single');
export const eventsLabel = (events) => (events == null ? 'not rated' : !settings.clusters.enabled ? (events ? 'Yes' : 'No') : events === 0 ? 'Rejected' : plural(events, 'event'));
export const yesNoLabel = (v) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : 'not voted');
export const voteClass = (v) => (v == null ? '' : v === 'yes' || v > 0 ? 'yes' : 'no');

// 'both' | 'mine' | 'theirs' (liked by one or both), 'out' (eliminated), 'pending' (someone hasn't voted).
// A region is eliminated when you both pass, or with regions.eliminateWhen "either", when either of you does.
// Without a regions stage every region counts as liked by both.
export function regionStatus(key, who = me) {
  if (!settings.regions.stage) return 'both';
  const m = regionVote(who, key), t = regionVote(otherOf(who), key);
  if (!m || !t) return 'pending';
  if (m === 'yes' && t === 'yes') return 'both';
  if (settings.regions.eliminateWhen === 'either') return 'out';
  return m === 'yes' ? 'mine' : t === 'yes' ? 'theirs' : 'out';
}

export async function castVote(stage, key, value, record = true) {
  const prev = state[stage][me][key] ?? null;
  if (stage === 'venues' && value) {
    // Re-rating a venue your partner has already rated means you've seen their answer: that counts as the review.
    value = { events: value.events, reviewed: value.reviewed ?? (prev != null && eventsOf(other(), key) != null) };
  }
  if (record) history.push({ stage, key, prev });
  if (value === null) delete state[stage][me][key];
  else state[stage][me][key] = value;
  try {
    setState(await save('/api/vote', { voter: me, stage, key, value }));
  } catch (err) {
    alert('Could not save that: ' + err.message);
  }
}
export async function undo() {
  const last = history.pop();
  if (!last) return;
  await castVote(last.stage, last.key, last.prev, false);
  render();
}
