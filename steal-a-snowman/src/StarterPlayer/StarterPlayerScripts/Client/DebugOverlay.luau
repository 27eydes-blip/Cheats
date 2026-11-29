--[[
	DebugOverlay  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > DebugOverlay

	A small text box for testing (Config.Debug.Overlay, or /overlay in chat):
	client FPS, server FPS, graphics quality, parts in the map, creatures,
	night state, players carrying, and what you are carrying.
	Only shown when the server sets the player's "DebugOverlay" attribute.
]]

local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local DebugOverlay = {}

local Client
local player = Players.LocalPlayer
local label: TextLabel? = nil
local partCount = 0

local function countParts()
	local map = workspace:FindFirstChild("Map")
	local n = 0
	if map then
		for _, d in ipairs(map:GetDescendants()) do
			if d:IsA("BasePart") then
				n += 1
			end
		end
	end
	partCount = n
end

local function update()
	local text = label
	if not text then
		return
	end
	local on = player:GetAttribute("DebugOverlay") == true
	text.Visible = on
	if not on then
		return
	end
	local state = Remotes.GameState()
	local settings = Client.GraphicsSettings
	text.Text = string.format(
		"FPS %d  server %d\ngraphics %s (%s)\nmap parts %d  creatures %d\nnight %s (#%d)  carriers %d\ncarrying %s  debug %s",
		settings.Fps,
		state:GetAttribute("ServerFps") or 0,
		settings.Quality,
		settings.Choice,
		partCount,
		#CollectionService:GetTagged("Creature"),
		tostring(state:GetAttribute("Night")),
		state:GetAttribute("NightNumber") or 0,
		state:GetAttribute("Carriers") or 0,
		tostring(player:GetAttribute("Carrying") or ""),
		tostring(state:GetAttribute("Debug"))
	)
end

function DebugOverlay:Init(client)
	Client = client
	local UI = client.UIController
	local gui = UI:Gui("SAS_Debug", 90)
	label = UI.Make("TextLabel", {
		Position = UDim2.new(0, 90, 1, -120),
		Size = UDim2.fromOffset(280, 100),
		BackgroundColor3 = Color3.new(0, 0, 0),
		BackgroundTransparency = 0.4,
		Font = Enum.Font.Code,
		TextSize = 14,
		TextColor3 = Color3.fromRGB(140, 255, 160),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Top,
		Visible = false,
		Parent = gui,
	})
end

function DebugOverlay:Start()
	task.spawn(function()
		local ticks = 0
		while true do
			if player:GetAttribute("DebugOverlay") == true and ticks % 10 == 0 then
				pcall(countParts)
			end
			ticks += 1
			pcall(update)
			task.wait(0.5)
		end
	end)
end

return DebugOverlay
