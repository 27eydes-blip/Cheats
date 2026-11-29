--[[
	StealRules  (ModuleScript)
	Location: ReplicatedStorage > Shared > StealRules

	The whole steal as PURE rules, so every exploit case can be tested
	without Roblox (ServerScriptService > Tests > TestHarness):

		CanStart(ctx)            may this thief start grabbing this creature?
		NewRegistry()            one steal per thief, one thief per creature
		NewSession / Step        grab -> door hold -> carry -> tagged / delivered
		NewTracker / Track       anti-teleport movement budget
		Transfer                 moves the creature between two save tables
		                         (remove first, then add: never duplicated)

	Server/StealManager feeds these with positions it reads ON THE SERVER.
	Nothing here trusts a value sent by a client.
]]

local Config = require(script.Parent:WaitForChild("Config", 20))

local StealRules = {}

-- What the player is told for each refusal / ending.
StealRules.Text = {
	OwnBase = "That's your own creature!",
	NoBase = "You need a base first.",
	NoSlot = "Your base is full. Sell a creature or buy more slots.",
	Carrying = "You're already carrying one!",
	Busy = "Someone else is already stealing that one.",
	Gone = "That creature isn't there anymore.",
	Locked = "This base is locked!",
	Shielded = "This base was just robbed. Give them a moment.",
	Newbie = "New players are protected for their first few minutes.",
	Cooldown = "Catch your breath first...",
	TooFar = "Get closer!",
	Moving = "Stand still for a second first.",
	MovedAway = "You moved away. Steal cancelled.",
	ThiefGone = "The thief vanished. Your creature is safe.",
	OwnerLeft = "The owner left. Steal cancelled.",
	Timeout = "Too slow! The creature ran home.",
	Teleport = "Nice try. The creature went home.",
	Tagged = "TAGGED! The creature ran home.",
	KrampusTagged = "KRAMPUS GOT YOU! The creature ran home.",
}

--------------------------------------------------------------------------
-- Start check
--------------------------------------------------------------------------
-- ctx = {
--   Now, ThiefId, OwnerId, Distance (thief to creature, studs),
--   CreatureExists, CreatureBusy, ThiefBusy, ThiefHasBase, ThiefHasFreeSlot,
--   LockedUntil, ShieldUntil, OwnerNewbie, CooldownUntil, MovedOk,
-- }
-- Returns ok, reasonCode.
function StealRules.CanStart(ctx: any): (boolean, string?)
	if ctx.ThiefId == ctx.OwnerId then
		return false, "OwnBase"
	end
	if not ctx.ThiefHasBase then
		return false, "NoBase"
	end
	if ctx.ThiefBusy then
		return false, "Carrying"
	end
	if not ctx.CreatureExists then
		return false, "Gone"
	end
	if ctx.CreatureBusy then
		return false, "Busy"
	end
	if (ctx.CooldownUntil or 0) > ctx.Now then
		return false, "Cooldown"
	end
	if ctx.OwnerNewbie then
		return false, "Newbie"
	end
	if (ctx.LockedUntil or 0) > ctx.Now then
		return false, "Locked"
	end
	if (ctx.ShieldUntil or 0) > ctx.Now then
		return false, "Shielded"
	end
	if type(ctx.Distance) ~= "number" or ctx.Distance ~= ctx.Distance or ctx.Distance > Config.Steal.GrabRange then
		return false, "TooFar"
	end
	if ctx.MovedOk == false then
		return false, "Moving"
	end
	if not ctx.ThiefHasFreeSlot then
		return false, "NoSlot"
	end
	return true, nil
end

-- A new player can't be robbed until they have played NewbieShield seconds
-- or have stolen something themselves.
function StealRules.IsNewbie(playSeconds: number, stealsDone: number): boolean
	return playSeconds < Config.Steal.NewbieShield and stealsDone <= 0
end

