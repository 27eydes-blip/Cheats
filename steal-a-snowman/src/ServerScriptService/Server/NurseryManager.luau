--[[
	NurseryManager  (ModuleScript)
	Location: ServerScriptService > Server > NurseryManager

	The Creature Nursery and the rotating egg shop (Grow a Garden hooks):

	  * EGG SHOP: restocks every Config.Shop.RestockSeconds for everyone at
	    the same moment (stock comes from GameMath.ShopStock(restock number),
	    so every server shows the same eggs). Each player has their own
	    "bought" counts per restock. A countdown is replicated in GameState
	    and a "restocked!" announcement goes out.
	  * NESTS: plant an egg in a nest in your base, wait, hatch a random
	    creature (with boosted mutation luck). ReadyAt is an os.time() stamp
	    in the save, so eggs keep hatching while the player is offline.
	  * EVENT SHOP: limited-time items (Config.Event).

	Everything is validated here: stock left, cash, egg counts, nest index,
	timers. The client only sends "buy this egg", "plant in nest 2", "hatch".
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
local CreatureFactory = require(script.Parent:WaitForChild("CreatureFactory", 20))

local NurseryManager = {}

local S
local rng = Random.new()
local currentRestock = -1
local restockOffset = 0 -- debug: /restock shifts the schedule

local function interval(): number
	return math.max(5, Config.Shop.RestockSeconds / Config.TimeScale())
end

local function shopTime(): number
	return os.time() + restockOffset
end

function NurseryManager:RestockId(): number
	return GameMath.RestockId(shopTime(), interval())
end

-- The player's shop record for the current restock (reset when it changes).
local function shopRecord(data: any): any
	local id = NurseryManager:RestockId()
	if data.Shop.RestockId ~= id then
		data.Shop.RestockId = id
		data.Shop.Reroll = 0
		data.Shop.Bought = {}
	end
	return data.Shop
end

-- { [eggId] = left } for this player right now.
function NurseryManager:StockFor(player: Player): { [string]: number }
	local base = S.BaseManager:GetBase(player)
	if not base then
		return {}
	end
	local record = shopRecord(base.Data)
	local stock = GameMath.ShopStock(record.RestockId, record.Reroll)
	local left = {}
	for eggId, amount in pairs(stock) do
		left[eggId] = math.max(0, amount - (record.Bought[eggId] or 0))
	end
	return left
end

--------------------------------------------------------------------------
-- Eggs
--------------------------------------------------------------------------
-- Adds eggs to a player's inventory (respects the cap). Returns how many were added.
function NurseryManager:GiveEgg(player: Player, eggId: string, count: number?): number
	local base = S.BaseManager:GetBase(player)
	if not base or not Config.GetEgg(eggId) then
		return 0
	end
	local have = base.Data.Eggs[eggId] or 0
	local add = math.clamp(math.floor(count or 1), 0, Config.EggCap - have)
	base.Data.Eggs[eggId] = have + add
	if add > 0 then
		S.PushProfile(player)
	end
	return add
end

function NurseryManager:TryBuyEgg(player: Player, eggId: string): boolean
	local base = S.BaseManager:GetBase(player)
	local egg = Config.GetEgg(eggId)
	if not base or not egg then
		return false
	end
	local left = self:StockFor(player)[eggId] or 0
	if left <= 0 then
		S.Notify(player, "Sold out!", "Come back at the next restock.", "error", "Error")
		return false
	end
	if (base.Data.Eggs[eggId] or 0) >= Config.EggCap then
		S.Notify(player, "Too many eggs", "Plant some first!", "error", "Error")
		return false
	end
	if egg.Price <= 0 or not S.BaseManager:TrySpend(player, egg.Price) then
		S.Notify(player, "Not enough Candy Cash", string.format("%s costs 🍬 %s", egg.Name, Util.Short(egg.Price)), "error", "Error")
		return false
	end
	local record = shopRecord(base.Data)
	record.Bought[eggId] = (record.Bought[eggId] or 0) + 1
	base.Data.Eggs[eggId] = (base.Data.Eggs[eggId] or 0) + 1
	S.Notify(player, egg.Icon .. " " .. egg.Name .. " bought!", "Plant it in a nest in your base.", "success", "PurchaseDing")
	S.PushProfile(player)
	return true
end

-- Robux restock: a fresh personal roll for the current period.
function NurseryManager:Reroll(player: Player): boolean
	local base = S.BaseManager:GetBase(player)
	if not base then
		return false
	end
	local record = shopRecord(base.Data)
	record.Reroll += 1
	record.Bought = {}
	S.Notify(player, "🔄 Restocked!", "Fresh eggs just for you.", "success", "Restock")
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Nests
--------------------------------------------------------------------------
local function findNest(data: any, slot: number): (any, number?)
	for index, nest in ipairs(data.Nests) do
		if nest.Slot == slot then
			return nest, index
		end
	end
	return nil, nil
end

-- Shows the planted eggs of a base (egg models + timer attributes the
-- client turns into a countdown).
function NurseryManager:RefreshNests(base: any)
	local nests = base.Model:FindFirstChild("Nests")
	if not nests then
		return
	end
	for _, bowl in ipairs(nests:GetChildren()) do
		local slot = bowl:GetAttribute("Nest") or 0
		local nest = base.Data and findNest(base.Data, slot) or nil
		local old = bowl:FindFirstChild("EggModel")
		if old and (not nest or old:GetAttribute("Egg") ~= nest.Egg) then
			old:Destroy()
			old = nil
		end
		local label = bowl:FindFirstChild("NestGui") and bowl.NestGui:FindFirstChild("Label")
		local nestPrompt = bowl:FindFirstChild("NestPrompt")
		if nest then
			local egg = Config.Eggs[nest.Egg]
			if not old then
				local model = CreatureFactory.BuildEgg(nest.Egg)
				model.Name = "EggModel"
				model:PivotTo(CFrame.new(bowl.Position + Vector3.new(0, 0.6, 0)))
				model.Parent = bowl
			end
			-- os.time() stamp -> synced server clock for the client countdown.
			bowl:SetAttribute("Egg", nest.Egg)
			bowl:SetAttribute("ReadyAt", Workspace:GetServerTimeNow() + (nest.ReadyAt - os.time()))
			if label then
				label.Text = egg.Icon .. " " .. egg.Name
			end
			if nestPrompt then
				nestPrompt.ActionText = "Hatch"
			end
		else
			bowl:SetAttribute("Egg", nil)
			bowl:SetAttribute("ReadyAt", nil)
			if label then
				label.Text = ""
			end
			if nestPrompt then
				nestPrompt.ActionText = "Plant an egg"
			end
		end
	end
end

function NurseryManager:TryPlant(player: Player, slot: number, eggId: string): boolean
	local base = S.BaseManager:GetBase(player)
	local egg = Config.GetEgg(eggId)
	if not base or not egg then
		return false
	end
	local data = base.Data
	if slot > GameMath.NestCount(data.Upgrades.Nests) then
		S.Notify(player, "Nest locked", "Buy the Nursery Nest upgrade.", "error", "Error")
		return false
	end
	if findNest(data, slot) then
		S.Notify(player, "Nest busy", "There's already an egg in that nest.", "error", "Error")
		return false
	end
	if (data.Eggs[eggId] or 0) < 1 then
		S.Notify(player, "No " .. egg.Name, "Buy one in the egg shop.", "error", "Error")
		return false
	end
	data.Eggs[eggId] -= 1
	local seconds = math.max(1, math.ceil(egg.HatchSeconds / Config.TimeScale()))
	table.insert(data.Nests, { Slot = slot, Egg = eggId, ReadyAt = os.time() + seconds })
	self:RefreshNests(base)
	S.Notify(player, egg.Icon .. " Planted!", string.format("Hatches in %s, even while you're offline.", Util.FormatLongTime(seconds)), "success", "EggPlant")
	S.PushProfile(player)
	return true
end

function NurseryManager:TryHatch(player: Player, slot: number): boolean
	local base = S.BaseManager:GetBase(player)
	if not base then
		return false
	end
	local data = base.Data
	local nest, index = findNest(data, slot)
	if not nest or not index then
		return false
	end
	local left = nest.ReadyAt - os.time()
	if left > 0 then
		S.Notify(player, "Not ready", "Hatches in " .. Util.FormatLongTime(left), "error", "Error")
		return false
	end
	if not S.BaseManager:FreeSlot(base) then
		S.Notify(player, "Base full!", "Sell a creature or buy more slots, then hatch.", "error", "Error")
		S.OpenPanel(player, "Base")
		return false
	end
	local creatureId, mutation = GameMath.RollEgg(nest.Egg, rng:NextNumber(), rng:NextNumber())
	if not creatureId then
		return false
	end
	-- Take the egg out of the nest first, then add the creature.
	table.remove(data.Nests, index)
	local record = S.BaseManager:AddCreature(player, creatureId, mutation ~= "None" and mutation or nil)
	if not record then
		table.insert(data.Nests, nest) -- should never happen: put the egg back
		return false
	end
	data.Stats.Hatched += 1
	self:RefreshNests(base)
	local name = Util.CreatureName(record.Type, record.Mut)
	S.Notify(player, "🐣 It hatched!", string.format("%s  +🍬 %s/s", name, Util.Short(GameMath.CreatureIncome(record.Type, record.Mut))), "success", "Hatch")
	S.Effect("Hatch", { BaseIndex = base.Index, Nest = slot, Slot = record.Slot, Type = record.Type, Mut = record.Mut })
	S.MutationCallout(player, record.Type, record.Mut, "hatched")
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Event shop (limited time)
--------------------------------------------------------------------------
local function eventItem(itemId: string): any
	for _, item in ipairs(Config.Event.Items) do
		if item.Id == itemId then
			return item
		end
	end
	return nil
end

function NurseryManager:TryBuyEventItem(player: Player, itemId: string): boolean
	local base = S.BaseManager:GetBase(player)
	local item = eventItem(itemId)
	if not base or not item then
		return false
	end
	if not Config.IsEventOpen(os.time()) then
		S.Notify(player, "Event closed", "The event shop isn't open right now.", "error", "Error")
		return false
	end
	if item.Kind == "Egg" then
		local egg = Config.Eggs[item.Id]
		local bought = base.Data.EventBought[item.Id] or 0
		if bought >= (item.Limit or 1) then
			S.Notify(player, "Limit reached", "You bought all of these already.", "error", "Error")
			return false
		end
		if (base.Data.Eggs[item.Id] or 0) >= Config.EggCap then
			S.Notify(player, "Too many eggs", "Plant some first!", "error", "Error")
			return false
		end
		if not S.BaseManager:TrySpend(player, egg.Price) then
			S.Notify(player, "Not enough Candy Cash", string.format("%s costs 🍬 %s", egg.Name, Util.Short(egg.Price)), "error", "Error")
			return false
		end
		base.Data.EventBought[item.Id] = bought + 1
		base.Data.Eggs[item.Id] = (base.Data.Eggs[item.Id] or 0) + 1
		S.Notify(player, egg.Icon .. " " .. egg.Name .. " bought!", "Limited-time egg. Plant it in a nest.", "success", "PurchaseDing")
		S.PushProfile(player)
		return true
	elseif item.Kind == "Skin" then
		-- Robux: MonetizationManager prompts and grants on the receipt.
		if S.MonetizationManager and S.MonetizationManager.PromptProduct then
			S.MonetizationManager:PromptProduct(player, "Skin" .. item.Id)
		end
		return false
	end
	return false
end

-- What the shop window shows.
function NurseryManager:ShopSnapshot(player: Player): any
	local base = S.BaseManager:GetBase(player)
	if not base then
		return nil
	end
	local left = self:StockFor(player)
	local stock = {}
	for _, eggId in ipairs(Config.EggOrder) do
		if left[eggId] ~= nil then
			table.insert(stock, { Id = eggId, Left = left[eggId], Price = Config.Eggs[eggId].Price })
		end
	end
	local open = Config.IsEventOpen(os.time())
	local event = { Open = open, Name = Config.Event.Name, EndsIn = open and math.max(0, Config.Event.EndsAt - os.time()) or 0, Items = {} }
	if open then
		for _, item in ipairs(Config.Event.Items) do
			if item.Kind == "Egg" then
				table.insert(event.Items, { Id = item.Id, Kind = "Egg", Price = Config.Eggs[item.Id].Price, Left = (item.Limit or 1) - (base.Data.EventBought[item.Id] or 0) })
			else
				table.insert(event.Items, { Id = item.Id, Kind = item.Kind, Owned = S.BaseManager:OwnsSkin(player, item.Id) })
			end
		end
	end
	return { Stock = stock, RestockIn = GameMath.RestockIn(shopTime(), interval()), RestockId = self:RestockId(), Event = event }
end

--------------------------------------------------------------------------
-- Restock clock
--------------------------------------------------------------------------
function NurseryManager:Tick()
	local id = self:RestockId()
	local state = Remotes.GameState()
	state:SetAttribute("RestockAt", Workspace:GetServerTimeNow() + GameMath.RestockIn(shopTime(), interval()))
	local open = Config.IsEventOpen(os.time())
	state:SetAttribute("EventOpen", open)
	state:SetAttribute("EventEndsAt", open and Workspace:GetServerTimeNow() + math.max(0, Config.Event.EndsAt - os.time()) or 0)
	if id ~= currentRestock then
		local first = currentRestock == -1
		currentRestock = id
		state:SetAttribute("RestockId", id)
		if not first then
			local stock = GameMath.ShopStock(id)
			if stock.GoldenEgg then
				S.Callout({ Text = "🥇 GOLDEN EGG IN THE SHOP!", Sub = "The egg shop just restocked. Only 1 each!", Color = Config.Eggs.GoldenEgg.Color, Sound = "Restock", Kind = "Restock" })
			else
				S.NotifyAll("🥚 Egg shop restocked!", stock.FrostEgg and "Frost Eggs are in stock!" or "Fresh Snow Eggs are in.", "info", "Restock")
			end
		end
	end
end

-- Debug: jump to the next restock right now.
function NurseryManager:ForceRestock()
	restockOffset += GameMath.RestockIn(shopTime(), interval())
	self:Tick()
end

--------------------------------------------------------------------------
-- Requests
--------------------------------------------------------------------------
local function onBuyEgg(player: Player, eggId: any)
	if not RemoteGuard.String(eggId, 20) or not Config.GetEgg(eggId) then
		return
	end
	NurseryManager:TryBuyEgg(player, eggId)
end

local function onPlantEgg(player: Player, slot: any, eggId: any)
	if not RemoteGuard.Int(slot, 1, GameMath.NestCount(99)) or not RemoteGuard.String(eggId, 20) or not Config.GetEgg(eggId) then
		return
	end
	NurseryManager:TryPlant(player, slot, eggId)
end

local function onHatchEgg(player: Player, slot: any)
	if not RemoteGuard.Int(slot, 1, GameMath.NestCount(99)) then
		return
	end
	NurseryManager:TryHatch(player, slot)
end

local function onBuyEventItem(player: Player, itemId: any)
	if not RemoteGuard.String(itemId, 30) then
		return
	end
	NurseryManager:TryBuyEventItem(player, itemId)
end

local function onGetShop(player: Player)
	return NurseryManager:ShopSnapshot(player)
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function NurseryManager:OnBaseAssigned(base: any)
	self:RefreshNests(base)
end

function NurseryManager:OnBaseReleased(base: any)
	local nests = base.Model:FindFirstChild("Nests")
	if nests then
		for _, bowl in ipairs(nests:GetChildren()) do
			local old = bowl:FindFirstChild("EggModel")
			if old then
				old:Destroy()
			end
			bowl:SetAttribute("Egg", nil)
			bowl:SetAttribute("ReadyAt", nil)
		end
	end
end

function NurseryManager:Init(services)
	S = services
end

function NurseryManager:Start()
	RemoteGuard.On("BuyEgg", onBuyEgg)
	RemoteGuard.On("PlantEgg", onPlantEgg)
	RemoteGuard.On("HatchEgg", onHatchEgg)
	RemoteGuard.On("BuyEventItem", onBuyEventItem)
	RemoteGuard.OnInvoke("GetShop", onGetShop)
	self:Tick()
	task.spawn(function()
		while true do
			task.wait(1)
			local ok, err = pcall(self.Tick, self)
			if not ok then
				warn("[SAS] NurseryManager (Server/NurseryManager.luau): Tick failed: " .. tostring(err))
			end
		end
	end)
end

return NurseryManager
