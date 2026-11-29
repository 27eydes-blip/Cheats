--[[
	SpectateController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > SpectateController

	Spectate mode: watch other players (or the Frozen Star Plaza) with
	◀ ▶ buttons, then ✖ to return to your own character. Players without a
	workshop (full server) are offered spectate automatically.
	Camera only: nothing is sent to the server.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Remotes = require(Shared:WaitForChild("Remotes"))
local Theme = require(Shared:WaitForChild("Theme"))

local SpectateController = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors
local spectating = false
local index = 0
local bar: Frame
local nameLabel: TextLabel
local plazaAnchor: Part? = nil
-- The watched player's CharacterAdded: when they respawn, the camera follows the new character instead of
-- staying on the destroyed old Humanoid.
local watchConnection: RBXScriptConnection? = nil

local function stopWatching()
	if watchConnection then
		watchConnection:Disconnect()
		watchConnection = nil
	end
end

-- Targets: every other player with a character, then the plaza.
-- `exclude` is a player who is leaving right now (still in GetPlayers during PlayerRemoving).
local function targets(exclude: Player?)
	local list = {}
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= player and other ~= exclude and other.Character and other.Character:FindFirstChildOfClass("Humanoid") then
			table.insert(list, { Name = other.DisplayName, Subject = other.Character:FindFirstChildOfClass("Humanoid"), Player = other })
		end
	end
	if not plazaAnchor then
		local map = Workspace:FindFirstChild("Map")
		local plaza = map and map:FindFirstChild("FrozenStarPlaza")
		if plaza and plaza:IsA("BasePart") then
			local p = Instance.new("Part")
			p.Name = "SWW_SpectatePlaza"
			p.Anchored = true
			p.CanCollide = false
			p.CanQuery = false
			p.CanTouch = false
			p.Transparency = 1
			p.Size = Vector3.new(1, 1, 1)
			p.CFrame = CFrame.new(plaza.Position + Vector3.new(0, 12, 0))
			p.Parent = Workspace
			plazaAnchor = p
		end
	end
	if plazaAnchor then
		table.insert(list, { Name = "⭐ Frozen Star Plaza", Subject = plazaAnchor })
	end
	return list
end

local function show(exclude: Player?)
	stopWatching()
	local list = targets(exclude)
	if #list == 0 then
		nameLabel.Text = "Nobody to watch yet"
		return
	end
	index = ((index - 1) % #list) + 1
	local target = list[index]
	if target.Player then
		watchConnection = target.Player.CharacterAdded:Connect(function(character)
			if spectating then
				character:WaitForChild("Humanoid", 5)
				show()
			end
		end)
	end
	local camera = Workspace.CurrentCamera
	if camera then
		camera.CameraType = Enum.CameraType.Custom
		camera.CameraSubject = target.Subject
	end
	nameLabel.Text = "👀 " .. target.Name
end

function SpectateController:IsSpectating(): boolean
	return spectating
end

function SpectateController:Enter()
	spectating = true
	index = 1
	bar.Visible = true
	Client.ShopUI:Close()
	show()
end

function SpectateController:Exit()
	spectating = false
	stopWatching()
	bar.Visible = false
	local camera = Workspace.CurrentCamera
	local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
	if camera and humanoid then
		camera.CameraType = Enum.CameraType.Custom
		camera.CameraSubject = humanoid
	end
end

function SpectateController:Toggle()
	if spectating then
		self:Exit()
	else
		self:Enter()
	end
end

function SpectateController:Init(client)
	Client = client
end

function SpectateController:Start()
	local overlay = Client.UIController:GetOverlay()
	if not overlay then
		return
	end
	bar = Theme.Panel(overlay, {
		Name = "SpectateBar",
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -120),
		Size = UDim2.fromOffset(560, 70),
		Visible = false,
	})
	Theme.Button(bar, "◀", Colors.NightLight, function()
		index -= 1
		show()
	end, { Size = UDim2.fromOffset(70, 54), Position = UDim2.fromOffset(8, 8) })
	nameLabel = Theme.Label(bar, "", {
		Size = UDim2.new(1, -250, 1, -16),
		Position = UDim2.fromOffset(86, 8),
		Font = Theme.BodyFont,
	})
	Theme.Button(bar, "▶", Colors.NightLight, function()
		index += 1
		show()
	end, { Size = UDim2.fromOffset(70, 54), Position = UDim2.new(1, -158, 0, 8) })
	Theme.Button(bar, "✖", Colors.Red, function()
		self:Exit()
	end, { Size = UDim2.fromOffset(70, 54), Position = UDim2.new(1, -80, 0, 8) })

	-- Your own respawn ends spectating; a watched player leaving moves on.
	player.CharacterAdded:Connect(function()
		if spectating then
			task.wait(0.2)
			show()
		end
	end)
	Players.PlayerRemoving:Connect(function(leaving)
		if spectating then
			task.defer(show, leaving)
		end
	end)

	-- A new round starts: players with a workshop go back to their own character (otherwise they
	-- keep watching someone else while their tycoon resets, and miss the round-start pan).
	-- Players without a plot keep spectating.
	local gameState = Remotes.GameState()
	gameState:GetAttributeChangedSignal("State"):Connect(function()
		if spectating and gameState:GetAttribute("State") == "Playing" and player:GetAttribute("PlotIndex") then
			self:Exit()
		end
	end)

	-- No workshop (server full): offer spectate.
	task.delay(12, function()
		if not player:GetAttribute("PlotIndex") and not spectating then
			Client.UIController:Notify({
				Title = "Workshops are full!",
				Text = "Tap 👀 Watch on the left to spectate until a plot frees up.",
				Kind = "info",
			})
		end
	end)
end

return SpectateController
