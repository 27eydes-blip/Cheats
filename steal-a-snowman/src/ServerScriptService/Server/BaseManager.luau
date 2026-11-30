--[[
	BaseManager  (ModuleScript)
	Location: ServerScriptService > Server > BaseManager

	Owns every player's base (single screen each) and their Candy Cash:
	  * assigns one of the 8 bases on join, spawns the player there,
	  * places creature models on slots, ticks income every second (night 2x,
	    2x pass, friend bonus), pays offline earnings once on join,
	  * base upgrades: slots, vault door, laser candy-cane fence, Candy Lock,
	  * sells creatures, pushes the player's Profile snapshot to their UI.

	Cash only ever changes here (AddCash / SpendCash), on the server.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))
local CreatureBuilder = require(Server:WaitForChild("CreatureBuilder", 20))

local BaseManager = {}

local S -- services
local map: Model? = nil
local baseOwner: { [number]: Player } = {}
local playerBase: { [Player]: number } = {}
local joinedAt: { [Player]: number } = {}
local lockedUntil: { [Player]: number } = {}
local lockSource: { [Player]: string } = {}
local laserUntil: { [number]: number } = {}
local laserReadyAt: { [Player]: number } = {}
local dirty: { [Player]: boolean } = {}
local placedEvent = Instance.new("BindableEvent")
BaseManager.CreaturePlaced = placedEvent.Event -- (player, slot, model)

-- Injectable clock (the sims replace it).
BaseManager.Now = function(): number
	return os.time()
end

local function baseModel(index: number): Model?
	if not map then
		return nil
	end
	local bases = map:FindFirstChild("Bases")
	return bases and bases:FindFirstChild("Base" .. index) :: Model?
end
BaseManager.BaseModel = function(_, index: number)
	return baseModel(index)
end

local function creaturesFolder(index: number): Folder?
	local base = baseModel(index)
	if not base then
		return nil
	end
	local f = base:FindFirstChild("Creatures")
	if not f then
		f = Instance.new("Folder")
		f.Name = "Creatures"
		f.Parent = base
	end
	return f :: Folder
end

--------------------------------------------------------------------------
-- Queries
--------------------------------------------------------------------------
function BaseManager:GetBaseIndex(player: Player): number?
	return playerBase[player]
end

function BaseManager:GetOwner(index: number): Player?
	return baseOwner[index]
end

function BaseManager:JoinedAt(player: Player): number
	return joinedAt[player] or 0
end

function BaseManager:SlotCount(player: Player): number
	local data = S.DataManager:Get(player)
	return data and GameMath.SlotCount(data.Upgrades.Slots) or 0
end

function BaseManager:GetRecord(player: Player, slot: number)
	local data = S.DataManager:Get(player)
	return data and data.Base[tostring(slot)] or nil
end

function BaseManager:FirstFreeSlot(player: Player): number?
	local data = S.DataManager:Get(player)
	if not data then
		return nil
	end
	for s = 1, GameMath.SlotCount(data.Upgrades.Slots) do
		if data.Base[tostring(s)] == nil then
			return s
		end
	end
	return nil
end

function BaseManager:FreeSlots(player: Player): number
	local data = S.DataManager:Get(player)
	if not data then
		return 0
	end
	local free = 0
	for s = 1, GameMath.SlotCount(data.Upgrades.Slots) do
		if data.Base[tostring(s)] == nil then
			free += 1
		end
	end
	-- A creature being carried home already has a slot reserved.
	return free - (S.Steal and S.Steal:ReservedSlots(player) or 0)
end

function BaseManager:IncomeContext(player: Player)
	return {
		Night = S.Night ~= nil and S.Night:IsNight(),
		Cash2x = player:GetAttribute("Pass_Cash2x") == true,
		Friends = S.Social and S.Social:FriendCount(player) or 0,
	}
end

function BaseManager:RawIncome(player: Player): number
	local data = S.DataManager:Get(player)
	return data and GameMath.RawIncome(data.Base) or 0
end

function BaseManager:Income(player: Player): number
	local data = S.DataManager:Get(player)
	return data and GameMath.BaseIncome(data.Base, self:IncomeContext(player)) or 0
end

function BaseManager:LockedUntil(player: Player): number
	return lockedUntil[player] or 0
end

function BaseManager:LaserActive(index: number): boolean
	return (laserUntil[index] or 0) > os.clock()
