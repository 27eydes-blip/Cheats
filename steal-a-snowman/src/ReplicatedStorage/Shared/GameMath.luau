--[[
	GameMath  (ModuleScript)
	Location: ReplicatedStorage > Shared > GameMath

	Every formula of the game as a PURE function (no Roblox instances, no
	clocks: the caller passes the time in). The server calls these, the UI
	shows the same numbers, and ServerScriptService > Tests > TestHarness
	checks them.
]]

local Config = require(script.Parent:WaitForChild("Config", 20))

local GameMath = {}

--------------------------------------------------------------------------
-- Deterministic random numbers (same result in Studio, live servers and
-- the offline test runner). rng() returns a number in [0, 1).
--------------------------------------------------------------------------
-- 32-bit multiply without losing precision in doubles.
local function mul32(a: number, b: number): number
	local low = bit32.band(a, 0xFFFF)
	local high = bit32.rshift(a, 16)
	return (low * b + (high * b % 0x10000) * 0x10000) % 0x100000000
end

function GameMath.Rng(seed: number): () -> number
	-- Scramble the seed first so close seeds (restock 1, 2, 3...) give
	-- unrelated numbers.
	local h = math.floor(math.abs(seed)) % 0x100000000
	h = bit32.bxor(h, bit32.rshift(h, 16))
	h = mul32(h, 0x45D9F3B)
	h = bit32.bxor(h, bit32.rshift(h, 16))
	h = mul32(h, 0x45D9F3B)
	h = bit32.bxor(h, bit32.rshift(h, 16))
	local state = h % 2147483647
	if state == 0 then
		state = 1234567
	end
	return function(): number
		state = (state * 48271) % 2147483647
		return (state - 1) / 2147483646
	end
end

