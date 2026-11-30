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
-- Tycoon economy. `levels` is always { [itemId] = level 0..3 }.
--------------------------------------------------------------------------

-- Permanent income multiplier from rebirths.
function GameMath.RebirthMultiplier(rebirths: number): number
	local r = math.clamp(math.floor(rebirths or 0), 0, Config.Rebirth.MaxRebirths)
	return 1 + r * Config.Rebirth.MultiplierPerRebirth
end

-- Price of item #index on the CostCurve (before rounding; used by the tests).
function GameMath.CurveCost(index: number, tier: number): number
	local curve = Config.Tycoon.CostCurve
	return curve.Base * curve.StepPerItem ^ (index - 1) * curve.TierJump ^ (tier - 1)
end

-- Candy Cash needed to reach `level` (1 = buy, 2..3 = upgrade).
function GameMath.ItemCost(item, level: number): number
	local multiplier = Config.Tycoon.LevelCostMultiplier[math.clamp(level, 1, Config.Tycoon.MaxLevel)]
	return math.floor(item.Cost * multiplier + 0.5)
end

-- A fresh tycoon (round start and REBIRTH both use this).
function GameMath.NewTycoonState()
	return {
		Cash = 0,
		Levels = {} :: { [string]: number },
		Stored = 0,
		Accumulator = 0,
		LastCollect = 0,
		LastPurchase = 0,
	}
end

function GameMath.Owned(levels: { [string]: number }): { [string]: boolean }
	local owned = {}
	for id, level in pairs(levels) do
		owned[id] = level >= 1
	end
	return owned
end

-- True when every required item is owned (built at level 1+).
function GameMath.RequirementsMet(owned: { [string]: any }, item): boolean
	for _, requirement in ipairs(item.Requires or {}) do
		local value = owned[requirement]
		if not value or (type(value) == "number" and value < 1) then
			return false
		end
	end
	return true
end

-- Can the next level of `itemId` be bought? Returns ok, nextLevel, reason
-- ("unknown" | "locked" | "maxed"). Unlock order: level 1 needs the previous item.
function GameMath.NextLevel(levels: { [string]: number }, itemId: string): (boolean, number, string?)
	local item = Config.GetItem(itemId)
	if not item then
		return false, 0, "unknown"
	end
	local level = levels[itemId] or 0
	if level >= Config.Tycoon.MaxLevel then
		return false, level, "maxed"
	end
	if level == 0 and not GameMath.RequirementsMet(levels, item) then
		return false, 1, "locked"
	end
	return true, level + 1, nil
end

-- Sum of every item's per-level buffs, each clamped by Config.Tycoon.BuffCaps.
function GameMath.ItemBuffs(levels: { [string]: number })
	local caps = Config.Tycoon.BuffCaps
	local totals = {}
	for key in pairs(caps) do
		totals[key] = 0
	end
	for _, item in ipairs(Config.Tycoon.Items) do
		local level = levels[item.Id] or 0
		if level > 0 then
			for key, perLevel in pairs(item.Buffs) do
				totals[key] = (totals[key] or 0) + perLevel * level
			end
		end
	end
	for key, cap in pairs(caps) do
		totals[key] = math.clamp(totals[key], 0, cap)
	end
	return totals
end

-- Candy Cash produced per tick.
function GameMath.IncomePerTick(levels: { [string]: number }, rebirths: number, doubleCash: boolean?): number
	local income = Config.Tycoon.BaseIncome
	for _, item in ipairs(Config.Tycoon.Items) do
		income += item.Income * (levels[item.Id] or 0)
	end
	income *= 1 + GameMath.ItemBuffs(levels).Income
	income *= GameMath.RebirthMultiplier(rebirths)
	if doubleCash then
		income *= Config.Monetization.DoubleCashMultiplier
	end
	return income
end

function GameMath.UnitCap(levels: { [string]: number }): number
	local cap = Config.Units.BaseCap + GameMath.ItemBuffs(levels).UnitCap
	return math.min(cap, Config.Units.PerPlayerHardCap)
