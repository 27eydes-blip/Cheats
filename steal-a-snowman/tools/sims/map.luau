-- run_sim.py map: build the real map and check budgets + every named piece.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local MapBuilder = req({ Name = "MapBuilder" })
local CreatureBuilder = req({ Name = "CreatureBuilder" })
local t0 = os.clock()
local map = MapBuilder:Build()
local parts, lights, emitters = 0, 0, 0
for _, d in ipairs(map:GetDescendants()) do
    if d:IsA("BasePart") then parts += 1
    elseif d.ClassName == "PointLight" then lights += 1
    elseif d.ClassName == "ParticleEmitter" then emitters += 1 end
end
local budget = Config.Map.Budget
print(string.format("[sim map] built in %.2fs: parts=%d (budget %d) pointLights=%d (budget %d) emitters=%d", os.clock() - t0, parts, budget.MaxParts, lights, budget.MaxPointLights, emitters))
assert(parts <= budget.MaxParts, "too many parts")
assert(lights <= budget.MaxPointLights, "too many lights")
assert(emitters <= budget.MaxParticleEmitters, "too many emitters")
for _, name in ipairs({ "Ground", "Belt", "PresentFactory", "SnowChute", "Bases", "Decor", "Secrets", "GlobalBoard", "KrampusLair", "LobbySpawn" }) do
    assert(map:FindFirstChild(name), "map is missing " .. name)
end
assert(map.Secrets:FindFirstChild("GoldenPresent") and map.Secrets:FindFirstChild("HiddenCave"), "secrets missing")
local bases = map.Bases:GetChildren()
assert(#bases == Config.Map.BaseCount, "base count")
local perBase = 0
for i = 1, Config.Map.BaseCount do
    local base = map.Bases:FindFirstChild("Base" .. i)
    assert(base, "Base" .. i)
    for _, child in ipairs({ "Floor", "Walls", "Entrance", "VaultDoor", "Lasers", "Slots", "Pots", "Sign", "LockDome", "Beacon", "Spawn" }) do
        assert(base:FindFirstChild(child), "Base" .. i .. " missing " .. child)
    end
    assert(#base.Slots:GetChildren() == Config.Base.MaxSlots, "slot pads")
    -- Every slot and pot stands on the floor, inside the walls, not overlapping.
    local cx, cz = GameMath.BaseCenter(i)
    local spots = {}
    for _, pad in ipairs(base.Slots:GetChildren()) do
        local p = pad.Position
        assert(GameMath.InSquare(p.X, p.Z, cx, cz, Config.Map.BaseSize - 6), pad.Name .. " inside base " .. i)
        table.insert(spots, { p, 5 })
    end
    for _, pot in ipairs(base.Pots:GetChildren()) do
        if pot:GetAttribute("Pot") then
            local p = pot.Position
            assert(GameMath.InSquare(p.X, p.Z, cx, cz, Config.Map.BaseSize - 2), pot.Name .. " inside base " .. i)
            table.insert(spots, { p, 4 })
        end
    end
    for a = 1, #spots do
        for b = a + 1, #spots do
            local d = (spots[a][1] - spots[b][1])
            local flat = math.sqrt(d.X * d.X + d.Z * d.Z)
            assert(flat >= (spots[a][2] + spots[b][2]) / 2 - 0.01, string.format("Base%d: pads %d and %d overlap (%.1f)", i, a, b, flat))
        end
    end
    -- Spawn is inside the base, in the open front yard.
    local sp = base.Spawn.Position
    assert(GameMath.BaseAt(sp.X, sp.Z) == i, "spawn inside its own base")
    -- Bases don't overlap the belt.
    assert(math.abs(cz) - Config.Map.BaseSize / 2 > Config.Map.BeltWidth, "base clear of the belt")
    if i == 1 then
        for _, d in ipairs(base:GetDescendants()) do if d:IsA("BasePart") then perBase += 1 end end
    end
end
-- Secrets are outside every base and away from the belt.
for _, name in ipairs({ "GoldenPresent", "HiddenCave" }) do
    local p = map.Secrets[name].Position
    assert(GameMath.BaseAt(p.X, p.Z, 10) == nil, name .. " is not in a base")
    assert(math.abs(p.Z) > 20 or math.abs(p.X) > Config.Map.BeltLength / 2 + 20, name .. " is hidden away from the belt")
end
assert(map.Secrets.GoldenPresent.Position.Y > 30, "golden present is high up (a climb)")
print(string.format("[sim map] one base = %d parts, %d bases, %d slots each", perBase, #bases, Config.Base.MaxSlots))

-- Creatures: every config creature builds, few parts, has a PrimaryPart, every mutation applies.
local counts = {}
for _, def in ipairs(Config.Creatures) do
    local m = CreatureBuilder.Build(def.Id)
    local n = 0
    for _, d in ipairs(m:GetDescendants()) do if d:IsA("BasePart") then n += 1 end end
    assert(m.PrimaryPart and m.PrimaryPart.Name == "Root", def.Id .. " root")
    assert(n <= 22, def.Id .. " has " .. n .. " parts (budget 22)")
    table.insert(counts, def.Id .. "=" .. n)
    for _, mut in ipairs(Config.Mutations) do
        local mm = CreatureBuilder.Build(def.Id, mut.Id)
        assert(mm:GetAttribute("Mutation") == mut.Id, "mutation attribute")
    end
end
local boss = CreatureBuilder.Build("KrampusBoss")
local bn = 0
for _, d in ipairs(boss:GetDescendants()) do if d:IsA("BasePart") then bn += 1 end end
assert(bn <= 24, "KrampusBoss parts")
print("[sim map] creatures: " .. table.concat(counts, " ") .. " KrampusBoss=" .. bn)
print("[sim map] OK: budgets, bases, slots, pots, spawns, secrets and creatures")
