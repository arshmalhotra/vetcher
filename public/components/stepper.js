// The row of three stages. stepper(): where you are (done / current / still to come).
// stagePicker(): the same row as buttons, for choosing which stage's results to look at.
import { h } from '../core/dom.js';
import { STAGES, STAGE_TITLE } from '../core/store.js';

// current: the index of the stage you're on, or STAGES.length when everything is done.
export const stepper = (current) =>
  h('div', { class: 'stepper' }, STAGES.map((s, i) => h('span', { class: i < current ? 'done' : i === current ? 'on' : '' }, `${i + 1} ${STAGE_TITLE[s]}`)));

export const stagePicker = (selected, onPick) =>
  h('div', { class: 'stepper pick' }, STAGES.map((s) => h('button', { class: s === selected ? 'on' : '', onclick: () => onPick(s) }, STAGE_TITLE[s])));
