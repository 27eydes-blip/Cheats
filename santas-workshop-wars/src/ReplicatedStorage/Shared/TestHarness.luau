--[[
	TestHarness  (ModuleScript)
	Location: ReplicatedStorage > Shared > TestHarness

	Assertions for the pure game math (GameMath + Config). It never touches
	the DataModel beyond requiring the Shared modules, so it runs:
	  * automatically at server start while Config.Debug is true (Main),
	  * in Studio's command bar:
	        require(game.ReplicatedStorage.Shared.TestHarness).Run()
	  * in a plain Luau runtime: pass the modules in yourself
	        TestHarness.Run({ Config = Config, GameMath = GameMath })
	    (Config needs a tiny Color3.fromRGB shim outside Roblox.)

	Prints "[TestHarness] PASS <name>" / "[TestHarness] FAIL <name>: ..." and a
	summary line. Returns (passed, failed).
]]

local TestHarness = {}

local EPSILON = 1e-6

-- README section 5 "Current unit stats": DPS per 100 Candy Cash. Update these
-- together with that table whenever unit Cost / Damage / AttackCooldown change.
local README_DPS_PER_100 = {
	NaughtyElf = 33.3,
	SnowmanBrute = 12.1,
	GingerbreadArcher = 6.8,
	ReindeerRider = 7.4,
	Krampus = 4.5,
}
local README_ROUNDING = 0.05 -- the table shows 1 decimal

local function loadModules(modules)
	if modules and modules.Config and modules.GameMath then
		return modules.Config, modules.GameMath
	end
	local shared = (script :: any).Parent
	return require(shared:WaitForChild("Config", 5)), require(shared:WaitForChild("GameMath", 5))
end

local function show(v: any): string
	if type(v) == "table" then
		local parts = {}
		for _, item in ipairs(v) do
			table.insert(parts, tostring(item))
		end
		return "{" .. table.concat(parts, ",") .. "}"
	end
	return tostring(v)
end

