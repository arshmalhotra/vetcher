// A tabbed list of items (the Lists screen). The rows are compact: thumbnail, name, one line of context, and
// both people's votes. They share the card's content (cardSpec) but not its markup, since a row doesn't swipe.
import { h } from '../core/dom.js';
import { me } from '../core/store.js';
import { other, nameOf, voteClass } from '../core/votes.js';
import { kinds, getItem, cardSpec, voteOn, voteLabel } from '../core/kinds.js';
import { openDetail } from './detail-sheet.js';

// Your partner's answer only shows on things you have already voted on yourself.
function voteTags(item) {
  const tag = (who) => {
    const hidden = who !== me && voteOn(item, me) == null;
    const v = voteOn(item, who);
    const text = hidden ? 'hidden until you vote' : voteLabel(item, v);
    return h('span', { class: 'vote-tag ' + (hidden ? '' : voteClass(v)) }, `${nameOf(who)}: ${text}`);
  };
  return h('div', { class: 'votes' }, tag(me), tag(other()));
}

export function listRow(item) {
  const spec = cardSpec(item);
  const sub = kinds[item.kind].listLine(getItem(item), spec);
  return h('button', { class: 'row', onclick: () => openDetail(item) }, spec.photos[0] ? h('img', { src: spec.photos[0].url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }), h('div', { class: 'body' }, h('h3', {}, spec.title), h('div', { class: 'region' }, sub), voteTags(item)));
}

// def: { items, sort, tabs: [[id, label, hint, filter], ...] }. Shows the tab `tabId` (or the first one).
export function listView(def, tabId, onTab) {
  if (!def.tabs.some((t) => t[0] === tabId)) tabId = def.tabs[0][0];
  const rowsFor = (t) => def.items.filter(t[3]);
  const tab = def.tabs.find((t) => t[0] === tabId);
  const rows = rowsFor(tab).sort(def.sort);
  return [
    h('div', { class: 'chips' }, def.tabs.map((t) => h('button', { class: 'chip' + (t[0] === tabId ? ' on' : ''), onclick: () => onTab(t[0]) }, t[1], h('span', {}, String(rowsFor(t).length))))),
    h('div', { class: 'list' }, h('div', { class: 'hint' }, tab[2]), rows.length ? rows.map(listRow) : h('div', { class: 'hint' }, 'Nothing here yet.')),
  ];
}
