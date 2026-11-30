--[[
	NurseryManager  (ModuleScript)
	Location: ServerScriptService > Server > NurseryManager

	Grow-a-Garden hooks:
	  * EGG SHOP with rotating stock: a new stock every 5 minutes
	    (GameMath.RollStock, same on every server for the same window), a
	    countdown in GameState (ShopLeft), a "restocks in 30 s!" warning and
	    a big "EGG SHOP RESTOCKED!" callout so players come back.
	  * NURSERY: plant a Snow Egg in a pot, wait, hatch a random creature
	    (with a mutation roll). Timers are unix times (HatchAt), so they keep
	    running while the player is offline.
	  * Personal Robux restock (MonetizationManager calls PersonalRestock).
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))

local NurseryManager = {}

local S
local rng = Random.new()
local lastWindow = -1
local warned = -1

local function now(): number
	return S.BaseManager.Now()
end

local function potCount(player: Player): number
	return Config.Map.PotCount + (player:GetAttribute("VIP") and Config.Monetization.VIPExtraPots or 0)
end

-- Resets the player's per-window buy counts when the window changed.
local function syncWindow(data, window: number)
	if data.ShopBuys.Window ~= window then
		data.ShopBuys.Window = window
		data.ShopBuys.Counts = {}
		data.ShopBuys.PersonalSeed = 0
	end
end

-- { Window, Left, Items = { [eggId] = { Stock, Left, Price, Name } } }
function NurseryManager:StockFor(player: Player)
	local data = S.DataManager:Get(player)
	local window, left = GameMath.ShopWindow(now())
	local out = { Window = window, Left = left, Items = {} }
	if not data then
		return out
	end
	syncWindow(data, window)
	local stock = GameMath.RollStock(window, data.ShopBuys.PersonalSeed)
	for eggId, qty in pairs(stock) do
		local egg = GameMath.Egg(eggId)
		out.Items[eggId] = {
			Stock = qty,
			Left = math.max(0, qty - (data.ShopBuys.Counts[eggId] or 0)),
			Price = egg and egg.Price or 0,
			Name = egg and egg.Name or eggId,
		}
	end
	return out
end

function NurseryManager:GiveEgg(player: Player, eggId: string, count: number?)
	local data = S.DataManager:Get(player)
	if not data or not GameMath.Egg(eggId) then
		return false
	end
	data.Eggs[eggId] = (data.Eggs[eggId] or 0) + (count or 1)
	S.BaseManager:MarkDirty(player)
	return true
end

function NurseryManager:PersonalRestock(player: Player)
	local data = S.DataManager:Get(player)
	if not data then
		return false
	end
	syncWindow(data, (GameMath.ShopWindow(now())))
	data.ShopBuys.PersonalSeed += 1
	data.ShopBuys.Counts = {}
	S.Callout(player, "Restock")
	S.BaseManager:PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Pot visuals (an egg sitting in the pot; the client shows the countdown)
--------------------------------------------------------------------------
local function potPart(player: Player, pot: number): BasePart?
	local index = S.BaseManager:GetBaseIndex(player)
	local base = index and S.BaseManager:BaseModel(index)
	local pots = base and base:FindFirstChild("Pots")
	return pots and pots:FindFirstChild("Pot" .. pot) :: BasePart?
end

function NurseryManager:RefreshPot(player: Player, pot: number)
	local part = potPart(player, pot)
	local data = S.DataManager:Get(player)
	if not part or not data then
		return
	end
	local entry = data.Nursery[tostring(pot)]
	local eggModel = part:FindFirstChild("Egg") :: BasePart?
	if entry then
		part:SetAttribute("Egg", entry.Egg)
		part:SetAttribute("HatchAt", entry.HatchAt)
		if not eggModel then
			local e = Instance.new("Part")
			e.Name = "Egg"
			e.Shape = Enum.PartType.Ball
			e.Size = Vector3.new(2.2, 2.8, 2.2)
			e.Anchored = true
			e.CanCollide = false
			e.Material = Enum.Material.SmoothPlastic
			e.CFrame = CFrame.new(part.Position + Vector3.new(0, 2.6, 0))
			e.Parent = part
			eggModel = e
		end
		local colors = { SnowEgg = Color3.fromRGB(240, 248, 255), FrostEgg = Color3.fromRGB(140, 210, 255), AuroraEgg = Color3.fromRGB(110, 255, 210), GoldenPresentEgg = Color3.fromRGB(255, 200, 60), CaveEgg = Color3.fromRGB(120, 240, 255) }
		local em = eggModel :: BasePart
		em.Color = colors[entry.Egg] or Color3.new(1, 1, 1)
		em.Material = entry.Egg == "AuroraEgg" and Enum.Material.Neon or Enum.Material.SmoothPlastic
	else
		part:SetAttribute("Egg", nil)
		part:SetAttribute("HatchAt", nil)
		if eggModel then
			eggModel:Destroy()
		end
	end
end

--------------------------------------------------------------------------
-- Remote handlers
--------------------------------------------------------------------------
local function onBuyEgg(player: Player, eggId: any)
	local egg = GameMath.Egg(eggId)
	local data = S.DataManager:Get(player)
	if not egg or not egg.InShop or not data then
		return
	end
	local item = NurseryManager:StockFor(player).Items[egg.Id]
	if not item or item.Left <= 0 then
		S.Notify(player, egg.Name .. " sold out! Restock soon", "error", "Error")
		return
	end
	if not S.BaseManager:SpendCash(player, egg.Price) then
		S.Notify(player, "Need $" .. Util.FormatCash(egg.Price), "error", "Error")
		return
	end
	data.ShopBuys.Counts[egg.Id] = (data.ShopBuys.Counts[egg.Id] or 0) + 1
	data.Eggs[egg.Id] = (data.Eggs[egg.Id] or 0) + 1
	S.Notify(player, "Bought a " .. egg.Name .. "! Plant it in your nursery", "success", "Purchase")
	S.BaseManager:PushProfile(player)
