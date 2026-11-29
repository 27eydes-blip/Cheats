#!/usr/bin/env bash
# Full offline check: compile every script, Roblox-aware type check, lint,
# logic tests, economy sim, remote audit and the mock-Roblox server sims.
# Needs (on PATH or set below): luau-compile + luau (luau-lang/luau releases),
# luau-lsp (JohnnyMorganz/luau-lsp releases), rojo, selene.
# Roblox type definitions: https://raw.githubusercontent.com/JohnnyMorganz/luau-lsp/main/scripts/globalTypes.d.luau
set -u
cd "$(dirname "$0")/.."
LUAU_COMPILE=${LUAU_COMPILE:-luau-compile}
LUAU=${LUAU:-luau}
LUAU_LSP=${LUAU_LSP:-luau-lsp}
ROJO=${ROJO:-rojo}
SELENE=${SELENE:-selene}
DEFS=${DEFS:-globalTypes.d.luau}
fail=0

echo "== 1/6 compile"
for f in $(find src -name '*.luau'); do
	"$LUAU_COMPILE" --binary "$f" >/dev/null || { echo "compile error: $f"; fail=1; }
done

echo "== 2/6 type check (luau-lsp, Roblox definitions)"
"$ROJO" sourcemap default.project.json -o sourcemap.json >/dev/null
out=$("$LUAU_LSP" analyze --definitions="$DEFS" --sourcemap=sourcemap.json --formatter=plain src 2>&1 | grep -v '^\[INFO\]\|^\[WARN\] client')
if [ -n "$out" ]; then echo "$out"; fail=1; fi

echo "== 3/6 lint (selene)"
"$SELENE" src --display-style quiet || fail=1

echo "== 4/6 logic tests + economy sim (TestHarness on the luau runtime)"
python3 tools/run_logic_tests.py "$LUAU" || fail=1
python3 tools/run_logic_tests.py "$LUAU" --econ || fail=1
python3 tools/check_sounds.py || fail=1

echo "== 5/6 remote audit"
if [ -f tools/audit_remotes.py ]; then python3 tools/audit_remotes.py || fail=1; else echo "(server not built yet)"; fi

echo "== 6/6 server sims on the Roblox mock (map, rules, exploits, data)"
for mode in map rules steal data; do
	if [ -f "tools/sims/$mode.luau" ]; then
		python3 tools/run_sim.py "$mode" "$LUAU" 2>&1 | grep -v "^WARN:.*\(not found; using a fallback\|could not be loaded\)" ; [ "${PIPESTATUS[0]}" -eq 0 ] || fail=1
	fi
done

[ $fail -eq 0 ] && echo "ALL CHECKS PASSED" || echo "CHECKS FAILED"
exit $fail
