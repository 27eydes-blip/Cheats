--[[
	EconomySim  (ModuleScript)
	Location: ServerScriptService > Tests > EconomySim

	A second-by-second simulation of one player using ONLY GameMath + Config
	(the same functions the server uses). A greedy bot buys off a simulated
	belt, upgrades slots, swaps weak creatures out and plants Snow Eggs.

		EconomySim.Run({ Seconds = 120, Seed = 1 }) -> report

	TestHarness uses it to check that:
	  * the first 2 minutes are fun: a buy in the first ~10 s, several more
	    buys, income keeps climbing, never stuck with nothing to do;
	  * rich players can't snowball forever: each doubling of income takes
	    longer than the last, income is hard-capped by slots, and one stolen
	    creature from a rich base is a huge comeback for a new player.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local EconomySim = {}

function EconomySim.Run(opts)
	opts = opts or {}
	local seconds = opts.Seconds or 120
	local rng = Random.new(opts.Seed or 1)
	local cash = opts.StartCash or Config.Income.StartCash
	local extraSlots = 0
	local creatures = {} -- array of records
	local belt = {} -- { Id, Mut, Price, SpawnedAt }
	local nextSpawn = 0
	local nextBuy = 0
	local report = {
		FirstBuyAt = nil,
		Buys = {}, -- times of each purchase
		IncomeAt = {}, -- [second] = income/s
		LongestIdle = 0, -- longest time with a free slot and nothing affordable on the belt
		SlotsBought = 0,
		Sold = 0,
		EggsHatched = 0,
	}
	local idleSince = nil
	local pot = nil -- one nursery pot: { HatchAt }
	local spawnEvery = Config.Belt.SpawnInterval

	local function income(): number
		return GameMath.RawIncome(creatures)
	end
	local function slots(): number
		return GameMath.SlotCount(extraSlots)
	end
	local function worstIndex(): number?
		local worst, at = math.huge, nil
		for i, r in ipairs(creatures) do
			local inc = GameMath.CreatureIncome(r)
			if inc < worst then
				worst, at = inc, i
			end
		end
		return at
	end

	for t = 0, seconds do
		-- Belt: spawn, expire.
		while t >= nextSpawn do
			local id, mut = GameMath.RollBelt(rng, false)
			table.insert(belt, { Id = id, Mut = mut, Price = GameMath.BeltPrice(id, mut), SpawnedAt = nextSpawn })
			nextSpawn += spawnEvery
		end
		for i = #belt, 1, -1 do
			if t - belt[i].SpawnedAt > Config.Belt.TravelSeconds then
				table.remove(belt, i)
			end
		end

		-- Income.
		cash += income() * Config.Income.TickSeconds

		-- Nursery: plant a Snow Egg when cheap relative to cash, hatch when ready.
		if pot and t >= pot.HatchAt and #creatures < slots() then
			local id, mut = GameMath.RollHatch("SnowEgg", rng, false)
			table.insert(creatures, { Id = id, Mut = mut })
			report.EggsHatched += 1
			pot = nil
		end
		local egg = GameMath.Egg("SnowEgg")
		if not pot and egg and t > 30 and cash >= egg.Price * 3 then
			cash -= egg.Price
			pot = { HatchAt = t + GameMath.HatchSeconds("SnowEgg") }
		end

		-- Slot upgrade when it costs under 45 s of income and the base is full.
		local slotCost = GameMath.SlotCost(extraSlots)
		if slotCost and #creatures >= slots() and cash >= slotCost and slotCost <= income() * 45 then
			cash -= slotCost
			extraSlots += 1
			report.SlotsBought += 1
		end

		-- Buy the best affordable creature on the belt.
		if t >= nextBuy then
			local bestI, bestIncome = nil, 0
			for i, item in ipairs(belt) do
				local inc = GameMath.CreatureIncome(item)
				if item.Price <= cash and inc > bestIncome then
					bestI, bestIncome = i, inc
				end
			end
			if bestI then
				local full = #creatures >= slots()
				local wi = full and worstIndex() or nil
				local worthIt = not full or (wi ~= nil and bestIncome > GameMath.CreatureIncome(creatures[wi]) * 2)
				if worthIt then
					if full and wi then
						cash += GameMath.SellValue(creatures[wi])
						table.remove(creatures, wi)
						report.Sold += 1
					end
					local item = table.remove(belt, bestI)
					cash -= item.Price
					table.insert(creatures, { Id = item.Id, Mut = item.Mut })
					table.insert(report.Buys, t)
					report.FirstBuyAt = report.FirstBuyAt or t
					nextBuy = t + Config.Belt.BuyCooldown
				end
			end
		end

		-- Idle tracking: free slot, nothing bought this second and nothing on
		-- the belt is affordable (saving up for a while is fine, stuck is not).
		local affordable = report.Buys[#report.Buys] == t
		for _, item in ipairs(belt) do
			if item.Price <= cash then
				affordable = true
				break
			end
		end
		if #creatures < slots() and not affordable then
			idleSince = idleSince or t
			report.LongestIdle = math.max(report.LongestIdle, t - idleSince)
		else
			idleSince = nil
		end

		report.IncomeAt[t] = income()
	end
	report.FinalIncome = income()
	report.FinalCash = cash
	report.Slots = slots()
	report.Creatures = creatures
	return report
end

-- Seconds until income first reaches `target` (nil if never).
function EconomySim.TimeToIncome(report, target: number): number?
	local t = 0
	while report.IncomeAt[t] do
		if report.IncomeAt[t] >= target then
			return t
		end
		t += 1
	end
	return nil
end

-- Doubling times: when income went 2x, 4x, 8x... of `from`.
function EconomySim.DoublingTimes(report, from: number): { number }
	local out = {}
	local target = from * 2
	local last = EconomySim.TimeToIncome(report, from)
	if not last then
		return out
	end
	while true do
		local at = EconomySim.TimeToIncome(report, target)
		if not at then
			break
		end
		table.insert(out, at - last)
		last = at
		target *= 2
	end
	return out
end

-- Hard ceiling: every slot filled with the best creature at the best mutation.
function EconomySim.MaxPossibleIncome(): number
	local best = 0
	for _, def in ipairs(Config.Creatures) do
		best = math.max(best, def.Income)
	end
	local bestMut = 1
	for _, m in ipairs(Config.Mutations) do
		bestMut = math.max(bestMut, m.Mult)
	end
	return Config.Base.MaxSlots * best * bestMut
end

return EconomySim