end

--------------------------------------------------------------------------
-- Cash (server only)
--------------------------------------------------------------------------
function BaseManager:GetCash(player: Player): number
	local data = S.DataManager:Get(player)
	return data and data.Cash or 0
end

function BaseManager:AddCash(player: Player, amount: number)
	local data = S.DataManager:Get(player)
	if not data or type(amount) ~= "number" or amount ~= amount or amount <= 0 or amount == math.huge then
		return
	end
	data.Cash += amount
	data.LifetimeCash += amount
	player:SetAttribute("Cash", math.floor(data.Cash))
	S.DataManager:SetStat(player, "Cash", Util.FormatCash(data.Cash))
end

function BaseManager:SpendCash(player: Player, amount: number): boolean
	local data = S.DataManager:Get(player)
	if not data or type(amount) ~= "number" or amount ~= amount or amount < 0 or data.Cash < amount then
		return false
	end
	data.Cash -= amount
	player:SetAttribute("Cash", math.floor(data.Cash))
	S.DataManager:SetStat(player, "Cash", Util.FormatCash(data.Cash))
	self:MarkDirty(player)
	return true
end

--------------------------------------------------------------------------
-- Creature models on slots
--------------------------------------------------------------------------
local function slotCFrame(index: number, slot: number): CFrame
	local x, z = GameMath.SlotWorld(index, slot)
	local _, _, fwd = GameMath.BaseCenter(index)
	-- Creatures face the entrance (the belt).
	return CFrame.new(x, 1.4, z) * CFrame.Angles(0, fwd > 0 and math.rad(180) or 0, 0)
end

local function creatureLabel(record): string
	return string.format("%s\n$%s/s", GameMath.DisplayName(record.Id, record.Mut), Util.FormatCash(GameMath.CreatureIncome(record)))
end

local function addTag(model: Model, record)
	local root = model.PrimaryPart
	if not root then
		return
	end
	local gui = Instance.new("BillboardGui")
	gui.Name = "Tag"
	gui.Size = UDim2.fromScale(6, 2)
	gui.StudsOffset = Vector3.new(0, 5, 0)
	gui.MaxDistance = 70
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextScaled = true
	label.Font = Config.UI.Font
	local def = GameMath.Creature(record.Id)
	local rarity = def and GameMath.Rarity(def.Rarity)
	label.TextColor3 = rarity and rarity.Color or Color3.new(1, 1, 1)
	label.TextStrokeTransparency = 0.2
	label.Text = creatureLabel(record)
	label.Parent = gui
	gui.Parent = root
end

local function placeModel(player: Player, slot: number, record)
	local index = playerBase[player]
	local folder = index and creaturesFolder(index)
	if not folder then
		return
	end
	local old = folder:FindFirstChild("Slot" .. slot)
	if old then
		old:Destroy()
	end
	local m = CreatureBuilder.Build(record.Id, record.Mut)
	m.Name = "Slot" .. slot
	m:SetAttribute("Slot", slot)
	m:SetAttribute("OwnerId", player.UserId)
	m:SetAttribute("Uid", record.Uid)
	m:PivotTo(slotCFrame(index :: number, slot))
	addTag(m, record)
	m.Parent = folder
	placedEvent:Fire(player, slot, m)
end

function BaseManager:SlotModel(player: Player, slot: number): Model?
	local index = playerBase[player]
	local folder = index and creaturesFolder(index)
	return folder and folder:FindFirstChild("Slot" .. slot) :: Model?
end

-- Re-creates the model of a slot from the saved record (after a carry returns).
function BaseManager:RefreshSlot(player: Player, slot: number)
	local record = self:GetRecord(player, slot)
	if record then
		placeModel(player, slot, record)
	end
end

-- Puts a record in a slot (first free if slot is nil). Returns the slot.
function BaseManager:AddCreature(player: Player, record, slot: number?): number?
	local data = S.DataManager:Get(player)
	if not data or not GameMath.Creature(record and record.Id) then
		return nil
	end
	slot = slot or self:FirstFreeSlot(player)
	if not slot or slot > GameMath.SlotCount(data.Upgrades.Slots) or data.Base[tostring(slot)] ~= nil then
		return nil
	end
	record.Uid = record.Uid or S.DataManager:NewUid(player)
	record.At = record.At or self.Now()
	data.Base[tostring(slot)] = record
	placeModel(player, slot, record)
	self:MarkDirty(player)
	return slot
