#!/usr/bin/env python3
"""Run the REAL server (Main.server.luau + every module in Server/) on the
standalone `luau` runtime with a Roblox mock, then run a test script on it.

    python3 tools/run_sim.py map    [luau]   # MapBuilder: required pieces + part budgets
    python3 tools/run_sim.py rules  [luau]   # belt, cash, slots, upgrades, lock, nursery, night, secrets
    python3 tools/run_sim.py steal  [luau]   # steals end to end + every exploit case
    python3 tools/run_sim.py data   [luau]   # DataStore retries, session lock, offline payout
    python3 tools/run_sim.py social [luau]   # passes, receipts, friends, revenge, leaderboard, debug
    python3 tools/run_sim.py export [luau]   # parts dump for tools/render_preview (map, 8 players)
    python3 tools/run_sim.py export-night [luau]  # the same map during a Blizzard Night
    python3 tools/run_sim.py creatures [luau]# parts dump for tools/render_preview (creature line-up)

The mock (tools/mock/roblox_mock.luau) covers Vector3/CFrame math, a generic
Instance tree, working signals, RemoteEvents, an in-memory DataStore, a fake
clock and a small task scheduler. The test scripts live in tools/sims/.
"""
import pathlib
import subprocess
import sys
import tempfile

TOOLS = pathlib.Path(__file__).resolve().parent
SRC = TOOLS.parent / "src"
SHARED = SRC / "ReplicatedStorage" / "Shared"
SERVER = SRC / "ServerScriptService" / "Server"

LOADER = r'''
local MODULES = {}
local sharedFolder = Instance.new("Folder"); sharedFolder.Name = "Shared"
sharedFolder.Parent = game:GetService("ReplicatedStorage")
local serverFolder = Instance.new("Folder"); serverFolder.Name = "Server"
serverFolder.Parent = game:GetService("ServerScriptService")
local function req(obj)
    local name = type(obj) == "table" and (obj.Name or obj.__name) or tostring(obj)
    local m = MODULES[name]
    assert(m, "mock require: unknown module " .. tostring(name))
    if not m.loaded then m.value = m.fn(); m.loaded = true end
    return m.value
end
local function define(name, parent, fn)
    local node = Instance.new("ModuleScript"); node.Name = name; node.Parent = parent
    MODULES[name] = { fn = function() return fn(node) end }
end
'''

HELPERS = r'''
-- Test helpers shared by every sim.
local CHECKS, FAILED = 0, {}
function expect(condition, message)
    CHECKS += 1
    if not condition then
        table.insert(FAILED, message)
        print("  FAIL: " .. message)
    end
end
function expectEq(actual, expected, message)
    expect(actual == expected, string.format("%s (expected %s, got %s)", message, tostring(expected), tostring(actual)))
end
function finish(tag, summary)
    if MockStats.TaskErrors then
        table.insert(FAILED, MockStats.TaskErrors .. " background task error(s)")
    end
    if #FAILED > 0 then
        print(string.format("[sim %s] %d of %d checks FAILED", tag, #FAILED, CHECKS))
        error("sim failed", 0)
    end
    print(string.format("[sim %s] OK (%d checks): %s", tag, CHECKS, summary))
end
-- Boots the real server (Main.server.luau). Returns its shared table S.
function boot()
    runMain()
    return MOCK_S
end
function req_(name) return req({ Name = name }) end
'''


def bundle(entry: str) -> str:
    parts = [(TOOLS / "mock" / "roblox_mock.luau").read_text(encoding="utf-8"), LOADER]
    for path in sorted(SHARED.glob("*.luau")):
        parts.append(f'define("{path.stem}", sharedFolder, function(script)\nlocal require = req\n{path.read_text(encoding="utf-8")}\nend)\n')
    for path in sorted(SERVER.glob("*.luau")):
        parts.append(f'define("{path.stem}", serverFolder, function(script)\nlocal require = req\n{path.read_text(encoding="utf-8")}\nend)\n')
    main = (SRC / "ServerScriptService" / "Main.server.luau").read_text(encoding="utf-8")
    parts.append(
        "function runMain()\n"
        'local script = Instance.new("Script"); script.Name = "Main"; script.Parent = game:GetService("ServerScriptService")\n'
        f"local require = req\n{main}\nMOCK_S = S\nend\n"
    )
    parts.append(HELPERS)
    parts.append(entry)
    return "\n".join(parts)


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "map"
    luau = sys.argv[2] if len(sys.argv) > 2 else "luau"
    prelude = ""
    if mode == "export-night":
        mode, prelude = "export", "EXPORT_NIGHT = true\n"
    script = TOOLS / "sims" / f"{mode}.luau"
    if not script.exists() or mode.startswith("_"):
        print("usage: run_sim.py map|rules|steal|data|social|export|export-night|creatures [luau]")
        return 2
    dump = (TOOLS / "sims" / "_dump.luau").read_text(encoding="utf-8")
    code = bundle(prelude + dump + script.read_text(encoding="utf-8"))
    with tempfile.NamedTemporaryFile("w", suffix=".luau", delete=False, encoding="utf-8") as f:
        f.write(code)
        path = f.name
    return subprocess.run([luau, path]).returncode


if __name__ == "__main__":
    sys.exit(main())