--------------------------------------------------------------------------
-- Registry: one steal per thief, one thief per creature (no double steals)
--------------------------------------------------------------------------
function StealRules.NewRegistry()
	return { ByThief = {}, ByUid = {} }
end

function StealRules.Claim(registry: any, thiefId: number, uid: string): boolean
	if registry.ByThief[thiefId] ~= nil or registry.ByUid[uid] ~= nil then
		return false
	end
	registry.ByThief[thiefId] = uid
	registry.ByUid[uid] = thiefId
	return true
end

function StealRules.Release(registry: any, thiefId: number)
	local uid = registry.ByThief[thiefId]
	if uid ~= nil then
		registry.ByThief[thiefId] = nil
		if registry.ByUid[uid] == thiefId then
			registry.ByUid[uid] = nil
		end
	end
end

function StealRules.IsBusy(registry: any, uid: string): boolean
	return registry.ByUid[uid] ~= nil
end

--------------------------------------------------------------------------
-- Movement tracker (anti-teleport). The budget refills at
-- speed x SpeedSlack studs per second and holds a small burst for lag.
--------------------------------------------------------------------------
function StealRules.NewTracker(x: number, z: number, now: number)
	return { X = x, Z = z, T = now, Budget = Config.Steal.BurstStuds, Strikes = 0 }
end

-- Returns "ok", "strike" (a little too fast: rubber-banding, counted) or
-- "teleport" (far beyond anything walking can do).
function StealRules.Track(tracker: any, x: number, z: number, now: number, walkSpeed: number): string
	local steal = Config.Steal
	if x ~= x or z ~= z then
		return "teleport"
	end
	local dt = math.clamp(now - tracker.T, 0, 1)
	local budget = math.min(steal.BurstStuds, tracker.Budget) + walkSpeed * steal.SpeedSlack * dt
	local dx, dz = x - tracker.X, z - tracker.Z
	local moved = math.sqrt(dx * dx + dz * dz)
	tracker.X, tracker.Z, tracker.T = x, z, now
	if moved <= budget then
		tracker.Budget = budget - moved
		return "ok"
	end
	tracker.Budget = 0
	if moved > budget + steal.BurstStuds then
		return "teleport"
	end
	tracker.Strikes += 1
	if tracker.Strikes >= steal.MaxStrikes then
		return "teleport"
	end
	return "strike"
end

--------------------------------------------------------------------------
-- Steal session state machine
--------------------------------------------------------------------------
-- info = { ThiefId, OwnerId, Uid, Now, GrabSeconds, HoldSeconds, X, Z }
function StealRules.NewSession(info: any)
	return {
		ThiefId = info.ThiefId,
		OwnerId = info.OwnerId,
		Uid = info.Uid,
		Phase = "Grab", -- "Grab" -> "Hold" -> "Carry" -> "Done"
		StartedAt = info.Now,
		GrabUntil = info.Now + info.GrabSeconds,
		HoldSeconds = info.HoldSeconds or 0,
		HoldUntil = 0,
		CarryStartedAt = 0,
		GrabX = info.X,
		GrabZ = info.Z,
		Tracker = StealRules.NewTracker(info.X, info.Z, info.Now),
	}
end

-- The walk speed the thief should have in this phase.
function StealRules.ThiefWalkSpeed(session: any): number
	if session.Phase == "Hold" then
		return 0
	elseif session.Phase == "Carry" then
		return Config.Steal.CarryWalkSpeed
	end
	return Config.Steal.NormalWalkSpeed
end

