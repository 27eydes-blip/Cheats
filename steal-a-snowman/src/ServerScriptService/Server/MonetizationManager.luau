--[[
	MonetizationManager  (ModuleScript)
	Location: ServerScriptService > Server > MonetizationManager

	Every Robux purchase. NOTHING HERE WINS A STEAL: no speed, no faster
	grabs, no un-stealable creatures.
	  * 2x Candy Cash (pass)   -> income x2, also offline
	  * North Pole VIP (pass)  -> gold name, +10% cash, 4 h offline cap
	  * Base skins (passes)    -> cosmetic
	  * Restock (product)      -> a personal re-roll of the egg shop
	  * 5-minute lock (product)-> the same lock everyone can buy with Candy
	                              Cash, but longer; it has a cooldown so a
	                              base can never stay locked forever
	  * Event skin (product)   -> cosmetic, limited-time shop

	All IDs are placeholders in Config.Monetization ("TODO(ID)"). While an ID
	is 0 the item shows as "coming soon" and nothing is prompted.
	This module owns MarketplaceService.ProcessReceipt (only ONE script may).
]]

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local MonetizationManager = {}

local S
local M = Config.Monetization
local passesChecked: { [Player]: boolean } = {}
local RECEIPTS_KEPT = 60

local function passKeyForId(passId: number): string?
	if passId == 0 then
		return nil
	end
	for key, id in pairs(M.GamePasses) do
		if id == passId then
			return key
		end
	end
	return nil
end

local function productKeyForId(productId: number): string?
	if productId == 0 then
		return nil
	end
	for key, id in pairs(M.Products) do
		if id == productId then
			return key
		end
	end
	return nil
end

-- Applies the perks of an owned pass to the player.
local function grantPass(player: Player, passKey: string, announce: boolean)
	player:SetAttribute("Pass_" .. passKey, true)
	if passKey == "VIP" then
		player:SetAttribute("VIP", true)
	end
	if announce then
		local info = M.PassInfo[passKey]
		S.Notify(player, "Ho ho ho! Thank you!", "🎁 " .. (info and info.Name or passKey) .. " is yours!", "success", "PurchaseDing")
		S.PushProfile(player)
	end
end

function MonetizationManager:OwnsPass(player: Player, passKey: string): boolean
	return player:GetAttribute("Pass_" .. passKey) == true
end

-- Yields until the player's passes were checked (or timeout).
function MonetizationManager:WaitForPasses(player: Player, timeout: number?)
	local limit = os.clock() + (timeout or 5)
	while not passesChecked[player] and player.Parent == Players and os.clock() < limit do
		task.wait(0.2)
	end
end

--------------------------------------------------------------------------
-- Prompts
--------------------------------------------------------------------------
function MonetizationManager:PromptPass(player: Player, passKey: string): boolean
	local passId = M.GamePasses[passKey]
	if passId == nil then
		return false
	end
	if passId == 0 then
		S.Notify(player, "Coming soon", "This pass isn't on sale yet.", "info")
		return false
	end
	if self:OwnsPass(player, passKey) then
		S.Notify(player, "Already yours", "You own this pass.", "info")
		return false
	end
	MarketplaceService:PromptGamePassPurchase(player, passId)
	return true
end

-- Seconds until the player may start another Robux lock.
function MonetizationManager:RobuxLockWait(player: Player): number
	local data = S.DataManager:Get(player)
	return data and math.max(0, (data.RobuxLockReadyAt or 0) - os.time()) or 0
end

function MonetizationManager:PromptProduct(player: Player, productKey: string): boolean
	local productId = M.Products[productKey]
	if productId == nil then
		return false
	end
	if productId == 0 then
		S.Notify(player, "Coming soon", "This item isn't on sale yet.", "info")
		return false
	end
	if productKey == "BaseLock5" then
		local wait = self:RobuxLockWait(player)
		if wait > 0 then
			S.Notify(player, "🔒 Lock cooling down", "You can buy the next 5-minute lock in " .. math.ceil(wait / 60) .. " min.", "error", "Error")
			return false
		end
		if S.StealManager and S.StealManager:IsThief(player) == true then
			S.Notify(player, "🔒 Lock", "You can't lock up while you're stealing!", "error", "Error")
			return false
		end
	elseif productKey == "SkinNorthernLights" then
		if not Config.IsEventOpen(os.time()) then
			S.Notify(player, "Event closed", "This skin is only sold during the event.", "error", "Error")
			return false
		end
		if S.BaseManager:OwnsSkin(player, "NorthernLights") then
			S.Notify(player, "Already yours", "You own this skin.", "info")
			return false
		end
	end
	MarketplaceService:PromptProductPurchase(player, productId)
	return true
