#!/usr/bin/env bash
# Re-renders docs/screenshots from the parts the game code generates.
#   tools/render_preview/render.sh [work-dir]
# Needs: luau (see tools/check.sh), node + playwright with Chromium, npm.
set -eu
cd "$(dirname "$0")/../.."
LUAU=${LUAU:-luau}
WORK=${1:-$(mktemp -d)}
OUT="$PWD/docs/screenshots"
mkdir -p "$WORK" "$OUT"
cp tools/render_preview/viewer.html tools/render_preview/shoot.js "$WORK/"
extract() { python3 tools/run_sim.py "$1" "$LUAU" | sed -n '/^BEGIN_PARTS$/,/^END_PARTS$/p' | sed '1d;$d' > "$WORK/$2"; echo "$2: $(wc -l < "$WORK/$2") parts"; }
extract export parts.csv
extract export-night night.csv
extract creatures creatures.csv
( cd "$WORK" && [ -d node_modules/three ] || npm install --silent --no-audit --no-fund three@0.160.0 >/dev/null )
( cd "$WORK" && python3 -m http.server 8765 >/dev/null 2>&1 & echo $! > "$WORK/server.pid" )
sleep 1
trap 'kill "$(cat "$WORK/server.pid")" 2>/dev/null || true' EXIT
( cd "$WORK" && node shoot.js "$OUT" overview top belt base bases shop night night-overview cave present creatures creatures-common creatures-rare mutations eggs )
