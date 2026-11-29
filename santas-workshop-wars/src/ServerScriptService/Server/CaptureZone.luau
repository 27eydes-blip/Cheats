--[[
	CaptureZone  (ModuleScript)
	Location: ServerScriptService > Server > CaptureZone

	King of the Hill for the Frozen Star Plaza.
	Every second during a round:
	  * count each player's living units inside the plaza circle,
	  * the player with the MOST units controls it (ties / empty = nobody),
	  * the controller earns Config.Capture.PointsPerSecond points,
	  * the tree star and the plaza ring glow in the controller's color,
	  * everyone gets a ZoneUpdate with the capture bar + leaderboard data.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))
local GameMath = require(Shared:WaitForChild("GameMath"))

local CaptureZone = {}

local S
local center = Vector3.zero
local radius = Config.Map.PlazaRadius
local starParts: { BasePart } = {}
local starLights: { Light } = {}
local ringParts: { BasePart } = {}
local controllerId = 0

function CaptureZone:GetCenter(): Vector3
	return center
end

function CaptureZone:GetRadius(): number
	return radius
end

function CaptureZone:GetControllerId(): number
	return controllerId
end

-- Smoothly recolors the star, its lights and the plaza ring.
local function paint(color: Color3)
	local info = TweenInfo.new(0.8, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	for _, p in ipairs(starParts) do
		TweenService:Create(p, info, { Color = color }):Play()
	end
	for _, light in ipairs(starLights) do
		TweenService:Create(light, info, { Color = color }):Play()
	end
	for _, p in ipairs(ringParts) do
		TweenService:Create(p, info, { Color = color }):Play()
	end
end

local function playerById(userId: number): Player?
	if userId == 0 then
		return nil
	end
	return Players:GetPlayerByUserId(userId)
end

function CaptureZone:Reset()
	controllerId = 0
	Remotes.GameState():SetAttribute("ControllerId", 0)
	paint(Config.NeutralStarColor)
end

-- Builds the table sent to every client each second.
local function buildState(counts: { [number]: number }, contested: boolean)
	local countList = {}
	for userId, count in pairs(counts) do
		local player = playerById(userId)
		if player then
			table.insert(countList, {
				UserId = userId,
				Name = player.DisplayName,
				Count = count,
				Color = S.PlotManager:GetPlayerColor(player),
			})
		end
	end
	table.sort(countList, function(a, b)
		return a.Count > b.Count
	end)

	local controller = playerById(controllerId)
	return {
		ControllerId = controllerId,
		ControllerName = (controller and controller.DisplayName) or "",
		ControllerColor = (controller and S.PlotManager:GetPlayerColor(controller)) or Config.NeutralStarColor,
		Contested = contested,
		Counts = countList,
		Leaderboard = S.RoundManager:GetLeaderboard(),
	}
end

function CaptureZone:Tick()
	local counts: { [number]: number } = {}
	for _, unit in ipairs(S.UnitManager.Units) do
		if unit.Alive and Util.FlatDistance(unit.Root.Position, center) <= radius then
			counts[unit.OwnerId] = (counts[unit.OwnerId] or 0) + 1
		end
	end

	local newController, contested, tie = GameMath.ComputeController(counts)

	if newController ~= controllerId then
		controllerId = newController
		Remotes.GameState():SetAttribute("ControllerId", controllerId)
		local player = playerById(controllerId)
		if player then
			local color = S.PlotManager:GetPlayerColor(player)
			paint(color)
			S.NotifyAll("Merry Capture!", "⭐ " .. player.DisplayName .. " controls the Frozen Star Plaza!", "capture", "CaptureChime", color)
		else
			paint(Config.NeutralStarColor)
			if tie then
				S.NotifyAll("Snowball Fight!", "The plaza is contested! ❄", "info")
			end
		end
	end

	local controller = playerById(controllerId)
	if controller then
		-- CapturePoints is per SECOND; one tick lasts TickSeconds.
		S.RoundManager:AddPoints(controller, GameMath.CapturePoints() * Config.Capture.TickSeconds)
		if S.QuestManager then
			S.QuestManager:Progress(controller, "HoldPlaza", Config.Capture.TickSeconds)
		end
	end

	Remotes.Event("ZoneUpdate"):FireAllClients(buildState(counts, contested))
end

-- Sends the current scoreboard without counting (used between rounds).
function CaptureZone:Broadcast()
	Remotes.Event("ZoneUpdate"):FireAllClients(buildState({}, false))
end

function CaptureZone:Init(services)
	S = services
	local map: Instance? = S.MapBuilder.Map or game:GetService("Workspace"):FindFirstChild("Map")
	if not map then
		warn("[CaptureZone] Workspace.Map not found; using the map center and no star/ring colors.")
		return
	end
	local plaza = map:FindFirstChild("FrozenStarPlaza")
	if plaza and plaza:IsA("BasePart") then
		center = Vector3.new(plaza.Position.X, Config.Map.GroundY, plaza.Position.Z)
		radius = plaza:GetAttribute("Radius") or math.max(plaza.Size.Y, plaza.Size.Z) / 2
	else
		warn("[CaptureZone] Map.FrozenStarPlaza not found; using the map center.")
	end

	local tree = map:FindFirstChild("CenterTree")
	local star = tree and tree:FindFirstChild("TreeStar", true)
	if star then
		local list = { star }
		for _, d in ipairs(star:GetDescendants()) do
			table.insert(list, d)
		end
		for _, d in ipairs(list) do
			if d:IsA("BasePart") then
				table.insert(starParts, d)
			elseif d:IsA("Light") then
				table.insert(starLights, d)
			elseif d:IsA("ParticleEmitter") then
				d.Color = ColorSequence.new(Config.NeutralStarColor)
			end
		end
	end
	local ring = map:FindFirstChild("ZoneRing")
	if ring then
		for _, d in ipairs(ring:GetDescendants()) do
			if d:IsA("BasePart") then
				table.insert(ringParts, d)
			end
		end
	end
end

function CaptureZone:Start()
	self:Reset()
	task.spawn(function()
		-- Ticks are scheduled against the clock (not a bare task.wait), so a
		-- controller earns exactly PointsPerSecond for every second held.
		local tickSeconds = Config.Capture.TickSeconds
		local nextTick = os.clock() + tickSeconds
		while true do
			task.wait(math.max(0, nextTick - os.clock()))
			nextTick += tickSeconds
			if nextTick < os.clock() then
				nextTick = os.clock() + tickSeconds -- fell far behind (server hitch): don't burst-fire to catch up
			end
			-- pcall both: an error in either must never stop the zone loop for the rest of the server.
			local ok, err
			if S.RoundManager:IsPlaying() then
				ok, err = pcall(self.Tick, self)
			else
				ok, err = pcall(self.Broadcast, self)
			end
			if not ok then
				warn("[CaptureZone] " .. tostring(err))
			end
		end
	end)
end

return CaptureZone
