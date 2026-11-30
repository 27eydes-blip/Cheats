#!/usr/bin/env python3
"""Run REAL server modules on the standalone `luau` runtime with a Roblox mock.

    python3 tools/run_sim.py map      [luau]  # MapBuilder: part budget, every base piece, secrets, creature part counts
    python3 tools/run_sim.py boot     [luau]  # the real Main.server.luau: every manager loads, a player joins and gets a base
    python3 tools/run_sim.py economy  [luau]  # BaseManager + ConveyorManager: buy, cooldown, range, income, upgrades, sell, lock
    python3 tools/run_sim.py steal    [luau]  # StealManager: grab/carry/deliver, tags, lasers, teleport, dupes, double steals, leaves
    python3 tools/run_sim.py world    [luau]  # Nursery (shop stock, restock, plant, offline hatch), nights + Krampus, secrets
    python3 tools/run_sim.py social   [luau]  # friends bonus, invite reward, leaderboard, beacon, receipts, Robux lock, event shop, skins, debug commands
    python3 tools/run_sim.py client   [luau]  # client smoke test: every client module starts, alerts/callouts/effects, every panel builds
    python3 tools/run_sim.py data     [luau]  # DataManager on a fake DataStore: retries, session lock, offline payout, clock skew
    python3 tools/run_sim.py export   [luau]  # parts dump of the map for tools/render_preview
    python3 tools/run_sim.py creatures [luau] # parts dump of the creature lineup for tools/render_preview
    python3 tools/run_sim.py --check-modes    # modes check.sh runs

The mock (tools/mock/roblox_mock.luau) covers CFrame math, a generic
Instance tree, signals and a few services. Remote handlers are captured by
patching RemoteGuard.On / OnInvoke / Prompt, then called directly.
"""
import pathlib
import subprocess
import sys
import tempfile

TOOLS = pathlib.Path(__file__).resolve().parent
SRC = TOOLS.parent / "src"
SHARED = SRC / "ReplicatedStorage" / "Shared"
SERVER = SRC / "ServerScriptService" / "Server"
CLIENT = SRC / "StarterPlayer" / "StarterPlayerScripts" / "Client"
SIMS = TOOLS / "sims"

SHARED_MODULES = ["Config", "GameMath", "Util", "Safe", "Remotes"]

LOADER = r'''
local MODULES = {}
local sharedFolder = Instance.new("Folder"); sharedFolder.Name = "Shared"
sharedFolder.Parent = game:GetService("ReplicatedStorage")
local serverFolder = Instance.new("Folder"); serverFolder.Name = "Server"
serverFolder.Parent = game:GetService("ServerScriptService")
local clientFolder = Instance.new("Folder"); clientFolder.Name = "Client"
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

# Shared harness for the gameplay sims: services table, captured remote
# handlers, fake clock, mock players with characters.
HARNESS = r'''
Config_.Debug.Enabled = false
local GameMath = req({ Name = "GameMath" })
local Safe = req({ Name = "Safe" })
local RG = req({ Name = "RemoteGuard" })
HANDLERS, PROMPTS = {}, {}
RG.On = function(name, h) assert(not HANDLERS[name], "two handlers for " .. name); HANDLERS[name] = h end
RG.OnInvoke = function(name, h) HANDLERS[name] = h end
RG.Prompt = function(prompt, name, h) PROMPTS[prompt] = { Name = name, Fn = h }; return { Disconnect = function() end } end
NOTES = {}
S = { Safe = Safe, Config = Config_ }
function S.Notify(player, text, kind, sound) table.insert(NOTES, { Player = player, Text = text, Kind = kind, Sound = sound }) end
function S.NotifyAll(text, kind, sound) table.insert(NOTES, { All = true, Text = text, Kind = kind, Sound = sound }) end
CALLOUTS = {}
function S.Callout(target, key, args, extra) table.insert(CALLOUTS, { Target = target, Key = key, Args = args, Extra = extra }) end
function lastNote(player)
    for i = #NOTES, 1, -1 do if NOTES[i].Player == player then return NOTES[i].Text end end
    return nil
end
function fired(remote, player)
    local out = {}
    for _, f in ipairs(MockFired or {}) do
        if f.Remote == remote and (player == nil or f.Player == player or f.All) then table.insert(out, f) end
    end
    return out
end
-- Fake clocks (os.time-like seconds and os.clock-like seconds).
NOW, CLOCK = 1700000000, 1000
function advance(dt) NOW += dt; CLOCK += dt end
local Players = game:GetService("Players")
local nextId = 100
function newPlayer(name, userId)
    nextId += 1
    local p = Instance.new("Player")
    p.Name = name; p.DisplayName = name; p.UserId = userId or nextId
    local char = Instance.new("Model"); char.Name = name
    local root = Instance.new("Part"); root.Name = "HumanoidRootPart"; root.Parent = char
    local head = Instance.new("Part"); head.Name = "Head"; head.Parent = char
    local hum = Instance.new("Humanoid"); hum.Name = "Humanoid"; hum.Health = 100; hum.WalkSpeed = 16; hum.Parent = char
    char.PrimaryPart = root
    p.Character = char
    char.Parent = workspace
    p.Parent = Players
    return p