end

local function onPlantEgg(player: Player, pot: any, eggId: any)
	local data = S.DataManager:Get(player)
	local egg = GameMath.Egg(eggId)
	if not data or not egg or not RemoteGuard.Int(pot, 1, potCount(player)) then
		return
	end
	if data.Nursery[tostring(pot)] then
		S.Notify(player, "That pot is busy", "error", "Error")
		return
	end
	if (data.Eggs[egg.Id] or 0) < 1 then
		S.Notify(player, "You have no " .. egg.Name, "error", "Error")
		return
	end
	data.Eggs[egg.Id] -= 1
	if data.Eggs[egg.Id] <= 0 then
		data.Eggs[egg.Id] = nil
	end
	local t = now()
	data.Nursery[tostring(pot)] = { Egg = egg.Id, PlantedAt = t, HatchAt = t + GameMath.HatchSeconds(egg.Id) }
	NurseryManager:RefreshPot(player, pot)
	S.Notify(player, "Planted! Hatches in " .. Util.FormatLongTime(GameMath.HatchSeconds(egg.Id)) .. " (even while you're offline)", "success", "Plant")
	S.BaseManager:PushProfile(player)
end

-- Returns the hatched record or nil.
function NurseryManager:Hatch(player: Player, pot: number)
	local data = S.DataManager:Get(player)
	if not data then
		return nil
	end
	local entry = data.Nursery[tostring(pot)]
	local state = GameMath.PotState(entry, now())
	if state ~= "Ready" then
		S.Notify(player, state == "Growing" and "Not ready yet!" or "Nothing planted", "error", "Error")
		return nil
	end
	if S.BaseManager:FreeSlots(player) < 1 then
		S.Notify(player, "Base full! Sell one or buy a slot first", "error", "Error")
		return nil
	end
	local night = S.Night ~= nil and S.Night:IsNight()
	local id, mut = GameMath.RollHatch(entry.Egg, rng, night)
	if not id then
		return nil
	end
	data.Nursery[tostring(pot)] = nil
	local record = { Id = id, Mut = mut }
	local slot = S.BaseManager:AddCreature(player, record)
	if not slot then
		data.Nursery[tostring(pot)] = entry -- keep the egg if placing failed
		return nil
	end
	data.Stats.Hatched += 1
	self:RefreshPot(player, pot)
	local name = GameMath.DisplayName(id, mut)
	S.Notify(player, "HATCHED: " .. name .. "! +$" .. Util.FormatCash(GameMath.CreatureIncome(record)) .. "/s", "success", "Hatch")
	Remotes.Event("Effect"):FireClient(player, "Hatch", { Creature = id, Mut = mut, Slot = slot })
	if mut and GameMath.MutationMult(mut) >= Config.MutationAnnounceMult then
		S.Callout(nil, "Mutation", { string.upper(mut), string.upper(GameMath.Creature(id).Name) }, { By = player.DisplayName })
	end
	local def = GameMath.Creature(id)
	if def and GameMath.Rarity(def.Rarity).Order >= 6 then
		S.NotifyAll(player.DisplayName .. " hatched a " .. name .. "!", "event", "MutationFanfare")
	end
	S.BaseManager:PushProfile(player)
	return record
end

local function onHatchEgg(player: Player, pot: any)
	if not RemoteGuard.Int(pot, 1, potCount(player)) then
		return
	end
	NurseryManager:Hatch(player, pot)
end

--------------------------------------------------------------------------
-- Restock clock
--------------------------------------------------------------------------
function NurseryManager:Step()
	local window, left = GameMath.ShopWindow(now())
	local state = Remotes.GameState()
	state:SetAttribute("ShopWindow", window)
	state:SetAttribute("ShopLeft", left)
	if lastWindow ~= -1 and window ~= lastWindow then
		S.Callout(nil, "Restock")
		for _, player in ipairs(S.BaseManager:Players()) do
			S.BaseManager:PushProfile(player)
		end
	end
	if lastWindow ~= window then
		lastWindow = window
	end
	local warnAt = Config.T(Config.Shop.AnnounceBefore)
	if left <= warnAt and warned ~= window then
		warned = window
		S.NotifyAll("Egg shop restocks in " .. math.floor(left) .. " s!", "event", "Click")
	end
end

function NurseryManager:Init(services)
	S = services
	RemoteGuard.On("BuyEgg", onBuyEgg)
	RemoteGuard.On("PlantEgg", onPlantEgg)
	RemoteGuard.On("HatchEgg", onHatchEgg)
end

function NurseryManager:Start()
	S.Safe.Loop("NurseryManager", "Server/NurseryManager.luau", 1, function()
		self:Step()
	end)
end

function NurseryManager:ProfileLoaded(player: Player, data)
	-- Drop broken nursery entries, show the eggs that kept growing offline.
	for key, entry in pairs(data.Nursery) do
		local pot = tonumber(key)
		if not pot or type(entry) ~= "table" or not GameMath.Egg(entry.Egg) or type(entry.HatchAt) ~= "number" then
			data.Nursery[key] = nil
		end
	end
	for pot = 1, potCount(player) do
		self:RefreshPot(player, pot)
	end
	local ready = 0
	for _, entry in pairs(data.Nursery) do
		if GameMath.PotState(entry, now()) == "Ready" then
			ready += 1
		end
	end
	if ready > 0 then
		S.Notify(player, ready .. " egg(s) hatched while you were away! Tap your pots", "success", "Hatch")
	end
end

return NurseryManager
