--[[
	UnitAI  (ModuleScript)
	Location: ServerScriptService > Server > UnitAI

	The brain for every unit, run 5 times a second by UnitManager in ONE
	loop (no script per unit = much less lag):

		1. Look for the nearest enemy unit within aggro range.
		2. In attack range  -> stop, face it, attack when the cooldown is ready.
		   Out of range     -> walk towards it.
		3. No enemy         -> keep following the plot's waypoints to the
		                       Frozen Star Plaza, then hold a spot inside it.

	Special abilities:
		Ranged (Gingerbread Archer)   fires a dart, damage lands when it arrives.
		ChargeMultiplier (Rider)      first hit after marching is multiplied.
		SplashRadius (Krampus)        nearby enemies take part of the damage.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local UnitAI = {}

local S
local plazaCenter = Vector3.zero
local plazaRadius = 40

function UnitAI.Init(services)
	S = services
	plazaCenter = S.CaptureZone:GetCenter()
	plazaRadius = S.CaptureZone:GetRadius()
end

-- Index of the waypoint to resume from after a fight pulled the unit off course.
local function resumeIndex(unit): number
	local waypoints = unit.Waypoints
	local bestIndex, bestDistance = unit.WaypointIndex, math.huge
	for i, point in ipairs(waypoints) do
		local d = Util.FlatDistance(unit.Pos, point)
		if d < bestDistance then
			bestIndex, bestDistance = i, d
		end
	end
	if bestDistance < 15 then
		return bestIndex + 1
	end
	return bestIndex
end

-- Walk the route to the plaza, then wander between spots inside it.
function UnitAI.March(unit, now: number)
	local pos = unit.Pos
	if not unit.InPlaza then
		if Util.FlatDistance(pos, plazaCenter) < plazaRadius * 0.8 then
			unit.InPlaza = true
		else
			local waypoints = unit.Waypoints
			local target = waypoints[unit.WaypointIndex]
			-- Compare against the jittered point the unit is actually walking to.
			while target and Util.FlatDistance(pos, target + unit.Jitter) < Config.Units.WaypointReach do
				unit.WaypointIndex += 1
				target = waypoints[unit.WaypointIndex]
			end
			if target then
				unit.Humanoid:MoveTo(target + unit.Jitter)
			else
				unit.InPlaza = true
			end
		end
	end

	if unit.InPlaza then
		if not unit.HoldPoint or now >= unit.NextHoldChange then
			local angle = math.random() * math.pi * 2
			local radius = plazaRadius * Util.RandomRange(0.45, 0.85)
			unit.HoldPoint = plazaCenter + Vector3.new(math.cos(angle) * radius, 0, math.sin(angle) * radius)
			unit.NextHoldChange = now + Util.RandomRange(6, 12)
		end
		if Util.FlatDistance(pos, unit.HoldPoint) > 2 then
			unit.Humanoid:MoveTo(unit.HoldPoint)
		end
	end
end

-- Nudges units that have not moved for a while (e.g. caught on scenery).
function UnitAI.CheckStuck(unit, now: number)
	if unit.Fighting or unit.InPlaza or not unit.LastMovePos then
		unit.LastMovePos = unit.Pos
		unit.LastMoveCheck = now
		return
	end
	if now - unit.LastMoveCheck >= Config.Units.StuckSeconds then
		if (unit.Pos - unit.LastMovePos).Magnitude < 2 then
			unit.WaypointIndex += 1
			local nextPoint = unit.Waypoints[unit.WaypointIndex]
			if nextPoint then
				local flat = Vector3.new(nextPoint.X, unit.Pos.Y, nextPoint.Z) - unit.Pos
				if flat.Magnitude > 0.1 then
					unit.Root.CFrame = unit.Root.CFrame + flat.Unit * 3
				end
			end
		end
		unit.LastMovePos = unit.Pos
		unit.LastMoveCheck = now
	end
end

function UnitAI.Attack(manager, unit, target, now: number)
	local stats = unit.Stats
	unit.NextAttack = now + stats.AttackCooldown * Util.RandomRange(0.9, 1.1)

	-- Counters + charge come from GameMath so the tests check the same numbers.
	local charged = stats.ChargeMultiplier ~= nil and unit.Charged
	local damage = GameMath.Damage(unit.Type, target.Type, charged)
	if charged then
		unit.Charged = false
		manager:QueueEffect("Charge", target.Pos)
	end

	if stats.Ranged then
		local from = unit.Pos + Vector3.new(0, 1.5, 0)
		local to = target.Pos + Vector3.new(0, 1, 0)
		local travel = (to - from).Magnitude / stats.ProjectileSpeed
		manager:QueueEffect("Dart", from, to, travel)
		task.delay(travel, function()
			if target.Alive and target.Root.Parent then
				manager:Damage(target, damage, unit)
				manager:QueueEffect("Hit", target.Root.Position, unit.Color, math.floor(damage))
			end
		end)
		return
	end

	manager:Damage(target, damage, unit)
	manager:QueueEffect("Hit", target.Pos, unit.Color, math.floor(damage))

	if stats.SplashRadius then
		local multiplier = stats.SplashMultiplier or 0.5
		for _, other in ipairs(manager.Units) do
			if other ~= target and other.Alive and other.OwnerId ~= unit.OwnerId and other.Pos then
				if (other.Pos - target.Pos).Magnitude <= stats.SplashRadius then
					local splash = GameMath.Damage(unit.Type, other.Type, false) * multiplier
					manager:Damage(other, splash, unit)
					manager:QueueEffect("Hit", other.Pos, unit.Color, math.floor(splash))
				end
			end
		end
		manager:QueueEffect("Slam", target.Pos)
	end
end

-- One AI tick for every unit.
function UnitAI.Step(manager, now: number)
	local units = manager.Units
	local count = #units

	-- Cache positions once per tick.
	for i = 1, count do
		local unit = units[i]
		if unit.Alive then
			unit.Pos = unit.Root.Position
		end
	end

	for i = 1, count do
		local unit = units[i]
		if unit.Alive then
			if unit.Pos.Y < -40 then
				manager:Kill(unit, nil) -- fell off the world
			else
				local stats = unit.Stats
				local aggro = math.max(Config.Units.AggroRange, stats.AttackRange + 4)

				-- Nearest enemy (squared distances: no square root per pair).
				local best, bestSq = nil, aggro * aggro
				local px, py, pz = unit.Pos.X, unit.Pos.Y, unit.Pos.Z
				for j = 1, count do
					local other = units[j]
					if other.Alive and other.OwnerId ~= unit.OwnerId then
						local o = other.Pos
						local dx, dy, dz = o.X - px, o.Y - py, o.Z - pz
						local dSq = dx * dx + dy * dy + dz * dz
						if dSq < bestSq then
							best, bestSq = other, dSq
						end
					end
				end
				local bestDistance = math.sqrt(bestSq)

				if best then
					unit.Fighting = true
					if bestDistance <= stats.AttackRange then
						unit.Humanoid:MoveTo(unit.Pos)
						local lookAt = Vector3.new(best.Pos.X, unit.Pos.Y, best.Pos.Z)
						local toTarget = lookAt - unit.Pos
						if toTarget.Magnitude > 0.1 and unit.Root.CFrame.LookVector:Dot(toTarget.Unit) < 0.94 then
							unit.Root.CFrame = CFrame.lookAt(unit.Pos, lookAt)
						end
						if now >= unit.NextAttack then
							UnitAI.Attack(manager, unit, best, now)
						end
					else
						unit.Humanoid:MoveTo(best.Pos)
					end
				else
					if unit.Fighting then
						unit.Fighting = false
						if not unit.InPlaza then
							unit.WaypointIndex = resumeIndex(unit)
						end
					end
					unit.Charged = true
					UnitAI.March(unit, now)
				end

				UnitAI.CheckStuck(unit, now)
			end
		end
	end
end

return UnitAI
