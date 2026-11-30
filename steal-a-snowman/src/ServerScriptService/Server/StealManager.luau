--[[
	StealManager  (ModuleScript)
	Location: ServerScriptService > Server > StealManager

	The heart of the game: stealing creatures from other bases.

	  1. GRAB   The thief presses Steal on a creature (prompt or StartSteal
	            remote). GameMath.CanSteal checks every rule. The SERVER times
	            the grab (GrabSeconds + vault bonus): the thief must stay close.
	            The owner hears a siren and sees who it is.
	  2. CARRY  The creature rides on the thief's head; the thief walks slower.
	            Owner gets "YOUR SNOWMAN WAS STOLEN!" + the chase camera.
	            Anyone can TAG the carrier (Tag remote, server distance check),
	            the owner's laser fence zaps a thief walking out, the night
	            Krampus catches carriers, and after MaxCarrySeconds it returns.
	  3. HOME   Reaching their own base delivers it.

	Exploit protection:
	  * the creature never leaves the owner's data until delivery; delivery
	    removes it from the owner, SAVES the owner, and only then gives it to
	    the thief (a failed save puts it back): no dupes on crashes/hops,
	  * one grab/carry per slot (no double steals), one carry per thief,
	  * teleport check on every step (GameMath.CarryMoveOk); 2 strikes = return,
	  * owner leaving / thief leaving / thief dying = return,
	  * players whose data failed to load ("Broken") can't rob or be robbed.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))
local CreatureBuilder = require(Server:WaitForChild("CreatureBuilder", 20))

local StealManager = {}

local S
local grabs: { [Player]: any } = {} -- [thief] = { Owner, Slot, Uid, StartedAt, Duration }
local carries: { [Player]: any } = {} -- [thief] = { Owner, Slot, Record, StartedAt, LastPos, LastAt, Strikes, Model, WasInOwnerBase, Delivering }
local busy: { [Player]: { [number]: Player? } } = {} -- [owner][slot] = thief
local thiefCooldown: { [Player]: number } = {}
local tagCooldown: { [Player]: number } = {}
local shieldUntil: { [Player]: number } = {}
local revenge: { [Player]: any } = {} -- [victim] = { ThiefId, Until }

StealManager.Clock = function(): number
	return os.clock()
end
-- How long delivery waits for the owner's save (the sims make it instant).
StealManager.SaveOwner = function(owner: Player): boolean
	return S.DataManager:SaveNow(owner)
end

local function rootOf(player: Player): BasePart?
	local character = player.Character
	return character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
end

local function humanoidOf(player: Player): Humanoid?
	local character = player.Character
	return character and character:FindFirstChildOfClass("Humanoid")
end

local function isDead(player: Player): boolean
	local hum = humanoidOf(player)
	return hum == nil or hum.Health <= 0
end

local function alert(player: Player, payload)
	Remotes.Event("StealAlert"):FireClient(player, payload)
end

local function alertAll(payload)
	Remotes.Event("StealAlert"):FireAllClients(payload)
end

local function setBusy(owner: Player, slot: number, thief: Player?)
	busy[owner] = busy[owner] or {}
	busy[owner][slot] = thief
end

function StealManager:IsSlotBusy(owner: Player, slot: number): boolean
	return busy[owner] ~= nil and busy[owner][slot] ~= nil
end

function StealManager:ReservedSlots(player: Player): number
	return carries[player] and 1 or 0
end

function StealManager:IsCarrying(player: Player): boolean
	return carries[player] ~= nil
end

function StealManager:GetCarry(player: Player)
	return carries[player]
end

-- { {Thief, Position}, ... } for the night Krampus.
function StealManager:Carriers()
	local out = {}
	for thief, carry in pairs(carries) do
		local root = rootOf(thief)
		if root and not carry.Delivering then
			table.insert(out, { Thief = thief, Position = root.Position })
		end
	end
	return out
end

function StealManager:RevengeTarget(player: Player)
	local r = revenge[player]
	if not r or r.Until < S.BaseManager.Now() then
		return nil
	end
	local thief = Players:GetPlayerByUserId(r.ThiefId)
	return {
		UserId = r.ThiefId,
		Name = thief and thief.DisplayName or "?",
		BaseIndex = if thief then S.BaseManager:GetBaseIndex(thief) else nil,
		Until = r.Until,
	}
end

local function hasRevengeOn(thief: Player, owner: Player): boolean
	local r = revenge[thief]
	return r ~= nil and r.ThiefId == owner.UserId and r.Until >= S.BaseManager.Now()
end

--------------------------------------------------------------------------
-- 1) Grab
--------------------------------------------------------------------------
function StealManager:TryStart(thief: Player, owner: Player, slot: number): (boolean, string?)
	if typeof(owner) ~= "Instance" or not owner:IsA("Player") or owner.Parent ~= Players then
		return false, "Nobody there"
	end
	local bm = S.BaseManager
	local ownerIndex = bm:GetBaseIndex(owner)
	if not ownerIndex or not bm:GetBaseIndex(thief) then
		return false, "Loading"
	end
	if S.DataManager:Persistence(owner) == "Broken" or S.DataManager:Persistence(thief) == "Broken" then
		return false, "That base is protected right now"
	end
	local record = bm:GetRecord(owner, slot)
	local root = rootOf(thief)
	local distance = math.huge
	if root then
		local sx, sz = GameMath.SlotWorld(ownerIndex, slot)
		distance = Util.FlatDistance(root.Position, Vector3.new(sx, 0, sz))
	end
	local now = bm.Now()
	local ok, reason = GameMath.CanSteal({
		Now = now,
		ThiefId = thief.UserId,
		OwnerId = owner.UserId,
		ThiefCarrying = carries[thief] ~= nil or grabs[thief] ~= nil,
		ThiefFreeSlots = bm:FreeSlots(thief),
		ThiefCooldownUntil = thiefCooldown[thief] or 0,
		ThiefJoinedAt = bm:JoinedAt(thief),
		OwnerJoinedAt = bm:JoinedAt(owner),
		Record = record,
		SlotBusy = self:IsSlotBusy(owner, slot),
		LockedUntil = bm:LockedUntil(owner),
		ShieldUntil = shieldUntil[owner] or 0,
		Distance = distance,
		ThiefDead = isDead(thief),
	})
	if not ok then
		S.Notify(thief, reason or "Can't steal that", "error", "Error")
		return false, reason
	end
	local vault = S.DataManager:Get(owner).Upgrades.Vault
	local duration = GameMath.GrabSeconds(vault, hasRevengeOn(thief, owner))
	grabs[thief] = { Owner = owner, Slot = slot, Uid = record.Uid, StartedAt = self.Clock(), Duration = duration }
	setBusy(owner, slot, thief)
	thiefCooldown[thief] = now + Config.Steal.ThiefCooldown
	alert(thief, { Kind = "GrabStart", Duration = duration, OwnerId = owner.UserId, Creature = record.Id, Mut = record.Mut, Slot = slot })
	alert(owner, { Kind = "Grab", ThiefId = thief.UserId, ThiefName = thief.DisplayName, Creature = record.Id, Mut = record.Mut, Duration = duration, Slot = slot })
	return true, nil
end

local function endGrab(thief: Player, message: string?)
	local g = grabs[thief]
	if not g then
		return
	end
	grabs[thief] = nil
	if busy[g.Owner] and busy[g.Owner][g.Slot] == thief then
		busy[g.Owner][g.Slot] = nil
	end
	if message then
		alert(thief, { Kind = "GrabCancel", Text = message })
		if g.Owner.Parent then
			alert(g.Owner, { Kind = "GrabCancel", Text = message, ThiefId = thief.UserId })
		end
	end
end

function StealManager:CancelGrabsOn(owner: Player)
	for thief, g in pairs(grabs) do
		if g.Owner == owner then
			endGrab(thief, "The base locked!")
		end
	end
end

--------------------------------------------------------------------------
-- 2) Carry
--------------------------------------------------------------------------
local function attachCarryModel(thief: Player, record): Model?
	local character = thief.Character
	local head = character and character:FindFirstChild("Head") :: BasePart?
	if not head then
		return nil
	end
	local m = CreatureBuilder.Build(record.Id, record.Mut)
	m.Name = "CarriedCreature"
	m:ScaleTo(0.6)
	m:PivotTo(head.CFrame * CFrame.new(0, 1.2, 0))
	local root = m.PrimaryPart :: BasePart
	for _, d in ipairs(m:GetDescendants()) do
		if d:IsA("BasePart") then
			d.Anchored = false
			d.Massless = true
			d.CanCollide = false
			if d ~= root then
				local weld = Instance.new("WeldConstraint")
				weld.Part0 = root
				weld.Part1 = d
				weld.Parent = d
			end
		end
	end
	local weld = Instance.new("WeldConstraint")
	weld.Part0 = head
	weld.Part1 = root
	weld.Parent = root
	m:SetAttribute("OwnerId", record.OwnerId)
	m.Parent = character
	return m
