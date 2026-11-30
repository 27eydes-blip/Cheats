#!/usr/bin/env python3
"""Execute real game modules on the standalone `luau` runtime with a Roblox mock.

    python3 tools/run_sim.py map   [path/to/luau]   # runs MapBuilder:Build(), reports part counts
    python3 tools/run_sim.py ai    [path/to/luau]   # 150-unit / 8-team UnitAI benchmark (60 s of game time)
    python3 tools/run_sim.py export|trees [luau]    # parts dump for tools/render_preview (map / tree gallery)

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
local budget = Config_.Map.Budget
assert(parts <= budget.MaxParts, string.format("map has %d parts (budget %d)", parts, budget.MaxParts))
assert(lights <= budget.MaxPointLights, string.format("map has %d PointLights (budget %d)", lights, budget.MaxPointLights))
assert(emitters <= budget.MaxParticleEmitters, string.format("map has %d ParticleEmitters (budget %d)", emitters, budget.MaxParticleEmitters))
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
    -- Buttons and items are built on demand by TycoonManager (ItemBuilder).
    assert(#plot.Buttons:GetChildren() == 0 and #plot.Items:GetChildren() == 0, plot.Name .. " starts with no prebuilt items")
    for level = 2, 6 do
        assert(plot.Workshop:FindFirstChild("WorkshopLevel" .. level), plot.Name .. " is missing workshop level " .. level .. " decor")
    end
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

-- Trees: part budgets, variety mix, and placement (never on plots, buy
-- buttons, gates, paths or the plaza; no two trees overlapping).
local function countParts(inst)
    local n, l = 0, 0
    for _, d in ipairs(inst:GetDescendants()) do
        if d:IsA("BasePart") then n += 1 elseif d.ClassName == "PointLight" then l += 1 end
    end
    return n, l
end
local TreeBuilder = req({ Name = "TreeBuilder" })
local centerParts, centerLights = countParts(map.CenterTree)
assert(centerParts <= 125, "CenterTree has " .. centerParts .. " parts (budget ~120)")
assert(centerLights <= 6, "CenterTree has " .. centerLights .. " PointLights")
local templates = game:GetService("ServerStorage"):FindFirstChild("SWW_TreeTemplates")
assert(templates, "tree templates folder missing")
local budget = {}
for _, variety in ipairs(TreeBuilder.Varieties) do
    local t = templates:FindFirstChild(variety)
    assert(t, "missing tree template " .. variety)
    local n, l = countParts(t)
    assert(n <= 40, variety .. " template has " .. n .. " parts (budget 40)")
    table.insert(budget, string.format("%s=%d/%dL", variety, n, l))
end
print(string.format("[sim map] trees: CenterTree=%d parts/%d lights  templates: %s", centerParts, centerLights, table.concat(budget, " ")))

local blockers = {}
local function addBlockers(root, skipTrees)
    if not root then return end
    for _, d in ipairs(root:GetDescendants()) do
        if d:IsA("BasePart") and (d.Transparency or 0) < 1 then
            local inTree = false
            local node = d.Parent
            while node and node ~= root do
                if node:GetAttribute("TreeType") then inTree = true break end
                node = node.Parent
            end
            if not (skipTrees and inTree) then
                table.insert(blockers, { d.CFrame, d.Size / 2, d.Name, root.Name })
            end
        end
    end
end
addBlockers(map:FindFirstChild("Plots"), true)
addBlockers(map:FindFirstChild("Paths"), false)
addBlockers(map:FindFirstChild("FrozenStarPlaza"), false)

local trees, mix = {}, {}
for _, d in ipairs(map.Decor:GetDescendants()) do
    local kind = d:GetAttribute("TreeType")
    if kind and d.ClassName == "Model" then
        local p = d:GetPivot().Position
        local r = TreeBuilder.Radius[kind] * d:GetScale()
        table.insert(trees, { p, r, kind })
        mix[kind] = (mix[kind] or 0) + 1
    end
end
assert(#trees >= Config_.Map.PlotCount * 4, "too few grove trees: " .. #trees)
local plazaR = Config_.Map.PlazaRadius
for i, t in ipairs(trees) do
    local p, r = t[1], t[2]
    assert(math.sqrt(p.X * p.X + p.Z * p.Z) > plazaR + 20 + r, t[3] .. " too close to the plaza")
    -- Trunk area (40% of the canopy) must not touch any plot/path/plaza part.
    local core = r * 0.4
    for _, b in ipairs(blockers) do
        -- Distance from the tree (projected to the part's height) to the part's oriented box.
        local cf, h = b[1], b[2]
        local dx, dz = p.X - cf.px, p.Z - cf.pz
        local lx = math.max(math.abs(cf.r00 * dx + cf.r20 * dz) - h.X, 0)
        local ly = math.max(math.abs(cf.r01 * dx + cf.r21 * dz) - h.Y, 0)
        local lz = math.max(math.abs(cf.r02 * dx + cf.r22 * dz) - h.Z, 0)
        assert(lx * lx + ly * ly + lz * lz > core * core, string.format("%s at (%.0f, %.0f) blocks %s/%s", t[3], p.X, p.Z, b[4], b[3]))
    end
    for j = i + 1, #trees do
        local q = trees[j]
        local dx, dz = p.X - q[1].X, p.Z - q[1].Z
        assert(math.sqrt(dx * dx + dz * dz) >= (r + q[2]) * 0.9, "trees overlap at " .. tostring(p))
    end
end
local mixLine = {}
for _, variety in ipairs(TreeBuilder.Varieties) do table.insert(mixLine, variety .. "=" .. (mix[variety] or 0)) end
local treeParts, treeLights = 0, 0
for _, d in ipairs(map:GetDescendants()) do
    if d:GetAttribute("TreeType") and d.ClassName == "Model" then
        local n, l = countParts(d)
        treeParts += n
        treeLights += l
    end
end
print(string.format("[sim map] grove trees=%d (%s)  all tree parts=%d  tree PointLights=%d", #trees, table.concat(mixLine, " "), treeParts, treeLights))
print("[sim map] OK: trees within budget and clear of plots, buttons, gates, paths and the plaza")

-- Tycoon items: every item at every level builds under the part budget, fits
-- its slot, and no item / button overlaps another or the plot's buildings.
local ItemBuilder = req({ Name = "ItemBuilder" })
local plot1 = plots.Plot1
local plotCF = plot1.Base.CFrame * CFrame.new(0, 0.4, 0)
local inv = plotCF:Inverse()
local function localBox(model, solidOnly)
    local minX, maxX, minZ, maxZ = math.huge, -math.huge, math.huge, -math.huge
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("BasePart") and (d.Transparency or 0) < 1 and (not solidOnly or d.CanCollide) then
            local rel = inv * d.CFrame
            local sz = d.Size
            local hx = math.abs(rel.r00) * sz.X / 2 + math.abs(rel.r01) * sz.Y / 2 + math.abs(rel.r02) * sz.Z / 2
            local hz = math.abs(rel.r20) * sz.X / 2 + math.abs(rel.r21) * sz.Y / 2 + math.abs(rel.r22) * sz.Z / 2
            minX = math.min(minX, rel.px - hx); maxX = math.max(maxX, rel.px + hx)
            minZ = math.min(minZ, rel.pz - hz); maxZ = math.max(maxZ, rel.pz + hz)
        end
    end
    return { minX, maxX, minZ, maxZ }
end
local function overlaps(a, b, tolerance)
    return a[1] < b[2] - tolerance and b[1] < a[2] - tolerance and a[3] < b[4] - tolerance and b[3] < a[4] - tolerance
end
local boxes, partLine, maxParts = {}, {}, 0
for _, item in ipairs(Config_.Tycoon.Items) do
    assert(ItemBuilder.SLOTS[item.Id], item.Id .. " has no slot")
    for level = 1, Config_.Tycoon.MaxLevel do
        local m = ItemBuilder.Build(item.Id, level, plotCF, Color3.new(1, 0, 0))
        local n, details = 0, 0
        for _, d in ipairs(m:GetDescendants()) do
            if d:IsA("BasePart") then
                n += 1
                if d.__tags.Detail then details += 1 end
            end
        end
        assert(n <= 30, string.format("%s Lv%d has %d parts (budget 30)", item.Id, level, n))
        assert(m:FindFirstChild("ItemGui", true), item.Id .. " has no floating billboard")
        if level == Config_.Tycoon.MaxLevel then
            maxParts = math.max(maxParts, n)
            table.insert(partLine, item.Id .. "=" .. n)
            assert(details >= 3, item.Id .. " Lv3 should hide some details on Low")
            local b = localBox(m, false)
            assert(b[1] >= -44 and b[2] <= 44 and b[3] >= -44 and b[4] <= 44, item.Id .. " Lv3 sticks out of the plot")
            table.insert(boxes, { item.Id, b })
        end
    end
    local button = ItemBuilder.BuildButton(item.Id, plotCF)
    table.insert(boxes, { "Button_" .. item.Id, localBox(button, false) })
end
for _, name in ipairs({ "Workshop", "Barracks", "Gate", "Fence" }) do
    local fixed = plot1:FindFirstChild(name)
    if fixed then table.insert(boxes, { name, localBox(fixed, true) }) end
end
table.insert(boxes, { "Collector", localBox({ GetDescendants = function() return { plot1.Collector } end }, false) })
table.insert(boxes, { "Walkway", { -12, 12, -46, -6 } }) -- gate -> spawn path stays clear
table.insert(boxes, { "PlayerSpawn", { -3, 3, -3, 3 } })
local problems = {}
for i = 1, #boxes do
    for j = i + 1, #boxes do
        local a, b = boxes[i], boxes[j]
        local fixedPair = (a[1] == "Walkway" or a[1] == "PlayerSpawn" or a[1] == "Workshop" or a[1] == "Barracks" or a[1] == "Gate" or a[1] == "Fence" or a[1] == "Collector")
            and (b[1] == "Walkway" or b[1] == "PlayerSpawn" or b[1] == "Workshop" or b[1] == "Barracks" or b[1] == "Gate" or b[1] == "Fence" or b[1] == "Collector")
        if not fixedPair and not (a[1] == "Fence" or b[1] == "Fence") and overlaps(a[2], b[2], 0.25) then
            table.insert(problems, string.format("%s [%.1f..%.1f x %.1f..%.1f] overlaps %s [%.1f..%.1f x %.1f..%.1f]",
                a[1], a[2][1], a[2][2], a[2][3], a[2][4], b[1], b[2][1], b[2][2], b[2][3], b[2][4]))
        end
    end
end
assert(#problems == 0, "tycoon layout:\n  " .. table.concat(problems, "\n  "))
print(string.format("[sim map] tycoon items: 20 x 3 levels build OK, max %d parts at Lv3; no overlaps between items, buttons, house, barracks, gate, collector or the walkway", maxParts))
print("[sim map] item parts at Lv3: " .. table.concat(partLine, " "))
'''

AI_ENTRY = r'''
local Config = Config_
local UnitAI = req({ Name = "UnitAI" })
UnitAI.SetPlaza(Vector3.new(0, 0, 0), Config.Map.PlazaRadius)
local unitsFolder = Instance.new("Folder")
local manager = { Units = {}, Effects = 0, Kills = 0, Kinds = {} }
function manager:QueueEffect(kind) self.Effects += 1; self.Kinds[kind] = (self.Kinds[kind] or 0) + 1 end
function manager:Damage(target, amount, attacker)
    if not target.Alive then return end
    assert(amount == amount and amount >= 0, "bad damage " .. tostring(amount))
    target.HP -= amount
    if target.HP <= 0 then self:Kill(target, attacker) end
end
function manager:Kill(unit)
    if unit.Alive then unit.Alive = false; self.Kills += 1 end
end

-- Every unit type is benchmarked (elves twice: they're the cheap swarm).
local TYPES = { "NaughtyElf", "NaughtyElf", "SnowmanBrute", "NutcrackerSoldier", "GingerbreadArcher", "IceWitch", "ReindeerRider", "Krampus" }
for id in pairs(Config.Units.Types) do
    assert(table.find(TYPES, id), "AI benchmark is missing unit type " .. id)
end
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
                local step = math.min(dist, (u.Speed or u.Stats.WalkSpeed) * DT)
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
print(string.format("[sim ai] ice bolts=%d (slows applied on hit: %d)  nutcracker clacks=%d  darts=%d",
    manager.Kinds.IceBolt or 0, manager.Kinds.IceHit or 0, manager.Kinds.Clack or 0, manager.Kinds.Dart or 0))
assert((manager.Kinds.IceBolt or 0) > 0 and (manager.Kinds.Clack or 0) > 0, "new units never attacked")
assert(manager.Kills > 0, "no unit ever died: combat is broken")
assert(reached > 0, "no unit ever reached the plaza: marching is broken")
print("[sim ai] OK")

-- Unit models: every type (and skin) builds, with a part budget.
local UnitFactory = req({ Name = "UnitFactory" })
local line = {}
local builds = {}
for _, entry in ipairs(Config.GetUnitList()) do table.insert(builds, { entry.Id, nil }) end
table.insert(builds, { "Krampus", "Frost" })
table.insert(builds, { "NutcrackerSoldier", "RoyalGuard" })
table.insert(builds, { "NaughtyElf", "Candy" })
table.insert(builds, { "IceWitch", "Aurora" })
table.insert(builds, { "SnowmanBrute", "Frostbound" })
table.insert(builds, { "FrostGiant", nil })
for _, b in ipairs(builds) do
    local model = UnitFactory.Build(b[1], Color3.new(1, 0, 0), b[2])
    local parts, joints = 0, {}
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("BasePart") then parts += 1 end
        if d.ClassName == "Motor6D" then joints[d.Name] = d end
    end
    table.insert(line, b[1] .. (b[2] and ("/" .. b[2]) or "") .. "=" .. parts)
    if b[1] == "NutcrackerSoldier" or b[1] == "IceWitch" or b[1] == "FrostGiant" then
        assert(parts <= 45, b[1] .. " has " .. parts .. " parts (budget 45)")
    end
    assert(parts <= Config.Units.MaxPartsPerUnit, b[1] .. " has " .. parts .. " parts (Config.Units.MaxPartsPerUnit)")
    if b[1] == "NutcrackerSoldier" then
        for _, name in ipairs({ "LegL", "LegR", "ArmL", "ArmR", "Jaw" }) do
            assert(joints[name], "Nutcracker is missing joint " .. name)
        end
    end
end
print("[sim ai] unit parts: " .. table.concat(line, "  "))
'''


SOLO_ENTRY = r'''
-- Solo first round: 3 Naughty Elves (bought in the first seconds) march from a
-- gate 180 studs out to a plaza guarded by 3 neutral Snow Goons.
local Config = Config_
local UnitAI = req({ Name = "UnitAI" })
UnitAI.SetPlaza(Vector3.new(0, 0, 0), Config.Map.PlazaRadius)
local folder = Instance.new("Folder")
local manager = { Units = {}, Kills = 0, FirstHit = nil, Now = 0 }
function manager:QueueEffect(kind) if kind == "Hit" and not self.FirstHit then self.FirstHit = self.Now end end
function manager:Damage(target, amount)
    if not target.Alive then return end
    target.HP -= amount
    if target.HP <= 0 then target.Alive = false; self.Kills += 1 end
end
function manager:Kill(unit) unit.Alive = false end
local id = 0
local function add(ownerId, pos, waypoints, neutral)
    id += 1
    local stats = Config.Units.Types.NaughtyElf
    local root = Instance.new("Part"); root.CFrame = CFrame.new(pos)
    local model = Instance.new("Model"); model.Parent = folder
    local unit
    unit = { Id = id, Model = model, Root = root, OwnerId = ownerId, Type = "NaughtyElf", Stats = stats,
        HP = stats.Health * (neutral and Config.Neutral.HealthScale or 1), Alive = true, Pos = pos,
        DamageScale = neutral and Config.Neutral.DamageScale or nil, Waypoints = waypoints, WaypointIndex = 1,
        Jitter = Vector3.zero, NextAttack = 0, Charged = true, InPlaza = neutral, Fighting = false,
        Humanoid = { MoveTo = function(_, p) unit.Goal = p end } }
    table.insert(manager.Units, unit)
    return unit
end
local gate = Vector3.new(180, 3, 0)
local waypoints = {}
for i = 1, 14 do waypoints[i] = gate:Lerp(Vector3.new(0, 3, 0), i / 14 * 0.85) end
for i = 1, 3 do add(Config.Neutral.OwnerId, Vector3.new(math.cos(i * 2) * 25, 3, math.sin(i * 2) * 25), {}, true) end
local mine = {}
for i = 1, 3 do table.insert(mine, add(1, gate + Vector3.new(0, 0, i * 2), waypoints, false)) end
local DT = Config.Units.AIStep
for tick = 1, math.floor(90 / DT) do
    manager.Now = tick * DT
    for _, u in ipairs(manager.Units) do
        if u.Alive and u.Goal then
            local pos = u.Root.Position
            local flat = Vector3.new(u.Goal.X - pos.X, 0, u.Goal.Z - pos.Z)
            if flat.Magnitude > 0.05 then
                local step = math.min(flat.Magnitude, u.Stats.WalkSpeed * DT)
                u.Root.CFrame = CFrame.new(pos + flat.Unit * step)
            end
        end
    end
    UnitAI.Step(manager, manager.Now)
end
local goonsLeft, elvesLeft = 0, 0
for _, u in ipairs(manager.Units) do
    if u.Alive then if u.OwnerId == Config.Neutral.OwnerId then goonsLeft += 1 else elvesLeft += 1 end end
end
print(string.format("[sim solo] first hit after %.1fs, goons left %d/3, elves left %d/3", manager.FirstHit or -1, goonsLeft, elvesLeft))
assert(manager.FirstHit and manager.FirstHit <= 30, "first fight should start within 30 s of the elves spawning")
assert(goonsLeft == 0, "3 fresh elves should beat 3 Snow Goons")
print("[sim solo] OK: the first fight happens and is winnable")
'''


EXPORT_ENTRY = r'''
-- Dumps every visible BasePart MapBuilder generates (for tools/render_preview).
local MapBuilder = req({ Name = "MapBuilder" })
local ItemBuilder = req({ Name = "ItemBuilder" })
local map = MapBuilder:Build()
-- Show every plot as if it had been played: all 20 items built (plot 1 fully
-- maxed with every workshop-level decoration, the others at mixed levels).
for _, plot in ipairs(map.Plots:GetChildren()) do
    local index = plot:GetAttribute("Index") or 1
    local plotCF = plot.Base.CFrame * CFrame.new(0, 0.4, 0)
    for i, item in ipairs(Config_.Tycoon.Items) do
        local level = (index == 1) and 3 or ((i + index) % 3 + 1)
        local m = ItemBuilder.Build(item.Id, level, plotCF, Config_.PlotColors[index])
        m.Parent = plot.Items
        if index == 1 or i <= 6 then
            local button = ItemBuilder.BuildButton(item.Id, plotCF)
            if level < 3 then button.Parent = plot.Buttons end
        end
    end
    if index == 1 then
        for _, d in ipairs(plot.Workshop:GetDescendants()) do
            local show = d:GetAttribute("ShowTransparency")
            if show then d.Transparency = show end
        end
    end
    -- Plots 2-4 wear the plot-theme cosmetics (same mapping as PlotManager:PaintTheme).
    local themeId = ({ [2] = "CandyPlot", [3] = "GingerbreadPlot", [4] = "FrostPlot" })[index]
    local theme = themeId and Config_.PlotThemes[themeId]
    if theme then
        local keys = { Walls = "Walls", RoofWood = "Roof", CandyTrim = "Trim", Base = "Floor" }
        for _, d in ipairs(plot:GetDescendants()) do
            local key = d:IsA("BasePart") and keys[d.Name]
            if key then
                d.Color = theme[key]
                if key == "Walls" then d.Material = theme.Material end
            end
        end
    end
end
''' + "__DUMP__"

ITEMS_ENTRY = r'''
-- Item gallery for tools/render_preview: all 20 items at Lv3 in a 5 x 4 grid
-- (one tier per row), plus the Toy Maker at Lv1 / Lv2 / Lv3 side by side.
local ItemBuilder = req({ Name = "ItemBuilder" })
local GY = Config_.Map.GroundY
local map = Instance.new("Folder")
local ground = Instance.new("Part")
ground.Size = Vector3.new(200, 2, 200)
ground.CFrame = CFrame.new(40, GY - 1, 50)
ground.Color = Color3.fromRGB(236, 243, 255)
ground.Material = Enum.Material.Snow
ground.Parent = map
for i, item in ipairs(Config_.Tycoon.Items) do
    local col, row = (i - 1) % 5, (i - 1) // 5
    -- Build "at a plot" whose centre puts this item's slot at the grid spot.
    local slot = ItemBuilder.SLOTS[item.Id]
    local spot = Vector3.new(col * 18, GY, row * 30)
    local plotCF = CFrame.new(spot) * CFrame.new(-slot.X, 0, -slot.Z)
    if item.Id == "Conveyor" then
        plotCF = plotCF * CFrame.new(0, 0, 0)
    end
    local m = ItemBuilder.Build(item.Id, 3, plotCF, Color3.fromRGB(230, 45, 60))
    m.Parent = map
end
for level = 1, 3 do
    local slot = ItemBuilder.SLOTS.ToyMaker
    local spot = Vector3.new(20 + (level - 1) * 16, GY, 124)
    local m = ItemBuilder.Build("ToyMaker", level, CFrame.new(spot) * CFrame.new(-slot.X, 0, -slot.Z), Color3.fromRGB(230, 45, 60))
    m.Parent = map
end
''' + "__DUMP__"

TREES_ENTRY = r'''
-- Tree gallery for tools/render_preview: the center tree and the four
-- giant-tree templates side by side on a patch of snow.
local TreeBuilder = req({ Name = "TreeBuilder" })
local GY = Config_.Map.GroundY
local map = Instance.new("Folder")
local ground = Instance.new("Part")
ground.Size = Vector3.new(420, 2, 160)
ground.CFrame = CFrame.new(70, GY - 1, 0)
ground.Color = Color3.fromRGB(244, 249, 255)
ground.Material = Enum.Material.Snow
ground.Parent = map
local rng = Random.new(Config_.Trees.Seed)
TreeBuilder.BuildCenterTree(map, Vector3.new(0, GY, 0), Config_.Map.CenterTreeHeight, rng)
local folder = Instance.new("Folder")
folder.Parent = game:GetService("ServerStorage")
local templates = TreeBuilder.BuildTemplates(folder, rng)
local spots = { TallPine = 58, RoundSpruce = 100, DecoratedTree = 134, FrostedTree = 162 }
for _, variety in ipairs(TreeBuilder.Varieties) do
    TreeBuilder.Place(templates, variety, map, CFrame.new(spots[variety], GY, 0) * CFrame.Angles(0, 0.4, 0), 1, rng)
end
''' + "__DUMP__"

UNITS_ENTRY = r'''
-- Unit gallery for tools/render_preview: all 7 units + the two skins in a row.
local UnitFactory = req({ Name = "UnitFactory" })
local GY = Config_.Map.GroundY
local map = Instance.new("Folder")
local ground = Instance.new("Part")
ground.Size = Vector3.new(200, 2, 80)
ground.CFrame = CFrame.new(50, GY - 1, 0)
ground.Color = Color3.fromRGB(236, 243, 255)
ground.Material = Enum.Material.Snow
ground.Parent = map
local builds = {}
for _, entry in ipairs(Config_.GetUnitList()) do table.insert(builds, { entry.Id }) end
table.insert(builds, { "NutcrackerSoldier", "RoyalGuard" })
table.insert(builds, { "Krampus", "Frost" })
table.insert(builds, { "NaughtyElf", "Candy" })
table.insert(builds, { "IceWitch", "Aurora" })
table.insert(builds, { "SnowmanBrute", "Frostbound" })
table.insert(builds, { "FrostGiant", nil })
local x = 0
for i, b in ipairs(builds) do
    local model = UnitFactory.Build(b[1], Config_.PlotColors[(i - 1) % 8 + 1], b[2])
    local height = UnitFactory.RootHeight(model)
    local width = (b[1] == "FrostGiant" and 16) or ((b[1] == "Krampus" or b[1] == "SnowmanBrute" or b[1] == "ReindeerRider") and 8) or 6
    x += width / 2
    model:PivotTo(CFrame.new(x, GY + height, 0) * CFrame.Angles(0, math.pi, 0)) -- face the camera (+Z)
    x += width / 2
    model.Parent = map
end
''' + "__DUMP__"

DUMP = r'''
local function num(x) return string.format("%.3f", x) end
local out = {}
for _, d in ipairs(map:GetDescendants()) do
    if d:IsA("BasePart") and (d.Transparency or 0) < 1 then
        local cf, size, color = d.CFrame, d.Size, d.Color or Color3.new(1, 1, 1)
        local shape = d.Shape and tostring(d.Shape) or "Enum.PartType.Block"
        if d.ClassName == "WedgePart" then shape = "Wedge" end
        for _, c in ipairs(d:GetChildren()) do
            if c.ClassName == "SpecialMesh" then shape = "Ellipsoid" end
        end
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
print("BEGIN_PARTS")
print(table.concat(out, "\n"))
print("END_PARTS")
'''
EXPORT_ENTRY = EXPORT_ENTRY.replace("__DUMP__", DUMP)
TREES_ENTRY = TREES_ENTRY.replace("__DUMP__", DUMP)
ITEMS_ENTRY = ITEMS_ENTRY.replace("__DUMP__", DUMP)
UNITS_ENTRY = UNITS_ENTRY.replace("__DUMP__", DUMP)


def bundle(entry: str, server_modules, prelude: str = ""):
    parts = [(TOOLS / "mock" / "roblox_mock.luau").read_text(encoding="utf-8"), prelude, LOADER]
    for name in SHARED_MODULES:
        src = (SHARED / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", sharedFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    for name in server_modules:
        src = (SERVER / f"{name}.luau").read_text(encoding="utf-8")
        parts.append(f'define("{name}", serverFolder, function(script)\nlocal require = req\n{src}\nend)\n')
    parts.append('Config_ = req({ Name = "Config" })\n' + entry)
    return "\n".join(parts)


BALANCE_ENTRY = r'''
-- Balance sim on the REAL UnitAI: every unit vs every unit at equal Candy
-- Cash and at equal army slots, plus the Frost Giant against a full army of
-- each type. Simple straight-line movement (like the AI benchmark).
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local UnitAI = req({ Name = "UnitAI" })
UnitAI.SetPlaza(Vector3.new(0, 3, 0), Config.Map.PlazaRadius)
local DT = Config.Units.AIStep

local function newManager()
    local m = { Units = {}, Kills = 0 }
    function m:QueueEffect() end
    function m:Damage(target, amount, attacker)
        if not target.Alive then return end
        target.HP -= amount
        if target.DamageBy and attacker then target.DamageBy[attacker.OwnerId] = (target.DamageBy[attacker.OwnerId] or 0) + amount end
        if target.HP <= 0 then target.Alive = false; self.Kills += 1 end
    end
    function m:Kill(unit) unit.Alive = false end
    return m
end
local nextId = 0
local function add(m, team, typeId, stats, pos, hp)
    nextId += 1
    local root = Instance.new("Part")
    root.CFrame = CFrame.new(pos)
    local unit
    unit = {
        Id = nextId, Model = Instance.new("Model"), Root = root, OwnerId = team, Color = Color3.new(1, 1, 1),
        Type = typeId, Stats = stats, HP = hp or stats.Health, MaxHP = hp or stats.Health, Alive = true, Pos = pos,
        Waypoints = {}, WaypointIndex = 1, Jitter = Vector3.zero, NextAttack = 0, Charged = true, InPlaza = true, Fighting = false,
        Humanoid = { MoveTo = function(_, point) unit.Goal = point end },
    }
    unit.Model.Parent = workspace
    table.insert(m.Units, unit)
    return unit
end
local function physics(m)
    for _, u in ipairs(m.Units) do
        if u.Alive and u.Goal then
            local pos = u.Root.Position
            local flat = Vector3.new(u.Goal.X - pos.X, 0, u.Goal.Z - pos.Z)
            if flat.Magnitude > 0.05 then
                local nextPos = pos + flat.Unit * math.min(flat.Magnitude, (u.Speed or u.Stats.WalkSpeed) * DT)
                u.Root.CFrame = CFrame.new(nextPos)
            end
        end
    end
end
local function hpLeft(m, team)
    local hp = 0
    for _, u in ipairs(m.Units) do if u.Alive and u.OwnerId == team then hp += u.HP end end
    return hp
end
local function alive(m, team)
    local n = 0
    for _, u in ipairs(m.Units) do if u.Alive and u.OwnerId == team then n += 1 end end
    return n
end
local function fight(a, countA, b, countB, seconds)
    local m = newManager()
    -- Armies meet from 36 studs apart (as when two marches collide on the paths).
    for i = 1, countA do add(m, 1, a, Config.Units.Types[a], Vector3.new(-18 - (i % 4) * 1.5, 3, (i // 4) * 2 - 4)) end
    for i = 1, countB do add(m, 2, b, Config.Units.Types[b], Vector3.new(18 + (i % 4) * 1.5, 3, (i // 4) * 2 - 4)) end
    local t = 0
    while t < seconds and alive(m, 1) > 0 and alive(m, 2) > 0 do
        physics(m)
        UnitAI.Step(m, t)
        t += DT
    end
    local fa, fb = hpLeft(m, 1) / (countA * Config.Units.Types[a].Health), hpLeft(m, 2) / (countB * Config.Units.Types[b].Health)
    return fa - fb -- > 0: A won
end

local ids = {}
for _, entry in ipairs(Config.GetUnitList()) do table.insert(ids, entry.Id) end
local short = { NaughtyElf = "Elf", SnowmanBrute = "Brute", NutcrackerSoldier = "Nutcr", GingerbreadArcher = "Archer", IceWitch = "Witch", ReindeerRider = "Rider", Krampus = "Krmps" }
local BUDGET, SLOTS = 900, 8
local wins = {}
for _, id in ipairs(ids) do wins[id] = { Cash = 0, Slots = 0, CashLoss = 0, SlotsLoss = 0 } end
local function report(mode, countFor)
    local header = string.format("%-7s", "")
    for _, b in ipairs(ids) do header ..= string.format("%7s", short[b]) end
    print("[sim balance] " .. mode .. " (row beats column when > 0):")
    print("[sim balance]   " .. header)
    for _, a in ipairs(ids) do
        local line = string.format("%-7s", short[a])
        for _, b in ipairs(ids) do
            if a == b then
                line ..= string.format("%7s", "-")
            else
                local score = fight(a, countFor(a), b, countFor(b), 60)
                line ..= string.format("%7.2f", score)
                if score > 0.05 then wins[a][mode] += 1 elseif score < -0.05 then wins[a][mode .. "Loss"] += 1 end
            end
        end
        print("[sim balance]   " .. line)
    end
end
report("Cash", function(id) return math.max(1, math.floor(BUDGET / Config.Units.Types[id].Cost)) end)
report("Slots", function(id) return math.max(1, math.floor(SLOTS / (Config.Units.Types[id].Slots or 1))) end)
for _, id in ipairs(ids) do
    local w = wins[id]
    print(string.format("[sim balance] %-18s equal cash: %d wins %d losses   equal slots: %d wins %d losses", id, w.Cash, w.CashLoss, w.Slots, w.SlotsLoss))
    -- Nobody is always best, nobody is useless.
    assert(w.Cash + w.Slots >= 1, id .. " never wins a fair matchup")
    assert(w.CashLoss + w.SlotsLoss >= 1, id .. " never loses a fair matchup")
    assert(w.Cash < #ids - 1 or w.Slots < #ids - 1, id .. " beats everything")
end

-- Frost Giant vs a 16-slot army of each type (4-player server HP).
local giant = Config.Bosses.FrostGiant
local giantHP = GameMath.BossHealth("FrostGiant", 4)
local beaten = 0
for _, id in ipairs(ids) do
    local m = newManager()
    local boss = add(m, giant.OwnerId, "FrostGiant", giant, Vector3.new(0, 3, 0), giantHP)
    boss.DamageBy = {}
    local count = math.floor(16 / (Config.Units.Types[id].Slots or 1))
    for i = 1, count do
        local angle = i / count * math.pi * 2
        add(m, 1, id, Config.Units.Types[id], Vector3.new(math.cos(angle) * 18, 3, math.sin(angle) * 18))
    end
    local t = 0
    while t < giant.Lifetime and boss.Alive and alive(m, 1) > 0 do
        physics(m)
        UnitAI.Step(m, t)
        t += DT
    end
    if not boss.Alive then beaten += 1 end
    print(string.format("[sim balance] Frost Giant (%d HP) vs %2d %-18s -> %s after %4.1fs, army lost %d/%d",
        giantHP, count, id, boss.Alive and "giant survives" or "GIANT BEATEN", t, count - alive(m, 1), count))
end
assert(beaten >= 3, "the giant should be beatable by a full army of most unit types (beaten by " .. beaten .. ")")
assert(beaten <= #ids, "ok")
print("[sim balance] OK: no unit wins every fair matchup, every unit wins somewhere, and full armies can beat the Frost Giant")
'''

# A controllable clock for the tycoon sim (os is read-only in luau, so the
# modules in the bundle see this local `os` instead).
FAKE_CLOCK = r'''
FAKE_NOW = 1000
local os = setmetatable({ clock = function() return FAKE_NOW end }, { __index = os })
'''

TYCOON_ENTRY = r'''
-- End-to-end tycoon rules on the REAL TycoonManager + ItemBuilder + MapBuilder plot:
-- unlock order, cash, cooldown, levels, model swaps, buttons, workshop look,
-- unit cap, maxed items, round not running, and the rebirth reset.
local Config = Config_
local MapBuilder = req({ Name = "MapBuilder" })
local map = MapBuilder:Build()
local plotModel = map.Plots.Plot1
local player = Instance.new("Player")
player.Name = "Tester"
player.UserId = 1
player.DisplayName = "Tester"
player.Parent = game:GetService("Players")
local data = { Rebirths = 0 }
local notes = {}
local playing = true
local plot = {
    Index = 1, Model = plotModel, Color = Config.PlotColors[1], Owner = player,
    BaseCFrame = plotModel.Base.CFrame, PlayerSpawnCFrame = plotModel.PlayerSpawn.CFrame,
}
local S = {
    PlotManager = { Plots = { plot }, GetPlot = function(_, p) return p == player and plot or nil end, OwnedPlots = function() return { { Plot = plot } } end },
    RoundManager = { IsPlaying = function() return playing end },
    DataManager = {
        Get = function() return data end, SetStat = function() end, TakeStocking = function() return 0 end,
        Sync = function() end, Save = function() end, AddXP = function() end,
    },
    Notify = function(_, title) table.insert(notes, title) end,
    NotifyAll = function() end,
    Effect = function() end,
}
local TM = req({ Name = "TycoonManager" })
TM:Init(S)
TM:OnPlotAssigned(player, plot)
local function last() return notes[#notes] end
local function tick() FAKE_NOW += 1 end
local function buttons()
    local names = {}
    for _, b in ipairs(plotModel.Buttons:GetChildren()) do table.insert(names, b.Name) end
    table.sort(names)
    return table.concat(names, ",")
end

assert(TM:GetCash(player) == Config.Tycoon.StartingCash, "starting cash")
assert(buttons() == "Button_Conveyor", "only the first button at round start, got " .. buttons())
assert(not TM:TryBuyLevel(player, "ToyMaker") and last() == "Locked!", "unlock order is enforced")
tick()
assert(TM:TryBuyLevel(player, "Conveyor"), "buy the conveyor")
assert(TM:GetCash(player) == Config.Tycoon.StartingCash - 25, "conveyor cost charged")
assert(plotModel.Items:FindFirstChild("Conveyor"):GetAttribute("Level") == 1, "conveyor model built at Lv1")
assert(player:GetAttribute("ItemLv_Conveyor") == 1 and player:GetAttribute("Item_Conveyor") == true, "level attributes synced")
assert(not TM:TryBuyLevel(player, "Conveyor"), "cooldown blocks an instant second purchase")
tick()
local pad = plotModel.Buttons.Button_Conveyor.Pad
assert(pad:GetAttribute("Level") == 2 and pad:GetAttribute("Cost") == 40, "conveyor button now upgrades to Lv2 for 40")
assert(TM:TryBuyLevel(player, "Conveyor"), "upgrade conveyor to Lv2")
assert(#plotModel.Items:GetChildren() == 1 and plotModel.Items.Conveyor:GetAttribute("Level") == 2, "model swapped for Lv2 (no duplicate)")
tick()
local before = TM:GetCash(player)
assert(not TM:TryBuyLevel(player, "CandyCanePress") and last() == "Locked!", "can't skip ahead")
TM:SpendCash(player, TM:GetCash(player))
tick()
assert(not TM:TryBuyLevel(player, "ToyMaker") and last() == "Not enough Candy Cash!", "cash is checked")
assert(TM:GetCash(player) == 0 and before > 0, "failed buys don't charge")

-- Max everything.
TM:AddCash(player, 10 ^ 7)
for _, item in ipairs(Config.Tycoon.Items) do
    for level = 1, 3 do
        tick()
        local ok = TM:TryBuyLevel(player, item.Id)
        assert(ok or (item.Id == "Conveyor" and level >= 2), "buy " .. item.Id .. " level " .. level .. " (" .. tostring(last()) .. ")")
    end
end
tick()
assert(not TM:TryBuyLevel(player, "ToyMaker") and last() == "Maxed out!", "Lv3 is the max")
assert(#plotModel.Items:GetChildren() == 20, "20 item models on the plot")
assert(#plotModel.Buttons:GetChildren() == 0, "no buttons left when everything is maxed")
assert(player:GetAttribute("WorkshopLevel") == #Config.Tycoon.WorkshopLevels, "workshop at top level")
assert(player:GetAttribute("UnitCap") == math.min(Config.Units.BaseCap + Config.Tycoon.BuffCaps.UnitCap, Config.Units.PerPlayerHardCap), "unit cap from the Barracks")
local star = plotModel.Workshop.WorkshopLevel6:GetChildren()[1]
assert(star.Transparency < 1, "workshop level 6 decorations visible")
local partsMaxed = 0
for _, d in ipairs(plotModel.Items:GetDescendants()) do if d:IsA("BasePart") then partsMaxed += 1 end end

-- Rebirth resets the plot.
TM:AddCash(player, 50000)
assert(TM:TryRebirth(player), "rebirth with the Vault built")
assert(data.Rebirths == 1, "rebirth counted")
assert(#plotModel.Items:GetChildren() == 0, "rebirth removes every item model")
assert(buttons() == "Button_Conveyor", "rebirth restarts the unlock order, got " .. buttons())
assert(TM:GetCash(player) == Config.Tycoon.StartingCash, "rebirth resets cash")
assert(player:GetAttribute("WorkshopLevel") == 1 and player:GetAttribute("UnitCap") == Config.Units.BaseCap, "workshop level + unit cap reset")
for _, item in ipairs(Config.Tycoon.Items) do
    assert(player:GetAttribute("ItemLv_" .. item.Id) == 0 and TM:GetLevel(player, item.Id) == 0, item.Id .. " level reset")
end
assert(star.Transparency == 1, "workshop decorations hidden again")
assert(TM:GetBuffs(player).Income == 0, "buffs reset")
assert(not TM:TryRebirth(player), "can't rebirth again without the Vault")

-- Round not running: nothing can be bought.
playing = false
tick()
assert(not TM:TryBuyLevel(player, "Conveyor") and last() == "Not yet!", "no buying between rounds")
assert(not TM:TryBuyLevel(player, "NotAnItem"), "unknown item rejected")
print(string.format("[sim tycoon] OK: unlock order, cash, cooldown, Lv1-3 model swaps, buttons, workshop Lv1-6, unit cap, max level, rebirth reset (maxed plot = %d item parts)", partsMaxed))
'''


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else "map"
    luau = sys.argv[2] if len(sys.argv) > 2 else "luau"
    if mode == "map":
        code = bundle(MAP_ENTRY, ["TreeBuilder", "MapBuilder", "ItemBuilder"])
    elif mode == "ai":
        code = bundle(AI_ENTRY, ["UnitAI", "UnitFactory"])
    elif mode == "export":
        code = bundle(EXPORT_ENTRY, ["TreeBuilder", "MapBuilder", "ItemBuilder"])
    elif mode == "balance":
        code = bundle(BALANCE_ENTRY, ["UnitAI"])
    elif mode == "tycoon":
        code = bundle(TYCOON_ENTRY, ["TreeBuilder", "MapBuilder", "ItemBuilder", "RateLimiter", "RemoteGuard", "TycoonManager"], FAKE_CLOCK)
    elif mode == "units":
        code = bundle(UNITS_ENTRY, ["UnitFactory"])
    elif mode == "items":
        code = bundle(ITEMS_ENTRY, ["ItemBuilder"])
    elif mode == "trees":
        code = bundle(TREES_ENTRY, ["TreeBuilder"])
    elif mode == "solo":
        code = bundle(SOLO_ENTRY, ["UnitAI"])
    else:
        print("usage: run_sim.py map|ai|solo|balance|tycoon|export|trees|items|units [luau]")
        return 2
    with tempfile.NamedTemporaryFile("w", suffix=".luau", delete=False, encoding="utf-8") as f:
        f.write(code)
        path = f.name
    return subprocess.run([luau, path]).returncode


if __name__ == "__main__":
    sys.exit(main())
