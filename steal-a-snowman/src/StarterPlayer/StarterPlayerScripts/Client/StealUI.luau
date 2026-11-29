--[[
	StealUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > StealUI

	What the THIEF sees (driven by the server's "StealProgress" effect):
	  * Grab:  a filling bar "Stealing Golden Santa... stay close!"
	  * Hold:  "THE VAULT DOOR HAS YOU!" while the door roots them
	  * Carry: "RUN HOME!" + a 45 s timer bar + a big DROP button
	  * End:   delivered (confetti) or failed (shake)
	The bar only mirrors the server's timers; the server decides everything.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local StealUI = {}

local Client
local UI
local gui: ScreenGui
local frame: Frame
local title: TextLabel
local fill: Frame
local drop: TextButton
local fillTween: Tween? = nil

StealUI.Stage = "None" -- "None" | "Grab" | "Hold" | "Carry"
StealUI.HomeIndex = 0

local function setBar(from: number, to: number, seconds: number, color: Color3)
	if fillTween then
		fillTween:Cancel()
	end
	fill.BackgroundColor3 = color
	fill.Size = UDim2.fromScale(from, 1)
	local tween = TweenService:Create(fill, TweenInfo.new(math.max(0.05, seconds), Enum.EasingStyle.Linear), { Size = UDim2.fromScale(to, 1) })
	fillTween = tween
	tween:Play()
end

local function hide()
	StealUI.Stage = "None"
	frame.Visible = false
	drop.Visible = false
	if fillTween then
		fillTween:Cancel()
	end
end

local function onProgress(data: any)
	if type(data) ~= "table" then
		return
	end
	local stage = data.Stage
	if stage == "Grab" then
		StealUI.Stage = "Grab"
		frame.Visible = true
		drop.Visible = true
		drop.Text = "✋ CANCEL"
		title.Text = string.format("%sStealing %s... stay close!", data.Revenge and "😈 REVENGE! " or "", tostring(data.Name))
		setBar(0, 1, data.Seconds or 2, UI.Colors.Gold)
		if (data.Lasers or 0) > 0 then
			Client.SoundController:Play("LaserZap")
		end
	elseif stage == "Hold" then
		StealUI.Stage = "Hold"
		StealUI.HomeIndex = data.HomeIndex or 0
		frame.Visible = true
		drop.Visible = true
		drop.Text = "✋ DROP"
		title.Text = "🚪 THE VAULT DOOR HAS YOU!"
		setBar(1, 0, data.Hold or 1, UI.Colors.Red)
		Client.SoundController:Play("DoorSlam")
		Client.CameraFX:Shake(0.7, 0.3)
	elseif stage == "Carry" then
		if StealUI.Stage ~= "Hold" then
			Client.SoundController:Play("StealGrab")
		end
		StealUI.Stage = "Carry"
		StealUI.HomeIndex = data.HomeIndex or StealUI.HomeIndex
		frame.Visible = true
		drop.Visible = true
		drop.Text = "✋ DROP"
		title.Text = "🏃 RUN HOME! Follow the green arrow"
		setBar(1, 0, data.Seconds or 45, UI.Colors.Green)
		Client.CameraFX:Punch(10)
	elseif stage == "End" then
		hide()
		if data.Result == "Delivered" then
			Client.CalloutUI:Confetti(UI.Colors.Gold)
			Client.CameraFX:Punch(14)
		else
			Client.CameraFX:Shake(0.8, 0.4)
		end
		UI:RefreshProfile()
	end
end

function StealUI:Init(client)
	Client = client
	UI = client.UIController
	gui = UI:Gui("SAS_Steal", 20)
	frame = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -150),
		Size = UDim2.fromOffset(440, 74),
		BackgroundColor3 = UI.Colors.Panel,
		Visible = false,
		Parent = gui,
	}, { UI.Corner(18), UI.Stroke(Color3.fromRGB(255, 255, 255), 3) })
	title = UI:Label(frame, "", { Size = UDim2.new(1, -16, 0, 34), Position = UDim2.fromOffset(8, 4), MaxTextSize = 24 })
	local track = UI.Make("Frame", { Position = UDim2.fromOffset(12, 44), Size = UDim2.new(1, -24, 0, 20), BackgroundColor3 = Color3.fromRGB(14, 18, 40), Parent = frame }, { UI.Corner(10) })
	fill = UI.Make("Frame", { Size = UDim2.fromScale(0, 1), BackgroundColor3 = UI.Colors.Gold, Parent = track }, { UI.Corner(10) })
	drop = UI:Button(gui, "✋ DROP", UI.Colors.Red, function()
		Remotes.Event("CancelSteal"):FireServer()
	end, { AnchorPoint = Vector2.new(0.5, 1), Position = UDim2.new(0.5, 0, 1, -92), Size = UDim2.fromOffset(170, 50), Visible = false })
end

function StealUI:Start()
	Remotes.Event("Effect").OnClientEvent:Connect(function(kind, data)
		if kind == "StealProgress" then
			local ok, err = pcall(onProgress, data)
			if not ok then
				warn("[SAS] StealUI (Client/StealUI.luau): " .. tostring(err))
				hide()
			end
		end
	end)
end

return StealUI