end

local function startCarry(thief: Player, g)
	local owner = g.Owner
	local record = S.BaseManager:GetRecord(owner, g.Slot)
	if not record or record.Uid ~= g.Uid then
		endGrab(thief, "It's gone!")
		return
	end
	grabs[thief] = nil -- busy[owner][slot] stays set during the carry
	local root = rootOf(thief)
	local ownerIndex = S.BaseManager:GetBaseIndex(owner)
	local carry = {
		Owner = owner,
		Slot = g.Slot,
		Uid = record.Uid,
		Record = { Id = record.Id, Mut = record.Mut, OwnerId = owner.UserId },
		StartedAt = StealManager.Clock(),
		LastPos = root and root.Position or Vector3.zero,
		LastAt = StealManager.Clock(),
		Strikes = 0,
		OwnerIndex = ownerIndex,
		Delivering = false,
	}
	carries[thief] = carry
	-- Hide the creature on its slot (it stays in the owner's data).
	local slotModel = S.BaseManager:SlotModel(owner, g.Slot)
	if slotModel then
		slotModel:Destroy()
	end
	carry.Model = attachCarryModel(thief, carry.Record)
	local hum = humanoidOf(thief)
	if hum then
		carry.WalkSpeed = hum.WalkSpeed
		hum.WalkSpeed = Config.Steal.CarryWalkSpeed
	end
	thief:SetAttribute("Carrying", true)
	thief:SetAttribute("CarryingFrom", owner.UserId)
	local name = string.upper(GameMath.DisplayName(record.Id, record.Mut))
	S.Callout(owner, "Stolen", { name }, { ThiefId = thief.UserId, ThiefName = thief.DisplayName, Chase = true })
	alert(owner, { Kind = "Carry", ThiefId = thief.UserId, ThiefName = thief.DisplayName, Creature = record.Id, Mut = record.Mut, MaxSeconds = Config.Steal.MaxCarrySeconds })
	alert(thief, { Kind = "Carrying", OwnerId = owner.UserId, OwnerName = owner.DisplayName, Creature = record.Id, Mut = record.Mut, MaxSeconds = Config.Steal.MaxCarrySeconds })
	alertAll({ Kind = "Feed", Text = string.format("%s is stealing %s's %s!", thief.DisplayName, owner.DisplayName, GameMath.DisplayName(record.Id, record.Mut)), ThiefId = thief.UserId, OwnerId = owner.UserId })
end

local function clearCarry(thief: Player)
	local carry = carries[thief]
	if not carry then
		return nil
	end
	carries[thief] = nil
	if busy[carry.Owner] and busy[carry.Owner][carry.Slot] == thief then
		busy[carry.Owner][carry.Slot] = nil
	end
	if carry.Model then
		carry.Model:Destroy()
		carry.Model = nil
	end
	local hum = humanoidOf(thief)
	if hum then
		hum.WalkSpeed = carry.WalkSpeed or 16
	end
	thief:SetAttribute("Carrying", nil)
	thief:SetAttribute("CarryingFrom", nil)
	return carry
end

-- Creature goes back to its owner's slot. reason: "Tagged" | "Lasers" |
-- "Krampus" | "Timeout" | "Teleport" | "Died" | "ThiefLeft" | "OwnerLeft"
function StealManager:Return(thief: Player, reason: string, by: Player?)
	local carry = carries[thief]
	if not carry or carry.Delivering then
		return false
	end
	clearCarry(thief)
	local owner = carry.Owner
	if owner.Parent then
		S.BaseManager:RefreshSlot(owner, carry.Slot)
	end
	local name = GameMath.DisplayName(carry.Record.Id, carry.Record.Mut)
	local why = ({
		Tagged = (by and by.DisplayName or "Someone") .. " tagged you!",
		Lasers = "ZAPPED by the laser fence!",
		Krampus = "KRAMPUS caught you!",
		Timeout = "Too slow! It ran home.",
		Teleport = "Nice try. No teleporting.",
		Died = "You got knocked out!",
		ThiefLeft = "The thief left.",
		OwnerLeft = "The owner left.",
	})[reason] or "It escaped!"
	alert(thief, { Kind = "Returned", Reason = reason, Text = why })
	if owner.Parent then
		local data = S.DataManager:Get(owner)
		if data and (reason == "Tagged" or reason == "Lasers") and by == owner then
			data.Stats.Saves += 1
		end
		S.Callout(owner, "Saved", { string.upper(name) })
		alert(owner, { Kind = "Saved", Reason = reason, ThiefId = thief.UserId, ThiefName = thief.DisplayName, Creature = carry.Record.Id, Mut = carry.Record.Mut })
	end
	if reason == "Krampus" then
		S.Callout(nil, "Krampus", { string.upper(thief.DisplayName) })
	end
	if reason == "Teleport" then
		warn(string.format("[SAS] StealManager (Server/StealManager.luau): %s (%d) moved too fast while carrying (strikes=%d).", thief.Name, thief.UserId, carry.Strikes))
	end
	return true
end

-- 3) Delivery (dupe-safe: owner loses it and is saved BEFORE the thief gets it).
function StealManager:Deliver(thief: Player)
	local carry = carries[thief]
	if not carry or carry.Delivering then
		return false
	end
	carry.Delivering = true
	local owner = carry.Owner
	local bm = S.BaseManager
	local current = bm:GetRecord(owner, carry.Slot)
	if not current or current.Uid ~= carry.Uid then
		carry.Delivering = false
		clearCarry(thief)
		alert(thief, { Kind = "Returned", Reason = "Gone", Text = "It vanished!" })
		return false
	end
	local record = bm:RemoveCreature(owner, carry.Slot)
	local saved = StealManager.SaveOwner(owner)
	if not saved then
		-- Could not persist the loss: put it back (never a dupe).
		bm:AddCreature(owner, record, carry.Slot)
		carry.Delivering = false
		clearCarry(thief)
		alert(thief, { Kind = "Returned", Reason = "SaveFailed", Text = "The North Pole servers sneezed. Try again!" })
		return false
	end
	clearCarry(thief)
	local newRecord = { Id = record.Id, Mut = record.Mut, Stolen = owner.UserId }
	local slot = bm:AddCreature(thief, newRecord)
	if not slot then
		-- Thief's base filled up meanwhile (slot was reserved, so only on
		-- odd edge cases): the creature goes back to the owner.
		bm:AddCreature(owner, record, carry.Slot)
		alert(thief, { Kind = "Returned", Reason = "Full", Text = "Your base is full!" })
		return false
	end
	task.spawn(function()
		S.DataManager:SaveNow(thief)
	end)
	local tData = S.DataManager:Get(thief)
	local oData = S.DataManager:Get(owner)
	local now = bm.Now()
	if tData then
		tData.Stats.Steals += 1
		tData.Snowflakes += Config.Steal.SnowflakesPerSteal
		S.DataManager:SetStat(thief, "Steals", tData.Stats.Steals)
	end
	if oData then
		oData.Stats.TimesStolen += 1
		table.insert(oData.StolenBy, 1, { UserId = thief.UserId, Name = thief.DisplayName, Creature = record.Id, Mut = record.Mut, At = now })
		while #oData.StolenBy > Config.Steal.StolenByHistory do
			table.remove(oData.StolenBy)
		end
	end
	shieldUntil[owner] = now + Config.Steal.VictimShield
	local name = string.upper(GameMath.DisplayName(record.Id, record.Mut))
	S.Callout(thief, "StealSuccess", { name })
	alert(thief, { Kind = "Delivered", Creature = record.Id, Mut = record.Mut, OwnerName = owner.DisplayName })
	if owner.Parent then
		alert(owner, { Kind = "Stolen", ThiefId = thief.UserId, ThiefName = thief.DisplayName, Creature = record.Id, Mut = record.Mut })
		bm:PushProfile(owner)
	end
	alertAll({ Kind = "Feed", Text = string.format("%s STOLE %s's %s!", thief.DisplayName, owner.DisplayName, GameMath.DisplayName(record.Id, record.Mut)), Big = GameMath.MutationMult(record.Mut) >= Config.MutationAnnounceMult })
	bm:PushProfile(thief)
	return true
