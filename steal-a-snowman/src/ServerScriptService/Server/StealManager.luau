--[[
	StealManager  (ModuleScript)
	Location: ServerScriptService > Server > StealManager

	Runs every steal on the server with the pure rules in Shared > StealRules:

	  1. A thief triggers the "Steal" prompt on a creature in someone's base.
	     StealRules.CanStart checks everything (lock, shield, distance read on
	     the server, free slot, cooldown, one steal per thief and creature).
	  2. GRAB: the thief must stay next to it for a few seconds (longer with
	     candy-cane lasers). The owner is warned right away.
	  3. DOOR HOLD: a vault door roots the thief for a moment.
	  4. CARRY: the creature is welded to the thief, who is slowed. The siren
	     plays for the owner, who gets a speed boost. Krampus hunts carriers
	     during a Blizzard Night.
	  5. The owner (or Krampus) touching the thief = TAGGED: it goes home.
	     The thief reaching their own base = DELIVERED: StealRules.Transfer
	     moves the record (remove first, then add: never duplicated).

	Exploit protection: positions come from the server's copy of the
	character, movement is budgeted (StealRules.Track) so teleporting and
	speed hacks cancel the steal, and a creature is "busy" while it is being
	stolen so it can't be stolen twice or sold.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local StealRules = require(Shared:WaitForChild("StealRules", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local StealManager = {}

local S
local registry = StealRules.NewRegistry()
local sessions: { [Player]: any } = {} -- [thief] = steal
local cooldownUntil: { [Player]: number } = {}
local trackers: { [Player]: any } = {} -- movement of every player (for "Moving")
local lastJump: { [Player]: number } = {}

StealManager.Stats = { Started = 0, Delivered = 0, Tagged = 0, Teleports = 0, Cancelled = 0 }

local function isRealPlayer(owner: any): boolean
	return typeof(owner) == "Instance"
end

local function setWalkSpeed(player: any, speed: number)
	if not isRealPlayer(player) then
		return
	end
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		humanoid.WalkSpeed = speed
	end
end

local function flatDistance(a: Vector3, b: Vector3): number
	local dx, dz = a.X - b.X, a.Z - b.Z
	return math.sqrt(dx * dx + dz * dz)
end

--------------------------------------------------------------------------
-- Queries
--------------------------------------------------------------------------
function StealManager:IsBusy(uid: string): boolean
	return StealRules.IsBusy(registry, uid)
end

function StealManager:IsThief(player: Player): boolean
	return sessions[player] ~= nil
end

function StealManager:GetSession(player: Player): any
	return sessions[player]
end

-- Positions of everyone carrying a creature right now (Krampus hunts them).
function StealManager:GetCarriers(): { any }
	local list = {}
	for thief, steal in pairs(sessions) do
		if steal.Session.Phase == "Hold" or steal.Session.Phase == "Carry" then
			local position = S.GetPosition(thief)
			if position then
				table.insert(list, { Player = thief, Position = position })
			end
		end
	end
	return list
end

-- True when `thief` was robbed by `ownerUserId` recently (stealing back is
-- faster and pays a bonus).
function StealManager:IsRevenge(thiefBase: any, ownerUserId: number): boolean
	for _, entry in ipairs(thiefBase.Data.StolenBy) do
		if entry.UserId == ownerUserId and os.time() - (entry.Time or 0) < Config.Social.RevengeSeconds then
			return true
		end
	end
	return false
end

-- Number of the owner's creatures on the run.
local function carriedFrom(ownerBase: any): number
	local count = 0
	for _, steal in pairs(sessions) do
		if steal.OwnerBase == ownerBase and steal.Session.Phase ~= "Grab" then
			count += 1
		end
	end
	return count
end

--------------------------------------------------------------------------
-- Starting
--------------------------------------------------------------------------
-- Returns ok, reasonCode.
function StealManager:TryStart(player: Player, ownerUserId: number, uid: string): (boolean, string?)
	local now = os.clock()
	local ownerBase = S.BaseManager:GetBaseByUserId(ownerUserId)
	local thiefBase = S.BaseManager:GetBase(player)
	local record = ownerBase and S.BaseManager:FindCreature(ownerBase, uid)
	local thiefPosition = S.IsAlive(player) and S.GetPosition(player) or nil
	local distance = math.huge
	if record and thiefPosition then
		distance = (thiefPosition - S.BaseManager:SlotCFrame(ownerBase, record.Slot).Position).Magnitude
	end
	local ok, reason = StealRules.CanStart({
		Now = now,
		ThiefId = player.UserId,
		OwnerId = ownerUserId,
		Distance = distance,
		CreatureExists = record ~= nil,
		CreatureBusy = record ~= nil and StealRules.IsBusy(registry, uid),
		ThiefBusy = sessions[player] ~= nil,
		ThiefHasBase = thiefBase ~= nil,
		ThiefHasFreeSlot = thiefBase ~= nil and S.BaseManager:FreeSlot(thiefBase) ~= nil,
		LockedUntil = ownerBase and ownerBase.LockedUntil or 0,
		ShieldUntil = ownerBase and ownerBase.ShieldUntil or 0,
		OwnerNewbie = ownerBase ~= nil and StealRules.IsNewbie(ownerBase.Data.PlaySeconds, ownerBase.Data.Stats.Steals),
		CooldownUntil = cooldownUntil[player] or 0,
		MovedOk = now - (lastJump[player] or -100) > 1.5,
	})
	if not ok then
		S.Notify(player, "Can't steal", StealRules.Text[reason :: string] or "Not now.", "error", "Error")
		if reason == "NoSlot" then
			S.OpenPanel(player, "Base")
		end
		return false, reason
	end
	if not StealRules.Claim(registry, player.UserId, uid) then
		return false, "Busy"
	end

	local position = thiefPosition :: Vector3
	local revenge = self:IsRevenge(thiefBase, ownerUserId)
	local grabSeconds = GameMath.GrabSeconds(ownerBase.Data.Upgrades.Lasers, revenge)
	local steal = {
		Thief = player,
		ThiefBase = thiefBase,
		OwnerBase = ownerBase,
		Owner = ownerBase.Owner,
		Uid = uid,
		Record = record,
		Revenge = revenge,
		Session = StealRules.NewSession({
			ThiefId = player.UserId,
			OwnerId = ownerUserId,
			Uid = uid,
			Now = now,
			GrabSeconds = grabSeconds,
			HoldSeconds = GameMath.DoorHoldSeconds(ownerBase.Data.Upgrades.Door),
			X = position.X,
			Z = position.Z,
		}),
	}
	sessions[player] = steal
	StealManager.Stats.Started += 1

	-- A thief can't hide behind their own lock.
	S.BaseManager:DropLock(thiefBase)

	local name = Util.CreatureName(record.Type, record.Mut)
	S.Effect("StealProgress", { Stage = "Grab", Seconds = grabSeconds, Name = name, Lasers = ownerBase.Data.Upgrades.Lasers, Revenge = revenge }, player)
	if ownerBase.Data.Upgrades.Lasers > 0 then
		S.Effect("Lasers", { BaseIndex = ownerBase.Index, Seconds = grabSeconds })
	end
	Remotes.Event("StealAlert"):FireAllClients({
		Stage = "Grab",
		OwnerId = ownerUserId,
		ThiefId = player.UserId,
		ThiefName = player.DisplayName,
		Type = record.Type,
		Mut = record.Mut,
		Name = name,
		Seconds = grabSeconds,
		BaseIndex = ownerBase.Index,
	})
	return true, nil
end

--------------------------------------------------------------------------
-- Picking up / putting back
--------------------------------------------------------------------------
local function attachToThief(steal: any)
	local model = S.BaseManager:GetModel(steal.OwnerBase, steal.Uid)
	local character = steal.Thief.Character
	local hrp = character and character:FindFirstChild("HumanoidRootPart")
	if not model or not hrp then
		return
	end
	local root = model.PrimaryPart
	if not root then
		return
	end
	for _, name in ipairs({ "StealPrompt", "NameGui" }) do
		local child = root:FindFirstChild(name)
		if child then
			child:Destroy()
		end
	end
	model:ScaleTo(S.BaseManager.CreatureScale * 0.7)
	model:PivotTo(hrp.CFrame * CFrame.new(0, 3.2, 0))
	root.Anchored = false
	local weld = Instance.new("WeldConstraint")
	weld.Name = "CarryWeld"
	weld.Part0 = hrp
	weld.Part1 = root
	weld.Parent = root
	model:SetAttribute("CarriedBy", steal.Thief.UserId)
	model.Parent = character
	steal.Carried = model
end

local function refreshOwnerSpeed(ownerBase: any)
	local owner = ownerBase.Owner
	if isRealPlayer(owner) and not sessions[owner] then
		setWalkSpeed(owner, carriedFrom(ownerBase) > 0 and Config.Steal.OwnerChaseSpeed or Config.Steal.NormalWalkSpeed)
	end
end

-- Ends a steal that did not deliver: the creature is back on its slot.
local function endSteal(steal: any, reason: string)
	local thief = steal.Thief
	local wasCarrying = steal.Session.CarryStartedAt > 0
	sessions[thief] = nil
	StealRules.Release(registry, thief.UserId)
	cooldownUntil[thief] = os.clock() + Config.Steal.FailCooldown
	if thief.Parent == Players then
		setWalkSpeed(thief, Config.Steal.NormalWalkSpeed)
		thief:SetAttribute("Carrying", "")
	end
	-- The record never left the owner's save: just stand the model up again.
	local ownerBase = steal.OwnerBase
	if ownerBase.Owner == steal.Owner and S.BaseManager:FindCreature(ownerBase, steal.Uid) then
		S.BaseManager:SpawnModel(ownerBase, steal.Record)
	elseif steal.Carried then
		steal.Carried:Destroy()
	end
	refreshOwnerSpeed(ownerBase)

	local name = Util.CreatureName(steal.Record.Type, steal.Record.Mut)
	local stats = StealManager.Stats
	if reason == "Teleport" then
		stats.Teleports += 1
		warn(string.format("[SAS] StealManager (Server/StealManager.luau): %s (%d) moved impossibly fast while carrying; steal cancelled.", thief.Name, thief.UserId))
	elseif reason == "Tagged" or reason == "KrampusTagged" then
		stats.Tagged += 1
	else
		stats.Cancelled += 1
	end

	S.Effect("StealProgress", { Stage = "End", Result = reason }, thief)
	S.Notify(thief, reason == "Tagged" and "🏃 TAGGED!" or "Steal failed", StealRules.Text[reason] or "The creature went home.", "error", wasCarrying and "Tagged" or "Error")
	Remotes.Event("StealAlert"):FireAllClients({
		Stage = "Saved",
		Reason = reason,
		OwnerId = ownerBase.UserId,
		ThiefId = thief.UserId,
		ThiefName = thief.DisplayName,
		Type = steal.Record.Type,
		Mut = steal.Record.Mut,
		Name = name,
		BaseIndex = ownerBase.Index,
		WasCarrying = wasCarrying,
	})
	if reason == "Tagged" and isRealPlayer(steal.Owner) and ownerBase.Owner == steal.Owner then
		local reward = math.floor(GameMath.CreaturePrice(steal.Record.Type, steal.Record.Mut) * Config.Steal.TagReward)
		S.BaseManager:AddCash(steal.Owner, reward)
		ownerBase.Data.Stats.Tags += 1
		S.Notify(steal.Owner, "🛡️ TAGGED " .. string.upper(thief.DisplayName) .. "!", string.format("%s is safe. +🍬 %s", name, Util.Short(reward)), "success", "Tagged")
		S.Callout({
			Text = "🛡️ TAGGED!",
			Sub = string.format("%s caught %s stealing their %s", steal.Owner.DisplayName, thief.DisplayName, name),
			Color = Color3.fromRGB(110, 220, 130),
			Sound = "Tagged",
			Kind = "Tag",
			OwnerId = steal.Owner.UserId,
		})
	elseif reason == "KrampusTagged" then
		S.Callout({
			Text = "😈 KRAMPUS GOT " .. string.upper(thief.DisplayName) .. "!",
			Sub = string.format("%s's %s ran home", ownerBase.Name, name),
			Color = Color3.fromRGB(214, 48, 49),
			Sound = "KrampusLaugh",
			Kind = "Tag",
		})
	end
end

local function deliver(steal: any)
	local thief = steal.Thief
	local ownerBase, thiefBase = steal.OwnerBase, steal.ThiefBase
	-- The only place a creature changes owner (no yields in here).
	local ok, record = StealRules.Transfer(ownerBase.Data.Creatures, thiefBase.Data.Creatures, steal.Uid, S.BaseManager:FreeSlot(thiefBase))
	if not ok then
		endSteal(steal, record == "NoSlot" and "NoSlot" or "Timeout")
		return
	end
	sessions[thief] = nil
	StealRules.Release(registry, thief.UserId)
	cooldownUntil[thief] = os.clock() + Config.Steal.Cooldown
	S.BaseManager:OnTransferred(ownerBase, thiefBase, record)
	setWalkSpeed(thief, Config.Steal.NormalWalkSpeed)
	thief:SetAttribute("Carrying", "")
	refreshOwnerSpeed(ownerBase)
	StealManager.Stats.Delivered += 1

	local name = Util.CreatureName(record.Type, record.Mut)
	local price = GameMath.CreaturePrice(record.Type, record.Mut)
	thiefBase.Data.Stats.Steals += 1
	ownerBase.Data.Stats.Robbed += 1
	ownerBase.ShieldUntil = os.clock() + Config.Steal.RobbedShield

	-- Remember who did it (the revenge list), newest first.
	table.insert(ownerBase.Data.StolenBy, 1, { UserId = thief.UserId, Name = thief.DisplayName, Type = record.Type, Mut = record.Mut, Time = os.time() })
	while #ownerBase.Data.StolenBy > Config.Social.RevengeKeep do
		table.remove(ownerBase.Data.StolenBy)
	end

	local bonus = 0
	if steal.Revenge then
		bonus = math.floor(price * Config.Steal.RevengeBonus)
		S.BaseManager:AddCash(thief, bonus)
		for index, entry in ipairs(thiefBase.Data.StolenBy) do
			if entry.UserId == ownerBase.UserId then
				table.remove(thiefBase.Data.StolenBy, index)
				break
			end
		end
	end

	S.Effect("StealProgress", { Stage = "End", Result = "Delivered", Name = name, Bonus = bonus }, thief)
	S.Notify(thief, steal.Revenge and "😈 REVENGE!" or "😎 STOLEN!", string.format("%s is yours now%s", name, bonus > 0 and string.format(" (+🍬 %s revenge bonus)", Util.Short(bonus)) or ""), "steal", "StealSuccess")
	Remotes.Event("StealAlert"):FireAllClients({
		Stage = "Lost",
		OwnerId = ownerBase.UserId,
		ThiefId = thief.UserId,
		ThiefName = thief.DisplayName,
		Type = record.Type,
		Mut = record.Mut,
		Name = name,
		BaseIndex = ownerBase.Index,
		ThiefBaseIndex = thiefBase.Index,
	})
	S.Callout({
		Text = string.format("🚨 %s STOLE %s'S %s!", string.upper(thief.DisplayName), string.upper(ownerBase.Name), string.upper(name)),
		Sub = steal.Revenge and "REVENGE! They had it coming." or string.format("Worth 🍬 %s. Will %s take revenge?", Util.Short(price), ownerBase.Name),
		Color = Color3.fromRGB(255, 80, 80),
		Sound = "StealSuccess",
		Kind = "Steal",
		OwnerId = thief.UserId,
	})
	S.PushProfile(thief)
	S.PushProfile(ownerBase.Owner)
	-- Save the loser first, then the winner: a crash in between can lose the
	-- creature but can never leave it in both saves.
	S.DataManager:SaveSoon(isRealPlayer(ownerBase.Owner) and ownerBase.Owner or nil, thief)
end

--------------------------------------------------------------------------
-- Server tick
--------------------------------------------------------------------------
local function ownerPresent(steal: any): boolean
	local ownerBase = steal.OwnerBase
	if ownerBase.Owner ~= steal.Owner then
		return false
	end
	return ownerBase.IsDummy or steal.Owner.Parent == Players
end

function StealManager:Step()
	local now = os.clock()

	-- Everyone's movement (a player who just teleported can't start a steal).
	for _, player in ipairs(Players:GetPlayers()) do
		local position = S.GetPosition(player)
		if position then
			local tracker = trackers[player]
			if not tracker then
				trackers[player] = StealRules.NewTracker(position.X, position.Z, now)
			elseif StealRules.Track(tracker, position.X, position.Z, now, Config.Steal.OwnerChaseSpeed) ~= "ok" then
				lastJump[player] = now
				tracker.Strikes = 0
			end
		end
	end

	local krampus = S.NightManager and S.NightManager.KrampusPosition and S.NightManager:KrampusPosition() or nil
	local carriers = 0
	for thief, steal in pairs(sessions) do
		local session = steal.Session
		local position = S.GetPosition(thief)
		local alive = S.IsAlive(thief) and position ~= nil
		local input: any = { Now = now, X = 0, Z = 0, ThiefAlive = alive, OwnerPresent = ownerPresent(steal) }
		if alive and position then
			input.X, input.Z = position.X, position.Z
			if input.OwnerPresent then
				local record = S.BaseManager:FindCreature(steal.OwnerBase, steal.Uid)
				input.CreatureDistance = record and (position - S.BaseManager:SlotCFrame(steal.OwnerBase, record.Slot).Position).Magnitude or math.huge
				input.BaseLocked = S.BaseManager:IsLocked(steal.OwnerBase)
				local ownerPosition = S.IsAlive(steal.Owner) and S.GetPosition(steal.Owner) or nil
				input.OwnerDistance = ownerPosition and flatDistance(ownerPosition, position) or nil
			end
			input.KrampusDistance = krampus and flatDistance(krampus, position) or nil
			input.InHome = S.BaseManager:IsInside(steal.ThiefBase, position, Config.Base.DeliverMargin)
			input.HasFreeSlot = S.BaseManager:FreeSlot(steal.ThiefBase) ~= nil
		end

		local event = StealRules.Step(session, input)
		if event == "Grabbed" then
			attachToThief(steal)
			setWalkSpeed(thief, StealRules.ThiefWalkSpeed(session))
			thief:SetAttribute("Carrying", steal.Uid)
			refreshOwnerSpeed(steal.OwnerBase)
			local name = Util.CreatureName(steal.Record.Type, steal.Record.Mut)
			S.Effect("StealProgress", {
				Stage = session.Phase, -- "Hold" or "Carry"
				Hold = session.HoldSeconds,
				Seconds = Config.Steal.MaxCarrySeconds,
				HomeIndex = steal.ThiefBase.Index,
				Name = name,
			}, thief)
			Remotes.Event("StealAlert"):FireAllClients({
				Stage = "Stolen",
				OwnerId = steal.OwnerBase.UserId,
				ThiefId = thief.UserId,
				ThiefName = thief.DisplayName,
				Type = steal.Record.Type,
				Mut = steal.Record.Mut,
				Name = name,
				BaseIndex = steal.OwnerBase.Index,
				Hold = session.HoldSeconds,
			})
		elseif event == "Released" then
			setWalkSpeed(thief, StealRules.ThiefWalkSpeed(session))
			S.Effect("StealProgress", { Stage = "Carry", Seconds = Config.Steal.MaxCarrySeconds - (now - session.CarryStartedAt), HomeIndex = steal.ThiefBase.Index }, thief)
		elseif event == "Delivered" then
			deliver(steal)
		elseif event ~= nil then
			endSteal(steal, event)
		end
		if sessions[thief] and session.Phase ~= "Grab" then
			carriers += 1
		end
	end
	Remotes.GameState():SetAttribute("Carriers", carriers)
end

-- The thief lets go on purpose (Drop button) - same as walking away.
function StealManager:Cancel(player: Player)
	local steal = sessions[player]
	if steal then
		steal.Session.Phase = "Done"
		endSteal(steal, "MovedAway")
	end
end

-- A base was locked: grabs in progress are cancelled by the next Step
-- (StealRules.Step reads BaseLocked); carries already under way continue.
function StealManager:OnBaseLocked(_base: any)
	self:Step()
end

--------------------------------------------------------------------------
-- Requests
--------------------------------------------------------------------------
local function onCancelSteal(player: Player)
	StealManager:Cancel(player)
end

function StealManager:Init(services)
	S = services
end

function StealManager:Start()
	RemoteGuard.On("CancelSteal", onCancelSteal)
	task.spawn(function()
		while true do
			task.wait(Config.Steal.Step)
			local ok, err = pcall(self.Step, self)
			if not ok then
				warn("[SAS] StealManager (Server/StealManager.luau): Step failed: " .. tostring(err))
			end
		end
	end)
end

function StealManager:PlayerAdded(player: Player)
	player.CharacterAdded:Connect(function()
		trackers[player] = nil -- respawned: start tracking from the new spot
		lastJump[player] = os.clock()
	end)
end

-- Runs BEFORE the base is freed and the save is written (Main's LEAVE_ORDER),
-- so creatures are back home before anything is saved.
function StealManager:PlayerRemoving(player: Player)
	local own = sessions[player]
	if own then
		own.Session.Phase = "Done"
		endSteal(own, "ThiefGone")
	end
	local base = S.BaseManager:GetBase(player)
	if base then
		for _, steal in pairs(sessions) do
			if steal.OwnerBase == base then
				steal.Session.Phase = "Done"
				endSteal(steal, "OwnerLeft")
			end
		end
	end
	cooldownUntil[player] = nil
	trackers[player] = nil
	lastJump[player] = nil
end

return StealManager
