// The three kinds of thing you vote on: region, venue and cluster. Each view (views/regions.js, venues.js,
// clusters.js) registers how to find one of its items, draw its card and details, and sort it into lists:
//
//   stage       'regions' | 'venues' | 'clusters' (where its votes are stored)
//   get(key)    the item itself
//   vote(who, key), label(vote)   someone's vote on it, and how to say it
//   card(item)  the photo card: { photos, pill, title, lines, flags, labelled }
//   yesStamp    what the card stamps when you swipe right
//   heading(item, spec)  { title, sub } for the top of the details sheet
//   detail(item)         the rest of the details sheet
//   listLine(item, spec) the second line of its row in Lists
//   lists()     { items, sort, tabs: [[id, label, hint, filter], ...] } for the Lists screen
export const kinds = {};
export const defineKind = (name, def) => (kinds[name] = def);

export const getItem = ({ kind, key }) => kinds[kind].get(key);
export const cardSpec = (item) => kinds[item.kind].card(getItem(item));
export const voteOn = (item, who) => kinds[item.kind].vote(who, item.key);
export const voteLabel = (item, v) => kinds[item.kind].label(v);
