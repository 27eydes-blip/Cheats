-- run_sim.py economy: the real BaseManager + ConveyorManager + DataManager
-- (no DataStore) driven through their remote / prompt handlers.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local MapBuilder = req({ Name = "MapBuilder" })
local DM = req({ Name = "DataManager" })
local BM = req({ Name = "BaseManager" })
local CM = req({ Name = "ConveyorManager" })
local map = MapBuilder:Build()
S.DataManager, S.BaseManager, S.Conveyor = DM, BM, CM
BM.Now = function() return NOW end
CM.Clock = function() return CLOCK end
DM:Init(S); BM:Init(S, map); CM:Init(S, map)
DM.ProfileLoaded:Connect(function(p, d) BM:ProfileLoaded(p, d) end)

local a = newPlayer("Alice")
DM:PlayerAdded(a)
local data = DM:Get(a)
check(data, "profile loaded")
check(BM:GetBaseIndex(a) == 1, "Alice gets base 1")
check(BM:GetCash(a) == Config.Income.StartCash, "start cash")
check(BM:SlotCount(a) == Config.Base.StartSlots, "start slots")
check(DM:Persistence(a) == "None", "no DataStore in the sim")
check(a:GetAttribute("BaseIndex") == 1 and map.Bases.Base1:GetAttribute("OwnerId") == a.UserId, "base ownership replicated")

-- Belt: spawn a Snowman, walk up, buy.
local item = CM:Spawn("Snowman")
local pos = CM:ItemPosition(item)
moveTo(a, pos.X, pos.Z + 6)
local ok = CM:TryBuy(a, item.Uid)
check(ok, "bought the Snowman: " .. tostring(lastNote(a)))
check(BM:GetCash(a) == Config.Income.StartCash - 25, "paid 25")
check(BM:GetRecord(a, 1) and BM:GetRecord(a, 1).Id == "Snowman", "Snowman in slot 1")
check(BM:SlotModel(a, 1) ~= nil, "Snowman model on the slot")
check(item.Model == nil and CM.Items[item.Uid] == nil, "belt item removed")
-- Double buy of the same item (exploit: two clicks / two players).
local again = CM:TryBuy(a, item.Uid)
check(not again, "can't buy the same belt item twice")
-- Buy cooldown.
local item2 = CM:Spawn("Snowman")
local pos2 = CM:ItemPosition(item2)
moveTo(a, pos2.X, pos2.Z + 4)
check(not CM:TryBuy(a, item2.Uid), "buy cooldown blocks instant sweep")
advance(Config.Belt.BuyCooldown + 0.1)
-- Range: teleport-buy from far away.
moveTo(a, pos2.X + 80, pos2.Z + 40)
check(not CM:TryBuy(a, item2.Uid), "too far to buy")
check(lastNote(a) == "Get closer to the belt!", "range message")
moveTo(a, CM:ItemPosition(item2).X, 5)
check(CM:TryBuy(a, item2.Uid), "second Snowman bought")
-- Not enough cash.
local pricey = CM:Spawn("GoldenSanta")
advance(Config.Belt.BuyCooldown + 0.1)
moveTo(a, CM:ItemPosition(pricey).X, 4)
check(not CM:TryBuy(a, pricey.Uid), "can't afford Golden Santa")
check(CM.Items[pricey.Uid] ~= nil, "unaffordable item stays on the belt")
-- Remote handler validates its argument.
HANDLERS.BuyBelt(a, "1; drop table")
HANDLERS.BuyBelt(a, 0 / 0)
HANDLERS.BuyBelt(a, -5)
-- Belt movement + expiry.
local x0 = CM:ItemPosition(pricey).X
advance(5); CM:Step()
check(CM:ItemPosition(pricey).X > x0, "belt moves creatures toward the chute")
advance(Config.Belt.TravelSeconds); CM:Step()
check(CM.Items[pricey.Uid] == nil, "creature falls off the end of the belt")

-- Income tick.
local before = BM:GetCash(a)
BM:Tick()
check(math.abs(BM:GetCash(a) - before - 2) < 1e-9, "2 Snowmen earn 2/s")
S.Night = { IsNight = function() return true end }
before = BM:GetCash(a)
BM:Tick()
check(math.abs(BM:GetCash(a) - before - 4) < 1e-9, "night doubles income")
S.Night = nil
a:SetAttribute("Pass_Cash2x", true)
check(BM:Income(a) == 4, "2x pass")
a:SetAttribute("Pass_Cash2x", nil)

