# Tilemoth

A colour-by-number web app for kids and adults. Works on iPhone and iPad, no ads, no accounts, no tracking. Everything runs in the browser and progress is saved on the device.

## Layout

- `site/` is what Cloudflare Pages serves. The manifest, icons and privacy page are committed; `index.html`, `sw.js` and `_headers` are built by `node tools/build.js site` (Pages runs it on every deploy) and are not committed, so two branches never conflict over a build.
- `src/` is the source: `app.js`, `app.css`, `economy.js` (Moondust, Finds, tools, moths), `pay.js` (Tilemoth Plus switch), the picture data (`pictures.js`, `scenes.js`, `images.js`), `raster.js` and `index.template.html`.
- `tools/` holds the build and picture tools. `build.js` joins `src/` into one `index.html`.
- `images/` holds the source pixel art that `tools/convert.js` turns into `src/images.js`.
- `test/` holds the jsdom flow tests and render scripts.
- `e2e/` holds the end-to-end tests: whole player journeys in real browsers, plus screenshots that fail on unexpected change.
- `.github/workflows/test.yml` runs every test on each pull request, and after a merge waits for the deploy and runs the smoke tests against the live site.
- `design/` holds the research and design notes.

## Build

```
node tools/build.js site   # writes site/index.html, site/sw.js, site/_headers
tools/test.sh              # builds, then runs unit, features, economy-ui, run and pwa tests, then the e2e tests where browsers are installed
npm run e2e                # end-to-end: WebKit as an iPhone (390pt, touch) and an iPad, Chromium for offline and updates
```

Changes go through pull requests; GitHub runs all the tests on each one, and Cloudflare Pages builds a preview of the branch. New screenshots from a first run are saved in the run's `e2e` artifact, to be committed under `e2e/snapshots/`.

`build.js` needs only Node. Cloudflare Pages runs the same command on every push, so the deployed site always matches `src/`. `node tools/build.js` (no argument) writes the single-file version to `out/` for the Claude artifact. The picture tools and tests (`convert.js`, `pixelart.js`, `scenes.js`, `test/`) also need `jsdom` (from `npm ci`) and `@napi-rs/canvas`, which the picture tools load from `/tmp/jsd/node_modules`.

## Home Screen app and updates

- `site/manifest.webmanifest` plus the apple-touch icon make it installable: in Safari, Share, then Add to Home Screen. It opens full screen.
- `site/sw.js` caches the app so it works offline. Its version is a hash of everything shipped, so any change to `src/` makes a new `sw.js`.
- Installed copies check for a new version every 2 minutes and whenever the app comes back to the front. When one is waiting, a banner on the pictures screen offers Update (never mid-picture). Update saves progress, tells the new service worker to take over, and reloads. Same pattern as CallDibs (prompt mode, SKIP_WAITING, reload on controllerchange).
- Progress is in localStorage, which updates don't touch. On iPhone and iPad the Home Screen app keeps its own storage, separate from Safari, so Back up and Restore move progress across.

## Moondust and Finds

`src/economy.js` holds the rules, one wallet per player in `tm:w:<player>`. Moondust is earned by your own colouring: 1 for every 75 taps that paint (a Fill tap on a whole patch counts once), plus bonuses for big colours, finished pictures, the hidden moth, today's picture and a 4-day weekly goal. Finds are 3 free a day (carry over to 9), then 5 Moondust each; showing the same square again is free. The Lantern (10) lights every square left in a colour, and the Wand paints every square left in a colour for 5 plus 1 per separate patch (10 to 60). Squares a Find showed, the Lantern lit or the Wand painted earn nothing, and every bonus pays only for the share of patches painted by hand, so power-ups never pay for themselves. Progress saves which squares had help (`x` in `tm:p:*`). Moondust buys moth companions. Moondust and Finds are never sold for money.

## Tilemoth Plus (switched off)

`src/pay.js` decides what Plus opens. The build reads `TM_PAYMENTS`: unset means off, so nothing is locked or sold. `TM_PAYMENTS=web` expects a checkout script to set `window.TM_WEB_CHECKOUT` (planned: Paddle); `TM_PAYMENTS=native` uses RevenueCat's Capacitor plugin with a `plus` entitlement. Prices: A$9.99 a month or A$54.99 a year with a 7-day trial. Checkout sits behind a grown-up check. See the plan doc for the account steps.

## Storage

`tm:v` is the storage version (2); `migrate()` upgrades older data on start. The app asks the browser to keep storage, saves before showing any error, and shows a reload screen if start-up fails. `site/privacy.html` is the privacy page (its contact line still needs filling in).

## Published pictures (backend)

