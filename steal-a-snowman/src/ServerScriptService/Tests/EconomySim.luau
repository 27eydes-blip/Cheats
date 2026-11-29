--[[
	EconomySim  (ModuleScript)
	Location: ServerScriptService > Tests > EconomySim

	Plays the economy with simple bots, using the REAL numbers in
	Shared > Config and the REAL formulas in Shared > GameMath:

	  * FirstMinutes: is a brand-new player's first 2 minutes busy and fun?
	    (first purchase in seconds, something to buy every few seconds, a
	    first upgrade and a first egg soon)
	  * Snowball: can a rich player run away forever? (growth slows down,
	    income has a hard cap, a newcomer catches up, stealing and lock
	    prices pull the leader back)

	Pure Luau (no Roblox): runs in Studio through TestHarness and offline
	through tools/run_logic_tests.py.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local EconomySim = {}

local STEP = 0.5 -- seconds per sim step

--------------------------------------------------------------------------
-- A shared belt (one per simulated server)
--------------------------------------------------------------------------
local function newBelt(seed: number)
	return { Rng = GameMath.Rng(seed), Items = {}, NextSpawn = 0, Count = 0 }
end

local function stepBelt(belt: any, now: number, isNight: boolean)
	while now >= belt.NextSpawn do
		belt.Count += 1
		local creature = GameMath.RollBeltCreature(belt.Count, belt.Rng())
		local mutation = GameMath.RollMutation(belt.Rng(), isNight and Config.Night.MutationLuck or 1)
		table.insert(belt.Items, { Type = creature, Mut = mutation ~= "None" and mutation or nil, At = belt.NextSpawn })
		belt.NextSpawn += Config.Belt.SpawnInterval
	end
	local travel = GameMath.BeltTravelSeconds()
	for index = #belt.Items, 1, -1 do
		if now - belt.Items[index].At > travel then
			table.remove(belt.Items, index)
		end
	end
end

--------------------------------------------------------------------------
-- A bot that plays like an eager kid: buys the best thing it can afford.
--------------------------------------------------------------------------
local function newBot(seed: number, joinedAt: number)
	return {
		Rng = GameMath.Rng(seed * 31 + 7),
		Cash = Config.Economy.StartingCash,
		Creatures = {},
		Upgrades = { Slots = 0, Door = 0, Lasers = 0, Nests = 0 },
		Nest = nil, -- { Egg, ReadyAt }
		JoinedAt = joinedAt,
		NextAction = joinedAt + 3, -- a few seconds to look around first
		NextUid = 0,
		Carry = 0, -- fractional cash
		Log = { Purchases = {}, FirstBuy = nil, FirstUpgrade = nil, FirstEgg = nil, FirstHatch = nil, Types = {}, LockSpent = 0, Stolen = 0, Lost = 0 },
		LockedUntil = 0,
		LockReadyAt = 0,
	}
end

local function income(bot: any): number
	return GameMath.BaseIncome(bot.Creatures)
end

local function worstIndex(bot: any): (number?, number)
	local worst, worstIncome = nil, math.huge
	for index, record in ipairs(bot.Creatures) do
		local value = GameMath.CreatureIncome(record.Type, record.Mut)
		if value < worstIncome then
			worst, worstIncome = index, value
		end
	end
	return worst, worstIncome
end

local function bestIndex(bot: any): (number?, number)
	local best, bestIncome = nil, 0
	for index, record in ipairs(bot.Creatures) do
		local value = GameMath.CreatureIncome(record.Type, record.Mut)
		if value > bestIncome then
			best, bestIncome = index, value
		end
	end
	return best, bestIncome
end

local function addCreature(bot: any, typeId: string, mutation: string?, now: number): boolean
	local slot = GameMath.FirstFreeSlot(bot.Creatures, GameMath.SlotCount(bot.Upgrades.Slots))
	if not slot then
		return false
	end
	bot.NextUid += 1
	table.insert(bot.Creatures, { Uid = "sim" .. bot.NextUid, Type = typeId, Mut = mutation, Slot = slot })
	bot.Log.Types[typeId] = true
	table.insert(bot.Log.Purchases, now - bot.JoinedAt)
	return true
end

-- One decision (at most one per second, like a real player tapping).
local function act(bot: any, belt: any, now: number)
	local slots = GameMath.SlotCount(bot.Upgrades.Slots)
	local full = #bot.Creatures >= slots

	-- 1. Hatch a ready egg.
	if bot.Nest and now >= bot.Nest.ReadyAt then
		local creature, mutation = GameMath.RollEgg(bot.Nest.Egg, bot.Rng(), bot.Rng())
		if full then
			local worst, worstIncome = worstIndex(bot)
			if worst and GameMath.CreatureIncome(creature :: string, mutation) > worstIncome then
				local record = table.remove(bot.Creatures, worst)
				bot.Cash += GameMath.SellValue(record.Type, record.Mut)
			end
		end
		if addCreature(bot, creature :: string, mutation ~= "None" and mutation or nil, now) then
			bot.Nest = nil
			bot.Log.FirstHatch = bot.Log.FirstHatch or (now - bot.JoinedAt)
			return
		end
		bot.Nest = nil -- no room and not better: sell it (ignored)
	end

	-- 2. More slots when the base is full.
	local slotCost = GameMath.UpgradeCost("Slots", bot.Upgrades.Slots)
	if full and slotCost and bot.Cash >= slotCost then
		bot.Cash -= slotCost
		bot.Upgrades.Slots += 1
		bot.Log.FirstUpgrade = bot.Log.FirstUpgrade or (now - bot.JoinedAt)
		table.insert(bot.Log.Purchases, now - bot.JoinedAt)
		return
	end

	-- 3. Best creature on the belt that we can afford.
	local pick, pickIncome, pickPrice = nil, 0, 0
	local _, worstIncome = worstIndex(bot)
	local worst = select(1, worstIndex(bot))
	for index, item in ipairs(belt.Items) do
		local price = GameMath.CreaturePrice(item.Type, item.Mut)
		local value = GameMath.CreatureIncome(item.Type, item.Mut)
		local budget = bot.Cash
		if full and worst then
			local record = bot.Creatures[worst]
			budget += GameMath.SellValue(record.Type, record.Mut)
			if value < worstIncome * 1.5 then
				budget = -1 -- not worth swapping
			end
		end
		if price <= budget and value > pickIncome then
			pick, pickIncome, pickPrice = index, value, price
		end
	end
	if pick then
		if full and worst then
			local record = table.remove(bot.Creatures, worst)
			bot.Cash += GameMath.SellValue(record.Type, record.Mut)
		end
		local item = table.remove(belt.Items, pick)
		bot.Cash -= pickPrice
		addCreature(bot, item.Type, item.Mut, now)
		bot.Log.FirstBuy = bot.Log.FirstBuy or (now - bot.JoinedAt)
		return
	end

	-- 4. An egg in the nest (the best one that costs under a third of our cash).
	if not bot.Nest then
		local choice = nil
		for _, eggId in ipairs({ "SnowEgg", "FrostEgg", "GoldenEgg" }) do
			local egg = Config.Eggs[eggId]
			if bot.Cash >= egg.Price * (eggId == "SnowEgg" and 1 or 3) then
				choice = eggId
			end
		end
		if choice and #bot.Creatures >= 2 then
			bot.Cash -= Config.Eggs[choice].Price
			bot.Nest = { Egg = choice, ReadyAt = now + Config.Eggs[choice].HatchSeconds }
			bot.Log.FirstEgg = bot.Log.FirstEgg or (now - bot.JoinedAt)
			table.insert(bot.Log.Purchases, now - bot.JoinedAt)
			return
		end
	end
end

local function stepBot(bot: any, belt: any, now: number, isNight: boolean, canAct: boolean)
	if now < bot.JoinedAt then
		return
	end
	local earned = income(bot) * (isNight and Config.Night.IncomeMult or 1) * STEP + bot.Carry
	bot.Cash += math.floor(earned)
	bot.Carry = earned - math.floor(earned)
	if canAct and now >= bot.NextAction then
		bot.NextAction = now + 1
		act(bot, belt, now)
	end
end

--------------------------------------------------------------------------
-- First minutes of a new player
--------------------------------------------------------------------------
-- Returns the bot's log for one seed: { FirstBuy, FirstUpgrade, FirstEgg,
-- FirstHatch, Purchases = { t... }, Buys2Min, LongestGap, TypesOwned, Income2Min }.
function EconomySim.FirstMinutes(seed: number, seconds: number?)
	local belt = newBelt(seed)
	local bot = newBot(seed, 0)
	local total = seconds or 300
	local income2 = 0
	for step = 0, math.floor(total / STEP) do
		local now = step * STEP
		local isNight = GameMath.NightState(now)
		stepBelt(belt, now, isNight)
		stepBot(bot, belt, now, isNight, true)
		if now == 120 then
			income2 = income(bot)
		end
	end
	local log = bot.Log
	local buys, gap, last = 0, 0, 0
	for _, t in ipairs(log.Purchases) do
		if t <= 120 then
			buys += 1
			gap = math.max(gap, t - last)
			last = t
		end
	end
	gap = math.max(gap, 120 - last)
	local types = 0
	for _ in pairs(log.Types) do
		types += 1
	end
	log.Buys2Min = buys
	log.LongestGap = gap
	log.TypesOwned = types
	log.Income2Min = income2
	return log
end

--------------------------------------------------------------------------
-- Snowball: a veteran with a head start and a newcomer on the same server.
--------------------------------------------------------------------------
-- opts = { Seed, HeadStart (s), Seconds (after the newcomer joins), Steal (boolean) }
-- Returns { VeteranIncome = {t -> income}, NewcomerIncome = {...}, Checkpoints, ... }.
function EconomySim.Snowball(opts: any)
	local belt = newBelt(opts.Seed)
	local veteran = newBot(opts.Seed, 0)
	local newcomer = newBot(opts.Seed + 99, opts.HeadStart)
	local stealRng = GameMath.Rng(opts.Seed * 13 + 5)
	local total = opts.HeadStart + opts.Seconds
	local samples = {}
	local nextSample = 0
	local nextSteal = opts.HeadStart + 60
	local raids = 0

	local function tryLock(bot: any, now: number)
		-- A careful player re-locks whenever the lock is ready.
		if now >= bot.LockReadyAt and now >= bot.LockedUntil then
			local cost = GameMath.LockCost(income(bot))
			if bot.Cash >= cost then
				bot.Cash -= cost
				bot.Log.LockSpent += cost
				bot.LockedUntil = now + Config.Lock.Seconds
				bot.LockReadyAt = bot.LockedUntil + Config.Lock.Recharge
			end
		end
	end

	local function trySteal(thief: any, owner: any, now: number)
		if now < owner.LockedUntil or #owner.Creatures == 0 then
			return
		end
		-- Thieves go for the most valuable creature; half the tries get tagged.
		local best, bestIncome = bestIndex(owner)
		local slot = GameMath.FirstFreeSlot(thief.Creatures, GameMath.SlotCount(thief.Upgrades.Slots))
		if not slot then
			-- A thief with a full base sells their worst creature first (you need a free slot to steal).
			local worst, worstIncome = worstIndex(thief)
			if worst and worstIncome < bestIncome then
				local sold = table.remove(thief.Creatures, worst)
				thief.Cash += GameMath.SellValue(sold.Type, sold.Mut)
				slot = sold.Slot
			end
		end
		if best and slot and stealRng() < 0.5 then
			local record = table.remove(owner.Creatures, best)
			record.Slot = slot
			table.insert(thief.Creatures, record)
			thief.Log.Stolen += 1
			owner.Log.Lost += 1
			owner.LockedUntil = math.max(owner.LockedUntil, now + Config.Steal.RobbedShield)
		end
	end

	for step = 0, math.floor(total / STEP) do
		local now = step * STEP
		local isNight = GameMath.NightState(now)
		stepBelt(belt, now, isNight)
		-- Alternate who reaches the belt first.
		if step % 2 == 0 then
			stepBot(veteran, belt, now, isNight, true)
			stepBot(newcomer, belt, now, isNight, true)
		else
			stepBot(newcomer, belt, now, isNight, true)
			stepBot(veteran, belt, now, isNight, true)
		end
		if opts.Steal and now >= opts.HeadStart then
			tryLock(veteran, now)
			tryLock(newcomer, now)
			if now >= nextSteal then
				-- They take turns: one raid every 30 seconds.
				nextSteal = now + 30
				raids += 1
				if raids % 2 == 1 then
					trySteal(newcomer, veteran, now)
				else
					trySteal(veteran, newcomer, now)
				end
			end
		end
		if now >= nextSample then
			table.insert(samples, { T = now, Veteran = income(veteran), Newcomer = income(newcomer), VeteranCash = veteran.Cash })
			nextSample += 60
		end
	end
	return {
		Samples = samples,
		Veteran = veteran,
		Newcomer = newcomer,
		VeteranIncome = income(veteran),
		NewcomerIncome = income(newcomer),
	}
end

-- Income of the veteran at minute `minute` of a Snowball result.
function EconomySim.IncomeAt(result: any, minute: number, who: string?): number
	local sample = result.Samples[minute + 1] or result.Samples[#result.Samples]
	return sample[who or "Veteran"]
end

-- The most a base can ever earn per second (before pass / night multipliers).
function EconomySim.IncomeCap(): number
	local bestIncome, bestMult = 0, 1
	for _, creature in ipairs(Config.Creatures) do
		bestIncome = math.max(bestIncome, creature.Income)
	end
	for _, mutation in ipairs(Config.Mutations) do
		bestMult = math.max(bestMult, mutation.Mult)
	end
	return GameMath.MaxSlots() * bestIncome * bestMult
end

-- Averages over `seeds` simulated servers: a veteran with a 4 hour head
-- start and a newcomer who then plays 2 hours, with and without stealing.
function EconomySim.SnowballSummary(seeds: number)
	local minutes = { 10, 30, 60, 120, 240, 270, 360 }
	local sum = { Seeds = seeds, At = {}, Newcomer30 = 0, Newcomer120 = 0, StealVeteran = 0, StealNewcomer = 0, VeteranLost = 0, VeteranLockSpent = 0, NewcomerLockSpent = 0 }
	for _, minute in ipairs(minutes) do
		sum.At[minute] = 0
	end
	for seed = 1, seeds do
		local quiet = EconomySim.Snowball({ Seed = seed, HeadStart = 4 * 3600, Seconds = 2 * 3600, Steal = false })
		local steal = EconomySim.Snowball({ Seed = seed, HeadStart = 4 * 3600, Seconds = 2 * 3600, Steal = true })
		for _, minute in ipairs(minutes) do
			sum.At[minute] += EconomySim.IncomeAt(quiet, minute) / seeds
		end
		sum.Newcomer30 += EconomySim.IncomeAt(quiet, 270, "Newcomer") / seeds
		sum.Newcomer120 += quiet.NewcomerIncome / seeds
		sum.StealVeteran += steal.VeteranIncome / seeds
		sum.StealNewcomer += steal.NewcomerIncome / seeds
		sum.VeteranLost += steal.Veteran.Log.Lost / seeds
		sum.VeteranLockSpent += steal.Veteran.Log.LockSpent / seeds
		sum.NewcomerLockSpent += steal.Newcomer.Log.LockSpent / seeds
	end
	return sum
end

local function median(values: { number }): number
	table.sort(values)
	return values[math.ceil(#values / 2)]
end

-- Summary over several seeds (printed by tools/run_logic_tests.py --econ).
function EconomySim.Report(seeds: number?): { string }
	local lines = {}
	local firstBuy, buys, gaps, income2, firstEgg, firstUpgrade = {}, {}, {}, {}, {}, {}
	local n = seeds or 20
	for seed = 1, n do
		local log = EconomySim.FirstMinutes(seed)
		table.insert(firstBuy, log.FirstBuy or 999)
		table.insert(buys, log.Buys2Min)
		table.insert(gaps, log.LongestGap)
		table.insert(income2, log.Income2Min)
		table.insert(firstEgg, log.FirstEgg or 999)
		table.insert(firstUpgrade, log.FirstUpgrade or 999)
	end
	table.insert(lines, string.format(
		"first 2 minutes (%d seeds, median): first buy %.1fs, %d purchases, longest wait %.1fs, income %d/s, first egg %.0fs, first slot upgrade %.0fs",
		n, median(firstBuy), median(buys), median(gaps), median(income2), median(firstEgg), median(firstUpgrade)
	))
	local sum = EconomySim.SnowballSummary(4)
	table.insert(lines, string.format(
		"veteran income/s (avg of %d servers): 10min %d, 30min %d, 1h %d, 2h %d, 4h %d, 6h %d (hard cap %d)",
		sum.Seeds, sum.At[10], sum.At[30], sum.At[60], sum.At[120], sum.At[240], sum.At[360], EconomySim.IncomeCap()
	))
	table.insert(lines, string.format(
		"newcomer (joins when the veteran has played 4h): after 30min %d/s (%.0f%% of the veteran), after 2h %d/s (%.0f%%)",
		sum.Newcomer30, 100 * sum.Newcomer30 / sum.At[270], sum.Newcomer120, 100 * sum.Newcomer120 / sum.At[360]
	))
	table.insert(lines, string.format(
		"with stealing: veteran %d/s, newcomer %d/s (%.0f%%); veteran lost %.0f creatures and paid %s for locks (newcomer %s)",
		sum.StealVeteran, sum.StealNewcomer, 100 * sum.StealNewcomer / math.max(1, sum.StealVeteran),
		sum.VeteranLost, string.format("%d", sum.VeteranLockSpent), string.format("%d", sum.NewcomerLockSpent)
	))
	return lines
end

return EconomySim
