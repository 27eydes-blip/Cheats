--[[
	MonetizationManager  (ModuleScript)
	Location: ServerScriptService > Server > MonetizationManager

	Every Robux purchase in the game. NO PAY-TO-WIN IN FIGHTS:
	  * 2x Cash      -> tycoon income x2 (economy only)
	  * 2x Points    -> XP x2 (capture points are never boosted)
	  * VIP          -> gold name + [VIP] chat tag + VIP scarf + 10% XP/stocking
	  * Frost Krampus-> icy Krampus skin, identical stats
	  * StarHat / AuroraTrail -> cosmetic passes
	  * Cash packs   -> Candy Cash into the GIFT BANK; at most
	                    Config.Monetization.MaxBankPerRound of it enters a round.

	All IDs are placeholders in Config.Monetization ("TODO(ID)"). While an
	ID is 0 the item shows as "coming soon" and nothing is prompted.
	This module owns MarketplaceService.ProcessReceipt (only ONE script may).
]]

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))

local MonetizationManager = {}

local S
local M = Config.Monetization
local passLimiter = RateLimiter.new(Config.RateLimits.BuyPass[1], Config.RateLimits.BuyPass[2])
local packLimiter = RateLimiter.new(Config.RateLimits.BuyCashPack[1], Config.RateLimits.BuyCashPack[2])
local cosmeticLimiter = RateLimiter.new(Config.RateLimits.BuyCosmetic[1], Config.RateLimits.BuyCosmetic[2])
local processing: { [string]: boolean } = {} -- receipt PurchaseIds being granted right now
local bankSaving: { [number]: number } = {} -- [userId] = receipt saves in flight (Gift Bank is frozen)

-- Cosmetic ids unlocked by a pass key (e.g. StarHat -> "StarHat").
local function cosmeticsForPass(passKey: string)
	local list = {}
	for _, cosmetic in ipairs(Config.Cosmetics) do
		if cosmetic.Unlock.Type == "Robux" and cosmetic.Unlock.GamePassKey == passKey then
			table.insert(list, cosmetic)
		end
	end
	return list
end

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

-- Applies the perks of an owned pass to the player.
local function grantPass(player: Player, passKey: string, announce: boolean)
	player:SetAttribute("Pass_" .. passKey, true)
	if passKey == "VIP" then
		player:SetAttribute("VIP", true)
	end
	local data = S.DataManager:Get(player)
	if data then
		for _, cosmetic in ipairs(cosmeticsForPass(passKey)) do
			data.Owned[cosmetic.Id] = true
		end
	end
	if announce then
		local info = M.PassInfo[passKey]
		local name = (info and info.Name) or passKey
		S.Notify(player, "Ho Ho Ho! Thank you!", "🎁 " .. name .. " is yours!", "success", "Victory")
		S.CharacterDecor:Apply(player)
	end
end

function MonetizationManager:HasPass(player: Player, passKey: string): boolean
	return player:GetAttribute("Pass_" .. passKey) == true
end

-- Gift Bank drip: how much bought cash enters this round (and removes it).
function MonetizationManager:TakeBankForRound(player: Player): number
	if (bankSaving[player.UserId] or 0) > 0 then
		-- A receipt is still saving and may roll its cash back out: paying from
		-- the bank now could hand out cash that is then removed (bank < 0).
		return 0
	end
	local data = S.DataManager:Get(player)
	local bank = data and data.GiftBank
	if type(bank) ~= "number" or bank ~= bank or bank <= 0 then
		return 0
	end
	local amount = math.floor(math.min(bank, M.MaxBankPerRound))
	if amount <= 0 then
		return 0
	end
	data.GiftBank -= amount
	S.DataManager:Sync(player)
	return amount
end

-- Info for the shop UI.
function MonetizationManager:GetShopInfo(player: Player)
	local passes = {}
	for key, info in pairs(M.PassInfo) do
		passes[key] = {
			Key = key,
			Name = info.Name,
			Icon = info.Icon,
			Price = info.Price,
			Text = info.Text,
			Owned = self:HasPass(player, key),
			Enabled = (M.GamePasses[key] or 0) ~= 0,
		}
	end
	local packs = {}
	for _, pack in ipairs(M.CashPacks) do
		table.insert(packs, {
			Key = pack.Key,
			Amount = pack.Amount,
			Price = pack.Price,
			Enabled = pack.ProductId ~= 0,
		})
	end
	local data = S.DataManager:Get(player)
	return {
		Passes = passes,
		CashPacks = packs,
		GiftBank = (data and data.GiftBank) or 0,
		MaxBankPerRound = M.MaxBankPerRound,
	}
end

--------------------------------------------------------------------------
-- Prompts
--------------------------------------------------------------------------
local function onBuyPass(player: Player, passKey: any)
	if not passLimiter:Allow(player) or not RemoteGuard.String(passKey, 32) then
		return
	end
	local passId = M.GamePasses[passKey]
	if passId == nil then
		return
	end
	if MonetizationManager:HasPass(player, passKey) then
		S.Notify(player, "Already yours!", "You own this pass. 🎁", "info")
		return
	end
	if passId == 0 then
		S.Notify(player, "Coming soon!", "This pass isn't on sale yet. 🎄", "info")
		return
	end
	MarketplaceService:PromptGamePassPurchase(player, passId)