New pictures reach the app without a release. Pages Functions in `functions/api/` serve them from Workers KV (binding `CONTENT`; namespaces `tilemoth-content` and `tilemoth-content-preview`):

- `GET /api/feed` lists the published pictures (id, name, tier, date, hash). A picture opens once its date has begun in UTC+14, and the app holds it back until the player's own date.
- `GET /api/pic/<id>?h=<hash>` serves one picture, cached for good under that hash.
- `POST /api/admin/publish`, `GET /api/admin/manifest` and `POST /api/admin/generate` only accept a GitHub Actions OIDC token from this repository (`server/github-oidc.js`). In production that means the named workflow running on `main`; no shared secret exists.

`src/feed.js` fetches the list, downloads each new picture once and keeps them in Cache Storage (`tm-content-1`) so they open offline. Published pictures lead their section, stay NEW for 14 days, and today's one is the picture of the day. If the backend is missing or down, the app shows its built-in pictures as before. `src/picture-check.js` is the one picture shape check shared by the app, the functions and the pipeline.

## Daily pictures (pipeline)

`content/` is the picture schedule: `pictures/<id>.json` (the picture plus `date`, `source`, `prompt`), `previews/<id>.png`, `ideas.json` (the queue of picture ideas, marked `used` as they're drawn) and `retired.json`.

1. **Make** (`.github/workflows/pictures.yml`, every morning, or by hand): `tools/pipeline/generate.js` fills empty dates up to 14 days ahead. Two pictures a day: a Quick one, which is the picture of the day everyone gets, and a bigger one that steps up through the week (Getting good Mon/Wed/Fri, Big Tue/Thu/Sat, a Masterpiece on Sunday): 14 a week. For each date it takes the next idea of that size, draws 2 candidates, converts each with `tools/convert.js` (pixel mode) and keeps the best that passes the gate.
2. **Gate** (`tools/pipeline/lib.js`): size and colour count for the tier, no colour under 3 squares, no two colours that look alike, not mostly noise or blank, time to colour near the tier's target. Calibrated on the hand-checked dragon and capybara. `test/content.js` runs it over the whole schedule in CI.
3. **Review:** the workflow opens a `claude/pictures-<date>` pull request with a contact sheet and a preview of each picture. Someone looks at every picture by eye (anatomy too) before merging; to drop one, delete its files on the branch. From a phone: the GitHub app shows the sheet and merges.
4. **Publish** (`.github/workflows/publish.yml`, on merge): `tools/pipeline/publish.js` sends the schedule to `/api/admin/publish`. Pictures appear on their dates with no app release. A picture that's out can't change; retire it by adding its id to `retired.json`.

Sources (`tools/pipeline/sources.js`, set with the repo variable `TM_PICTURE_SOURCE` or the workflow's input): `workers` (Cloudflare Workers AI, the default: FLUX.2 klein 9B at 512 px, about 1,550 of the free 10,000 neurons a drawing. The generate endpoint keeps a daily budget in KV, 4 drawings in production and 1 for a pull request's trial, so a run never goes over the free allowance: going over gets the account blocked for more than a day, because calls in flight overshoot before usage is counted. A run that reaches the budget stops and the next morning carries on. `TM_AI_IMAGES_PER_DAY` (a Pages variable) changes the budget, for example after moving to Workers Paid; `TM_WORKERS_MODEL` can pick `flux-2-klein-4b`, much cheaper per drawing, with a higher budget to match), `retro` (Retro Diffusion, true pixel grid; needs the `RD_API_KEY` secret) and `inbox` (images dropped in `content/inbox/<idea-id>.png`).

## Deploy

Cloudflare Pages project `tilemoth` builds the `live` branch with build command `node tools/build.js site` and output directory `site`. Nothing pushes to `live` by hand: when the Tests workflow passes on `main`, the Release workflow (`.github/workflows/release.yml`) moves `live` to that commit, tags it, and smoke-tests the live site. Run Release by hand with an older commit to roll back. Branches named `claude/*` get preview deployments. See CLAUDE.md for the full process.

## Error reports

When the installed app hits an error, `src/report.js` sends `POST /api/error` with the message, the top of the stack and the app version, at most 3 a session. Nothing about the player is sent. `functions/api/error.js` keeps one row per distinct error per day in D1 (binding `ERRORS`; databases `tilemoth-errors` and `tilemoth-errors-preview`, schema in `tools/errors-schema.sql`), at most 200 new a day, for 30 days. Every morning the Release workflow reads them through `/api/admin/errors` (GitHub OIDC, no secrets) and puts new ones on the open issue "Errors on the live site".
