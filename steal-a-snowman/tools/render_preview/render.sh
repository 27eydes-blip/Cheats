#!/usr/bin/env bash
# Re-renders docs/screenshots/*.png from the current MapBuilder + CreatureBuilder.
# Usage: tools/render_preview/render.sh [path/to/luau]
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/../.."
LUAU=${1:-luau}
cd "$ROOT"
python3 tools/run_sim.py export "$LUAU" | sed -n '/BEGIN_PARTS/,/END_PARTS/p' | sed '1d;$d' > "$HERE/parts.csv"
python3 tools/run_sim.py creatures "$LUAU" | sed -n '/BEGIN_PARTS/,/END_PARTS/p' | sed '1d;$d' > "$HERE/creatures.csv"
cd "$HERE"
[ -d node_modules/three ] || npm install --prefix "$HERE" --no-save --no-package-lock three@0.160.0 >/dev/null
python3 -m http.server 8765 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER' EXIT
sleep 1
VIEWS=${VIEWS:-"overview base belt lasers night tree cave creatures mutations"}
node shoot.js $VIEWS
mkdir -p "$ROOT/docs/screenshots"
for v in $VIEWS; do mv "$v.png" "$ROOT/docs/screenshots/preview-$v.png"; done
