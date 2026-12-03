// Vetcher front end. Plain DOM and native ES modules, no build step.
//
// Three stages, each person voting separately:
//   1. Regions   like / pass. A region is only eliminated when both people pass on it.
//   2. Venues    reject (0 events) or say how many events you could hold there: a few = part of a walkable
//                cluster, more = single venue for everything (thresholds in settings.json).
//                Venues where the two of you landed in different categories come back once for review.
//   3. Clusters  built from the venues: a hub hotel plus considered venues within walking distance. Yes / no.
//
// This file is the shell: it loads the data, draws the header and the current screen, and handles the keyboard.
//   core/        state, votes, progress, clusters, geography: no DOM beyond the h() helper
//   components/  reusable pieces: photo card, swipe deck, events prompt, details sheet, list view, maps
//   views/       the screens (sign in, swipe, lists) and the three kinds of item (regions, venues, clusters)

import { h } from './core/dom.js';
import { api, save, storage, testKey } from './core/api.js';
import { render, setRenderer, go } from './core/ui.js';
import { state, me, saving, D, nav, who, setData, setState, setSignedIn, setSaving, setDerived, setSettings, setWho, setShared, setFeedback } from './core/store.js';
import { undo, other } from './core/votes.js';
import { derive, randomFill } from './core/progress.js';
import { modalOpen, modalKey } from './components/rating.js';
import { canShare } from './components/share.js';
import { swipeTop, currentCard } from './components/swipe-deck.js';
import { openDetail, closeDetail, detailOpen } from './components/detail-sheet.js';
import { regionStats } from './views/regions.js';
import './views/venues.js';
import './views/clusters.js';
import { signInView, setMe } from './views/sign-in.js';
import { swipeView } from './views/swipe.js';
import { listsView } from './views/lists.js';

const app = document.getElementById('app');

function renderApp() {
  if (who.mode === 'token' && !who.voter && !who.demo) {
    app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Almost there'), h('p', {}, `You're signed in as ${who.name}, but your guest ID isn't linked to one of the two voter accounts yet (settings auth.couple).`)));
    return;
  }
  if (!me || !state.voters[me]) {
    app.replaceChildren(signInView());
    app.querySelector('input')?.focus();
    return;
  }
  setDerived(derive(me));
  // The demo plays your partner: as soon as you're waiting on them, their side of the stage fills itself in.
  if (who.demo && D.now.waiting && derive(other()).now.items.length) return randomFill(other());
  app.replaceChildren(
    h(
      'header',
      { class: 'top' },
      // With token login, signing out happens on the wedding site, so your name is just a label.
      who.mode === 'token' || who.demo
        ? h('span', { class: 'who' }, h('span', { class: 'avatar' }, state.voters[me][0].toUpperCase()), state.voters[me])
        : h('button', { class: 'who', title: 'Sign out', onclick: () => { if (confirm(`Sign out of ${state.voters[me]}’s account?`)) setMe(null); } }, h('span', { class: 'avatar' }, state.voters[me][0].toUpperCase()), state.voters[me]),
      h('nav', { class: 'tabs' }, h('button', { class: nav.view === 'swipe' ? 'on' : '', onclick: () => go('swipe') }, 'Swipe'), h('button', { class: nav.view === 'lists' ? 'on' : '', onclick: () => go('lists') }, 'Lists'))
    ),
    who.demo ? h('div', { class: 'test-banner' }, 'Demo · you’re one partner, the app plays the other · nothing is saved') : saving ? null : h('div', { class: 'test-banner' }, 'Test mode · nothing is saved'),
    nav.view === 'swipe' ? swipeView() : listsView()
  );
}

// Keyboard: ← → to vote, space for the next photo, Enter or i for details, z to undo, numbers in the events prompt.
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
    // The demo (/demo/) is the full app with nothing saved: it never reads the couple's votes, and keeps its own
    // throwaway session in this tab.
    const demo = document.querySelector('meta[name="vetcher-page"]')?.content === 'demo';
    const [data, config] = await Promise.all([api('/api/data'), api('/api/config')]);
    setWho({ ...config.who, demo });
    if (!demo) setState(await api('/api/state'));
    setSettings(config.settings);
    // Biggest decisions first: regions with the most venues lead the deck.
    const withStats = data.regions.map((r) => ({ ...r, stats: regionStats(r, data.venues) })).sort((x, y) => y.stats.count - x.stats.count);
    setData({ venues: data.venues, airports: data.airports, walks: data.walks, regions: withStats });
    setSaving(config.saving && !demo);
    if (!saving) {
      const session = JSON.parse(sessionStorage.getItem(testKey()) || 'null');
      if (session) setState(session);
    }
    if (demo) {
      setSignedIn('a');
      if (!state.voters.a) state.voters = { a: who.name || 'You', b: 'Your partner' };
    } else if (who.mode === 'token') {
      // The wedding site already told the server who you are. Name your account after you the first time.
      setSignedIn(who.voter);
      if (who.voter && !state.voters[who.voter]) setState(await save('/api/voters', { [who.voter]: who.name }));
      if (canShare()) {
        setShared(await api('/api/shared'));
        setFeedback(await api('/api/feedback'));
      }
    } else {
      const fromLink = new URLSearchParams(location.search).get('me');
      // (venueTinder.me is where this was remembered before the app was renamed.)
      setSignedIn(['a', 'b'].includes(fromLink) ? fromLink : storage().getItem('vetcher.me') ?? storage().getItem('venueTinder.me'));
    }
    setRenderer(renderApp);
    render();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'setup' }, h('h1', {}, 'Can’t load'), h('p', {}, err.message)));
  }
})();
