// The Swipe screen: the deck for whatever stage you're on, or a note saying what you're waiting for.
import { h } from '../core/dom.js';
import { STAGES, state, me, saving, D, history, settings, who, setState } from '../core/store.js';
import { refreshState } from '../core/api.js';
import { render, go } from '../core/ui.js';
import { other, nameOf, undo } from '../core/votes.js';
import { randomFill } from '../core/progress.js';
import { kinds, cardSpec } from '../core/kinds.js';
import { photoCard } from '../components/card.js';
import { deck, clearDeck, swipeTop } from '../components/swipe-deck.js';
import { stepper } from '../components/stepper.js';
import { openDetail } from '../components/detail-sheet.js';
import { regionPicker } from './region-picker.js';

const makeCard = (item) => ({ ...photoCard(cardSpec(item), kinds[item.kind].yesStamp), item });

// Test mode and the demo: fills in random answers so the later stages can be tried quickly.
function testFill(voter, label) {
  if (saving) return null;
  if (who.demo) return h('button', { class: 'btn ghost demo-fill', onclick: () => randomFill(voter) }, 'Fill in the rest at random');
  return h('button', { class: 'test-fill', onclick: () => randomFill(voter) }, label);
}

// A screen with no cards: everything's done, or you're waiting for the other person.
function emptyDeck(...content) {
  clearDeck();
  return h('div', { class: 'deck' }, h('div', { class: 'empty' }, content));
}

export function swipeView() {
  const now = D.now;
  const steps = stepper(now.stage === 'done' ? STAGES.length : STAGES.indexOf(now.stage));
  if (now.stage === 'done') {
    return h('div', { class: 'deck-view' }, steps, emptyDeck(h('b', {}, 'That’s everything'), D.clusters.length || !settings.clusters.enabled ? `You’ve both been through every ${['region', 'venue', settings.clusters.enabled && 'cluster'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : 'No clusters came out of your venue picks, so there is nothing left to vote on.', h('button', { class: 'btn', onclick: () => go('lists') }, 'See the results')));
  }
  if (now.waiting) {
    const partner = state.voters[other()];
    return h(
      'div',
      { class: 'deck-view' },
      steps,
      emptyDeck(
        h('b', {}, partner ? `Waiting for ${nameOf(other())}` : 'Waiting for your partner to sign in'),
        partner ? now.text : 'The second account hasn’t been created yet. The next stage opens once you have both finished this one.',
        saving ? h('button', { class: 'btn ghost', onclick: async () => { setState(await refreshState()); render(); } }, 'Check again') : h('p', {}, 'Test mode: tap your name to sign out and sign in as the other person, or:'),
        partner ? testFill(other(), `Test: fill in ${nameOf(other())}’s side at random`) : null
      )
    );
  }
  if (now.picker) return regionPicker(steps, testFill(me, 'Test: fill in the rest at random'));
  const what = now.review ? 'mismatches reviewed' : `${now.stage} done`;
  return h(
    'div',
    { class: 'deck-view' },
    steps,
    now.review ? h('div', { class: 'review-note' }, `You and ${nameOf(other())} rated these differently. Have another look, then rate again (the same answer is fine).`) : null,
    deck(now.items, makeCard, openDetail),
    h('div', { class: 'progress' }, `${now.done} of ${now.total} ${what}`, testFill(me, 'Test: fill in the rest at random')),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'act undo', title: 'Undo', disabled: !history.length, onclick: undo }, '↺'),
      h('button', { class: 'act no', title: 'No (←)', onclick: () => swipeTop(false) }, '✕'),
      h('button', { class: 'act yes', title: 'Yes (→)', onclick: () => swipeTop(true) }, '♥'),
      h('div', { class: 'spacer' })
    )
  );
}
