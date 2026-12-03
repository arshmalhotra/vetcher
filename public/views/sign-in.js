// Signing in. No passwords: typing a name pulls up that account. There are two accounts; a new name claims a
// free one (after a "create this account?" confirmation, so a typo doesn't use up the second account).
import { h } from '../core/dom.js';
import { state, saving, nav, history, setState, setSignedIn } from '../core/store.js';
import { save, refreshState, storage } from '../core/api.js';
import { render } from '../core/ui.js';

const sameName = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();

// Sign in as 'a' or 'b' on this device, or out with null.
export function setMe(id) {
  setSignedIn(id);
  if (id) storage().setItem('vetcher.me', id);
  else storage().removeItem('vetcher.me');
  storage().removeItem('venueTinder.me'); // from before the app was renamed
  history.length = 0;
  nav.view = 'swipe';
  render();
}

export function signInView() {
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
    h('h1', {}, '💍 Vetcher'),
    h('p', {}, 'Regions first, then venues, then clusters. Vote separately and see where you agree.'),
    input,
    button,
    msg,
    saving ? null : h('p', { class: 'test-note' }, 'Test mode: nothing is saved. Accounts and votes last until you close this tab.')
  );
}
