--[[
	ShopManager  (ModuleScript)
	Location: ServerScriptService > Server > ShopManager

	Extras that touch saved data:
	  * Daily gift box (free Candy Cash, with a streak bonus).
	  * Cosmetics shop: equip unlocked cosmetics; Level / Wins unlocks are
	    automatic; Robux cosmetics use Game Passes (placeholder IDs in Config).
	  * Candy Cash pack Developer Product (placeholder ID in Config).
	  * Saving the player's settings (graphics quality, music, sfx).
	  * GetShopData RemoteFunction the client UI reads.
]]

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local GameMath = require(Shared:WaitForChild("GameMath"))
local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))

local ShopManager = {}

local S
local limiter = RateLimiter.new(6, 2)
local dataLimiter = RateLimiter.new(10, 5)
local announced: { [Player]: { [string]: boolean } } = {}

--------------------------------------------------------------------------
-- Cosmetic unlock rules
--------------------------------------------------------------------------
local function isUnlocked(data, cosmetic, player: Player?): boolean
	local unlock = cosmetic.Unlock
	if data.Owned[cosmetic.Id] == true then
		return true -- bought, granted or already announced
	end
	if unlock.Type == "Default" then
		return true
	elseif unlock.Type == "Level" then
		return data.Level >= unlock.Value
	elseif unlock.Type == "Wins" then
		return data.Wins >= unlock.Value
	elseif unlock.Type == "VIP" then
		return player ~= nil and player:GetAttribute("VIP") == true
	end
	return false -- Robux / Event / Special: only via data.Owned
end

local function unlockText(cosmetic): string
	local unlock = cosmetic.Unlock
	if unlock.Type == "Level" then
		return "Reach Level " .. unlock.Value
	elseif unlock.Type == "Wins" then
		return "Win " .. unlock.Value .. " rounds"
	elseif unlock.Type == "Robux" then
		return "R$ " .. tostring(unlock.Price or 0)
	elseif unlock.Type == "Event" then
		return "❄ " .. tostring(unlock.Price or 0)
	elseif unlock.Type == "VIP" then
		return "VIP only"
	elseif unlock.Type == "Special" then
		return unlock.Text or "Special"
	end
	return ""
end

-- Tells the player about cosmetics they just unlocked by leveling up / winning.
function ShopManager:CheckNewUnlocks(player: Player)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	announced[player] = announced[player] or {}
	for _, cosmetic in ipairs(Config.Cosmetics) do
		local kind = cosmetic.Unlock.Type
		if (kind == "Level" or kind == "Wins") and isUnlocked(data, cosmetic, player) and not announced[player][cosmetic.Id] then
			announced[player][cosmetic.Id] = true
			if not data.Owned[cosmetic.Id] then
				data.Owned[cosmetic.Id] = true
				S.Notify(player, "New Cosmetic!", cosmetic.Icon .. " " .. cosmetic.Name .. " unlocked! Equip it in the Shop.", "success", "GiftPop")
			end
		end
	end
end

--------------------------------------------------------------------------
-- Daily gift
--------------------------------------------------------------------------
local function dailyInfo(data)
	local ready, secondsLeft, streak, nextDay = GameMath.DailyState(data.LastDaily, data.DailyStreak, os.time())
	local reward = GameMath.DailyReward(nextDay)
	return {
		Ready = ready,
		SecondsLeft = secondsLeft,
		Streak = streak,
		NextDay = nextDay,
		NextReward = reward.Cash,
	}
end

local function onClaimDaily(player: Player)
	if not limiter:Allow(player) then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	local info = dailyInfo(data)
	if not info.Ready then
		S.Notify(player, "Patience, little elf!", "Your next gift is ready in " .. Util.FormatLongTime(info.SecondsLeft) .. ". ⏰", "error", "Error")
		return
	end
	data.DailyStreak = info.Streak + 1
	data.LastDaily = os.time()
	local reward = GameMath.DailyReward(info.NextDay)
	local cash = reward.Cash or 0

	local where = "added to your wallet"
	if S.RoundManager:IsPlaying() and S.PlotManager:GetPlot(player) then
		S.TycoonManager:AddCash(player, cash)
	else
		S.DataManager:AddStocking(player, cash)
		where = "in your stocking"
	end
	if reward.Snowflakes and S.EventManager then
		S.EventManager:AddSnowflakes(player, reward.Snowflakes, true)
	end
	if reward.XP then
		S.DataManager:AddXP(player, reward.XP)
	end
	local extra = ""
	if reward.Cosmetic then
		local cosmetic = Config.GetCosmetic(reward.Cosmetic)
		if cosmetic and not data.Owned[cosmetic.Id] then
			data.Owned[cosmetic.Id] = true
			extra = "  " .. cosmetic.Icon .. " " .. cosmetic.Name .. " unlocked!"
		end
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		S.Effect("Confetti", { Position = root.Position + Vector3.new(0, 3, 0), Color = Color3.fromRGB(255, 205, 70) })
	end
	player:SetAttribute("DailyReady", false)
	S.Notify(
		player,
		"🎁 Day " .. info.NextDay .. " Gift!",
		"🍬 " .. Util.FormatNumber(cash) .. " " .. where .. "  ❄ " .. tostring(reward.Snowflakes or 0) .. extra,
		"success",
		"GiftPop"
	)
	task.spawn(function()
		S.DataManager:Save(player)
	end)
