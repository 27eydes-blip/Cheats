#!/usr/bin/env python3
"""Execute real game modules on the standalone `luau` runtime with a Roblox mock.

    python3 tools/run_sim.py map   [path/to/luau]   # runs MapBuilder:Build(), reports part counts
    python3 tools/run_sim.py ai    [path/to/luau]   # 150-unit / 8-team UnitAI benchmark (60 s of game time)

The mock (tools/mock/roblox_mock.luau) covers Vector3/CFrame math, a generic
Instance tree and a few services. It catches runtime errors (nil access, bad
math, NaN CFrames) in code paths that never touch real physics.
"""
import pathlib
import subprocess
import sys
import tempfile

TOOLS = pathlib.Path(__file__).resolve().parent
SRC = TOOLS.parent / "src"
SHARED = SRC / "ReplicatedStorage" / "Shared"
SERVER = SRC / "ServerScriptService" / "Server"

SHARED_MODULES = ["Config", "GameMath", "Util", "Safe", "Remotes"]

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

MAP_ENTRY = r'''
local t0 = os.clock()
local MapBuilder = req({ Name = "MapBuilder" })
local map = MapBuilder:Build()
local elapsed = os.clock() - t0
local parts, lights, emitters, bills, models = 0, 0, 0, 0, 0
for _, d in ipairs(map:GetDescendants()) do
    if d:IsA("BasePart") then parts += 1
    elseif d.ClassName == "PointLight" then lights += 1
    elseif d.ClassName == "ParticleEmitter" then emitters += 1
    elseif d.ClassName == "BillboardGui" then bills += 1
    elseif d.ClassName == "Model" then models += 1 end
end
local plots = map:FindFirstChild("Plots")
local plotParts = 0
if plots then
    for _, d in ipairs(plots:GetDescendants()) do if d:IsA("BasePart") then plotParts += 1 end end
end
print(string.format("[sim map] built in %.2fs (mock)", elapsed))
print(string.format("[sim map] parts=%d  (plots %d, rest %d)  pointLights=%d  particleEmitters=%d  billboards=%d  models=%d",
    parts, plotParts, parts - plotParts, lights, emitters, bills, models))
print(string.format("[sim map] tags: TwinkleLight=%d Detail=%d FloatingLantern=%d Spinner=%d",
    MockStats.Tags.TwinkleLight or 0, MockStats.Tags.Detail or 0, MockStats.Tags.FloatingLantern or 0, MockStats.Tags.Spinner or 0))
for _, name in ipairs({ "FrozenStarPlaza", "CenterTree", "Plots", "LobbySpawn", "ZoneRing", "GlobalBoard" }) do
    assert(map:FindFirstChild(name), "map is missing " .. name)
end
assert(#plots:GetChildren() == Config_.Map.PlotCount, "wrong plot count")
for _, plot in ipairs(plots:GetChildren()) do
    for _, child in ipairs({ "Base", "PlayerSpawn", "UnitSpawn", "Sign", "Collector", "BarracksDoor", "Buttons", "Items" }) do
        assert(plot:FindFirstChild(child, true), plot.Name .. " is missing " .. child)
    end
    assert(#plot.Buttons:GetChildren() == #Config_.Tycoon.Items, plot.Name .. " button count")
    assert(#plot.Items:GetChildren() == #Config_.Tycoon.Items, plot.Name .. " item count")
end
local breakdown = {}
for _, child in ipairs(map:GetChildren()) do
    local n = child:IsA("BasePart") and 1 or 0
    for _, d in ipairs(child:GetDescendants()) do if d:IsA("BasePart") then n += 1 end end
    table.insert(breakdown, { child.Name, n })
end
table.sort(breakdown, function(a, b) return a[2] > b[2] end)
local line = {}
for i = 1, math.min(8, #breakdown) do table.insert(line, breakdown[i][1] .. "=" .. breakdown[i][2]) end
print("[sim map] parts by section: " .. table.concat(line, "  "))
local plot1 = plots:GetChildren()[1]
local inPlot = {}
for _, child in ipairs(plot1:GetChildren()) do
    local n = child:IsA("BasePart") and 1 or 0
    for _, d in ipairs(child:GetDescendants()) do if d:IsA("BasePart") then n += 1 end end
    table.insert(inPlot, child.Name .. "=" .. n)
end
print("[sim map] one plot: " .. table.concat(inPlot, "  "))
print("[sim map] OK: every required piece exists in all plots")
'''

