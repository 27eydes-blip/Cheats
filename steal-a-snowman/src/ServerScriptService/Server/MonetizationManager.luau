--[[
	MonetizationManager  (ModuleScript)
	Location: ServerScriptService > Server > MonetizationManager

	Nothing here breaks stealing:
	  * 2x Cash pass (income + offline x2), VIP pass (gold name tag,
	    +1 nursery pot, longer offline cap). No steal immunity, no speed.
	  * Robux personal egg restock (re-roll YOUR shop stock).
	  * Robux 5-minute base lock: max once per 30 minutes, doesn't stack
	    past 5 minutes, can't be bought while locked (Config.Monetization.RobuxLock).
	  * Premium base skins (cosmetic) and a limited-time Snowflake event shop.
	Every id is a TODO(ID) in Config.Monetization; an id of 0 shows
	"coming soon" instead of a broken prompt.

	ProcessReceipt is idempotent: receipts are remembered in the save
	(DataManager:AddReceipt) so a retried callback never double-grants.
]]

local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))
local MapBuilder = require(Server:WaitForChild("MapBuilder", 20))

local MonetizationManager = {}

local S
local passKeyById: { [number]: string } = {}
local productKeyById: { [number]: string } = {}

local SKINS = {}
for _, skin in ipairs(Config.Monetization.Skins) do
	SKINS[skin.Id] = skin
end

-- Base skin looks (floor colour + material + wall colour). Cosmetic only.
MonetizationManager.SkinLooks = {
	Classic = nil,
	CandyLand = { Floor = Color3.fromRGB(255, 170, 210), Material = Enum.Material.SmoothPlastic, Walls = Color3.fromRGB(255, 255, 255) },
	IcePalace = { Floor = Color3.fromRGB(170, 225, 255), Material = Enum.Material.Ice, Walls = Color3.fromRGB(200, 240, 255) },
	Gingerbread = { Floor = Color3.fromRGB(190, 120, 60), Material = Enum.Material.Sand, Walls = Color3.fromRGB(250, 245, 235) },
	AuroraNight = { Floor = Color3.fromRGB(40, 50, 110), Material = Enum.Material.Glass, Walls = Color3.fromRGB(90, 255, 210) },
}

local function now(): number
	return S.BaseManager.Now()
end

function MonetizationManager:ApplySkin(player: Player)
	local data = S.DataManager:Get(player)
	local index = S.BaseManager:GetBaseIndex(player)
	local base = index and S.BaseManager:BaseModel(index)
	if not data or not base then
		return
	end
	local look = self.SkinLooks[data.Skin]
	local floor = base:FindFirstChild("Floor") :: BasePart?
	if floor then
		if look then
			floor.Color = look.Floor
			floor.Material = look.Material
		else
			floor.Color = MapBuilder.BaseColors[index :: number]
			floor.Material = Enum.Material.SmoothPlastic
		end
	end
	local walls = base:FindFirstChild("Walls")
	if walls then
		for _, w in ipairs(walls:GetChildren()) do
			if w:IsA("BasePart") then
				w.Color = look and look.Walls or Color3.fromRGB(250, 250, 255)
			end
		end
	end
end

--------------------------------------------------------------------------
-- Grants
--------------------------------------------------------------------------
function MonetizationManager:SetPass(player: Player, key: string, owned: boolean)
	if key == "Cash2x" then
		player:SetAttribute("Pass_Cash2x", owned or nil)
	elseif key == "VIP" then
		player:SetAttribute("VIP", owned or nil)
		S.BaseManager:RefreshVisuals(player)
	elseif string.sub(key, 1, 5) == "Skin_" then
		local data = S.DataManager:Get(player)
		if data and owned then
			data.Owned[string.sub(key, 6)] = true
		end
	end
	S.BaseManager:MarkDirty(player)
end

-- Returns true when the product was granted.
function MonetizationManager:GrantProduct(player: Player, key: string): boolean
	local data = S.DataManager:Get(player)
	if not data then
		return false
	end
	if key == "Restock" then
		return S.Nursery ~= nil and S.Nursery:PersonalRestock(player)
	elseif key == "BaseLock5" then
		local lock = Config.Monetization.RobuxLock
		data.RobuxLockReadyAt = now() + lock.Cooldown
		-- BaseManager:Lock keeps the later end time: never more than 5 minutes from now.
		S.BaseManager:Lock(player, lock.Duration, "Robux")
		S.Notify(player, "Base locked for 5 minutes!", "success", "LockOn")
		return true
	elseif key == "EventBundle" then
		data.Snowflakes += 50
		S.Notify(player, "+50 Snowflakes!", "success", "Purchase")
		S.BaseManager:PushProfile(player)
		return true
	end
	return false
end

-- MarketplaceService.ProcessReceipt (idempotent).
function MonetizationManager.ProcessReceipt(receipt)
	local player = Players:GetPlayerByUserId(receipt.PlayerId)
	local key = productKeyById[receipt.ProductId]
	if not player or not key then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local data = S.DataManager:Get(player)
	if not data then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local receiptId = tostring(receipt.PurchaseId)
	for _, id in ipairs(data.Receipts) do
		if id == receiptId then
			return Enum.ProductPurchaseDecision.PurchaseGranted -- already granted
		end
	end
	if not MonetizationManager:GrantProduct(player, key) then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	S.DataManager:AddReceipt(player, receiptId)
	if S.DataManager:Persistence(player) == "Saved" and not S.DataManager:Save(player) then
		-- Roblox will retry; the receipt id stops a double grant this session.
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

