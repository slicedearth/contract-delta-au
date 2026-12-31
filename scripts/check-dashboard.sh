#!/usr/bin/env bash
# Exercise the Pages base path, client script and JSON fetch with the CI fixture.
set -euo pipefail

preview=$(mktemp -d)
ln -s "$PWD/site/dist" "$preview/contract-delta-au"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$preview" &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

url='http://127.0.0.1:4173/contract-delta-au/?query=CN4260041'
curl --retry 5 --retry-connrefused --silent --show-error --fail "$url" -o /dev/null
kill -0 "$server"
"${CHROME_BIN:-google-chrome}" --headless --user-data-dir="$preview/profile" \
  --virtual-time-budget=5000 --dump-dom "$url" > "$preview/page.html"
grep -Fq 'data-filter-enhanced="true"' "$preview/page.html"
grep -Fq 'matching changes across the full dataset. Showing 1 to 1 on filtered page 1 of 1' \
  "$preview/page.html"