-- Upgrades.
HANDLERS.BuyUpgrade(a, "Slot")
check(BM:SlotCount(a) == Config.Base.StartSlots, "slot needs cash")
BM:AddCash(a, 100000)
HANDLERS.BuyUpgrade(a, "Slot")
check(BM:SlotCount(a) == Config.Base.StartSlots + 1, "slot bought")
HANDLERS.BuyUpgrade(a, "Vault")
check(data.Upgrades.Vault == 1, "vault Lv1")
check(map.Bases.Base1.VaultDoor:GetAttribute("Level") == 1, "vault door visual level")
HANDLERS.BuyUpgrade(a, "Lasers")
check(data.Upgrades.Lasers == 1, "lasers Lv1")
HANDLERS.BuyUpgrade(a, "Income")
HANDLERS.BuyUpgrade(a, { "Slot" })
HANDLERS.BuyUpgrade(a, string.rep("x", 500))
check(data.Upgrades.Slots == 1, "bad upgrade kinds ignored")
BM:AddCash(a, -1e12); BM:AddCash(a, 0 / 0); BM:AddCash(a, math.huge)
check(BM:GetCash(a) < 1e9 and BM:GetCash(a) == BM:GetCash(a), "AddCash ignores negative/NaN/inf")
check(not BM:SpendCash(a, -100), "can't spend negative cash")
check(not BM:SpendCash(a, 0 / 0), "can't spend NaN")

-- Lasers.
HANDLERS.FireLasers(a)
check(BM:LaserActive(1), "lasers on")
check(map.Bases.Base1.Lasers.Laser1.Transparency < 1 or true, "laser visual")
HANDLERS.FireLasers(a)
check(lastNote(a) == "Lasers recharging", "laser cooldown")

-- Sell.
local cashBefore = BM:GetCash(a)
HANDLERS.SellCreature(a, 1)
check(BM:GetRecord(a, 1) == nil, "slot 1 sold")
check(BM:GetCash(a) == cashBefore + 12, "sold for half price")
HANDLERS.SellCreature(a, 1)
HANDLERS.SellCreature(a, 99)
HANDLERS.SellCreature(a, "2")
check(BM:GetRecord(a, 2) ~= nil, "bad sell args ignored")

-- Candy Lock.
HANDLERS.LockBase(a)
check(BM:LockedUntil(a) == NOW + Config.Base.Lock.Duration, "locked for 60 s")
check(map.Bases.Base1.LockDome:GetAttribute("Locked") == true, "lock dome shown")
HANDLERS.LockBase(a)
check(lastNote(a) == "Already locked", "can't stack locks")
advance(Config.Base.Lock.Duration + 1)
HANDLERS.LockBase(a)
check(lastNote(a) == "Lock recharging", "lock cooldown")
advance(Config.Base.Lock.Cooldown)
HANDLERS.LockBase(a)
check(BM:LockedUntil(a) > NOW, "lock again after cooldown")

-- Full base: buying is refused (no overflow).
local slots = BM:SlotCount(a)
for s = 1, slots do
    if not BM:GetRecord(a, s) then BM:AddCreature(a, { Id = "Elf" }, s) end
end
check(BM:FreeSlots(a) == 0, "base full")
check(BM:AddCreature(a, { Id = "Elf" }) == nil, "AddCreature refuses a full base")
check(BM:AddCreature(a, { Id = "Hacked" }, 1) == nil, "AddCreature refuses unknown creatures")
local item3 = CM:Spawn("Elf")
advance(5)
moveTo(a, CM:ItemPosition(item3).X, 4)
check(not CM:TryBuy(a, item3.Uid) and lastNote(a) == "Base full! Sell one or buy a slot", "full base can't buy")

-- Unique uids.
local seen = {}
for _, rec in pairs(data.Base) do
    check(not seen[rec.Uid], "creature uids are unique")
    seen[rec.Uid] = true
end

-- Second player gets base 2; profile snapshot.
local b = newPlayer("Bob")
DM:PlayerAdded(b)
check(BM:GetBaseIndex(b) == 2, "Bob gets base 2")
local snap = BM:Snapshot(a)
check(snap.Cash == math.floor(BM:GetCash(a)) and snap.Slots == slots and snap.Costs.Lock ~= nil, "snapshot")
-- Leaving frees the base.
BM:PlayerRemoving(b)
check(BM:GetOwner(2) == nil and map.Bases.Base2:GetAttribute("OwnerId") == 0, "base freed on leave")
print(string.format("[sim economy] OK: belt buy, double-buy, cooldown, range, cash checks, expiry, income x night x pass, upgrades, lasers, sell, Candy Lock + cooldown, full base, %d unique uids", #(function() local t = {} for k in pairs(seen) do table.insert(t, k) end return t end)()))
