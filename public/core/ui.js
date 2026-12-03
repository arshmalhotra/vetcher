// The one render loop. app.js registers the renderer; everything else just calls render() after a change,
// which keeps components from importing the app shell (and the import cycles that would bring).
import { D, nav, setState } from './store.js';
import { refreshState } from './api.js';

let renderer = () => {};
export const setRenderer = (fn) => (renderer = fn);
export const render = () => renderer();

// Switch between the Swipe and Lists screens, picking up the other person's latest votes on the way.
export async function go(next) {
  nav.view = next;
  setState(await refreshState());
  if (next === 'lists' && D && D.now.stage !== 'done') nav.listStage = D.now.stage;
  render();
}
