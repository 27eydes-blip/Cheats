--[[
	GameMath  (ModuleScript)
	Location: ReplicatedStorage > Shared > GameMath

	Every formula in the game as a PURE function (no instances, no services,
	no side effects). The server uses these to decide outcomes, the client uses
	them only to display numbers, and ReplicatedStorage > Shared > TestHarness
	checks them with assertions.
]]

local Config = require(script.Parent:WaitForChild("Config"))

local GameMath = {}

-- True for a real, finite number (rejects NaN, inf and non-numbers).
local function isFinite(n: any): boolean
	return type(n) == "number" and n == n and n ~= math.huge and n ~= -math.huge
end
GameMath.IsFinite = isFinite

-- Bad / negative level inputs count as level 0.
local function level0(n: any): number
	if not isFinite(n) or n < 0 then
		return 0
	end
	return n
end

--------------------------------------------------------------------------
-- Tycoon economy
--------------------------------------------------------------------------

-- Seconds between production ticks for a Speed upgrade level.
function GameMath.TickInterval(speedLevel: number): number
	local speed = Config.GetUpgrade("Speed")
	local multiplier = math.clamp(1 - level0(speedLevel) * speed.PerLevel, Config.Tycoon.MinTickMultiplier, 1)
	return Config.Tycoon.TickSeconds * multiplier
end

-- Permanent income multiplier from rebirths.
function GameMath.RebirthMultiplier(rebirths: number): number
	local r = math.clamp(math.floor(level0(rebirths)), 0, Config.Rebirth.MaxRebirths)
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
	income *= 1 + level0(valueLevel) * value.PerLevel
	income *= GameMath.RebirthMultiplier(rebirths)
	if doubleCash then
		income *= Config.Monetization.DoubleCashMultiplier
	end
	return income
end

function GameMath.UpgradeCost(upgrade, level: number): number
	return math.floor(upgrade.BaseCost * upgrade.CostGrowth ^ level0(level))
end

-- Cost of the NEXT level, or nil when the upgrade is already MAX.
function GameMath.NextUpgradeCost(upgrade, level: number): number?
	local current = math.floor(level0(level))
	if current >= upgrade.MaxLevel then
		return nil
	end
	return GameMath.UpgradeCost(upgrade, current)
end

function GameMath.UnitCap(capacityLevel: number): number
	local capacity = Config.GetUpgrade("Capacity")
	return Config.Units.BaseCap + level0(capacityLevel) * capacity.PerLevel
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
	if not isFinite(cost) or cost < 0 then
		return false, cash
	end
	if not isFinite(cash) or cash < 0 then
		return false, cash -- NaN < cost is false, so NaN cash would "afford" anything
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
	return math.floor(Config.Rebirth.BaseCost * (1 + level0(rebirths) * Config.Rebirth.CostGrowthPerRebirth))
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

-- Neutral-target DPS per 100 Candy Cash spent on this unit (README balance table).
function GameMath.DPSPer100Cash(unitType: string): number
	local stats = Config.Units.Types[unitType]
	if not stats or stats.Cost <= 0 then
		return 0
	end
	return (stats.Damage / stats.AttackCooldown) / stats.Cost * 100
end

-- Refund for one queued unit at round end (late = bought in the last
-- QueueRefundGrace seconds). Mirrors UnitManager:RefundQueues.
function GameMath.QueueRefund(cost: number, late: boolean?): number
	if not isFinite(cost) or cost <= 0 then
		return 0
	end
	if late then
		local rate = math.clamp(tonumber(Config.Round.QueueRefundLateRate) or 0.25, 0, 1)
		return math.floor(cost * rate)
	end
	return cost
end

-- Seconds `count` attackers need to kill one defender (ignoring travel).
function GameMath.TimeToKill(attackerType: string, defenderType: string, count: number): number
	local defender = Config.Units.Types[defenderType]
	return defender.Health / (GameMath.DPS(attackerType, defenderType) * math.max(1, count))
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

-- Just "who controls the zone" (0 = nobody: empty, or the top count is tied).
-- CaptureZone:Tick uses ComputeController directly, so this is the same rule.
function GameMath.ZoneController(counts: { [number]: number }): number
	local controllerId = GameMath.ComputeController(counts)
	return controllerId
end

-- Round winners: every key with the highest score, only if that score is
-- above 0 (equal top scores are co-winners). Mirrors RoundManager:EndRound.
function GameMath.RoundWinners(scores: { [any]: number }): ({ any }, number)
	local best = 0
	local winners = {}
	for key, score in pairs(scores) do
		if isFinite(score) then
			if score > best then
				best = score
				winners = { key }
			elseif score == best and score > 0 then
				table.insert(winners, key)
			end
		end
	end
	if best <= 0 then
		return {}, 0
	end
	return winners, best
end

-- Points earned this second by the controller.
function GameMath.CapturePoints(doublePoints: boolean?): number
	-- 2x Points pass doubles XP, NOT capture points (no pay-to-win).
	return Config.Capture.PointsPerSecond
end

--------------------------------------------------------------------------
-- Progression
--------------------------------------------------------------------------

-- Adds xp; returns newLevel, newXp, levelsGained.
function GameMath.AddXP(level: number, xp: number, amount: number): (number, number, number)
	if not isFinite(amount) or amount <= 0 then
		return level, xp, 0 -- NaN / inf XP would corrupt the save forever
	end
	if not isFinite(level) or level < 1 then
		level = 1
	end
	if not isFinite(xp) or xp < 0 then
		xp = 0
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
	local pool = {}
	for _, quest in ipairs(Config.Quests.Pool) do
		table.insert(pool, quest.Id)
	end
	local random = Random.new(day * 7919 + (userId % 100000))
	local picked = {}
	while #picked < count and #pool > 0 do
		local index = random:NextInteger(1, #pool)
		table.insert(picked, table.remove(pool, index))
	end
	return picked
end

return GameMath
