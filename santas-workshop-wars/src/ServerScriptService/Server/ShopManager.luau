--[[
	ShopManager  (ModuleScript)
	Location: ServerScriptService > Server > ShopManager

	Extras that touch saved data:
	  * Daily gift box (free Candy Cash, with a streak bonus).
	  * Cosmetics shop: equip unlocked cosmetics; Level / Wins unlocks are
	    automatic; Robux cosmetics are sold by MonetizationManager.
	  * Saving the player's settings (graphics quality, music, sfx).
	  * GetShopData RemoteFunction the client UI reads.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local GameMath = require(Shared:WaitForChild("GameMath"))
local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))

local ShopManager = {}

local S
-- One bucket PER remote: a shared bucket let outfit clicks / settings toggles
-- silently eat the Daily Gift claim (and vice versa).
local function limiterFor(name: string)
	local limits = Config.RateLimits[name] or { 6, 2 }
	return RateLimiter.new(limits[1], limits[2])
end
local dailyLimiter = limiterFor("ClaimDaily")
local equipLimiter = limiterFor("EquipCosmetic")
local settingsLimiter = limiterFor("SaveSettings")
local tutorialLimiter = limiterFor("TutorialDone")
local dataLimiter = RateLimiter.new(Config.RateLimits.GetShopData[1], Config.RateLimits.GetShopData[2])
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

-- Un-equips saved cosmetics the player no longer has (e.g. VIP scarf after the
-- VIP pass was refunded, or an id removed from Config). Equips are only
-- checked when changed, so a save could otherwise keep wearing them forever.
-- Called by MonetizationManager once pass ownership is known. Returns true if
-- anything changed.
function ShopManager:ValidateEquipped(player: Player): boolean
	local data = S.DataManager:Get(player)
	if not data or type(data.Equipped) ~= "table" then
		return false
	end
	local changed = false
	for _, slot in ipairs(Config.CosmeticSlots) do
		local id = data.Equipped[slot]
		if id ~= "None" then
			local cosmetic = type(id) == "string" and Config.GetCosmetic(id) or nil
			if not cosmetic or cosmetic.Slot ~= slot or not isUnlocked(data, cosmetic, player) then
				data.Equipped[slot] = "None"
				changed = true
			end
		end
	end
	return changed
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
	if not dailyLimiter:Allow(player) then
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
	if not equipLimiter:Allow(player) then
		return
	end
	if not RemoteGuard.String(slot, 16) or not RemoteGuard.String(cosmeticId, 64) then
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

--------------------------------------------------------------------------
-- Settings + shop data
--------------------------------------------------------------------------
local GRAPHICS = { Auto = true, Low = true, Medium = true, High = true }

local function onSaveSettings(player: Player, settings: any)
	if not settingsLimiter:Allow(player) or type(settings) ~= "table" then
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
		Monetization = S.MonetizationManager and S.MonetizationManager:GetShopInfo(player) or nil,
		Event = {
			Name = Config.Event.Name,
			Active = S.EventManager ~= nil and S.EventManager:IsActive(),
			SecondsLeft = (S.EventManager and S.EventManager:SecondsLeft()) or 0,
			StartsIn = math.max(0, Config.Event.Start - os.time()),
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
	RemoteGuard.On("ClaimDaily", onClaimDaily)
	RemoteGuard.On("EquipCosmetic", onEquip)
	RemoteGuard.On("SaveSettings", onSaveSettings)
	RemoteGuard.On("TutorialDone", function(player)
		if not tutorialLimiter:Allow(player) then
			return
		end
		local data = S.DataManager:Get(player)
		if data and not data.TutorialDone then
			data.TutorialDone = true
			S.DataManager:Sync(player)
			S.DataManager:AddXP(player, 50)
		end
	end)
	RemoteGuard.OnInvoke("GetShopData", getShopData)

	-- Mark old unlocks as announced whenever data loads (passes: MonetizationManager).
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
