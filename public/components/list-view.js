// A tabbed list of items (the Lists screen). The rows are compact: thumbnail, name, one line of context, and
// both people's votes. They share the card's content (cardSpec) but not its markup, since a row doesn't swipe.
import { h } from '../core/dom.js';
import { me } from '../core/store.js';
import { other, nameOf, voteClass } from '../core/votes.js';
import { kinds, getItem, cardSpec, voteOn, voteLabel } from '../core/kinds.js';
import { openDetail } from './detail-sheet.js';
import { canShare, isShared, setSharing, shareItem } from './share.js';
import { render } from '../core/ui.js';
import { feedbackTag } from './feedback.js';

// Your partner's answer only shows on things you have already voted on yourself.
function voteTags(item) {
  const tag = (who) => {
    const hidden = who !== me && voteOn(item, me) == null;
    const v = voteOn(item, who);
    const text = hidden ? 'hidden until you vote' : voteLabel(item, v);
    return h('span', { class: 'vote-tag ' + (hidden ? '' : voteClass(v)) }, `${nameOf(who)}: ${text}`);
  };
  return h('div', { class: 'votes' }, tag(me), tag(other()), feedbackTag(item));
}

// Share with family straight from the list (the couple, with token login), for venues and clusters.
function shareToggle(item) {
  if (!canShare() || item.kind === 'region') return null;
  const on = isShared(item);
  return h('button', { class: 'row-share' + (on ? ' on' : ''), title: on ? 'Shared with family (tap to stop sharing)' : 'Share with family', onclick: async (e) => { e.stopPropagation(); await setSharing([shareItem(item.kind, getItem(item))], !on); render(); } }, on ? '✓ Shared' : '+ Share');
}

export function listRow(item) {
  const spec = cardSpec(item);
  const sub = kinds[item.kind].listLine(getItem(item), spec);
  // A div rather than a button, since it holds the share button (buttons can't contain buttons).
  const open = () => openDetail(item);
  return h(
    'div',
    { class: 'row', role: 'button', tabindex: '0', onclick: open, onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), open()) },
    spec.photos[0] ? h('img', { src: spec.photos[0].url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }),
    h('div', { class: 'body' }, h('h3', {}, spec.title), h('div', { class: 'region' }, sub), voteTags(item)),
    shareToggle(item)
  );
}

// Where each list was scrolled to, so coming back from a details sheet (which redraws the screen) or another
// tab lands you where you left off.
const scrolled = {};

// def: { items, sort, group?, action?, tabs: [[id, label, hint, filter], ...] }. action(tabId, rows) may return a
// button shown under the tab's hint. Shows the tab `tabId` (or the first one).
// group(item), if given, returns a heading (e.g. the region); sort should keep each group's items together.
export function listView(def, tabId, onTab, scrollKey) {
  if (!def.tabs.some((t) => t[0] === tabId)) tabId = def.tabs[0][0];
  const rowsFor = (t) => def.items.filter(t[3]);
  const tab = def.tabs.find((t) => t[0] === tabId);
  const rows = rowsFor(tab).sort(def.sort);
  const body = [];
  let heading = null;
  for (const item of rows) {
    const g = def.group?.(item);
    if (g && g !== heading) body.push(h('div', { class: 'group' }, (heading = g)));
    body.push(listRow(item));
  }
  const key = `${scrollKey}:${tabId}`;
  const list = h('div', { class: 'list', onscroll: () => (scrolled[key] = list.scrollTop) }, h('div', { class: 'hint' }, tab[2]), def.action?.(tabId, rows), rows.length ? body : h('div', { class: 'hint' }, 'Nothing here yet.'));
  requestAnimationFrame(() => (list.scrollTop = scrolled[key] || 0));
  return [h('div', { class: 'chips' }, def.tabs.map((t) => h('button', { class: 'chip' + (t[0] === tabId ? ' on' : ''), onclick: () => onTab(t[0]) }, t[1], h('span', {}, String(rowsFor(t).length))))), list];
}
