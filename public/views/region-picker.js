// The regions stage as a checklist (settings regions.swipeEnabled: false): tick the regions you'd consider instead
// of swiping through them one by one. Ticked = yes and unticked = pass, cast for every region when you tap Done,
// so everything after this (elimination, "only you liked this" flags, Lists) works exactly as with the deck.
import { h } from '../core/dom.js';
import { regions, me } from '../core/store.js';
import { render } from '../core/ui.js';
import { plural } from '../core/format.js';
import { regionVote, castVote } from '../core/votes.js';
import { openDetail } from '../components/detail-sheet.js';

// Ticks so far. Kept across redraws (opening a region's details redraws the screen) until Done.
let picked = null;

export function regionPicker(steps, testLink) {
  picked ??= new Set(regions.filter((r) => regionVote(me, r.key) === 'yes').map((r) => r.key));
  const sorted = [...regions].sort((x, y) => x.name.localeCompare(y.name));

  // Ticking updates the page in place rather than redrawing it, so the list keeps its scroll position.
  const doneBtn = h('button', { class: 'btn', onclick: () => done() });
  const allBtn = h('button', { class: 'chip', onclick: () => setAll(picked.size < regions.length) });
  const rows = new Map();
  const refresh = () => {
    for (const [key, row] of rows) row.classList.toggle('on', picked.has(key));
    doneBtn.disabled = !picked.size;
    doneBtn.textContent = picked.size ? `Done · ${plural(picked.size, 'region')}` : 'Tick at least one region';
    allBtn.textContent = picked.size === regions.length ? 'Select none' : 'Select all';
  };
  const toggle = (key) => (picked.has(key) ? picked.delete(key) : picked.add(key), refresh());
  const setAll = (on) => ((picked = new Set(on ? regions.map((r) => r.key) : [])), refresh());
  async function done() {
    doneBtn.disabled = true;
    for (const r of regions) await castVote('regions', r.key, picked.has(r.key) ? 'yes' : 'no', false);
    picked = null;
    render();
  }

  for (const r of sorted) {
    rows.set(
      r.key,
      h(
        'div',
        { class: 'row pick', role: 'checkbox', onclick: () => toggle(r.key) },
        r.photos[0] ? h('img', { src: r.photos[0].url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }),
        h('div', { class: 'body' }, h('h3', {}, r.name), h('div', { class: 'region' }, `${plural(r.stats.count, 'venue')} · ${r.hasAirport ? '✈ Has airport' : 'No airport in town'}`)),
        h('button', { class: 'info', 'aria-label': `About ${r.name}`, onclick: (e) => (e.stopPropagation(), openDetail({ kind: 'region', key: r.key }, { readOnly: true })) }, 'i'),
        h('span', { class: 'check' })
      )
    );
  }
  refresh();
  return h(
    'div',
    { class: 'deck-view picker' },
    steps,
    h('div', { class: 'picker-head' }, h('p', {}, 'Tick the regions you’d consider. Their venues come next.'), allBtn),
    h('div', { class: 'list' }, [...rows.values()]),
    testLink ? h('div', { class: 'progress' }, testLink) : null,
    h('div', { class: 'actions' }, doneBtn)
  );
}