end

--------------------------------------------------------------------------
-- Step: grabs finish, carries are policed (every 0.1 s)
--------------------------------------------------------------------------
function StealManager:Step()
	local now = self.Clock()
	for thief, g in pairs(grabs) do
		local owner = g.Owner
		local root = rootOf(thief)
		local index = owner.Parent and S.BaseManager:GetBaseIndex(owner)
		if not thief.Parent or not index or not root or isDead(thief) then
			endGrab(thief, "Grab interrupted")
		elseif S.BaseManager:LockedUntil(owner) > S.BaseManager.Now() then
			endGrab(thief, "The base locked!")
		else
			local sx, sz = GameMath.SlotWorld(index, g.Slot)
			if Util.FlatDistance(root.Position, Vector3.new(sx, 0, sz)) > Config.Steal.GrabRange + 2 then
				endGrab(thief, "You moved away")
			elseif now - g.StartedAt >= g.Duration then
				startCarry(thief, g)
			end
		end
	end
	for thief, carry in pairs(carries) do
		if not carry.Delivering then
			local root = rootOf(thief)
			if not thief.Parent then
				self:Return(thief, "ThiefLeft")
			elseif not carry.Owner.Parent then
				self:Return(thief, "OwnerLeft")
			elseif not root or isDead(thief) then
				self:Return(thief, "Died")
			elseif now - carry.StartedAt > Config.Steal.MaxCarrySeconds then
				self:Return(thief, "Timeout")
			else
				local pos = root.Position
				local moved = Util.FlatDistance(pos, carry.LastPos)
				local dt = now - carry.LastAt
				carry.LastPos, carry.LastAt = pos, now
				if not GameMath.CarryMoveOk(moved, dt) then
					carry.Strikes += 1
					carry.LastStrikeAt = now
					-- A big jump (3x the allowed distance) is a teleport at once.
					if not GameMath.CarryMoveOk(moved / 3, dt) then
						carry.Strikes = Config.Steal.MaxStrikes
					end
				end
				if carry.Strikes >= Config.Steal.MaxStrikes then
					self:Return(thief, "Teleport")
				else
					-- Laser fence: walking out of the owner's base while it's on.
					local ox, oz = GameMath.BaseCenter(carry.OwnerIndex)
					local inOwner = GameMath.InSquare(pos.X, pos.Z, ox, oz, Config.Map.BaseSize)
					if carry.WasInOwnerBase ~= false and not inOwner and S.BaseManager:LaserActive(carry.OwnerIndex) then
						self:Return(thief, "Lasers", carry.Owner)
					else
						carry.WasInOwnerBase = inOwner
						local home = S.BaseManager:GetBaseIndex(thief)
						local hx, hz = GameMath.BaseCenter(home or 0)
						local clean = now - (carry.LastStrikeAt or -math.huge) >= 1 -- no delivery right after a speed strike
						if clean and home and GameMath.InSquare(pos.X, pos.Z, hx, hz, Config.Map.BaseSize, Config.Steal.DeliverRadiusPad) then
							task.spawn(function()
								self:Deliver(thief)
							end)
						end
					end
				end
			end
		end
	end
