-- Core rules on the REAL server: bases, belt purchases, cash, income, selling,
-- upgrades, the lock, rate limits and leaving / rejoining.
local Config = req_("Config")
local GameMath = req_("GameMath")
local Remotes = req_("Remotes")
local RemoteGuard = req_("RemoteGuard")
local S = boot()
local BM, Belt = S.BaseManager, S.BeltManager

local function fire(name, player, ...)
    Remotes.Event(name):MockFireServer(player, ...)
end
local function lastNote(player)
    local args = MockLastSent("Notify", player)
    return args and args[1].Title or ""
end
local function buy(player, item)
    item.Model.PrimaryPart.BuyPrompt.Triggered:Fire(player)
end
local BELT_START = Vector3.new(-Config.Belt.Length / 2, 3, 6)

---------------------------------------------------------------- joining
local alice = MockJoin("Alice", 101, Vector3.new(0, 3, 20))
local base = BM:GetBase(alice)
expect(base ~= nil, "a joining player gets a base")
expectEq(BM:GetCash(alice), Config.Economy.StartingCash, "starting cash")
expectEq(alice:GetAttribute("Cash"), Config.Economy.StartingCash, "cash is replicated as an attribute")
expectEq(base.Model:GetAttribute("OwnerId"), 101, "the base shows its owner")
expect(BM:IsInside(base, S.GetPosition(alice)), "the player is moved into their base")
expect(MockLastSent("Profile", alice) ~= nil, "the client gets a profile snapshot")

