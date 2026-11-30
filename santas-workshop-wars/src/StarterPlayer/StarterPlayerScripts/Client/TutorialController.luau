--[[
	TutorialController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > TutorialController

	First-time player guide (shown until finished once, saved on the server):
		1. A glowing arrow points to the Candy Conveyor button   -> buy it
		2. The arrow points to the golden collector pad         -> collect cash
		3. The arrow points to the Toy Maker button             -> buy it
		4. The arrow points to the Present Wrapper button       -> buy it
		5. The ⚔ Army button pulses                             -> recruit an elf
		6. The arrow points to the Frozen Star Plaza            -> watch them march
		7. The arrow points back at the Conveyor's button       -> upgrade it to Lv2
		8. The 🔧 Workshop button pulses                        -> see all 20 items
	A "NEXT ▶" bar above the menu explains each step with a step counter and
	a progress strip; the current target also gets a glowing Highlight.
	Waits for the main menu / intro flyover to finish first.
	A hint bar above the menu explains each step. Steps only advance on the
	server-confirmed attributes (Item_Conveyor, CollectCount, QueueCount…).
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))

local TutorialController = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors

local hintFrame: Frame
local hintLabel: TextLabel
local stepLabel: TextLabel
local progressFill: Frame
local highlight: Highlight? = nil
local arrowPart: Part? = nil
local beam: Beam? = nil
local characterAttachment: Attachment? = nil
local pulseTween: Tween? = nil
local pulsingButton: TextButton? = nil
local stepIndex = 0
local stepStarted = 0
local finished = false

local function myPlot(): Instance?
	local index = player:GetAttribute("PlotIndex")
	local map = Workspace:FindFirstChild("Map")
	local plots = map and map:FindFirstChild("Plots")
	return plots and index and plots:FindFirstChild("Plot" .. index)
end

-- Arrow target: the button pad of one of the first tycoon items.
local function buttonPad(itemId: string)
	return function()
		local plot = myPlot()
		local buttons = plot and plot:FindFirstChild("Buttons")
		local button = buttons and buttons:FindFirstChild("Button_" .. itemId)
		return button and button:FindFirstChild("Pad", true)
	end
end

local function built(itemId: string)
	return function()
		return player:GetAttribute("Item_" .. itemId) == true
	end
end

local STEPS = {
	{
		Text = "🎁 Step on the glowing gift button to build your Candy Conveyor!",
		Target = buttonPad("Conveyor"),
		Done = built("Conveyor"),
	},
	{
		Text = "🍬 Step on the golden pad to collect your Jingle Cash!",
		Target = function()
			local plot = myPlot()
			return plot and plot:FindFirstChild("Collector", true)
		end,
		Done = function()
			return (player:GetAttribute("CollectCount") or 0) > 0
		end,
	},
	{
		Text = "🧸 Build the Toy Maker next. More machines = more Candy Cash!",
		Target = buttonPad("ToyMaker"),
		Done = built("ToyMaker"),
	},
	{
		Text = "🎀 Now the Present Wrapper! Buttons come back later to upgrade items (Lv2, Lv3).",
		Target = buttonPad("PresentWrapper"),
		Done = built("PresentWrapper"),
	},
	{
		Text = "⚔ Tap the Army button and recruit a Naughty Elf!",
		Button = "Barracks",
		Done = function()
			return (player:GetAttribute("QueueCount") or 0) > 0 or (player:GetAttribute("UnitSlots") or 0) > 0
		end,
	},
	{
		Text = "⭐ Your elves march to the Frozen Star Plaza! Beat the Snow Goons and hold it to score!",
		Target = function()
			local map = Workspace:FindFirstChild("Map")
			return map and map:FindFirstChild("FrozenStarPlaza")
		end,
		Done = function()
			return (player:GetAttribute("Points") or 0) > 0 or os.clock() - stepStarted > 14
		end,
	},
	{
		Text = "⬆ Step on the Conveyor's button again to upgrade it to Lv2 (more Candy Cash!)",
		Target = buttonPad("Conveyor"),
		Done = function()
			return (player:GetAttribute("ItemLv_Conveyor") or 0) >= 2 or os.clock() - stepStarted > 40
		end,
	},
	{
		Text = "🔧 Tap Upgrades to see all 20 workshop items and what they do!",
		Button = "Upgrades",
		Done = function()
			return Client.ShopUI:IsOpen("Upgrades") or os.clock() - stepStarted > 25
		end,
	},
}

--------------------------------------------------------------------------
-- Visuals
--------------------------------------------------------------------------
local function clearArrow()
	if highlight then
		highlight:Destroy()
		highlight = nil
	end
	if arrowPart then
		arrowPart:Destroy()
		arrowPart = nil
		beam = nil
	end
	if pulseTween then
		pulseTween:Cancel()
		pulseTween = nil
	end
	if pulsingButton then
		local scale = pulsingButton:FindFirstChildOfClass("UIScale")
		if scale then
			scale.Scale = 1
		end
		pulsingButton = nil
	end