end

--------------------------------------------------------------------------
-- Cosmetics
--------------------------------------------------------------------------
local function onEquip(player: Player, slot: any, cosmeticId: any)
	if not limiter:Allow(player) then
		return
	end
	if type(slot) ~= "string" or type(cosmeticId) ~= "string" then
		return
	end
	if not table.find(Config.CosmeticSlots, slot) then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	if cosmeticId == "None" then
		data.Equipped[slot] = "None"
	else
		local cosmetic = Config.GetCosmetic(cosmeticId)
		if not cosmetic or cosmetic.Slot ~= slot then
			return
		end
		if not isUnlocked(data, cosmetic, player) then
			S.Notify(player, "Locked!", cosmetic.Name .. ": " .. unlockText(cosmetic) .. " 🔒", "error", "Error")
			return
		end
		data.Equipped[slot] = cosmeticId
	end
	S.CharacterDecor:Apply(player)
	S.Notify(player, "Looking festive!", "Outfit updated. 🎄", "success", "Click")
end

local function grantGamePass(player: Player, gamePassId: number)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	for _, cosmetic in ipairs(Config.Cosmetics) do
		if cosmetic.Unlock.Type == "Robux" and (Config.Monetization.GamePasses[cosmetic.Unlock.GamePassKey or ""] or 0) == gamePassId and gamePassId ~= 0 then
			if not data.Owned[cosmetic.Id] then
				data.Owned[cosmetic.Id] = true
				S.Notify(player, "Ho Ho Ho!", cosmetic.Icon .. " " .. cosmetic.Name .. " is yours! Thank you! 🎁", "success", "Victory")
			end
		end
	end
end

local function onBuyCosmetic(player: Player, cosmeticId: any)
	if not limiter:Allow(player) or type(cosmeticId) ~= "string" then
		return
	end
	local cosmetic = Config.GetCosmetic(cosmeticId)
	if not cosmetic or cosmetic.Unlock.Type ~= "Robux" then
		return
	end
	local passId = Config.Monetization.GamePasses[cosmetic.Unlock.GamePassKey or ""] or 0
	if passId == 0 then
		-- Placeholder: create a Game Pass and paste its ID into Config.Cosmetics.
		S.Notify(player, "Coming soon!", cosmetic.Name .. " isn't on sale yet. 🎁", "info")
		return
	end
	MarketplaceService:PromptGamePassPurchase(player, passId)
end

local function onBuyCandyPack(player: Player)
	if not limiter:Allow(player) then
		return
	end
	local productId = Config.Monetization.CashPacks[1].ProductId
	if productId == 0 then
		S.Notify(player, "Coming soon!", "Candy packs aren't on sale yet. 🍬", "info")
		return
	end
	MarketplaceService:PromptProductPurchase(player, productId)
end

-- Developer Product receipts. Only ONE script in the game may set this.
local function processReceipt(receipt)
	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local data = S.DataManager:Get(player)
	if not data then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	if table.find(data.Receipts, receipt.PurchaseId) then
		return Enum.ProductPurchaseDecision.PurchaseGranted -- already granted
	end
	if receipt.ProductId ~= Config.Monetization.CashPacks[1].ProductId then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end

	-- Record the receipt and SAVE first; only grant once that save worked,
	-- so a failed save can never lead to a double grant later.
	local amount = Config.Monetization.CashPacks[1].Amount
	table.insert(data.Receipts, receipt.PurchaseId)
	while #data.Receipts > 50 do
		table.remove(data.Receipts, 1)
	end
	data.Stocking += amount -- saved together with the receipt
	if not S.DataManager:Save(player) then
		data.Stocking -= amount
		table.remove(data.Receipts, table.find(data.Receipts, receipt.PurchaseId))
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	-- During a round, move it straight from the stocking into the wallet.
	if S.RoundManager:IsPlaying() and S.PlotManager:GetPlot(player) then
		data.Stocking -= amount
		S.TycoonManager:AddCash(player, amount)
	end
	S.DataManager:Sync(player)
	S.Notify(player, "Jingle Cash!", "🍬 " .. Util.FormatNumber(amount) .. " Candy Cash added. Thank you! 🎅", "success", "CashCollect")
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

--------------------------------------------------------------------------
-- Settings + shop data
--------------------------------------------------------------------------
local GRAPHICS = { Auto = true, Low = true, Medium = true, High = true }

