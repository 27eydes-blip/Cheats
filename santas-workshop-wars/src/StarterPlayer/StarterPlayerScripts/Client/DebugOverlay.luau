--[[
	DebugOverlay  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > DebugOverlay

	Small top-center panel for testing (shown when the server enables debug,
	or toggled with the /overlay chat command):
		FPS 60 (srv 60) • Units 42 • Playing 8:31 • Controller: Alice
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local DebugOverlay = {}

local player = Players.LocalPlayer
local label: TextLabel
local gui: ScreenGui

function DebugOverlay:Init(_client) end

function DebugOverlay:Start()
	gui = Instance.new("ScreenGui")
	gui.Name = "SWW_Debug"
	gui.ResetOnSpawn = false
	gui.IgnoreGuiInset = true
	gui.DisplayOrder = 50
	gui.Enabled = false
	gui.Parent = player:WaitForChild("PlayerGui", 20)

	label = Instance.new("TextLabel")
	label.AnchorPoint = Vector2.new(0.5, 0)
	label.Position = UDim2.new(0.5, 0, 0, 2)
	label.Size = UDim2.fromOffset(560, 22)
	label.BackgroundColor3 = Color3.new(0, 0, 0)
	label.BackgroundTransparency = 0.35
	label.TextColor3 = Color3.fromRGB(120, 255, 140)
	label.Font = Enum.Font.Code
	label.TextSize = 14
	label.Text = ""
	label.Parent = gui

	local function refreshVisible()
		gui.Enabled = player:GetAttribute("DebugOverlay") == true
	end
	player:GetAttributeChangedSignal("DebugOverlay"):Connect(refreshVisible)
	refreshVisible()

	local frames, windowStart, fps = 0, os.clock(), 0
	RunService.RenderStepped:Connect(function()
		frames += 1
		local now = os.clock()
		if now - windowStart >= 0.5 then
			fps = math.floor(frames / (now - windowStart) + 0.5)
			frames, windowStart = 0, now
			if gui.Enabled then
				local state = Remotes.GameState()
				local controllerId = state:GetAttribute("ControllerId") or 0
				local controller = "nobody"
				if controllerId == Config.Neutral.OwnerId then
					controller = "Snow Goons (neutral)"
				elseif controllerId == Config.Bosses.FrostGiant.OwnerId then
					controller = "Frost Giant"
				elseif controllerId ~= 0 then
					local who = Players:GetPlayerByUserId(controllerId)
					controller = (who and who.DisplayName) or tostring(controllerId)
				end
				label.Text = string.format(
					"FPS %d (srv %s) • Units %s • %s %s • Controller: %s",
					fps,
					tostring(state:GetAttribute("ServerFPS") or "?"),
					tostring(state:GetAttribute("UnitCount") or 0),
					tostring(state:GetAttribute("State") or "?"),
					Util.FormatTime(state:GetAttribute("TimeLeft") or 0),
					controller
				)
				if fps < 30 then
					label.TextColor3 = Color3.fromRGB(255, 110, 110)
				elseif fps < 50 then
					label.TextColor3 = Color3.fromRGB(255, 220, 100)
				else
					label.TextColor3 = Color3.fromRGB(120, 255, 140)
				end
			end
		end
	end)
end

return DebugOverlay
