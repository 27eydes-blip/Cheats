--[[
	BaseManager  (ModuleScript)
	Location: ServerScriptService > Server > BaseManager

	Each player gets one of the 8 bases. This module owns everything inside:
	  * Candy Cash (the only place cash is added or spent),
	  * creatures in slots (the only place creature records are added /
	    removed, apart from StealRules.Transfer),
	  * income every second (creatures x mutation x night / pass / friends),
	  * upgrades (slots, vault door, candy-cane lasers, nests),
	  * the base lock, and selling.

	The client only ever sends requests ("sell this uid", "buy this
	upgrade"); every number is read from the player's save on the server.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local StealRules = require(Shared:WaitForChild("StealRules", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
local CreatureFactory = require(script.Parent:WaitForChild("CreatureFactory", 20))
local DataManager = require(script.Parent:WaitForChild("DataManager", 20))

local BaseManager = {}

local S
local bases: { any } = {} -- [index] = base
local byOwner: { [any]: any } = {} -- [Player or dummy owner] = base

BaseManager.CreatureScale = 0.75 -- display size of creatures in bases and on the belt

local function isRealPlayer(owner: any): boolean
	return typeof(owner) == "Instance"
end

-- Server time for values the client counts down to.
local function serverTime(): number
	return Workspace:GetServerTimeNow()
end

--------------------------------------------------------------------------
-- Lookups
--------------------------------------------------------------------------
function BaseManager:GetBase(owner: any)
	return byOwner[owner]
end

function BaseManager:GetBaseByUserId(userId: number)
	for _, base in ipairs(bases) do
		if base.Owner and base.UserId == userId then
			return base
		end
	end
	return nil
end

function BaseManager:AllBases(): { any }
	return bases
end

-- World position of a slot (where the creature stands).
function BaseManager:SlotCFrame(base: any, slot: number): CFrame
	local x, z = GameMath.SlotOffset(slot)
	return base.CFrame * CFrame.new(x, 1.6 + 0.5 * BaseManager.CreatureScale, z)
end

-- True when `position` is inside the base's floor (minus a margin).
function BaseManager:IsInside(base: any, position: Vector3, margin: number?): boolean
	local localPos = base.CFrame:PointToObjectSpace(position)
	local m = margin or 0
	return math.abs(localPos.X) <= Config.Base.Width / 2 - m and math.abs(localPos.Z) <= Config.Base.Depth / 2 - m
end

function BaseManager:FindCreature(base: any, uid: string): any
	for _, record in ipairs(base.Data.Creatures) do
		if record.Uid == uid then
			return record
		end
	end
	return nil
end

function BaseManager:SlotCount(base: any): number
	return GameMath.SlotCount(base.Data.Upgrades.Slots)
end

function BaseManager:FreeSlot(base: any): number?
	return GameMath.FirstFreeSlot(base.Data.Creatures, self:SlotCount(base))
end

--------------------------------------------------------------------------
-- Cash
--------------------------------------------------------------------------
function BaseManager:GetCash(owner: any): number
	local base = byOwner[owner]
	return base and base.Data.Cash or 0
end

local function syncCash(base: any)
	local owner = base.Owner
	if isRealPlayer(owner) then
		owner:SetAttribute("Cash", base.Data.Cash)
		S.DataManager:SetStat(owner, "Cash", base.Data.Cash)
	end
end

-- Adds Candy Cash (amounts <= 0 and non-numbers are ignored).
function BaseManager:AddCash(owner: any, amount: number): boolean
	local base = byOwner[owner]
	if not base or type(amount) ~= "number" or amount ~= amount or amount <= 0 then
		return false
	end
	local gain = math.floor(amount)
	base.Data.Cash = math.min(Config.Economy.MaxCash, base.Data.Cash + gain)
	base.Data.TotalEarned += gain
	syncCash(base)
	return true
end

-- Takes Candy Cash if the player has enough. Returns true when paid.
function BaseManager:TrySpend(owner: any, amount: number): boolean
	local base = byOwner[owner]
	if not base or type(amount) ~= "number" or amount ~= amount or amount < 0 then
		return false
	end
	local cost = math.ceil(amount)
	if base.Data.Cash < cost then
		return false
	end
	base.Data.Cash -= cost
	syncCash(base)
	return true
end

--------------------------------------------------------------------------
-- Income
--------------------------------------------------------------------------
function BaseManager:BaseIncome(base: any): number
	return GameMath.BaseIncome(base.Data.Creatures)
end

function BaseManager:Multiplier(base: any): number
	local owner = base.Owner
	local real = isRealPlayer(owner)
	return GameMath.IncomeMultiplier({
		Night = S.NightManager and S.NightManager:IsNight() == true,
		DoubleCash = real and owner:GetAttribute("Pass_DoubleCash") == true,
		VIP = real and owner:GetAttribute("VIP") == true,
		Friends = base.Friends or 0,
	})
end

local function syncIncome(base: any)
	local owner = base.Owner
	if not isRealPlayer(owner) then
		return
	end
	local perSecond = BaseManager:BaseIncome(base) * BaseManager:Multiplier(base)
	owner:SetAttribute("Income", perSecond)
	owner:SetAttribute("Multiplier", BaseManager:Multiplier(base))
	owner:SetAttribute("SlotsUsed", #base.Data.Creatures)
	owner:SetAttribute("Slots", BaseManager:SlotCount(base))
	S.DataManager:SetStat(owner, "Per Sec", perSecond)
	S.DataManager:SetStat(owner, "Steals", base.Data.Stats.Steals)
	base.Model:SetAttribute("Income", perSecond)
end

-- Pays `dt` seconds of income to every base and expires locks.
function BaseManager:Tick(dt: number)
	local now = os.clock()
	for _, base in ipairs(bases) do
		if base.Owner then
			if not base.IsDummy then
				local earned = self:BaseIncome(base) * self:Multiplier(base) * dt + base.Carry
				local whole = math.floor(earned)
				base.Carry = earned - whole
				if whole > 0 then
					self:AddCash(base.Owner, whole)
				end
				base.Data.PlaySeconds += dt
			end
			if base.LockShown and now >= base.LockedUntil then
				self:RefreshLook(base)
				if isRealPlayer(base.Owner) then
					S.Notify(base.Owner, "🔓 Lock ended", "Your base can be robbed again!", "info", "LockOff")
				end
			end
			syncIncome(base)
		end
	end
end

--------------------------------------------------------------------------
-- Looks
--------------------------------------------------------------------------
local function setSign(base: any)
	local sign = base.Model:FindFirstChild("Sign")
	local gui = sign and sign:FindFirstChild("SignGui")
	local label = gui and gui:FindFirstChild("Label")
	if label then
		if base.Owner then
			local locked = os.clock() < base.LockedUntil
			label.Text = string.format("%s%s's Base", locked and "🔒 " or "", base.Name)
		else
			label.Text = "Empty base"
		end
	end
end

-- Updates everything visible about a base from its data.
function BaseManager:RefreshLook(base: any)
	local m = base.Model
	local upgrades = base.Data and base.Data.Upgrades or { Slots = 0, Door = 0, Lasers = 0, Nests = 0 }
	local owned = base.Owner ~= nil
	local slotCount = GameMath.SlotCount(upgrades.Slots)
	local slots = m:FindFirstChild("Slots")
	if slots then
		for _, pedestal in ipairs(slots:GetChildren()) do
			local slot = pedestal:GetAttribute("Slot") or 0
			pedestal.Transparency = (slot <= slotCount) and 0 or 1
		end
	end
	local nests = m:FindFirstChild("Nests")
	if nests then
		local nestCount = GameMath.NestCount(upgrades.Nests)
		for _, bowl in ipairs(nests:GetChildren()) do
			local nest = bowl:GetAttribute("Nest") or 0
			bowl.Transparency = (nest <= nestCount) and 0 or 1
			local nestPrompt = bowl:FindFirstChild("NestPrompt")
			if nestPrompt then
				nestPrompt.Enabled = owned and nest <= nestCount
			end
		end
	end
	local door = m:FindFirstChild("Door")
	if door then
		local level = owned and upgrades.Door or 0
		door:SetAttribute("Level", level)
		door.Transparency = level > 0 and 0 or 1
		door.Size = Vector3.new(8 + level * 4, 10, 0.6 + level * 0.5)
	end
	local lasers = m:FindFirstChild("Lasers")
	if lasers then
		for _, laser in ipairs(lasers:GetChildren()) do
			local level = laser:GetAttribute("Level") or 99
			laser.Transparency = (owned and level <= upgrades.Lasers) and 0.15 or 1
		end
	end
	local locked = owned and os.clock() < base.LockedUntil
	local dome = m:FindFirstChild("Dome")
	if dome then
		dome.Transparency = locked and 0.35 or 1
		dome:SetAttribute("Shown", locked)
	end
	base.LockShown = locked
	local remaining = math.max(0, base.LockedUntil - os.clock())
	m:SetAttribute("LockedUntil", locked and serverTime() + remaining or 0)
	m:SetAttribute("OwnerId", owned and base.UserId or 0)
	m:SetAttribute("OwnerName", owned and base.Name or "")
	local padPrompt = m:FindFirstChild("LockPad") and m.LockPad:FindFirstChild("LockPrompt")
	if padPrompt then
		padPrompt.Enabled = owned
	end
	-- Skin (cosmetic only).
	local skin = Config.Skins[(owned and base.Data.Skin) or "Default"] or Config.Skins.Default
	local material = (Enum.Material :: any)[skin.Material] or Enum.Material.SmoothPlastic
	local floor = m:FindFirstChild("Floor")
	if floor then
		floor.Color = skin.Floor
	end
	local walls = m:FindFirstChild("Walls")
	if walls then
		for _, wall in ipairs(walls:GetChildren()) do
			if wall.Name == "Back" or wall.Name == "Left" or wall.Name == "Right" then
				wall.Color = skin.Wall
				wall.Material = material
			elseif wall.Name ~= "BackTrim" then
				wall.Color = skin.Trim
			end
		end
	end
	setSign(base)
	if isRealPlayer(base.Owner) then
		base.Owner:SetAttribute("LockedUntil", locked and serverTime() + remaining or 0)
		base.Owner:SetAttribute("LockReadyAt", serverTime() + math.max(0, base.LockReadyAt - os.clock()))
	end
end

--------------------------------------------------------------------------
-- Creatures
--------------------------------------------------------------------------
local function onStealPrompt(player: Player, prompt: ProximityPrompt)
	-- The prompt's attributes were written by the server, so they can be
	-- trusted; the player's position and every rule is checked in StealManager.
	local ownerId = prompt:GetAttribute("OwnerId")
	local uid = prompt:GetAttribute("Uid")
	if type(ownerId) ~= "number" or type(uid) ~= "string" then
		return
	end
	if S.StealManager and S.StealManager.TryStart then
		S.StealManager:TryStart(player, ownerId, uid)
	end
end

-- Builds the model for a creature record and stands it on its slot.
function BaseManager:SpawnModel(base: any, record: any): Model
	local old = base.Models[record.Uid]
	if old then
		old:Destroy()
	end
	local model = CreatureFactory.Build(record.Type, record.Mut)
	model:ScaleTo(BaseManager.CreatureScale)
	model:PivotTo(self:SlotCFrame(base, record.Slot))
	model:SetAttribute("Uid", record.Uid)
	model:SetAttribute("OwnerId", base.UserId)
	model:SetAttribute("Slot", record.Slot)
	model:SetAttribute("Income", GameMath.CreatureIncome(record.Type, record.Mut))
	local root = model.PrimaryPart :: BasePart
	local creature = Config.GetCreature(record.Type)
	local rarity = creature and Config.Rarities[creature.Rarity]
	local label = S.MapBuilder.Billboard(root, "NameGui", "", UDim2.fromOffset(150, 46), 8, 70)
	label.Text = string.format("%s\n+%s/s", Util.CreatureName(record.Type, record.Mut), Util.Short(GameMath.CreatureIncome(record.Type, record.Mut)))
	if rarity then
		label.TextColor3 = rarity.Color
	end
	local prompt = S.MapBuilder.Prompt(root, "StealPrompt", "Steal", Util.CreatureName(record.Type, record.Mut), 0, Config.Steal.GrabRange - 1)
	prompt:SetAttribute("OwnerId", base.UserId)
	prompt:SetAttribute("Uid", record.Uid)
	RemoteGuard.Prompt("PromptSteal", prompt, onStealPrompt)
	model.Parent = base.Model:FindFirstChild("Creatures") or base.Model
	base.Models[record.Uid] = model
	return model
end

function BaseManager:GetModel(base: any, uid: string): Model?
	return base.Models[uid]
end

-- Adds a NEW creature to the owner's first free slot. Returns the record,
-- or nil when the base is full or the type is unknown.
function BaseManager:AddCreature(owner: any, typeId: string, mutationId: string?): any
	local base = byOwner[owner]
	if not base or not Config.GetCreature(typeId) then
		return nil
	end
	local slot = self:FreeSlot(base)
	if not slot then
		return nil
	end
	local record = {
		Uid = DataManager.NewUid(base.UserId, base.Data),
		Type = typeId,
		Mut = Config.GetMutation(mutationId) and mutationId or nil,
		Slot = slot,
	}
	table.insert(base.Data.Creatures, record)
	self:SpawnModel(base, record)
	syncIncome(base)
	return record
end

-- Removes a creature record + model. Returns the record (or nil).
function BaseManager:RemoveCreature(owner: any, uid: string): any
	local base = byOwner[owner]
	if not base then
		return nil
	end
	for index, record in ipairs(base.Data.Creatures) do
		if record.Uid == uid then
			table.remove(base.Data.Creatures, index)
			local model = base.Models[uid]
			if model then
				model:Destroy()
				base.Models[uid] = nil
			end
			syncIncome(base)
			return record
		end
	end
	return nil
end

-- Called by StealManager after StealRules.Transfer moved a record between
-- two saves: moves the model too.
function BaseManager:OnTransferred(fromBase: any, toBase: any, record: any)
	local model = fromBase.Models[record.Uid]
	fromBase.Models[record.Uid] = nil
	if model then
		model:Destroy()
	end
	self:SpawnModel(toBase, record)
	syncIncome(fromBase)
	syncIncome(toBase)
end

function BaseManager:TrySell(player: Player, uid: string): boolean
	local base = byOwner[player]
	if not base then
		return false
	end
	local record = self:FindCreature(base, uid)
	if not record then
		return false
	end
	if S.StealManager and S.StealManager:IsBusy(uid) == true then
		S.Notify(player, "Can't sell", "Someone is stealing that one. Go tag them!", "error", "Error")
		return false
	end
	local value = GameMath.SellValue(record.Type, record.Mut)
	if not self:RemoveCreature(player, uid) then
		return false
	end
	self:AddCash(player, value)
	S.Notify(player, "Sold!", string.format("%s for 🍬 %s", Util.CreatureName(record.Type, record.Mut), Util.Short(value)), "cash", "Sell")
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Upgrades
--------------------------------------------------------------------------
function BaseManager:TryBuyUpgrade(player: Player, kind: string): boolean
	local base = byOwner[player]
	local upgrade = Config.Upgrades[kind]
	if not base or not upgrade then
		return false
	end
	local level = base.Data.Upgrades[kind] or 0
	local cost = GameMath.UpgradeCost(kind, level)
	if not cost then
		S.Notify(player, upgrade.Name, "Already maxed!", "info")
		return false
	end
	if not self:TrySpend(player, cost) then
		S.Notify(player, "Not enough Candy Cash", string.format("%s costs 🍬 %s", upgrade.Name, Util.Short(cost)), "error", "Error")
		return false
	end
	base.Data.Upgrades[kind] = level + 1
	self:RefreshLook(base)
	syncIncome(base)
	S.Notify(player, upgrade.Icon .. " " .. upgrade.Name .. " Lv " .. (level + 1), upgrade.Text, "success", "Upgrade")
	S.Effect("Upgrade", { BaseIndex = base.Index, Kind = kind, Level = level + 1 })
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Lock
--------------------------------------------------------------------------
function BaseManager:IsLocked(base: any): boolean
	return os.clock() < base.LockedUntil
end

-- Locks a base for `seconds` (extends a running lock) and cancels grabs in
-- progress. Used by the Candy Cash lock and the Robux lock.
function BaseManager:LockFor(base: any, seconds: number)
	local now = os.clock()
	base.LockedUntil = math.max(base.LockedUntil, now) + seconds
	base.LockReadyAt = base.LockedUntil + Config.Lock.Recharge
	self:RefreshLook(base)
	if S.StealManager and S.StealManager.OnBaseLocked then
		S.StealManager:OnBaseLocked(base)
	end
	S.Effect("Lock", { BaseIndex = base.Index, Seconds = seconds })
end

-- Removes a lock right away (a thief can't hide behind their own lock).
function BaseManager:DropLock(base: any)
	if os.clock() < base.LockedUntil then
		base.LockedUntil = 0
		self:RefreshLook(base)
	end
end

function BaseManager:TryLock(player: Player): boolean
	local base = byOwner[player]
	if not base then
		return false
	end
	local now = os.clock()
	local position = S.GetPosition(player)
	if not position or not self:IsInside(base, position, -6) then
		S.Notify(player, "🔒 Lock", "Stand in your own base to lock it.", "error", "Error")
		return false
	end
	if now < base.LockedUntil then
		S.Notify(player, "🔒 Already locked", Util.FormatTime(base.LockedUntil - now) .. " left", "info")
		return false
	end
	if now < base.LockReadyAt then
		S.Notify(player, "🔒 Lock recharging", "Ready in " .. Util.FormatTime(base.LockReadyAt - now), "error", "Error")
		return false
	end
	if S.StealManager and S.StealManager:IsThief(player) == true then
		S.Notify(player, "🔒 Lock", "You can't lock up while you're stealing!", "error", "Error")
		return false
	end
	local cost = GameMath.LockCost(self:BaseIncome(base))
	if not self:TrySpend(player, cost) then
		S.Notify(player, "Not enough Candy Cash", "A lock costs 🍬 " .. Util.Short(cost), "error", "Error")
		return false
	end
	self:LockFor(base, Config.Lock.Seconds)
	S.Notify(player, "🔒 Base locked!", string.format("Safe for %d seconds (🍬 %s)", Config.Lock.Seconds, Util.Short(cost)), "success", "LockOn")
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Skins (cosmetic)
--------------------------------------------------------------------------
function BaseManager:OwnsSkin(player: Player, skinId: string): boolean
	local base = byOwner[player]
	local skin = Config.Skins[skinId]
	if not base or not skin then
		return false
	end
	if skin.Unlock == "Free" or base.Data.Owned[skinId] == true then
		return true
	end
	return skin.Unlock == "Pass" and player:GetAttribute("Pass_" .. skin.Key) == true
end

function BaseManager:TryEquipSkin(player: Player, skinId: string): boolean
	local base = byOwner[player]
	if not base or not self:OwnsSkin(player, skinId) then
		return false
	end
	base.Data.Skin = skinId
	self:RefreshLook(base)
	S.PushProfile(player)
	return true
end

--------------------------------------------------------------------------
-- Snapshot for the client UI
--------------------------------------------------------------------------
function BaseManager:Snapshot(player: Player): any
	local base = byOwner[player]
	if not base then
		return nil
	end
	local data = base.Data
	local now = os.clock()
	local creatures = {}
	for _, record in ipairs(data.Creatures) do
		table.insert(creatures, {
			Uid = record.Uid,
			Type = record.Type,
			Mut = record.Mut,
			Slot = record.Slot,
			Income = GameMath.CreatureIncome(record.Type, record.Mut),
			Sell = GameMath.SellValue(record.Type, record.Mut),
		})
	end
	local costs = {}
	for _, kind in ipairs(Config.UpgradeOrder) do
		costs[kind] = GameMath.UpgradeCost(kind, data.Upgrades[kind]) or 0
	end
	local skins = {}
	for _, skinId in ipairs(Config.SkinOrder) do
		skins[skinId] = self:OwnsSkin(player, skinId)
	end
	return {
		BaseIndex = base.Index,
		Cash = data.Cash,
		BaseIncome = self:BaseIncome(base),
		Multiplier = self:Multiplier(base),
		Creatures = creatures,
		Slots = self:SlotCount(base),
		Upgrades = Util.DeepCopy(data.Upgrades),
		UpgradeCosts = costs,
		LockCost = GameMath.LockCost(self:BaseIncome(base)),
		LockedFor = math.max(0, base.LockedUntil - now),
		LockReadyIn = math.max(0, base.LockReadyAt - now),
		Eggs = Util.DeepCopy(data.Eggs),
		Nests = Util.DeepCopy(data.Nests),
		NestCount = GameMath.NestCount(data.Upgrades.Nests),
		Now = os.time(),
		Skin = data.Skin,
		Skins = skins,
		StolenBy = Util.DeepCopy(data.StolenBy),
		Stats = Util.DeepCopy(data.Stats),
		Settings = Util.DeepCopy(data.Settings),
		TutorialDone = data.TutorialDone == true,
		Newbie = StealRules.IsNewbie(data.PlaySeconds, data.Stats.Steals),
	}
end

--------------------------------------------------------------------------
-- Assigning bases
--------------------------------------------------------------------------
local function freeBase(): any
	for _, base in ipairs(bases) do
		if not base.Owner then
			return base
		end
	end
	return nil
end

local function occupy(base: any, owner: any, userId: number, name: string, data: any)
	base.Owner = owner
	base.UserId = userId
	base.Name = name
	base.Data = data
	base.Models = {}
	base.LockedUntil = 0
	base.LockReadyAt = 0
	base.ShieldUntil = 0
	base.Carry = 0
	base.Friends = 0
	base.IsDummy = not isRealPlayer(owner)
	byOwner[owner] = base
	for _, record in ipairs(data.Creatures) do
		BaseManager:SpawnModel(base, record)
	end
	BaseManager:RefreshLook(base)
	syncIncome(base)
end

local function moveToBase(player: Player, base: any)
	local character = player.Character
	if character then
		local spawn = base.Model:FindFirstChild("Spawn")
		if spawn then
			character:PivotTo(spawn.CFrame * CFrame.new(0, 3, 0))
		end
	end
end

function BaseManager:Assign(player: Player, data: any)
	if byOwner[player] then
		return byOwner[player]
	end
	local base = freeBase()
	if not base then
		S.Notify(player, "Server full", "No free base right now. Try another server.", "error", "Error")
		return nil
	end
	occupy(base, player, player.UserId, player.DisplayName or player.Name, data)
	player:SetAttribute("BaseIndex", base.Index)
	player:SetAttribute("Carrying", "")
	syncCash(base)
	moveToBase(player, base)
	S.PushProfile(player)
	if S.NurseryManager and S.NurseryManager.OnBaseAssigned then
		S.NurseryManager:OnBaseAssigned(base)
	end

	-- "While you were away": paid once, from server timestamps, capped.
	task.spawn(function()
		if S.MonetizationManager and S.MonetizationManager.WaitForPasses then
			S.MonetizationManager:WaitForPasses(player, 5)
		end
		if byOwner[player] ~= base then
			return
		end
		local payout, seconds = S.DataManager:TakeOfflinePayout(player, player:GetAttribute("VIP") == true, player:GetAttribute("Pass_DoubleCash") == true)
		if payout > 0 then
			self:AddCash(player, payout)
			S.OpenPanel(player, "Offline", { Cash = payout, Seconds = seconds, Capped = seconds >= (player:GetAttribute("VIP") == true and Config.Offline.VIPCapSeconds or Config.Offline.CapSeconds) })
			S.Notify(player, "While you were away...", string.format("Your creatures earned 🍬 %s in %s!", Util.Short(payout), Util.FormatLongTime(seconds)), "cash", "OfflineCash")
		end
	end)
	return base
end

-- A fake player in a free base (debug: something to steal from when alone).
function BaseManager:AssignDummy(creatures: { any }?): any
	local base = freeBase()
	if not base then
		return nil
	end
	local owner = { Name = "Dummy", UserId = -base.Index, IsDummy = true }
	local data = DataManager.NewData()
	data.PlaySeconds = Config.Steal.NewbieShield -- not protected
	occupy(base, owner, owner.UserId, "Dummy " .. base.Index, data)
	for _, entry in ipairs(creatures or { { "Snowman" }, { "Reindeer", "Golden" }, { "IceFairy" }, { "GoldenSanta", "Glitter" } }) do
		self:AddCreature(owner, entry[1], entry[2])
	end
	return base
end

function BaseManager:Release(owner: any)
	local base = byOwner[owner]
	if not base then
		return
	end
	for _, model in pairs(base.Models) do
		model:Destroy()
	end
	if S.NurseryManager and S.NurseryManager.OnBaseReleased then
		S.NurseryManager:OnBaseReleased(base)
	end
	byOwner[owner] = nil
	base.Owner = nil
	base.UserId = 0
	base.Name = ""
	base.Data = nil
	base.Models = {}
	base.LockedUntil = 0
	base.LockReadyAt = 0
	base.ShieldUntil = 0
	self:RefreshLook(base)
	base.Model:SetAttribute("Income", 0)
end

--------------------------------------------------------------------------
-- Requests (all through RemoteGuard)
--------------------------------------------------------------------------
local function onSellCreature(player: Player, uid: any)
	if not RemoteGuard.String(uid, 40) then
		return
	end
	BaseManager:TrySell(player, uid)
end

local function onBuyUpgrade(player: Player, kind: any)
	if not RemoteGuard.String(kind, 20) or not Config.Upgrades[kind] then
		return
	end
	BaseManager:TryBuyUpgrade(player, kind)
end

local function onEquipSkin(player: Player, skinId: any)
	if not RemoteGuard.String(skinId, 30) or not Config.Skins[skinId] then
		return
	end
	BaseManager:TryEquipSkin(player, skinId)
end

local function onGetProfile(player: Player)
	return S.BuildProfile(player)
end

local function onLockPrompt(player: Player, prompt: ProximityPrompt)
	-- Only the pad in the player's own base counts.
	local base = byOwner[player]
	if not base or not prompt:IsDescendantOf(base.Model) then
		return
	end
	BaseManager:TryLock(player)
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function BaseManager:Init(services)
	S = services
	for index = 1, Config.Base.Count do
		local model = S.MapBuilder:GetBaseModel(index)
		if model then
			local floor = model:FindFirstChild("Floor")
			local base = {
				Index = index,
				Model = model,
				CFrame = floor and (floor.CFrame * CFrame.new(0, -0.5, 0)) or S.MapBuilder.BaseCFrame(index),
				Owner = nil,
				UserId = 0,
				Name = "",
				Data = nil,
				Models = {},
				LockedUntil = 0,
				LockReadyAt = 0,
				ShieldUntil = 0,
				Carry = 0,
				Friends = 0,
			}
			table.insert(bases, base)
			local pad = model:FindFirstChild("LockPad")
			local lockPrompt = pad and pad:FindFirstChild("LockPrompt")
			if lockPrompt then
				RemoteGuard.Prompt("PromptLock", lockPrompt, onLockPrompt)
			end
		end
	end
	S.DataManager.ProfileLoaded:Connect(function(player)
		-- Tables passed through a BindableEvent arrive as COPIES. Always take
		-- the real save table from DataManager, or nothing would ever be saved.
		local data = S.DataManager:Get(player)
		if data then
			self:Assign(player, data)
		end
	end)
	-- Empty bases start with their prompts off (so claiming one always
	-- replicates a change to the client).
	for _, base in ipairs(bases) do
		self:RefreshLook(base)
	end
end

function BaseManager:Start()
	RemoteGuard.On("SellCreature", onSellCreature)
	RemoteGuard.On("BuyUpgrade", onBuyUpgrade)
	RemoteGuard.On("EquipSkin", onEquipSkin)
	RemoteGuard.OnInvoke("GetProfile", onGetProfile)
	task.spawn(function()
		while true do
			local dt = task.wait(Config.Economy.IncomeTick)
			local ok, err = pcall(self.Tick, self, dt)
			if not ok then
				warn("[SAS] BaseManager (Server/BaseManager.luau): Tick failed: " .. tostring(err))
			end
		end
	end)
end

function BaseManager:PlayerAdded(player: Player)
	player.CharacterAdded:Connect(function(character)
		-- CharacterAdded fires before Roblox places the character on a
		-- SpawnLocation: wait until it is really in the world, then move it.
		task.spawn(function()
			character:WaitForChild("HumanoidRootPart", 10)
			local waited = 0
			while not character:IsDescendantOf(Workspace) and waited < 5 do
				waited += task.wait(0.1)
			end
			task.wait(0.1)
			local base = byOwner[player]
			if base and player.Character == character then
				moveToBase(player, base)
			end
		end)
	end)
end

function BaseManager:PlayerRemoving(player: Player)
	self:Release(player)
end

-- (kept for tests) every Player currently owning a base
function BaseManager:Owners(): { Player }
	local list = {}
	for _, player in ipairs(Players:GetPlayers()) do
		if byOwner[player] then
			table.insert(list, player)
		end
	end
	return list
end

return BaseManager