end

-- Removes and returns the record in a slot (nil if empty).
function BaseManager:RemoveCreature(player: Player, slot: number)
	local data = S.DataManager:Get(player)
	if not data then
		return nil
	end
	local record = data.Base[tostring(slot)]
	if not record then
		return nil
	end
	data.Base[tostring(slot)] = nil
	local m = self:SlotModel(player, slot)
	if m then
		m:Destroy()
	end
	self:MarkDirty(player)
	return record
end

--------------------------------------------------------------------------
-- Visual state of a base
--------------------------------------------------------------------------
function BaseManager:RefreshVisuals(player: Player)
	local index = playerBase[player]
	local base = index and baseModel(index)
	local data = S.DataManager:Get(player)
	if not base or not data then
		return
	end
	local slots = GameMath.SlotCount(data.Upgrades.Slots)
	local slotsFolder = base:FindFirstChild("Slots")
	if slotsFolder then
		for _, pad in ipairs(slotsFolder:GetChildren()) do
			local s = pad:GetAttribute("Slot") or 0
			local p = pad :: BasePart
			p.Transparency = s <= slots and 0 or 0.85
		end
	end
	local vault = base:FindFirstChild("VaultDoor")
	if vault then
		vault:SetAttribute("Level", data.Upgrades.Vault)
		for _, slab in ipairs(vault:GetChildren()) do
			if slab:IsA("BasePart") then
				local lv = data.Upgrades.Vault
				slab.Size = Vector3.new(1.4 + lv * 0.5, 6 + lv * 1.5, 1.6 + lv * 0.3)
				slab.Color = lv >= 3 and Color3.fromRGB(255, 200, 60) or Color3.fromRGB(150 + lv * 20, 160 + lv * 15, 180)
			end
		end
	end
	local pots = base:FindFirstChild("Pots")
	if pots then
		local count = Config.Map.PotCount + (player:GetAttribute("VIP") and Config.Monetization.VIPExtraPots or 0)
		for _, pot in ipairs(pots:GetChildren()) do
			local i = pot:GetAttribute("Pot") or tonumber(string.match(pot.Name, "%d+")) or 0
			local p = pot :: BasePart
			p.Transparency = i <= count and 0 or 1
		end
	end
	local dome = base:FindFirstChild("LockDome") :: BasePart?
	if dome then
		local locked = self:LockedUntil(player) > self.Now()
		dome.Transparency = locked and 0.55 or 1
		dome:SetAttribute("Locked", locked)
	end
	base:SetAttribute("LockedUntil", self:LockedUntil(player))
end

local function updateSign(player: Player)
	local index = playerBase[player]
	local base = index and baseModel(index)
	local sign = base and base:FindFirstChild("Sign")
	local gui = sign and sign:FindFirstChild("SignGui")
	local label: any = gui and gui:FindFirstChild("Label")
	if label then
		local vip = player:GetAttribute("VIP") and " [VIP]" or ""
		label.Text = string.format("%s's Base%s\n$%s/s", player.DisplayName, vip, Util.FormatCash(BaseManager:Income(player)))
	end
end

--------------------------------------------------------------------------
-- Profile snapshot for the client UI
--------------------------------------------------------------------------
function BaseManager:MarkDirty(player: Player)
	dirty[player] = true
end

