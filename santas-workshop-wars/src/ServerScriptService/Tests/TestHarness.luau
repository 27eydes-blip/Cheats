--[[
	TestHarness  (ModuleScript)
	Location: ServerScriptService > Tests > TestHarness

	Assertions on the core game logic (pure functions in Shared > GameMath
	and the numbers in Shared > Config). Runs automatically when you press
	Play in Studio (Config.RunTestsInStudio) and prints a summary:

		[TestHarness] ✅ all 120 checks passed (38 tests)
	or
		[TestHarness] ❌ 2 FAILED: Capture: tie gives no controller ...

	Never runs on live servers. Add your own tests at the bottom when you
	change formulas or balance numbers.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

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

local function ownedUpTo(itemId: string)
	local owned = {}
	for _, item in ipairs(Config.Tycoon.Items) do
		owned[item.Id] = true
		if item.Id == itemId then
			break
		end
	end
	return owned
end

--------------------------------------------------------------------------
-- Tests
--------------------------------------------------------------------------
local function runAll()
	-- CONFIG INTEGRITY -------------------------------------------------
	test("Config: item requirements exist and come earlier", function()
		local seen = {}
		for _, item in ipairs(Config.Tycoon.Items) do
			for _, requirement in ipairs(item.Requires or {}) do
				check(seen[requirement], item.Id .. " requires " .. requirement .. " which must be listed before it")
			end
			check(item.Cost >= 0 and item.Income >= 0, item.Id .. " has non-negative cost/income")
			seen[item.Id] = true
		end
	end)

	test("Config: unit unlocks and counters reference real things", function()
		for id, unit in pairs(Config.Units.Types) do
			if unit.Requires then
				check(Config.GetItem(unit.Requires) ~= nil, id .. " requires a real item")
			end
			check(unit.Health > 0 and unit.Damage > 0 and unit.AttackCooldown > 0, id .. " has positive stats")
			check((unit.Slots or 1) >= 1, id .. " uses at least one slot")
			if unit.Ranged then
				check((unit.ProjectileSpeed or 0) > 0, id .. " ranged unit needs ProjectileSpeed")
			end
		end
		for attacker, row in pairs(Config.Units.Counters) do
			check(Config.Units.Types[attacker] ~= nil, "counter attacker " .. attacker .. " exists")
			for defender, multiplier in pairs(row) do
				check(Config.Units.Types[defender] ~= nil, "counter defender " .. defender .. " exists")
				check(multiplier > 0, "counter multiplier is positive")
			end
		end
	end)

	test("Config: cosmetics, passes, packs and quests are valid", function()
		local slots = {}
		for _, slot in ipairs(Config.CosmeticSlots) do
			slots[slot] = true
		end
		for _, cosmetic in ipairs(Config.Cosmetics) do
			check(slots[cosmetic.Slot], cosmetic.Id .. " uses a real slot")
			if cosmetic.Unlock.Type == "Robux" then
				check(Config.Monetization.GamePasses[cosmetic.Unlock.GamePassKey or ""] ~= nil, cosmetic.Id .. " GamePassKey exists")
			elseif cosmetic.Unlock.Type == "Event" then
				check((cosmetic.Unlock.Price or 0) > 0, cosmetic.Id .. " event item has a price")
			end
		end
		for slot, id in pairs(Config.DefaultEquipped) do
			check(id == "None" or Config.GetCosmetic(id) ~= nil, "default " .. slot .. " cosmetic exists")
		end
		for _, pack in ipairs(Config.Monetization.CashPacks) do
			check(pack.Amount > 0 and pack.Price > 0, "cash pack " .. pack.Key .. " has amount + price")
		end
		local kinds = {
			RecruitUnits = true, RecruitKrampus = true, BuildMachines = true, BuyUpgrades = true, HoldPlaza = true,
			DefeatEnemies = true, CollectCash = true, PlayRounds = true, WinRound = true, CatchGifts = true,
		}
		for _, quest in ipairs(Config.Quests.Pool) do
			check(kinds[quest.Kind], quest.Id .. " has a known Kind (" .. tostring(quest.Kind) .. ")")
			check(quest.Goal > 0, quest.Id .. " goal is positive")
		end
		check(#Config.Quests.Pool >= Config.Quests.PerDay, "enough quests in the pool")
		eq(#Config.Daily.Rewards, 7, "7-day login calendar")
		local day7 = Config.Daily.Rewards[7]
		check(day7.Cosmetic == nil or Config.GetCosmetic(day7.Cosmetic) ~= nil, "day 7 cosmetic exists")
	end)

	test("Config: every client->server remote has a rate limit", function()
		for _, name in ipairs(Remotes.ClientToServer) do
			check(Config.RateLimits[name] ~= nil, "rate limit for " .. name)
		end
	end)

	test("Config: sound keys used by the code exist", function()
		local used = {
			"MusicCalm", "MusicBattle", "Wind", "Fireplace", "SleighBells", "PurchaseDing", "CashCollect", "CaptureChime",
			"Error", "GiftPop", "Fireworks", "Victory", "Click", "Hover", "Whoosh", "QuestComplete", "Rebirth", "Tick",
			"NutcrackerClack", "IceChime",
		}
		for _, key in ipairs(used) do
			check(Config.Sounds[key] ~= nil, "Config.Sounds." .. key)
		end
	end)

	test("Config: debug is off by default and studio-only", function()
		eq(Config.Debug.Enabled, false, "Config.Debug.Enabled ships as false")
		eq(Config.Debug.StudioOnly, true, "debug effects are Studio-only")
		eq(Config.IsDebug(), false, "IsDebug() is false while disabled")
		check(Config.Debug.Intermission <= Config.Round.Intermission, "debug intermission is shorter")
	end)

	test("Config: graphics presets scale Low <= Medium <= High", function()
		local low, medium, high = Config.Graphics.Low, Config.Graphics.Medium, Config.Graphics.High
		for _, key in ipairs({ "SnowRate", "TwinklePerStep", "ConfettiCount", "FireworkRockets", "DamageNumbers", "UnitFXDistance", "MaxUnitEmitters", "TreeDetailDistance", "TreeSwayDistance" }) do
			check(type(low[key]) == "number" and type(medium[key]) == "number" and type(high[key]) == "number", key .. " set in every preset")
			check(low[key] <= medium[key] and medium[key] <= high[key], key .. " grows with quality")
		end
		eq(low.UnitFX, false, "Low has no unit particles")
		eq(low.TreeLowTiers, true, "Low drops filler tree tiers")
		local mixTotal = 0
		for _, weight in pairs(Config.Trees.Mix) do
			mixTotal += weight
		end
		check(mixTotal > 0, "tree variety weights add up")
		check(Config.Trees.ScaleMin > 0 and Config.Trees.ScaleMin <= Config.Trees.ScaleMax, "tree scale range valid")
		check(Config.Units.GlobalCap >= 150, "server supports 150 units")
		check(Config.Units.AIStep <= 0.1 + 1e-9, "AI runs at ~10 Hz")
	end)

	-- CASH MATH --------------------------------------------------------
	test("Cash: Spend is safe", function()
		local ok, cash = GameMath.Spend(100, 30)
		check(ok and cash == 70, "100 - 30 = 70")
		ok, cash = GameMath.Spend(100, 100)
		check(ok and cash == 0, "can spend down to exactly 0")
		ok, cash = GameMath.Spend(100, 101)
		check(not ok and cash == 100, "can't overspend")
		ok, cash = GameMath.Spend(100, -50)
		check(not ok and cash == 100, "negative cost rejected")
		ok, cash = GameMath.Spend(100, 0 / 0)
		check(not ok and cash == 100, "NaN cost rejected")
		ok, cash = GameMath.Spend(100, math.huge)
		check(not ok and cash == 100, "infinite cost rejected")
		ok, cash = GameMath.Spend(100, ("10" :: any))
		check(not ok, "string cost rejected")
	end)

	test("Cash: income per tick", function()
		eq(GameMath.IncomePerTick({}, 0, 0, false), Config.Tycoon.BaseIncome, "no machines = base income")
		local conveyor = Config.GetItem("Conveyor")
		eq(GameMath.IncomePerTick({ Conveyor = true }, 0, 0, false), Config.Tycoon.BaseIncome + conveyor.Income, "conveyor adds its income")
		local all = ownedUpTo("NaughtyListVault")
		local base = GameMath.IncomePerTick(all, 0, 0, false)
		local value = Config.GetUpgrade("Value")
		near(GameMath.IncomePerTick(all, 5, 0, false), base * (1 + 5 * value.PerLevel), 0.001, "value level 5")
		near(GameMath.IncomePerTick(all, 0, 0, true), base * Config.Monetization.DoubleCashMultiplier, 0.001, "2x cash pass")
		near(GameMath.IncomePerTick(all, 0, 3, false), base * (1 + 3 * Config.Rebirth.MultiplierPerRebirth), 0.001, "3 rebirths")
	end)

	test("Cash: rebirth multiplier is capped", function()
		eq(GameMath.RebirthMultiplier(0), 1, "no rebirth = x1")
		local max = 1 + Config.Rebirth.MaxRebirths * Config.Rebirth.MultiplierPerRebirth
		near(GameMath.RebirthMultiplier(999), max, 0.0001, "capped at MaxRebirths")
		near(GameMath.RebirthMultiplier(-5), 1, 0.0001, "negative rebirths clamp to 0")
		check(GameMath.RebirthCost(1) > GameMath.RebirthCost(0), "rebirth cost grows")
	end)

	test("Cash: tick interval and unit cap", function()
		eq(GameMath.TickInterval(0), Config.Tycoon.TickSeconds, "speed 0 = base tick")
		check(GameMath.TickInterval(5) < GameMath.TickInterval(1), "speed upgrades shorten the tick")
		near(GameMath.TickInterval(100), Config.Tycoon.TickSeconds * Config.Tycoon.MinTickMultiplier, 0.0001, "tick never below the minimum")
		eq(GameMath.UnitCap(0), Config.Units.BaseCap, "base cap")
		eq(GameMath.UnitCap(2), Config.Units.BaseCap + 2 * Config.GetUpgrade("Capacity").PerLevel, "cap level 2")
	end)

	test("Cash: upgrade costs grow every level", function()
		for _, upgrade in ipairs(Config.Upgrades) do
			for level = 0, upgrade.MaxLevel - 2 do
				check(GameMath.UpgradeCost(upgrade, level + 1) > GameMath.UpgradeCost(upgrade, level), upgrade.Id .. " cost grows at level " .. level)
			end
		end
	end)

	test("Tycoon: requirements", function()
		local toyMaker = Config.GetItem("ToyMaker")
		check(not GameMath.RequirementsMet({}, toyMaker), "toy maker locked without conveyor")
		check(GameMath.RequirementsMet({ Conveyor = true }, toyMaker), "toy maker unlocked with conveyor")
		check(GameMath.RequirementsMet({}, Config.GetItem("Conveyor")), "conveyor has no requirement")
	end)

	-- FIRST 60 SECONDS (simulation) -------------------------------------
	test("Fun: first unit within 30 s, Toy Maker within 60 s", function()
		local cash = Config.Tycoon.StartingCash
		local stored = Config.Tycoon.CollectorStartAmount
		local owned: { [string]: boolean } = {}
		local conveyor = Config.GetItem("Conveyor")
		local toyMaker = Config.GetItem("ToyMaker")
		local elf = Config.Units.Types.NaughtyElf
		local firstUnitAt, toyMakerAt = nil, nil
		local t = 0
		while t <= 60 do
			-- the player collects every 5 seconds
			if t % 5 == 0 then
				cash += math.floor(stored)
				stored -= math.floor(stored)
			end
			if not owned.Conveyor and cash >= conveyor.Cost then
				cash -= conveyor.Cost
				owned.Conveyor = true
			end
			if not firstUnitAt and owned.Conveyor and cash >= elf.Cost then
				cash -= elf.Cost
				firstUnitAt = t
			end
			if not toyMakerAt and firstUnitAt and cash >= toyMaker.Cost then
				cash -= toyMaker.Cost
				owned.ToyMaker = true
				toyMakerAt = t
			end
			stored += GameMath.IncomePerTick(owned, 0, 0, false) / Config.Tycoon.TickSeconds -- per second
			t += 1
		end
		check(firstUnitAt ~= nil and firstUnitAt <= 30, "first unit by 30 s (got " .. tostring(firstUnitAt) .. ")")
		check(toyMakerAt ~= nil and toyMakerAt <= 60, "toy maker by 60 s (got " .. tostring(toyMakerAt) .. ")")
	end)

	-- COMBAT + BALANCE ----------------------------------------------------
	test("Combat: counters and charge", function()
		check(GameMath.Damage("NaughtyElf", "GingerbreadArcher") > GameMath.Damage("NaughtyElf", "NaughtyElf"), "elves hit archers harder")
		check(GameMath.Damage("GingerbreadArcher", "Krampus") > GameMath.Damage("GingerbreadArcher", "NaughtyElf"), "archers hit Krampus harder")
		local rider = Config.Units.Types.ReindeerRider
		near(GameMath.Damage("ReindeerRider", "NaughtyElf", true), rider.Damage * rider.ChargeMultiplier, 0.001, "charged rider hit")
		eq(GameMath.Damage("NotAUnit", "NaughtyElf"), 0, "unknown attacker deals 0")
		eq(GameMath.CounterMultiplier("NaughtyElf", "NaughtyElf"), 1, "neutral matchup = 1")
	end)

	test("Balance: every unit beats something and loses to something", function()
		for id in pairs(Config.Units.Types) do
			local strong, weak = Config.GetCounterInfo(id)
			check(#strong >= 1, id .. " has a unit it is strong against")
			check(#weak >= 1, id .. " has a unit it is weak against")
		end
	end)

	test("Balance: no unit is the best value against everything", function()
		-- Value = damage per second per Candy Cash against each defender.
		local ids = {}
		for id in pairs(Config.Units.Types) do
			table.insert(ids, id)
		end
		local bestAgainst = {}
		for _, defender in ipairs(ids) do
			local best, bestValue = nil, -1
			for _, attacker in ipairs(ids) do
				local value = GameMath.DPS(attacker, defender) / Config.Units.Types[attacker].Cost
				if value > bestValue then
					best, bestValue = attacker, value
				end
			end
			bestAgainst[defender] = best
		end
		-- Big units must still be best per ARMY SLOT somewhere (slots are capped).
		local bestPerSlot = {}
		for _, defender in ipairs(ids) do
			local best, bestValue = nil, -1
			for _, attacker in ipairs(ids) do
				local stats = Config.Units.Types[attacker]
				local value = (GameMath.DPS(attacker, defender) + stats.Health / 30) / (stats.Slots or 1)
				if value > bestValue then
					best, bestValue = attacker, value
				end
			end
			bestPerSlot[best] = true
		end
		local distinct = {}
		for _, best in pairs(bestAgainst) do
			distinct[best] = true
		end
		for best in pairs(bestPerSlot) do
			distinct[best] = true
		end
		local count = 0
		for _ in pairs(distinct) do
			count += 1
		end
		check(count >= 2, "at least two different units are 'best' in some situation (got " .. count .. ")")
	end)

	test("Balance: counters have teeth", function()
		local units = Config.Units.Types
		-- Krampus' chains (counter) take an elf down in at most two hits.
		check(GameMath.Damage("Krampus", "NaughtyElf") * 2 >= units.NaughtyElf.Health, "Krampus 2-shots an elf")
		-- A charging Rider (counter) one-shots an archer.
		check(GameMath.Damage("ReindeerRider", "GingerbreadArcher", true) >= units.GingerbreadArcher.Health, "Rider charge one-shots an archer")
		-- Archers out-range every melee unit by a lot.
		for id, unit in pairs(units) do
			if not unit.Ranged then
				check(units.GingerbreadArcher.AttackRange >= unit.AttackRange * 3, "archer out-ranges " .. id)
			end
		end
		-- 6 elves are cheaper than one Krampus (swarm vs boss is a real choice).
		check(units.NaughtyElf.Cost * 6 < units.Krampus.Cost, "6 elves cost less than a Krampus")
		-- Krampus is the best tank per slot, elves the best DPS per cash.
		local function hpPerSlot(id)
			return units[id].Health / (units[id].Slots or 1)
		end
		for id in pairs(units) do
			if id ~= "Krampus" then
				check(hpPerSlot("Krampus") >= hpPerSlot(id), "Krampus has the most HP per slot vs " .. id)
				check(GameMath.DPS("NaughtyElf", "SnowmanBrute") / units.NaughtyElf.Cost >= GameMath.DPS(id, "SnowmanBrute") / units[id].Cost * 0.99
					or id == "GingerbreadArcher", "elves are top DPS-per-cash vs neutral targets (" .. id .. ")")
			end
		end
	end)

	test("Units: seven units in a clean unlock order", function()
		local list = Config.GetUnitList()
		eq(#list, 7, "seven unit types")
		for i, entry in ipairs(list) do
			eq(entry.Data.Order, i, entry.Id .. " has a unique Order")
		end
		local function unlockIndex(unitId: string): number
			local requires = Config.Units.Types[unitId].Requires
			if not requires then
				return 0
			end
			for i, item in ipairs(Config.Tycoon.Items) do
				if item.Id == requires then
					return i
				end
			end
			return math.huge
		end
		check(unlockIndex("NutcrackerSoldier") > unlockIndex("SnowmanBrute"), "Nutcracker unlocks after the Snowman Brute")
		check(unlockIndex("IceWitch") > unlockIndex("GingerbreadArcher"), "Ice Witch unlocks after the Gingerbread Archer")
		local skin = Config.GetCosmetic("RoyalGuardNutcracker")
		check(skin ~= nil and skin.Slot == "UnitSkin" and Config.Units.Types[skin.UnitType] ~= nil, "Royal Guard skin targets a real unit")
	end)

	test("Units: Nutcracker and Ice Witch roles and counters", function()
		local units = Config.Units.Types
		local nut, witch = units.NutcrackerSoldier, units.IceWitch
		check(nut.Health >= units.SnowmanBrute.Health, "Nutcracker is a high-health front-liner")
		check(nut.WalkSpeed < units.NaughtyElf.WalkSpeed and nut.WalkSpeed > units.SnowmanBrute.WalkSpeed, "Nutcracker is medium-slow")
		check(nut.Health / nut.Slots < units.Krampus.Health / units.Krampus.Slots, "Krampus still tankiest per slot")
		for id, unit in pairs(units) do
			if id ~= "IceWitch" then
				check(witch.AttackRange > unit.AttackRange, "Ice Witch out-ranges " .. id)
			end
		end
		check(witch.Health < units.GingerbreadArcher.Health, "Ice Witch is fragile")
		check(witch.AttackCooldown > units.GingerbreadArcher.AttackCooldown, "Ice Witch attacks slowly")
		-- Nutcracker beats Elves and Archers, loses to Krampus.
		check(GameMath.CounterMultiplier("NutcrackerSoldier", "NaughtyElf") > 1, "Nutcracker counters elves")
		check(GameMath.CounterMultiplier("NutcrackerSoldier", "GingerbreadArcher") > 1, "Nutcracker counters archers")
		check(GameMath.CounterMultiplier("Krampus", "NutcrackerSoldier") > 1, "Krampus counters the Nutcracker")
		check(GameMath.TimeToKill("NutcrackerSoldier", "NaughtyElf", 1) < GameMath.TimeToKill("NaughtyElf", "NutcrackerSoldier", 3), "one Nutcracker drops an elf faster than 3 elves drop it")
		-- Ice Witch beats slow tanks, weak vs Riders and Elves that reach her.
		check(GameMath.CounterMultiplier("IceWitch", "SnowmanBrute") > 1, "Witch counters Snowman Brutes")
		check(GameMath.CounterMultiplier("IceWitch", "NutcrackerSoldier") > 1, "Witch counters Nutcrackers")
		check(GameMath.CounterMultiplier("ReindeerRider", "IceWitch") > 1, "Riders counter Witches")
		check(GameMath.CounterMultiplier("NaughtyElf", "IceWitch") > 1, "Elves counter Witches")
		check(GameMath.Damage("ReindeerRider", "IceWitch", true) >= witch.Health, "a charging Rider one-shots a Witch")
	end)

	test("Units: Ice Witch slow never stacks or chain-freezes", function()
		local slow = Config.Units.Slow
		near(slow.Amount, 0.3, 0.0001, "30% slow")
		eq(slow.Duration, 2, "2 second slow")
		eq(slow.ImmuneAfter, 3, "3 seconds of immunity after it ends")
		local applied, untilT, immune = GameMath.TrySlow(nil, nil, 10)
		check(applied and untilT == 12 and immune == 15, "first hit slows until 12, immune until 15")
		near(GameMath.SlowMultiplier(untilT, 11), 1 - slow.Amount, 0.0001, "slowed speed while active")
		eq(GameMath.SlowMultiplier(untilT, 12), 1, "full speed when it ends")
		local again, untilB = GameMath.TrySlow(untilT, immune, 11)
		check(not again and untilB == 12, "a second hit neither stacks nor refreshes")
		again = GameMath.TrySlow(untilT, immune, 13.5)
		check(not again, "immune for 3 s after the slow ends")
		again, untilB = GameMath.TrySlow(untilT, immune, 15)
		check(again and untilB == 17, "can be slowed again after immunity")
		-- Slowed time is capped at Duration / (Duration + ImmuneAfter) of any stretch.
		local slowedTime, t, su, iu = 0, 0, nil, nil
		while t < 60 do
			_, su, iu = GameMath.TrySlow(su, iu, t) -- a witch hits every 0.1 s
			if GameMath.SlowMultiplier(su, t) < 1 then
				slowedTime += 0.1
			end
			t += 0.1
		end
		check(slowedTime <= 60 * slow.Duration / (slow.Duration + slow.ImmuneAfter) + 2.1, "constant fire slows at most ~40% of the time")
		check(1 - GameMath.SlowMultiplier(math.huge, 0) <= slow.MaxAmount + 1e-9, "slow is capped by MaxAmount")
	end)

	-- KING OF THE HILL ----------------------------------------------------
	test("Capture: controller rules", function()
		local id, contested, tie = GameMath.ComputeController({})
		check(id == 0 and not contested and not tie, "empty plaza: nobody")
		id, contested = GameMath.ComputeController({ [1] = 3 })
		check(id == 1 and not contested, "only one army: controls")
		id, contested, tie = GameMath.ComputeController({ [1] = 3, [2] = 3 })
		check(id == 0 and contested and tie, "tie: nobody scores, contested")
		id, contested = GameMath.ComputeController({ [1] = 4, [2] = 3 })
		check(id == 1 and contested, "most units wins, contested")
		id = GameMath.ComputeController({ [1] = 0, [2] = 2 })
		eq(id, 2, "zero-count entries are ignored")
		id = GameMath.ComputeController({ [1] = 2, [2] = 5, [3] = 5 })
		eq(id, 0, "tie at the top beats a smaller army")
	end)

	test("Capture: points over a simulated minute", function()
		local points = {}
		for second = 1, 60 do
			local counts
			if second <= 20 then
				counts = { [1] = 5 }
			elseif second <= 40 then
				counts = { [1] = 3, [2] = 3 }
			else
				counts = { [2] = 4, [1] = 1 }
			end
			local controller = GameMath.ComputeController(counts)
			if controller ~= 0 then
				points[controller] = (points[controller] or 0) + GameMath.CapturePoints()
			end
		end
		eq(points[1], 20 * Config.Capture.PointsPerSecond, "player 1 scored for 20 s")
		eq(points[2], 20 * Config.Capture.PointsPerSecond, "player 2 scored for 20 s, nobody during the tie")
		eq(GameMath.CapturePoints(true), GameMath.CapturePoints(false), "2x Points pass never boosts capture points")
	end)

	-- PROGRESSION -----------------------------------------------------------
	test("XP: levels", function()
		local level, xp, gained = GameMath.AddXP(1, 0, Config.XPForLevel(1))
		check(level == 2 and xp == 0 and gained == 1, "exact XP for one level")
		level, xp, gained = GameMath.AddXP(1, 0, 0)
		check(level == 1 and gained == 0, "0 XP does nothing")
		level, xp, gained = GameMath.AddXP(1, 0, -50)
		check(level == 1 and xp == 0, "negative XP does nothing")
		level, xp, gained = GameMath.AddXP(1, 0, 10 ^ 9)
		check(gained <= 100 and level <= 101, "huge XP is bounded (no infinite loop)")
		eq(GameMath.XPMultiplier(true, false), Config.Monetization.DoublePointsXPMultiplier, "2x XP pass")
		near(GameMath.XPMultiplier(false, true), 1 + Config.Monetization.VipXPBonus, 0.0001, "VIP XP bonus")
		check(Config.XPForLevel(10) > Config.XPForLevel(2), "XP curve grows")
	end)

	test("Daily: streak calendar", function()
		local now = 1_800_000_000
		local ready, _, streak, day = GameMath.DailyState(0, 0, now)
		check(ready and streak == 0 and day == 1, "new player: day 1 ready")
		ready, _, _, day = GameMath.DailyState(now - 21 * 3600, 3, now)
		check(ready and day == 4, "next day after 21h: day 4")
		local secondsLeft
		ready, secondsLeft = GameMath.DailyState(now - 3600, 3, now)
		check(not ready and secondsLeft > 0, "claimed an hour ago: not ready")
		ready, _, streak, day = GameMath.DailyState(now - 72 * 3600, 5, now)
		check(ready and streak == 0 and day == 1, "missed 3 days: streak resets")
		_, _, _, day = GameMath.DailyState(now - 21 * 3600, 7, now)
		eq(day, 1, "calendar loops after day 7")
		check(GameMath.DailyReward(99) ~= nil, "out-of-range day is clamped")
	end)

	test("Quests: daily pick", function()
		local a = GameMath.PickQuests(20000, 12345, Config.Quests.PerDay)
		local b = GameMath.PickQuests(20000, 12345, Config.Quests.PerDay)
		eq(#a, Config.Quests.PerDay, "right number of quests")
		local same, unique = true, {}
		for i, id in ipairs(a) do
			if b[i] ~= id then
				same = false
			end
			check(Config.GetQuest(id) ~= nil, id .. " is a real quest")
			check(not unique[id], "no duplicate quest " .. id)
			unique[id] = true
		end
		check(same, "same day + player = same quests")
		eq(GameMath.DayNumber(86400 * 3 + 5), 3, "day number")
	end)

	-- UTIL ------------------------------------------------------------------
	test("Util: formatting", function()
		eq(Util.FormatNumber(1234567), "1,234,567", "thousands separators")
		eq(Util.FormatNumber(-1500), "-1,500", "negative numbers")
		eq(Util.FormatNumber(999), "999", "small numbers")
		eq(Util.FormatTime(125), "2:05", "m:ss")
		eq(Util.FormatTime(-3), "0:00", "negative time clamps")
		local reconciled = Util.Reconcile({ A = 1 }, { A = 5, B = { C = 2 } })
		check(reconciled.A == 1 and reconciled.B.C == 2, "reconcile keeps values and adds missing keys")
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