-- input = {
--   Now, X, Z (thief position, read on the server), ThiefAlive, OwnerPresent,
--   CreatureDistance, BaseLocked, OwnerDistance?, KrampusDistance?,
--   InHome (thief is inside their own base), HasFreeSlot,
-- }
-- Returns nil while nothing happens, or an event:
--   "Grabbed", "Released" (door hold over), "Delivered",
--   or an ending reason: "ThiefGone", "OwnerLeft", "Locked", "MovedAway",
--   "Tagged", "KrampusTagged", "Timeout", "Teleport", "NoSlot".
function StealRules.Step(session: any, input: any): string?
	local steal = Config.Steal
	if session.Phase == "Done" then
		return nil
	end
	local function finish(reason: string): string
		session.Phase = "Done"
		session.EndReason = reason
		return reason
	end
	if not input.ThiefAlive then
		return finish("ThiefGone")
	end
	if not input.OwnerPresent then
		return finish("OwnerLeft")
	end

	if session.Phase == "Grab" then
		if input.BaseLocked then
			return finish("Locked")
		end
		if type(input.CreatureDistance) ~= "number" or input.CreatureDistance > steal.GrabRange then
			return finish("MovedAway")
		end
		if input.Now >= session.GrabUntil then
			session.CarryStartedAt = input.Now
			session.GrabX, session.GrabZ = input.X, input.Z
			session.Tracker = StealRules.NewTracker(input.X, input.Z, input.Now)
			if session.HoldSeconds > 0 then
				session.Phase = "Hold"
				session.HoldUntil = input.Now + session.HoldSeconds
			else
				session.Phase = "Carry"
			end
			return "Grabbed"
		end
		return nil
	end

	-- Hold + Carry: the creature is in the thief's arms.
	local speed = session.Phase == "Hold" and 0 or steal.CarryWalkSpeed
	local moved = StealRules.Track(session.Tracker, input.X, input.Z, input.Now, speed)
	if moved == "teleport" then
		return finish("Teleport")
	end
	if input.OwnerDistance and input.OwnerDistance <= steal.TagRange then
		return finish("Tagged")
	end
	if input.KrampusDistance and input.KrampusDistance <= Config.Night.Krampus.TagRange then
		return finish("KrampusTagged")
	end
	if input.Now - session.CarryStartedAt > steal.MaxCarrySeconds then
		return finish("Timeout")
	end
	if session.Phase == "Hold" then
		if input.Now >= session.HoldUntil then
			session.Phase = "Carry"
			return "Released"
		end
		return nil
	end
	if input.InHome and moved == "ok" then
		-- Second line of defence: nobody gets home faster than walking allows.
		local dx, dz = input.X - session.GrabX, input.Z - session.GrabZ
		local distance = math.sqrt(dx * dx + dz * dz)
		local fastest = (distance - steal.BurstStuds) / (steal.CarryWalkSpeed * steal.SpeedSlack) + session.HoldSeconds
		if input.Now - session.CarryStartedAt < fastest then
			return finish("Teleport")
		end
		if not input.HasFreeSlot then
			return finish("NoSlot")
		end
		session.Phase = "Done"
		session.EndReason = "Delivered"
		return "Delivered"
	end
	return nil
end

--------------------------------------------------------------------------
-- Transfer: the ONLY place a creature changes owner. Runs without yielding.
-- Removes the record from the owner first, then adds it to the thief, so a
-- crash or error can lose a creature but can never duplicate one.
--------------------------------------------------------------------------
-- Returns ok, record | reasonCode.
function StealRules.Transfer(ownerCreatures: { any }, thiefCreatures: { any }, uid: string, freeSlot: number?): (boolean, any)
	if ownerCreatures == thiefCreatures then
		return false, "OwnBase"
	end
	if not freeSlot then
		return false, "NoSlot"
	end
	for _, record in ipairs(thiefCreatures) do
		if record.Uid == uid then
			return false, "Gone" -- the thief already has this uid: refuse (dupe attempt)
		end
		if record.Slot == freeSlot then
			return false, "NoSlot"
		end
	end
	local found = nil
	for index, record in ipairs(ownerCreatures) do
		if record.Uid == uid then
			found = table.remove(ownerCreatures, index)
			break
		end
	end
	if not found then
		return false, "Gone"
	end
	found.Slot = freeSlot
	table.insert(thiefCreatures, found)
	return true, found
end

return StealRules
