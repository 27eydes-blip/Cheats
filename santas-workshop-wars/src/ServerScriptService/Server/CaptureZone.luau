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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local CaptureZone = {}

local S
local center = Vector3.zero
local radius = Config.Map.PlazaRadius
local starParts: { BasePart } = {}
local starLights: { Light } = {}
local ringParts: { BasePart } = {}
local ringLights: { Light } = {}
local starEmitters: { ParticleEmitter } = {}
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
	for _, light in ipairs(ringLights) do
		TweenService:Create(light, info, { Color = color }):Play()
	end
	for _, emitter in ipairs(starEmitters) do
		emitter.Color = ColorSequence.new(color)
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
		elseif userId == Config.Neutral.OwnerId then
			table.insert(countList, {
				UserId = userId,
				Name = Config.Neutral.Name,
				Count = count,
				Color = Config.Neutral.Color,
			})
		elseif userId == Config.Bosses.FrostGiant.OwnerId then
			table.insert(countList, {
				UserId = userId,
				Name = Config.Bosses.FrostGiant.DisplayName,
				Count = count,
				Color = Config.Bosses.FrostGiant.Color,
			})
		end
	end
	table.sort(countList, function(a, b)
		return a.Count > b.Count
	end)

	local controller = playerById(controllerId)
	local name, color = "", Config.NeutralStarColor
	if controller then
		name, color = controller.DisplayName, S.PlotManager:GetPlayerColor(controller)
	elseif controllerId == Config.Neutral.OwnerId then
		name, color = Config.Neutral.Name, Config.Neutral.Color -- they hold it, but never score
	elseif controllerId == Config.Bosses.FrostGiant.OwnerId then
		name, color = Config.Bosses.FrostGiant.DisplayName, Config.Bosses.FrostGiant.Color
	end
	return {
		ControllerId = controllerId,
		ControllerName = name,
		ControllerColor = color,
		Contested = contested,
		Counts = countList,
		Leaderboard = S.RoundManager:GetLeaderboard(),
	}
end

function CaptureZone:Tick()
	local counts: { [number]: number } = {}
	for _, unit in ipairs(S.UnitManager.Units) do
		-- unit.Pos is refreshed by the AI every tick (no extra property reads).
		if unit.Alive and Util.FlatDistance(unit.Pos or unit.Root.Position, center) <= radius then
			-- A boss counts as several units (CaptureWeight) while it's alive.
			counts[unit.OwnerId] = (counts[unit.OwnerId] or 0) + (unit.CaptureWeight or 1)
		end
	end

	local newController, contested, tie = GameMath.ComputeController(counts)

	if newController ~= controllerId then
		local previous = playerById(controllerId)
		controllerId = newController
		Remotes.GameState():SetAttribute("ControllerId", controllerId)
		local player = playerById(controllerId)
		if player then
			local color = S.PlotManager:GetPlayerColor(player)
			paint(color)
			player:SetAttribute("RoundCaptures", (player:GetAttribute("RoundCaptures") or 0) + 1)
			local data = S.DataManager:Get(player)
			local fx = data and data.Equipped and data.Equipped.ZoneFX
			if fx == "None" then
				fx = nil
			end
			if previous and previous ~= player then
				S.Callout("STAR STOLEN!", player.DisplayName .. " takes the plaza from " .. previous.DisplayName, color, "CaptureChime", center, player, fx)
			else
				S.Callout("MERRY CAPTURE!", player.DisplayName .. " controls the Frozen Star Plaza", color, "CaptureChime", center, player, fx)
			end
		elseif controllerId == Config.Bosses.FrostGiant.OwnerId then
			paint(Config.Bosses.FrostGiant.Color)
		elseif controllerId == Config.Neutral.OwnerId then
			paint(Config.Neutral.Color)
			S.NotifyAll("Snow Goons!", "The " .. Config.Neutral.Name .. " hold the plaza. Send your army to clear them! ❄", "event")
		else
			paint(Config.NeutralStarColor)
			if tie then
				S.NotifyAll("Snowball Fight!", "The plaza is contested! ❄", "info")
			end
		end
	end

	local controller = playerById(controllerId)
	if controller then
		local finalMinute = Remotes.GameState():GetAttribute("FinalMinute") == true
		S.RoundManager:AddPoints(controller, GameMath.CapturePoints(false, finalMinute))
		controller:SetAttribute("PlazaSeconds", (controller:GetAttribute("PlazaSeconds") or 0) + Config.Capture.TickSeconds)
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
	local map = S.MapBuilder.Map
	local plaza = map:FindFirstChild("FrozenStarPlaza")
	if plaza and plaza:IsA("BasePart") then
		center = Vector3.new(plaza.Position.X, Config.Map.GroundY, plaza.Position.Z)
		radius = plaza:GetAttribute("Radius") or math.max(plaza.Size.Y, plaza.Size.Z) / 2
	else
		warn("[SWW] CaptureZone (Server/CaptureZone.luau): Map.FrozenStarPlaza not found; using the map center.")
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
				table.insert(starEmitters, d)
			end
		end
	end
	local ring = map:FindFirstChild("ZoneRing")
	if ring then
		for _, d in ipairs(ring:GetDescendants()) do
			if d:IsA("BasePart") then
				table.insert(ringParts, d)
			elseif d:IsA("Light") then
				table.insert(ringLights, d)
			end
		end
	end
end

function CaptureZone:Start()
	self:Reset()
	task.spawn(function()
		while true do
			task.wait(Config.Capture.TickSeconds)
			if S.RoundManager:IsPlaying() then
				local ok, err = pcall(self.Tick, self)
				if not ok then
					warn("[SWW] CaptureZone (Server/CaptureZone.luau): " .. tostring(err))
				end
			else
				self:Broadcast()
			end
		end
	end)
end

return CaptureZone
