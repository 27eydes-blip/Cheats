-- MapBuilder: every piece the other systems look for exists, and the map
-- stays inside the part budgets in Config.Budget.
local Config = req_("Config")
local GameMath = req_("GameMath")
local MapBuilder = req_("MapBuilder")
local CreatureFactory = req_("CreatureFactory")
local t0 = realClock and realClock() or 0
local map = MapBuilder:Build()

local parts, lights, emitters, bills, prompts = 0, 0, 0, 0, 0
for _, d in ipairs(map:GetDescendants()) do
    if d:IsA("BasePart") then parts += 1
    elseif d.ClassName == "PointLight" then lights += 1
    elseif d.ClassName == "ParticleEmitter" then emitters += 1
    elseif d.ClassName == "BillboardGui" then bills += 1
    elseif d.ClassName == "ProximityPrompt" then prompts += 1 end
end
local budget = Config.Budget
expect(parts <= budget.MapParts, string.format("map has %d parts (budget %d)", parts, budget.MapParts))
expect(lights <= budget.MapPointLights, string.format("map has %d PointLights (budget %d)", lights, budget.MapPointLights))
expect(emitters <= budget.MapParticleEmitters, string.format("map has %d ParticleEmitters (budget %d)", emitters, budget.MapParticleEmitters))
for _, name in ipairs(MapBuilder.Required) do
    expect(map:FindFirstChild(name) ~= nil, "map has " .. name)
end
local bases = map.Bases:GetChildren()
expectEq(#bases, Config.Base.Count, "8 bases")
local baseParts = 0
for index, base in ipairs(bases) do
    for _, child in ipairs(MapBuilder.RequiredInBase) do
        expect(base:FindFirstChild(child) ~= nil, base.Name .. " has " .. child)
    end
    expectEq(#base.Slots:GetChildren(), GameMath.MaxSlots(), base.Name .. " has a pedestal for every slot")
    expectEq(#base.Nests:GetChildren(), GameMath.NestCount(99), base.Name .. " has every nest")
    expect(base.LockPad:FindFirstChild("LockPrompt") ~= nil, base.Name .. " has a lock prompt")
    if index == 1 then
        for _, d in ipairs(base:GetDescendants()) do if d:IsA("BasePart") then baseParts += 1 end end
    end
    -- Bases face the belt and don't overlap it or each other.
    local cf = MapBuilder.BaseCFrame(index)
    local front = cf * Vector3.new(0, 0, -Config.Base.Depth / 2)
    expect(math.abs(front.Z) < math.abs(cf.Position.Z), base.Name .. " opens towards the belt")
    expect(math.abs(front.Z) > 12, base.Name .. " leaves room next to the belt")
    for other = index + 1, #bases do
        local o = MapBuilder.BaseCFrame(other).Position
        local apart = math.abs(o.X - cf.Position.X) >= Config.Base.Width or math.abs(o.Z - cf.Position.Z) >= Config.Base.Depth
        expect(apart, base.Name .. " doesn't overlap Base" .. other)
    end
end
-- Secrets are hidden: not inside a base, not on the belt, not in the open middle.
local spots = MapBuilder:GetSecretSpots()
expect(#spots >= 8, "at least 8 secret present spots")
for _, spot in ipairs(spots) do
    local p = spot.Position
    expect(math.abs(p.Z) > 50 or math.abs(p.X) > 100, spot.Name .. " is away from the belt")
    for index = 1, Config.Base.Count do
        local l = MapBuilder.BaseCFrame(index):PointToObjectSpace(p)
        expect(math.abs(l.X) > Config.Base.Width / 2 or math.abs(l.Z) > Config.Base.Depth / 2, spot.Name .. " is not inside Base" .. index)
    end
end
local cave = map.Secrets:FindFirstChild("Cave")
expect(cave and cave:FindFirstChild("IceWall") and cave:FindFirstChild("AncientNest"), "the hidden cave has an ice wall and a nest")
expect(cave.AncientNest:FindFirstChild("CavePrompt") ~= nil, "the cave nest has a prompt")
expect((MapBuilder.CavePosition - Vector3.new(0, 0, 0)).Magnitude > 150, "the cave is far from the middle")
expect(map.EggShop.ShopPad:FindFirstChild("ShopPrompt") ~= nil, "egg shop prompt")
expect(map.Leaderboard.Board:FindFirstChild("BoardGui") ~= nil, "leaderboard board")

-- Creatures: every type builds, within the part budget, with a Root.
local line = {}
for _, creature in ipairs(Config.Creatures) do
    expect(CreatureFactory.Blueprints[creature.Id] ~= nil, creature.Id .. " has a built-in model")
    local model = CreatureFactory.Build(creature.Id)
    local n = 0
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("BasePart") and d.Name ~= "Root" then n += 1 end
    end
    expect(n <= budget.CreatureParts, string.format("%s has %d parts (budget %d)", creature.Id, n, budget.CreatureParts))
    expect(model.PrimaryPart ~= nil and model.PrimaryPart.Name == "Root", creature.Id .. " has a Root")
    expectEq(model:GetAttribute("Type"), creature.Id, creature.Id .. " is labelled")
    table.insert(line, creature.Id .. "=" .. n)
    for _, mutation in ipairs(Config.Mutations) do
        local mutated = CreatureFactory.Build(creature.Id, mutation.Id)
        expectEq(mutated:GetAttribute("Mutation"), mutation.Id, creature.Id .. " " .. mutation.Id .. " is tagged")
    end
end
local krampus = CreatureFactory.BuildKrampus()
expect(krampus.PrimaryPart ~= nil, "Krampus builds")
for _, eggId in ipairs(Config.EggOrder) do
    expect(CreatureFactory.BuildEgg(eggId).PrimaryPart ~= nil, eggId .. " model builds")
end
-- A custom model in ServerStorage > CreatureModels is used instead.
local folder = Instance.new("Folder"); folder.Name = "CreatureModels"; folder.Parent = game:GetService("ServerStorage")
local custom = Instance.new("Model"); custom.Name = "Snowman"
local body = Instance.new("Part"); body.Name = "Body"; body.Parent = custom
local evil = Instance.new("Script"); evil.Name = "Backdoor"; evil.Parent = custom
custom.PrimaryPart = body; custom.Parent = folder
local swapped = CreatureFactory.Build("Snowman")
expect(swapped:GetAttribute("Custom") == true, "a model in ServerStorage.CreatureModels replaces the built-in one")
expect(swapped:FindFirstChild("Backdoor") == nil, "scripts inside swapped-in models are removed")
folder.Parent = nil

print(string.format("[sim map] parts=%d (one base %d)  pointLights=%d  billboards=%d  prompts=%d  worst case with 8 full bases: %d parts",
    parts, baseParts, lights, bills, prompts, parts + 8 * GameMath.MaxSlots() * (budget.CreatureParts + 1)))
print("[sim map] creature parts: " .. table.concat(line, " "))
finish("map", "every required piece exists, secrets are hidden, budgets hold")