end

--------------------------------------------------------------------------
-- Remotes
--------------------------------------------------------------------------
local function onStartSteal(thief: Player, ownerUserId: any, slot: any)
	if not RemoteGuard.UserId(ownerUserId) or not RemoteGuard.Int(slot, 1, Config.Base.MaxSlots) then
		return
	end
	local owner = Players:GetPlayerByUserId(ownerUserId)
	if owner then
		StealManager:TryStart(thief, owner, slot)
	end
end

function StealManager:TryTag(tagger: Player, carrier: Player): (boolean, string?)
	local root, croot = rootOf(tagger), rootOf(carrier)
	local now = self.Clock()
	if not root or not croot or isDead(tagger) then
		return false, "No character"
	end
	if not carries[carrier] and not grabs[carrier] then
		return false, "Not stealing"
	end
	local ok, reason = GameMath.CanTag({
		TaggerId = tagger.UserId,
		CarrierId = carrier.UserId,
		Distance = Util.FlatDistance(root.Position, croot.Position),
		TaggerCooldownUntil = tagCooldown[tagger] or 0,
		Now = now,
	})
	if not ok then
		return false, reason
	end
	tagCooldown[tagger] = now + Config.Steal.TagCooldown
	if grabs[carrier] then
		endGrab(carrier, tagger.DisplayName .. " stopped the grab!")
	else
		self:Return(carrier, "Tagged", tagger)
	end
	S.Notify(tagger, "TAGGED " .. carrier.DisplayName .. "!", "success", "Tagged")
	return true, nil
