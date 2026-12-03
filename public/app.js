// Venue Tinder front end. Plain DOM, no build step.
//
// Three stages, each person voting separately:
//   1. Regions   like / pass. A region is only eliminated when both people pass on it.
//   2. Venues    reject (0 events) or say how many events you could hold there:
//                1-3 = part of a walkable cluster, 4-5 = single venue for everything.
//                Venues where the two of you landed in different categories come back once for review.
//   3. Clusters  built from the venues: a hub hotel plus considered venues within walking distance. Yes / no.

import { h } from './core/dom.js';
import { has, avg, fmt, plural } from './core/format.js';
import { api, save, refreshState, storage, TEST_KEY } from './core/api.js';
import { render, setRenderer, go } from './core/ui.js';
import { otherOf, other, nameOf, regionVote, venueVote, eventsOf, clusterVote, category, eventsLabel, yesNoLabel, voteClass, regionStatus, castVote, undo } from './core/votes.js';
import { km, walkText, nearestAirport } from './core/geo.js';
import { clusterPhotos } from './core/clusters.js';
import { derive, randomFill } from './core/progress.js';
import { photoCard } from './components/card.js';
import { rate, modalOpen, modalKey } from './components/rating.js';
import { deck, clearDeck, swipeTop, currentCard } from './components/swipe-deck.js';
import { openDetail, closeDetail, detailOpen } from './components/detail-sheet.js';
import { kinds, getItem, cardSpec, voteOn, voteLabel } from './core/kinds.js';
import { regionStats } from './views/regions.js';
import './views/venues.js';
import './views/clusters.js';
import {
  STAGES, STAGE_TITLE, venues, regions, airports, walks, venueBy, regionBy, state, me, saving, D, nav, history,
  setData, setState, setSignedIn, setSaving, setDerived,
} from './core/store.js';

const app = document.getElementById('app');

// ---------- photo card ----------
const makeCard = (item) => ({ ...photoCard(cardSpec(item), kinds[item.kind].yesStamp), item });

