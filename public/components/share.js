// "Share with family": which venues and clusters the family portal shows. Only for the couple, with token login
// (inside the wedding website), since that's how family members are told apart.
import { h } from '../core/dom.js';
import { who, shared, setShared } from '../core/store.js';
import { api } from '../core/api.js';

export const canShare = () => who.mode === 'token' && !!who.tags?.includes('vetcher-admin') && !who.demo;
export const isShared = (item) => shared.some((s) => s.kind === item.kind && s.key === item.key);
export async function setSharing(items, on) {
  setShared(await api('/api/shared', { items, on }));
}

// What gets stored for an item: clusters keep their venues, since family can't see the votes behind them.
export const shareItem = (kind, obj) => (kind === 'cluster' ? { kind, key: obj.key, hub: obj.hub.key, members: obj.members.map((m) => m.venue.key) } : { kind, key: obj.key });

// A toggle for the details sheet. Updates itself in place rather than redrawing the sheet.
export function shareButton(kind, obj) {
  if (!canShare()) return null;
  const item = shareItem(kind, obj);
  const btn = h('button', { class: 'share-btn' });
  const paint = () => {
    btn.classList.toggle('on', isShared(item));
    btn.textContent = isShared(item) ? '✓ Shared with family' : 'Share with family';
  };
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    await setSharing([item], !isShared(item));
    btn.disabled = false;
    paint();
  });
  paint();
  return h('div', { class: 'share-row' }, btn);
}
