#!/usr/bin/env bash
# build both versions and run every test; stops at the first failure
set -euo pipefail
cd "$(dirname "$0")/.."
node tools/build.js >/dev/null
node tools/build.js site >/dev/null
for t in test/unit.js test/features.js test/economy-ui.js test/run.js test/pwa.js test/feed.js test/functions.mjs; do
  [ -f "$t" ] || continue
  out=$(node "$t" 2>&1) || { echo "$out" | grep -v '^PASS\|^ok ' ; echo "FAILED: $t"; exit 1; }
  echo "$t: $(echo "$out" | tail -1)"
done
# end-to-end tests in real browsers, where Playwright and its browsers are installed (GitHub runs them on every change)
if node -e "require('@playwright/test')" 2>/dev/null && [ -n "$(ls "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" 2>/dev/null)" ]; then
  npx playwright test -c e2e/playwright.config.js
else
  echo "e2e: skipped here (no Playwright browsers); GitHub runs them on every pull request"
fi
