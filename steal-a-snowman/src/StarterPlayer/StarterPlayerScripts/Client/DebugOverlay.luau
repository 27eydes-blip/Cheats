--[[
	DebugOverlay  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > DebugOverlay

	Only when the server runs with Config.Debug.Enabled (GameState.Debug):
	a small corner readout of FPS, phase + time left, shop window, your base,
	cash/income and whether saving works. Chat commands: see DebugManager.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Widgets = require(script.Parent:WaitForChild("Widgets", 20))

local DebugOverlay = {}

function DebugOverlay:Start(client)
	local state = Remotes.GameState()
	if not state:GetAttribute("Debug") then
		return
	end
	local player = Players.LocalPlayer
	local label = Widgets.Label(client.HUD.Gui, "", {
		Size = UDim2.new(0, 300, 0, 110),
		Position = UDim2.new(0, 8, 1, -118),
		TextScaled = false,
		TextSize = 14,
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Bottom,
		BackgroundTransparency = 0.5,
		BackgroundColor3 = Color3.new(0, 0, 0),
	})
	local frames, last, fps = 0, os.clock(), 0
	RunService.RenderStepped:Connect(function()
		frames += 1
		local now = os.clock()
		if now - last >= 1 then
			fps = frames / (now - last)
			frames, last = 0, now
			local p = client.State.Profile or {}
			label.Text = string.format(
				"DEBUG (type /help)\nFPS %d  quality %s\n%s %s | shop #%d in %s\nbase %s  $%s  +$%s/s  save:%s",
				fps,
				client.GraphicsSettings.Quality,
				tostring(state:GetAttribute("Phase")),
				Util.FormatTime(state:GetAttribute("PhaseLeft") or 0),
				state:GetAttribute("ShopWindow") or 0,
				Util.FormatTime(state:GetAttribute("ShopLeft") or 0),
				tostring(player:GetAttribute("BaseIndex")),
				Util.FormatCash(player:GetAttribute("Cash") or 0),
				Util.FormatCash(player:GetAttribute("Income") or 0),
				tostring(p.Persistence)
			)
		end
	end)
end

return DebugOverlay