end
function moveTo(player, x, z)
    player.Character.HumanoidRootPart.CFrame = CFrame.new(x, 3, z)
end
function check(cond, msg) assert(cond, msg) end
'''

ENTRIES = {}


def entry(name):
    return (SIMS / f"{name}.luau").read_text(encoding="utf-8")


MODES = {
    # mode: (entry file, server modules, uses harness)
    "map": ("map", ["CreatureBuilder", "MapBuilder"], False),
    "economy": ("economy", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager", "ConveyorManager"], True),
    "steal": ("steal", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager", "ConveyorManager", "StealManager"], True),
    "world": ("world", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager", "ConveyorManager", "StealManager", "NurseryManager", "NightManager", "SecretManager"], True),
    "social": ("social", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager", "ConveyorManager", "StealManager", "NurseryManager", "NightManager", "SocialManager", "MonetizationManager", "DebugManager"], True),
    "client": ("client", ["Client/State", "Client/GraphicsSettings", "Client/Audio", "Client/Widgets", "Client/HUD", "Client/Panels", "Client/StealFX", "Client/WorldFX", "Client/DebugOverlay"], False),
    "boot": ("boot", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager", "ConveyorManager", "StealManager", "NurseryManager", "NightManager", "SecretManager", "SocialManager", "MonetizationManager", "DebugManager", "MAIN"], False),
    "data": ("data", ["RateLimiter", "RemoteGuard", "CreatureBuilder", "MapBuilder", "DataManager", "BaseManager"], True),
    "export": ("export", ["CreatureBuilder", "MapBuilder"], False),
    "creatures": ("creatures", ["CreatureBuilder"], False),
}
CHECK_MODES = ["map", "boot", "economy", "data", "steal", "world", "social", "client"]

DUMP = r'''
local function num(v) return string.format("%.3f", v) end
function dumpParts(root, out)
    for _, d in ipairs(root:GetDescendants()) do
        if d:IsA("BasePart") and (d.Transparency or 0) < 0.95 and d.Name ~= "Root" then
            local cf, size, color = d.CFrame, d.Size, d.Color
            local shape = d.ClassName == "WedgePart" and "Wedge" or tostring(d.Shape or "Block")
            local light = d:FindFirstChildOfClass("PointLight") and 1 or 0
            table.insert(out, table.concat({
                shape, tostring(d.Material or "Enum.Material.Plastic"),
                num(cf.px), num(cf.py), num(cf.pz),
                num(cf.r00), num(cf.r01), num(cf.r02), num(cf.r10), num(cf.r11), num(cf.r12), num(cf.r20), num(cf.r21), num(cf.r22),
                num(size.X), num(size.Y), num(size.Z),
                num(color.R), num(color.G), num(color.B), num(d.Transparency or 0), tostring(light),
            }, ","))
        end
    end
end
'''


def bundle(mode: str) -> str:
    entry_name, server_modules, harness = MODES[mode]
    parts = [(TOOLS / "mock" / "roblox_mock.luau").read_text(encoding="utf-8"), LOADER]
    for name in SHARED_MODULES:
        src = (SHARED / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", sharedFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    for name in server_modules:
        if name == "MAIN":
            src = (SRC / "ServerScriptService" / "Main.server.luau").read_text(encoding="utf-8")
            parts.append(f'MAIN_SOURCE = function(script)\nlocal require = req\n{src}\nend\n')
            continue
        if name.startswith("Client/"):
            name = name[len("Client/"):]
            src = (CLIENT / f"{name}.luau").read_text(encoding="utf-8")
            parts.append(f'define("{name}", clientFolder, function(script)\nlocal require = req\n{src}\nend)\n')
            continue
        src = (SERVER / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", serverFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    parts.append('Config_ = req({ Name = "Config" })\n' + DUMP)
    if harness:
        parts.append(HARNESS)
    parts.append(entry(entry_name))
    return "\n".join(parts)


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--check-modes":
        print(" ".join(CHECK_MODES))
        return 0
    mode = sys.argv[1] if len(sys.argv) > 1 else "map"
    luau = sys.argv[2] if len(sys.argv) > 2 else "luau"
    if mode not in MODES:
        print("usage: run_sim.py " + "|".join(MODES) + " [luau]")
        return 2
    with tempfile.NamedTemporaryFile("w", suffix=".luau", delete=False, encoding="utf-8") as f:
        f.write(bundle(mode))
        path = f.name
    return subprocess.run([luau, path]).returncode


if __name__ == "__main__":
    sys.exit(main())
