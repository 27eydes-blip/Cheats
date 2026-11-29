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

-- Item levels with every item up to `itemId` at `level`.
local function levelsUpTo(itemId: string, level: number?)
	local levels = {}
	for _, item in ipairs(Config.Tycoon.Items) do
		levels[item.Id] = level or 1
		if item.Id == itemId then
			break
		end
	end
	return levels
end

local function allMaxed()
	return levelsUpTo(Config.Tycoon.Items[#Config.Tycoon.Items].Id, Config.Tycoon.MaxLevel)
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

	test("Sound: slots, pitch variation and music layers", function()
		-- Slots get real IDs pasted in over time, so count the placeholders
		-- instead of assuming every slot is still empty.
		local total, placeholders = 0, 0
		for key, info in pairs(Config.Sounds) do
			total += 1
			local rawId: any = info.Id
			check((type(rawId) == "string" or type(rawId) == "number") and type(info.Volume) == "number", key .. " slot has Id + Volume")
			local id = tostring(rawId or "")
			if id == "" or id == "0" or id == "rbxassetid://0" then
				placeholders += 1
				check(not Util.IsSoundSet(key), key .. " placeholder is never played")
			end
			check(info.Category == "Music" or info.Category == "Ambient" or info.Category == "SFX" or info.Category == "UI", key .. " has a category")
			check(info.Volume >= 0 and info.Volume <= 1, key .. " volume 0..1")
		end
		check(total >= 30, "named slots for every sound (" .. total .. ")")
		local empty = Config.EmptySoundSlots()
		eq(#empty, placeholders, "/sounds reports exactly the placeholder slots")
		for i = 2, #empty do
			check(empty[i - 1] <= empty[i], "the empty list is sorted")
		end
		eq(Util.RandomPitch("Hit", 0.5), 1, "middle roll = normal pitch")
		near(Util.RandomPitch("Hit", 1), 1 + Config.Sounds.Hit.Pitch, 1e-9, "top roll = +spread")
		near(Util.RandomPitch("Click", 0), 1 - Config.SoundPitch.UI, 1e-9, "UI uses the category spread")
		eq(Util.RandomPitch("MusicCalm", 1), 1, "music never changes pitch randomly")
		local lobby = GameMath.MusicLayerMix("Intermission", false, false, false)
		check(lobby.MusicLobby == 1 and lobby.MusicCalm == 0, "intermission plays the lobby layer")
		local calm = GameMath.MusicLayerMix("Playing", false, false, false)
		check(calm.MusicCalm == 1 and calm.MusicBattle == 0, "quiet round: calm only")
		local fight = GameMath.MusicLayerMix("Playing", true, true, true)
		check(fight.MusicBattle == 1 and fight.MusicFinal == 1 and fight.MusicBoss == 1 and fight.MusicCalm < 1, "contested + final + boss stack their layers")
		for key in pairs(fight) do
			check(Config.Sounds[key] ~= nil and Config.Sounds[key].Category == "Music", key .. " is a music slot")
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
		eq(GameMath.IncomePerTick({}, 0, false), Config.Tycoon.BaseIncome, "no items = base income")
		local conveyor = Config.GetItem("Conveyor")
		eq(GameMath.IncomePerTick({ Conveyor = 1 }, 0, false), Config.Tycoon.BaseIncome + conveyor.Income, "conveyor Lv1 adds its income")
		eq(GameMath.IncomePerTick({ Conveyor = 3 }, 0, false), Config.Tycoon.BaseIncome + conveyor.Income * 3, "income scales with level")
		local all = allMaxed()
		local raw = Config.Tycoon.BaseIncome
		for _, item in ipairs(Config.Tycoon.Items) do
			raw += item.Income * Config.Tycoon.MaxLevel
		end
		local base = GameMath.IncomePerTick(all, 0, false)
		near(base, raw * (1 + Config.Tycoon.BuffCaps.Income), 0.001, "maxed income uses the capped income buff")
		near(GameMath.IncomePerTick(all, 0, true), base * Config.Monetization.DoubleCashMultiplier, 0.001, "2x cash pass")
		near(GameMath.IncomePerTick(all, 3, false), base * (1 + 3 * Config.Rebirth.MultiplierPerRebirth), 0.001, "3 rebirths")
	end)

	test("Cash: rebirth multiplier is capped", function()
		eq(GameMath.RebirthMultiplier(0), 1, "no rebirth = x1")
		local max = 1 + Config.Rebirth.MaxRebirths * Config.Rebirth.MultiplierPerRebirth
		near(GameMath.RebirthMultiplier(999), max, 0.0001, "capped at MaxRebirths")
		near(GameMath.RebirthMultiplier(-5), 1, 0.0001, "negative rebirths clamp to 0")
		check(GameMath.RebirthCost(1) > GameMath.RebirthCost(0), "rebirth cost grows")
	end)

	-- TYCOON: 20 ITEMS ---------------------------------------------------
	test("Tycoon: 20 items in 4 tiers of 5, unlocking in order", function()
		local items = Config.Tycoon.Items
		eq(#items, 20, "20 items per workshop")
		local perTier = {}
		for i, item in ipairs(items) do
			perTier[item.Tier] = (perTier[item.Tier] or 0) + 1
			if i > 1 then
				check(item.Tier >= items[i - 1].Tier, item.Id .. " tier order")
				eq(item.Requires[1], items[i - 1].Id, item.Id .. " requires the item before it")
			else
				eq(#item.Requires, 0, "first item needs nothing")
			end
			check(item.Icon ~= nil and item.Description ~= nil, item.Id .. " has an icon and description")
			check(item.Income > 0 or next(item.Buffs) ~= nil, item.Id .. " gives a real benefit")
			for key in pairs(item.Buffs) do
				check(Config.Tycoon.BuffCaps[key] ~= nil, item.Id .. " buff " .. key .. " has a cap")
			end
		end
		for tier = 1, 4 do
			eq(perTier[tier], 5, "tier " .. tier .. " has 5 items")
		end
	end)

	test("Tycoon: cost scaling (~1.32x per item, 1.6x tier jump, 1.6x per level)", function()
		local items = Config.Tycoon.Items
		local curve = Config.Tycoon.CostCurve
		for i, item in ipairs(items) do
			local target = GameMath.CurveCost(i, item.Tier)
			check(math.abs(item.Cost - target) / target <= 0.12, string.format("%s costs %d, curve says %.0f", item.Id, item.Cost, target))
			if i > 1 then
				check(item.Cost > items[i - 1].Cost, item.Id .. " costs more than the item before it")
				if item.Tier > items[i - 1].Tier then
					near(item.Cost / items[i - 1].Cost, curve.StepPerItem * curve.TierJump, 0.35, item.Id .. " starts a tier ~1.6x above the normal step")
				end
			end
			eq(GameMath.ItemCost(item, 1), item.Cost, item.Id .. " level 1 = base price")
			near(GameMath.ItemCost(item, 2) / item.Cost, 1.6, 0.02, item.Id .. " level 2 = 1.6x")
			near(GameMath.ItemCost(item, 3) / GameMath.ItemCost(item, 2), 1.6, 0.03, item.Id .. " level 3 = 1.6x level 2")
		end
		-- Average tier price grows ~6x per tier (5 steps of 1.32 x the 1.6 jump).
		local function tierAverage(tier)
			local sum, n = 0, 0
			for _, item in ipairs(items) do
				if item.Tier == tier then
					sum += item.Cost
					n += 1
				end
			end
			return sum / n
		end
		for tier = 2, 4 do
			near(tierAverage(tier) / tierAverage(tier - 1), curve.StepPerItem ^ 5 * curve.TierJump, 1.0, "tier " .. tier .. " average price ratio")
		end
	end)

	test("Tycoon: unlock order and max level (server rules)", function()
		local ok, nextLevel, reason = GameMath.NextLevel({}, "Conveyor")
		check(ok and nextLevel == 1, "Conveyor can be built first")
		ok, _, reason = GameMath.NextLevel({}, "ToyMaker")
		check(not ok and reason == "locked", "Toy Maker is locked until the Conveyor is built")
		ok, nextLevel = GameMath.NextLevel({ Conveyor = 1 }, "ToyMaker")
		check(ok and nextLevel == 1, "Toy Maker unlocks after the Conveyor")
		ok, nextLevel = GameMath.NextLevel({ Conveyor = 1 }, "Conveyor")
		check(ok and nextLevel == 2, "Conveyor can be upgraded to Lv2")
		ok, _, reason = GameMath.NextLevel({ Conveyor = 3 }, "Conveyor")
		check(not ok and reason == "maxed", "Lv3 is the max")
		ok, _, reason = GameMath.NextLevel({}, "ChristmasTreeThrone")
		check(not ok and reason == "locked", "can't skip to the last item")
		ok, nextLevel = GameMath.NextLevel(levelsUpTo("SantasOffice"), "ChristmasTreeThrone")
		check(ok and nextLevel == 1, "last item unlocks after the 19th")
		ok, _, reason = GameMath.NextLevel({}, "NotAnItem")
		check(not ok and reason == "unknown", "unknown item rejected")
		-- Upgrading never needs the next item, only the item itself.
		ok, nextLevel = GameMath.NextLevel({ Conveyor = 1, ToyMaker = 2 }, "ToyMaker")
		check(ok and nextLevel == 3, "upgrade an owned item")
	end)

	test("Tycoon: buff stacking caps keep fights fair", function()
		local caps = Config.Tycoon.BuffCaps
		local none = GameMath.ItemBuffs({})
		for key in pairs(caps) do
			eq(none[key], 0, key .. " is 0 with no items")
		end
		local maxed = GameMath.ItemBuffs(allMaxed())
		for key, cap in pairs(caps) do
			check(maxed[key] <= cap + 1e-9, key .. " never exceeds its cap")
			check(maxed[key] > 0, key .. " is reachable")
		end
		check(caps.Damage <= 0.2 and caps.Health <= 0.2, "combat buffs stay small (<= 20%)")
		near(maxed.Income, caps.Income, 1e-9, "every income buff together hits the income cap")
		near(maxed.Damage, caps.Damage, 1e-9, "Training Yard + Throne clamp at the damage cap")
		eq(GameMath.UnitCap(allMaxed()), math.min(Config.Units.BaseCap + caps.UnitCap, Config.Units.PerPlayerHardCap), "unit cap from the Barracks item")
		eq(GameMath.UnitCap({}), Config.Units.BaseCap, "base unit cap")
		local health, damage = GameMath.UnitMultipliers(maxed, "SnowmanBrute")
		check(health <= 1 + caps.Health + caps.SnowmanHealth + 1e-9, "snowman health capped")
		near(damage, 1 + maxed.Damage, 1e-9, "snowman damage = general damage buff")
		local kHealth, kDamage = GameMath.UnitMultipliers(maxed, "Krampus")
		check(kDamage <= 1 + caps.Damage + caps.KrampusDamage + 1e-9 and kHealth <= 1 + caps.Health + 1e-9, "Krampus buffs capped")
		-- A maxed player vs a fresh one: at most ~+32% effective strength.
		local _, elfDamage = GameMath.UnitMultipliers(maxed, "NaughtyElf")
		local elfHealth = GameMath.UnitMultipliers(maxed, "NaughtyElf")
		check(elfDamage * elfHealth <= 1.33, "a fully upgraded army is at most ~1.32x as strong")
	end)

	test("Tycoon: workshop level rises with upgrades", function()
		eq(GameMath.WorkshopLevel({}), 1, "fresh workshop is level 1")
		local thresholds = Config.Tycoon.WorkshopLevels
		for i = 2, #thresholds do
			check(thresholds[i] > thresholds[i - 1], "workshop thresholds increase")
		end
		eq(GameMath.TotalLevels(allMaxed()), #Config.Tycoon.Items * Config.Tycoon.MaxLevel, "60 levels in total")
		eq(GameMath.WorkshopLevel(allMaxed()), #thresholds, "maxed workshop reaches the top level")
		check(thresholds[#thresholds] <= #Config.Tycoon.Items * Config.Tycoon.MaxLevel, "top workshop level is reachable")
		eq(GameMath.WorkshopLevel(levelsUpTo("CandyCanePress", 2)), 2, "tier 1 at Lv2 (10 levels) = workshop Lv2")
	end)

	test("Tycoon: rebirth resets the plot state", function()
		local old = GameMath.NewTycoonState()
		old.Levels = allMaxed()
		old.Cash = 99999
		old.Stored = 1234
		local fresh = GameMath.NewTycoonState()
		check(fresh ~= old and fresh.Levels ~= old.Levels, "a new state shares no tables with the old one")
		eq(next(fresh.Levels), nil, "no items after a rebirth")
		eq(fresh.Cash, 0, "cash starts from 0 (StartingCash is added by TycoonManager)")
		eq(GameMath.WorkshopLevel(fresh.Levels), 1, "workshop back to level 1")
		eq(GameMath.UnitCap(fresh.Levels), Config.Units.BaseCap, "unit cap back to base")
		eq(GameMath.IncomePerTick(fresh.Levels, 1, false), Config.Tycoon.BaseIncome * GameMath.RebirthMultiplier(1), "only base income x the new rebirth bonus")
		local buffs = GameMath.ItemBuffs(fresh.Levels)
		eq(buffs.Income + buffs.Damage + buffs.SpawnSpeed + buffs.UnitCap, 0, "all item buffs cleared")
		local ok, _, reason = GameMath.NextLevel(fresh.Levels, "ToyMaker")
		check(not ok and reason == "locked", "unlock order starts over")
		eq(Config.GetItem(Config.Rebirth.RequiresItem).Tier, 3, "rebirth needs a tier 3 item")
	end)

	test("Tycoon: item benefit text", function()
		eq(GameMath.ItemBenefit(Config.GetItem("Conveyor"), 2), "+6 🍬/tick", "income text")
		eq(GameMath.ItemBenefit(Config.GetItem("BarracksWing"), 3), "+9 army slots", "unit cap text")
		eq(GameMath.ItemBenefit(Config.GetItem("TrainingYard"), 1), "+4% unit damage", "damage text")
	end)

	test("Economy: a 10-minute round reaches tier 4 but doesn't max everything early", function()
		-- Greedy player: collects every 5 s, always buys the cheapest available level.
		local levels: { [string]: number } = {}
		local cash, stored = Config.Tycoon.StartingCash, Config.Tycoon.CollectorStartAmount
		local tierReached, fullAt = { [1] = 0 }, nil
		for t = 0, 600 do
			if t % 5 == 0 then
				cash += stored
				stored = 0
				local bought = true
				while bought do
					bought = false
					local bestId, bestCost = nil, math.huge
					for _, item in ipairs(Config.Tycoon.Items) do
						local ok, nextLevel = GameMath.NextLevel(levels, item.Id)
						if ok then
							local cost = GameMath.ItemCost(item, nextLevel)
							if cost < bestCost then
								bestId, bestCost = item.Id, cost
							end
						end
					end
					if bestId and cash >= bestCost then
						cash -= bestCost
						levels[bestId] = (levels[bestId] or 0) + 1
						local tier = Config.GetItem(bestId).Tier
						tierReached[tier] = tierReached[tier] or t
						bought = true
					end
				end
				if not fullAt and GameMath.TotalLevels(levels) == 60 then
					fullAt = t
				end
			end
			stored += GameMath.IncomePerTick(levels, 0, false) / Config.Tycoon.TickSeconds
		end
		check(tierReached[2] ~= nil and tierReached[2] <= 90, "tier 2 within 1.5 min (got " .. tostring(tierReached[2]) .. ")")
		check(tierReached[3] ~= nil and tierReached[3] <= 300, "tier 3 within 5 min (got " .. tostring(tierReached[3]) .. ")")
		check(tierReached[4] ~= nil and tierReached[4] <= 540, "tier 4 within 9 min (got " .. tostring(tierReached[4]) .. ")")
		check(fullAt == nil or fullAt >= 480, "maxing all 20 items takes most of the round (got " .. tostring(fullAt) .. ")")
	end)

	-- FIRST 60 SECONDS (simulation) -------------------------------------
	test("Fun: first 3 items + first unit within 30 s", function()
		local cash = Config.Tycoon.StartingCash
		local stored = Config.Tycoon.CollectorStartAmount
		local levels: { [string]: number } = {}
		local elf = Config.Units.Types.NaughtyElf
		local tutorialItems = { "Conveyor", "ToyMaker", "PresentWrapper" }
		local firstUnitAt, threeItemsAt = nil, nil
		local t = 0
		while t <= 60 do
			if t % 5 == 0 then -- the player collects every 5 seconds
				cash += math.floor(stored)
				stored -= math.floor(stored)
			end
			for _, id in ipairs(tutorialItems) do
				local ok, nextLevel = GameMath.NextLevel(levels, id)
				local cost = GameMath.ItemCost(Config.GetItem(id), nextLevel)
				if ok and nextLevel == 1 and cash >= cost then
					cash -= cost
					levels[id] = 1
				end
			end
			if not threeItemsAt and levels.PresentWrapper == 1 then
				threeItemsAt = t
			end
			if not firstUnitAt and levels.Conveyor and cash >= elf.Cost then
				cash -= elf.Cost
				firstUnitAt = t
			end
			stored += GameMath.IncomePerTick(levels, 0, false) / Config.Tycoon.TickSeconds -- per second
			t += 1
		end
		check(threeItemsAt ~= nil and threeItemsAt <= 30, "first 3 tutorial items by 30 s (got " .. tostring(threeItemsAt) .. ")")
		check(firstUnitAt ~= nil and firstUnitAt <= 30, "first unit by 30 s (got " .. tostring(firstUnitAt) .. ")")
	end)

	test("Fun: the whole tutorial fits in the first 2 minutes", function()
		-- Tutorial order: Conveyor, collect, Toy Maker, Present Wrapper, an elf,
		-- (march), Conveyor Lv2. The player collects every 5 s.
		local cash, stored = Config.Tycoon.StartingCash, Config.Tycoon.CollectorStartAmount
		local levels: { [string]: number } = {}
		local plan = {
			{ "Conveyor", 1 }, { "ToyMaker", 1 }, { "PresentWrapper", 1 }, { "Elf", 0 }, { "Conveyor", 2 },
		}
		local done, finishedAt = 0, nil
		for t = 0, 120 do
			if t % 5 == 0 then
				cash += math.floor(stored)
				stored -= math.floor(stored)
			end
			local nextStep = plan[done + 1]
			if nextStep then
				local cost = nextStep[1] == "Elf" and Config.Units.Types.NaughtyElf.Cost or GameMath.ItemCost(Config.GetItem(nextStep[1]), nextStep[2])
				if cash >= cost then
					cash -= cost
					if nextStep[1] ~= "Elf" then
						levels[nextStep[1]] = nextStep[2]
					end
					done += 1
					if done == #plan then
						finishedAt = t
					end
				end
			end
			stored += GameMath.IncomePerTick(levels, 0, false) / Config.Tycoon.TickSeconds
		end
		check(finishedAt ~= nil and finishedAt <= 60, "every tutorial purchase is affordable within a minute (got " .. tostring(finishedAt) .. ")")
		check(#Config.Tips >= 8, "enough tips for the menu and loading screen")
		for _, tip in ipairs(Config.Tips) do
			check(#tip <= 90, "tip fits one line: " .. tip)
		end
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

	-- CENTER-FIGHT DRAMA ----------------------------------------------------
	test("Drama: final minute doubles capture points", function()
		local base = GameMath.CapturePoints(false, false)
		eq(GameMath.CapturePoints(false, true), base * Config.FinalMinute.PointsMultiplier, "final minute = x2 points")
		eq(GameMath.CapturePoints(true, false), base, "2x Points pass still never boosts capture points")
		check(GameMath.IsFinalMinute(60, true) and GameMath.IsFinalMinute(1, true), "last 60 s are the final minute")
		check(not GameMath.IsFinalMinute(61, true) and not GameMath.IsFinalMinute(30, false) and not GameMath.IsFinalMinute(0, true), "not before, not between rounds")
		-- Holding the plaza the whole final minute is worth 2 normal minutes.
		local total = 0
		for t = Config.FinalMinute.Seconds, 1, -1 do
			total += GameMath.CapturePoints(false, GameMath.IsFinalMinute(t, true))
		end
		eq(total, Config.FinalMinute.Seconds * base * Config.FinalMinute.PointsMultiplier, "a held final minute")
	end)

	test("Drama: streak callouts", function()
		eq(GameMath.StreakCallout(2, "NaughtyElf"), "DOUBLE ELF RUSH!", "double elf rush")
		eq(GameMath.StreakCallout(3, "Krampus"), "TRIPLE KRAMPUS SMASH!", "triple krampus")
		eq(GameMath.StreakCallout(1, "NaughtyElf"), nil, "a single kill isn't a streak")
		eq(GameMath.StreakCallout(6, "NaughtyElf"), nil, "only announced sizes shout")
		eq(GameMath.StreakCallout(2, "Unknown"), "DOUBLE TAKEDOWN!", "fallback verb")
		for id in pairs(Config.Units.Types) do
			check(Config.Callouts.Verb[id] ~= nil, id .. " has a streak verb")
		end
	end)

	test("Drama: plaza events never repeat and follow the weights", function()
		local counts, last, repeats = {}, nil, 0
		local random = Random.new(7)
		for _ = 1, 3000 do
			local name = GameMath.PickPlazaEvent(random:NextNumber(), last)
			if name == last then
				repeats += 1
			end
			counts[name] = (counts[name] or 0) + 1
			last = name
		end
		eq(repeats, 0, "no event twice in a row (3000 picks)")
		for name, weight in pairs(Config.PlazaEvents.Weights) do
			check((counts[name] or 0) > 300, name .. " happens (" .. tostring(counts[name]) .. "/3000)")
			check(weight > 0, name .. " has a weight")
		end
		check(Config.PlazaEvents.MinGap <= Config.PlazaEvents.MaxGap, "event gap range valid")
		local events = 0
		local t = Config.PlazaEvents.FirstAt
		while t < Config.Round.Duration - Config.PlazaEvents.NoneInLastSeconds do
			events += 1
			t += Config.PlazaEvents.MinGap
		end
		check(events >= 3 and events <= 5, "3-5 events in a 10 minute round (got " .. events .. ")")
	end)

	test("Drama: Frost Giant", function()
		local giant = Config.Bosses.FrostGiant
		check(GameMath.BossHealth("FrostGiant", 8) > GameMath.BossHealth("FrostGiant", 1), "more players = tougher giant")
		eq(GameMath.BossHealth("FrostGiant", 0), giant.Health + giant.HealthPerPlayer, "at least one player's worth")
		check(GameMath.Damage("FrostGiant", "NaughtyElf", false, giant) == giant.Damage, "boss damage uses its own stats")
		eq(GameMath.Damage("FrostGiant", "NaughtyElf"), 0, "without stats an unknown attacker deals 0")
		check(giant.OwnerId ~= Config.Neutral.OwnerId and giant.OwnerId < 0, "the giant is its own neutral team")
		check(Config.Neutral.OwnerId < -8 and giant.OwnerId < -8, "pseudo team ids never collide with Studio test players (-1..-8)")
		check(giant.Lifetime >= 45 and giant.Lifetime <= 120, "the giant leaves on its own")
		-- 8 elves (one player's base army) need well under its lifetime to beat it.
		local hp = GameMath.BossHealth("FrostGiant", 2)
		check(GameMath.TimeToKill("NaughtyElf", "NaughtyElf", 1) > 0 and hp / (GameMath.DPS("NaughtyElf", "SnowmanBrute") * 8) < giant.Lifetime, "8 elves can beat a 2-player giant in time")
	end)

	test("Balance: plaza events reward without flooding the economy", function()
		local rain = Config.PlazaEvents.PresentRain
		local giant = Config.Bosses.FrostGiant
		-- Mid-game income: every tier 1 + 2 item at Lv1, ~40 ticks per minute.
		local midLevels = {}
		for _, item in ipairs(Config.Tycoon.Items) do
			if item.Tier <= 2 then
				midLevels[item.Id] = 1
			end
		end
		local perMinute = GameMath.IncomePerTick(midLevels, 0, false) * 60 / Config.Tycoon.TickSeconds
		check(rain.Count * rain.Cash <= perMinute * 1.5, "a whole Present Rain is worth <= 1.5 min of mid-game income")
		check(giant.RewardCash <= perMinute, "the giant's cash reward is <= 1 min of mid-game income")
		check(giant.RewardPoints <= Config.Capture.PointsPerSecond * 30, "the giant's points are worth <= 30 s of holding the plaza")
		check(Config.FinalMinute.PointsMultiplier <= 2, "the final minute can't more than double points")
		-- Event cadence leaves room to fight: at most one event per ~1.5 minutes.
		check(Config.PlazaEvents.MinGap >= 90, "events at least 90 s apart")
		check(Config.Blizzard.Duration < Config.PlazaEvents.MinGap, "a blizzard ends before the next event")
		check(giant.Lifetime < Config.PlazaEvents.MinGap, "the giant leaves before the next event")
		check(Config.PlazaEvents.NoneInLastSeconds >= giant.Lifetime, "a giant never outlives the round")
	end)

	-- PROGRESSION + FLEX ------------------------------------------------------
	test("Progression: 25 achievements", function()
		eq(#Config.Achievements, 25, "25 achievements")
		local ids = {}
		local stats = {
			TutorialDoneNumber = true, Wins = true, RoundsPlayed = true, UnitsDeployed = true, EnemiesDefeated = true,
			TotalPoints = true, BestRoundPoints = true, BestStreak = true, GiantsSlain = true, Rebirths = true,
			BestWorkshopLevel = true, Level = true, DailyStreak = true, GiftsCaught = true, MVPs = true,
		}
		for _, a in ipairs(Config.Achievements) do
			check(not ids[a.Id], a.Id .. " is unique")
			ids[a.Id] = true
			check(stats[a.Stat] ~= nil, a.Id .. " tracks a saved stat (" .. tostring(a.Stat) .. ")")
			check(a.Goal > 0 and a.Name ~= nil and a.Icon ~= nil and a.Text ~= nil, a.Id .. " is complete")
			check(a.XP >= 0 and a.Snowflakes >= 0, a.Id .. " rewards are positive")
			check(a.BadgeId ~= nil, a.Id .. " has a BadgeId slot")
		end
		-- Earning rules.
		local data = { Wins = 10, RoundsPlayed = 3, TutorialDone = true, Achievements = {} }
		local earned = GameMath.NewAchievements(data)
		check(table.find(earned, "Win1") and table.find(earned, "Wins10") and table.find(earned, "Tutorial"), "met achievements are found")
		check(not table.find(earned, "Rounds10") and not table.find(earned, "Wins50"), "unmet ones are not")
		data.Achievements.Win1 = 1
		check(not table.find(GameMath.NewAchievements(data), "Win1"), "never earned twice")
		eq(GameMath.AchievementCount(data), 1, "count")
		eq(#GameMath.NewAchievements({}), 0, "an empty save earns nothing")
	end)

	test("Progression: round awards (MVP, most kills, most plaza time)", function()
		local awards = GameMath.RoundAwards({
			[1] = { Points = 50, Kills = 3, PlazaSeconds = 40 },
			[2] = { Points = 50, Kills = 9, PlazaSeconds = 10 },
			[3] = { Points = 10, Kills = 2, PlazaSeconds = 90 },
		})
		eq(awards.MVP.UserId, 2, "MVP tie on points goes to more kills")
		eq(awards.MostKills.UserId, 2, "most kills")
		eq(awards.MostPlazaTime.UserId, 3, "most plaza time")
		local none = GameMath.RoundAwards({ [1] = { Points = 0, Kills = 0, PlazaSeconds = 0 } })
		check(none.MVP == nil and none.MostKills == nil and none.MostPlazaTime == nil, "no awards for zero")
		eq(GameMath.RoundAwards({ [5] = { Points = 0, Kills = 1, PlazaSeconds = 0 } }).MVP.UserId, 5, "kills alone can make an MVP")
	end)

	test("Flex: cosmetics layer", function()
		local bySlot, robux = {}, 0
		for _, cosmetic in ipairs(Config.Cosmetics) do
			bySlot[cosmetic.Slot] = (bySlot[cosmetic.Slot] or 0) + 1
			if cosmetic.Unlock.Type == "Robux" then
				robux += 1
			elseif cosmetic.Unlock.Type == "Achievement" then
				check(Config.GetAchievement(cosmetic.Unlock.Value) ~= nil, cosmetic.Id .. " unlocks from a real achievement")
			end
			if cosmetic.Slot == "UnitSkin" then
				check(Config.Units.Types[cosmetic.UnitType or ""] ~= nil and cosmetic.Skin ~= nil, cosmetic.Id .. " skins a real unit")
			elseif cosmetic.Slot == "PlotTheme" then
				local theme = Config.PlotThemes[cosmetic.Id]
				check(theme ~= nil and theme.Walls and theme.Roof and theme.Trim and theme.Floor, cosmetic.Id .. " has a full theme")
			elseif cosmetic.Slot == "ZoneFX" then
				check(Config.ZoneEffects[cosmetic.Id] ~= nil, cosmetic.Id .. " has an effect")
			end
		end
		check((bySlot.UnitSkin or 0) >= 3, "several unit skins")
		eq(bySlot.PlotTheme, 3, "3 plot themes (Candy, Gingerbread, Frost)")
		check((bySlot.ZoneFX or 0) >= 3, "capture-zone effects")
		check(robux >= 3 and robux <= 8, "a few Robux options, most unlocked by play")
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
