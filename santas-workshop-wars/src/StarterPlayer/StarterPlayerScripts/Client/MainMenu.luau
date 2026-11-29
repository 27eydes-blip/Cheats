--[[
	MainMenu  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > MainMenu

	The first thing a player sees after the loading screen:
	  * The camera slowly orbits the big tree and the snowy map.
	  * Title, ▶ PLAY, 📖 HOW TO PLAY (4 quick steps) and ⚙ SETTINGS.
	  * A tip line that changes every few seconds (Config.Tips), plus the
	    round state and how many players are online.
	PLAY closes the menu and starts the skippable intro flyover to your plot
	(CameraFX:IntroFlyover), then the tutorial takes over.

	Config.Intro.ShowMenu = false skips straight to the game.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))

local MainMenu = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors
local gui: ScreenGui
local root: Frame
local howTo: Frame
local tipLabel: TextLabel
local statusLabel: TextLabel
local open = false
local busy = false -- menu open or intro flyover playing
local orbitConnection: RBXScriptConnection? = nil

local HOW_TO = {
	{ "🎁", "Build", "Step on glowing buttons to build machines. Step on them again to upgrade (Lv2, Lv3)." },
	{ "🍬", "Collect", "Stand on the golden pad to collect Candy Cash." },
	{ "⚔", "Recruit", "Open ⚔ Army and recruit units. They march to the plaza by themselves." },
	{ "⭐", "Capture", "Most units in the Frozen Star Plaza scores. Final minute = double points!" },
}

function MainMenu:IsOpen(): boolean
	return open
end

-- True while the menu or the intro flyover owns the screen (the tutorial
-- and the round-start pan wait for it).
function MainMenu:IsBusy(): boolean
	return busy
end

local function plazaCenter(): Vector3
	local map = Workspace:FindFirstChild("Map")
	local plaza = map and map:FindFirstChild("FrozenStarPlaza")
	if plaza and plaza:IsA("BasePart") then
		return Vector3.new(plaza.Position.X, Config.Map.GroundY, plaza.Position.Z)
	end
	return Vector3.new(0, Config.Map.GroundY, 0)
end

local function startOrbit()
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	camera.CameraType = Enum.CameraType.Scriptable
	local began = os.clock()
	orbitConnection = RunService.RenderStepped:Connect(function()
		local t = os.clock() - began
		local center = plazaCenter()
		local angle = t * Config.Intro.MenuOrbitSpeed + 0.6
		local pos = center + Vector3.new(math.cos(angle) * 120, 52 + math.sin(t * 0.2) * 4, math.sin(angle) * 120)
		camera.CFrame = CFrame.lookAt(pos, center + Vector3.new(0, Config.Map.CenterTreeHeight * 0.55, 0))
	end)
end

local function stopOrbit()
	if orbitConnection then
		orbitConnection:Disconnect()
		orbitConnection = nil
	end
end

local function updateStatus()
	if not statusLabel then
		return
	end
	local gameState = Remotes.GameState()
	local state = gameState:GetAttribute("State")
	local round = gameState:GetAttribute("Round") or 0
	local online = #Players:GetPlayers()
	local text = state == "Playing" and ("⚔ Round " .. round .. " is on!") or "🎄 Next round starting soon"
	statusLabel.Text = string.format("%s   •   👥 %d online", text, online)
end

function MainMenu:Close()
	if not open then
		return
	end
	open = false
	stopOrbit()
	local info = TweenInfo.new(0.4, Enum.EasingStyle.Quad, Enum.EasingDirection.In)
	for _, d in ipairs(root:GetDescendants()) do
		if d:IsA("TextLabel") or d:IsA("TextButton") then
			TweenService:Create(d, info, { TextTransparency = 1 }):Play()
		end
	end
	TweenService:Create(root, info, { Position = UDim2.fromScale(0, 0.08) }):Play()
	task.delay(0.42, function()
		gui.Enabled = false
	end)
	Client.MusicController:Play("Whoosh")
	local flyover = Config.Intro.Flyover and Client.GraphicsSettings.Cutscenes
	if flyover then
		Client.CameraFX:IntroFlyover(function()
			busy = false
		end)
	else
		Client.CameraFX:RestoreCamera()
		busy = false
	end
end

function MainMenu:Open()
	open = true
	busy = true
	gui.Enabled = true
	root.Position = UDim2.fromScale(0, 0)
	howTo.Visible = false
	updateStatus()
	startOrbit()
end