local function onSaveSettings(player: Player, settings: any)
	if not limiter:Allow(player) or type(settings) ~= "table" then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	if type(settings.Graphics) == "string" and GRAPHICS[settings.Graphics] then
		data.Settings.Graphics = settings.Graphics
	end
	if type(settings.Music) == "boolean" then
		data.Settings.Music = settings.Music
	end
	if type(settings.Sfx) == "boolean" then
		data.Settings.Sfx = settings.Sfx
	end
	if type(settings.ScreenShake) == "boolean" then
		data.Settings.ScreenShake = settings.ScreenShake
	end
	if type(settings.Cutscenes) == "boolean" then
		data.Settings.Cutscenes = settings.Cutscenes
	end
end

local function getShopData(player: Player)
	if not dataLimiter:Allow(player) then
		return nil
	end
	local data = S.DataManager:WaitForProfile(player, 10)
	if not data then
		return nil
	end
	local cosmetics = {}
	for _, cosmetic in ipairs(Config.Cosmetics) do
		table.insert(cosmetics, {
			Id = cosmetic.Id,
			Name = cosmetic.Name,
			Icon = cosmetic.Icon,
			Slot = cosmetic.Slot,
			Unlocked = isUnlocked(data, cosmetic, player),
			UnlockText = unlockText(cosmetic),
			IsRobux = cosmetic.Unlock.Type == "Robux",
			UnlockType = cosmetic.Unlock.Type,
			Price = cosmetic.Unlock.Price,
			Equipped = data.Equipped[cosmetic.Slot] == cosmetic.Id,
		})
	end
	return {
		Level = data.Level,
		XP = data.XP,
		XPNext = Config.XPForLevel(data.Level),
		Wins = data.Wins,
		RoundsPlayed = data.RoundsPlayed,
		TotalPoints = data.TotalPoints,
		UnitsDeployed = data.UnitsDeployed,
		EnemiesDefeated = data.EnemiesDefeated,
		Stocking = data.Stocking,
		Cosmetics = cosmetics,
		Equipped = data.Equipped,
		Daily = dailyInfo(data),
		Snowflakes = math.floor(data.Snowflakes or 0),
		Rebirths = data.Rebirths or 0,
		Settings = data.Settings,
		CandyPack = {
			Enabled = Config.Monetization.CashPacks[1].ProductId ~= 0,
			Amount = Config.Monetization.CashPacks[1].Amount,
			Price = Config.Monetization.CashPacks[1].Price,
		},
	}
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function ShopManager:Init(services)
	S = services
end

function ShopManager:Start()
	Remotes.Event("ClaimDaily").OnServerEvent:Connect(onClaimDaily)
	Remotes.Event("EquipCosmetic").OnServerEvent:Connect(onEquip)
	Remotes.Event("BuyCosmetic").OnServerEvent:Connect(onBuyCosmetic)
	Remotes.Event("BuyCandyPack").OnServerEvent:Connect(onBuyCandyPack)
	Remotes.Event("SaveSettings").OnServerEvent:Connect(onSaveSettings)
	Remotes.Event("TutorialDone").OnServerEvent:Connect(function(player)
		if not limiter:Allow(player) then
			return
		end
		local data = S.DataManager:Get(player)
		if data and not data.TutorialDone then
			data.TutorialDone = true
			S.DataManager:Sync(player)
			S.DataManager:AddXP(player, 50)
		end
	end)
	Remotes.Function("GetShopData").OnServerInvoke = getShopData

	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, purchased)
		if purchased then
			grantGamePass(player, passId)
			S.CharacterDecor:Apply(player)
		end
	end)
	MarketplaceService.ProcessReceipt = processReceipt

	-- Check owned game passes + level unlocks whenever data loads.
	-- (BindableEvents copy tables, so fetch the real data table by player.)
	S.DataManager.ProfileLoaded:Connect(function(player)
		local data = S.DataManager:Get(player)
		if not data then
			return
		end
		announced[player] = {}
		for _, cosmetic in ipairs(Config.Cosmetics) do
			if cosmetic.Unlock.Type ~= "Robux" and isUnlocked(data, cosmetic, player) then
				announced[player][cosmetic.Id] = true -- don't re-announce old unlocks
			end
			local passId = Config.Monetization.GamePasses[cosmetic.Unlock.GamePassKey or ""]
			if cosmetic.Unlock.Type == "Robux" and passId and passId ~= 0 and not data.Owned[cosmetic.Id] then
				local ok, owns = pcall(function()
					return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
				end)
				if ok and owns then
					data.Owned[cosmetic.Id] = true
				end
			end
		end
		local info = dailyInfo(data)
		player:SetAttribute("DailyReady", info.Ready)
		if info.Ready then
			S.Notify(player, "🎁 A gift is waiting!", "Open your Daily Gift for free Candy Cash!", "info", "GiftPop")
		end
	end)

	-- Light up the Daily button again when the cooldown ends.
	task.spawn(function()
		while true do
			task.wait(60)
			for _, player in ipairs(Players:GetPlayers()) do
				local data = S.DataManager:Get(player)
				if data then
					player:SetAttribute("DailyReady", dailyInfo(data).Ready)
				end
			end
		end
	end)
end

function ShopManager:PlayerRemoving(player: Player)
	announced[player] = nil
end

return ShopManager
