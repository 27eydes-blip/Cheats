-- run_sim.py data: DataManager on a fake DataStore (retries, session lock,
-- lost-lock saves) + BaseManager's offline payout on join.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local Util = req({ Name = "Util" })
local MapBuilder = req({ Name = "MapBuilder" })
Config.Data.LockMaxWait = 0.02
Config.Data.LockPollSeconds = 0

-- Fake DataStore: deep-copied records, failure injection, call counter.
local DB, FAIL, CALLS = {}, { n = 0 }, { n = 0 }
local fakeStore = {}
function fakeStore:UpdateAsync(key, fn)
    CALLS.n += 1
    if FAIL.n > 0 then FAIL.n -= 1; error("502: DataStore request failed (injected)") end
    local result = fn(Util.DeepCopy(DB[key]))
    if result ~= nil then DB[key] = Util.DeepCopy(result) end
    return Util.DeepCopy(result)
end
local dss = Instance.new("DataStoreService")
dss.__custom = true
rawset(dss, "GetDataStore", function() return fakeStore end)
MockServices.DataStoreService = dss

local DM = req({ Name = "DataManager" })
local BM = req({ Name = "BaseManager" })
local map = MapBuilder:Build()
S.DataManager, S.BaseManager = DM, BM
BM.Now = function() return NOW end
DM:Init(S); BM:Init(S, map)
DM.ProfileLoaded:Connect(function(p, d) BM:ProfileLoaded(p, d) end)

-- 1) New player: default data, lock stamped by this server.
local a = newPlayer("Alice", 5001)
DM:PlayerAdded(a)
check(DM:Persistence(a) == "Saved", "persistence on")
check(DB.Player_5001 and DB.Player_5001.LockJob == "sim-job", "session lock stamped")
local data = DM:Get(a)
BM:AddCreature(a, { Id = "Reindeer" })
BM:AddCreature(a, { Id = "Elf", Mut = "Golden" })
check(DM:Save(a), "autosave ok")
check(DB.Player_5001.Base["1"].Id == "Reindeer", "creatures saved")
-- 2) Retries: two failures, then success.
FAIL.n = 2
check(DM:Save(a), "save retried through 2 failures")
-- 3) Lost lock: another server took the data -> this server must not overwrite.
DB.Player_5001.LockJob = "other-job"
DB.Player_5001.Cash = 777
check(not DM:Save(a), "save skipped when another server owns the data")
check(DB.Player_5001.Cash == 777, "other server's data untouched")
DB.Player_5001.LockJob = "sim-job"
-- 4) Leave: final save releases the lock, LastOnline stamped.
local raw = GameMath.RawIncome(data.Base)
DM:PlayerRemoving(a); BM:PlayerRemoving(a)
check(DB.Player_5001.LockJob == nil, "lock released on leave")
check(DB.Player_5001.LastOnline > 0, "LastOnline saved")

-- 5) Rejoin 2 hours later (server time): offline payout at half rate.
DB.Player_5001.LastOnline = NOW - 2 * 3600
local cashSaved = DB.Player_5001.Cash
MockFired = {}
local a2 = newPlayer("Alice", 5001)
DM:PlayerAdded(a2)
local expected = math.floor(raw * Config.Income.Offline.Rate * 7200)
check(math.abs(BM:GetCash(a2) - (cashSaved + expected)) < 1e-6, string.format("offline payout %d (got %d)", expected, BM:GetCash(a2) - cashSaved))
local fx = fired("Effect", a2)
check(#fx == 1 and fx[1].Args[1] == "OfflinePayout" and fx[1].Args[2].Cash == expected, "offline payout popup")
check(BM:SlotModel(a2, 1) and BM:SlotModel(a2, 2), "creatures re-placed on join")
DM:PlayerRemoving(a2); BM:PlayerRemoving(a2)

-- 6) A week away: capped.
DB.Player_5001.LastOnline = NOW - 7 * 86400
cashSaved = DB.Player_5001.Cash
local a3 = newPlayer("Alice", 5001)
DM:PlayerAdded(a3)
local capped = math.floor(raw * Config.Income.Offline.Rate * Config.Income.Offline.CapSeconds)
check(math.abs(BM:GetCash(a3) - cashSaved - capped) < 1e-6, "offline payout capped")
DM:PlayerRemoving(a3); BM:PlayerRemoving(a3)

-- 7) Clock skew: LastOnline in the future pays nothing.
DB.Player_5001.LastOnline = NOW + 9999
cashSaved = DB.Player_5001.Cash
local a4 = newPlayer("Alice", 5001)
DM:PlayerAdded(a4)
check(BM:GetCash(a4) == cashSaved, "future LastOnline pays nothing")
DM:PlayerRemoving(a4); BM:PlayerRemoving(a4)

-- 8) Session lock held by a live server: we wait (poll) then take over.
DB.Player_5001.LockJob = "other-job"
DB.Player_5001.LockTime = os.time()
CALLS.n = 0
local a5 = newPlayer("Alice", 5001)
DM:PlayerAdded(a5)
check(CALLS.n >= 2, "polled the session lock before taking over (" .. CALLS.n .. " calls)")
check(DB.Player_5001.LockJob == "sim-job", "lock taken over after LockMaxWait")
DM:PlayerRemoving(a5); BM:PlayerRemoving(a5)

-- 9) A stale lock (crashed server) is taken over at once.
DB.Player_5001.LockJob = "crashed-job"
DB.Player_5001.LockTime = os.time() - Config.Data.LockTimeout - 5
CALLS.n = 0
local a6 = newPlayer("Alice", 5001)
DM:PlayerAdded(a6)
check(CALLS.n == 1 and DB.Player_5001.LockJob == "sim-job", "stale lock taken over immediately")
DM:PlayerRemoving(a6); BM:PlayerRemoving(a6)

-- 10) DataStore outage: load fails -> Broken (never saved, can't be robbed / rob).
FAIL.n = 100
local b = newPlayer("Bob", 6001)
DM:PlayerAdded(b)
FAIL.n = 0
check(DM:Persistence(b) == "Broken", "outage = Broken persistence")
check(not DM:SaveNow(b), "Broken profiles never save")
check(DB.Player_6001 == nil, "nothing written for Bob")

-- 11) Bad saved data is cleaned on load (slot over cap, unknown creature).
DB.Player_7001 = Util.DeepCopy(DM.DEFAULT_DATA)
DB.Player_7001.Base = { ["1"] = { Id = "Snowman", Uid = 1 }, ["2"] = { Id = "NotReal", Uid = 2 }, ["99"] = { Id = "Yeti", Uid = 3 }, x = { Id = "Elf" } }
local c = newPlayer("Cara", 7001)
DM:PlayerAdded(c)
local cd = DM:Get(c)
check(cd.Base["1"] and not cd.Base["2"] and not cd.Base["99"] and not cd.Base.x, "invalid saved creatures dropped")
print("[sim data] OK: save + retries, lost-lock save skipped, lock released on leave, offline payout (2 h, capped week, clock skew), lock polling + takeover, stale lock, outage = Broken, bad data cleaned")
