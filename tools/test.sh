#!/usr/bin/env bash
# build both versions and run every test; stops at the first failure
set -euo pipefail
cd "$(dirname "$0")/.."
node tools/build.js >/dev/null
node tools/build.js site >/dev/null
for t in test/unit.js test/features.js test/economy-ui.js test/run.js test/pwa.js; do
  [ -f "$t" ] || continue
  out=$(node "$t" 2>&1) || { echo "$out" | grep -v '^PASS\|^ok ' ; echo "FAILED: $t"; exit 1; }
  echo "$t: $(echo "$out" | tail -1)"
done
