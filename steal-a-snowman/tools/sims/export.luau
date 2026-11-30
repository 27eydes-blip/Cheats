-- run_sim.py export: the map with a few creatures on slots + the belt, for the preview renderer.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local MapBuilder = req({ Name = "MapBuilder" })
local CreatureBuilder = req({ Name = "CreatureBuilder" })
local map = MapBuilder:Build()
-- Show bases 1 and 2 as "played": unlocked slots filled.
local fills = {
    { 1, { "Snowman", "Elf", "Gingerbread", "PenguinElf", "Reindeer", "Nutcracker", "IceFairy", "KrampusCub", "Yeti", "GoldenSanta", "Elf", "Snowman" }, { nil, nil, "Frozen", nil, "Candy", nil, "Glitter", nil, "Golden", nil, nil, "Aurora" } },
    { 2, { "Snowman", "Snowman", "Elf", "Gingerbread", "Reindeer" }, {} },
    { 6, { "Elf", "PenguinElf", "Nutcracker", "Snowman", "AuroraStag", "FrostPhoenix" }, {} },
}
for _, f in ipairs(fills) do
    local index = f[1]
    local _, _, fwd = GameMath.BaseCenter(index)
    for slot, id in ipairs(f[2]) do
        local m = CreatureBuilder.Build(id, f[3][slot])
        local x, z = GameMath.SlotWorld(index, slot)
        m:PivotTo(CFrame.new(x, 1.4, z) * CFrame.Angles(0, fwd > 0 and math.rad(180) or 0, 0))
        m.Parent = map
    end
    map.Bases["Base" .. index].LockDome.Transparency = index == 6 and 0.6 or 1
end
map.Bases.Base1.Beacon.Transparency = 0.3
for _, beam in ipairs(map.Bases.Base2.Lasers:GetChildren()) do beam.Transparency = 0.1 end
-- Belt creatures.
local line = { "Snowman", "Elf", "Reindeer", "Gingerbread", "Snowman", "IceFairy", "Elf", "PenguinElf", "Nutcracker", "Snowman", "KrampusCub", "Elf" }
for i, id in ipairs(line) do
    local m = CreatureBuilder.Build(id, i == 6 and "Golden" or nil)
    m:PivotTo(CFrame.new(-Config.Map.BeltLength / 2 + 12 + (i - 1) * 19, 1.25, 0) * CFrame.Angles(0, math.rad(-90), 0))
    m.Parent = map
end
-- Krampus prowling near the belt.
local k = CreatureBuilder.Build("KrampusBoss")
k:PivotTo(CFrame.new(60, 0, 16) * CFrame.Angles(0, math.rad(200), 0))
k.Parent = map
local out = {}
dumpParts(map, out)
print("BEGIN_PARTS")
print(table.concat(out, "\n"))
print("END_PARTS")
