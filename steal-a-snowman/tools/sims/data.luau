-- DataManager on the REAL server: DataStore retries, the session lock,
-- offline earnings (server time, capped, paid once), outages and bad saves.
local Config = req_("Config")
local GameMath = req_("GameMath")
local S = boot()
local BM, DM = S.BaseManager, S.DataManager
local STORE = Config.Data.StoreName
local function saved(userId)
    local store = MockData.Stores[STORE]
    return store and store["Player_" .. userId]
end
local function lastPanel(player)
    local args = MockLastSent("OpenPanel", player)
    return args and args[1], args and args[2]
end

---------------------------------------------------------------- basics
local alice = MockJoin("Alice", 101)
expect(DM:Get(alice) ~= nil, "the profile loads")
expect(DM:CanSave(alice), "and can be saved")
expectEq(saved(101).LockJob, game.JobId, "the save is locked to this server while the player is here")
BM:AddCreature(alice, "Reindeer") -- 20/s
BM:AddCreature(alice, "Nutcracker") -- 45/s
BM:AddCreature(alice, "Elf", "Golden") -- 6/s
BM:AddCreature(alice, "PenguinElf") -- 9/s
BM:AddCreature(alice, "Reindeer") -- 20/s  => 100/s
expectEq(BM:BaseIncome(BM:GetBase(alice)), 100, "100/s base")
MockAdvance(Config.Data.AutosaveSeconds + 1)
expectEq(#saved(101).Creatures, 5, "autosave writes the creatures")
local cash = BM:GetCash(alice)
MockLeave(alice)
expectEq(saved(101).LockJob, nil, "leaving releases the session lock")
expectEq(saved(101).Cash, cash, "the final save has the cash")
expect(saved(101).LastSeen == os.time(), "LastSeen is stamped with server time")

---------------------------------------------------------------- offline earnings
MockAdvance(600)
alice = MockJoin("Alice", 101)
expectEq(BM:GetCash(alice) - cash, 100 * 600 * Config.Offline.Rate, "10 minutes away pays 10 minutes at half rate")
local panel, info = lastPanel(alice)
expectEq(panel, "Offline", "the 'while you were away' panel opens")
expectEq(info and info.Cash, 30000, "with the amount")
expectEq((DM:TakeOfflinePayout(alice)), 0, "offline cash can only be claimed once per visit")
cash = BM:GetCash(alice)
MockLeave(alice)

MockAdvance(30)
alice = MockJoin("Alice", 101)
expectEq(BM:GetCash(alice), cash, "a 30 second rejoin pays nothing (no rejoin farming)")
MockLeave(alice)

MockAdvance(9 * 3600)
alice = MockJoin("Alice", 101)
expectEq(BM:GetCash(alice) - cash, 100 * Config.Offline.CapSeconds * Config.Offline.Rate, "9 hours away pays only the 2 hour cap")
panel, info = lastPanel(alice)
expectEq(info and info.Capped, true, "the panel says it was capped")
cash = BM:GetCash(alice)
-- Rejoin spam right after: nothing more.
for _ = 1, 5 do
    MockLeave(alice)
    MockAdvance(5)
    alice = MockJoin("Alice", 101)
end
expectEq(BM:GetCash(alice), cash, "5 quick rejoins after a payout pay nothing")
-- A tampered / broken LastSeen in the save never pays.
MockLeave(alice)
saved(101).LastSeen = os.time() + 999999 -- "from the future"
MockAdvance(600)
alice = MockJoin("Alice", 101)
expectEq(BM:GetCash(alice), cash, "a LastSeen in the future pays nothing")
MockLeave(alice)
saved(101).LastSeen = -50
MockAdvance(600)
alice = MockJoin("Alice", 101)
expectEq(BM:GetCash(alice), cash, "a negative LastSeen pays nothing")
MockLeave(alice)

---------------------------------------------------------------- retries
MockAdvance(600)
cash = saved(101).Cash
MockData.FailNext = 2
local calls = MockData.Calls
alice = MockJoin("Alice", 101)
MockAdvance(10)
expect(DM:Get(alice) ~= nil and DM:CanSave(alice), "two failed DataStore calls are retried and the load succeeds")
expect(MockData.Calls - calls >= 3, "it really retried")
expectEq(#BM:GetBase(alice).Data.Creatures, 5, "with the right data")
MockData.FailNext = 2
expectEq(DM:Save(alice), true, "a save that fails twice is retried and succeeds")
MockLeave(alice)

---------------------------------------------------------------- outage
MockAdvance(600)
local before = GameMath.NetWorth(saved(101).Cash, saved(101).Creatures)
MockData.FailNext = 50
alice = MockJoin("Alice", 101)
MockAdvance(30)
MockData.FailNext = 0
expect(DM:Get(alice) ~= nil, "during an outage the player still gets a (temporary) profile")
expectEq(DM:CanSave(alice), false, "but it is marked as not saveable")
expectEq(BM:GetCash(alice), Config.Economy.StartingCash, "no offline cash is paid on a failed load")
BM:AddCash(alice, 12345)
expectEq(DM:Save(alice), false, "saving is refused")
MockLeave(alice)
expectEq(GameMath.NetWorth(saved(101).Cash, saved(101).Creatures), before, "the real save is untouched by the outage session (no wipe)")
expectEq(#saved(101).Creatures, 5, "all 5 creatures are still in the save")

---------------------------------------------------------------- session lock
-- Another server still holds the save (the player hopped servers fast).
MockAdvance(600)
saved(101).LockJob = "other-server"
saved(101).LockTime = os.time()
alice = MockJoin("Alice", 101)
MockAdvance(8)
expectEq(DM:Get(alice), nil, "while another server holds the lock, the load waits")
expectEq(BM:GetBase(alice), nil, "no base yet (stale data is never used)")
-- The other server finishes its final save: one creature was stolen there.
table.remove(saved(101).Creatures)
saved(101).LockJob = nil
MockAdvance(Config.Data.LockPollSeconds + 1)
expect(DM:Get(alice) ~= nil, "once the lock is released the load finishes")
expectEq(#BM:GetBase(alice).Data.Creatures, 4, "with the other server's final data (the stolen creature is not duplicated)")
expectEq(saved(101).LockJob, game.JobId, "and this server now holds the lock")
-- Another server takes over while the player is here: don't overwrite it.
saved(101).LockJob = "other-server"
BM:AddCash(alice, 777)
local foreignCash = saved(101).Cash
expectEq(DM:Save(alice), false, "a save is skipped when another server owns the lock")
expectEq(saved(101).Cash, foreignCash, "the other server's data is not overwritten")
saved(101).LockJob = game.JobId
MockLeave(alice)

-- A crashed server left a stale lock: it is taken over.
saved(101).LockJob = "crashed-server"
saved(101).LockTime = os.time() - Config.Data.LockTimeout - 1
alice = MockJoin("Alice", 101)
expect(DM:Get(alice) ~= nil, "a stale lock (crashed server) is taken over at once")
MockLeave(alice)

-- A fresh lock that is never released: taken over after LockMaxWait.
saved(101).LockJob = "stuck-server"
saved(101).LockTime = os.time()
alice = MockJoin("Alice", 101)
MockAdvance(Config.Data.LockMaxWait - 10)
expectEq(DM:Get(alice), nil, "still waiting for a stuck lock")
MockAdvance(15)
expect(DM:Get(alice) ~= nil, "after LockMaxWait the lock is taken over")
MockLeave(alice)

-- Leaving while the load is still waiting releases cleanly.
saved(101).LockJob = "other-server"
saved(101).LockTime = os.time()
alice = MockJoin("Alice", 101)
MockAdvance(5)
MockLeave(alice)
MockAdvance(10)
expectEq(DM:Get(alice), nil, "a player who left while loading has no profile")
expectEq(saved(101).LockJob, "other-server", "and the other server's lock is not stolen")
saved(101).LockJob = nil

---------------------------------------------------------------- bad saves
local store = MockData.Stores[STORE]
store.Player_555 = {
    Version = 1, Cash = -999, NextUid = "x", PlaySeconds = 0 / 0,
    Upgrades = { Slots = 99, Door = -3, Lasers = 2.7, Nests = "many" },
    Creatures = {
        { Uid = "a", Type = "GoldenSanta", Slot = 1 },
        { Uid = "a", Type = "GoldenSanta", Slot = 2 }, -- duplicated uid
        { Uid = "b", Type = "Hacked", Slot = 3 },
        { Uid = "c", Type = "Elf", Slot = 1 }, -- slot clash
        { Uid = "d", Type = "Elf", Slot = 400 },
        "garbage",
    },
    Eggs = { SnowEgg = 5000, FakeEgg = 3, FrostEgg = -2 },
    Nests = { { Slot = 1, Egg = "SnowEgg", ReadyAt = 5 }, { Slot = 1, Egg = "SnowEgg", ReadyAt = 5 }, { Slot = 9, Egg = "SnowEgg", ReadyAt = 5 }, { Slot = 2, Egg = "Nope", ReadyAt = 5 } },
    StolenBy = "nobody", Stats = 7, Skin = "FreeRobux", Settings = {},
}
local mallory = MockJoin("Mallory", 555)
local data = DM:Get(mallory)
expect(data ~= nil, "a corrupted save still loads")
expectEq(data.Cash, 0, "negative cash becomes 0")
expectEq(data.Upgrades.Slots, GameMath.MaxLevel("Slots"), "an impossible upgrade level is clamped")
expectEq(data.Upgrades.Door, 0, "a negative level becomes 0")
expectEq(data.Upgrades.Lasers, 2, "a fractional level is floored")
expectEq(data.Upgrades.Nests, 0, "a non-number level becomes 0")
expectEq(#data.Creatures, 1, "duplicated, unknown and misplaced creatures are dropped (1 left)")
expectEq(data.Eggs.SnowEgg, Config.EggCap, "egg counts are capped")
expectEq(data.Eggs.FakeEgg, nil, "unknown eggs are dropped")
expectEq(data.Eggs.FrostEgg, 0, "negative egg counts become 0")
expectEq(#data.Nests, 1, "duplicate / out-of-range / unknown nests are dropped")
expectEq(type(data.StolenBy), "table", "a field of the wrong type is reset")
expectEq(type(data.Stats), "table", "stats are reset to a table")
expectEq(data.Skin, "Default", "an unknown skin becomes the default")
expectEq(data.Settings.Graphics, "Auto", "missing settings are filled in")
expect(data.PlaySeconds == 0, "NaN play time becomes 0")
expect(BM:GetBase(mallory) ~= nil, "and the player gets a base")

---------------------------------------------------------------- shutdown
local carol = MockJoin("Carol", 303)
BM:AddCash(carol, 5000)
MockClose()
expectEq(saved(303).Cash, BM:GetCash(carol), "BindToClose saves everyone")
expectEq(saved(303).LockJob, nil, "and releases their locks")
expectEq(DM:Save(carol), false, "nothing can be saved after the lock was released")

-- WithRetries gives up after its attempts and reports the error.
local tries = 0
local ok, err = DM.WithRetries(function() tries += 1; error("boom", 0) end, 3)
expect(not ok and tries == 3 and err == "boom", "WithRetries stops after its attempts")
finish("data", "retries, session lock, offline payout caps, outage safety, save cleaning, shutdown")
