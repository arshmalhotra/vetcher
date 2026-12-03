// Building blocks for the details sheet. section() drops itself when it has nothing in it.
import { h } from '../core/dom.js';
import { has, fmt } from '../core/format.js';

export const section = (title, ...kids) => (kids.flat(3).some(Boolean) ? h('section', {}, h('h2', {}, title), kids) : null);
export const fact = (text, cls = '') => h('span', { class: 'fact ' + cls }, text);
export const flag = (text) => h('div', { class: 'flag block' }, '⚑ ' + text);
// [[label, value], ...] as a stacked list; empty values are skipped.
export const kv = (pairs) => h('div', { class: 'kv' }, pairs.filter(([, v]) => has(v)).map(([k, v]) => h('div', {}, h('b', {}, k), String(v))));
// [[label, score out of 5], ...] as bars.
export const scoreBars = (pairs) => h('div', { class: 'scores' }, pairs.filter(([, v]) => v != null).map(([label, v]) => h('div', { class: 'score' }, label, h('div', { class: 'track' }, h('i', { style: `width:${(v / 5) * 100}%` })), h('b', {}, fmt(v)))));
export const linkChip = (text, href) => h('a', { class: 'fact', href, target: '_blank', rel: 'noopener' }, text + ' ↗');