AI_ENTRY = r'''
local Config = Config_
local UnitAI = req({ Name = "UnitAI" })
UnitAI.SetPlaza(Vector3.new(0, 0, 0), Config.Map.PlazaRadius)
local unitsFolder = Instance.new("Folder")
local manager = { Units = {}, Effects = 0, Kills = 0 }
function manager:QueueEffect() self.Effects += 1 end
function manager:Damage(target, amount, attacker)
    if not target.Alive then return end
    assert(amount == amount and amount >= 0, "bad damage " .. tostring(amount))
    target.HP -= amount
    if target.HP <= 0 then self:Kill(target, attacker) end
end
function manager:Kill(unit)
    if unit.Alive then unit.Alive = false; self.Kills += 1 end
end

local TYPES = { "NaughtyElf", "NaughtyElf", "NaughtyElf", "SnowmanBrute", "GingerbreadArcher", "ReindeerRider", "Krampus" }
local TEAMS = 8
local id = 0
local function spawn(team)
    local angle = (team - 1) / TEAMS * math.pi * 2
    local gate = Vector3.new(math.cos(angle) * 180, 3, math.sin(angle) * 180)
    local waypoints = {}
    for i = 1, 14 do waypoints[i] = gate:Lerp(Vector3.new(0, 3, 0), i / 14 * 0.85) end
    id += 1
    local typeId = TYPES[(id % #TYPES) + 1]
    local stats = Config.Units.Types[typeId]
    local root = Instance.new("Part")
    root.CFrame = CFrame.new(gate + Vector3.new(math.random(-4, 4), 0, math.random(-4, 4)))
    local model = Instance.new("Model"); model.Parent = unitsFolder
    local unit
    unit = {
        Id = id, Model = model, Root = root, OwnerId = team, Color = Color3.new(1, 1, 1), Type = typeId, Stats = stats,
        HP = stats.Health, MaxHP = stats.Health, Alive = true, Pos = root.Position, Waypoints = waypoints, WaypointIndex = 1,
        Jitter = Vector3.new(math.random() * 4 - 2, 0, math.random() * 4 - 2), NextAttack = 0, Charged = true,
        InPlaza = false, Fighting = false,
        Humanoid = { MoveTo = function(_, point) unit.Goal = point end },
    }
    table.insert(manager.Units, unit)
end
for i = 1, Config.Units.GlobalCap do spawn((i - 1) % TEAMS + 1) end -- exactly the server cap
local startCount = #manager.Units

-- Simple movement: walk straight toward the MoveTo goal at WalkSpeed.
local DT = Config.Units.AIStep
local function physics()
    for _, u in ipairs(manager.Units) do
        if u.Alive and u.Goal then
            local pos = u.Root.Position
            local flat = Vector3.new(u.Goal.X - pos.X, 0, u.Goal.Z - pos.Z)
            local dist = flat.Magnitude
            if dist > 0.05 then
                local step = math.min(dist, u.Stats.WalkSpeed * DT)
                local nextPos = pos + flat.Unit * step
                u.Root.CFrame = CFrame.lookAt(nextPos, nextPos + flat.Unit)
            end
        end
    end
end

local TICKS = math.floor(60 / DT) -- 60 s of game time
local aiTime, worst = 0, 0
local reachedPlaza = {}
for tick = 1, TICKS do
    physics()
    local t = os.clock()
    UnitAI.Step(manager, tick * DT)
    local spent = os.clock() - t
    aiTime += spent
    worst = math.max(worst, spent)
    -- respawn the dead so the field stays full (like a busy server)
    local alive = {}
    for _, u in ipairs(manager.Units) do
        if u.Alive then table.insert(alive, u); if u.InPlaza then reachedPlaza[u.Id] = true end end
    end
    manager.Units = alive
    while #manager.Units < startCount do spawn(math.random(1, TEAMS)) end
end
local s = UnitAI.Stats
local reached = 0
for _ in pairs(reachedPlaza) do reached += 1 end
print(string.format("[sim ai] units=%d teams=%d tick=%.2fs (%.0f Hz) simulated=%ds", startCount, TEAMS, DT, 1 / DT, TICKS * DT))
print(string.format("[sim ai] UnitAI.Step avg %.3f ms, worst %.3f ms (luau CLI, no JIT)", aiTime / TICKS * 1000, worst * 1000))
print(string.format("[sim ai] enemy-pair checks/tick: %d (all-pairs would be %d, %.1f%%)",
    s.PairChecks / TICKS, startCount * startCount, (s.PairChecks / TICKS) / (startCount * startCount) * 100))
print(string.format("[sim ai] MoveTo calls/tick: %.1f for %d units", s.MoveToCalls / TICKS, startCount))
print(string.format("[sim ai] kills=%d  effects=%d  distinct units that reached the plaza=%d", manager.Kills, manager.Effects, reached))
assert(manager.Kills > 0, "no unit ever died: combat is broken")
assert(reached > 0, "no unit ever reached the plaza: marching is broken")
print("[sim ai] OK")
'''


def bundle(entry: str, server_modules):
    parts = [(TOOLS / "mock" / "roblox_mock.luau").read_text(encoding="utf-8"), LOADER]
    for name in SHARED_MODULES:
        src = (SHARED / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", sharedFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    for name in server_modules:
        src = (SERVER / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", serverFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    parts.append('Config_ = req({ Name = "Config" })\n' + entry)
    return "\n".join(parts)


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "map"
    luau = sys.argv[2] if len(sys.argv) > 2 else "luau"
    if mode == "map":
        code = bundle(MAP_ENTRY, ["MapBuilder"])
    elif mode == "ai":
        code = bundle(AI_ENTRY, ["UnitAI"])
    else:
        print("usage: run_sim.py map|ai [luau]")
        return 2
    with tempfile.NamedTemporaryFile("w", suffix=".luau", delete=False, encoding="utf-8") as f:
        f.write(code)
        path = f.name
    return subprocess.run([luau, path]).returncode


if __name__ == "__main__":
    sys.exit(main())
