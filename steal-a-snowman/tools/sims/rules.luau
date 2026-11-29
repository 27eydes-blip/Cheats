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
-- (later parts append nursery, night and secret checks here)
finish("rules", "belt, cash, income, selling, upgrades, lock, rate limits, rejoin")
