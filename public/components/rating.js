// Turning a yes / no into a stored vote. Venues: "consider" first asks how many events (the events prompt),
// unless clusters are off, when a yes means the whole wedding (events.max). Regions and clusters are yes / no.
import { h } from '../core/dom.js';
import { venueBy, me, settings } from '../core/store.js';
import { eventsOf, castVote } from '../core/votes.js';

let modalEl = null;
export const modalOpen = () => !!modalEl;

export function askEvents(v, current, onPick, onCancel) {
  closeModal();
  const pick = (n) => { closeModal(); onPick(n); };
  const max = settings.events.max, split = settings.clusters.maxEventsPerVenue;
  const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const numGroup = (nums, hint) => (nums.length ? h('div', { class: 'num-group' }, h('div', { class: 'nums' }, nums.map(btn)), h('small', {}, hint)) : null);
  const btn = (n) => h('button', { class: 'num' + (current === n ? ' on' : ''), onclick: () => pick(n) }, String(n));
  modalEl = h(
    'div',
    { class: 'modal-wrap', onclick: (e) => { if (e.target === modalEl) { closeModal(); onCancel?.(); } } },
    h(
      'div',
      { class: 'modal' },
      h('h3', {}, 'How many events could you see here?'),
      h('p', {}, v.name),
      numGroup(range(1, Math.min(split, max)), 'One stop in a walkable cluster of venues'),
      numGroup(range(split + 1, max), 'A single venue for everything, or nearly everything'),
      h('button', { class: 'btn ghost', onclick: () => { closeModal(); onCancel?.(); } }, 'Cancel')
    )
  );
  document.body.append(modalEl);
}
export function closeModal() {
  modalEl?.remove();
  modalEl = null;
}
// Keyboard while the prompt is open: a number picks, Escape cancels.
export function modalKey(key) {
  if (key === 'Escape') modalEl.click();
  else if (/^[1-9]$/.test(key)) [...modalEl.querySelectorAll('.num')].find((b) => b.textContent === key)?.click();
}

// Resolves a yes/no gesture on an item into a stored vote. Calls done(false) if the person backed out.
export function rate(item, yes, done) {
  const stage = item.kind + 's';
  if (item.kind !== 'venue') return castVote(stage, item.key, yes ? 'yes' : 'no').then(() => done(true));
  if (!yes) return castVote('venues', item.key, { events: 0 }).then(() => done(true));
  if (!settings.clusters.enabled) return castVote('venues', item.key, { events: settings.events.max }).then(() => done(true));
  askEvents(venueBy[item.key], eventsOf(me, item.key), (n) => castVote('venues', item.key, { events: n }).then(() => done(true)), () => done(false));
}