end

--------------------------------------------------------------------------
-- Receipts (developer products)
--------------------------------------------------------------------------
-- Gives what a product buys. Returns true when it was applied.
function MonetizationManager:GrantProduct(player: Player, productKey: string): boolean
	local base = S.BaseManager:GetBase(player)
	if not base then
		return false
	end
	if productKey == "Restock" then
		return S.NurseryManager:Reroll(player) == true
	elseif productKey == "BaseLock5" then
		S.BaseManager:LockFor(base, Config.Lock.RobuxSeconds)
		base.Data.RobuxLockReadyAt = os.time() + Config.Lock.RobuxSeconds + Config.Lock.RobuxCooldown
		S.Notify(player, "🔒 Base locked for 5 minutes!", "Nobody can start a steal until it ends.", "success", "LockOn")
		S.PushProfile(player)
		return true
	elseif productKey == "SkinNorthernLights" then
		base.Data.Owned.NorthernLights = true
		base.Data.Skin = "NorthernLights"
		S.BaseManager:RefreshLook(base)
		S.Notify(player, "🌌 Northern Lights Base!", "Equipped. Change skins in the Base panel.", "success", "PurchaseDing")
		S.PushProfile(player)
		return true
	end
	return false
end

-- Roblox calls this for every developer product purchase, and again later
-- if we did not answer PurchaseGranted. Receipts are remembered in the
-- player's save so a purchase is never granted twice.
function MonetizationManager.ProcessReceipt(receipt: any): Enum.ProductPurchaseDecision
	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	local data = player and S.DataManager:Get(player)
	if not player or not data or not S.DataManager:CanSave(player) then
		return Enum.ProductPurchaseDecision.NotProcessedYet -- try again when their save is loaded
	end
	local purchaseId = tostring(receipt.PurchaseId)
	if table.find(data.Receipts, purchaseId) then
		return Enum.ProductPurchaseDecision.PurchaseGranted -- already given
	end
	local key = productKeyForId(receipt.ProductId)
	if not key then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local ok, granted = pcall(MonetizationManager.GrantProduct, MonetizationManager, player, key)
	if not ok or not granted then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	table.insert(data.Receipts, purchaseId)
	while #data.Receipts > RECEIPTS_KEPT do
		table.remove(data.Receipts, 1)
	end
	S.DataManager:SaveSoon(player)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

--------------------------------------------------------------------------
-- Profile extras for the shop UI
--------------------------------------------------------------------------
function MonetizationManager:DecorateProfile(player: Player, snapshot: any)
	local passes, onSale = {}, {}
	for key, id in pairs(M.GamePasses) do
		passes[key] = self:OwnsPass(player, key)
		onSale[key] = id ~= 0
	end
	for key, id in pairs(M.Products) do
		onSale[key] = id ~= 0
	end
	snapshot.Passes = passes
	snapshot.OnSale = onSale
	snapshot.RobuxLockWait = self:RobuxLockWait(player)
end

--------------------------------------------------------------------------
-- Requests
--------------------------------------------------------------------------
local function onBuyPass(player: Player, passKey: any)
	if not RemoteGuard.String(passKey, 30) or M.GamePasses[passKey] == nil then
		return
	end
	MonetizationManager:PromptPass(player, passKey)
end

local function onBuyProduct(player: Player, productKey: any)
	if not RemoteGuard.String(productKey, 30) or M.Products[productKey] == nil then
		return
	end
	MonetizationManager:PromptProduct(player, productKey)
end

function MonetizationManager:Init(services)
	S = services
end

function MonetizationManager:Start()
	RemoteGuard.On("BuyPass", onBuyPass)
	RemoteGuard.On("BuyProduct", onBuyProduct)
	MarketplaceService.ProcessReceipt = MonetizationManager.ProcessReceipt

	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, purchased)
		if not purchased then
			return
		end
		local key = passKeyForId(passId)
		if not key then
			return
		end
		-- Double-check ownership with Roblox before granting.
		local ok, owns = pcall(function()
			return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
		end)
		if ok and owns then
			grantPass(player, key, true)
		end
	end)
end

function MonetizationManager:PlayerAdded(player: Player)
	task.spawn(function()
		for key, passId in pairs(M.GamePasses) do
			if passId ~= 0 then
				local ok, owns = pcall(function()
					return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
				end)
				if ok and owns and player.Parent then
					grantPass(player, key, false)
				end
			end
		end
		passesChecked[player] = true
	end)
end

function MonetizationManager:PlayerRemoving(player: Player)
	passesChecked[player] = nil
end

return MonetizationManager
