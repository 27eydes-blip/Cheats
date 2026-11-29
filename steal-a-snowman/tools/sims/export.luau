-- Dumps the map as the REAL server builds it, with 8 players in their bases,
-- for tools/render_preview. `EXPORT_NIGHT = true` (set by run_sim.py for the
-- "export-night" mode) switches to a Blizzard Night: Krampus out, cave open,
-- a golden present hidden.
local Config = req_("Config")
local GameMath = req_("GameMath")
Config.Night.FirstDelay = 1e9
local S = boot()
local BM = S.BaseManager
local names = { "Alice", "Bob", "Carol", "Dave", "Erin", "Finn", "Gus", "Hana" }
-- What each base owns: base 1 is a maxed late-game base, the others are at
-- different stages of the game.
local OWNED = {
    { "AuroraDragon", "GoldenSanta:Golden", "GoldenSanta", "Yeti:Aurora", "Yeti", "IceFairy:Glitter", "IceFairy", "KrampusCub:Candy", "KrampusCub", "Nutcracker", "Reindeer:Frozen", "Reindeer", "NorthStarSpirit", "SugarPlumFairy", "PenguinElf:Golden", "Snowman:Aurora" },
    { "Snowman", "Snowman", "Elf", "GingerbreadMan" },
    { "Reindeer", "PenguinElf", "Elf:Candy", "Snowman", "Nutcracker", "GingerbreadMan:Frozen" },
    { "Yeti", "IceFairy", "Nutcracker", "Nutcracker", "KrampusCub", "Reindeer:Golden", "Reindeer", "PenguinElf" },
    { "Snowman", "Elf" },
    { "GoldenSanta", "KrampusCub", "IceFairy:Frozen", "Reindeer", "Reindeer", "Elf:Glitter" },
    { "GingerbreadMan", "GingerbreadMan", "PenguinElf", "Snowman:Candy" },
    { "Nutcracker", "Reindeer", "PenguinElf", "Elf", "Snowman", "Yeti:Candy", "IceFairy" },
}
local UPGRADES = { { 5, 3, 3, 2 }, { 0, 0, 0, 0 }, { 0, 1, 0, 0 }, { 1, 2, 2, 1 }, { 0, 0, 0, 0 }, { 0, 1, 3, 1 }, { 0, 0, 1, 0 }, { 1, 0, 2, 0 } }
for index, name in ipairs(names) do
    local player = MockJoin(name, 100 + index)
    local base = BM:GetBase(player)
    local up = UPGRADES[base.Index]
    base.Data.Upgrades.Slots, base.Data.Upgrades.Door, base.Data.Upgrades.Lasers, base.Data.Upgrades.Nests = up[1], up[2], up[3], up[4]
    for _, entry in ipairs(OWNED[base.Index]) do
        local typeId, mutation = string.match(entry, "^(%w+):?(%w*)$")
        BM:AddCreature(player, typeId, mutation ~= "" and mutation or nil)
    end
    BM:RefreshLook(base)
    S.NurseryManager:GiveEgg(player, base.Index % 2 == 0 and "FrostEgg" or "SnowEgg", 3)
    S.NurseryManager:TryPlant(player, 1, base.Index % 2 == 0 and "FrostEgg" or "SnowEgg")
    if up[4] >= 1 then
        S.NurseryManager:GiveEgg(player, "GoldenEgg", 1)
        S.NurseryManager:TryPlant(player, 2, "GoldenEgg")
    end
    MockMove(player, base.CFrame.Position + Vector3.new(0, 3, 0))
end
-- Bases 3 and 6 are locked (dome visible).
BM:LockFor(BM:AllBases()[3], 60)
BM:LockFor(BM:AllBases()[6], 60)

-- A full belt, with a few showpieces.
local Belt = S.BeltManager
local showpieces = { [3] = { "GoldenSanta" }, [6] = { "Reindeer", "Golden" }, [9] = { "IceFairy", "Glitter" } }
local spawned = {}
for i = 1, 8 do
    MockAdvance(Config.Belt.SpawnInterval)
end
if EXPORT_NIGHT then
    S.NightManager:ForceNight()
    MockAdvance(6)
    S.SecretManager:SpawnPresent(2)
end
-- The mock doesn't run tweens: put every belt creature where the server
-- knows it is.
for id = 1, 200 do
    local item = Belt:GetItem(id)
    if item and item.Model then
        local position = Belt:PositionOf(item)
        if position then
            item.Model:PivotTo(CFrame.new(position) * CFrame.Angles(0, math.rad(-90), 0))
            table.insert(spawned, item)
        end
    end
end
local _ = showpieces
if EXPORT_NIGHT then
    local krampus = S.MapBuilder:GetMap():FindFirstChild("Krampus")
    local position = S.NightManager:KrampusPosition()
    if krampus and position then
        krampus:PivotTo(CFrame.new(position) * CFrame.Angles(0, math.rad(200), 0))
    end
end
local _ = GameMath
dumpParts(S.MapBuilder:GetMap())
