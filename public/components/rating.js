// Turning a yes / no into a stored vote. Venues: "consider" first asks how many events (the events prompt).
// Regions and clusters are a plain yes / no.
import { h } from '../core/dom.js';
import { venueBy, me } from '../core/store.js';
import { eventsOf, castVote } from '../core/votes.js';

let modalEl = null;
export const modalOpen = () => !!modalEl;

export function askEvents(v, current, onPick, onCancel) {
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
export function closeModal() {
  modalEl?.remove();
  modalEl = null;
}
// Keyboard while the prompt is open: 1-5 picks, Escape cancels.
export function modalKey(key) {
  if (key === 'Escape') modalEl.click();
  else if (/^[1-5]$/.test(key)) [...modalEl.querySelectorAll('.num')].find((b) => b.textContent === key)?.click();
}

// Resolves a yes/no gesture on an item into a stored vote. Calls done(false) if the person backed out.
export function rate(item, yes, done) {
  const stage = item.kind + 's';
  if (item.kind !== 'venue') return castVote(stage, item.key, yes ? 'yes' : 'no').then(() => done(true));
  if (!yes) return castVote('venues', item.key, { events: 0 }).then(() => done(true));
  askEvents(venueBy[item.key], eventsOf(me, item.key), (n) => castVote('venues', item.key, { events: n }).then(() => done(true)), () => done(false));
}
