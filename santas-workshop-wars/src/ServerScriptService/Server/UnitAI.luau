--[[
	UnitAI  (ModuleScript)
	Location: ServerScriptService > Server > UnitAI

	The brain for every unit, run ~10 times a second by UnitManager in ONE
	loop (no script per unit):

		1. Find the nearest enemy within aggro range (spatial grid lookup:
		   only the 3x3 grid cells around the unit are checked, not every
		   unit on the map, so 150 units stay cheap).
		2. In attack range  -> stop, face it, attack when the cooldown is ready.
		   Out of range     -> walk towards it.
		3. No enemy         -> follow the plot's waypoints to the Frozen Star
		                       Plaza, then hold a spot inside it.

	MoveTo is only re-issued when the destination really changes (or every
	few seconds), which avoids network spam and the "jitter / spin" you get
	from re-targeting a humanoid every tick.

	Special abilities:
		Ranged (Archer, Ice Witch)    fires a dart / ice bolt, damage lands when it arrives.
		SlowOnHit (Ice Witch)         the bolt slows the target (Config.Units.Slow:
		                              no stacking, immunity afterwards).
		ChargeMultiplier (Rider)      first hit after marching is multiplied.
		SplashRadius (Krampus)        nearby enemies take part of the damage.
		JawClack (Nutcracker)         tells clients to clack the jaw on each attack.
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

-- Grid cells must be at least as big as the largest search radius.
local CELL = math.max(Config.Units.AggroRange, 28)
local grid: { [number]: { any } } = {}

-- Counters for profiling (read by the benchmark tool / debug overlay).
UnitAI.Stats = { Ticks = 0, PairChecks = 0, MoveToCalls = 0 }

function UnitAI.Init(services)
	S = services
	plazaCenter = S.CaptureZone:GetCenter()
	plazaRadius = S.CaptureZone:GetRadius()
end

-- For tests/benchmarks: set the plaza without a CaptureZone.
function UnitAI.SetPlaza(center: Vector3, radius: number)
	plazaCenter = center
	plazaRadius = radius
end

local function cellKey(cx: number, cz: number): number
	return cx * 100003 + cz
end

local function buildGrid(units)
	table.clear(grid)
	for _, unit in ipairs(units) do
		if unit.Alive then
			local cx, cz = unit.Pos.X // CELL, unit.Pos.Z // CELL
			unit.CellX, unit.CellZ = cx, cz
			local key = cellKey(cx, cz)
			local bucket = grid[key]
			if bucket then
				table.insert(bucket, unit)
			else
				grid[key] = { unit }
			end
		end
	end
end

-- Calls fn(other, distanceSquared) for every living enemy within `radius`.
local function forEachEnemyNear(unit, center: Vector3, radius: number, fn)
	local r2 = radius * radius
	local cx, cz = center.X // CELL, center.Z // CELL
	local span = math.ceil(radius / CELL)
	local px, pz = center.X, center.Z
	local checks = 0
	for dx = -span, span do
		for dz = -span, span do
			local bucket = grid[cellKey(cx + dx, cz + dz)]
			if bucket then
				for _, other in ipairs(bucket) do
					if other.Alive and other.OwnerId ~= unit.OwnerId then
						checks += 1
						-- Flat (ground-plane) distance: root centres sit at different heights
						-- (an elf's is 2 studs up, the Frost Giant's 7), so a 3D distance would
						-- keep short-range units from ever reaching a tall target.
						local o = other.Pos
						local ox, oz = o.X - px, o.Z - pz
						local dSq = ox * ox + oz * oz
						if dSq <= r2 then
							fn(other, dSq)
						end
					end
				end
			end
		end
	end
	UnitAI.Stats.PairChecks += checks
end

-- MoveTo only when the destination changed (> 1.5 studs) or every 3 s
-- (Humanoid.MoveTo gives up by itself after 8 s).
local function moveTo(unit, point: Vector3, now: number)
	local last = unit.MoveTarget
	if last and (last - point).Magnitude < 1.5 and now - (unit.MoveIssued or 0) < 3 then
		return
	end
	unit.MoveTarget = point
	unit.MoveIssued = now
	UnitAI.Stats.MoveToCalls += 1
	unit.Humanoid:MoveTo(point)
end

-- Walk speed = base * environment (blizzard, set by UnitManager) * slow.
function UnitAI.ApplySpeed(unit, now: number)
	local speed = unit.Stats.WalkSpeed * (unit.EnvSpeed or 1) * GameMath.SlowMultiplier(unit.SlowUntil, now)
	if unit.Humanoid and unit.Humanoid.WalkSpeed ~= speed then
		unit.Humanoid.WalkSpeed = speed
	end
	unit.Speed = speed
end

-- Ice Witch slow. Returns true when it was applied (never stacks or refreshes).
function UnitAI.TrySlow(unit, now: number): boolean
	local applied, slowUntil, immuneUntil = GameMath.TrySlow(unit.SlowUntil, unit.SlowImmuneUntil, now)
	if applied then
		unit.SlowUntil, unit.SlowImmuneUntil = slowUntil, immuneUntil
		UnitAI.ApplySpeed(unit, now)
	end
	return applied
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
				moveTo(unit, target + unit.Jitter, now)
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
			unit.NextHoldChange = now + Util.RandomRange(8, 14)
		end
		if Util.FlatDistance(pos, unit.HoldPoint) > 2.5 then
			moveTo(unit, unit.HoldPoint, now)
		end
	end
end

-- Units that haven't moved for StuckSeconds while marching get unstuck:
-- skip to the next waypoint and hop 4 studs towards it.
function UnitAI.CheckStuck(unit, now: number)
	if unit.Fighting or not unit.LastMovePos then
		unit.LastMovePos = unit.Pos
		unit.LastMoveCheck = now
		return
	end
	if now - unit.LastMoveCheck >= Config.Units.StuckSeconds then
		local moved = Util.FlatDistance(unit.Pos, unit.LastMovePos)
		local wantsToMove = unit.MoveTarget and Util.FlatDistance(unit.Pos, unit.MoveTarget) > 3
		if moved < 2 and wantsToMove then
			local destination = unit.MoveTarget
			if not unit.InPlaza then
				unit.WaypointIndex += 1
				destination = unit.Waypoints[unit.WaypointIndex] or destination
			else
				unit.HoldPoint = nil -- pick a new spot in the plaza
			end
			local flat = Vector3.new(destination.X, unit.Pos.Y, destination.Z) - unit.Pos
			if flat.Magnitude > 0.1 then
				unit.Root.CFrame = CFrame.lookAt(unit.Pos, unit.Pos + flat.Unit) + flat.Unit * 4
			end
			unit.MoveTarget = nil -- force a fresh MoveTo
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
	local damage = GameMath.Damage(unit.Type, target.Type, charged, stats) * (unit.DamageScale or 1)
	if charged then
		unit.Charged = false
		manager:QueueEffect("Charge", target.Pos)
	end

	if stats.Ranged then
		local from = unit.Pos + Vector3.new(0, 1.5, 0)
		local to = target.Pos + Vector3.new(0, 1, 0)
		local travel = (to - from).Magnitude / stats.ProjectileSpeed
		local targetId = target.Id
		local slows = stats.SlowOnHit == true
		if slows then
			manager:QueueEffect("IceBolt", from + Vector3.new(0, 1.5, 0), to, travel)
		else
			manager:QueueEffect("Dart", from, to, travel)
		end
		task.delay(travel, function()
			-- The target may have died (and its model been recycled) meanwhile.
			if target.Alive and target.Id == targetId then
				manager:Damage(target, damage, unit)
				manager:QueueEffect("Hit", target.Pos, unit.Color, math.floor(damage))
				if slows and target.Alive then
					local slowed = UnitAI.TrySlow(target, now + travel)
					manager:QueueEffect("IceHit", target.Pos, slowed)
				end
			end
		end)
		return
	end

	if stats.JawClack and unit.Model then
		manager:QueueEffect("Clack", unit.Model)
	end
	manager:Damage(target, damage, unit)
	manager:QueueEffect("Hit", target.Pos, unit.Color, math.floor(damage))

	if stats.SplashRadius then
		local multiplier = stats.SplashMultiplier or 0.5
		forEachEnemyNear(unit, target.Pos, stats.SplashRadius, function(other)
			if other ~= target then
				local splash = GameMath.Damage(unit.Type, other.Type, false, stats) * multiplier * (unit.DamageScale or 1)
				manager:Damage(other, splash, unit)
				manager:QueueEffect("Hit", other.Pos, unit.Color, math.floor(splash))
			end
		end)
		manager:QueueEffect("Slam", target.Pos)
	end
end

-- One AI tick for every unit.
function UnitAI.Step(manager, now: number)
	local units = manager.Units
	UnitAI.Stats.Ticks += 1

	-- Cache positions once per tick, then bucket units into the grid.
	for _, unit in ipairs(units) do
		if unit.Alive then
			unit.Pos = unit.Root.Position
		end
	end
	buildGrid(units)

	for _, unit in ipairs(units) do
		if unit.Alive then
			if unit.Pos.Y < Config.Map.GroundY - 40 or unit.Model.Parent == nil then
				manager:Kill(unit, nil) -- fell off the world / model removed
			else
				local stats = unit.Stats
				local aggro = math.max(Config.Units.AggroRange, stats.AttackRange + 4)
				-- Slow wore off: back to full speed.
				if unit.SlowUntil and now >= unit.SlowUntil and unit.Speed and unit.Speed < stats.WalkSpeed * (unit.EnvSpeed or 1) then
					UnitAI.ApplySpeed(unit, now)
				end

				-- Nearest enemy from the grid.
				local best, bestSq = nil, math.huge
				forEachEnemyNear(unit, unit.Pos, aggro, function(other, dSq)
					if dSq < bestSq then
						best, bestSq = other, dSq
					end
				end)

				if best then
					unit.Fighting = true
					local bestDistance = math.sqrt(bestSq)
					if bestDistance <= stats.AttackRange then
						moveTo(unit, unit.Pos, now) -- stop (issued once, not every tick)
						local lookAt = Vector3.new(best.Pos.X, unit.Pos.Y, best.Pos.Z)
						local toTarget = lookAt - unit.Pos
						if toTarget.Magnitude > 0.5 and unit.Root.CFrame.LookVector:Dot(toTarget.Unit) < 0.9 then
							unit.Root.CFrame = CFrame.lookAt(unit.Pos, lookAt)
						end
						if now >= unit.NextAttack then
							UnitAI.Attack(manager, unit, best, now)
						end
					else
						moveTo(unit, best.Pos, now)
					end
				else
					if unit.Fighting then
						unit.Fighting = false
						unit.MoveTarget = nil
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