local function build()
	local scaledGui, scaled = Client.UIController:CreateScaledGui("SWW_MainMenu", 8)
	gui = scaledGui
	gui.Enabled = false
	root = Theme.Make("Frame", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Parent = scaled })
	-- Soft vignette top and bottom so the text reads over the 3D scene.
	for _, top in ipairs({ true, false }) do
		local shade = Theme.Make("Frame", {
			Size = UDim2.fromScale(1, 0.42),
			Position = top and UDim2.fromScale(0, 0) or UDim2.fromScale(0, 0.58),
			BackgroundColor3 = Color3.fromRGB(8, 10, 30),
			BorderSizePixel = 0,
			Parent = root,
		})
		local gradient = Theme.Make("UIGradient", { Rotation = top and 90 or 270, Parent = shade })
		gradient.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.15), NumberSequenceKeypoint.new(1, 1) })
	end

	local titleLabel = Theme.Label(root, "Santa's Workshop Wars", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 70),
		Size = UDim2.fromOffset(760, 90),
		TextColor3 = Colors.Gold,
	})
	Theme.TextStroke(titleLabel, Color3.fromRGB(110, 10, 25), 4)
	local titleScale = Theme.Make("UIScale", { Parent = titleLabel })
	TweenService:Create(titleScale, TweenInfo.new(1.6, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Scale = 1.05 }):Play()
	Theme.Label(root, "🎄 Build toys • Raise an army • Capture the Frozen Star 🎄", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 158),
		Size = UDim2.fromOffset(700, 34),
		Font = Theme.BodyFont,
		TextColor3 = Colors.Snow,
	})

	local buttons = Theme.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -110),
		Size = UDim2.fromOffset(620, 190),
		BackgroundTransparency = 1,
		Parent = root,
	})
	local play = Theme.Button(buttons, "▶  PLAY", Colors.Green, function()
		MainMenu:Close()
	end, {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 0),
		Size = UDim2.fromOffset(360, 84),
	})
	local playScale = play:FindFirstChildOfClass("UIScale") or Theme.Make("UIScale", { Parent = play })
	TweenService:Create(playScale, TweenInfo.new(0.7, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Scale = 1.06 }):Play()
	Theme.Button(buttons, "📖 HOW TO PLAY", Colors.Red, function()
		howTo.Visible = not howTo.Visible
	end, {
		Position = UDim2.new(0, 0, 0, 100),
		Size = UDim2.fromOffset(300, 64),
	})
	Theme.Button(buttons, "⚙ SETTINGS", Colors.Purple, function()
		Client.ShopUI:Open("Settings")
	end, {
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, 0, 0, 100),
		Size = UDim2.fromOffset(300, 64),
	})

	howTo = Theme.Panel(root, {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 205),
		Size = UDim2.fromOffset(700, 236),
		Visible = false,
	})
	for i, step in ipairs(HOW_TO) do
		local y = 10 + (i - 1) * 55
		Theme.Label(howTo, step[1], { Position = UDim2.fromOffset(12, y), Size = UDim2.fromOffset(48, 48) })
		Theme.Label(howTo, step[2], {
			Position = UDim2.fromOffset(66, y),
			Size = UDim2.fromOffset(130, 48),
			TextColor3 = Colors.Gold,
			TextXAlignment = Enum.TextXAlignment.Left,
		})
		Theme.Label(howTo, step[3], {
			Position = UDim2.fromOffset(200, y),
			Size = UDim2.new(1, -212, 0, 48),
			Font = Theme.BodyFont,
			TextWrapped = true,
			TextXAlignment = Enum.TextXAlignment.Left,
			TextColor3 = Colors.Snow,
		})
	end

	tipLabel = Theme.Label(root, "", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -62),
		Size = UDim2.fromOffset(760, 32),
		Font = Theme.BodyFont,
		TextColor3 = Colors.Ice,
	})
	statusLabel = Theme.Label(root, "", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -28),
		Size = UDim2.fromOffset(600, 28),
		Font = Theme.BodyFont,
		TextColor3 = Colors.Gold,
	})
end

function MainMenu:Init(client)
	Client = client
end

function MainMenu:Start()
	build()
	-- Rotating tips.
	task.spawn(function()
		local index = math.random(1, #Config.Tips)
		while true do
			if open then
				index = index % #Config.Tips + 1
				tipLabel.TextTransparency = 1
				tipLabel.Text = "💡 " .. Config.Tips[index]
				TweenService:Create(tipLabel, TweenInfo.new(0.5), { TextTransparency = 0 }):Play()
				updateStatus()
			end
			task.wait(4.5)
		end
	end)
	if not Config.Intro.ShowMenu then
		return
	end
	busy = true
	task.spawn(function()
		-- Wait for the loading screen to finish fading out.
		local playerGui = player:WaitForChild("PlayerGui", 20)
		local waited = 0
		while playerGui and playerGui:FindFirstChild("SWW_Loading") and waited < 20 do
			task.wait(0.2)
			waited += 0.2
		end
		self:Open()
	end)
end

return MainMenu
