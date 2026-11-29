--[[
	GameMath  (ModuleScript)
	Location: ReplicatedStorage > Shared > GameMath

	Every formula in the game as a PURE function (no instances, no services,
	no side effects). The server uses these to decide outcomes, the client uses
	them only to display numbers, and ServerScriptService > Tests > TestHarness
	checks them with assertions.
]]

local Config = require(script.Parent:WaitForChild("Config", 20))

local GameMath = {}

--------------------------------------------------------------------------
-- Tycoon economy
--------------------------------------------------------------------------

-- Seconds between production ticks for a Speed upgrade level.
function GameMath.TickInterval(speedLevel: number): number
	local speed = Config.GetUpgrade("Speed")
	local multiplier = math.max(Config.Tycoon.MinTickMultiplier, 1 - speedLevel * speed.PerLevel)
	return Config.Tycoon.TickSeconds * multiplier
end

-- Permanent income multiplier from rebirths.
function GameMath.RebirthMultiplier(rebirths: number): number
	local r = math.clamp(math.floor(rebirths or 0), 0, Config.Rebirth.MaxRebirths)
	return 1 + r * Config.Rebirth.MultiplierPerRebirth
end

-- Candy Cash produced per tick.
-- owned: { [itemId] = true }, valueLevel: Value upgrade level,
-- rebirths: number of rebirths, doubleCash: owns the 2x Cash pass.
function GameMath.IncomePerTick(owned: { [string]: boolean }, valueLevel: number, rebirths: number, doubleCash: boolean?): number
	local income = Config.Tycoon.BaseIncome
	for _, item in ipairs(Config.Tycoon.Items) do
		if owned[item.Id] then
			income += item.Income
		end
	end
	local value = Config.GetUpgrade("Value")
	income *= 1 + (valueLevel or 0) * value.PerLevel
	income *= GameMath.RebirthMultiplier(rebirths)
	if doubleCash then
		income *= Config.Monetization.DoubleCashMultiplier
	end
	return income
end

function GameMath.UpgradeCost(upgrade, level: number): number
	return math.floor(upgrade.BaseCost * upgrade.CostGrowth ^ level)
end

function GameMath.UnitCap(capacityLevel: number): number
	local capacity = Config.GetUpgrade("Capacity")
	return Config.Units.BaseCap + (capacityLevel or 0) * capacity.PerLevel
end

-- True when every required item is owned.
function GameMath.RequirementsMet(owned: { [string]: boolean }, item): boolean
	for _, requirement in ipairs(item.Requires or {}) do
		if not owned[requirement] then
			return false
		end
	end
	return true
end

-- Safe spend: returns (ok, newCash). Never goes negative, rejects bad input.
function GameMath.Spend(cash: number, cost: number): (boolean, number)
	if type(cost) ~= "number" or cost ~= cost or cost < 0 or cost == math.huge then
		return false, cash
	end
	cost = math.floor(cost)
	if cash < cost then
		return false, cash
	end
	return true, cash - cost
end

--------------------------------------------------------------------------
-- Rebirth
--------------------------------------------------------------------------
function GameMath.RebirthCost(rebirths: number): number
	return math.floor(Config.Rebirth.BaseCost * (1 + rebirths * Config.Rebirth.CostGrowthPerRebirth))
end

--------------------------------------------------------------------------
-- Combat
--------------------------------------------------------------------------

-- Counter multiplier when `attacker` hits `defender` (1 = neutral).
function GameMath.CounterMultiplier(attackerType: string, defenderType: string): number
	local row = Config.Units.Counters[attackerType]
	return (row and row[defenderType]) or 1
end

-- Final damage of one hit.
function GameMath.Damage(attackerType: string, defenderType: string, charged: boolean?): number
	local stats = Config.Units.Types[attackerType]
	if not stats then
		return 0
	end
	local damage = stats.Damage * GameMath.CounterMultiplier(attackerType, defenderType)
	if charged and stats.ChargeMultiplier then
		damage *= stats.ChargeMultiplier
	end
	return damage
end

-- Damage per second of a unit against a defender type (used for balance tests).
function GameMath.DPS(attackerType: string, defenderType: string): number
	local stats = Config.Units.Types[attackerType]
	return GameMath.Damage(attackerType, defenderType, false) / stats.AttackCooldown
end

-- Seconds `count` attackers need to kill one defender (ignoring travel).
function GameMath.TimeToKill(attackerType: string, defenderType: string, count: number): number
	local defender = Config.Units.Types[defenderType]
	return defender.Health / (GameMath.DPS(attackerType, defenderType) * math.max(1, count))
end

