--[[
	TestHarness  (ModuleScript)
	Location: ServerScriptService > Tests > TestHarness

	Checks the game rules in Shared > GameMath and the numbers in Config:
	income math, offline payout caps, steal rules, restock, mutation odds,
	exploit cases and the economy sim (first 2 minutes + anti-snowball).

	Runs when you press Play in Studio (Config.RunTestsInStudio) and offline
	via tools/run_logic_tests.py (part of tools/check.sh):

		[TestHarness] all 214 checks passed (31 tests)
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local EconomySim = require(script.Parent:WaitForChild("EconomySim", 20))

local TestHarness = {}

local results = { Tests = 0, Checks = 0, Failures = {} }
local currentTest = ""

local function fail(message: string)
	table.insert(results.Failures, currentTest .. ": " .. message)
end
local function check(condition: any, message: string)
	results.Checks += 1
	if not condition then
		fail(message)
	end
end
local function eq(actual: any, expected: any, message: string)
	results.Checks += 1
	if actual ~= expected then
		fail(string.format("%s (expected %s, got %s)", message, tostring(expected), tostring(actual)))
	end
end
local function near(actual: number, expected: number, tolerance: number, message: string)
	results.Checks += 1
	if math.abs(actual - expected) > tolerance then
		fail(string.format("%s (expected ~%s, got %s)", message, tostring(expected), tostring(actual)))
	end
end
local function test(name: string, fn: () -> ())
	currentTest = name
	results.Tests += 1
	local ok, err = pcall(fn)
	if not ok then
		fail("threw an error: " .. tostring(err))
	end
end

-- A valid steal context; each test breaks one rule.
local function stealCtx(overrides)
	local c = {
		Now = 10000,
		ThiefId = 1,
		OwnerId = 2,
		ThiefCarrying = false,
		ThiefFreeSlots = 3,
		ThiefCooldownUntil = 0,
		ThiefJoinedAt = 1000,
		OwnerJoinedAt = 1000,
		Record = { Id = "Reindeer", Uid = 5 },
		SlotBusy = false,
		LockedUntil = 0,
		ShieldUntil = 0,
		Distance = 4,
		ThiefDead = false,
	}
	for k, v in pairs(overrides or {}) do
		c[k] = v
	end
	return c
end

local function runAll()
	----------------------------------------------------------------------
	-- Config sanity
	----------------------------------------------------------------------
	test("Config: creatures are valid and payback grows with rarity", function()
		local lastPayback = 0
		local lastOrder = 0
		for _, def in ipairs(Config.Creatures) do
			local rarity = GameMath.Rarity(def.Rarity)
			check(rarity ~= nil, def.Id .. " has a known rarity")
			check(def.Price > 0 and def.Income > 0, def.Id .. " has price + income")
			if rarity then
				check(rarity.Order >= lastOrder, def.Id .. " listed in rarity order")
				lastOrder = rarity.Order
			end
			local payback = GameMath.Payback(def.Id)
			check(payback >= lastPayback, def.Id .. " payback " .. payback .. "s >= previous " .. lastPayback .. "s")
			lastPayback = payback
		end
		check(GameMath.Payback("Snowman") <= 30, "the first creature pays itself back in 30 s")
	end)

	test("Config: rarer creatures are rarer on the belt", function()
		local byRarity = {}
		for _, def in ipairs(Config.Creatures) do
			local order = GameMath.Rarity(def.Rarity).Order
			byRarity[order] = (byRarity[order] or 0) + def.BeltWeight
		end
		for order = 2, 6 do
			check((byRarity[order] or 0) < (byRarity[order - 1] or 0), "rarity " .. order .. " weight below rarity " .. (order - 1))
		end
		eq(byRarity[7] or 0, 0, "Secret creatures never appear on the belt")
	end)

	test("Config: eggs only hatch real creatures", function()
		for _, egg in ipairs(Config.Eggs) do
			for id, w in pairs(egg.Weights) do
				check(GameMath.Creature(id) ~= nil, egg.Id .. " weight for unknown creature " .. id)
				check(w > 0, egg.Id .. "." .. id .. " weight > 0")
			end
			check(egg.HatchSeconds > 0, egg.Id .. " has a timer")
			if egg.InShop then
				check(Config.Shop.Stock[egg.Id] ~= nil, egg.Id .. " has a stock rule")
			end
		end
		for _, secret in ipairs(Config.Secrets) do
			local egg = GameMath.Egg(secret.Egg)
			check(egg ~= nil and not egg.InShop, secret.Id .. " gives a secret-only egg")
		end
	end)

	test("Config: every remote has a rate limit, every callout a sound slot", function()
		for _, name in ipairs(Remotes.ClientToServer) do
			check(Config.RateLimits[name] ~= nil, name .. " has Config.RateLimits")
		end
		for _, name in ipairs(Remotes.Functions) do
			check(Config.RateLimits[name] ~= nil, name .. " has Config.RateLimits")
		end
		for key, callout in pairs(Config.Callouts) do
			check(Config.Sounds[callout.Sound] ~= nil, "callout " .. key .. " sound " .. tostring(callout.Sound))
		end
		for _, slot in ipairs(Config.MusicSlots) do
			check(Config.Sounds[slot] ~= nil, "music slot " .. slot)
		end
		for _, preset in ipairs({ "Low", "Medium", "High" }) do
			check(Config.Graphics[preset] ~= nil, "graphics preset " .. preset)
		end
	end)

	test("Config: no monetization breaks stealing", function()
		local lock = Config.Monetization.RobuxLock
		check(lock.Cooldown >= lock.Duration * 4, "Robux lock is up at most 20% of the time")
		check(lock.Duration <= 300, "Robux lock is at most 5 minutes")
		for _, skin in ipairs(Config.Monetization.Skins) do
			check(skin.Income == nil and skin.Mult == nil, skin.Id .. " skin is cosmetic only")
		end
		eq(Config.Debug.Enabled, false, "Config.Debug.Enabled is off for publishing")
	end)

	----------------------------------------------------------------------
	-- Income math
	----------------------------------------------------------------------
	test("Income: creatures, mutations and multipliers", function()
		eq(GameMath.CreatureIncome({ Id = "Snowman" }), 1, "Snowman 1/s")
		eq(GameMath.CreatureIncome({ Id = "Reindeer", Mut = "Golden" }), 65 * 5, "Golden Reindeer 5x")
		eq(GameMath.CreatureIncome({ Id = "Reindeer", Mut = "NotAMutation" }), 65, "unknown mutation = 1x")
		eq(GameMath.CreatureIncome({ Id = "NotACreature" }), 0, "unknown creature earns nothing")
		eq(GameMath.CreatureIncome(nil), 0, "nil record earns nothing")
		local base = { { Id = "Snowman" }, { Id = "Elf" }, { Id = "Elf", Mut = "Candy" } }
		eq(GameMath.RawIncome(base), 1 + 2.5 + 5, "raw income sums")
		eq(GameMath.BaseIncome(base, { Night = true }), 17, "night doubles")
		eq(GameMath.BaseIncome(base, { Night = true, Cash2x = true }), 34, "night + 2x pass")
		near(GameMath.IncomeMultiplier({ Friends = 2 }), 1.2, 1e-9, "2 friends = +20%")
		near(GameMath.IncomeMultiplier({ Friends = 50 }), 1.3, 1e-9, "friend bonus capped at 3")
		near(GameMath.IncomeMultiplier({ Friends = -4 }), 1, 1e-9, "negative friends ignored")
		eq(GameMath.IncomeMultiplier(nil), 1, "no context = 1x")
		local keyed = { ["1"] = { Id = "Snowman" }, ["7"] = { Id = "Yeti" } }
		eq(GameMath.RawIncome(keyed), 2601, "income works on slot-keyed maps too")
	end)

	----------------------------------------------------------------------
	-- Offline payout caps
	----------------------------------------------------------------------
	test("Offline: rate, cap, VIP cap, 2x pass", function()
		local now = 1_000_000
		local pay, counted = GameMath.OfflinePayout(10, now - 600, now)
		eq(counted, 600, "10 minutes counted")
		eq(pay, math.floor(10 * Config.Income.Offline.Rate * 600), "half rate")
		local cap = Config.Income.Offline.CapSeconds
		pay, counted = GameMath.OfflinePayout(10, now - cap * 10, now)
		eq(counted, cap, "capped at CapSeconds")
		eq(pay, math.floor(10 * Config.Income.Offline.Rate * cap), "capped payout")
		local _, vipCounted = GameMath.OfflinePayout(10, now - cap * 10, now, { VIP = true })
		eq(vipCounted, Config.Income.Offline.VIPCapSeconds, "VIP cap")
		local pay2x = GameMath.OfflinePayout(10, now - 600, now, { Cash2x = true })
		eq(pay2x, math.floor(10 * Config.Income.Offline.Rate * 600 * 2), "2x pass doubles offline too")
	end)

	test("Offline: exploits and edge cases pay nothing", function()
		local now = 1_000_000
		eq((GameMath.OfflinePayout(10, now + 5000, now)), 0, "lastOnline in the future (clock skew) pays 0")
		eq((GameMath.OfflinePayout(10, now - 10, now)), 0, "a 10 s server hop pays 0")
		eq((GameMath.OfflinePayout(10, nil, now)), 0, "first join pays 0")
		eq((GameMath.OfflinePayout(10, 0, now)), 0, "lastOnline 0 pays 0")
		eq((GameMath.OfflinePayout(10, 0 / 0, now)), 0, "NaN lastOnline pays 0")
		eq((GameMath.OfflinePayout(-50, now - 600, now)), 0, "negative income pays 0")
		local huge = GameMath.OfflinePayout(10, 1, now * 1000)
		check(huge <= 10 * Config.Income.Offline.CapSeconds, "a huge gap is still capped")
	end)

	----------------------------------------------------------------------
	-- Steal rules
	----------------------------------------------------------------------
	test("Steal: a normal steal is allowed", function()
		local ok, reason = GameMath.CanSteal(stealCtx())
		check(ok, "valid steal allowed (" .. tostring(reason) .. ")")
	end)

	test("Steal: every rule blocks", function()
		local cases = {
			{ { ThiefId = 2 }, "own base" },
			{ { Record = false }, "empty slot" },
			{ { Record = { Id = "Hacked" } }, "fake creature id" },
			{ { SlotBusy = true }, "double steal of the same slot" },
			{ { ThiefCarrying = true }, "carry two at once" },
			{ { LockedUntil = 10060 }, "locked base" },
			{ { ShieldUntil = 10005 }, "victim shield after a steal" },
			{ { OwnerJoinedAt = 9990 }, "new player protection" },
			{ { ThiefJoinedAt = 9995 }, "thief just joined" },
			{ { ThiefCooldownUntil = 10002 }, "thief cooldown" },
			{ { ThiefFreeSlots = 0 }, "thief base full" },
			{ { Distance = Config.Steal.GrabRange + 0.5 }, "too far (teleport-grab)" },
			{ { Distance = 0 / 0 }, "NaN distance" },
			{ { Distance = "4" }, "string distance" },
			{ { ThiefDead = true }, "dead thief" },
		}
		for _, case in ipairs(cases) do
			local ok, reason = GameMath.CanSteal(stealCtx(case[1]))
			check(not ok, case[2] .. " must be blocked")
			check(type(reason) == "string", case[2] .. " gives a reason")
		end
		check(not GameMath.CanSteal(nil), "nil context blocked")
		check(not GameMath.CanSteal("steal"), "non-table context blocked")
		check(GameMath.CanSteal(stealCtx({ LockedUntil = 10000 })), "lock that ended exactly now no longer protects")
	end)

	test("Steal: grab time, vault and revenge", function()
		eq(GameMath.GrabSeconds(0), Config.Steal.GrabSeconds, "base grab time")
		near(GameMath.GrabSeconds(2), Config.Steal.GrabSeconds + 2 * Config.Base.Vault.GrabBonus, 1e-9, "vault Lv2")
		near(GameMath.GrabSeconds(2, true), (Config.Steal.GrabSeconds + 2 * Config.Base.Vault.GrabBonus) * Config.Steal.RevengeGrabMult, 1e-9, "revenge halves")
		check(GameMath.GrabSeconds(#Config.Base.Vault.Costs) <= 8, "max vault grab still under 8 s")
	end)

	test("Steal: anti-teleport carry check", function()
		check(GameMath.CarryMoveOk(Config.Steal.CarryWalkSpeed * 0.5, 0.5), "walking is fine")
		check(GameMath.CarryMoveOk(Config.Steal.CarryWalkSpeed * 0.5 + 4, 0.5), "a small knockback is fine")
		check(not GameMath.CarryMoveOk(80, 0.5), "80 studs in 0.5 s is a teleport")
		check(not GameMath.CarryMoveOk(0 / 0, 0.5), "NaN distance rejected")
		check(not GameMath.CarryMoveOk(5, 0 / 0), "NaN dt rejected")
		check(GameMath.InSquare(10, 10, 0, 0, 22), "inside a base")
		check(not GameMath.InSquare(30, 0, 0, 0, 22), "outside a base")
		check(GameMath.InSquare(12, 0, 0, 0, 22, 2), "inside with the delivery pad")
	end)

	test("Steal: tagging", function()
		local ok = GameMath.CanTag({ TaggerId = 1, CarrierId = 2, Distance = 3, Now = 5 })
		check(ok, "close tag works")
		check(not GameMath.CanTag({ TaggerId = 2, CarrierId = 2, Distance = 0, Now = 5 }), "self tag blocked")
		check(not GameMath.CanTag({ TaggerId = 1, CarrierId = 2, Distance = 30, Now = 5 }), "long-range tag blocked")
		check(not GameMath.CanTag({ TaggerId = 1, CarrierId = 2, Distance = 3, Now = 5, TaggerCooldownUntil = 6 }), "tag cooldown")
	end)

	test("Base: lock, slots, upgrade costs", function()
		check(GameMath.CanLock(100, 0, 0), "can lock")
		check(not GameMath.CanLock(100, 150, 0), "already locked")
		check(not GameMath.CanLock(100, 0, 120), "lock recharging")
		eq(GameMath.LockCost(0), Config.Base.Lock.MinCost, "min lock cost")
		eq(GameMath.LockCost(100), 100 * Config.Base.Lock.CostSeconds, "lock costs 20 s of income")
		eq(GameMath.SlotCount(0), Config.Base.StartSlots, "start slots")
		eq(GameMath.SlotCount(999), Config.Base.MaxSlots, "slots capped")
		eq(GameMath.SlotCost(Config.Base.MaxSlots - Config.Base.StartSlots), nil, "no cost at max slots")
		check((GameMath.SlotCost(1) or 0) > (GameMath.SlotCost(0) or 0), "slots get pricier")
		eq(GameMath.UpgradeCost("Vault", 0), Config.Base.Vault.Costs[1], "vault Lv1 cost")
		eq(GameMath.UpgradeCost("Vault", #Config.Base.Vault.Costs), nil, "vault maxed")
		eq(GameMath.UpgradeCost("Income", 0), nil, "unknown upgrade kind")
		eq(GameMath.LaserDuration(0), 0, "no lasers at Lv0")
	end)

	test("Prices: mutation premium and sell value", function()
		eq(GameMath.BeltPrice("Snowman"), 25, "plain price")
		eq(GameMath.BeltPrice("Elf", "Golden"), math.floor(75 * 5 ^ Config.MutationPriceExponent + 0.5), "golden premium")
		check(GameMath.BeltPrice("Elf", "Golden") < 75 * 5, "mutated creatures are a good deal")
		eq(GameMath.BeltPrice("Hacked"), math.huge, "unknown creature can't be bought")
		eq(GameMath.SellValue({ Id = "Snowman" }), 12, "sell = half price")
		eq(GameMath.SellValue(nil), 0, "sell nothing")
		check(GameMath.SellValue({ Id = "Yeti", Mut = "Aurora" }) < GameMath.BeltPrice("Yeti", "Aurora"), "selling loses cash (no buy/sell loop)")
	end)

	----------------------------------------------------------------------
	-- Restock
	----------------------------------------------------------------------
	test("Restock: 5-minute windows, same stock everywhere", function()
		local length = Config.T(Config.Shop.RestockSeconds)
		local idx, left = GameMath.ShopWindow(length * 10 + 1)
		eq(idx, 10, "window index")
		eq(left, length - 1, "seconds left")
		local a = GameMath.RollStock(42)
		local b = GameMath.RollStock(42)
		for id, qty in pairs(a) do
			eq(b[id], qty, "same window, same " .. id .. " stock on every server")
		end
		local differs = false
		for w = 1, 30 do
			local s = GameMath.RollStock(w)
			for id, qty in pairs(s) do
				if qty ~= a[id] then
					differs = true
				end
			end
			check((s.SnowEgg or 0) >= Config.Shop.Stock.SnowEgg.Min, "Snow Eggs always in stock (window " .. w .. ")")
			check(s.GoldenPresentEgg == nil and s.CaveEgg == nil, "secret eggs never in the shop")
		end
		check(differs, "stock rotates between windows")
		local personalDiff = false
		for seed = 1, 10 do
			for id, qty in pairs(GameMath.RollStock(42, seed)) do
				if qty ~= a[id] then
					personalDiff = true
				end
			end
		end
		check(personalDiff, "a Robux restock re-rolls the stock")
	end)

	test("Restock: Aurora Eggs are rare in the shop", function()
		local aurora = 0
		local n = 2000
		for w = 1, n do
			if (GameMath.RollStock(w).AuroraEgg or 0) > 0 then
				aurora += 1
			end
		end
		near(aurora / n, Config.Shop.Stock.AuroraEgg.Chance, 0.05, "Aurora stock chance")
	end)

	----------------------------------------------------------------------
	-- Mutation odds
	----------------------------------------------------------------------
	test("Mutations: odds are sane and rarer = stronger", function()
		local last = math.huge
		local lastMult = 0
		for _, m in ipairs(Config.Mutations) do
			check(m.Belt < last, m.Id .. " rarer than the previous mutation")
			check(m.Mult > lastMult, m.Id .. " stronger than the previous mutation")
			check(m.Egg >= m.Belt, m.Id .. " eggs mutate at least as often as the belt")
			last, lastMult = m.Belt, m.Mult
		end
		local _, none = GameMath.MutationOdds("Belt")
		check(none > 0.85, "most belt creatures are plain")
		local _, noneNight = GameMath.MutationOdds("Egg", 2)
		check(noneNight > 0.6, "night egg mutations still mostly plain")
	end)

	test("Mutations: rolls match the odds (200k rolls)", function()
		local rng = Random.new(99)
		local counts = {}
		local n = 200000
		for _ = 1, n do
			local m = GameMath.RollMutation(rng, "Belt")
			counts[m or "None"] = (counts[m or "None"] or 0) + 1
		end
		for _, m in ipairs(Config.Mutations) do
			local observed = (counts[m.Id] or 0) / n
			near(observed, m.Belt, math.max(0.0015, m.Belt * 0.25), m.Id .. " belt frequency")
		end
		local rng2 = Random.new(7)
		local boosted = 0
		for _ = 1, n do
			if GameMath.RollMutation(rng2, "Belt", 2) == "Frozen" then
				boosted += 1
			end
		end
		near(boosted / n, Config.Mutations[1].Belt * 2, 0.006, "night doubles mutation odds")
	end)

	test("Belt: rolls match weights, night boosts rares", function()
		local rng = Random.new(5)
		local n = 100000
		local counts = {}
		local rareDay, rareNight = 0, 0
		for _ = 1, n do
			local id = GameMath.RollBelt(rng, false)
			counts[id] = (counts[id] or 0) + 1
			if GameMath.Rarity(GameMath.Creature(id).Rarity).Order >= 3 then
				rareDay += 1
			end
			local nid = GameMath.RollBelt(rng, true)
			if GameMath.Rarity(GameMath.Creature(nid).Rarity).Order >= 3 then
				rareNight += 1
			end
		end
		local total = 0
		for _, def in ipairs(Config.Creatures) do
			total += def.BeltWeight
		end
		for _, def in ipairs(Config.Creatures) do
			local expected = def.BeltWeight / total
			near((counts[def.Id] or 0) / n, expected, math.max(0.004, expected * 0.3), def.Id .. " belt share")
		end
		check(rareNight > rareDay * 1.3, "night has many more Rare+ creatures")
		check((counts.AuroraStag or 0) == 0 and (counts.FrostPhoenix or 0) == 0, "no secret creature on the belt")
	end)

	test("Hatching: eggs roll only their own creatures", function()
		local rng = Random.new(3)
		for _, egg in ipairs(Config.Eggs) do
			for _ = 1, 400 do
				local id = GameMath.RollHatch(egg.Id, rng)
				check(id ~= nil and egg.Weights[id] ~= nil, egg.Id .. " hatched " .. tostring(id))
			end
		end
		eq((GameMath.RollHatch("NotAnEgg", rng)), nil, "unknown egg hatches nothing")
		eq(GameMath.PotState(nil, 5), "Empty", "empty pot")
		eq(GameMath.PotState({ Egg = "SnowEgg", HatchAt = 10 }, 5), "Growing", "growing pot")
		eq(GameMath.PotState({ Egg = "SnowEgg", HatchAt = 10 }, 10), "Ready", "ready pot (offline time counts)")
	end)

	----------------------------------------------------------------------
	-- Night schedule
	----------------------------------------------------------------------
	test("Night: Day -> Warning -> Night -> Day", function()
		local interval = Config.T(Config.Night.Interval)
		local duration = Config.T(Config.Night.Duration)
		local warnFor = Config.T(Config.Night.WarnBefore)
		eq((GameMath.NightPhase(0)), "Day", "starts at day")
		eq((GameMath.NightPhase(interval - duration - warnFor + 1)), "Warning", "warning before night")
		local phase, left = GameMath.NightPhase(interval - duration + 1)
		eq(phase, "Night", "night")
		eq(left, duration - 1, "night time left")
		eq((GameMath.NightPhase(interval + 1)), "Day", "dawn")
	end)

	----------------------------------------------------------------------
	-- Helpers
	----------------------------------------------------------------------
	test("Util: cash formatting", function()
		eq(Util.FormatCash(0), "0", "0")
		eq(Util.FormatCash(999), "999", "999")
		eq(Util.FormatCash(1530), "1.53K", "1.53K")
		eq(Util.FormatCash(25000), "25K", "25K")
		eq(Util.FormatCash(2500000), "2.5M", "2.5M")
		eq(Util.FormatCash(-1200), "-1.2K", "negative")
		eq(Util.FormatCash(0 / 0), "0", "NaN")
		eq(GameMath.DisplayName("Reindeer", "Golden"), "Golden Reindeer", "display name")
	end)

	test("Exploit: lookups can't be tricked", function()
		eq(GameMath.Creature("__index"), nil, "metatable key")
		eq(GameMath.Creature(5), nil, "number id")
		eq(GameMath.Creature({}), nil, "table id")
		eq(GameMath.Egg(nil), nil, "nil egg")
		eq(GameMath.MutationMult({}), 1, "table mutation = 1x")
	end)

	----------------------------------------------------------------------
	-- Economy sim
	----------------------------------------------------------------------
	test("Economy: the first 2 minutes are fun", function()
		for seed = 1, 6 do
			local r = EconomySim.Run({ Seconds = 120, Seed = seed })
			local tag = " (seed " .. seed .. ")"
			check(r.FirstBuyAt ~= nil and r.FirstBuyAt <= 10, "first buy within 10 s" .. tag .. ": " .. tostring(r.FirstBuyAt))
			check(#r.Buys >= 5, "at least 5 buys in 2 minutes" .. tag .. ": " .. #r.Buys)
			check(r.LongestIdle <= 25, "never stuck more than 25 s" .. tag .. ": " .. r.LongestIdle)
			check(r.IncomeAt[60] > r.IncomeAt[15], "income grows by the first minute" .. tag)
			check(r.IncomeAt[120] >= 10, "10+/s by 2 minutes" .. tag .. ": " .. r.IncomeAt[120])
			local gaps = 0
			for i = 2, #r.Buys do
				gaps = math.max(gaps, r.Buys[i] - r.Buys[i - 1])
			end
			check(gaps <= 45, "a purchase at least every 45 s" .. tag .. ": " .. gaps)
		end
	end)

	test("Economy: rich players can't snowball forever", function()
		local r = EconomySim.Run({ Seconds = 4 * 3600, Seed = 11 })
		local doublings = EconomySim.DoublingTimes(r, 20)
		check(#doublings >= 6, "income doubles several times: " .. #doublings)
		-- Late doublings take far longer than early ones.
		local early = (doublings[1] or 0) + (doublings[2] or 0)
		local late = (doublings[#doublings] or 0) + (doublings[#doublings - 1] or 0)
		check(late > early * 4, string.format("late doublings (%d s) much slower than early (%d s)", late, early))
		check(r.Slots <= Config.Base.MaxSlots, "slots capped")
		check(r.FinalIncome <= EconomySim.MaxPossibleIncome(), "income under the hard ceiling")
		-- 4 hours of perfect play is still far from the ceiling (room to grow + targets to steal).
		check(r.FinalIncome < EconomySim.MaxPossibleIncome() * 0.05, "4 h of play is under 5% of the ceiling")
		-- Comeback: one stolen creature from that base beats a new player's whole 2-minute base.
		local best = 0
		for _, rec in ipairs(r.Creatures) do
			best = math.max(best, GameMath.CreatureIncome(rec))
		end
		local newbie = EconomySim.Run({ Seconds = 120, Seed = 2 })
		check(best >= newbie.FinalIncome * 10, string.format("one steal from a rich base (%d/s) >= 10x a new base (%d/s)", best, newbie.FinalIncome))
		-- Offline can't snowball either: a whole day offline pays only the cap.
		local day = GameMath.OfflinePayout(r.FinalIncome, 1, 1 + 24 * 3600)
		local cap = GameMath.OfflinePayout(r.FinalIncome, 1, 1 + Config.Income.Offline.CapSeconds)
		eq(day, cap, "24 h offline pays the same as the cap")
	end)
end

function TestHarness.Run(): (number, { string })
	results = { Tests = 0, Checks = 0, Failures = {} }
	runAll()
	if #results.Failures == 0 then
		print(string.format("[TestHarness] all %d checks passed (%d tests)", results.Checks, results.Tests))
	else
		warn(string.format("[TestHarness] %d FAILED of %d checks (%d tests):", #results.Failures, results.Checks, results.Tests))
		for _, failure in ipairs(results.Failures) do
			warn("   - " .. failure)
		end
	end
	return results.Checks - #results.Failures, results.Failures
end

return TestHarness
