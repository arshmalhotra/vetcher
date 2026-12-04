# Vetcher

A Tinder-like way to find the right wedding venue for you and your partner. You each vote on your own, in up to
three stages, and see where you agree.

## Run it

```sh
npm start            # test mode: nothing is saved
npm run start:save   # real mode: votes are saved to data/votes.json
npm run preview      # starts from what's saved in data/, but saves nothing (and turns on the test login)
```

Open the URL it prints (port 4321; set `PORT` to change it). No dependencies to install. Needs Node 18+.

**Signing in:** type your name. There are two accounts and no passwords; the first two names entered claim them,
and after that typing a name (any capitalisation) pulls up that account. Tap your name in the header to sign out.

**Test mode** is the default. The server stores nothing: accounts and votes live in the browser tab only and are gone
when the tab is closed. Sign out and back in as the other person to play both sides, and use the
"Test: fill in the rest at random" links to jump to later stages.

## The three stages

Each stage opens once **both** people have finished the one before. The numbers below are the defaults; each
one can be changed in the settings (in brackets, see [Settings](#settings)).

1. **Regions** — like or pass. The card shows the region, photos, and how far it is from the nearest airport.
   A region is eliminated only when both of you pass (`regions.eliminateWhen`). If you already know roughly where
   you want to look, you can tick regions off a list instead of swiping through them (`regions.swipeEnabled`).
2. **Venues** — only venues in surviving regions, ordered: regions you both liked, then yours, then your partner's
   (those last two are flagged on the card), shuffled separately for each of you within each group
   (`venues.order`). Pass = 0 events. Like asks how many events you could hold there (`events.max`, 5):
   **1–3** puts it in the cluster pile, **4–5** makes it a single-venue candidate (`clusters.maxEventsPerVenue`).
   A match means you both chose the same category. Venues where you chose different categories come back once,
   flagged with your partner's answer, before clusters are built (`venues.reviewMismatches`); you both see them
   in the same order, since that part is best done together.
3. **Clusters** — generated from your picks (`clusters.enabled`). Every venue with rooms (`clusters.hubNeedsRooms`)
   that at least one of you put in the cluster pile becomes a hub, joined by every other venue you'd both hold at
   least one event at within a 10 minute walk (`clusters.walkMinutes`). Walking times are real walking routes
   from `travel.json`; where a pair has no route on file it falls back to 650 m straight-line
   (`clusters.fallbackWalkKm`). A + B and B + A both appear, once per hub. Yes or no, in the same order for both.

Swipe right / left or use the buttons; tap the sides of a photo to flip through; tap the name or **i** for details.
Keyboard: `←` `→`, space for the next photo, Enter for details, number keys in the events prompt, `z` to undo.

**Lists** shows the results for each stage (both liked, only one of you, mismatches, cluster matches, and so on),
venues and clusters grouped by region. Tap anything to re-read it and change your vote. Your partner's answer is
hidden until you have voted yourself.

## Settings

`settings.json` holds the defaults. To change something for your copy, create `settings.local.json` (git-ignored)
with just the values you want to differ, for example regions picked from a list and no clusters:

```json
{ "clusters": { "enabled": false }, "regions": { "swipeEnabled": false } }
```

The server checks every value when it starts and stops with a message if one is off. After that, edits apply on
the next page load (no restart needed). Changing settings partway through voting is allowed but can move things
around: for example, changing `clusters.maxEventsPerVenue` re-sorts venues you've already rated into the other pile.

| Setting | Default | What it does |
| --- | --- | --- |
| `events.max` | `5` | The most events you can pick for one venue (1–9). |
| `clusters.enabled` | `true` | `false` drops the cluster pile and the clusters stage: a venue is then a plain yes (it hosts everything) or no, and venues are the last stage. |
| `clusters.maxEventsPerVenue` | `3` | Ratings up to this go in the cluster pile, anything above makes the venue an all-in-one candidate. Set it to `events.max` or more and every venue goes in the cluster pile. |
| `clusters.walkMinutes` | `10` | The longest walk between two venues in the same cluster, by real walking route. Raise it and run `npm run travel`, which routes pairs far enough apart to cover it. |
| `clusters.fallbackWalkKm` | `0.65` | For pairs with no walking route on file: the straight-line distance counted as walkable. |
| `clusters.hubNeedsRooms` | `true` | Only a venue with rooms can anchor a cluster, so everyone has somewhere to stay. `false` lets any venue in the cluster pile be a hub. |
| `guestCount` | `140` | Your guest count. Venue details say whether the largest space fits it, is too small, or has no capacity on file; region details count each. `null` hides capacity checks. |
| `regions.swipeEnabled` | `true` | `false` turns the regions stage into a checklist: each of you ticks the regions you'd consider (tap **i** for a region's details) and taps Done. Ticked counts as a like, unticked as a pass, so everything after works the same. |
| `regions.eliminateWhen` | `"both"` | `"both"`: a region is dropped only when you both pass. `"either"`: as soon as one of you passes. |
| `venues.order` | `"shuffled"` | `"shuffled"`: each of you gets your own random order (the same every time you open it). `"score"`: best-scored venues first, the same for both. |
| `venues.reviewMismatches` | `true` | `false` skips the review of venues you rated differently. They still show in Lists under Mismatched. |
| `family.ratingAspects` | Visuals, Location, Event spaces | What family members rate shared venues on, 1–5 each: a list of `{ "category", "description" }`, where the description says what a 1 and a 5 mean. See [Family portal](#family-portal-and-demo). |
| `basePath` | `""` | Where the app is served: `""` for the root, or a path like `"/vetcher"` when it runs inside another site. |
| `auth.mode` | `"names"` | `"names"`: two accounts, sign in by typing your name. `"token"`: the wedding website's signed login cookie decides who you are (see [Family portal](#family-portal-and-demo)). |
| `auth.loginUrl` | `"/login"` | With token login: where to send people who aren't signed in (a `return` link is added). |
| `auth.couple.a`, `auth.couple.b` | `null` | With token login: the two guest UUIDs that own voter accounts `a` and `b`. |

`PORT` and `SAVE` stay environment variables, since they depend on where the app runs rather than how it behaves.

## Files

| Path | What it is |
| --- | --- |
| `venues.json` | The venue data. Replace it at any time; refresh the page to see changes. |
| `regions.json` | Hand-written notes per region: blurb, nearest airports, transit time, map centre. Edit freely. |
| `fixes.json` | Corrections applied on top of `venues.json` (stray regions folded together, wrong cities) so they survive regenerating it. |
| `geocodes.json` | Coordinates for each venue, generated by `npm run geocode` (OpenStreetMap). Needed for clusters and maps. |
| `manual-locations.json` | Coordinates you look up yourself for venues the geocoder got wrong or couldn't find. |
| `travel.json` | Walking times between nearby venues and driving times from the airport, generated by `npm run travel`. |
| `settings.json` | Settings (see [Settings](#settings)); `settings.local.json` overrides them for your copy. |
| `rates.json` | Nightly rates researched separately, used only where `venues.json` has no `estNightlyRate`. |
| `photos/` | Downloaded photos, 10 per venue and 8 per region. Only `manifest.json` (each photo's source URL) is checked in; `npm run photos -- --restore` downloads the rest. |
| `muse/` | Hand-picked photo links (`photos.json`) and links reviewed and rejected (`rejected-photos.json`), both read by `npm run photos`. |
| `private/` | Git-ignored. Local-only files: coordinates and travel times you keep to yourself (`geocodes.local.json`, `travel.local.json`, read by the server only) and extra search engines for the photo script (`search-engines.mjs`). |
| `data/votes.json` | Accounts and both people's votes. Only written in real mode. Delete it to start over. |
| `data/family.json` | What you shared with family and their ratings (token login only). Only written in real mode. |
| `server.js`, `lib/` | The server and the data loading it shares with the scripts. |
| `public/` | The web app (see below). |
| `scripts/` | Geocoding, travel times and the photo pipeline. |

## On a fresh clone

The photos aren't in the repo (they belong to the venues and photographers who took them). Download them from
the source URLs recorded in `photos/manifest.json`:

```sh
npm run photos -- --restore
```

Links that have since died are listed at the end; `npm run photos` refills those sets from the hand-picked links.

## How the front end is laid out

Plain DOM and native ES modules, so there is no build step: the browser loads `public/app.js` and follows its
imports.

| Path | What's in it |
| --- | --- |
| `app.js` | The shell: loads the data, draws the header and the current screen, keyboard shortcuts. Also runs `/demo/`. |
| `family.js`, `family.html` | The family portal (`/family/`): the shared list, one item's page and the rating form. |
| `core/` | No DOM beyond the `h()` helper. `store.js` holds the shared state (read the live exports, change it with the setters), `votes.js` reads and casts votes, `progress.js` works out each person's stage and what's left, `clusters.js` and `geo.js` build clusters and walking/driving times, `kinds.js` is the registry the three views fill in, `api.js` talks to the server, `ui.js` is the render loop. |
| `components/` | Reusable pieces: `card.js` (photo card), `swipe-deck.js` (drag to vote), `rating.js` (the events prompt), `detail-sheet.js` and `detail-parts.js` (the details sheet), `list-view.js` (tabbed lists), `stepper.js`, `map.js`, `share.js` (share with family) and `feedback.js` (what the family thinks). |
| `views/` | `regions.js`, `venues.js` and `clusters.js` each register one kind of item: its card, details, list line and list tabs. `sign-in.js`, `swipe.js`, `lists.js` and `region-picker.js` (regions as a checklist) are the screens. |
| `css/` | One stylesheet per screen or component, loaded in order from `index.html`. |

To add something new to vote on, write a view that calls `defineKind()` (see the comment at the top of
`core/kinds.js`) and give it a stage in `core/progress.js`.

## Family portal and demo

Inside the wedding website, Vetcher also lets both families weigh in on your shortlist. This needs token login
(`auth.mode: "token"`): the wedding site signs people in and Vetcher reads who they are from its cookie, as
described below. Access is by tags on each guest:

| Page | Tag | What it is |
| --- | --- | --- |
| `/` (or `basePath/`) | `vetcher-admin` | The full app for the two of you, plus sharing and the family's ratings. |
| `family/` | `vetcher-family` | The family portal. |
| `demo/` | either | The full app with every venue, nothing saved. |

- **Sharing:** venue and cluster details get a **Share with family** button, the All-in-one tab gets **Share all**, and
  Lists gets a **Shared with family** tab. A shared cluster is rated as a whole.
- **The family portal** lists what you shared, grouped by region. Each family member rates each item 1–5 on
  `family.ratingAspects` and can add notes, and can come back and change them. They only ever see their own.
- **What the family thinks:** shared items' details show the average per aspect and each person's scores and notes;
  list rows show how many rated and the average.
- **The demo:** you play one partner and the app plays the other, filling in their side of each stage as soon as you
  finish yours. A button fills in the rest of a stage at random. Nothing is saved, and it never sees your votes.

**The login cookie** (what the other site must set): a cookie named `session` (`Path=/`, `HttpOnly`, `Secure`,
`SameSite=Lax`) holding a JWT signed with HMAC-SHA256 using the shared `SESSION_SECRET`. Its payload is
`{ sub, guests, name, tags, iat, exp }`: `sub` is the signed-in person's ID (matched against `auth.couple`), `tags`
decides what they can open, and `exp` is when it expires. Not signed in or expired → redirect to `auth.loginUrl`
with `?return=<the page>`; signed in without the right tag → a "not available" page.

Running it with token login:

```sh
SESSION_SECRET=... SAVE=1 npm start     # the secret shared with the wedding site
```

To try it without the wedding site, set `auth.mode` to `"token"` in `settings.local.json` and start with
`DEV_LOGIN=1 npm start`. Unsigned requests then go to a stand-in login page at `dev-login`, where you can be either
of the couple, a family member or a generic guest. Never turn `DEV_LOGIN` on when the site is deployed.

## After changing venues.json

```sh
npm run geocode      # locate new venues
npm run travel       # walking and driving times for anything new (slow: the free routing server is rate-limited)
npm run photos       # fetch photos for anything new, delete photos for venues that are gone
```

Votes, photos and coordinates are matched to venues by **name**, so reordering or regenerating the file is safe.
Renaming a venue makes it a new one. A region name that isn't in `regions.json` still works, just without the
airport and transit notes.

- **Locations by hand:** `manual-locations.json` lists venues with no location. In Google Maps, right-click the
  venue, click the coordinates to copy them, and paste them as the value: `"oceancliff": "41.4622, -71.3413"`.
  Then run `npm run geocode` and `npm run travel`. Venues without a location can't join clusters.
  `npm run geocode -- --retry` retries the automatic lookup for venues that could not be found.
- **Geocoder:** OpenStreetMap (Nominatim, then Photon) by default. A result only counts if it is a building or venue
  whose name has most of the venue's distinctive words, and a street address only if the house number matches,
  because OpenStreetMap search is fuzzy. That leaves about 60 venues without a location in the published
  `geocodes.json`; they can't join clusters until placed in `manual-locations.json`.
  `npm run geocode -- --esri` tries Esri's ArcGIS geocoder first, which finds more hotels, but Esri's terms don't
  allow storing its free results, so don't commit them. Keep them in `private/geocodes.local.json` instead (same
  format as `geocodes.json`): the server uses an entry from there whenever the published file has no location for
  that venue. Walking and driving times for those venues go in `private/travel.local.json`, same format as
  `travel.json`. `--fresh` looks every venue up again.
- **Travel times** come from OpenStreetMap routing (routing.openstreetmap.de). If the server refuses requests the
  script saves its progress and stops; run it again later and it carries on.
- **Rates by hand:** add `"<venue key>": { "rate": "$300-450", "basis": "where the number came from" }` to
  `rates.json`. A rate in `venues.json` always wins.
- **Photos:** `npm run photos -- --only <key>` redoes one set (`region--<key>` for a region); `--force` redoes
  everything. Of the 10 venue photos, 4 show the building, grounds and rooms (from searches
  without "wedding" in them, with wedding-looking results filtered out) and 6 come from wedding searches, showing
  the spaces set up for events (placed last). Hand-picked links in `muse/photos.json` are used first
  (`venuePhotos` for the venue shots; `weddingPhotos` plus `extraPhotos` for the event shots). Up to 8 venue
  candidates are compared with Apple's Vision framework (`scripts/similarity.swift`, compiled automatically) and
  the 4 most distinct are kept; wedding shots that nearly repeat one already kept are skipped. Photos already on
  disk are reused rather than downloaded again.
  Sources: hand-picked links and `photoLinks` pages first, then the Brave Search API if you set `BRAVE_API_KEY`
  (`BRAVE_API_KEY=... npm run photos -- --force`); without a key there is no image search. Other engines can be
  added locally in `private/search-engines.mjs`. URLs in `muse/rejected-photos.json` are never used. Each photo's
  source URL, page and engine are in `photos/manifest.json`. Resizing uses macOS `sips`, so run this on the Mac and copy the `photos/` folder to
  wherever the app is hosted.

## Hosting

There is no build step: the app is a small Node server (no dependencies), not a static site, because both
people's votes have to be stored in one shared place. The easiest way to run it is Docker:

1. Put the project folder, including `photos/`, on the machine that will host it.
2. In that folder, run `docker compose up -d --build`.
3. Open `http://<host>:4321`.

Votes are saved to `data/votes.json` on the host (saving is on in `docker-compose.yml`; set `SAVE: "0"` for test
mode). `private/` is mounted read-only too, for the local coordinate and travel overlays; it can be left empty. `photos/` is mounted read-only, so after updating photos copy the folder over; after changing the `.json`
files, run `docker compose up -d --build` again. Votes in `data/` are kept.

Without Docker: install Node 18+ and run `SAVE=1 node server.js` in the project folder.
The maps load tiles from OpenStreetMap and Google Maps, so the browser needs internet access.

## Credits

- Map data, venue coordinates (`geocodes.json`) and walking and driving times (`travel.json`) © [OpenStreetMap](https://www.openstreetmap.org/copyright)
  contributors, available under the Open Database License. Geocoding by [Nominatim](https://nominatim.org/) and
  [Photon](https://photon.komoot.io/); routing by [FOSSGIS](https://routing.openstreetmap.de/) (OSRM).
- Maps drawn with [Leaflet](https://leafletjs.com/) (BSD 2-Clause), bundled in `public/vendor/`.
- Photos belong to the venues and photographers who published them. They aren't redistributed here; the
  manifest only records where each one came from.

## License

The code is under the [MIT License](LICENSE). It doesn't cover the venue information, map data or photos described
under Credits, which stay with their owners and licenses.