end

local function ensureCharacterAttachment(): Attachment?
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return nil
	end
	if characterAttachment and characterAttachment.Parent == root then
		return characterAttachment
	end
	local attachment = Instance.new("Attachment")
	attachment.Name = "SWW_TutorialAttachment"
	attachment.Position = Vector3.new(0, -1.5, 0)
	attachment.Parent = root
	characterAttachment = attachment
	return attachment
end

-- Glowing beam from your feet to the target + a bouncing arrow above it.
local function pointAt(target: BasePart)
	clearArrow()
	local part = Instance.new("Part")
	part.Name = "SWW_TutorialTarget"
	part.Anchored = true
	part.CanCollide = false
	part.CanQuery = false
	part.CanTouch = false
	part.Transparency = 1
	part.Size = Vector3.new(0.2, 0.2, 0.2)
	part.CFrame = CFrame.new(target.Position + Vector3.new(0, 1, 0))
	part.Parent = Workspace
	arrowPart = part

	-- Glowing outline on the whole target (button model, pad, plaza).
	local adornee: Instance = target
	-- Only button models are promoted: the collector pad sits directly in the
	-- plot Model, and outlining that would light up the whole workshop.
	if target.Parent and target.Parent:IsA("Model") and target.Parent.Name:sub(1, 7) == "Button_" then
		adornee = target.Parent
	end
	local h = Instance.new("Highlight")
	h.Name = "SWW_TutorialHighlight"
	h.Adornee = adornee
	h.FillColor = Colors.Gold
	h.FillTransparency = 0.7
	h.OutlineColor = Color3.new(1, 1, 1)
	h.DepthMode = Enum.HighlightDepthMode.AlwaysOnTop
	h.Parent = part
	highlight = h

	local targetAttachment = Instance.new("Attachment")
	targetAttachment.Parent = part
	local from = ensureCharacterAttachment()
	if from then
		local b = Instance.new("Beam")
		b.Attachment0 = from
		b.Attachment1 = targetAttachment
		b.Width0 = 1.2
		b.Width1 = 1.2
		b.FaceCamera = true
		b.LightEmission = 1
		b.Color = ColorSequence.new(Colors.Gold, Color3.fromRGB(255, 255, 255))
		b.Transparency = NumberSequence.new({
			NumberSequenceKeypoint.new(0, 0.7),
			NumberSequenceKeypoint.new(0.5, 0.25),
			NumberSequenceKeypoint.new(1, 0.1),
		})
		b.Segments = 20
		b.Parent = part
		beam = b
	end

	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(90, 90)
	gui.StudsOffset = Vector3.new(0, 5, 0)
	gui.AlwaysOnTop = true
	gui.LightInfluence = 0
	gui.Parent = part
	local arrow = Instance.new("TextLabel")
	arrow.BackgroundTransparency = 1
	arrow.Size = UDim2.fromScale(1, 1)
	arrow.Text = "⬇"
	arrow.TextScaled = true
	arrow.Font = Enum.Font.LuckiestGuy
	arrow.TextColor3 = Colors.Gold
	arrow.TextStrokeTransparency = 0
	arrow.Parent = gui
	local bounce = TweenService:Create(gui, TweenInfo.new(0.5, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), {
		StudsOffset = Vector3.new(0, 7, 0),
	})
	bounce:Play()
	pulseTween = bounce
end

local function pulseButton(button: TextButton)
	clearArrow()
	local scale = button:FindFirstChildOfClass("UIScale")
	if scale then
		pulsingButton = button
		local pulse = TweenService:Create(scale, TweenInfo.new(0.45, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), {
			Scale = 1.18,
		})
		pulse:Play()
		pulseTween = pulse
	end
end