function BaseManager:Snapshot(player: Player)
	local data = S.DataManager:Get(player)
	if not data then
		return nil
	end
	local now = self.Now()
	local window = GameMath.ShopWindow(now)
	return {
		ServerNow = now,
		Cash = math.floor(data.Cash),
		Income = self:Income(player),
		RawIncome = self:RawIncome(player),
		BaseIndex = playerBase[player],
		Slots = GameMath.SlotCount(data.Upgrades.Slots),
		Base = data.Base,
		Upgrades = data.Upgrades,
		Costs = {
			Slot = GameMath.SlotCost(data.Upgrades.Slots),
			Vault = GameMath.UpgradeCost("Vault", data.Upgrades.Vault),
			Lasers = GameMath.UpgradeCost("Lasers", data.Upgrades.Lasers),
			Lock = GameMath.LockCost(self:Income(player)),
		},
		LockedUntil = self:LockedUntil(player),
		LockSource = lockSource[player],
		LockCooldownUntil = data.LockCooldownUntil,
		RobuxLockReadyAt = data.RobuxLockReadyAt,
		LaserReadyIn = math.max(0, (laserReadyAt[player] or 0) - os.clock()),
		Eggs = data.Eggs,
		Nursery = data.Nursery,
		Pots = Config.Map.PotCount + (player:GetAttribute("VIP") and Config.Monetization.VIPExtraPots or 0),
		Shop = S.Nursery and S.Nursery:StockFor(player) or {},
		ShopWindow = window,
		StolenBy = data.StolenBy,
		Snowflakes = data.Snowflakes,
		Owned = data.Owned,
		Skin = data.Skin,
		Settings = data.Settings,
		Stats = data.Stats,
		TutorialDone = data.TutorialDone,
		Revenge = S.Steal and S.Steal:RevengeTarget(player) or nil,
		Persistence = S.DataManager:Persistence(player),
	}
end

function BaseManager:PushProfile(player: Player)
	dirty[player] = nil
	local snap = self:Snapshot(player)
	if snap then
		Remotes.Event("Profile"):FireClient(player, snap)
	end
end

--------------------------------------------------------------------------
-- Upgrades, sell, lock, lasers (remote handlers)
--------------------------------------------------------------------------
local function onBuyUpgrade(player: Player, kind: any)
	if not RemoteGuard.String(kind, 16) then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	local cost
	if kind == "Slot" then
		cost = GameMath.SlotCost(data.Upgrades.Slots)
	elseif kind == "Vault" or kind == "Lasers" then
		cost = GameMath.UpgradeCost(kind, data.Upgrades[kind])
	else
		return
	end
	if not cost then
		S.Notify(player, "Already maxed!", "error", "Error")
		return
	end
	if not BaseManager:SpendCash(player, cost) then
		S.Notify(player, "Need $" .. Util.FormatCash(cost), "error", "Error")
		return
	end
	if kind == "Slot" then
		data.Upgrades.Slots += 1
		S.Notify(player, "New slot! " .. GameMath.SlotCount(data.Upgrades.Slots) .. " slots", "success", "Purchase")
	else
		data.Upgrades[kind] += 1
		S.Notify(player, (kind == "Vault" and "Vault Door" or "Laser Fence") .. " Lv" .. data.Upgrades[kind] .. "!", "success", "Purchase")
	end
	BaseManager:RefreshVisuals(player)
	BaseManager:PushProfile(player)
end

local function onSellCreature(player: Player, slot: any)
	if not RemoteGuard.Int(slot, 1, Config.Base.MaxSlots) then
		return
	end
	if S.Steal and S.Steal:IsSlotBusy(player, slot) then
		S.Notify(player, "It's being stolen! Tag the thief!", "error", "Error")
		return
	end
	local record = BaseManager:RemoveCreature(player, slot)
	if not record then
		return
	end
	local value = GameMath.SellValue(record)
	BaseManager:AddCash(player, value)
	S.Notify(player, "Sold " .. GameMath.DisplayName(record.Id, record.Mut) .. " for $" .. Util.FormatCash(value), "cash", "CashTick")
	BaseManager:PushProfile(player)
end

-- Locks the base for `seconds` (Candy Lock or the Robux lock).
function BaseManager:Lock(player: Player, seconds: number, source: string)
	local now = self.Now()
	lockedUntil[player] = math.max(self:LockedUntil(player), now + seconds)
	lockSource[player] = source
	self:RefreshVisuals(player)
	self:PushProfile(player)
	if S.Steal then
		S.Steal:CancelGrabsOn(player)
	end
	task.delay(seconds + 0.5, function()
		if player.Parent then
			self:RefreshVisuals(player)
			self:PushProfile(player)
		end
	end)
end

-- Debug only: clears the lock right away.
function BaseManager:ClearLock(player: Player)
	lockedUntil[player] = nil
	lockSource[player] = nil
	self:RefreshVisuals(player)
end