-- Picks from a list of { value, weight } pairs with a roll in [0, 1).
function GameMath.RollWeighted(pairsList: { any }, roll: number): any
	local total = 0
	for _, entry in ipairs(pairsList) do
		total += entry[2]
	end
	local target = roll * total
	local running = 0
	for _, entry in ipairs(pairsList) do
		running += entry[2]
		if target < running then
			return entry[1]
		end
	end
	return pairsList[#pairsList][1]
end

--------------------------------------------------------------------------
-- Creatures: income, price, mutations
--------------------------------------------------------------------------
function GameMath.MutationMult(mutationId: string?): number
	local mutation = Config.GetMutation(mutationId)
	return mutation and mutation.Mult or 1
end

-- Candy Cash per second of one creature (0 for unknown types).
function GameMath.CreatureIncome(typeId: string, mutationId: string?): number
	local creature = Config.GetCreature(typeId)
	if not creature then
		return 0
	end
	return creature.Income * GameMath.MutationMult(mutationId)
end

function GameMath.CreaturePrice(typeId: string, mutationId: string?): number
	local creature = Config.GetCreature(typeId)
	if not creature then
		return 0
	end
	local mutation = Config.GetMutation(mutationId)
	return math.floor(creature.Price * (mutation and mutation.PriceMult or 1) + 0.5)
end

function GameMath.SellValue(typeId: string, mutationId: string?): number
	return math.floor(GameMath.CreaturePrice(typeId, mutationId) * Config.Economy.SellRefund)
end

-- Seconds until a creature has paid for itself.
function GameMath.PaybackSeconds(typeId: string, mutationId: string?): number
	local income = GameMath.CreatureIncome(typeId, mutationId)
	if income <= 0 then
		return math.huge
	end
	return GameMath.CreaturePrice(typeId, mutationId) / income
end

-- Income per second of a whole base (before multipliers).
function GameMath.BaseIncome(creatures: { any }): number
	local total = 0
	for _, record in ipairs(creatures) do
		total += GameMath.CreatureIncome(record.Type, record.Mut)
	end
	return total
end

function GameMath.FriendBonus(friendsInServer: number): number
	return math.min(Config.Social.MaxFriendBonus, math.max(0, friendsInServer) * Config.Social.FriendBonus)
end

-- flags: { Night: boolean?, DoubleCash: boolean?, VIP: boolean?, Friends: number? }
function GameMath.IncomeMultiplier(flags: any): number
	local mult = 1
	if flags.Night then
		mult *= Config.Night.IncomeMult
	end
	if flags.DoubleCash then
		mult *= 2
	end
	local bonus = GameMath.FriendBonus(flags.Friends or 0)
	if flags.VIP then
		bonus += Config.Monetization.VIPCashBonus
	end
	return mult * (1 + bonus)
end

-- Mutation for one roll in [0, 1). luck multiplies every chance; the total
-- chance never exceeds Config.MutationMaxTotalChance. Returns an id or "None".
function GameMath.RollMutation(roll: number, luck: number?): string
	local scale = math.max(0, luck or 1)
	local total = 0
	for _, mutation in ipairs(Config.Mutations) do
		total += mutation.Chance * scale
	end
	if total > Config.MutationMaxTotalChance then
		scale *= Config.MutationMaxTotalChance / total
	end
	local running = 0
	for _, mutation in ipairs(Config.Mutations) do
		running += mutation.Chance * scale
		if roll < running then
			return mutation.Id
		end
	end
	return "None"
end

-- Chance of any mutation at this luck (for UI and tests).
function GameMath.MutationChance(luck: number?): number
	local total = 0
	for _, mutation in ipairs(Config.Mutations) do
		total += mutation.Chance * math.max(0, luck or 1)
	end
	return math.min(total, Config.MutationMaxTotalChance)
end

--------------------------------------------------------------------------
-- Conveyor belt
--------------------------------------------------------------------------
local beltPool: { any }? = nil
local function getBeltPool(): { any }
	if not beltPool then
		local pool = {}
		for _, creature in ipairs(Config.Creatures) do
			if creature.Weight > 0 then
				table.insert(pool, { creature.Id, creature.Weight })
			end
		end
		beltPool = pool
	end
	return beltPool :: { any }
end

-- The creature type for the n-th belt spawn. Every StarterEvery-th spawn is
-- a cheap starter so a brand-new player can always afford something.
function GameMath.RollBeltCreature(spawnIndex: number, roll: number): string
	local belt = Config.Belt
	if belt.StarterEvery > 0 and spawnIndex % belt.StarterEvery == 0 then
		local index = math.min(#belt.StarterPool, math.floor(roll * #belt.StarterPool) + 1)
		return belt.StarterPool[index]
	end
	return GameMath.RollWeighted(getBeltPool(), roll)
end

-- Seconds a creature rides the belt.
function GameMath.BeltTravelSeconds(): number
	return Config.Belt.Length / Config.Belt.Speed
end

-- Distance along the belt (0..Length), or nil once it has fallen off the end.
function GameMath.BeltDistance(spawnedAt: number, now: number): number?
	local distance = (now - spawnedAt) * Config.Belt.Speed
	if distance < 0 or distance > Config.Belt.Length then
		return nil
	end
	return distance
end

--------------------------------------------------------------------------
-- Bases: slots, nests, upgrades, lock
--------------------------------------------------------------------------
function GameMath.MaxLevel(kind: string): number
	local upgrade = Config.Upgrades[kind]
	return upgrade and #upgrade.Costs or 0
end

-- Cost of the NEXT level (nil when maxed or unknown).
function GameMath.UpgradeCost(kind: string, currentLevel: number): number?
	local upgrade = Config.Upgrades[kind]
	if not upgrade then
		return nil
	end
	return upgrade.Costs[currentLevel + 1]
end

function GameMath.SlotCount(slotsLevel: number): number
	local level = math.clamp(slotsLevel, 0, GameMath.MaxLevel("Slots"))
	return Config.Base.StartSlots + level * Config.Upgrades.Slots.PerLevel
end

function GameMath.MaxSlots(): number
	return GameMath.SlotCount(GameMath.MaxLevel("Slots"))
end

function GameMath.NestCount(nestsLevel: number): number
	local level = math.clamp(nestsLevel, 0, GameMath.MaxLevel("Nests"))
	return Config.Base.StartNests + level * Config.Upgrades.Nests.PerLevel
end

-- Local (x, z) offset of slot `index` from the base centre. Row 1 is at the
-- back wall; the front (towards the belt) is -Z in base space.
function GameMath.SlotOffset(index: number): (number, number)
	local columns = Config.Base.SlotColumns
	local spacing = Config.Base.SlotSpacing
	local column = (index - 1) % columns
	local row = (index - 1) // columns
	local x = (column - (columns - 1) / 2) * spacing + 2.5 -- shifted right: the nests sit along the left wall
	local z = Config.Base.Depth / 2 - 6 - row * spacing
	return x, z
end

-- Nests sit along the left wall.
function GameMath.NestOffset(index: number): (number, number)
	return -Config.Base.Width / 2 + 3.5, -Config.Base.Depth / 2 + 6 + (index - 1) * 6
end

-- First empty slot number, or nil when the base is full.
function GameMath.FirstFreeSlot(creatures: { any }, slotCount: number): number?
	local used = {}
	for _, record in ipairs(creatures) do
		used[record.Slot] = true
	end
	for slot = 1, slotCount do
		if not used[slot] then
			return slot
		end
	end
	return nil
end

-- Price of one base lock: grows with income so rich bases pay more.
function GameMath.LockCost(baseIncome: number): number
	return math.max(Config.Lock.MinCost, math.floor(baseIncome * Config.Lock.IncomeSeconds))
end

-- Seconds a thief must stand next to a creature in a base with this laser level.
function GameMath.GrabSeconds(lasersLevel: number, isRevenge: boolean?): number
	local seconds = Config.Steal.GrabSeconds + math.max(0, lasersLevel) * Config.Upgrades.Lasers.GrabSeconds
	if isRevenge then
		seconds *= Config.Steal.RevengeGrabMult
	end
	return seconds
end

-- Seconds the vault door holds a thief in place after the grab.
function GameMath.DoorHoldSeconds(doorLevel: number): number
	return math.max(0, doorLevel) * Config.Upgrades.Door.HoldSeconds
end

-- Everything a base is worth (cash + creatures at belt price). Leaderboard value.
function GameMath.NetWorth(cash: number, creatures: { any }): number
	local total = cash
	for _, record in ipairs(creatures) do
		total += GameMath.CreaturePrice(record.Type, record.Mut)
	end
	return math.floor(total)
end

-- Makes a saved creature list safe to use: drops unknown types, duplicate
-- uids (dupes), duplicate / out-of-range slots and anything over the slot
-- count. Returns the number of records removed.
function GameMath.SanitizeCreatures(creatures: { any }, slotCount: number): number
	local seenUid, seenSlot = {}, {}
	local kept = {}
	for _, record in ipairs(creatures) do
		local ok = type(record) == "table"
			and type(record.Uid) == "string"
			and Config.GetCreature(record.Type) ~= nil
			and type(record.Slot) == "number"
			and record.Slot >= 1
			and record.Slot <= slotCount
			and math.floor(record.Slot) == record.Slot
		if ok and not seenUid[record.Uid] and not seenSlot[record.Slot] then
			seenUid[record.Uid] = true
			seenSlot[record.Slot] = true
			if record.Mut ~= nil and not Config.GetMutation(record.Mut) then
				record.Mut = nil
			end
			table.insert(kept, record)
		end
	end
	local removed = #creatures - #kept
	table.clear(creatures)
	for index, record in ipairs(kept) do
		creatures[index] = record
	end
	return removed
end

--------------------------------------------------------------------------
-- Offline earnings (server time in, capped)
--------------------------------------------------------------------------
-- Returns payout, secondsCounted. `lastSeen` and `now` are os.time() values
-- from the SERVER. A clock that went backwards, a first visit (lastSeen 0)
-- or a break shorter than MinSeconds pays nothing.
function GameMath.OfflinePayout(baseIncome: number, lastSeen: number, now: number, isVIP: boolean?, doubleCash: boolean?): (number, number)
	local offline = Config.Offline
	if type(lastSeen) ~= "number" or lastSeen <= 0 or baseIncome <= 0 then
		return 0, 0
	end
	local away = now - lastSeen
	if away ~= away or away < offline.MinSeconds then
		return 0, 0
	end
	local cap = isVIP and offline.VIPCapSeconds or offline.CapSeconds
	local counted = math.min(away, cap)
	local payout = baseIncome * counted * offline.Rate
	if doubleCash then
		payout *= 2
	end
	return math.floor(payout), counted
end

--------------------------------------------------------------------------
-- Egg shop restock (the same stock on every server)
--------------------------------------------------------------------------
function GameMath.RestockId(now: number, interval: number?): number
	return math.floor(now / (interval or Config.Shop.RestockSeconds))
end

function GameMath.RestockIn(now: number, interval: number?): number
	local seconds = interval or Config.Shop.RestockSeconds
	return seconds - (now % seconds)
end

-- Stock for a restock number: { [eggId] = amount }. `reroll` > 0 gives a
-- player's personal Robux restock (a different roll for the same period).
function GameMath.ShopStock(restockId: number, reroll: number?): { [string]: number }
	local rng = GameMath.Rng(restockId * 7919 + (reroll or 0) * 104729 + 17)
	local stock = {}
	for _, entry in ipairs(Config.Shop.Stock) do
		local appears = rng() < entry.Chance
		local amount = entry.Min + math.floor(rng() * (entry.Max - entry.Min + 1))
		if appears then
			stock[entry.Id] = math.min(entry.Max, amount)
		end
	end
	return stock
end

-- Hatch result for an egg: creature type, mutation ("None" if plain).
function GameMath.RollEgg(eggId: string, creatureRoll: number, mutationRoll: number, extraLuck: number?): (string?, string)
	local egg = Config.GetEgg(eggId)
	if not egg then
		return nil, "None"
	end
	local creature = GameMath.RollWeighted(egg.Pool, creatureRoll)
	return creature, GameMath.RollMutation(mutationRoll, egg.Luck * (extraLuck or 1))
end

--------------------------------------------------------------------------
-- Blizzard Night cycle. `elapsed` = seconds since the server started.
-- Returns isNight, secondsLeftInThisPhase, nightNumber.
--------------------------------------------------------------------------
function GameMath.NightState(elapsed: number, scale: number?): (boolean, number, number)
	local night = Config.Night
	local s = scale or 1
	local first = night.FirstDelay / s
	local duration = night.Duration / s
	local period = (night.Interval + night.Duration) / s
	if elapsed < first then
		return false, first - elapsed, 0
	end
	local t = elapsed - first
	local cycle = math.floor(t / period)
	local within = t - cycle * period
	if within < duration then
		return true, duration - within, cycle + 1
	end
	return false, period - within, cycle + 1
end

return GameMath
