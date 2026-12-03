// The photo card: the top of the swipe deck, and the hero of the details sheet.
// `spec` describes what's on it (see each view's card()): { photos, pill, title, lines, flags, labelled }.
import { h } from '../core/dom.js';

export function photoCard(spec, yesStamp = 'YES') {
  let index = 0;
  const photos = spec.photos || [];
  const img = h('img', { class: 'photo', alt: '', draggable: 'false' });
  const bars = h('div', { class: 'bars' }, photos.length > 1 ? photos.map(() => h('i')) : []);
  const shot = h('div', { class: 'shot-label' });
  const el = h(
    'div',
    { class: 'card' },
    photos.length ? img : h('div', { class: 'placeholder' }, 'No photos yet'),
    bars,
    spec.labelled && photos.length ? shot : null,
    h('div', { class: 'shade' }),
    h(
      'div',
      { class: 'meta' },
      (spec.flags || []).map((f) => h('div', { class: 'flag' }, '⚑ ' + f)),
      h('div', { class: 'pill' }, spec.pill),
      h('h2', {}, spec.title),
      spec.lines.map((line, i) => h('div', { class: i === 0 ? 'region' : 'sub' }, line))
    ),
    h('div', { class: 'stamp yes' }, yesStamp),
    h('div', { class: 'stamp no' }, 'NOPE')
  );
  // Shows photo i (clamped), lights its progress bar, and preloads the next one.
  const show = (i) => {
    if (!photos.length) return;
    index = Math.max(0, Math.min(photos.length - 1, i));
    img.src = photos[index].url;
    [...bars.children].forEach((b, n) => b.classList.toggle('on', n === index));
    shot.textContent = photos[index].label || '';
    if (photos[index + 1]) new Image().src = photos[index + 1].url;
  };
  show(0);
  return { el, step: (d) => show(index + d) };
}
