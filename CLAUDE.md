# Working on Tilemoth

Rules for every session (human or agent) that changes this repo. Doug wants a best-practice software factory that needs no babysitting: own quality and process, not just speed.

## The non-negotiables

1. **Never push to `main`.** Work on a `claude/*` branch, one pull request per logical change. Cloudflare Pages builds a preview URL for every `claude/*` branch.
2. **Every PR has:** a short Before/After description, screenshots at iPhone portrait (390pt), the preview URL, and the PR template filled in.
3. **CI must be green before merge** (`.github/workflows/test.yml`): lint, unit and interaction tests and the page size budget (`tools/test.sh`), Playwright end-to-end journeys (WebKit iPhone 390pt + one iPad run, Chromium for service worker), visual snapshots and the accessibility scan. Don't skip, disable or loosen a test to get green.
4. **Every bug Doug reports gets a regression test** that fails before the fix.
5. **Self-review the diff** for pattern drift, dead code and duplication. Match the existing design system (squircle shapes, line icons, system rounded font).
6. **Walk the real flow on the preview at 390pt** before merging, and check iPad when layout changes.
7. **Merge only on a CI run against current `main`.** GitHub can't enforce this on our plan, so if `main` moved since your branch's CI ran, merge `main` into the branch and wait for green again. A test that fails sometimes is a bug: find the cause and fix it, never retry until green.
8. **After merge, confirm the live version** (Settings shows it; the live smoke test checks it). If the live app breaks, roll back first, then fix forward through a PR.
9. **Phone first.** Design and test for iPhone portrait; iPad is secondary.

## How a change goes live

Cloudflare Pages deploys the `live` branch, not `main`. When every test passes on a push to `main`, `.github/workflows/release.yml` moves `live` to that commit, tags it `release-<date>`, waits for Cloudflare to serve the new version and runs the smoke tests against the live site. A red build on `main` never reaches players. Never push to `live` by hand.

The same workflow smoke-tests the live site every morning (about 7am Sydney) and reads the errors the live app reported in the last day. New ones go on an open GitHub issue titled "Errors on the live site". **At the start of every session, check that issue and fix what's on it first** (then close it).

## Rollback

- GitHub, Actions, Release, Run workflow, with the last good commit on `main` (the `release-*` tags list them). It moves `live` back and smoke-tests it.
- Faster in an emergency: Cloudflare dashboard, Workers & Pages, tilemoth, Deployments, the last good one, Rollback. Then run the Release workflow too, so `live` matches.
- Then revert the bad PR with a new PR.

## Code and data rules

- `src/` is the source; `tools/build.js site` builds `site/`. Never hand-edit built files.
- The repo is the only source of truth. The copy in the shared project folder (`/mnt/project-files/color-by-number`) is an old mirror: don't edit it or build from it.
- Any change to saved data (`tm:*` keys) bumps `tm:v`, adds a step to `migrate()`, and ships with an old-save test (unit and E2E).
- Service worker changes must keep: hashed version, no mid-picture swap (update banner only), old caches deleted, progress untouched.
- No third-party requests, analytics, ads or tracking. The only data the app sends is anonymous error reports (`src/report.js`: message, stack, version; no names, pictures, progress or ids), described on the privacy page. Anything else that sends data off the device needs Doug's yes and a line on the privacy page.
- Secrets (payment keys, API tokens) live only in Cloudflare or GitHub secrets, never in the repo. `TM_PAYMENTS` stays off until Doug says otherwise.
- Pin dependency versions; install with `npm ci`.
- Pictures: check every rendered picture by eye (anatomy too) before shipping it.

## What needs Doug

Only money, accounts, legal and real product decisions, each with a recommendation. Everything else: decide, ship through the process above, report in a few lines (what's live, how it was tested, anything that differs from the design). Never call something done or tested unless you saw it working.
