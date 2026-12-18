# Tilemoth

A free colour-by-number web app for kids. Works on iPhone and iPad, no ads, no accounts, no tracking. Everything runs in the browser and progress is saved on the device.

## Layout

- `site/` is the built app that Cloudflare Pages serves (index.html, manifest, icons). It is committed, so Pages needs no build step.
- `src/` is the source: `app.js`, `app.css`, the picture data (`pictures.js`, `scenes.js`, `images.js`), `raster.js` and `index.template.html`.
- `tools/` holds the build and picture tools. `build.js` joins `src/` into one `index.html`.
- `images/` holds the source pixel art that `tools/convert.js` turns into `src/images.js`.
- `test/` holds the jsdom flow tests and render scripts.
- `design/` holds the research and design notes.

## Build

```
node tools/build.js site   # writes site/index.html, site/sw.js, site/_headers
node test/pwa.js           # checks the service worker and update banner
```

`build.js` needs only Node. Cloudflare Pages runs the same command on every push, so the deployed site always matches `src/`. `node tools/build.js` (no argument) writes the single-file version to `out/` for the Claude artifact. The picture tools and tests (`convert.js`, `pixelart.js`, `scenes.js`, `test/`) also need `jsdom` and `@napi-rs/canvas`, which they currently load from `/tmp/jsd/node_modules`.

## Home Screen app and updates

- `site/manifest.webmanifest` plus the apple-touch icon make it installable: in Safari, Share, then Add to Home Screen. It opens full screen.
- `site/sw.js` caches the app so it works offline. Its version is a hash of everything shipped, so any change to `src/` makes a new `sw.js`.
- Installed copies check for a new version every 2 minutes and whenever the app comes back to the front. When one is waiting, a banner on the pictures screen offers Update (never mid-picture). Update saves progress, tells the new service worker to take over, and reloads. Same pattern as CallDibs (prompt mode, SKIP_WAITING, reload on controllerchange).
- Progress is in localStorage, which updates don't touch. On iPhone and iPad the Home Screen app keeps its own storage, separate from Safari, so Back up and Restore move progress across.

## Deploy

Cloudflare Pages project `tilemoth` builds from `main` with build command `node tools/build.js site` and output directory `site`. Pushing to `main` deploys.
