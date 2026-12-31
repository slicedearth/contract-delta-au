#!/usr/bin/env bash
# Exercise the Pages base path, client script and JSON fetch with the CI fixture.
set -euo pipefail

preview=$(mktemp -d)
ln -s "$PWD/site/dist" "$preview/contract-delta-au"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$preview" &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

base='http://127.0.0.1:4173/contract-delta-au/'
curl --retry 5 --retry-connrefused --silent --show-error --fail "$base" -o /dev/null
kill -0 "$server"

check_view() {
  "${CHROME_BIN:-google-chrome}" --headless --user-data-dir="$preview/profile" \
    --virtual-time-budget=5000 --dump-dom "${base}$1?query=CN4175467" > "$preview/page.html"
  grep -Fq 'data-filter-enhanced="true"' "$preview/page.html"
  grep -Fq 'data-text="notice">CN4175467-A2' "$preview/page.html"
}

check_view ''
grep -Fq '1 to 1 of 1 contract' "$preview/page.html"
grep -Fq 'data-text="count">2 changes' "$preview/page.html"

check_view 'changes/'
grep -Fq '1 to 2 of 2 changes' "$preview/page.html"
grep -Fq 'data-text="notice">CN4175467-A1' "$preview/page.html"
