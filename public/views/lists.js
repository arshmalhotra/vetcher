// The Lists screen: each stage's results (both liked, only one of you, matches, mismatches, and so on).
// Tap anything to re-read it and change your vote.
import { h } from '../core/dom.js';
import { nav } from '../core/store.js';
import { render } from '../core/ui.js';
import { kinds } from '../core/kinds.js';
import { stagePicker } from '../components/stepper.js';
import { listView } from '../components/list-view.js';

export function listsView() {
  const kind = Object.values(kinds).find((k) => k.stage === nav.listStage);
  return h(
    'div',
    { class: 'lists' },
    stagePicker(nav.listStage, (s) => { nav.listStage = s; render(); }),
    listView(kind.lists(), nav.listTab[nav.listStage], (id) => { nav.listTab[nav.listStage] = id; render(); }, nav.listStage)
  );
}
