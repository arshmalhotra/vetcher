// The details sheet that slides up over everything: the photo card as a hero, the item's details below,
// and vote buttons at the bottom. Opening details from inside details stacks them; back pops the stack.
import { h } from '../core/dom.js';
import { me, settings } from '../core/store.js';
import { render } from '../core/ui.js';
import { other, nameOf } from '../core/votes.js';
import { kinds, getItem, cardSpec, voteOn, voteLabel } from '../core/kinds.js';
import { photoCard } from './card.js';
import { rate } from './rating.js';

let detailEl = null;
const detailStack = [];
export const detailOpen = () => !!detailEl;

// opts.readOnly hides the vote buttons (e.g. details opened from the region checklist, which votes on Done).
export function openDetail(item, opts = {}) {
  if (!getItem(item)) return;
  if (detailEl) detailStack.push([detailEl.item, detailEl.opts]);
  showDetail(item, opts);
}

function showDetail(item, opts = {}) {
  detailEl?.remove();
  const kind = kinds[item.kind];
  const obj = getItem(item);
  const spec = cardSpec(item);
  const card = photoCard(spec, kind.yesStamp);
  card.el.addEventListener('click', (e) => {
    const r = card.el.getBoundingClientRect();
    card.step(e.clientX < r.left + r.width / 2 ? -1 : 1);
  });
  const mine = voteOn(item, me);
  const theirs = voteOn(item, other());
  const label = (v) => voteLabel(item, v);
  const vote = (yes) => rate(item, yes, (voted) => voted && closeDetail(true));
  const { title, sub } = kind.heading(obj, spec);
  detailEl = h(
    'div',
    { class: 'detail' },
    h(
      'div',
      { class: 'scroll' },
      h('div', { class: 'hero' }, card.el, h('button', { class: 'close', 'aria-label': 'Back', onclick: () => closeDetail() }, detailStack.length ? '←' : '↓')),
      h('div', { class: 'content' }, h('h1', {}, title), h('div', { class: 'region' }, sub), kind.detail(obj))
    ),
    mine != null ? h('div', { class: 'partner-note' }, `You: ${label(mine)} · ${nameOf(other())}: ${label(theirs)}`) : null,
    opts.readOnly ? null : h('div', { class: 'actions' }, h('button', { class: 'act no' + (mine === 'no' || mine === 0 ? ' on' : ''), onclick: () => vote(false) }, '✕'), h('button', { class: 'act yes' + (mine === 'yes' || mine > 0 ? ' on' : ''), onclick: () => vote(true) }, item.kind === 'venue' && mine > 0 && settings.clusters.enabled ? String(mine) : '♥'))
  );
  detailEl.item = item;
  detailEl.opts = opts;
  document.body.append(detailEl);
}

// Back one level, or all the way out (after voting).
export function closeDetail(all = false) {
  if (!detailEl) return;
  const back = all ? null : detailStack.pop();
  if (all) detailStack.length = 0;
  if (back) return showDetail(...back);
  detailEl.remove();
  detailEl = null;
  render();
}
