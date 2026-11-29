--[[
	TestHarness  (ModuleScript)
	Location: ServerScriptService > Tests > TestHarness

	Assertions on the core game logic (pure functions in Shared > GameMath,
	Shared > StealRules and the numbers in Shared > Config). Runs
	automatically when you press Play in Studio (Config.RunTestsInStudio)
	and offline through tools/check.sh. Prints a summary:

		[TestHarness] ✅ all 300 checks passed (40 tests)
	or
		[TestHarness] ❌ 2 FAILED: Offline: capped at 2 hours ...

	Never runs on live servers. Add your own tests at the bottom when you
	change formulas or balance numbers.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local StealRules = require(Shared:WaitForChild("StealRules", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local EconomySim = require(script.Parent:WaitForChild("EconomySim", 20))

local TestHarness = {}

--------------------------------------------------------------------------
-- Tiny test framework
--------------------------------------------------------------------------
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

--------------------------------------------------------------------------
-- Helpers
--------------------------------------------------------------------------
local function creature(uid: string, typeId: string, slot: number, mutation: string?)
	return { Uid = uid, Type = typeId, Slot = slot, Mut = mutation }
end

-- A start context where everything is allowed; tests break one thing at a time.
local function startCtx(overrides: any?)
	local ctx = {
		Now = 1000,
		ThiefId = 1,
		OwnerId = 2,
		Distance = 5,
		CreatureExists = true,
		CreatureBusy = false,
		ThiefBusy = false,
		ThiefHasBase = true,
		ThiefHasFreeSlot = true,
		LockedUntil = 0,
		ShieldUntil = 0,
		OwnerNewbie = false,
		CooldownUntil = 0,
		MovedOk = true,
	}
	for key, value in pairs(overrides or {}) do
		ctx[key] = value
	end
	return ctx
end

-- A step input where the thief stands at (x, z) and nothing else happens.
local function stepInput(now: number, x: number, z: number, overrides: any?)
	local input = {
		Now = now,
		X = x,
		Z = z,
		ThiefAlive = true,
		OwnerPresent = true,
		CreatureDistance = 4,
		BaseLocked = false,
		OwnerDistance = nil,
		KrampusDistance = nil,
		InHome = false,
		HasFreeSlot = true,
	}
	for key, value in pairs(overrides or {}) do
		input[key] = value
	end
	return input
end

-- Runs a session through the grab (and door hold) and returns it in "Carry".
local function carrying(holdSeconds: number?)
	local session = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = holdSeconds or 0, X = 0, Z = 0 })
	local now = 0
	while session.Phase ~= "Carry" and now < 30 do
		now += Config.Steal.Step
		StealRules.Step(session, stepInput(now, 0, 0))
	end
	return session, now
end

-- Walks a carrying thief in a straight line along +X at `speed` studs/second
-- for `seconds`. Returns the last event and the time.
local function walk(session: any, now: number, speed: number, seconds: number, overrides: any?): (string?, number)
	local step = Config.Steal.Step
	local x = session.Tracker.X
	local event = nil
	for _ = 1, math.floor(seconds / step + 0.5) do
		now += step
		x += speed * step
		event = StealRules.Step(session, stepInput(now, x, 0, overrides))
		if event and event ~= "Released" then
			break
		end
	end
	return event, now
end

--------------------------------------------------------------------------
-- Tests
--------------------------------------------------------------------------
local function runAll()
	test("Config: creatures", function()
		local seen = {}
		local lastPrice, lastPayback = 0, 0
		local beltCount = 0
		for _, c in ipairs(Config.Creatures) do
			check(not seen[c.Id], c.Id .. " is listed once")
			seen[c.Id] = true
			check(Config.Rarities[c.Rarity] ~= nil, c.Id .. " has a known rarity")
			check(c.Price > 0 and c.Income > 0, c.Id .. " has a price and an income")
			check(type(c.Model) == "string" and c.Model ~= "", c.Id .. " has a model name to swap in")
			if c.Weight > 0 then
				beltCount += 1
				check(c.Price > lastPrice, c.Id .. " costs more than the creature before it")
				local payback = GameMath.PaybackSeconds(c.Id)
				check(payback > lastPayback, c.Id .. " pays back slower than the cheaper creature before it (anti-snowball)")
				lastPrice, lastPayback = c.Price, payback
			end
		end
		check(beltCount >= 8, "at least 8 creatures ride the belt")
		for _, id in ipairs({ "Snowman", "Elf", "GingerbreadMan", "Reindeer", "PenguinElf", "KrampusCub", "IceFairy", "GoldenSanta" }) do
			check(Config.GetCreature(id) ~= nil, id .. " exists")
		end
		eq(Config.GetCreature(nil), nil, "nil id is not a creature")
		eq(Config.GetCreature(12), nil, "a number is not a creature")
		eq(Config.GetCreature({}), nil, "a table is not a creature")
		check(Config.Economy.StartingCash >= Config.Creatures[1].Price * 2, "a new player can buy two of the cheapest creature")
		for _, id in ipairs(Config.Belt.StarterPool) do
			local c = Config.GetCreature(id)
			check(c ~= nil and c.Price <= Config.Economy.StartingCash, id .. " (starter pool) is affordable with starting cash")
		end
	end)

	test("Config: mutations", function()
		local lastChance, lastMult = 0, math.huge
		local total = 0
		for _, m in ipairs(Config.Mutations) do
			check(m.Chance > lastChance, m.Id .. " is listed rarest first")
			check(m.Mult < lastMult and m.Mult > 1, m.Id .. ": rarer mutations multiply more")
			check(m.PriceMult > 1 and m.PriceMult < m.Mult, m.Id .. " costs more, but less than it earns")
			lastChance, lastMult = m.Chance, m.Mult
			total += m.Chance
		end
		for _, id in ipairs({ "Frozen", "Golden", "Candy", "Glitter", "Aurora" }) do
			check(Config.GetMutation(id) ~= nil, id .. " mutation exists")
		end
		check(total < 0.2, "most creatures are not mutated")
		eq(Config.GetMutation("None"), nil, "None is not a mutation")
	end)

	test("Config: eggs, shop, upgrades", function()
		for _, eggId in ipairs(Config.EggOrder) do
			local egg = Config.Eggs[eggId]
			check(egg ~= nil, eggId .. " exists")
			check(egg.HatchSeconds > 0 and egg.Luck >= 1, eggId .. " has a timer and luck")
			for _, entry in ipairs(egg.Pool) do
				check(Config.GetCreature(entry[1]) ~= nil, eggId .. " pool creature " .. tostring(entry[1]) .. " exists")
			end
		end
		for _, entry in ipairs(Config.Shop.Stock) do
			local egg = Config.Eggs[entry.Id]
			check(egg ~= nil and egg.Price > 0, entry.Id .. " in the shop has a price")
			check(entry.Min >= 1 and entry.Max >= entry.Min and entry.Chance > 0 and entry.Chance <= 1, entry.Id .. " stock numbers make sense")
		end
		eq(Config.Eggs.AuroraEgg.Price, 0, "Aurora Eggs are never sold")
		for _, kind in ipairs(Config.UpgradeOrder) do
			local upgrade = Config.Upgrades[kind]
			check(upgrade ~= nil, kind .. " upgrade exists")
			local last = 0
			for _, cost in ipairs(upgrade.Costs) do
				check(cost > last, kind .. " costs rise with every level")
				last = cost
			end
		end
		eq(GameMath.SlotCount(0), Config.Base.StartSlots, "start slots")
		eq(GameMath.SlotCount(99), GameMath.MaxSlots(), "slot level is clamped")
		eq(GameMath.MaxSlots(), 16, "16 slots when maxed")
		eq(GameMath.NestCount(0), 1, "one nest to start")
		eq(GameMath.NestCount(2), 3, "three nests when maxed")
		eq(GameMath.UpgradeCost("Slots", 0), 500, "first slot upgrade price")
		eq(GameMath.UpgradeCost("Slots", GameMath.MaxLevel("Slots")), nil, "no price past the max level")
		eq(GameMath.UpgradeCost("Nope", 0), nil, "unknown upgrade has no price")
	end)

	test("Config: every remote and prompt has a rate limit", function()
		for _, list in ipairs({ Remotes.ClientToServer, Remotes.Functions, Remotes.Prompts }) do
			for _, name in ipairs(list) do
				local limit = Config.RateLimits[name]
				check(type(limit) == "table" and limit[1] > 0 and limit[2] > 0, name .. " has a rate limit")
			end
		end
		local trading = false
		for _, name in ipairs(Remotes.ClientToServer) do
			if string.find(string.lower(name), "trade") or string.find(string.lower(name), "gift") then
				trading = true
			end
		end
		check(not trading, "no trading / gifting remotes (no dupe surface)")
	end)

	test("Config: sounds and graphics", function()
		local count = 0
		for key, info in pairs(Config.Sounds) do
			count += 1
			check(type(info.Id) == "string", key .. " has an Id")
			check(Config.SoundPitch[info.Category] ~= nil, key .. " has a known category")
		end
		check(count >= 25, "plenty of sound slots")
		eq(#Config.EmptySoundSlots(), count, "all sound slots start as placeholders")
		local keys = {}
		for key in pairs(Config.Graphics.Medium) do
			keys[key] = true
		end
		for _, level in ipairs({ "Low", "Medium", "High" }) do
			for key in pairs(keys) do
				check(Config.Graphics[level][key] ~= nil, level .. " graphics has " .. key)
			end
		end
		check(Config.Graphics.Low.SnowRate < Config.Graphics.Medium.SnowRate and Config.Graphics.Medium.SnowRate < Config.Graphics.High.SnowRate, "snow rises with quality")
	end)

	test("Config: monetization is placeholders and not pay-to-win", function()
		for key, id in pairs(Config.Monetization.GamePasses) do
			eq(id, 0, "pass " .. key .. " is a TODO(ID) placeholder")
			check(Config.Monetization.PassInfo[key] ~= nil, "pass " .. key .. " has shop text")
		end
		for key, id in pairs(Config.Monetization.Products) do
			eq(id, 0, "product " .. key .. " is a TODO(ID) placeholder")
			check(Config.Monetization.ProductInfo[key] ~= nil, "product " .. key .. " has shop text")
		end
		for _, skinId in ipairs(Config.SkinOrder) do
			check(Config.Skins[skinId] ~= nil, skinId .. " skin exists")
		end
		check(not Config.IsEventOpen(1e9), "the event shop is closed until dates are set")
		check(not Config.IsDebug(), "debug is off by default")
		eq(Config.TimeScale(), 1, "timers run at normal speed")
		-- No pass changes a steal: the rules never read a pass.
		eq(GameMath.GrabSeconds(0), Config.Steal.GrabSeconds, "grab time has no pass input")
	end)

	test("Income: creatures and mutations", function()
		eq(GameMath.CreatureIncome("Snowman"), 1, "snowman earns 1/s")
		eq(GameMath.CreatureIncome("Snowman", "Golden"), 3, "golden x3")
		eq(GameMath.CreatureIncome("Reindeer", "Aurora"), 200, "aurora x10")
		eq(GameMath.CreatureIncome("Reindeer", "Frozen"), 30, "frozen x1.5")
		eq(GameMath.CreatureIncome("Nope"), 0, "unknown creature earns nothing")
		eq(GameMath.CreatureIncome("Snowman", "Nope"), 1, "unknown mutation is ignored")
		eq(GameMath.CreaturePrice("Snowman"), 25, "snowman price")
		eq(GameMath.CreaturePrice("Snowman", "Candy"), 43, "candy snowman price (x1.7, rounded)")
		eq(GameMath.SellValue("Elf"), 30, "sell refund is half")
		eq(GameMath.SellValue("Nope"), 0, "unknown creature sells for nothing")
		local base = { creature("a", "Snowman", 1), creature("b", "Elf", 2, "Golden"), creature("c", "Yeti", 3) }
		eq(GameMath.BaseIncome(base), 1 + 6 + 550, "base income adds up")
		eq(GameMath.BaseIncome({}), 0, "empty base earns nothing")
		eq(GameMath.NetWorth(100, base), 100 + 25 + 144 + 60000, "net worth = cash + creature prices")
		check(GameMath.SellValue("Yeti") < GameMath.CreaturePrice("Yeti"), "selling always loses money (no buy/sell loop)")
	end)

	test("Income: multipliers", function()
		eq(GameMath.IncomeMultiplier({}), 1, "no bonuses")
		eq(GameMath.IncomeMultiplier({ Night = true }), 2, "night x2")
		eq(GameMath.IncomeMultiplier({ DoubleCash = true }), 2, "pass x2")
		eq(GameMath.IncomeMultiplier({ Night = true, DoubleCash = true }), 4, "night and pass stack")
		near(GameMath.IncomeMultiplier({ Friends = 1 }), 1.1, 1e-9, "one friend +10%")
		near(GameMath.IncomeMultiplier({ Friends = 3 }), 1.3, 1e-9, "three friends +30%")
		near(GameMath.IncomeMultiplier({ Friends = 50 }), 1.3, 1e-9, "friend bonus is capped")
		near(GameMath.IncomeMultiplier({ Friends = -4 }), 1, 1e-9, "negative friends ignored")
		near(GameMath.IncomeMultiplier({ VIP = true }), 1.1, 1e-9, "VIP +10%")
		near(GameMath.IncomeMultiplier({ VIP = true, Friends = 3, Night = true, DoubleCash = true }), 5.6, 1e-9, "everything at once")
	end)

	test("Offline: payout and caps", function()
		local now = 1800000000
		local payout, counted = GameMath.OfflinePayout(100, now - 600, now)
		eq(payout, 100 * 600 * 0.5, "10 minutes away pays half rate")
		eq(counted, 600, "10 minutes counted")
		payout, counted = GameMath.OfflinePayout(100, now - 10 * 3600, now)
		eq(counted, Config.Offline.CapSeconds, "capped at 2 hours")
		eq(payout, 100 * 7200 * 0.5, "2 hour cap payout")
		payout, counted = GameMath.OfflinePayout(100, now - 10 * 3600, now, true)
		eq(counted, Config.Offline.VIPCapSeconds, "VIP cap is 4 hours")
		eq(payout, 100 * 14400 * 0.5, "VIP cap payout")
		eq((GameMath.OfflinePayout(100, now - 365 * 86400, now)), 100 * 7200 * 0.5, "a year away still pays only the cap")
		eq((GameMath.OfflinePayout(100, now - 600, now, false, true)), 100 * 600, "2x Cash doubles offline cash")
		eq((GameMath.OfflinePayout(100, now - 30, now)), 0, "a 30 second rejoin pays nothing")
		eq((GameMath.OfflinePayout(100, now + 5000, now)), 0, "a clock that went backwards pays nothing")
		eq((GameMath.OfflinePayout(100, 0, now)), 0, "first visit pays nothing")
		eq((GameMath.OfflinePayout(100, -5, now)), 0, "negative timestamp pays nothing")
		eq((GameMath.OfflinePayout(0, now - 600, now)), 0, "empty base pays nothing")
		eq((GameMath.OfflinePayout(100, 0 / 0, now)), 0, "NaN timestamp pays nothing")
		eq((GameMath.OfflinePayout(100, "yesterday" :: any, now)), 0, "a non-number timestamp pays nothing")
		check((GameMath.OfflinePayout(1500, now - 7200, now)) < 1500 * 7200, "offline is always less than playing")
	end)

	test("Mutations: odds", function()
		eq(GameMath.RollMutation(0, 1), "Aurora", "lowest roll is the rarest")
		eq(GameMath.RollMutation(0.0009, 1), "Aurora", "inside the aurora band")
		eq(GameMath.RollMutation(0.0011, 1), "Glitter", "just past aurora")
		eq(GameMath.RollMutation(0.9, 1), "None", "high roll is plain")
		eq(GameMath.RollMutation(0.5, 0), "None", "zero luck never mutates")
		near(GameMath.MutationChance(1), 0.111, 1e-9, "11.1% of belt creatures are mutated")
		near(GameMath.MutationChance(2), 0.222, 1e-9, "night doubles it")
		eq(GameMath.MutationChance(1000), Config.MutationMaxTotalChance, "luck is capped")
		eq(GameMath.RollMutation(0.95, 1000), "None", "even huge luck can roll plain")
		local rng = GameMath.Rng(42)
		local counts = { None = 0 }
		local rolls = 200000
		for _ = 1, rolls do
			local id = GameMath.RollMutation(rng(), 1)
			counts[id] = (counts[id] or 0) + 1
		end
		for _, m in ipairs(Config.Mutations) do
			near((counts[m.Id] or 0) / rolls, m.Chance, m.Chance * 0.2 + 0.0004, m.Id .. " shows up at its chance")
		end
		local luckyRng = GameMath.Rng(43)
		local mutated = 0
		for _ = 1, 50000 do
			if GameMath.RollMutation(luckyRng(), Config.Night.MutationLuck) ~= "None" then
				mutated += 1
			end
		end
		near(mutated / 50000, 0.222, 0.01, "night luck doubles mutations in practice")
	end)

	test("Belt: rolls", function()
		eq(GameMath.BeltTravelSeconds(), 20, "20 seconds end to end")
		eq(GameMath.BeltDistance(100, 105), 40, "5 seconds = 40 studs")
		eq(GameMath.BeltDistance(100, 99), nil, "not spawned yet")
		eq(GameMath.BeltDistance(100, 121), nil, "fell off the end")
		local rng = GameMath.Rng(7)
		local counts = {}
		local spawns = 100000
		for index = 1, spawns do
			local id = GameMath.RollBeltCreature(index, rng())
			counts[id] = (counts[id] or 0) + 1
			if index % Config.Belt.StarterEvery == 0 then
				check(id == "Snowman" or id == "Elf", "every 4th spawn is a starter")
			end
		end
		eq(counts.NorthStarSpirit, nil, "secret creatures never ride the belt")
		eq(counts.SugarPlumFairy, nil, "event creatures never ride the belt")
		check((counts.Snowman or 0) > (counts.Reindeer or 0), "commons are common")
		check((counts.Reindeer or 0) > (counts.Yeti or 0), "epics are rarer than uncommons")
		check((counts.GoldenSanta or 0) > (counts.AuroraDragon or 0), "mythics are rarest")
		check((counts.AuroraDragon or 0) > 0, "mythics do appear")
		near((counts.GoldenSanta or 0) / spawns, 0.75 * 0.5 / 99.3, 0.002, "Golden Santa rate")
		eq(GameMath.RollBeltCreature(1, 0.999999), "AuroraDragon", "top roll is the rarest belt creature")
	end)

	test("Shop: restock", function()
		eq(GameMath.RestockId(0), 0, "restock 0")
		eq(GameMath.RestockId(299), 0, "still restock 0")
		eq(GameMath.RestockId(300), 1, "restock every 5 minutes")
		eq(GameMath.RestockIn(0), 300, "full countdown")
		eq(GameMath.RestockIn(290), 10, "10 seconds left")
		eq(GameMath.RestockIn(25, 30), 5, "custom interval (debug fast timers)")
		local frost, golden, different = 0, 0, 0
		local last = ""
		for id = 1, 2000 do
			local stock = GameMath.ShopStock(id)
			local again = GameMath.ShopStock(id)
			check(stock.SnowEgg ~= nil and stock.SnowEgg >= 2 and stock.SnowEgg <= 4, "Snow Eggs are always in stock (2-4)")
			eq(again.SnowEgg, stock.SnowEgg, "same restock number, same stock (all servers agree)")
			eq(again.FrostEgg, stock.FrostEgg, "same frost stock")
			eq(stock.AuroraEgg, nil, "Aurora Eggs are never stocked")
			eq(stock.FestiveEgg, nil, "event eggs are never in the normal shop")
			if stock.FrostEgg then
				frost += 1
				check(stock.FrostEgg >= 1 and stock.FrostEgg <= 2, "1-2 Frost Eggs")
			end
			if stock.GoldenEgg then
				golden += 1
				eq(stock.GoldenEgg, 1, "one Golden Egg at most")
			end
			local key = tostring(stock.SnowEgg) .. tostring(stock.FrostEgg) .. tostring(stock.GoldenEgg)
			if key ~= last then
				different += 1
			end
			last = key
		end
		near(frost / 2000, 0.6, 0.05, "Frost Eggs in 60% of restocks")
		near(golden / 2000, 0.15, 0.04, "Golden Eggs in 15% of restocks")
		check(different > 800, "stock changes from restock to restock")
		local rerolled = 0
		for id = 1, 200 do
			local a, b = GameMath.ShopStock(id), GameMath.ShopStock(id, 1)
			if a.SnowEgg ~= b.SnowEgg or a.FrostEgg ~= b.FrostEgg or a.GoldenEgg ~= b.GoldenEgg then
				rerolled += 1
			end
		end
		check(rerolled > 80, "a Robux restock gives a different roll")
	end)

	test("Eggs: hatching", function()
		eq((GameMath.RollEgg("Nope", 0.5, 0.5)), nil, "unknown egg hatches nothing")
		local c, m = GameMath.RollEgg("SnowEgg", 0, 0.99)
		eq(c, "Snowman", "lowest roll is the first pool entry")
		eq(m, "None", "high mutation roll is plain")
		eq((GameMath.RollEgg("SnowEgg", 0.9999, 0.99)), "Reindeer", "top roll is the last pool entry")
		eq(select(2, GameMath.RollEgg("AuroraEgg", 0.5, 0.004)), "Aurora", "Aurora Egg luck x5 widens the aurora band")
		local rng = GameMath.Rng(9)
		local mutated, secret = 0, 0
		for _ = 1, 40000 do
			local creatureId, mutation = GameMath.RollEgg("AuroraEgg", rng(), rng())
			if mutation ~= "None" then
				mutated += 1
			end
			if creatureId == "NorthStarSpirit" then
				secret += 1
			end
		end
		near(mutated / 40000, 0.555, 0.02, "Aurora Eggs mutate 5x as often")
		near(secret / 40000, 0.05, 0.01, "5% North Star Spirit")
		-- An egg is a gamble, not a money printer.
		for _, eggId in ipairs({ "SnowEgg", "FrostEgg", "GoldenEgg" }) do
			local egg = Config.Eggs[eggId]
			local total, value = 0, 0
			for _, entry in ipairs(egg.Pool) do
				total += entry[2]
				value += entry[2] * GameMath.CreaturePrice(entry[1])
			end
			check(value / total < egg.Price * 1.5, eggId .. " is not a guaranteed profit over the belt")
			check(value / total > egg.Price * 0.4, eggId .. " is not a rip-off")
		end
	end)

	test("Night: cycle", function()
		local isNight, left, number = GameMath.NightState(0)
		check(not isNight, "a new server starts in the day")
		eq(left, Config.Night.FirstDelay, "first night after the first delay")
		eq(number, 0, "no night yet")
		isNight, left, number = GameMath.NightState(Config.Night.FirstDelay)
		check(isNight, "night starts on time")
		eq(left, Config.Night.Duration, "a full night left")
		eq(number, 1, "night 1")
		isNight, left = GameMath.NightState(Config.Night.FirstDelay + Config.Night.Duration)
		check(not isNight, "day again after the night")
		eq(left, Config.Night.Interval, "a full day until the next night")
		isNight, _, number = GameMath.NightState(Config.Night.FirstDelay + Config.Night.Interval + Config.Night.Duration + 1)
		check(isNight, "second night")
		eq(number, 2, "night 2")
		isNight, left = GameMath.NightState(15, 10)
		check(isNight, "fast timers: night comes 10x sooner")
		near(left, 7.5, 1e-9, "fast timers: night is 10x shorter")
		local nights = 0
		local wasNight = false
		for t = 0, 3600 do
			local n = GameMath.NightState(t)
			if n and not wasNight then
				nights += 1
			end
			wasNight = n
		end
		check(nights >= 10 and nights <= 12, "a night every few minutes (" .. nights .. " per hour)")
	end)

	test("Base: slots, lock, defences", function()
		local seen = {}
		for slot = 1, GameMath.MaxSlots() do
			local x, z = GameMath.SlotOffset(slot)
			local key = x .. "," .. z
			check(not seen[key], "slot " .. slot .. " has its own spot")
			seen[key] = true
			check(math.abs(x) < Config.Base.Width / 2 - 2 and math.abs(z) < Config.Base.Depth / 2 - 2, "slot " .. slot .. " is inside the base")
		end
		for nest = 1, GameMath.NestCount(99) do
			local nx, nz = GameMath.NestOffset(nest)
			for slot = 1, GameMath.MaxSlots() do
				local sx, sz = GameMath.SlotOffset(slot)
				check(math.sqrt((sx - nx) ^ 2 + (sz - nz) ^ 2) >= 5, "nest " .. nest .. " doesn't overlap slot " .. slot)
			end
		end
		for nest = 1, GameMath.NestCount(99) do
			local x, z = GameMath.NestOffset(nest)
			check(math.abs(x) < Config.Base.Width / 2 and math.abs(z) < Config.Base.Depth / 2, "nest " .. nest .. " is inside the base")
		end
		eq(GameMath.FirstFreeSlot({}, 6), 1, "empty base: slot 1")
		eq(GameMath.FirstFreeSlot({ creature("a", "Elf", 1), creature("b", "Elf", 3) }, 6), 2, "first gap")
		eq(GameMath.FirstFreeSlot({ creature("a", "Elf", 1), creature("b", "Elf", 2) }, 2), nil, "full base")
		eq(GameMath.LockCost(0), Config.Lock.MinCost, "minimum lock price")
		eq(GameMath.LockCost(100), 1500, "lock costs 15 seconds of income")
		check(GameMath.LockCost(10000) > GameMath.LockCost(100) * 50, "rich bases pay far more for a lock")
		check(Config.Lock.Recharge > 0, "a base can never be locked forever")
		eq(GameMath.GrabSeconds(0), 2, "2 second grab")
		eq(GameMath.GrabSeconds(3), 5, "lasers add a second per level")
		eq(GameMath.GrabSeconds(3, true), 2.5, "revenge halves it")
		eq(GameMath.GrabSeconds(-5), 2, "negative laser level ignored")
		eq(GameMath.DoorHoldSeconds(0), 0, "no door, no hold")
		eq(GameMath.DoorHoldSeconds(3), 2.25, "door holds 0.75 s per level")
	end)

	test("Save data: sanitize (dupes, bad slots, unknown types)", function()
		local list = {
			creature("a", "Snowman", 1),
			creature("a", "GoldenSanta", 2), -- duplicated uid
			creature("b", "Elf", 1), -- slot already used
			creature("c", "Hacked", 3), -- unknown type
			creature("d", "Elf", 99), -- slot out of range
			creature("e", "Elf", 2.5), -- broken slot
			creature("f", "Reindeer", 4, "Rainbow"), -- unknown mutation
			"junk",
			{ Uid = 7, Type = "Elf", Slot = 5 }, -- uid is not a string
		}
		local removed = GameMath.SanitizeCreatures(list :: any, 6)
		eq(#list, 2, "only the clean records survive")
		eq(removed, 7, "seven records dropped")
		local uids, slots = {}, {}
		for _, record in ipairs(list) do
			check(not uids[record.Uid] and not slots[record.Slot], "no duplicate uid or slot survives")
			uids[record.Uid] = true
			slots[record.Slot] = true
			if record.Uid == "f" then
				eq(record.Mut, nil, "unknown mutation is cleared, the creature stays")
			end
		end
		local full = {}
		for i = 1, 30 do
			table.insert(full, creature("u" .. i, "Snowman", i))
		end
		GameMath.SanitizeCreatures(full, 6)
		eq(#full, 6, "never more creatures than slots")
	end)

	test("Steal: who may start", function()
		eq((StealRules.CanStart(startCtx())), true, "a clean steal is allowed")
		local cases = {
			{ { ThiefId = 2 }, "OwnBase" },
			{ { ThiefHasBase = false }, "NoBase" },
			{ { ThiefBusy = true }, "Carrying" },
			{ { CreatureExists = false }, "Gone" },
			{ { CreatureBusy = true }, "Busy" },
			{ { CooldownUntil = 1001 }, "Cooldown" },
			{ { OwnerNewbie = true }, "Newbie" },
			{ { LockedUntil = 1000.5 }, "Locked" },
			{ { ShieldUntil = 1010 }, "Shielded" },
			{ { Distance = Config.Steal.GrabRange + 0.1 }, "TooFar" },
			{ { Distance = 0 / 0 }, "TooFar" },
			{ { Distance = "near" }, "TooFar" },
			{ { MovedOk = false }, "Moving" },
			{ { ThiefHasFreeSlot = false }, "NoSlot" },
		}
		for _, case in ipairs(cases) do
			local ok, reason = StealRules.CanStart(startCtx(case[1]))
			check(not ok, case[2] .. " is refused")
			eq(reason, case[2], "reason")
			check(StealRules.Text[case[2]] ~= nil, case[2] .. " has a message for the player")
		end
		eq((StealRules.CanStart(startCtx({ LockedUntil = 999 }))), true, "an expired lock doesn't block")
		eq((StealRules.CanStart(startCtx({ Distance = Config.Steal.GrabRange }))), true, "exactly in range is fine")
		check(StealRules.IsNewbie(10, 0), "a brand-new player is protected")
		check(not StealRules.IsNewbie(Config.Steal.NewbieShield, 0), "protection ends after a few minutes")
		check(not StealRules.IsNewbie(10, 1), "protection ends when you steal")
	end)

	test("Steal: no double steals", function()
		local registry = StealRules.NewRegistry()
		check(StealRules.Claim(registry, 1, "a"), "first thief claims the creature")
		check(StealRules.IsBusy(registry, "a"), "the creature is busy")
		check(not StealRules.Claim(registry, 2, "a"), "a second thief can't claim the same creature")
		check(not StealRules.Claim(registry, 1, "b"), "a thief can't claim two creatures")
		check(StealRules.Claim(registry, 2, "b"), "a different thief, a different creature")
		StealRules.Release(registry, 1)
		check(not StealRules.IsBusy(registry, "a"), "released")
		check(StealRules.IsBusy(registry, "b"), "the other steal is untouched")
		StealRules.Release(registry, 1)
		StealRules.Release(registry, 99)
		check(StealRules.Claim(registry, 3, "a"), "free again after release")
	end)

	test("Steal: grab, carry, deliver", function()
		local session = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 0, X = 0, Z = 0 })
		eq(session.Phase, "Grab", "starts grabbing")
		eq(StealRules.ThiefWalkSpeed(session), Config.Steal.NormalWalkSpeed, "normal speed while grabbing")
		eq(StealRules.Step(session, stepInput(1, 0, 0)), nil, "still grabbing at 1 s")
		eq(StealRules.Step(session, stepInput(1.9, 0, 0, { InHome = true })), nil, "can't deliver before the grab is done")
		eq(StealRules.Step(session, stepInput(2, 0, 0)), "Grabbed", "grabbed after 2 s")
		eq(session.Phase, "Carry", "carrying")
		eq(StealRules.ThiefWalkSpeed(session), Config.Steal.CarryWalkSpeed, "slowed while carrying")
		local event, now = walk(session, 2, Config.Steal.CarryWalkSpeed, 5)
		eq(event, nil, "walking at carry speed is fine")
		event = StealRules.Step(session, stepInput(now + 0.1, session.Tracker.X + 1, 0, { InHome = true }))
		eq(event, "Delivered", "delivered at home")
		eq(session.Phase, "Done", "session over")
		eq(StealRules.Step(session, stepInput(now + 1, 0, 0, { InHome = true })), nil, "a finished session never fires again (no double delivery)")
	end)

	test("Steal: cancelled while grabbing", function()
		local function fresh()
			return StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 0, X = 0, Z = 0 })
		end
		eq(StealRules.Step(fresh(), stepInput(1, 0, 0, { CreatureDistance = 30 })), "MovedAway", "walking away cancels")
		eq(StealRules.Step(fresh(), stepInput(1, 0, 0, { CreatureDistance = "x" })), "MovedAway", "a broken distance cancels")
		eq(StealRules.Step(fresh(), stepInput(1, 0, 0, { BaseLocked = true })), "Locked", "the owner locking the base cancels")
		eq(StealRules.Step(fresh(), stepInput(1, 0, 0, { ThiefAlive = false })), "ThiefGone", "a dead / gone thief cancels")
		eq(StealRules.Step(fresh(), stepInput(1, 0, 0, { OwnerPresent = false })), "OwnerLeft", "the owner leaving cancels")
		eq(StealRules.Step(fresh(), stepInput(5, 0, 0, { CreatureDistance = 30 })), "MovedAway", "being far away at the end of the timer is not a grab")
	end)

	test("Steal: vault door hold", function()
		local session = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 2.25, X = 0, Z = 0 })
		eq(StealRules.Step(session, stepInput(2, 0, 0)), "Grabbed", "grabbed")
		eq(session.Phase, "Hold", "the door holds the thief")
		eq(StealRules.ThiefWalkSpeed(session), 0, "rooted during the hold")
		eq(StealRules.Step(session, stepInput(3, 0, 0, { InHome = true })), nil, "no delivery during the hold")
		eq(StealRules.Step(session, stepInput(4.3, 0, 0)), "Released", "released after the hold")
		eq(session.Phase, "Carry", "now carrying")
		local held = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 2.25, X = 0, Z = 0 })
		StealRules.Step(held, stepInput(2, 0, 0))
		eq(StealRules.Step(held, stepInput(2.5, 0, 0, { OwnerDistance = 3 })), "Tagged", "the owner can tag during the hold")
		local runner = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 2.25, X = 0, Z = 0 })
		StealRules.Step(runner, stepInput(2, 0, 0))
		eq(StealRules.Step(runner, stepInput(2.1, 40, 0)), "Teleport", "running through the door hold is caught")
	end)

	test("Steal: tagged, Krampus, timeout", function()
		local session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0, 0, { OwnerDistance = Config.Steal.TagRange + 1 })), nil, "owner close but not touching")
		eq(StealRules.Step(session, stepInput(now + 0.2, 0, 0, { OwnerDistance = Config.Steal.TagRange })), "Tagged", "owner in range tags")
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0, 0, { KrampusDistance = 6 })), "KrampusTagged", "Krampus tags carriers")
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0, 0, { OwnerDistance = 2, InHome = true })), "Tagged", "a tag beats a delivery in the same tick")
		session, now = carrying()
		local event = walk(session, now, 1, Config.Steal.MaxCarrySeconds + 1)
		eq(event, "Timeout", "too slow: the creature goes home")
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0, 0, { ThiefAlive = false })), "ThiefGone", "thief died / left while carrying")
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0, 0, { OwnerPresent = false })), "OwnerLeft", "owner left while their creature was carried")
		check(Config.Night.Krampus.Speed > Config.Steal.CarryWalkSpeed, "Krampus outruns a carrier")
		check(Config.Steal.OwnerChaseSpeed > Config.Steal.CarryWalkSpeed, "a chasing owner outruns a carrier")
	end)

	test("Exploit: teleporting with a stolen creature", function()
		local session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 200, 0, { InHome = true })), "Teleport", "teleporting home in one hop is caught, not delivered")
		session, now = carrying()
		local event = walk(session, now, 60, 3, nil)
		eq(event, "Teleport", "speed hacking (60 studs/s) is caught")
		session, now = carrying()
		event = walk(session, now, 30, 6, nil)
		eq(event, "Teleport", "a steady 30 studs/s is caught")
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 0.1, 0 / 0, 0)), "Teleport", "a NaN position is caught")
		-- Small hops under the burst allowance still can't beat walking: the
		-- average speed is limited by the refill rate.
		session, now = carrying()
		local x = 0
		local caught = nil
		for _ = 1, 200 do
			now += 0.1
			x += 7.5
			caught = StealRules.Step(session, stepInput(now, x, 0))
			if caught then
				break
			end
		end
		eq(caught, "Teleport", "chained short teleports are caught")
		-- Legit: lag. The thief's position arrives late, then jumps.
		session, now = carrying()
		eq(StealRules.Step(session, stepInput(now + 1, 13, 0)), nil, "a 1 second lag spike at walking speed is not a strike")
		eq(session.Tracker.Strikes, 0, "no strike for lag")
		event = walk(session, now + 1, Config.Steal.CarryWalkSpeed * 1.2, 10)
		eq(event, nil, "a little faster than normal (slopes, jumps) is tolerated")
	end)

	test("Exploit: delivery faster than walking allows", function()
		-- Even if every tick looked fine, getting 120 studs away 2 seconds
		-- after the grab is impossible on foot.
		local session = StealRules.NewSession({ ThiefId = 1, OwnerId = 2, Uid = "a", Now = 0, GrabSeconds = 2, HoldSeconds = 0, X = 0, Z = 0 })
		StealRules.Step(session, stepInput(2, 0, 0))
		session.Tracker = StealRules.NewTracker(120, 0, 3.9) -- pretend the tracker was fooled
		eq(StealRules.Step(session, stepInput(4, 120, 0, { InHome = true })), "Teleport", "the minimum travel time check refuses it")
		local honest, now = carrying()
		local event
		event, now = walk(honest, now, Config.Steal.CarryWalkSpeed, 120 / Config.Steal.CarryWalkSpeed)
		eq(event, nil, "walking 120 studs")
		eq(StealRules.Step(honest, stepInput(now + 0.1, honest.Tracker.X + 1, 0, { InHome = true })), "Delivered", "an honest walk home is delivered")
		local full
		full, now = carrying()
		eq(StealRules.Step(full, stepInput(now + 0.1, 0, 0, { InHome = true, HasFreeSlot = false })), "NoSlot", "no free slot at home: the creature returns")
	end)

	test("Exploit: duplication on transfer", function()
		local owner = { creature("a", "GoldenSanta", 1, "Golden"), creature("b", "Elf", 2) }
		local thief = { creature("t", "Snowman", 1) }
		local ok, record = StealRules.Transfer(owner, thief, "a", 2)
		check(ok, "transfer works")
		eq(#owner, 1, "the owner lost exactly one creature")
		eq(#thief, 2, "the thief gained exactly one creature")
		eq(record.Slot, 2, "placed in the thief's free slot")
		eq(record.Mut, "Golden", "the mutation travels with it")
		ok = StealRules.Transfer(owner, thief, "a", 3)
		check(not ok, "the same creature can't be transferred twice (double steal)")
		eq(#owner + #thief, 3, "the total number of creatures never changes")
		ok = StealRules.Transfer(owner, thief, "zzz", 3)
		check(not ok, "a creature that doesn't exist can't be transferred")
		ok = StealRules.Transfer(owner, thief, "b", nil)
		check(not ok, "no free slot: nothing moves")
		eq(#owner, 1, "the owner keeps it when the thief has no slot")
		ok = StealRules.Transfer(owner, thief, "b", 1)
		check(not ok, "an occupied slot: nothing moves")
		ok = StealRules.Transfer(owner, owner, "b", 5)
		check(not ok, "can't transfer to yourself")
		local dupe = { creature("b", "Elf", 4) }
		ok = StealRules.Transfer(owner, dupe, "b", 5)
		check(not ok, "a thief who already holds that uid is refused")
		eq(#owner, 1, "nothing was removed from the owner")
		-- 1000 random transfers between two bases never create or lose a creature.
		local a, b = {}, {}
		for i = 1, 8 do
			table.insert(a, creature("a" .. i, "Elf", i))
			table.insert(b, creature("b" .. i, "Elf", i))
		end
		local rng = GameMath.Rng(5)
		for _ = 1, 1000 do
			local from, to = a, b
			if rng() < 0.5 then
				from, to = b, a
			end
			if #from > 0 then
				local pick = from[math.floor(rng() * #from) + 1]
				StealRules.Transfer(from, to, pick.Uid, GameMath.FirstFreeSlot(to, 16))
			end
		end
		eq(#a + #b, 16, "1000 random steals: still exactly 16 creatures")
		local uids = {}
		for _, list in ipairs({ a, b }) do
			eq(GameMath.SanitizeCreatures(list, 16), 0, "no bad records after 1000 steals")
			for _, entry in ipairs(list) do
				check(not uids[entry.Uid], "uid " .. entry.Uid .. " exists once")
				uids[entry.Uid] = true
			end
		end
	end)

	test("Economy sim: the first 2 minutes are fun", function()
		local firstBuy, buys, gaps, eggs = {}, {}, {}, 0
		local seeds = 12
		for seed = 1, seeds do
			local log = EconomySim.FirstMinutes(seed, 200)
			check(log.FirstBuy ~= nil and log.FirstBuy <= 15, "seed " .. seed .. ": first creature within 15 s (got " .. tostring(log.FirstBuy) .. ")")
			check(log.Buys2Min >= 6, "seed " .. seed .. ": at least 6 purchases in 2 minutes (got " .. log.Buys2Min .. ")")
			check(log.LongestGap <= 45, "seed " .. seed .. ": never more than 45 s with nothing to buy (got " .. log.LongestGap .. ")")
			check(log.TypesOwned >= 3, "seed " .. seed .. ": at least 3 different creatures (got " .. log.TypesOwned .. ")")
			check(log.Income2Min >= 8, "seed " .. seed .. ": income keeps growing (got " .. log.Income2Min .. "/s)")
			table.insert(firstBuy, log.FirstBuy or 999)
			table.insert(buys, log.Buys2Min)
			table.insert(gaps, log.LongestGap)
			if log.FirstEgg and log.FirstEgg <= 180 then
				eggs += 1
			end
		end
		table.sort(firstBuy)
		table.sort(buys)
		table.sort(gaps)
		check(firstBuy[seeds // 2] <= 6, "typical first purchase within 6 s")
		check(buys[seeds // 2] >= 10, "typically 10+ purchases in the first 2 minutes")
		check(gaps[seeds // 2] <= 25, "typically never more than 25 s between purchases")
		check(eggs >= seeds * 0.75, "most players plant their first egg within 3 minutes")
	end)

	test("Economy sim: rich players can't snowball forever", function()
		-- Averages over 4 simulated servers (a veteran who has played 4 hours,
		-- then a newcomer joins and both play 2 more hours).
		local sum = EconomySim.SnowballSummary(4)
		-- Growth slows down: each doubling of play time multiplies income by less.
		local early = sum.At[30] / sum.At[10]
		local mid = sum.At[120] / sum.At[60]
		local late = sum.At[360] / sum.At[240]
		check(early > mid and mid > late, string.format("growth slows (x%.1f, x%.2f, x%.2f)", early, mid, late))
		check(mid < 2.2, string.format("income about doubles at most from hour 1 to hour 2 (x%.2f)", mid))
		check(late < 1.6, string.format("late growth is slow (x%.2f from hour 4 to hour 6)", late))
		-- A hard ceiling exists.
		check(sum.At[360] <= EconomySim.IncomeCap(), "income can never pass the slot cap")
		check(EconomySim.IncomeCap() < math.huge, "the cap is finite")
		-- A newcomer catches up instead of falling behind.
		local after30 = sum.Newcomer30 / sum.At[270]
		local after120 = sum.Newcomer120 / sum.At[360]
		check(after30 >= 0.08, string.format("30 minutes in, a newcomer earns 8%%+ of a 4-hour veteran (%.0f%%)", after30 * 100))
		check(after120 >= 0.2, string.format("2 hours in, a newcomer earns 20%%+ of the veteran (%.0f%%)", after120 * 100))
		check(after120 > after30, "the gap keeps closing")
		-- Stealing and lock prices pull the leader back.
		check(sum.VeteranLost > 0, "the veteran gets robbed")
		check(sum.StealNewcomer / sum.StealVeteran > after120 * 1.5, "with stealing the newcomer is much closer")
		check(sum.StealVeteran < sum.At[360], "stealing costs the leader income")
		check(sum.VeteranLockSpent > sum.NewcomerLockSpent, "the richer base pays more for its locks")
	end)

	test("Util", function()
		eq(Util.FormatNumber(1234567), "1,234,567", "thousands separators")
		eq(Util.FormatNumber(-1234), "-1,234", "negative numbers")
		eq(Util.Short(950), "950", "small numbers as they are")
		eq(Util.Short(1000), "1K", "1K")
		eq(Util.Short(12400), "12.4K", "12.4K")
		eq(Util.Short(999999), "999K", "999K")
		eq(Util.Short(3500000), "3.5M", "3.5M")
		eq(Util.Short(2e9), "2B", "2B")
		eq(Util.FormatTime(125), "2:05", "m:ss")
		eq(Util.FormatTime(-3), "0:00", "negative time clamps")
		eq(Util.FormatLongTime(7384), "2h 3m", "hours and minutes")
		eq(Util.CreatureName("Snowman"), "Snowman", "plain name")
		eq(Util.CreatureName("GoldenSanta", "Glitter"), "Glitter Golden Santa", "mutation + name")
		local reconciled = Util.Reconcile({ A = 1 }, { A = 5, B = { C = 2 } })
		check(reconciled.A == 1 and reconciled.B.C == 2, "reconcile keeps values and adds missing keys")
		check(not Util.IsSoundSet("Siren"), "placeholder sounds are not 'set'")
		eq(Util.MakeSound("Siren", nil), nil, "placeholder sounds are never created")
		near(Util.RandomPitch("Siren", 1), 1.06, 1e-9, "pitch spread")
	end)
end

--------------------------------------------------------------------------
-- Runner
--------------------------------------------------------------------------
function TestHarness.Run(): (number, { string })
	results = { Tests = 0, Checks = 0, Failures = {} }
	runAll()
	if #results.Failures == 0 then
		print(string.format("[TestHarness] ✅ all %d checks passed (%d tests)", results.Checks, results.Tests))
	else
		warn(string.format("[TestHarness] ❌ %d FAILED of %d checks (%d tests):", #results.Failures, results.Checks, results.Tests))
		for _, failure in ipairs(results.Failures) do
			warn("   • " .. failure)
		end
	end
	return results.Checks - #results.Failures, results.Failures
end

return TestHarness