end

-- Combat multipliers for one unit type (from the owner's item buffs).
function GameMath.UnitMultipliers(buffs, unitType: string): (number, number)
	local health = 1 + buffs.Health
	local damage = 1 + buffs.Damage
	if unitType == "SnowmanBrute" then
		health += buffs.SnowmanHealth
	elseif unitType == "Krampus" then
		damage += buffs.KrampusDamage
	end
	return health, damage
end

function GameMath.TotalLevels(levels: { [string]: number }): number
	local total = 0
	for _, item in ipairs(Config.Tycoon.Items) do
		total += levels[item.Id] or 0
	end
	return total
end

-- Workshop Level 1..#WorkshopLevels from the total of all item levels.
function GameMath.WorkshopLevel(levels: { [string]: number }): number
	local total = GameMath.TotalLevels(levels)
	local workshop = 1
	for i, needed in ipairs(Config.Tycoon.WorkshopLevels) do
		if total >= needed then
			workshop = i
		end
	end
	return workshop
end

local BUFF_TEXT = {
	UnitCap = "+%d army slots",
	Income = "+%d%% Candy Cash",
	Damage = "+%d%% unit damage",
	Health = "+%d%% unit health",
	SnowmanHealth = "+%d%% Brute health",
	KrampusDamage = "+%d%% Krampus damage",
	SpawnSpeed = "+%d%% spawn speed",
	HealPerSecond = "heals %.1f%%/s in plaza",
	WinReward = "+%d%% round rewards",
}

-- Short benefit text for an item at `level` (what the item gives in total).
function GameMath.ItemBenefit(item, level: number): string
	level = math.max(level, 1)
	local parts = {}
	if item.Income > 0 then
		table.insert(parts, string.format("+%d 🍬/tick", item.Income * level))
	end
	local keys = {}
	for key in pairs(item.Buffs) do
		table.insert(keys, key)
	end
	table.sort(keys)
	for _, key in ipairs(keys) do
		local value = item.Buffs[key] * level
		local fmt = BUFF_TEXT[key] or (key .. " %s")
		if key == "UnitCap" then
			table.insert(parts, string.format(fmt, value))
		else
			table.insert(parts, string.format(fmt, value * 100 + 0.0001))
		end
	end
	return table.concat(parts, ", ")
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

-- Final damage of one hit. `statsOverride` is used for units that aren't in
-- Config.Units.Types (bosses).
function GameMath.Damage(attackerType: string, defenderType: string, charged: boolean?, statsOverride: any?): number
	local stats = Config.Units.Types[attackerType] or statsOverride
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
function GameMath.CapturePoints(_doublePoints: boolean?, finalMinute: boolean?): number
	-- 2x Points pass doubles XP, NOT capture points (no pay-to-win).
	-- The final minute doubles points for everyone.
	local points = Config.Capture.PointsPerSecond
	if finalMinute then
		points *= Config.FinalMinute.PointsMultiplier
	end
	return points
end

-- True during the final minute of a round.
function GameMath.IsFinalMinute(timeLeft: number, playing: boolean): boolean
	return playing and timeLeft > 0 and timeLeft <= Config.FinalMinute.Seconds
end

-- Multi-kill callout text ("DOUBLE ELF RUSH!") or nil when `count` isn't
-- an announced streak size.
function GameMath.StreakCallout(count: number, unitType: string?): string?
	local cfg = Config.Callouts
	if not table.find(cfg.AnnounceAt, count) then
		return nil
	end
	local prefix = cfg.Prefix[count] or "MEGA"
	local verb = (unitType and cfg.Verb[unitType]) or "TAKEDOWN"
	return prefix .. " " .. verb .. "!"
end

-- Picks the next plaza event from Config.PlazaEvents.Weights (roll in 0..1),
-- never the same as `last`.
function GameMath.PickPlazaEvent(roll: number, last: string?): string
	local names = {}
	local total = 0
	for name, weight in pairs(Config.PlazaEvents.Weights) do
		if name ~= last and weight > 0 then
			table.insert(names, name)
			total += weight
		end
	end
	table.sort(names)
	local target = math.clamp(roll, 0, 0.999999) * total
	for _, name in ipairs(names) do
		target -= Config.PlazaEvents.Weights[name]
		if target < 0 then
			return name
		end
	end
	return names[#names] or "PresentRain"
end

-- Frost Giant HP for a server with `players` players.
function GameMath.BossHealth(kind: string, players: number): number
	local boss = Config.Bosses[kind]
	return boss.Health + boss.HealthPerPlayer * math.max(1, players)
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

--------------------------------------------------------------------------
-- Achievements
--------------------------------------------------------------------------

-- Current value of an achievement's stat in a save (booleans count as 0/1;
-- "TutorialDoneNumber" reads TutorialDone).
function GameMath.AchievementValue(data, achievement): number
	local stat = achievement.Stat
	local value = data[stat]
	if stat == "TutorialDoneNumber" then
		value = data.TutorialDone
	end
	if type(value) == "boolean" then
		return value and 1 or 0
	end
	return tonumber(value) or 0
end

-- Ids of achievements met but not yet earned (in Config order).
function GameMath.NewAchievements(data): { string }
	local earned = data.Achievements or {}
	local out = {}
	for _, achievement in ipairs(Config.Achievements) do
		if not earned[achievement.Id] and GameMath.AchievementValue(data, achievement) >= achievement.Goal then
			table.insert(out, achievement.Id)
		end
	end
	return out
end

function GameMath.AchievementCount(data): number
	local n = 0
	for _, achievement in ipairs(Config.Achievements) do
		if data.Achievements and data.Achievements[achievement.Id] then
			n += 1
		end
	end
	return n
end

-- Round awards from per-player round stats: { MVP / MostKills /
-- MostPlazaTime = { UserId, Value } }. stats: { [userId] = { Points, Kills,
-- PlazaSeconds } }. MVP = most points (ties: more kills, then more plaza
-- time, then lower UserId). Nobody gets an award for 0.
function GameMath.RoundAwards(stats: { [number]: any })
	local function best(score: (any) -> number): (number?, number)
		local bestId, bestValue = nil, 0
		for userId, entry in pairs(stats) do
			local value = score(entry)
			if value > bestValue or (value == bestValue and value > 0 and bestId ~= nil and userId < bestId) then
				bestId, bestValue = userId, value
			end
		end
		return bestId, bestValue
	end
	local awards = {}
	local mvp = best(function(e)
		return (e.Points or 0) * 1e6 + (e.Kills or 0) * 1e3 + (e.PlazaSeconds or 0)
	end)
	if mvp then
		awards.MVP = { UserId = mvp, Value = stats[mvp].Points or 0 }
	end
	local killer, kills = best(function(e)
		return e.Kills or 0
	end)
	if killer then
		awards.MostKills = { UserId = killer, Value = kills }
	end
	local holder, seconds = best(function(e)
		return e.PlazaSeconds or 0
	end)
	if holder then
		awards.MostPlazaTime = { UserId = holder, Value = seconds }
	end
	return awards
end

--------------------------------------------------------------------------
-- Music
--------------------------------------------------------------------------

-- Volume (0..1 of each layer's base volume) of every music layer for the
-- round state. See MusicController.
function GameMath.MusicLayerMix(state: string?, contested: boolean, final: boolean, boss: boolean): { [string]: number }
	local mix = { MusicLobby = 0, MusicCalm = 0, MusicBattle = 0, MusicFinal = 0, MusicBoss = 0 }
	if state == "Playing" then
		mix.MusicCalm = (final or boss) and 0.4 or 1
		mix.MusicBattle = contested and 1 or 0
		mix.MusicBoss = boss and 1 or 0
		mix.MusicFinal = final and 1 or 0
	elseif state == "Ending" then
		mix.MusicCalm = 0.25
	else
		mix.MusicLobby = 1
	end
	return mix
end

return GameMath