end

local function onBuyCashPack(player: Player, packKey: any)
	if not packLimiter:Allow(player) or not RemoteGuard.String(packKey, 32) then
		return
	end
	for _, pack in ipairs(M.CashPacks) do
		if pack.Key == packKey then
			if pack.ProductId == 0 then
				S.Notify(player, "Coming soon!", "Candy Cash packs aren't on sale yet. 🍬", "info")
				return
			end
			MarketplaceService:PromptProductPurchase(player, pack.ProductId)
			return
		end
	end
end

-- Robux cosmetics (BuyCosmetic remote).
local function onBuyCosmetic(player: Player, cosmeticId: any)
	if not cosmeticLimiter:Allow(player) or not RemoteGuard.String(cosmeticId, 64) then
		return
	end
	local cosmetic = Config.GetCosmetic(cosmeticId)
	if not cosmetic or cosmetic.Unlock.Type ~= "Robux" then
		return
	end
	onBuyPass(player, cosmetic.Unlock.GamePassKey or "")
end

--------------------------------------------------------------------------
-- Developer Product receipts: record + SAVE first, then grant.
--------------------------------------------------------------------------
local function grantReceipt(receipt)
	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	-- Bought right after joining: give the save a moment to load (bounded),
	-- otherwise the purchase would wait until the player's NEXT session.
	local data = S.DataManager:WaitForProfile(player, 10)
	if not data then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	if table.find(data.Receipts, receipt.PurchaseId) then
		return Enum.ProductPurchaseDecision.PurchaseGranted -- already granted
	end
	local pack = nil
	for _, candidate in ipairs(M.CashPacks) do
		if candidate.ProductId ~= 0 and candidate.ProductId == receipt.ProductId then
			pack = candidate
		end
	end
	if not pack then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end

	table.insert(data.Receipts, receipt.PurchaseId)
	while #data.Receipts > 50 do
		table.remove(data.Receipts, 1)
	end
	data.GiftBank = (data.GiftBank or 0) + pack.Amount
	local userId = player.UserId
	bankSaving[userId] = (bankSaving[userId] or 0) + 1
	local saved = S.DataManager:Save(player)
	bankSaving[userId] -= 1
	if bankSaving[userId] <= 0 then
		bankSaving[userId] = nil
	end
	if not saved then
		data.GiftBank = math.max(0, data.GiftBank - pack.Amount)
		local index = table.find(data.Receipts, receipt.PurchaseId)
		if index then
			table.remove(data.Receipts, index)
		end
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	S.DataManager:Sync(player)
	S.Notify(
		player,
		"Jingle Cash! Thank you! 🎅",
		"🍬 " .. Util.FormatNumber(pack.Amount) .. " added to your Gift Bank (up to " .. M.MaxBankPerRound .. " joins each round).",
		"success",
		"CashCollect"
	)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

local function processReceipt(receipt)
	-- Roblox can call again for the same receipt while the first call is still
	-- saving. Without this, the 2nd call sees the PurchaseId in data.Receipts and
	-- says "granted" even if the 1st call's save then fails and rolls it back.
	local id = tostring(receipt.PurchaseId)
	if processing[id] then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	processing[id] = true
	local ok, decision = pcall(grantReceipt, receipt)
	processing[id] = nil
	if not ok then
		warn("[MonetizationManager] ProcessReceipt error: " .. tostring(decision))
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	return decision
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function MonetizationManager:Init(services)
	S = services
end

function MonetizationManager:Start()
	RemoteGuard.On("BuyPass", onBuyPass)
	RemoteGuard.On("BuyCashPack", onBuyCashPack)
	RemoteGuard.On("BuyCosmetic", onBuyCosmetic)
	MarketplaceService.ProcessReceipt = processReceipt

	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, purchased)
		if not purchased then
			return
		end
		local key = passKeyForId(passId)
		if key then
			grantPass(player, key, true)
		end
	end)

	-- Check owned passes once the profile is loaded.
	S.DataManager.ProfileLoaded:Connect(function(player)
		local allChecked = true
		for key, passId in pairs(M.GamePasses) do
			if passId ~= 0 then
				-- Retry: one failed web call must not strip a paid pass for the session.
				local ok, owns = false, false
				for attempt = 1, 3 do
					ok, owns = pcall(function()
						return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
					end)
					if ok or not player.Parent then
						break
					end
					task.wait(attempt * 2)
				end
				if not ok then
					allChecked = false
					warn("[MonetizationManager] Could not check pass " .. key .. " for " .. player.Name .. ": " .. tostring(owns))
				elseif owns and player.Parent then
					grantPass(player, key, false)
				end
			end
		end
		if not player.Parent then
			return
		end
		-- Pass perks are known now: drop saved cosmetics that aren't owned any more.
		-- (Only when every check answered, so a web error never strips a real VIP.)
		local changed = allChecked and S.ShopManager ~= nil and S.ShopManager:ValidateEquipped(player)
		if changed or player:GetAttribute("VIP") then
			S.CharacterDecor:Apply(player)
		end
	end)
end

return MonetizationManager
