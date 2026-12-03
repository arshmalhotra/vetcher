// The swipeable stack of cards. Drag the top card past the edge (or use the buttons / arrow keys) to vote;
// tap its left or right half to flip photos, or its bottom to open the details.
import { h } from '../core/dom.js';
import { settings } from '../core/store.js';
import { render } from '../core/ui.js';
import { rate, modalOpen } from './rating.js';

let topCard = null;
export const currentCard = () => topCard;

// items: the queue of { kind, key } still to vote on. makeCard(item) -> { el, item, step }.
export function deck(items, makeCard, onDetails) {
  const el = h('div', { class: 'deck' });
  topCard = null;
  if (items[1]) {
    const behind = makeCard(items[1]);
    behind.el.classList.add('behind');
    el.append(behind.el);
  }
  topCard = makeCard(items[0]);
  topCard.el.append(h('button', { class: 'info-btn', 'aria-label': 'Details', onclick: () => onDetails(items[0]) }, 'i'));
  attachDrag(topCard, onDetails);
  el.append(topCard.el);
  return el;
}
// For screens with no deck (waiting, done), so the keyboard doesn't act on a card that's gone.
export const clearDeck = () => (topCard = null);

function flyOut(card, yes) {
  card.leaving = true;
  card.el.querySelector(yes ? '.stamp.yes' : '.stamp.no').style.opacity = 1;
  card.el.classList.add('fly');
  card.el.style.transform = yes ? 'translate(140%, -6%) rotate(24deg)' : 'translate(-140%, -6%) rotate(-24deg)';
}
function resetCard(card) {
  card.el.classList.add('settle');
  card.el.style.transform = '';
  card.el.querySelectorAll('.stamp').forEach((s) => (s.style.opacity = 0));
}
export function swipeTop(yes) {
  if (!topCard || topCard.leaving || modalOpen()) return;
  const card = topCard;
  // "Consider" on a venue opens the events prompt first; the card only flies once a number is picked.
  const needsModal = card.item.kind === 'venue' && yes && settings.clusters.enabled;
  if (!needsModal) flyOut(card, yes);
  rate(card.item, yes, (voted) => {
    if (!voted) return resetCard(card);
    if (needsModal) flyOut(card, yes);
    setTimeout(render, 260);
  });
}

function attachDrag(card, onDetails) {
  const el = card.el;
  let start = null;
  const yesStamp = el.querySelector('.stamp.yes'), noStamp = el.querySelector('.stamp.no');
  el.addEventListener('pointerdown', (e) => {
    if (card.leaving || e.target.closest('.info-btn')) return;
    start = { x: e.clientX, y: e.clientY };
    el.setPointerCapture(e.pointerId);
    el.classList.remove('settle');
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    yesStamp.style.opacity = Math.max(0, Math.min(1, dx / 100));
    noStamp.style.opacity = Math.max(0, Math.min(1, -dx / 100));
  });
  const end = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    start = null;
    if (Math.hypot(dx, dy) < 8) {
      // A tap: the bottom of the card opens the details, the rest flips through photos.
      const r = el.getBoundingClientRect();
      if (e.clientY > r.bottom - r.height * 0.28) onDetails(card.item);
      else card.step(e.clientX < r.left + r.width / 2 ? -1 : 1);
      el.style.transform = '';
      return;
    }
    if (dx > 110) return swipeTop(true);
    if (dx < -110) return swipeTop(false);
    resetCard(card);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
