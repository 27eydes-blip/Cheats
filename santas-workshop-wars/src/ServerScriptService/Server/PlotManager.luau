--[[
	PlotManager  (ModuleScript)
	Location: ServerScriptService > Server > PlotManager

	Hands every joining player a free tycoon plot, colors it, writes their
	name on the sign, and frees it again when they leave.

	It also works out the march route for each plot: PathfindingService
	computes a path from the plot's gate to the Frozen Star Plaza ONCE, and
	every unit from that plot follows the saved waypoints (much cheaper than
	pathfinding for every unit).
]]

local PathfindingService = game:GetService("PathfindingService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))

local PlotManager = {}

local S
local plots = {} -- array of plot data tables (see buildPlotData)
local byPlayer: { [Player]: any } = {}
local spawnConnections: { [Player]: RBXScriptConnection } = {}

PlotManager.Plots = plots

local function findPart(container: Instance, name: string): BasePart?
	local found = container:FindFirstChild(name, true)
	if found and found:IsA("BasePart") then
		return found
	end
	return nil
end

local function buildPlotData(plotModel: Model, index: number)
	local base = findPart(plotModel, "Base")
	local spawnPart = findPart(plotModel, "PlayerSpawn")
	local unitSpawn = findPart(plotModel, "UnitSpawn")
	local baseCF = (base and base.CFrame) or plotModel:GetPivot()

	local data = {
		Index = index,
		Model = plotModel,
		Color = Config.PlotColors[(index - 1) % #Config.PlotColors + 1],
		ColorName = Config.PlotColorNames[(index - 1) % #Config.PlotColorNames + 1],
		Owner = nil :: Player?,
		BaseCFrame = baseCF,
		PlayerSpawnCFrame = (spawnPart and spawnPart.CFrame) or baseCF,
		UnitSpawnCFrame = (unitSpawn and unitSpawn.CFrame) or baseCF,
		UnitSpawnPart = unitSpawn,
		Waypoints = {} :: { Vector3 },
	}
	return data
end

-- Straight-line fallback route (used if pathfinding fails).
local function straightRoute(from: Vector3, to: Vector3): { Vector3 }
	local points = {}
	local distance = (to - from).Magnitude
	local steps = math.max(1, math.floor(distance / 12))
	for i = 1, steps do
		table.insert(points, from:Lerp(to, i / steps))
	end
	return points
end

local function computeRoute(plot)
	local plaza = S.CaptureZone:GetCenter()
	local start = plot.UnitSpawnCFrame.Position
	-- Aim for a point inside the plaza on this plot's side (the tree trunk
	-- in the very middle is solid).
	local flatDir = Vector3.new(start.X - plaza.X, 0, start.Z - plaza.Z)
	if flatDir.Magnitude < 1 then
		flatDir = Vector3.new(1, 0, 0)
	end
	local goal = plaza + flatDir.Unit * (S.CaptureZone:GetRadius() * 0.55)

	local path = PathfindingService:CreatePath({
		AgentRadius = 3,
		AgentHeight = 7,
		AgentCanJump = false,
		WaypointSpacing = 10,
	})
	local ok = pcall(function()
		path:ComputeAsync(start, goal)
	end)

	local points = {}
	if ok and path.Status == Enum.PathStatus.Success then
		for _, waypoint in ipairs(path:GetWaypoints()) do
			table.insert(points, waypoint.Position)
		end
		-- Thin out waypoints that are very close together.
		local thinned = {}
		local last = nil
		for i, p in ipairs(points) do
			if not last or (p - last).Magnitude >= 8 or i == #points then
				table.insert(thinned, p)
				last = p
			end
		end
		points = thinned
	else
		warn("[PlotManager] Pathfinding failed for Plot" .. plot.Index .. ", using a straight route.")
		points = straightRoute(start, goal)
	end
	plot.Waypoints = points
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------
function PlotManager:GetPlot(player: Player)
	return byPlayer[player]
end

function PlotManager:GetPlotByIndex(index: number)
	return plots[index]
end

function PlotManager:GetPlayerColor(player: Player): Color3
	local plot = byPlayer[player]
	if plot then
		return plot.Color
	end
	return Color3.new(1, 1, 1)
end

-- Moves a player's character onto their plot.
function PlotManager:TeleportToPlot(player: Player)
	local plot = byPlayer[player]
	local character = player.Character
	if not plot or not character then
		return
	end
	local root = character:FindFirstChild("HumanoidRootPart")
	if root then
		character:PivotTo(plot.PlayerSpawnCFrame + Vector3.new(0, 4, 0))
	end
end

-- Moves a character to the plaza (used for the end-of-round celebration).
function PlotManager:TeleportToPlaza(player: Player, slot: number, total: number)
	local character = player.Character
	if not character or not character:FindFirstChild("HumanoidRootPart") then
		return
	end
	local center = S.CaptureZone:GetCenter()
	local angle = (slot / math.max(1, total)) * math.pi * 2
	local radius = S.CaptureZone:GetRadius() * 0.6
	local pos = center + Vector3.new(math.cos(angle) * radius, 4, math.sin(angle) * radius)
	character:PivotTo(CFrame.lookAt(pos, Vector3.new(center.X, pos.Y, center.Z)))
end

function PlotManager:AssignPlot(player: Player)
	if byPlayer[player] then
		return byPlayer[player]
	end
	for _, plot in ipairs(plots) do
		if not plot.Owner then
			plot.Owner = player
			byPlayer[player] = plot

			plot.Model:SetAttribute("OwnerId", player.UserId)
			player:SetAttribute("PlotIndex", plot.Index)
			player:SetAttribute("PlotColor", plot.Color)
			player:SetAttribute("PlotColorName", plot.ColorName)

			-- Sign + team colored parts.
			local sign = plot.Model:FindFirstChild("Sign", true)
			local title = sign and sign:FindFirstChild("Title", true)
			if title and title:IsA("TextLabel") then
				title.Text = "🎄 " .. player.DisplayName .. "'s Workshop 🎄"
				title.TextColor3 = plot.Color
			end
			for _, d in ipairs(plot.Model:GetDescendants()) do
				if d:IsA("BasePart") and d.Name == "PlotColor" then
					d.Color = plot.Color
				end
			end

			Remotes.Event("PlotAssigned"):FireClient(player, plot.Index, plot.PlayerSpawnCFrame.Position)
			S.TycoonManager:OnPlotAssigned(player, plot)
			return plot
		end
	end
	S.Notify(player, "Workshop Full!", "All workshops are taken. You can watch this round! 🎄", "info")
	return nil
end

function PlotManager:ReleasePlot(player: Player)
	local plot = byPlayer[player]
	if not plot then
		return
	end
	byPlayer[player] = nil
	plot.Owner = nil
	plot.Model:SetAttribute("OwnerId", 0)

	local sign = plot.Model:FindFirstChild("Sign", true)
	local title = sign and sign:FindFirstChild("Title", true)
	if title and title:IsA("TextLabel") then
		title.Text = "🎄 Empty Workshop 🎄"
		title.TextColor3 = Color3.new(1, 1, 1)
	end
	for _, d in ipairs(plot.Model:GetDescendants()) do
		if d:IsA("BasePart") and d.Name == "PlotColor" then
			d.Color = Color3.new(1, 1, 1)
		end
	end
	S.TycoonManager:ResetPlot(plot)

	-- Give the free plot to anyone who was waiting without one.
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= player and not byPlayer[other] then
			self:AssignPlot(other)
			break
		end
	end
end

-- Iterates (player, plot) for every owned plot.
function PlotManager:OwnedPlots()
	local list = {}
	for player, plot in pairs(byPlayer) do
		table.insert(list, { Player = player, Plot = plot })
	end
	return list
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function PlotManager:Init(services)
	S = services
	local map = S.MapBuilder and S.MapBuilder.Map
	if not map then
		warn("[PlotManager] Workspace.Map was not built. No tycoons will work. See README.")
		return
	end
	local folder = map:FindFirstChild("Plots") or map:WaitForChild("Plots", 10)
	if not folder then
		warn("[PlotManager] Map has no 'Plots' folder. No tycoons will work. See README.")
		return
	end
	local models = folder:GetChildren()
	table.sort(models, function(a, b)
		local ia = a:GetAttribute("Index") or tonumber(string.match(a.Name, "%d+")) or 0
		local ib = b:GetAttribute("Index") or tonumber(string.match(b.Name, "%d+")) or 0
		return ia < ib
	end)
	for _, plotModel in ipairs(models) do
		if plotModel:IsA("Model") then
			-- #plots + 1 (not the loop index): a stray non-Model child must not
			-- leave a gap, or plots[plot.Index] / "Plot<Index>" storage would mismatch.
			table.insert(plots, buildPlotData(plotModel, #plots + 1))
		end
	end
	print("[PlotManager] " .. #plots .. " plots ready.")
end

function PlotManager:Start()
	-- Pathfinding can yield, so compute routes in the background.
	for _, plot in ipairs(plots) do
		plot.Waypoints = straightRoute(plot.UnitSpawnCFrame.Position, S.CaptureZone:GetCenter())
		task.spawn(computeRoute, plot)
	end
end

function PlotManager:PlayerAdded(player: Player)
	self:AssignPlot(player)

	-- First spawn: lobby (the glowing path leads you home).
	-- Later spawns during a round: straight to your plot.
	local function onCharacter(character: Model)
		local first = not player:GetAttribute("HasSpawned")
		player:SetAttribute("HasSpawned", true)
		if first and not S.RoundManager:IsPlaying() then
			return -- lobby spawn; the glowing path leads home
		end
		if S.RoundManager:IsPlaying() and byPlayer[player] then
			character:WaitForChild("HumanoidRootPart", 5)
			task.wait(0.1)
			self:TeleportToPlot(player)
		end
	end
	if spawnConnections[player] then
		spawnConnections[player]:Disconnect()
	end
	spawnConnections[player] = player.CharacterAdded:Connect(onCharacter)
	-- The character may already exist (player joined before Main connected).
	if player.Character then
		task.spawn(onCharacter, player.Character)
	end
end

function PlotManager:PlayerRemoving(player: Player)
	local connection = spawnConnections[player]
	if connection then
		connection:Disconnect()
		spawnConnections[player] = nil
	end
	self:ReleasePlot(player)
end

return PlotManager
