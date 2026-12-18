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
node tools/build.js site
cp out/site/index.html site/index.html
```

`build.js` needs only Node. The picture tools and tests (`convert.js`, `pixelart.js`, `scenes.js`, `test/`) also need `jsdom` and `@napi-rs/canvas`, which they currently load from `/tmp/jsd/node_modules`.

## Deploy

Cloudflare Pages project `tilemoth` builds from `main`, with no build command and `site` as the output directory. Pushing to `main` deploys to https://tilemoth.pages.dev.