local function onLockBase(player: Player)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	local now = BaseManager.Now()
	local ok, reason = GameMath.CanLock(now, BaseManager:LockedUntil(player), data.LockCooldownUntil)
	if not ok then
		S.Notify(player, reason or "Can't lock", "error", "Error")
		return
	end
	local cost = GameMath.LockCost(BaseManager:Income(player))
	if not BaseManager:SpendCash(player, cost) then
		S.Notify(player, "Candy Lock costs $" .. Util.FormatCash(cost), "error", "Error")
		return
	end
	local duration = Config.T(Config.Base.Lock.Duration)
	data.LockCooldownUntil = now + duration + Config.T(Config.Base.Lock.Cooldown)
	BaseManager:Lock(player, duration, "Candy")
	S.Notify(player, "Base locked for " .. math.floor(duration) .. " s!", "success", "LockOn")
end

local function onFireLasers(player: Player)
	local data = S.DataManager:Get(player)
	local index = playerBase[player]
	if not data or not index then
		return
	end
	local level = data.Upgrades.Lasers
	if level <= 0 then
		S.Notify(player, "Buy the Laser Fence first", "error", "Error")
		return
	end
	if (laserReadyAt[player] or 0) > os.clock() then
		S.Notify(player, "Lasers recharging", "error", "Error")
		return
	end
	local duration = GameMath.LaserDuration(level)
	laserUntil[index] = os.clock() + duration
	laserReadyAt[player] = os.clock() + duration + Config.T(Config.Base.Lasers.Cooldown)
	local base = baseModel(index)
	local lasers = base and base:FindFirstChild("Lasers")
	if lasers then
		for _, beam in ipairs(lasers:GetChildren()) do
			(beam :: BasePart).Transparency = 0.1
		end
		task.delay(duration, function()
			for _, beam in ipairs(lasers:GetChildren()) do
				(beam :: BasePart).Transparency = 1
			end
		end)
	end
	S.Notify(player, "Laser fence ON! Thieves carrying out get zapped", "success", "LaserOn")
	BaseManager:PushProfile(player)
end

local function onSaveSettings(player: Player, settings: any)
	local data = S.DataManager:Get(player)
	if not data or type(settings) ~= "table" then
		return
	end
	local graphics = settings.Graphics
	if graphics == "Auto" or Config.Graphics[graphics] then
		data.Settings.Graphics = graphics
	end
	for _, key in ipairs({ "Music", "Sfx", "ChaseCam" }) do
		if type(settings[key]) == "boolean" then
			data.Settings[key] = settings[key]
		end
	end
end

local function onTutorialDone(player: Player)
	local data = S.DataManager:Get(player)
	if data then
		data.TutorialDone = true
	end
end

local function onGetProfile(player: Player)
	return BaseManager:Snapshot(player)
end

--------------------------------------------------------------------------
-- Join / leave
--------------------------------------------------------------------------
local function spawnAtBase(player: Player, character: Model)
	local index = playerBase[player]
	local base = index and baseModel(index)
	local spawnPart = base and base:FindFirstChild("Spawn") :: BasePart?
	if not spawnPart then
		return
	end
	task.defer(function()
		local root = character:FindFirstChild("HumanoidRootPart") :: BasePart?
		if not root then
			root = character:WaitForChild("HumanoidRootPart", 5) :: BasePart?
		end
		if root then
			local _, _, fwd = GameMath.BaseCenter(index :: number)
			character:PivotTo(CFrame.new(spawnPart.Position + Vector3.new(0, 4, 0)) * CFrame.Angles(0, fwd > 0 and math.rad(180) or 0, 0))
		end
	end)
end

function BaseManager:AssignBase(player: Player): number?
	if playerBase[player] then
		return playerBase[player]
	end
	for i = 1, Config.Map.BaseCount do
		if not baseOwner[i] then
			baseOwner[i] = player
			playerBase[player] = i
			player:SetAttribute("BaseIndex", i)
			local base = baseModel(i)
			if base then
				base:SetAttribute("OwnerId", player.UserId)
				base:SetAttribute("OwnerName", player.DisplayName)
			end
			return i
		end
	end
	return nil
end