function TestHarness.Run(modules: { Config: any, GameMath: any }?): (number, number)
	local passed, failed = 0, 0

	local function pass(name: string)
		passed += 1
		print("[TestHarness] PASS " .. name)
	end
	local function fail(name: string, message: string)
		failed += 1
		print("[TestHarness] FAIL " .. name .. ": " .. message)
	end
	local function eq(name: string, got: any, expected: any)
		if got == expected then
			pass(name)
		else
			fail(name, "expected " .. show(expected) .. " got " .. show(got))
		end
	end
	local function near(name: string, got: number, expected: number, tolerance: number?)
		local tol = tolerance or EPSILON
		if type(got) == "number" and got == got and math.abs(got - expected) <= tol then
			pass(name)
		else
			fail(name, "expected " .. tostring(expected) .. " (+/-" .. tostring(tol) .. ") got " .. tostring(got))
		end
	end
	local function truthy(name: string, condition: any, message: string?)
		if condition then
			pass(name)
		else
			fail(name, message or "expected true got " .. tostring(condition))
		end
	end

	local okLoad, Config, GameMath = pcall(loadModules, modules)
	if not okLoad or not Config or not GameMath then
		fail("load modules", tostring(Config))
		print(string.format("[TestHarness] %d passed, %d failed", passed, failed))
		return passed, failed
	end

	local function test(name: string, fn: () -> ())
		local ok, err = pcall(fn)
		if not ok then
			fail(name, "error: " .. tostring(err))
		end
	end

	local NaN = 0 / 0
	local INF = math.huge

	------------------------------------------------------------------
	-- Cash math: GameMath.Spend
	------------------------------------------------------------------
	test("Spend", function()
		local ok, cash = GameMath.Spend(100, 100)
		eq("Spend exact balance ok", ok, true)
		eq("Spend exact balance -> 0", cash, 0)
		ok, cash = GameMath.Spend(100, 30)
		eq("Spend normal ok", ok, true)
		eq("Spend normal -> 70", cash, 70)
		ok, cash = GameMath.Spend(29, 30)
		eq("Spend insufficient rejected", ok, false)
		eq("Spend insufficient keeps cash", cash, 29)
		ok, cash = GameMath.Spend(100, -5)
		eq("Spend negative cost rejected", ok, false)
		eq("Spend negative cost keeps cash", cash, 100)
		ok = GameMath.Spend(100, NaN)
		eq("Spend NaN cost rejected", ok, false)
		ok = GameMath.Spend(100, INF)
		eq("Spend inf cost rejected", ok, false)
		ok = GameMath.Spend(100, -INF)
		eq("Spend -inf cost rejected", ok, false)
		ok = GameMath.Spend(100, "50" :: any)
		eq("Spend string cost rejected", ok, false)
		ok = GameMath.Spend(NaN, 10)
		eq("Spend NaN cash rejected", ok, false)
		ok = GameMath.Spend(INF, 10)
		eq("Spend inf cash rejected", ok, false)
		ok = GameMath.Spend(-50, 0)
		eq("Spend negative cash rejected", ok, false)
		ok, cash = GameMath.Spend(0, 0)
		eq("Spend free item at 0 cash ok", ok, true)
		eq("Spend free item keeps 0", cash, 0)
		-- Never negative across many random spends.
		local wallet, neverNegative = 1000, true
		for i = 1, 200 do
			local _, newCash = GameMath.Spend(wallet, (i * 37) % 450)
			wallet = newCash
			if wallet < 0 or wallet ~= wallet then
				neverNegative = false
			end
		end
		truthy("Spend never negative over 200 spends", neverNegative)
	end)

	------------------------------------------------------------------
	-- Income per tick
	------------------------------------------------------------------
	test("Income", function()
		local base = Config.Tycoon.BaseIncome
		near("Income: nothing owned = BaseIncome", GameMath.IncomePerTick({}, 0, 0, false), base)
		local owned, expected = {}, base
		for _, item in ipairs(Config.Tycoon.Items) do
			owned[item.Id] = true
			expected += item.Income
		end
		near("Income: every machine", GameMath.IncomePerTick(owned, 0, 0, false), expected)
		local value = Config.GetUpgrade("Value")
		near("Income: Shinier Toys 3", GameMath.IncomePerTick(owned, 3, 0, false), expected * (1 + 3 * value.PerLevel))
		local r = Config.Rebirth
		near("Income: 2 rebirths", GameMath.IncomePerTick(owned, 0, 2, false), expected * (1 + 2 * r.MultiplierPerRebirth))
		near(
			"Income: rebirths capped at MaxRebirths",
			GameMath.IncomePerTick({}, 0, r.MaxRebirths + 50, false),
			base * (1 + r.MaxRebirths * r.MultiplierPerRebirth)
		)
		near("Income: 2x Cash pass", GameMath.IncomePerTick({}, 0, 0, true), base * Config.Monetization.DoubleCashMultiplier)
		near(
			"Income: Value 5 + 1 rebirth + 2x",
			GameMath.IncomePerTick(owned, 5, 1, true),
			expected * (1 + 5 * value.PerLevel) * (1 + r.MultiplierPerRebirth) * Config.Monetization.DoubleCashMultiplier
		)
		local bad = GameMath.IncomePerTick({}, -100, NaN, false)
		truthy("Income: bad levels never negative/NaN", bad == bad and bad >= base - EPSILON, "got " .. tostring(bad))
		local speed = Config.GetUpgrade("Speed")
		near("Tick interval level 0", GameMath.TickInterval(0), Config.Tycoon.TickSeconds)
		near("Tick interval level 2", GameMath.TickInterval(2), Config.Tycoon.TickSeconds * (1 - 2 * speed.PerLevel))
		truthy(
			"Tick interval never below MinTickMultiplier",
			GameMath.TickInterval(1000) >= Config.Tycoon.TickSeconds * Config.Tycoon.MinTickMultiplier - EPSILON
		)
		truthy("Tick interval never above TickSeconds", GameMath.TickInterval(-10) <= Config.Tycoon.TickSeconds + EPSILON)
	end)

	------------------------------------------------------------------
	-- Upgrade / machine / rebirth costs
	------------------------------------------------------------------
	test("Costs", function()
		for _, upgrade in ipairs(Config.Upgrades) do
			local previous = 0
			local increasing = true
			for level = 0, upgrade.MaxLevel - 1 do
				local cost = GameMath.NextUpgradeCost(upgrade, level)
				eq(upgrade.Id .. " cost level " .. level, cost, math.floor(upgrade.BaseCost * upgrade.CostGrowth ^ level))
				if not cost or cost <= previous then
					increasing = false
				end
				previous = cost or previous
			end
			truthy(upgrade.Id .. " costs positive and rising", increasing)
			eq(upgrade.Id .. " MAX at MaxLevel", GameMath.NextUpgradeCost(upgrade, upgrade.MaxLevel), nil)
			eq(upgrade.Id .. " MAX above MaxLevel", GameMath.NextUpgradeCost(upgrade, upgrade.MaxLevel + 3), nil)
			eq(upgrade.Id .. " Config.UpgradeCost matches GameMath", Config.UpgradeCost(upgrade, 2), GameMath.UpgradeCost(upgrade, 2))
			truthy(upgrade.Id .. " cost with bad level not negative", GameMath.UpgradeCost(upgrade, -5) >= 0)
		end
		for _, item in ipairs(Config.Tycoon.Items) do
			truthy("Machine " .. item.Id .. " cost >= 0", type(item.Cost) == "number" and item.Cost >= 0)
			truthy("Machine " .. item.Id .. " income >= 0", type(item.Income) == "number" and item.Income >= 0)
			for _, requirement in ipairs(item.Requires or {}) do
				truthy("Machine " .. item.Id .. " requires existing " .. requirement, Config.GetItem(requirement) ~= nil)
			end
		end
		eq("Rebirth cost 0", GameMath.RebirthCost(0), Config.Rebirth.BaseCost)
		truthy("Rebirth cost rises", GameMath.RebirthCost(1) > GameMath.RebirthCost(0))
		truthy("Rebirth cost bad input not negative", GameMath.RebirthCost(-9) >= 0)
	end)

	------------------------------------------------------------------
	-- Scoring
	------------------------------------------------------------------
	test("Scoring", function()
		local tick = Config.Capture.TickSeconds
		local ticks = 37
		local points = 0
		for _ = 1, ticks do
			points += GameMath.CapturePoints() * tick
		end
		near("CapturePoints * TickSeconds over N ticks", points, Config.Capture.PointsPerSecond * tick * ticks)
		eq("2x Points pass does NOT boost capture points", GameMath.CapturePoints(true), GameMath.CapturePoints(false))

		-- A tie in the plaza gives nobody points.
		local scored = 0
		for _ = 1, 10 do
			if GameMath.ZoneController({ [1] = 3, [2] = 3 }) ~= 0 then
				scored += GameMath.CapturePoints() * tick
			end
		end
		eq("tied plaza scores 0 points", scored, 0)

		local winners, best = GameMath.RoundWinners({ A = 12, B = 30, C = 7 })
		eq("winner: highest score", show(winners), "{B}")
		eq("winner: best score", best, 30)
		winners = GameMath.RoundWinners({ A = 20, B = 20, C = 5 })
		table.sort(winners)
		eq("winner: equal top scores are co-winners", show(winners), "{A,B}")
		winners = GameMath.RoundWinners({ A = 0, B = 0 })
		eq("winner: all zero -> no winner", #winners, 0)
		winners = GameMath.RoundWinners({})
		eq("winner: nobody -> no winner", #winners, 0)
		winners = GameMath.RoundWinners({ A = NaN, B = 4 })
		eq("winner: NaN score ignored", show(winners), "{B}")
	end)

	------------------------------------------------------------------
	-- Capture control (CaptureZone:Tick -> GameMath.ComputeController)
	------------------------------------------------------------------
	test("Capture", function()
		eq("zone: empty -> nobody", GameMath.ZoneController({}), 0)
		eq("zone: only zero counts -> nobody", GameMath.ZoneController({ [5] = 0 }), 0)
		eq("zone: single army controls", GameMath.ZoneController({ [42] = 1 }), 42)
		eq("zone: two armies, bigger wins", GameMath.ZoneController({ [1] = 2, [2] = 5 }), 2)
		eq("zone: two armies tied -> nobody", GameMath.ZoneController({ [1] = 4, [2] = 4 }), 0)
		eq("zone: tie below a clear leader", GameMath.ZoneController({ [1] = 3, [2] = 3, [3] = 7 }), 3)
		local id, contested, tie = GameMath.ComputeController({ [1] = 4, [2] = 4 })
		eq("zone: tie flag", tie, true)
		eq("zone: tie is contested", contested, true)
		eq("zone: tie id", id, 0)
		local _, soloContested, soloTie = GameMath.ComputeController({ [9] = 6 })
		eq("zone: single army not contested", soloContested, false)
		eq("zone: single army no tie", soloTie, false)
		local _, duoContested = GameMath.ComputeController({ [1] = 1, [2] = 6 })
		eq("zone: two armies contested", duoContested, true)
	end)

	------------------------------------------------------------------
	-- Unit stats
	------------------------------------------------------------------
	test("Units", function()
		for id, stats in pairs(Config.Units.Types) do
			local function positive(field: string)
				local v = stats[field]
				truthy(id .. " " .. field .. " > 0", type(v) == "number" and v == v and v > 0, "got " .. tostring(v))
			end
			positive("Cost")
			positive("Health")
			positive("Damage")
			positive("AttackCooldown")
			positive("Slots")
			if stats.Requires ~= nil then
				truthy(id .. " Requires an existing item (" .. tostring(stats.Requires) .. ")", Config.GetItem(stats.Requires) ~= nil)
			end
			local readme = README_DPS_PER_100[id]
			if readme then
				near(id .. " DPS per 100 cash matches README", GameMath.DPSPer100Cash(id), readme, README_ROUNDING)
			else
				fail(id .. " DPS per 100 cash matches README", "unit missing from the README table")
			end
		end
		local capacity = Config.GetUpgrade("Capacity")
		for level = 0, capacity.MaxLevel do
			eq("unit cap Bigger Barracks " .. level, GameMath.UnitCap(level), Config.Units.BaseCap + level * capacity.PerLevel)
		end
		local maxCap = math.min(GameMath.UnitCap(capacity.MaxLevel), Config.Units.PerPlayerHardCap)
		truthy("unit cap at MAX within PerPlayerHardCap", maxCap <= Config.Units.PerPlayerHardCap and maxCap > 0)
		eq("unit cap bad level = BaseCap", GameMath.UnitCap(-3), Config.Units.BaseCap)
		local biggest = 0
		for _, stats in pairs(Config.Units.Types) do
			biggest = math.max(biggest, stats.Slots)
		end
		truthy("every unit fits in BaseCap", biggest <= Config.Units.BaseCap)
	end)

	------------------------------------------------------------------
	-- Queue refunds
	------------------------------------------------------------------
	test("Refunds", function()
		local rate = Config.Round.QueueRefundLateRate
		truthy("QueueRefundLateRate in [0, 1]", type(rate) == "number" and rate >= 0 and rate <= 1, "got " .. tostring(rate))
		local grace = Config.Round.QueueRefundGrace
		truthy("QueueRefundGrace >= 0", type(grace) == "number" and grace >= 0, "got " .. tostring(grace))
		eq("refund on-time = full cost", GameMath.QueueRefund(520, false), 520)
		eq("refund late = floor(cost * rate)", GameMath.QueueRefund(520, true), math.floor(520 * (rate or 0)))
		truthy("refund late <= full", GameMath.QueueRefund(130, true) <= GameMath.QueueRefund(130, false))
		eq("refund bad cost = 0", GameMath.QueueRefund(NaN, false), 0)
		eq("refund negative cost = 0", GameMath.QueueRefund(-30, true), 0)
	end)

	------------------------------------------------------------------
	-- XP (cash's sibling: must never go NaN)
	------------------------------------------------------------------
	test("XP", function()
		local level, xp, gained = GameMath.AddXP(1, 0, Config.XPForLevel(1))
		eq("XP exact level-up level", level, 2)
		eq("XP exact level-up remainder", xp, 0)
		eq("XP exact level-up gained", gained, 1)
		level, xp, gained = GameMath.AddXP(3, 10, NaN)
		eq("XP NaN ignored (level)", level, 3)
		eq("XP NaN ignored (xp)", xp, 10)
		eq("XP NaN ignored (gained)", gained, 0)
		level, xp = GameMath.AddXP(1, 0, INF)
		truthy("XP inf ignored", level == 1 and xp == 0)
	end)

	print(string.format("[TestHarness] %d passed, %d failed", passed, failed))
	return passed, failed
end

return TestHarness