// ---------- swipe view ----------
function stepper() {
  const current = D.now.stage === 'done' ? 3 : STAGES.indexOf(D.now.stage);
  return h('div', { class: 'stepper' }, STAGES.map((s, i) => h('span', { class: i < current ? 'done' : i === current ? 'on' : '' }, `${i + 1} ${STAGE_TITLE[s]}`)));
}
function testFill(who, label) {
  if (saving) return null;
  return h('button', { class: 'test-fill', onclick: () => randomFill(who) }, label);
}
function swipeView() {
  const now = D.now;
  const box = h('div', { class: 'deck' });
  clearDeck();
  if (now.stage === 'done') {
    box.append(h('div', { class: 'empty' }, h('b', {}, 'That’s everything'), D.clusters.length ? 'You’ve both been through every region, venue and cluster.' : 'No clusters came out of your venue picks, so there is nothing left to vote on.', h('button', { class: 'btn', onclick: () => go('lists') }, 'See the results')));
    return h('div', { class: 'deck-view' }, stepper(), box);
  }
  if (now.waiting) {
    box.append(h('div', { class: 'empty' }, h('b', {}, state.voters[other()] ? `Waiting for ${nameOf(other())}` : 'Waiting for your partner to sign in'), state.voters[other()] ? now.text : 'The second account hasn’t been created yet. The next stage opens once you have both finished this one.', saving ? h('button', { class: 'btn ghost', onclick: async () => { setState(await refreshState()); render(); } }, 'Check again') : h('p', {}, 'Test mode: tap your name to sign out and sign in as the other person, or:'), state.voters[other()] ? testFill(other(), `Test: fill in ${nameOf(other())}’s side at random`) : null));
    return h('div', { class: 'deck-view' }, stepper(), box);
  }
  const what = now.review ? 'mismatches reviewed' : `${now.stage} done`;
  return h(
    'div',
    { class: 'deck-view' },
    stepper(),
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

// ---------- lists ----------
// Your partner's answer only shows on things you have already voted on yourself.
function listDefs() {
  return Object.fromEntries(Object.values(kinds).map((k) => [k.stage, k.lists()]));
}
function voteTags(item) {
  const tag = (who) => {
    const hidden = who !== me && voteOn(item, me) == null;
    const v = voteOn(item, who);
    const text = hidden ? 'hidden until you vote' : voteLabel(item, v);
    return h('span', { class: 'vote-tag ' + (hidden ? '' : voteClass(v)) }, `${nameOf(who)}: ${text}`);
  };
  return h('div', { class: 'votes' }, tag(me), tag(other()));
}
function listRow(item) {
  const spec = cardSpec(item);
  const sub = kinds[item.kind].listLine(getItem(item), spec);
  return h('button', { class: 'row', onclick: () => openDetail(item) }, spec.photos[0] ? h('img', { src: spec.photos[0].url, alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }), h('div', { class: 'body' }, h('h3', {}, spec.title), h('div', { class: 'region' }, sub), voteTags(item)));
}
function listsView() {
  const defs = listDefs();
  const def = defs[nav.listStage];
  const tabId = def.tabs.some((t) => t[0] === nav.listTab[nav.listStage]) ? nav.listTab[nav.listStage] : def.tabs[0][0];
  const rowsFor = (t) => def.items.filter(t[3]);
  const tab = def.tabs.find((t) => t[0] === tabId);
  const rows = rowsFor(tab).sort(def.sort);
  return h(
    'div',
    { class: 'lists' },
    h('div', { class: 'stepper pick' }, STAGES.map((s) => h('button', { class: s === nav.listStage ? 'on' : '', onclick: () => { nav.listStage = s; render(); } }, STAGE_TITLE[s]))),
    h('div', { class: 'chips' }, def.tabs.map((t) => h('button', { class: 'chip' + (t[0] === tabId ? ' on' : ''), onclick: () => { nav.listTab[nav.listStage] = t[0]; render(); } }, t[1], h('span', {}, String(rowsFor(t).length))))),
    h('div', { class: 'list' }, h('div', { class: 'hint' }, tab[2]), rows.length ? rows.map(listRow) : h('div', { class: 'hint' }, 'Nothing here yet.'))
  );
}

// ---------- sign in ----------
// No passwords: typing a name pulls up that account. There are two accounts; a new name claims a free one.
const sameName = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
function signInView() {
  const input = h('input', { placeholder: 'Your name', autocomplete: 'off', autocapitalize: 'words' });
  const msg = h('p', {});
  let pending = null; // name waiting for "create this account?" confirmation
  const button = h('button', { class: 'btn', type: 'submit' }, 'Continue');
  input.addEventListener('input', () => { pending = null; msg.textContent = ''; button.textContent = 'Continue'; });
  return h(
    'form',
    {
      class: 'setup',
      onsubmit: async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        setState(await refreshState());
        const existing = ['a', 'b'].find((id) => state.voters[id] && sameName(state.voters[id], name));
        if (existing) return setMe(existing);
        const free = ['a', 'b'].find((id) => !state.voters[id]);
        if (!free) return void (msg.textContent = `No account called “${name}”. The two accounts are ${state.voters.a} and ${state.voters.b}.`);
        if (pending !== name) {
          pending = name;
          msg.textContent = `No account called “${name}” yet.`;
          button.textContent = `Create “${name}”`;
          return;
        }
        try {
          setState(await save('/api/voters', { [free]: name }));
          setMe(free);
        } catch (err) {
          msg.textContent = err.message;
        }
      },
    },
    h('h1', {}, '💍 Venue Tinder'),
    h('p', {}, 'Regions first, then venues, then clusters. Vote separately and see where you agree.'),
    input,
    button,
    msg,
    saving ? null : h('p', { class: 'test-note' }, 'Test mode: nothing is saved. Accounts and votes last until you close this tab.')
  );
}
function setMe(id) {
  setSignedIn(id);
  if (id) storage().setItem('venueTinder.me', id);
  else storage().removeItem('venueTinder.me');
  history.length = 0;
  nav.view = 'swipe';
  render();
}

// ---------- shell ----------
function renderApp() {
  if (!me || !state.voters[me]) {
    app.replaceChildren(signInView());
    app.querySelector('input')?.focus();
    return;
  }
  setDerived(derive(me));
  app.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('button', { class: 'who', title: 'Sign out', onclick: () => { if (confirm(`Sign out of ${state.voters[me]}’s account?`)) setMe(null); } }, h('span', { class: 'avatar' }, state.voters[me][0].toUpperCase()), state.voters[me]),
      h('nav', { class: 'tabs' }, h('button', { class: nav.view === 'swipe' ? 'on' : '', onclick: () => go('swipe') }, 'Swipe'), h('button', { class: nav.view === 'lists' ? 'on' : '', onclick: () => go('lists') }, 'Lists'))
    ),
    saving ? null : h('div', { class: 'test-banner' }, 'Test mode · nothing is saved'),
    nav.view === 'swipe' ? swipeView() : listsView()
  );
}

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  if (modalOpen()) return modalKey(e.key);
  if (detailOpen()) {
    if (e.key === 'Escape') closeDetail();
    return;
  }
  const top = currentCard();
  if (nav.view !== 'swipe' || !top) return;
  const keys = { ArrowRight: () => swipeTop(true), ArrowLeft: () => swipeTop(false), ' ': () => top.step(1), Enter: () => openDetail(top.item), i: () => openDetail(top.item), z: undo, Backspace: undo };
  if (keys[e.key]) (e.preventDefault(), keys[e.key]());
});

// Pick up the other person's progress while you're waiting on them or reading the lists.
setInterval(async () => {
  if (!saving || !me || detailOpen() || modalOpen() || document.hidden || !(nav.view === 'lists' || D?.now.waiting)) return;
  const fresh = await api('/api/state').catch(() => null);
  if (fresh && JSON.stringify(fresh) !== JSON.stringify(state)) (setState(fresh), render());
}, 15000);

(async function init() {
  try {
    const [data, votes, config] = await Promise.all([api('/api/data'), api('/api/state'), api('/api/config')]);
    setState(votes);
    // Biggest decisions first: regions with the most venues lead the deck.
    const withStats = data.regions.map((r) => ({ ...r, stats: regionStats(r, data.venues) })).sort((x, y) => y.stats.count - x.stats.count);
    setData({ venues: data.venues, airports: data.airports, walks: data.walks, regions: withStats });
    setSaving(config.saving);
    if (!saving) {
      const session = JSON.parse(sessionStorage.getItem(TEST_KEY) || 'null');
      if (session) setState(session);
    }
    const fromLink = new URLSearchParams(location.search).get('me');
    setSignedIn(['a', 'b'].includes(fromLink) ? fromLink : storage().getItem('venueTinder.me'));
    setRenderer(renderApp);
    render();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Can’t load'), h('p', {}, err.message)));
  }
})();