local function setHint(text: string?)
	-- Hidden while a pop-up window or spectate mode is open (it would cover
	-- the bottom of the window, e.g. the Play Again button).
	local blocked = Client.ShopUI:IsOpen()
		or (Client.SpectateController ~= nil and Client.SpectateController:IsSpectating())
	if text then
		hintLabel.Text = text
		stepLabel.Text = string.format("%d/%d", math.max(stepIndex, 1), #STEPS)
		progressFill.Size = UDim2.fromScale(math.clamp((stepIndex - 1) / #STEPS, 0, 1), 1)
	end
	hintFrame.Visible = text ~= nil and not blocked
end

--------------------------------------------------------------------------
-- Step logic
--------------------------------------------------------------------------
local function finish()
	finished = true
	clearArrow()
	setHint(nil)
	Remotes.Event("TutorialDone"):FireServer()
	Client.UIController:Notify({
		Title = "Ho Ho Ho! You're ready!",
		Text = "Build machines, grow your army and hold the plaza. +50 XP 🎄",
		Kind = "success",
		Sound = "QuestComplete",
	})
	Client.MusicController:Play("QuestComplete")
end

local function enterStep(index: number)
	stepIndex = index
	stepStarted = os.clock()
	local step = STEPS[index]
	if not step then
		finish()
		return
	end
	setHint(step.Text)
	if step.Button then
		local button = Client.UIController:GetMenuButton(step.Button)
		if button then
			pulseButton(button)
		end
	else
		clearArrow()
	end
end

local function update()
	if finished then
		return
	end
	if player:GetAttribute("TutorialDone") == true then
		finished = true
		clearArrow()
		setHint(nil)
		return
	end
	if Client.MainMenu and Client.MainMenu:IsBusy() then
		clearArrow()
		hintFrame.Visible = false
		return -- wait for the menu / intro flyover
	end
	local state = Remotes.GameState():GetAttribute("State")
	if state ~= "Playing" then
		clearArrow()
		setHint("🎄 The round starts soon! Follow the glowing lights to your workshop.")
		stepIndex = 0
		return
	end
	if stepIndex == 0 then
		enterStep(1)
	end
	local step = STEPS[stepIndex]
	if not step then
		return
	end
	if step.Done() then
		Client.MusicController:Play("PurchaseDing")
		enterStep(stepIndex + 1)
		return
	end
	setHint(step.Text) -- re-evaluates visibility (windows open / closed)
	-- Hover / press tweens share the button's UIScale and cancel the pulse:
	-- restart it whenever it stopped.
	if step.Button and (not pulseTween or pulseTween.PlaybackState ~= Enum.PlaybackState.Playing) then
		local button = Client.UIController:GetMenuButton(step.Button)
		if button then
			pulseButton(button)
		end
	end
	-- Keep the arrow on the current target (targets can appear late).
	if step.Target then
		local target = step.Target()
		if target and target:IsA("BasePart") then
			-- New target, moved target, or the character respawned (beam lost its end).
			local moved = not arrowPart or (arrowPart.Position - target.Position).Magnitude > 2
			local respawned = beam ~= nil and beam.Attachment0 ~= ensureCharacterAttachment()
			if moved or respawned then
				pointAt(target)
			end
		end
	end
end

function TutorialController:Init(client)
	Client = client
end

function TutorialController:Start()
	local overlay = Client.UIController:GetOverlay()
	if not overlay then
		return
	end
	-- "Do this next" bar: NEXT badge, the instruction, a step counter and a
	-- progress strip along the bottom.
	hintFrame = Theme.Panel(overlay, {
		Name = "TutorialHint",
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -118),
		Size = UDim2.fromOffset(720, 62),
		Visible = false,
	})
	local stroke = hintFrame:FindFirstChildOfClass("UIStroke")
	if stroke then
		stroke.Color = Colors.Gold
		stroke.Thickness = 3
	end
	local badge = Theme.Make("Frame", {
		Position = UDim2.fromOffset(8, 9),
		Size = UDim2.fromOffset(92, 38),
		BackgroundColor3 = Colors.Gold,
		Parent = hintFrame,
	})
	Theme.Corner(badge, 10)
	Theme.Label(badge, "NEXT ▶", { Size = UDim2.fromScale(1, 1), TextColor3 = Colors.DarkRed })
	hintLabel = Theme.Label(hintFrame, "", {
		Size = UDim2.new(1, -180, 1, -16),
		Position = UDim2.fromOffset(108, 4),
		Font = Theme.BodyFont,
		TextXAlignment = Enum.TextXAlignment.Left,
		TextWrapped = true,
	})
	stepLabel = Theme.Label(hintFrame, "", {
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, -10, 0, 9),
		Size = UDim2.fromOffset(60, 38),
		TextColor3 = Colors.Gold,
	})
	local track = Theme.Make("Frame", {
		AnchorPoint = Vector2.new(0, 1),
		Position = UDim2.new(0, 10, 1, -4),
		Size = UDim2.new(1, -20, 0, 5),
		BackgroundColor3 = Colors.NightLight,
		BorderSizePixel = 0,
		Parent = hintFrame,
	})
	Theme.Corner(track, 3)
	progressFill = Theme.Make("Frame", {
		Size = UDim2.fromScale(0, 1),
		BackgroundColor3 = Colors.Gold,
		BorderSizePixel = 0,
		Parent = track,
	})
	Theme.Corner(progressFill, 3)

	-- Wait a moment for saved data (TutorialDone) before showing anything.
	task.delay(4, function()
		while not finished do
			local ok, err = pcall(update)
			if not ok then
				warn("[SWW] Tutorial (Client/TutorialController.luau): " .. tostring(err))
			end
			task.wait(0.3)
		end
	end)
end

return TutorialController