-- Called when the player's data is loaded.
function BaseManager:ProfileLoaded(player: Player, data)
	local index = self:AssignBase(player)
	if not index then
		S.Notify(player, "Server full of bases! Try another server.", "error", "Error")
		return
	end
	joinedAt[player] = self.Now()
	-- Offline earnings: server time, capped, half rate.
	local pay, counted = GameMath.OfflinePayout(GameMath.RawIncome(data.Base), data.LastOnline, self.Now(), {
		VIP = player:GetAttribute("VIP") == true,
		Cash2x = player:GetAttribute("Pass_Cash2x") == true,
	})
	data.LastOnline = self.Now()
	if Config.Debug.Enabled and Config.Debug.StartCash > 0 then
		data.Cash += Config.Debug.StartCash
	end
	-- Re-place saved creatures (drop anything invalid or over the slot cap).
	local slots = GameMath.SlotCount(data.Upgrades.Slots)
	for key, record in pairs(data.Base) do
		local slot = tonumber(key)
		if not slot or slot > slots or type(record) ~= "table" or not GameMath.Creature(record.Id) then
			data.Base[key] = nil
		end
	end
	for key, record in pairs(data.Base) do
		placeModel(player, tonumber(key) :: number, record)
	end
	player:SetAttribute("Cash", math.floor(data.Cash))
	S.DataManager:SetStat(player, "Cash", Util.FormatCash(data.Cash))
	S.DataManager:SetStat(player, "Steals", data.Stats.Steals)
	self:RefreshVisuals(player)
	updateSign(player)
	if player.Character then
		spawnAtBase(player, player.Character)
	end
	if pay > 0 then
		self:AddCash(player, pay)
		Remotes.Event("Effect"):FireClient(player, "OfflinePayout", { Cash = pay, Seconds = counted })
	end
	self:PushProfile(player)
end

function BaseManager:CharacterAdded(player: Player, character: Model)
	if playerBase[player] then
		spawnAtBase(player, character)
	end
end

function BaseManager:PlayerRemoving(player: Player)
	local index = playerBase[player]
	if index then
		local folder = creaturesFolder(index)
		if folder then
			folder:ClearAllChildren()
		end
		local base = baseModel(index)
		if base then
			base:SetAttribute("OwnerId", 0)
			base:SetAttribute("OwnerName", nil)
			local sign = base:FindFirstChild("Sign")
			local gui = sign and sign:FindFirstChild("SignGui")
			local label: any = gui and gui:FindFirstChild("Label")
			if label then
				label.Text = "Empty Base"
			end
			local dome = base:FindFirstChild("LockDome") :: BasePart?
			if dome then
				dome.Transparency = 1
			end
		end
		baseOwner[index] = nil
		laserUntil[index] = nil
	end
	playerBase[player] = nil
	joinedAt[player] = nil
	lockedUntil[player] = nil
	lockSource[player] = nil
	laserReadyAt[player] = nil
	dirty[player] = nil
end

--------------------------------------------------------------------------
-- Income tick
--------------------------------------------------------------------------
function BaseManager:Tick()
	for player in pairs(playerBase) do
		local data = S.DataManager:Get(player)
		if data and player.Parent then
			local income = self:Income(player)
			if income > 0 then
				self:AddCash(player, income * Config.Income.TickSeconds)
			end
			data.Stats.BestIncome = math.max(data.Stats.BestIncome, income)
			player:SetAttribute("Income", income)
			S.DataManager:SetStat(player, "Per Sec", Util.FormatCash(income))
			updateSign(player)
		end
	end
end

function BaseManager:FlushDirty()
	for player in pairs(dirty) do
		if player.Parent then
			self:PushProfile(player)
		else
			dirty[player] = nil
		end
	end
end

function BaseManager:Init(services, builtMap: Model)
	S = services
	map = builtMap
	RemoteGuard.On("BuyUpgrade", onBuyUpgrade)
	RemoteGuard.On("SellCreature", onSellCreature)
	RemoteGuard.On("LockBase", onLockBase)
	RemoteGuard.On("FireLasers", onFireLasers)
	RemoteGuard.On("SaveSettings", onSaveSettings)
	RemoteGuard.On("TutorialDone", onTutorialDone)
	RemoteGuard.OnInvoke("GetProfile", onGetProfile)
end

function BaseManager:Start()
	S.Safe.Loop("BaseManager", "Server/BaseManager.luau", Config.Income.TickSeconds, function()
		self:Tick()
	end)
	S.Safe.Loop("BaseManager", "Server/BaseManager.luau", 0.5, function()
		self:FlushDirty()
	end)
end

-- Players iterator for other managers.
function BaseManager:Players(): { Player }
	local out = {}
	for player in pairs(playerBase) do
		if player.Parent == Players then
			table.insert(out, player)
		end
	end
	return out
end

return BaseManager