--------------------------------------------------------------------------
-- Remote handlers
--------------------------------------------------------------------------
local function passInfo(key: string)
	if string.sub(key, 1, 5) == "Skin_" then
		local skin = SKINS[string.sub(key, 6)]
		return skin and skin.Robux and { Id = skin.PassId, Name = skin.Name } or nil
	end
	return Config.Monetization.Passes[key]
end

local function onBuyPass(player: Player, key: any)
	if not RemoteGuard.String(key, 32) then
		return
	end
	local info = passInfo(key)
	if not info then
		return
	end
	if info.Id == 0 then
		S.Notify(player, info.Name .. " is coming soon!", "info", "Click") -- TODO(ID)
		return
	end
	MarketplaceService:PromptGamePassPurchase(player, info.Id)
end

local function onBuyProduct(player: Player, key: any)
	if not RemoteGuard.String(key, 32) then
		return
	end
	local info = Config.Monetization.Products[key]
	local data = S.DataManager:Get(player)
	if not info or not data then
		return
	end
	if key == "BaseLock5" then
		if (data.RobuxLockReadyAt or 0) > now() then
			S.Notify(player, "Robux lock recharging (fair play!)", "error", "Error")
			return
		end
		if S.BaseManager:LockedUntil(player) > now() then
			S.Notify(player, "Your base is already locked", "error", "Error")
			return
		end
	end
	if info.Id == 0 then
		S.Notify(player, info.Name .. " is coming soon!", "info", "Click") -- TODO(ID)
		return
	end
	MarketplaceService:PromptProductPurchase(player, info.Id)
end

local function onEquipSkin(player: Player, skinId: any)
	if not RemoteGuard.String(skinId, 32) then
		return
	end
	local data = S.DataManager:Get(player)
	local skin = SKINS[skinId]
	if not data or not skin then
		return
	end
	if skinId ~= "Classic" and not data.Owned[skinId] then
		S.Notify(player, "You don't own " .. skin.Name .. " yet", "error", "Error")
		return
	end
	data.Skin = skinId
	MonetizationManager:ApplySkin(player)
	S.BaseManager:PushProfile(player)
end

local function onBuyEventItem(player: Player, itemId: any)
	if not RemoteGuard.String(itemId, 32) then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	if Config.Event.EndsAt > 0 and now() > Config.Event.EndsAt then
		S.Notify(player, "The event is over!", "error", "Error")
		return
	end
	local item
	for _, it in ipairs(Config.Event.Items) do
		if it.Id == itemId then
			item = it
		end
	end
	if not item then
		return
	end
	if item.Kind == "Skin" and data.Owned[item.Skin] then
		S.Notify(player, "Already owned", "error", "Error")
		return
	end
	if data.Snowflakes < item.Snowflakes then
		S.Notify(player, "Need " .. item.Snowflakes .. " Snowflakes", "error", "Error")
		return
	end
	if item.Kind == "Egg" and not GameMath.Egg(item.Egg) then
		return
	end
	data.Snowflakes -= item.Snowflakes
	if item.Kind == "Egg" then
		S.Nursery:GiveEgg(player, item.Egg, 1)
	elseif item.Kind == "Skin" then
		data.Owned[item.Skin] = true
	end
	S.Notify(player, "Got " .. item.Name .. "!", "success", "Purchase")
	S.BaseManager:PushProfile(player)
end

function MonetizationManager:Init(services)
	S = services
	for key, info in pairs(Config.Monetization.Passes) do
		if info.Id ~= 0 then
			passKeyById[info.Id] = key
		end
	end
	for _, skin in ipairs(Config.Monetization.Skins) do
		if skin.PassId ~= 0 then
			passKeyById[skin.PassId] = "Skin_" .. skin.Id
		end
	end
	for key, info in pairs(Config.Monetization.Products) do
		if info.Id ~= 0 then
			productKeyById[info.Id] = key
		end
	end
	RemoteGuard.On("BuyPass", onBuyPass)
	RemoteGuard.On("BuyProduct", onBuyProduct)
	RemoteGuard.On("EquipSkin", onEquipSkin)
	RemoteGuard.On("BuyEventItem", onBuyEventItem)
	MarketplaceService.ProcessReceipt = MonetizationManager.ProcessReceipt
	MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, purchased)
		local key = passKeyById[passId]
		if purchased and key then
			MonetizationManager:SetPass(player, key, true)
			S.Notify(player, "Thanks! Pass unlocked", "success", "Purchase")
		end
	end)
end

-- Pass ownership is checked on join (before the base loads).
function MonetizationManager:PlayerAdded(player: Player)
	for passId, key in pairs(passKeyById) do
		task.spawn(function()
			local ok, owns = pcall(function()
				return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId)
			end)
			if ok and owns then
				self:SetPass(player, key, true)
			end
		end)
	end
end

function MonetizationManager:ProfileLoaded(player: Player)
	self:ApplySkin(player)
end

function MonetizationManager:PlayerRemoving(_player: Player) end

return MonetizationManager