end

local function onTag(tagger: Player, carrierUserId: any)
	if not RemoteGuard.UserId(carrierUserId) then
		return
	end
	local carrier = Players:GetPlayerByUserId(carrierUserId)
	if carrier then
		StealManager:TryTag(tagger, carrier)
	end
end

local function onRevenge(victim: Player, thiefUserId: any)
	if not RemoteGuard.UserId(thiefUserId) then
		return
	end
	local data = S.DataManager:Get(victim)
	if not data then
		return
	end
	local listed = false
	for _, entry in ipairs(data.StolenBy) do
		if entry.UserId == thiefUserId then
			listed = true
			break
		end
	end
	local thief = Players:GetPlayerByUserId(thiefUserId)
	if not listed then
		S.Notify(victim, "They never stole from you", "error", "Error")
		return
	end
	if not thief or not S.BaseManager:GetBaseIndex(thief) then
		S.Notify(victim, "They're not in this server. Invite them back!", "info", "Click")
		return
	end
	revenge[victim] = { ThiefId = thiefUserId, Until = S.BaseManager.Now() + Config.Steal.RevengeSeconds }
	S.Notify(victim, "REVENGE on " .. thief.DisplayName .. "! Steal twice as fast from them", "steal", "GrabStart")
	S.Notify(thief, victim.DisplayName .. " wants REVENGE! Guard your base!", "steal", "Siren")
	S.BaseManager:PushProfile(victim)