--------------------------------------------------------------------------
-- Ice Witch slow (Config.Units.Slow). Pure so the tests can check that it
-- never stacks and can't chain-freeze a unit.
--------------------------------------------------------------------------

-- Tries to slow a unit at time `now`. slowUntil / immuneUntil are the unit's
-- current timers (nil = never slowed). Returns applied, newSlowUntil, newImmuneUntil.
function GameMath.TrySlow(slowUntil: number?, immuneUntil: number?, now: number): (boolean, number?, number?)
	local cfg = Config.Units.Slow
	if now < (slowUntil or -math.huge) or now < (immuneUntil or -math.huge) then
		return false, slowUntil, immuneUntil -- already slowed, or still immune: no stacking, no refresh
	end
	local ends = now + cfg.Duration
	return true, ends, ends + cfg.ImmuneAfter
end

-- Walk speed multiplier from the slow (1 = not slowed). Capped by MaxAmount.
function GameMath.SlowMultiplier(slowUntil: number?, now: number): number
	if slowUntil and now < slowUntil then
		local cfg = Config.Units.Slow
		return 1 - math.clamp(cfg.Amount, 0, cfg.MaxAmount)
	end
	return 1
end

--------------------------------------------------------------------------
-- King of the hill
--------------------------------------------------------------------------

-- counts: { [userId] = unitsInZone }. Returns controllerId (0 = nobody),
-- contested (2+ armies present) and tie (top count shared).
function GameMath.ComputeController(counts: { [number]: number }): (number, boolean, boolean)
	local bestId, bestCount, tie, owners = 0, 0, false, 0
	for userId, count in pairs(counts) do
		if count > 0 then
			owners += 1
			if count > bestCount then
				bestId, bestCount, tie = userId, count, false
			elseif count == bestCount then
				tie = true
			end
		end
	end
	if bestCount == 0 or tie then
		return 0, owners >= 2, tie
	end
	return bestId, owners >= 2, false
end

-- Points earned this second by the controller.
function GameMath.CapturePoints(_doublePoints: boolean?): number
	-- 2x Points pass doubles XP, NOT capture points (no pay-to-win).
	return Config.Capture.PointsPerSecond
end

--------------------------------------------------------------------------
-- Progression
--------------------------------------------------------------------------

-- Adds xp; returns newLevel, newXp, levelsGained.
function GameMath.AddXP(level: number, xp: number, amount: number): (number, number, number)
	if amount <= 0 then
		return level, xp, 0
	end
	xp += math.floor(amount)
	local gained = 0
	while xp >= Config.XPForLevel(level) and gained < 100 do
		xp -= Config.XPForLevel(level)
		level += 1
		gained += 1
	end
	return level, xp, gained
end

-- XP multiplier (2x Points pass, VIP bonus).
function GameMath.XPMultiplier(doublePoints: boolean?, vip: boolean?): number
	local m = 1
	if doublePoints then
		m *= Config.Monetization.DoublePointsXPMultiplier
	end
	if vip then
		m *= 1 + Config.Monetization.VipXPBonus
	end
	return m
end

--------------------------------------------------------------------------
-- Daily login streak
--------------------------------------------------------------------------

-- Returns ready, secondsLeft, currentStreak (after expiry check), nextDay (1..7).
function GameMath.DailyState(lastClaim: number, streak: number, now: number)
	local cooldown = Config.Daily.CooldownHours * 3600
	local since = now - (lastClaim or 0)
	if since > Config.Daily.StreakResetHours * 3600 then
		streak = 0
	end
	local nextDay = (streak % #Config.Daily.Rewards) + 1
	return since >= cooldown, math.max(0, cooldown - since), streak, nextDay
end

function GameMath.DailyReward(day: number)
	local rewards = Config.Daily.Rewards
	return rewards[math.clamp(day, 1, #rewards)]
end

--------------------------------------------------------------------------
-- Quests
--------------------------------------------------------------------------

-- The server-day number used to roll new daily quests.
function GameMath.DayNumber(now: number): number
	return math.floor(now / 86400)
end

-- Deterministic pick of `count` quest ids for a day + user (same all day).
function GameMath.PickQuests(day: number, userId: number, count: number): { string }
	local pool: { string } = {}
	for _, quest in ipairs(Config.Quests.Pool) do
		table.insert(pool, quest.Id)
	end
	local random = Random.new(day * 7919 + (userId % 100000))
	local picked: { string } = {}
	while #picked < count and #pool > 0 do
		local index = random:NextInteger(1, #pool)
		local id = table.remove(pool, index) :: string
		table.insert(picked, id)
	end
	return picked
end

return GameMath
