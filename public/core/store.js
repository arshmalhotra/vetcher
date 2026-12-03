// Shared app state. Other modules read these bindings directly (ES module imports stay live) and change them
// only through the setters below, because an imported binding can't be reassigned outside its own module.

// The stages in play, from settings (the clusters stage can be turned off).
export let STAGES = ['regions', 'venues', 'clusters'];
export const STAGE_TITLE = { regions: 'Regions', venues: 'Venues', clusters: 'Clusters' };

// Data from the server, loaded once at start-up.
export let venues = [], regions = [], airports = {}, walks = {};
export let venueBy = {}, regionBy = {};

// Both people's votes: { voters: { a, b }, regions: { a: {}, b: {} }, venues: { a: {}, b: {} }, clusters: { a: {}, b: {} } }
export let state = { voters: { a: '', b: '' }, regions: { a: {}, b: {} }, venues: { a: {}, b: {} }, clusters: { a: {}, b: {} } };
// Who is signed in on this device: 'a' | 'b' | null.
export let me = null;
// When the server runs without saving (the default), everything lives in this browser tab only:
// accounts and votes go to sessionStorage and disappear when the tab is closed.
export let saving = false;
// Derived progress for the signed-in person, rebuilt on every render (see core/progress.js).
export let D = null;
// settings.json (+ settings.local.json), as sent by the server. See "Settings" in the README.
export let settings = {};
// Who the server says you are: { mode: 'names' | 'token', name, tags, voter, demo }. demo: the /demo/ page. With token login (inside the
// wedding website) `voter` is your account, and there's no sign-in screen.
export let who = { mode: 'names' };
// Venues and clusters shared with the family portal (components/share.js), and what family said about them
// ({ [guest]: { name, items } }, components/feedback.js).
export let shared = [];
export let feedback = {};
// Which screen is showing, and which stage and tab the Lists screen is on.
export const nav = { view: 'swipe', listStage: 'regions', listTab: {} };
// For undo: [{ stage, key, prev }]
export const history = [];

export function setData(data) {
  ({ venues, airports, walks, regions } = data);
  venueBy = Object.fromEntries(venues.map((v) => [v.key, v]));
  regionBy = Object.fromEntries(regions.map((r) => [r.key, r]));
}
export const setState = (next) => (state = next);
export const setSignedIn = (who) => (me = who);
export const setSaving = (on) => (saving = on);
export const setDerived = (d) => (D = d);
export const setWho = (w) => (who = w);
export const setShared = (s) => (shared = s);
export const setFeedback = (f) => (feedback = f);
export function setSettings(s) {
  settings = s;
  STAGES = ['regions', 'venues', ...(s.clusters.enabled ? ['clusters'] : [])];
}
