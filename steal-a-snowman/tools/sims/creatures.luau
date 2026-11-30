-- run_sim.py creatures: every creature in a row (plain), plus mutations of the Snowman and Reindeer.
local Config = Config_
local CreatureBuilder = req({ Name = "CreatureBuilder" })
local root = Instance.new("Model")
local ground = Instance.new("Part")
ground.Size = Vector3.new(320, 1, 80); ground.CFrame = CFrame.new(110, -0.5, 0); ground.Color = Color3.fromRGB(240, 246, 255); ground.Material = Enum.Material.Snow; ground.Parent = root
for i, def in ipairs(Config.Creatures) do
    local m = CreatureBuilder.Build(def.Id)
    m:PivotTo(CFrame.new((i - 1) * 9, 0, 0) * CFrame.Angles(0, math.rad(180), 0))
    m.Parent = root
end
local k = CreatureBuilder.Build("KrampusBoss")
k:PivotTo(CFrame.new(#Config.Creatures * 9 + 4, 0, 0) * CFrame.Angles(0, math.rad(180), 0))
k.Parent = root
for i, mut in ipairs(Config.Mutations) do
    local a = CreatureBuilder.Build("Snowman", mut.Id)
    a:PivotTo(CFrame.new(140 + (i - 1) * 8, 0, 0) * CFrame.Angles(0, math.rad(180), 0))
    a.Parent = root
    local b = CreatureBuilder.Build("Reindeer", mut.Id)
    b:PivotTo(CFrame.new(186 + (i - 1) * 9, 0, 0) * CFrame.Angles(0, math.rad(180), 0))
    b.Parent = root
end
local out = {}
dumpParts(root, out)
print("BEGIN_PARTS")
print(table.concat(out, "\n"))
print("END_PARTS")