end

-- Adds the Steal prompt to every creature placed on a slot.
local function onCreaturePlaced(owner: Player, slot: number, model: Model)
	local root = model.PrimaryPart
	if not root then
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "StealPrompt"
	prompt.ActionText = "Steal"
	local creatureId: any = model:GetAttribute("CreatureId") or model.Name
	local mutId: any = model:GetAttribute("Mutation")
	prompt.ObjectText = GameMath.DisplayName(creatureId, mutId)
	prompt.HoldDuration = 0 -- the server times the grab, not the client
	prompt.MaxActivationDistance = Config.Steal.GrabRange
	prompt.RequiresLineOfSight = false
	prompt.KeyboardKeyCode = Enum.KeyCode.F
	prompt:SetAttribute("OwnerId", owner.UserId)
	prompt:SetAttribute("Slot", slot)
	prompt.Parent = root
	RemoteGuard.Prompt(prompt, "PromptSteal", function(thief)
		if owner.Parent then
			StealManager:TryStart(thief, owner, slot)
		end
	end)
end

function StealManager:Init(services)
	S = services
	RemoteGuard.On("StartSteal", onStartSteal)
	RemoteGuard.On("Tag", onTag)
	RemoteGuard.On("Revenge", onRevenge)
	S.BaseManager.CreaturePlaced:Connect(onCreaturePlaced)
end

function StealManager:Start()
	S.Safe.Loop("StealManager", "Server/StealManager.luau", 0.1, function()
		self:Step()
	end)
end

function StealManager:CharacterAdded(player: Player)
	-- A respawned thief lost their carry (died); the Step loop returns it.
	if carries[player] then
		self:Return(player, "Died")
	end
	if grabs[player] then
		endGrab(player, "Respawned")
	end
end

function StealManager:PlayerRemoving(player: Player)
	-- Leaving while carrying / grabbing: the creature goes home.
	if carries[player] then
		self:Return(player, "ThiefLeft")
	end
	endGrab(player, nil)
	-- The owner leaving: every carry/grab from their base is cancelled.
	for thief, carry in pairs(carries) do
		if carry.Owner == player and not carry.Delivering then
			clearCarry(thief)
			alert(thief, { Kind = "Returned", Reason = "OwnerLeft", Text = "The owner left." })
		end
	end
	for thief, g in pairs(grabs) do
		if g.Owner == player then
			endGrab(thief, "The owner left.")
		end
	end
	busy[player] = nil
	thiefCooldown[player] = nil
	tagCooldown[player] = nil
	shieldUntil[player] = nil
	revenge[player] = nil
end

return StealManager
