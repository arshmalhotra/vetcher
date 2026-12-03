// What the family thought of a shared venue or cluster (from the family portal), for the couple's views.
import { h } from '../core/dom.js';
import { feedback, settings } from '../core/store.js';
import { avg, fmt, plural } from '../core/format.js';
import { section, scoreBars } from './detail-parts.js';
import { canShare } from './share.js';

// [{ name, scores, notes, updated }] for one item, most recent first.
export function feedbackFor(item) {
  const id = `${item.kind}:${item.key}`;
  return Object.values(feedback)
    .map((f) => f.items[id] && { name: f.name, ...f.items[id] })
    .filter((r) => r && (Object.keys(r.scores).length || r.notes))
    .sort((x, y) => y.updated.localeCompare(x.updated));
}
const average = (ratings) => avg(ratings.flatMap((r) => Object.values(r.scores)));

// "2 family ratings · 4.2" for list rows.
export function feedbackTag(item) {
  if (!canShare()) return null;
  const ratings = feedbackFor(item);
  if (!ratings.length) return null;
  const mean = average(ratings);
  return h('span', { class: 'vote-tag family' }, `${plural(ratings.length, 'family rating')}${mean != null ? ` · ${fmt(mean)}` : ''}`);
}

// The details-sheet section: averages per aspect, then each person's scores and notes.
export function feedbackSection(item) {
  if (!canShare()) return null;
  const ratings = feedbackFor(item);
  if (!ratings.length) return null;
  const aspects = settings.family.ratingAspects.map((a) => a.category);
  const when = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return section(
    'What the family thinks',
    scoreBars(aspects.map((a) => [a, avg(ratings.map((r) => r.scores[a]).filter((n) => n != null))])),
    h(
      'div',
      { class: 'fam-feedback' },
      ratings.map((r) =>
        h(
          'div',
          { class: 'fam-one' },
          h('div', { class: 'fam-who' }, h('b', {}, r.name), h('small', {}, when(r.updated))),
          h('div', { class: 'fam-scores' }, aspects.filter((a) => r.scores[a] != null).map((a) => `${a} ${r.scores[a]}`).join(' · ')),
          r.notes ? h('p', { class: 'fam-notes' }, '“' + r.notes + '”') : null
        )
      )
    )
  );
}