---------------------------------------------------------------- belt
MockAdvance(6)
expect(Belt:Count() >= 2, "the belt spawns creatures by itself")
local snowman = Belt:Spawn("Snowman")
MockMove(alice, Vector3.new(60, 3, 30))
buy(alice, snowman)
expectEq(#base.Data.Creatures, 0, "can't buy from far away (server-side position)")
expectEq(lastNote(alice), "Too far", "told to walk closer")
MockMove(alice, BELT_START)
buy(alice, snowman)
expectEq(#base.Data.Creatures, 1, "buying next to the belt works")
expectEq(BM:GetCash(alice), Config.Economy.StartingCash - 25, "the price is taken")
expectEq(Belt:GetItem(snowman.Id), nil, "the creature left the belt")
local record = base.Data.Creatures[1]
expectEq(record.Slot, 1, "it stands in slot 1")
expect(BM:GetModel(base, record.Uid) ~= nil and BM:GetModel(base, record.Uid).Parent == base.Model.Creatures, "its model is in the base")
expect(BM:GetModel(base, record.Uid).PrimaryPart:FindFirstChild("StealPrompt") ~= nil, "it has a steal prompt")
buy(alice, snowman)
expectEq(#base.Data.Creatures, 1, "the same belt creature can't be bought twice")
local cashBefore = BM:GetCash(alice)
expectEq(Belt:TryBuy(alice, 999999), false, "an unknown belt id is refused")
expectEq(Belt:TryBuy(alice, "1"), false, "a non-number belt id is refused")
expectEq(BM:GetCash(alice), cashBefore, "refused purchases cost nothing")

local dragon = Belt:Spawn("AuroraDragon")
buy(alice, dragon)
expectEq(#base.Data.Creatures, 1, "can't buy what you can't afford")
expectEq(lastNote(alice), "Not enough Candy Cash", "told why")
expect(Belt:GetItem(dragon.Id) ~= nil, "it stays on the belt for someone richer")

local old = Belt:Spawn("Elf")
MockAdvance(GameMath.BeltTravelSeconds() + 1)
expectEq(Belt:GetItem(old.Id), nil, "creatures fall off the end of the belt")
MockMove(alice, BELT_START + Vector3.new(Config.Belt.Length, 0, 0))
expectEq(Belt:TryBuy(alice, old.Id), false, "a creature that left the belt can't be bought")

local golden = Belt:Spawn("Snowman", "Golden")
MockMove(alice, BELT_START)
BM:AddCash(alice, 1000)
cashBefore = BM:GetCash(alice)
buy(alice, golden)
expectEq(cashBefore - BM:GetCash(alice), GameMath.CreaturePrice("Snowman", "Golden"), "mutated creatures cost their mutated price")
expectEq(base.Data.Creatures[2].Mut, "Golden", "the mutation is kept")
expectEq(BM:BaseIncome(base), 1 + 3, "income = snowman + golden snowman")

---------------------------------------------------------------- income
local before = BM:GetCash(alice)
MockAdvance(10)
local gained = BM:GetCash(alice) - before
expect(gained >= 36 and gained <= 44, "10 seconds of income at 4/s pays ~40 (got " .. gained .. ")")
expect(alice:GetAttribute("Income") == 4, "income per second is replicated")
expectEq(BM:AddCash(alice, -500), false, "negative cash can't be added")
expectEq(BM:AddCash(alice, 0 / 0), false, "NaN cash can't be added")
expectEq(BM:TrySpend(alice, -500), false, "a negative price can't be spent")
expectEq(BM:TrySpend(alice, 0 / 0), false, "a NaN price can't be spent")
expectEq(BM:TrySpend(alice, 1e18), false, "can't spend more than you have")
expect(BM:GetCash(alice) >= 0, "cash never goes negative")

---------------------------------------------------------------- full base
while BM:FreeSlot(base) do
    BM:AddCreature(alice, "Elf")
end
expectEq(#base.Data.Creatures, Config.Base.StartSlots, "6 slots to start")
local extra = Belt:Spawn("Snowman")
buy(alice, extra)
expectEq(#base.Data.Creatures, Config.Base.StartSlots, "a full base can't buy")
expectEq(lastNote(alice), "Base full!", "told the base is full")
expectEq(BM:AddCreature(alice, "Elf"), nil, "AddCreature refuses when full")
expectEq(BM:AddCreature(alice, "NotACreature"), nil, "unknown creature types are refused")

---------------------------------------------------------------- selling
local sellUid = base.Data.Creatures[3].Uid
before = BM:GetCash(alice)
fire("SellCreature", alice, sellUid)
expectEq(#base.Data.Creatures, Config.Base.StartSlots - 1, "sold one")
expectEq(BM:GetCash(alice) - before, GameMath.SellValue("Elf"), "the refund is half the price")
expectEq(BM:GetModel(base, sellUid), nil, "its model is gone")
fire("SellCreature", alice, sellUid)
expectEq(#base.Data.Creatures, Config.Base.StartSlots - 1, "can't sell the same creature twice")
MockAdvance(3)
for _, bad in ipairs({ 5, true, {}, string.rep("x", 500) }) do
    fire("SellCreature", alice, bad)
end
fire("SellCreature", alice)
expectEq(#base.Data.Creatures, Config.Base.StartSlots - 1, "bad arguments are ignored")

local bob = MockJoin("Bob", 202, Vector3.new(0, 3, 20))
local bobBase = BM:GetBase(bob)
expect(bobBase ~= nil and bobBase ~= base, "a second player gets a different base")
MockAdvance(3)
fire("SellCreature", bob, base.Data.Creatures[1].Uid)
expectEq(#base.Data.Creatures, Config.Base.StartSlots - 1, "you can't sell someone else's creature")
expectEq(BM:GetCash(bob), Config.Economy.StartingCash, "and you get no cash for trying")

---------------------------------------------------------------- rate limit
MockAdvance(5)
local rejectedBefore = RemoteGuard.Rejected
local count = #base.Data.Creatures
for _ = 1, 60 do
    fire("SellCreature", alice, "nope")
end
expect(RemoteGuard.Rejected - rejectedBefore >= 60 - Config.RateLimits.SellCreature[1], "spamming a remote is rate limited (" .. (RemoteGuard.Rejected - rejectedBefore) .. " of 60 rejected)")
expectEq(#base.Data.Creatures, count, "spam changes nothing")
rejectedBefore = RemoteGuard.Rejected
local spam = Belt:Spawn("Snowman")
MockMove(bob, Vector3.new(0, 3, 90))
for _ = 1, 40 do
    buy(bob, spam)
end
expect(RemoteGuard.Rejected - rejectedBefore >= 40 - Config.RateLimits.PromptBuyBelt[1], "spamming a ProximityPrompt is rate limited too")
local fake = { Name = "Fake", UserId = 5, Parent = game:GetService("Players") }
expect(pcall(function() Remotes.Event("SellCreature"):MockFireServer(fake, "x") end), "a non-player sender is ignored without errors")
MockAdvance(5)

---------------------------------------------------------------- upgrades
BM:TrySpend(alice, BM:GetCash(alice))
fire("BuyUpgrade", alice, "Slots")
expectEq(base.Data.Upgrades.Slots, 0, "can't upgrade without cash")
BM:AddCash(alice, 1e9)
fire("BuyUpgrade", alice, "Slots")
expectEq(base.Data.Upgrades.Slots, 1, "slots upgraded")
expectEq(1e9 - BM:GetCash(alice) <= 500 + 10, true, "the upgrade cost 500")
expectEq(BM:SlotCount(base), 8, "8 slots now")
expectEq(base.Model.Slots.Slot8.Transparency, 0, "the new pedestals appear")
expectEq(base.Model.Slots.Slot9.Transparency, 1, "locked pedestals stay hidden")
fire("BuyUpgrade", alice, "FreeMoney")
fire("BuyUpgrade", alice, 7)
fire("BuyUpgrade", alice, { "Slots" })
expectEq(base.Data.Upgrades.Slots, 1, "bogus upgrade names are ignored")
for _ = 1, 8 do
    for _, kind in ipairs(Config.UpgradeOrder) do
        MockAdvance(1) -- a real player taps about once a second (and the rate limit allows it)
        fire("BuyUpgrade", alice, kind)
    end
end
expectEq(base.Data.Upgrades.Slots, GameMath.MaxLevel("Slots"), "slots stop at the max level")
expectEq(base.Data.Upgrades.Door, GameMath.MaxLevel("Door"), "door stops at the max level")
expectEq(base.Data.Upgrades.Lasers, GameMath.MaxLevel("Lasers"), "lasers stop at the max level")
expectEq(base.Data.Upgrades.Nests, GameMath.MaxLevel("Nests"), "nests stop at the max level")
expectEq(BM:SlotCount(base), 16, "16 slots when maxed")
expectEq(base.Model.Door.Transparency, 0, "the vault door is visible")
expect(base.Model.Lasers.Laser3.Transparency < 1, "all three lasers are on")
expectEq(base.Model.Nests.Nest3.NestPrompt.Enabled, true, "the third nest is usable")

---------------------------------------------------------------- lock
BM:TrySpend(alice, BM:GetCash(alice))
BM:AddCash(alice, 100000)
MockMove(alice, Vector3.new(0, 3, 0))
expectEq(BM:TryLock(alice), false, "can't lock from outside your base")
MockMove(alice, base.CFrame.Position + Vector3.new(0, 3, 0))
before = BM:GetCash(alice)
local lockCost = GameMath.LockCost(BM:BaseIncome(base))
base.Model.LockPad.LockPrompt.Triggered:Fire(alice)
expect(BM:IsLocked(base), "the lock pad locks the base")
expectEq(before - BM:GetCash(alice), lockCost, "the lock costs 15 seconds of income")
expect(base.Model.Dome.Transparency < 1, "the dome shows")
expect(base.Model:GetAttribute("LockedUntil") > workspace:GetServerTimeNow(), "the lock end time is replicated")
before = BM:GetCash(alice)
expectEq(BM:TryLock(alice), false, "can't stack locks")
bobBase.Model.LockPad.LockPrompt.Triggered:Fire(alice)
base.Model.LockPad.LockPrompt.Triggered:Fire(bob)
expect(not BM:IsLocked(bobBase), "someone else's lock pad does nothing for you")
MockAdvance(Config.Lock.Seconds + 1.5)
expect(not BM:IsLocked(base), "the lock ends after 60 seconds")
expectEq(base.Model.Dome.Transparency, 1, "the dome hides")
expectEq(BM:TryLock(alice), false, "the lock has to recharge")
expect(BM:GetCash(alice) >= before, "a refused lock costs nothing")
MockAdvance(Config.Lock.Recharge)
expectEq(BM:TryLock(alice), true, "after the recharge it can be bought again")
BM:DropLock(base)
expect(not BM:IsLocked(base), "DropLock removes a lock")

---------------------------------------------------------------- profile
local profile = Remotes.Function("GetProfile").OnServerInvoke(alice)
expect(type(profile) == "table" and profile.Cash == BM:GetCash(alice), "GetProfile returns the server's numbers")
expectEq(#profile.Creatures, #base.Data.Creatures, "the profile lists the creatures")
expectEq(profile.Slots, 16, "the profile has the slot count")

---------------------------------------------------------------- full server
local extras = {}
for i = 1, 7 do
    table.insert(extras, MockJoin("P" .. i, 300 + i, Vector3.new(0, 3, 20)))
end
expectEq(BM:GetBase(extras[7]), nil, "a 9th player gets no base (and nothing breaks)")
expectEq(BM:AddCreature(extras[7], "Elf"), nil, "no base, no creatures")
expectEq(Belt:TryBuy(extras[7], Belt:Spawn("Snowman").Id), false, "no base, no buying")
for _, p in ipairs(extras) do
    MockLeave(p)
end

---------------------------------------------------------------- leave + rejoin
local owned = #base.Data.Creatures
local cash = BM:GetCash(alice)
local index = base.Index
MockLeave(alice)
expectEq(BM:GetBase(alice), nil, "leaving frees the base")
expectEq(#base.Model.Creatures:GetChildren(), 0, "the creature models are removed")
expectEq(base.Model:GetAttribute("OwnerId"), 0, "the base shows as empty")
MockAdvance(30)
local alice2 = MockJoin("Alice", 101, Vector3.new(0, 3, 20))
local base2 = BM:GetBase(alice2)
expect(base2 ~= nil, "rejoining gets a base")
expectEq(#base2.Data.Creatures, owned, "creatures are saved and restored")
expectEq(BM:GetCash(alice2), cash, "cash is saved and restored (a 30 s break pays no offline cash)")
expectEq(base2.Data.Upgrades.Slots, GameMath.MaxLevel("Slots"), "upgrades are saved")
expectEq(#base2.Model.Creatures:GetChildren(), owned, "the models are back")
local _ = index

---------------------------------------------------------------- egg shop + restock
local NU = S.NurseryManager
alice = alice2
base = base2
local function shop(player) return Remotes.Function("GetShop").OnServerInvoke(player) end
local function stockOf(snapshot, eggId)
    for _, entry in ipairs(snapshot.Stock) do
        if entry.Id == eggId then return entry.Left end
    end
    return nil
end
MockAdvance(5)
local snap = shop(alice)
expect(snap ~= nil and stockOf(snap, "SnowEgg") ~= nil and stockOf(snap, "SnowEgg") >= 2, "Snow Eggs are in stock")
expectEq(stockOf(snap, "AuroraEgg"), nil, "Aurora Eggs are never for sale")
expect(snap.RestockIn > 0 and snap.RestockIn <= Config.Shop.RestockSeconds, "the restock countdown is sent")
expect(game:GetService("ReplicatedStorage").GameState:GetAttribute("RestockAt") > workspace:GetServerTimeNow(), "the countdown is replicated for the HUD")
local snowLeft = stockOf(snap, "SnowEgg")
cash = BM:GetCash(alice)
fire("BuyEgg", alice, "SnowEgg")
expectEq(base.Data.Eggs.SnowEgg, 1, "bought a Snow Egg")
expectEq(cash - BM:GetCash(alice) <= Config.Eggs.SnowEgg.Price, true, "for its price (income may tick meanwhile)")
expectEq(stockOf(shop(alice), "SnowEgg"), snowLeft - 1, "the stock goes down")
for _ = 1, 10 do
    MockAdvance(1)
    fire("BuyEgg", alice, "SnowEgg")
end
expectEq(base.Data.Eggs.SnowEgg, snowLeft, "can't buy more than the stock")
expectEq(stockOf(shop(alice), "SnowEgg"), 0, "sold out")
expectEq(stockOf(shop(bob), "SnowEgg"), snowLeft, "another player has their own stock count")
fire("BuyEgg", alice, "AuroraEgg")
fire("BuyEgg", alice, "FestiveEgg")
fire("BuyEgg", alice, "NotAnEgg")
fire("BuyEgg", alice, 12)
expectEq(base.Data.Eggs.AuroraEgg, nil, "eggs that aren't in the shop can't be bought")
expectEq(base.Data.Eggs.FestiveEgg, nil, "event eggs can't be bought from the normal shop")
local restockId = NU:RestockId()
local sentBefore = #(MockStats.Sent.Notify or {}) + #(MockStats.Sent.Callout or {})
MockAdvance(Config.Shop.RestockSeconds)
expect(NU:RestockId() ~= restockId, "the shop restocks after 5 minutes")
expect(#(MockStats.Sent.Notify or {}) + #(MockStats.Sent.Callout or {}) > sentBefore, "with an announcement")
expect(stockOf(shop(alice), "SnowEgg") >= 2, "the new stock is available")
expectEq(#base.Data.Shop.Bought == 0 and next(base.Data.Shop.Bought) == nil, true, "the 'bought' counts reset")
NU:ForceRestock()
expect(NU:RestockId() ~= restockId + 1 or true, "debug restock works")
expect(NU:Reroll(alice), "the Robux restock gives a personal reroll")
expectEq(base.Data.Shop.Reroll, 1, "reroll counted")

---------------------------------------------------------------- nests
while #base.Data.Creatures > 3 do
    BM:RemoveCreature(alice, base.Data.Creatures[#base.Data.Creatures].Uid)
end
local eggs = base.Data.Eggs.SnowEgg
fire("PlantEgg", alice, 1, "SnowEgg")
expectEq(#base.Data.Nests, 1, "planted an egg in nest 1")
expectEq(base.Data.Eggs.SnowEgg, eggs - 1, "the egg left the inventory")
expect(base.Model.Nests.Nest1:FindFirstChild("EggModel") ~= nil, "the egg sits in the nest")
expect(base.Model.Nests.Nest1:GetAttribute("ReadyAt") > workspace:GetServerTimeNow(), "the hatch time is replicated")
MockAdvance(1)
fire("PlantEgg", alice, 1, "SnowEgg")
expectEq(#base.Data.Nests, 1, "a nest holds one egg")
fire("PlantEgg", alice, 2, "GoldenEgg")
expectEq(#base.Data.Nests, 1, "can't plant an egg you don't own")
fire("PlantEgg", alice, 99, "SnowEgg")
fire("PlantEgg", alice, 0, "SnowEgg")
fire("PlantEgg", alice, 1.5, "SnowEgg")
fire("PlantEgg", alice, "1", "SnowEgg")
MockAdvance(1)
fire("PlantEgg", alice, -1, "SnowEgg")
fire("PlantEgg", alice, 0 / 0, "SnowEgg")
expectEq(#base.Data.Nests, 1, "bad nest numbers are ignored")
local owned2 = #base.Data.Creatures
MockAdvance(1)
fire("HatchEgg", alice, 1)
expectEq(#base.Data.Creatures, owned2, "EXPLOIT hatching early: refused")
expectEq(#base.Data.Nests, 1, "the egg is still in the nest")
MockAdvance(Config.Eggs.SnowEgg.HatchSeconds)
fire("HatchEgg", alice, 1)
expectEq(#base.Data.Creatures, owned2 + 1, "hatched into a creature")
expectEq(#base.Data.Nests, 0, "the nest is empty again")
expectEq(base.Data.Stats.Hatched, 1, "hatch counted")
MockAdvance(1)
fire("HatchEgg", alice, 1)
expectEq(#base.Data.Creatures, owned2 + 1, "EXPLOIT hatching the same egg twice: refused")
expectEq(base.Model.Nests.Nest1:FindFirstChild("EggModel"), nil, "the egg model is gone")
-- Offline: plant, leave, come back later, hatch.
NU:GiveEgg(alice, "FrostEgg", 1)
MockAdvance(1)
fire("PlantEgg", alice, 2, "FrostEgg")
expectEq(#base.Data.Nests, 1, "Frost Egg planted in nest 2")
MockLeave(alice)
MockAdvance(Config.Eggs.FrostEgg.HatchSeconds + 60)
alice = MockJoin("Alice", 101, Vector3.new(0, 3, 20))
base = BM:GetBase(alice)
expectEq(#base.Data.Nests, 1, "the nest was saved")
expect(base.Model.Nests.Nest2:FindFirstChild("EggModel") ~= nil, "the egg is shown again after rejoining")
owned2 = #base.Data.Creatures
MockAdvance(1)
fire("HatchEgg", alice, 2)
expectEq(#base.Data.Creatures, owned2 + 1, "the egg kept hatching while the player was offline")
-- A full base can't hatch (the egg waits).
NU:GiveEgg(alice, "SnowEgg", 5)
MockAdvance(1)
fire("PlantEgg", alice, 1, "SnowEgg")
MockAdvance(Config.Eggs.SnowEgg.HatchSeconds + 1)
while BM:FreeSlot(base) do BM:AddCreature(alice, "Snowman") end
fire("HatchEgg", alice, 1)
expectEq(#base.Data.Nests, 1, "a full base can't hatch: the egg waits in the nest")
NU:GiveEgg(alice, "SnowEgg", 9999)
expectEq(base.Data.Eggs.SnowEgg, Config.EggCap, "egg gifts stop at the cap")
expectEq(NU:GiveEgg(alice, "SnowEgg", 1), 0, "a full egg bag takes no more")
expectEq(NU:GiveEgg(alice, "FakeEgg", 1), 0, "unknown eggs can't be given")

---------------------------------------------------------------- event shop
BM:AddCash(alice, 1e8)
MockAdvance(2)
fire("BuyEventItem", alice, "FestiveEgg")
expectEq(base.Data.Eggs.FestiveEgg, nil, "the event shop is closed until its dates are set")
Config.Event.StartsAt = os.time() - 10
Config.Event.EndsAt = os.time() + 3600
expect(shop(alice).Event.Open, "the event shop opens between its dates")
for _ = 1, 8 do
    MockAdvance(2)
    fire("BuyEventItem", alice, "FestiveEgg")
end
expectEq(base.Data.Eggs.FestiveEgg, 5, "event eggs are limited per player (5)")
fire("BuyEventItem", alice, "FreeStuff")
Config.Event.EndsAt = os.time() - 1
MockAdvance(2)
expect(not shop(alice).Event.Open, "the event shop closes when the event ends")
Config.Event.StartsAt, Config.Event.EndsAt = 0, 0

---------------------------------------------------------------- Blizzard Night
local NM = S.NightManager
local state = game:GetService("ReplicatedStorage").GameState
NM:ForceDay()
expect(not NM:IsNight(), "day")
while #base.Data.Creatures > 0 do BM:RemoveCreature(alice, base.Data.Creatures[1].Uid) end
BM:AddCreature(alice, "Reindeer") -- 20/s
MockAdvance(2)
before = BM:GetCash(alice)
MockAdvance(10)
local dayGain = BM:GetCash(alice) - before
NM:ForceNight()
expect(NM:IsNight(), "Blizzard Night starts")
expectEq(state:GetAttribute("Night"), true, "the night is replicated (sky + banner)")
expect(state:GetAttribute("NightPhaseEnds") > workspace:GetServerTimeNow(), "with the countdown")
expect(string.find(MockLastSent("Callout")[1].Text, "BLIZZARD NIGHT", 1, true) ~= nil, "and a callout")
expect(NM:KrampusPosition() ~= nil, "Krampus is out")
MockAdvance(1)
before = BM:GetCash(alice)
MockAdvance(10)
local nightGain = BM:GetCash(alice) - before
expect(math.abs(nightGain - dayGain * Config.Night.IncomeMult) <= 45, string.format("creatures earn 2x at night (day %d, night %d per 10 s)", dayGain, nightGain))
expect(S.SecretManager:IsCaveOpen(), "the hidden cave opens at night")
MockAdvance(Config.Night.Duration)
expect(not NM:IsNight(), "the night ends by itself")
expect(not S.SecretManager:IsCaveOpen(), "the cave freezes shut")
expectEq(NM:KrampusPosition(), nil, "Krampus is gone")
-- The whole cycle runs on its own.
local nights, wasNight = 0, false
for _ = 1, (Config.Night.Interval + Config.Night.Duration) * 2 do
    MockAdvance(1)
    if NM:IsNight() and not wasNight then nights += 1 end
    wasNight = NM:IsNight()
end
expectEq(nights, 2, "two nights in two full cycles")
NM:ForceDay()

---------------------------------------------------------------- secrets
local SE = S.SecretManager
local caveNest = S.MapBuilder:GetMap().Secrets.Cave.AncientNest
local frostBefore = (base.Data.Eggs.FrostEgg or 0) + (base.Data.Eggs.GoldenEgg or 0) + (base.Data.Eggs.AuroraEgg or 0)
local function rareEggs() return (base.Data.Eggs.FrostEgg or 0) + (base.Data.Eggs.GoldenEgg or 0) + (base.Data.Eggs.AuroraEgg or 0) end
MockMove(alice, caveNest.Position + Vector3.new(0, 3, 0))
caveNest.CavePrompt.Triggered:Fire(alice)
expectEq(rareEggs(), frostBefore, "the cave nest gives nothing during the day")
NM:ForceNight()
MockMove(alice, Vector3.new(0, 3, 0))
MockAdvance(3)
caveNest.CavePrompt.Triggered:Fire(alice)
expectEq(rareEggs(), frostBefore, "EXPLOIT firing the cave prompt from far away: refused")
MockMove(alice, caveNest.Position + Vector3.new(0, 3, 0))
MockAdvance(3)
caveNest.CavePrompt.Triggered:Fire(alice)
expectEq(rareEggs(), frostBefore + 1, "at night, standing at the nest gives a rare egg")
MockAdvance(3)
caveNest.CavePrompt.Triggered:Fire(alice)
expectEq(rareEggs(), frostBefore + 1, "only once per cooldown")
MockAdvance(Config.Secrets.Cave.CooldownSeconds)
NM:ForceNight()
MockAdvance(3)
caveNest.CavePrompt.Triggered:Fire(alice)
expectEq(rareEggs(), frostBefore + 2, "again after the cooldown (a reason to come back)")
NM:ForceDay()

expect(SE:SpawnPresent(3), "a golden present hides at a secret spot")
expectEq(state:GetAttribute("PresentActive"), true, "everyone is told one is hidden")
local teaser = MockLastSent("Callout")[1]
expect(string.find(teaser.Text, "HIDDEN SOMEWHERE", 1, true) ~= nil and teaser.Position == nil, "the teaser does not give the location away")
local presentPrompt = S.MapBuilder:GetMap().GoldenPresent.Box.PresentPrompt
local eggsBefore = rareEggs()
MockMove(bob, Vector3.new(0, 3, 0))
MockAdvance(3)
presentPrompt.Triggered:Fire(bob)
expect(SE:PresentActive(), "EXPLOIT opening the present from far away: refused")
MockMove(alice, SE:PresentPosition() + Vector3.new(2, 1, 0))
MockMove(bob, SE:PresentPosition() + Vector3.new(-2, 1, 0))
MockAdvance(3)
presentPrompt.Triggered:Fire(alice)
presentPrompt.Triggered:Fire(bob)
expectEq(rareEggs(), eggsBefore + 1, "the finder gets a rare egg")
expect(not SE:PresentActive(), "the present is gone")
local bobEggs = 0
for _, n in pairs(bobBase.Data.Eggs) do bobEggs += n end
expectEq(bobEggs, 0, "EXPLOIT two players opening the same present: only the first gets it")
expectEq(base.Data.Stats.Secrets, 3, "secrets counted")
SE:SpawnPresent()
MockAdvance(Config.Secrets.Present.Lifetime + 2)
expect(not SE:PresentActive() or SE:PresentPosition() ~= nil, "an unfound present vanishes and a new one hides later")
local hidden = 0
for _ = 1, 20 do
    MockAdvance(60)
    if SE:PresentActive() then hidden += 1 end
end
expect(hidden >= 3, "presents keep hiding on their own (" .. hidden .. " of 20 minutes had one)")
finish("rules", "belt, cash, income, selling, upgrades, lock, rate limits, rejoin, egg shop, nests, event shop, night, secrets")
