#!/usr/bin/env bash
# build both versions and run every test; stops at the first failure
set -euo pipefail
cd "$(dirname "$0")/.."
npx eslint . && echo 'lint: clean'
node tools/build.js >/dev/null
node tools/build.js site >/dev/null
for t in test/css.js test/unit.js test/features.js test/economy-ui.js test/run.js test/pwa.js test/feed.js test/functions.mjs test/errors.mjs test/content.js; do
  [ -f "$t" ] || continue
  out=$(node "$t" 2>&1) || { echo "$out" | grep -v '^PASS\|^ok ' ; echo "FAILED: $t"; exit 1; }
  echo "$t: $(echo "$out" | tail -1)"
done
# size budget: the whole app is one page, so keep it quick to load on a phone
node -e '
const fs = require("fs"), zlib = require("zlib");
const html = fs.readFileSync("site/index.html"), gz = zlib.gzipSync(html, { level: 9 }).length;
const MAX_RAW = 340 * 1024, MAX_GZ = 90 * 1024;
console.log("size budget: " + Math.round(html.length / 1024) + " KB (max 340), " + Math.round(gz / 1024) + " KB gzipped (max 90)");
if (html.length > MAX_RAW || gz > MAX_GZ) { console.error("FAILED: site/index.html is over its size budget"); process.exit(1); }
'
# end-to-end tests in real browsers, where Playwright and its browsers are installed (GitHub runs them on every change)
# (CI sets TM_SKIP_E2E here and runs them in their own step, so they run once)
if [ -z "${TM_SKIP_E2E:-}" ] && node -e "require('@playwright/test')" 2>/dev/null && [ -n "$(ls "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" 2>/dev/null)" ]; then
  npx playwright test -c e2e/playwright.config.js
else
  echo "e2e: skipped here (no Playwright browsers); GitHub runs them on every pull request"
fi
