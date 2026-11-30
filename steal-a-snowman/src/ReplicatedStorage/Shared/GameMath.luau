--[[
	GameMath  (ModuleScript)
	Location: ReplicatedStorage > Shared > GameMath

	Every rule of the game as PURE functions (no Instances, no clocks: the
	caller passes `now`). The server calls these to decide; the client calls
	them only to preview numbers. TestHarness and the economy sim test them.

	Sections: lookups, income, offline payout, belt + mutation rolls, prices,
	base upgrades, steal rules, anti-teleport, egg shop stock, hatching,
	night schedule.
]]

local Config = require(script.Parent:WaitForChild("Config", 20))

local GameMath = {}

--------------------------------------------------------------------------
-- Lookups
--------------------------------------------------------------------------
local creatureById = {}
for _, c in ipairs(Config.Creatures) do
	creatureById[c.Id] = c
end
local mutationById = {}
for _, m in ipairs(Config.Mutations) do
	mutationById[m.Id] = m
end
local eggById = {}
for _, e in ipairs(Config.Eggs) do
	eggById[e.Id] = e
end
local rarityById = {}
for _, r in ipairs(Config.Rarities) do
	rarityById[r.Id] = r
end

function GameMath.Creature(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return creatureById[id]
end

function GameMath.Mutation(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return mutationById[id]
end

function GameMath.Egg(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return eggById[id]
end

function GameMath.Rarity(id: any)
	return rarityById[id]
end

function GameMath.MutationMult(mutId: any): number
	local m = GameMath.Mutation(mutId)
	return m and m.Mult or 1
end

-- "Golden Reindeer", "Snowman"
function GameMath.DisplayName(creatureId: string, mutId: string?): string
	local def = GameMath.Creature(creatureId)
	local name = def and def.Name or creatureId
	if mutId and GameMath.Mutation(mutId) then
		return mutId .. " " .. name
	end
	return name
end

--------------------------------------------------------------------------
-- Income
--------------------------------------------------------------------------
-- A creature record is { Id = "Snowman", Mut = "Golden"?, Uid = 12 }.
function GameMath.CreatureIncome(record): number
	local def = GameMath.Creature(record and record.Id)
	if not def then
		return 0
	end
	return def.Income * GameMath.MutationMult(record.Mut)
end

-- ctx = { Night = bool, Cash2x = bool, Friends = number }
function GameMath.IncomeMultiplier(ctx): number
	ctx = ctx or {}
	local mult = 1
	if ctx.Night then
		mult *= Config.Income.NightMult
	end
	if ctx.Cash2x then
		mult *= 2
	end
	local friends = math.clamp(math.floor(ctx.Friends or 0), 0, Config.Income.FriendBonusMax)
	mult *= 1 + friends * Config.Income.FriendBonusPer
	return mult
end

-- Raw income per second of a base (no multipliers). `creatures` is a map
-- or array of records.
function GameMath.RawIncome(creatures): number
	local total = 0
	for _, record in pairs(creatures or {}) do
		total += GameMath.CreatureIncome(record)
	end
	return total
end

function GameMath.BaseIncome(creatures, ctx): number
	return GameMath.RawIncome(creatures) * GameMath.IncomeMultiplier(ctx)
end

--------------------------------------------------------------------------
-- Offline payout: server time only, capped, at a reduced rate.
--------------------------------------------------------------------------
-- rawIncome = income/s WITHOUT night/friend bonus (Cash2x still counts).
-- Returns payout, secondsCounted.
function GameMath.OfflinePayout(rawIncome: number, lastOnline: number?, now: number, ctx): (number, number)
	ctx = ctx or {}
	if type(lastOnline) ~= "number" or lastOnline <= 0 or type(now) ~= "number" then
		return 0, 0
	end
	local elapsed = now - lastOnline
	if elapsed ~= elapsed or elapsed < Config.Income.Offline.MinSeconds then
		return 0, 0 -- server hop, or a clock that went backwards
	end
	local cap = ctx.VIP and Config.Income.Offline.VIPCapSeconds or Config.Income.Offline.CapSeconds
	local counted = math.min(elapsed, cap)
	local rate = math.max(0, rawIncome) * Config.Income.Offline.Rate * (ctx.Cash2x and 2 or 1)
	return math.floor(rate * counted), counted
end

--------------------------------------------------------------------------
-- Random rolls. `rng` is a Random (or anything with :NextNumber()).
--------------------------------------------------------------------------
local function weightedPick(rng, entries: { { any } }): any
	local total = 0
	for _, e in ipairs(entries) do
		total += e[2]
	end
	if total <= 0 then
		return nil
	end
	local roll = rng:NextNumber() * total
	for _, e in ipairs(entries) do
		roll -= e[2]
		if roll < 0 then
			return e[1]
		end
	end
	return entries[#entries][1]
end
GameMath.WeightedPick = weightedPick

local function rareOrBetter(def): boolean
	local r = GameMath.Rarity(def.Rarity)
	return r ~= nil and r.Order >= 3
end

-- Belt weights (optionally night-boosted): { {id, weight}, ... }
function GameMath.BeltWeights(night: boolean?): { { any } }
	local out = {}
	for _, def in ipairs(Config.Creatures) do
		if def.BeltWeight > 0 then
			local w = def.BeltWeight
			if night and rareOrBetter(def) then
				w *= Config.Belt.NightLuck
			end
			table.insert(out, { def.Id, w })
		end
	end
	return out
end

-- Mutation odds for a source ("Belt" | "Egg"), boost multiplies every chance.
-- Returns { {mutId, chance}, ... } and the chance of no mutation.
function GameMath.MutationOdds(source: string, boost: number?): ({ { any } }, number)
	local out = {}
	local sum = 0
	for _, m in ipairs(Config.Mutations) do
		local chance = (m[source] or 0) * (boost or 1)
		table.insert(out, { m.Id, chance })
		sum += chance
	end
	return out, math.max(0, 1 - sum)
end

function GameMath.RollMutation(rng, source: string, boost: number?): string?
	local roll = rng:NextNumber()
	local odds = GameMath.MutationOdds(source, boost)
	for _, entry in ipairs(odds) do
		roll -= entry[2]
		if roll < 0 then
			return entry[1]
		end
	end
	return nil
end

function GameMath.RollBelt(rng, night: boolean?): (string, string?)
	local id = weightedPick(rng, GameMath.BeltWeights(night))
	local mut = GameMath.RollMutation(rng, "Belt", night and 2 or 1)
	return id, mut
end

--------------------------------------------------------------------------
-- Prices
--------------------------------------------------------------------------
function GameMath.BeltPrice(creatureId: string, mutId: string?): number
	local def = GameMath.Creature(creatureId)
	if not def then
		return math.huge
	end
	return math.floor(def.Price * GameMath.MutationMult(mutId) ^ Config.MutationPriceExponent + 0.5)
end

function GameMath.SellValue(record): number
	if not record then
		return 0
	end
	return math.floor(GameMath.BeltPrice(record.Id, record.Mut) * 0.5)
end

-- Payback time in seconds (Price / Income) of a creature on the belt.
function GameMath.Payback(creatureId: string): number
	local def = GameMath.Creature(creatureId)
	return def and def.Price / def.Income or math.huge
end

--------------------------------------------------------------------------
-- Base upgrades
--------------------------------------------------------------------------
-- Slots: total slots for `extra` bought upgrades.
function GameMath.SlotCount(extra: number, _vip: boolean?): number
	return math.min(Config.Base.StartSlots + math.max(0, extra or 0), Config.Base.MaxSlots)
end

-- Cost of the NEXT slot (nil when maxed).
function GameMath.SlotCost(extra: number): number?
	if GameMath.SlotCount(extra) >= Config.Base.MaxSlots then
		return nil
	end
	return math.floor(Config.Base.SlotCost.Base * Config.Base.SlotCost.Growth ^ (extra or 0))
end

-- Next level cost for "Vault" / "Lasers" (nil when maxed).
function GameMath.UpgradeCost(kind: string, level: number): number?
	local def = Config.Base[kind]
	if not def or not def.Costs then
		return nil
	end
	return def.Costs[(level or 0) + 1]
end

-- Price of a Candy Lock: 20 s of current income, at least MinCost.
function GameMath.LockCost(incomePerSecond: number): number
	local lock = Config.Base.Lock
	return math.max(lock.MinCost, math.floor(math.max(0, incomePerSecond) * lock.CostSeconds))
end

-- Can a base start a Candy Lock now? (locks + cooldowns are unix times)
function GameMath.CanLock(now: number, lockedUntil: number?, lockCooldownUntil: number?): (boolean, string?)
	if (lockedUntil or 0) > now then
		return false, "Already locked"
	end
	if (lockCooldownUntil or 0) > now then
		return false, "Lock recharging"
	end
	return true, nil
end

function GameMath.LaserDuration(level: number): number
	return Config.Base.Lasers.Duration[level] or 0
end

--------------------------------------------------------------------------
-- Steal rules
--------------------------------------------------------------------------
function GameMath.GrabSeconds(vaultLevel: number, revenge: boolean?): number
	local t = Config.Steal.GrabSeconds + (vaultLevel or 0) * Config.Base.Vault.GrabBonus
	if revenge then
		t *= Config.Steal.RevengeGrabMult
	end
	return t
end

--[[
	Can `thief` start stealing slot `slot` of `owner`'s base? Pure check, the
	server fills the context:
	{
		Now, ThiefId, OwnerId,
		ThiefCarrying (bool), ThiefFreeSlots (number), ThiefCooldownUntil,
		ThiefJoinedAt, OwnerJoinedAt,
		Record (creature at that slot or nil), SlotBusy (being grabbed/carried),
		LockedUntil, ShieldUntil, Distance (thief -> slot, studs),
		ThiefDead (bool)
	}
	Returns ok, reason.
]]
function GameMath.CanSteal(c): (boolean, string?)
	if type(c) ~= "table" then
		return false, "Bad request"
	end
	local now = c.Now or 0
	if c.ThiefId == nil or c.ThiefId == c.OwnerId then
		return false, "That's your own base"
	end
	if c.ThiefDead then
		return false, "You're knocked out"
	end
	if not c.Record or not GameMath.Creature(c.Record.Id) then
		return false, "Nothing to steal there"
	end
	if c.SlotBusy then
		return false, "Someone is already stealing it"
	end
	if c.ThiefCarrying then
		return false, "You're already carrying one"
	end
	if (c.LockedUntil or 0) > now then
		return false, "Base is locked"
	end
	if (c.ShieldUntil or 0) > now then
		return false, "Base was just robbed, try again soon"
	end
	if c.OwnerJoinedAt and now - c.OwnerJoinedAt < Config.Steal.JoinProtection then
		return false, "New player protection"
	end
	if c.ThiefJoinedAt and now - c.ThiefJoinedAt < Config.Steal.ThiefJoinDelay then
		return false, "Explore a bit first!"
	end
	if (c.ThiefCooldownUntil or 0) > now then
		return false, "Catch your breath"
	end
	if (c.ThiefFreeSlots or 0) < 1 then
		return false, "Your base is full"
	end
	if type(c.Distance) ~= "number" or c.Distance ~= c.Distance or c.Distance > Config.Steal.GrabRange then
		return false, "Too far away"
	end
	return true, nil
end

-- Anti-teleport check for a carrier: moving `dist` studs (flat) in `dt`
-- seconds is fine at up to CarryWalkSpeed * TeleportTolerance plus slack.
function GameMath.CarryMoveOk(dist: number, dt: number): boolean
	if dist ~= dist or dt ~= dt then
		return false
	end
	local allowed = Config.Steal.CarryWalkSpeed * Config.Steal.TeleportTolerance * math.max(dt, 0) + Config.Steal.TeleportSlack
	return dist <= allowed
end

-- Is a flat point inside a square base (centre, size) with an extra pad?
function GameMath.InSquare(px: number, pz: number, cx: number, cz: number, size: number, pad: number?): boolean
	local half = size / 2 + (pad or 0)
	return math.abs(px - cx) <= half and math.abs(pz - cz) <= half
end

function GameMath.CanTag(c): (boolean, string?)
	-- { TaggerId, CarrierId, Distance, TaggerCooldownUntil, Now }
	if c.TaggerId == nil or c.TaggerId == c.CarrierId then
		return false, "Can't tag yourself"
	end
	if (c.TaggerCooldownUntil or 0) > (c.Now or 0) then
		return false, "Tag recharging"
	end
	if type(c.Distance) ~= "number" or c.Distance ~= c.Distance or c.Distance > Config.Steal.TagRange then
		return false, "Too far"
	end
	return true, nil
end

--------------------------------------------------------------------------
-- Egg shop: the same stock everywhere for the same 5-minute window.
--------------------------------------------------------------------------
function GameMath.ShopWindow(now: number): (number, number)
	local length = Config.T(Config.Shop.RestockSeconds)
	local index = math.floor(now / length)
	local left = (index + 1) * length - now
	return index, left
end

-- personalSeed > 0 = a Robux personal restock (different roll for that player).
function GameMath.RollStock(windowIndex: number, personalSeed: number?): { [string]: number }
	local seed = (Config.Shop.Seed + windowIndex * 7919 + (personalSeed or 0) * 104729) % 2147483646 + 1
	local rng = Random.new(seed)
	local stock = {}
	for _, egg in ipairs(Config.Eggs) do
		local rule = Config.Shop.Stock[egg.Id]
		if egg.InShop and rule then
			local inStock = rng:NextNumber() < rule.Chance
			local qty = rng:NextInteger(rule.Min, rule.Max)
			stock[egg.Id] = inStock and qty or 0
		end
	end
	return stock
end

function GameMath.HatchSeconds(eggId: string): number
	local egg = GameMath.Egg(eggId)
	return egg and Config.T(egg.HatchSeconds) or math.huge
end

function GameMath.EggWeights(eggId: string): { { any } }
	local egg = GameMath.Egg(eggId)
	local out = {}
	if not egg then
		return out
	end
	-- Config order so rolls are deterministic for a seed.
	for _, def in ipairs(Config.Creatures) do
		local w = egg.Weights[def.Id]
		if w and w > 0 then
			table.insert(out, { def.Id, w })
		end
	end
	return out
end

function GameMath.RollHatch(eggId: string, rng, night: boolean?): (string?, string?)
	local id = weightedPick(rng, GameMath.EggWeights(eggId))
	if not id then
		return nil, nil
	end
	return id, GameMath.RollMutation(rng, "Egg", night and 2 or 1)
end

-- Is a pot ready? pot = { Egg, PlantedAt, HatchAt }
function GameMath.PotState(pot, now: number): string
	if type(pot) ~= "table" or not pot.Egg then
		return "Empty"
	end
	if now >= (pot.HatchAt or math.huge) then
		return "Ready"
	end
	return "Growing"
end

--------------------------------------------------------------------------
-- Night schedule (from server start). Returns phase, secondsLeftInPhase.
-- phase: "Day" | "Warning" | "Night"
--------------------------------------------------------------------------
function GameMath.NightPhase(elapsed: number): (string, number)
	local interval = Config.T(Config.Night.Interval)
	local duration = Config.T(Config.Night.Duration)
	local warn = Config.T(Config.Night.WarnBefore)
	local t = elapsed % interval
	local nightStart = interval - duration
	if t >= nightStart then
		return "Night", interval - t
	elseif t >= nightStart - warn then
		return "Warning", nightStart - t
	end
	return "Day", nightStart - warn - t
end

--------------------------------------------------------------------------
-- Map layout (pure numbers, shared by MapBuilder, managers, client, sims)
-- The belt runs along X at z = 0. Bases 1-4 sit on the -Z side facing +Z,
-- bases 5-8 on the +Z side facing -Z. "Forward" = toward the belt.
--------------------------------------------------------------------------
-- Returns centre x, z and the forward direction sign (+1 = faces +Z).
function GameMath.BaseCenter(index: number): (number, number, number)
	local m = Config.Map
	local perSide = m.BaseCount // 2
	local side = index <= perSide and -1 or 1
	local k = (index - 1) % perSide
	local x = (k - (perSide - 1) / 2) * (m.BaseSize + m.BaseGap)
	local z = side * (m.BeltGap + m.BaseSize / 2)
	return x, z, -side
end

-- Base-local (lx = right, lf = toward the belt) -> world x, z.
function GameMath.BaseToWorld(index: number, lx: number, lf: number): (number, number)
	local cx, cz, fwd = GameMath.BaseCenter(index)
	-- facing +Z: right = -X; facing -Z: right = +X
	return cx - lx * fwd, cz + lf * fwd
end

-- Slot 1..MaxSlots: rows of SlotColumns from the front (belt side) backwards.
function GameMath.SlotLocal(slot: number): (number, number)
	local m = Config.Map
	local col = (slot - 1) % m.SlotColumns
	local row = (slot - 1) // m.SlotColumns
	return (col - (m.SlotColumns - 1) / 2) * m.SlotSpacing, 7 - row * m.SlotSpacing
end

function GameMath.SlotWorld(index: number, slot: number): (number, number)
	local lx, lf = GameMath.SlotLocal(slot)
	return GameMath.BaseToWorld(index, lx, lf)
end

-- Nursery pots stand along the back wall.
function GameMath.PotLocal(pot: number): (number, number)
	return (pot - 2.5) * 8, -Config.Map.BaseSize / 2 + 3
end

-- Belt position (x) of an item `age` seconds after it spawned.
function GameMath.BeltX(age: number): number
	local length = Config.Map.BeltLength
	return -length / 2 + math.clamp(age / Config.Belt.TravelSeconds, 0, 1) * length
end

-- Which base (index) contains a world point, or nil.
function GameMath.BaseAt(x: number, z: number, pad: number?): number?
	for i = 1, Config.Map.BaseCount do
		local cx, cz = GameMath.BaseCenter(i)
		if GameMath.InSquare(x, z, cx, cz, Config.Map.BaseSize, pad) then
			return i
		end
	end
	return nil
end

return GameMath
