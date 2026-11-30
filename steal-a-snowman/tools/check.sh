#!/usr/bin/env bash
# Full offline check: compile every script, Roblox-aware type check, lint,
# logic tests, remote/sound audits, and mock-Roblox simulations.
# Needs (on PATH or set below): luau-compile + luau (luau-lang/luau releases),
# luau-lsp (JohnnyMorganz/luau-lsp releases), rojo, selene. `rokit install`
# in this folder installs rojo, selene, stylua and luau-lsp.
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

echo "== 1/5 compile"
for f in $(find src -name '*.luau'); do
	"$LUAU_COMPILE" --binary "$f" >/dev/null || { echo "compile error: $f"; fail=1; }
done

echo "== 2/5 type check (luau-lsp, Roblox definitions)"
if [ ! -f "$DEFS" ]; then echo "missing $DEFS (download it, see the top of this file)"; fail=1; else
	"$ROJO" sourcemap default.project.json -o sourcemap.json >/dev/null
	out=$("$LUAU_LSP" analyze --definitions="$DEFS" --sourcemap=sourcemap.json --formatter=plain src 2>&1 | grep -v '^\[INFO\]\|^\[WARN\] client')
	if [ -n "$out" ]; then echo "$out"; fail=1; fi
fi

echo "== 3/5 lint (selene)"
"$SELENE" src --display-style quiet || fail=1

echo "== 4/5 logic tests + audits"
python3 tools/run_logic_tests.py "$LUAU" || fail=1
python3 tools/audit_remotes.py || fail=1
python3 tools/check_sounds.py || fail=1

echo "== 5/5 mock-Roblox simulations"
if [ -f tools/run_sim.py ]; then
	for mode in $(python3 tools/run_sim.py --check-modes); do
		python3 tools/run_sim.py "$mode" "$LUAU" || { echo "sim $mode FAILED"; fail=1; }
	done
fi

[ $fail -eq 0 ] && echo "ALL CHECKS PASSED" || echo "CHECKS FAILED"
exit $fail
