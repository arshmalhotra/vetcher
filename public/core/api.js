// Talking to the server, or to the tab-only test session when saving is off.
import { state, saving, who } from './store.js';

// Where a test-mode (or demo) session is kept for this tab.
export const testKey = () => (who.demo ? 'vetcher.demo' : 'vetcher.testSession');
// Where "who is signed in" is remembered: for good in real mode, for this tab only in test mode.
export const storage = () => (saving ? localStorage : sessionStorage);

// Paths are written from the app's root ('/api/state'); the leading slash is dropped so they resolve against the
// page's <base href>, which is wherever the app is served from (settings basePath).
export const api = async (path, body) => {
  const res = await fetch(path.replace(/^\//, ''), body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
  return res.json();
};

// Sends a change to the server, or applies it to the tab-only test session when saving is off.
export async function save(path, body) {
  if (saving) return api(path, body);
  if (path === '/api/voters') for (const id of ['a', 'b']) if (body[id]?.trim() && !state.voters[id]) state.voters[id] = body[id].trim().slice(0, 40);
  if (path === '/api/vote') {
    if (body.value === null) delete state[body.stage][body.voter][body.key];
    else state[body.stage][body.voter][body.key] = body.value;
  }
  sessionStorage.setItem(testKey(), JSON.stringify(state));
  return state;
}

export const refreshState = async () => (saving ? api('/api/state').catch(() => state) : state);
