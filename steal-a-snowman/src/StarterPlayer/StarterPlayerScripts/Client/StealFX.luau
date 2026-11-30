--[[
	StealFX  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > StealFX

	The clip-worthy moments:
	  * Big centre CALLOUTS ("YOUR SNOWMAN WAS STOLEN!", "GOLDEN REINDEER!",
	    "BLIZZARD NIGHT!") with a pop-in, colour and sound.
	  * Owner side: SIREN + pulsing red edge + "THIEF: Bob" bar during the
	    grab, then the SLOW-MO CHASE CAMERA: the camera swings to the thief,
	    FOV punches in, the world desaturates and time "slows" (slow tween
	    + lowered music) for ~2.5 s, then snaps back. Respects the Chase cam
	    setting and only fires once per steal.
	  * Thief side: grab progress bar, "RUN HOME!" timer + arrow beam home,
	    "KRAMPUS IS HUNTING YOU" warning.
	  * A replay-friendly feed line for everyone ("Bob STOLE Alice's
	    Golden Elf!") and the offline-earnings popup.
]]

local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Widgets = require(script.Parent:WaitForChild("Widgets", 20))

local StealFX = {}

local player = Players.LocalPlayer
local client: any = nil
local gui: ScreenGui = nil :: any
local calloutLabel: TextLabel = nil :: any
local calloutSub: TextLabel = nil :: any
local vignette: Frame = nil :: any
local thiefBar: Frame = nil :: any
local thiefLabel: TextLabel = nil :: any
local progress: Frame = nil :: any
local progressFill: Frame = nil :: any
local carryLabel: TextLabel = nil :: any
local feed: Frame = nil :: any
local homeBeam: Beam? = nil
local chaseBusy = false

--------------------------------------------------------------------------
-- Callouts
--------------------------------------------------------------------------
function StealFX.Callout(text: string, color: Color3?, sub: string?, sound: string?)
	calloutLabel.Text = text
	calloutLabel.TextColor3 = color or Color3.new(1, 1, 1)
	calloutSub.Text = sub or ""
	calloutLabel.Visible = true
	calloutSub.Visible = sub ~= nil
	calloutLabel.Size = UDim2.new(0.2, 0, 0.05, 0)
	calloutLabel.TextTransparency = 0
	TweenService:Create(calloutLabel, TweenInfo.new(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Size = UDim2.new(0.9, 0, 0.16, 0) }):Play()
	if sound then
		client.Audio.Play(sound)
	end
	local token = {}
	StealFX._token = token
	task.delay(2.6, function()
		if StealFX._token == token then
			TweenService:Create(calloutLabel, TweenInfo.new(0.5), { TextTransparency = 1 }):Play()
			task.wait(0.5)
			if StealFX._token == token then
				calloutLabel.Visible = false
				calloutSub.Visible = false
			end
		end
	end)
end

local function feedLine(text: string, big: boolean?)
	local label = Widgets.Label(feed, text, { Size = UDim2.new(1, 0, 0, big and 34 or 26), TextColor3 = big and Color3.fromRGB(255, 220, 90) or Color3.new(1, 1, 1), TextXAlignment = Enum.TextXAlignment.Left })
	Widgets.new("UITextSizeConstraint", { MaxTextSize = big and 26 or 18, Parent = label })
	task.delay(7, function()
		label:Destroy()
	end)
	local n = 0
	for _, c in ipairs(feed:GetChildren()) do
		if c:IsA("TextLabel") then
			n += 1
		end
	end
	if n > 5 then
		for _, c in ipairs(feed:GetChildren()) do
			if c:IsA("TextLabel") then
				c:Destroy()
				break
			end
		end
	end
end

--------------------------------------------------------------------------
-- Owner side
--------------------------------------------------------------------------
local pulseToken = nil
local function pulseRed(seconds: number)
	local token = {}
	pulseToken = token
	vignette.Visible = true
	task.spawn(function()
		local t0 = os.clock()
		while pulseToken == token and os.clock() - t0 < seconds do
			TweenService:Create(vignette, TweenInfo.new(0.35), { BackgroundTransparency = 0.55 }):Play()
			task.wait(0.35)
			TweenService:Create(vignette, TweenInfo.new(0.35), { BackgroundTransparency = 0.9 }):Play()
			task.wait(0.35)
		end
		if pulseToken == token then
			vignette.Visible = false
		end
	end)
end

local function characterOf(userId: number): Model?
	local p = Players:GetPlayerByUserId(userId)
	return p and p.Character or nil
end

-- Slow-motion chase camera on the thief (~2.5 s), then back to normal.
function StealFX.ChaseCam(thiefId: number)
	if chaseBusy or not client.GraphicsSettings.ChaseCam or not client.GraphicsSettings:Get().ChaseCam then
		return
	end
	local character = characterOf(thiefId)
	local target = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	local camera = workspace.CurrentCamera
	if not target or not camera then
		return
	end
	chaseBusy = true
	local oldType, oldFov = camera.CameraType, camera.FieldOfView
	camera.CameraType = Enum.CameraType.Scriptable
	local grade = Instance.new("ColorCorrectionEffect")
	grade.Name = "SAS_ChaseGrade"
	grade.Saturation = 0
	grade.Parent = Lighting
	TweenService:Create(grade, TweenInfo.new(0.4), { Saturation = -0.6, Contrast = 0.2, TintColor = Color3.fromRGB(255, 220, 220) }):Play()
	local startCF = camera.CFrame
	local function shot(): CFrame
		local pos = target.Position
		return CFrame.lookAt(pos + Vector3.new(10, 7, 10), pos + Vector3.new(0, 2, 0))
	end
	-- Swing in fast, then drift slowly (the "slow-mo" part), FOV punch.
	TweenService:Create(camera, TweenInfo.new(0.45, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { CFrame = shot(), FieldOfView = 45 }):Play()
	client.Audio.Chase(8)
	task.wait(0.45)
	local t0 = os.clock()
	while os.clock() - t0 < 2.2 and target.Parent do
		local pos = target.Position
		local a = (os.clock() - t0) * 0.35
		camera.CFrame = CFrame.lookAt(pos + Vector3.new(math.cos(a) * 12, 7, math.sin(a) * 12), pos + Vector3.new(0, 2, 0))
		task.wait()
	end
	TweenService:Create(camera, TweenInfo.new(0.35), { CFrame = startCF, FieldOfView = oldFov }):Play()
	TweenService:Create(grade, TweenInfo.new(0.35), { Saturation = 0, Contrast = 0 }):Play()
	task.wait(0.35)
	grade:Destroy()
	camera.CameraType = oldType
	chaseBusy = false
end

local function showThiefBar(text: string?, seconds: number?)
	if not text then
		thiefBar.Visible = false
		return
	end
	thiefBar.Visible = true
	thiefLabel.Text = text
	if seconds then
		task.delay(seconds, function()
			if thiefLabel.Text == text then
				thiefBar.Visible = false
			end
		end)
	end
end

--------------------------------------------------------------------------
-- Thief side
--------------------------------------------------------------------------
local function showProgress(duration: number)
	progress.Visible = true
	progressFill.Size = UDim2.fromScale(0, 1)
	local tween = TweenService:Create(progressFill, TweenInfo.new(duration, Enum.EasingStyle.Linear), { Size = UDim2.fromScale(1, 1) })
	tween:Play()
	StealFX._grab = tween
end

local function hideProgress()
	progress.Visible = false
	if StealFX._grab then
		StealFX._grab:Cancel()
	end
end

local function clearHomeBeam()
	if homeBeam then
		local a0, a1 = homeBeam.Attachment0, homeBeam.Attachment1
		homeBeam:Destroy()
		if a0 then
			a0:Destroy()
		end
		if a1 and a1.Parent then
			a1.Parent:Destroy()
		end
		homeBeam = nil
	end
end

-- A beam from the thief to their own base: "run this way!"
local function beamTo(x: number, z: number, color: Color3)
	clearHomeBeam()
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not root then
		return
	end
	local anchor = Instance.new("Part")
	anchor.Name = "SAS_BeamTarget"
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.CanQuery = false
	anchor.Transparency = 1
	anchor.Size = Vector3.new(1, 1, 1)
	anchor.CFrame = CFrame.new(x, 4, z)
	anchor.Parent = workspace
	local a0 = Instance.new("Attachment")
	a0.Parent = root
	local a1 = Instance.new("Attachment")
	a1.Parent = anchor
	local beam = Instance.new("Beam")
	beam.Attachment0 = a0
	beam.Attachment1 = a1
	beam.Width0 = 1.2
	beam.Width1 = 1.2
	beam.FaceCamera = true
	beam.Color = ColorSequence.new(color)
	beam.LightEmission = 1
	beam.Parent = root
	homeBeam = beam
end

local carryToken = nil
local function startCarryTimer(maxSeconds: number)
	local token = {}
	carryToken = token
	carryLabel.Visible = true
	task.spawn(function()
		local t0 = os.clock()
		while carryToken == token do
			local left = maxSeconds - (os.clock() - t0)
			if left <= 0 then
				break
			end
			carryLabel.Text = "RUN HOME!  " .. math.ceil(left) .. "s  (don't get tagged)"
			task.wait(0.2)
		end
		if carryToken == token then
			carryLabel.Visible = false
		end
	end)
end

local function stopCarry()
	carryToken = nil
	carryLabel.Visible = false
	clearHomeBeam()
end

--------------------------------------------------------------------------
local function onAlert(a)
	if type(a) ~= "table" then
		return
	end
	local name = a.Creature and GameMath.DisplayName(a.Creature, a.Mut) or "creature"
	if a.Kind == "Grab" then -- someone is grabbing MY creature
		client.Audio.Play("Siren")
		pulseRed(a.Duration or 3)
		showThiefBar("THIEF: " .. tostring(a.ThiefName) .. " is grabbing your " .. name .. "! TAG THEM!", (a.Duration or 3) + 1)
	elseif a.Kind == "Carry" then
		pulseRed(4)
		showThiefBar("CHASE " .. tostring(a.ThiefName) .. "! Tag them before they get home", a.MaxSeconds)
		client.Audio.Chase(a.MaxSeconds or 20)
		task.spawn(StealFX.ChaseCam, a.ThiefId)
	elseif a.Kind == "GrabCancel" then
		hideProgress()
		showThiefBar(nil)
		if a.Text then
			client.HUD.Toast(a.Text, "info")
		end
	elseif a.Kind == "Saved" then
		showThiefBar(nil)
		pulseToken = nil
		vignette.Visible = false
	elseif a.Kind == "Stolen" then
		showThiefBar(tostring(a.ThiefName) .. " stole your " .. name .. ". Tap REVENGE!", 5)
	elseif a.Kind == "GrabStart" then -- I'm grabbing
		client.Audio.Play("GrabStart")
		showProgress(a.Duration or 3)
	elseif a.Kind == "Carrying" then
		hideProgress()
		startCarryTimer(a.MaxSeconds or Config.Steal.MaxCarrySeconds)
		client.Audio.Chase(a.MaxSeconds or 20)
		local index = player:GetAttribute("BaseIndex")
		if index then
			local x, z = GameMath.BaseCenter(index)
			beamTo(x, z, Color3.fromRGB(120, 255, 140))
		end
	elseif a.Kind == "Delivered" then
		stopCarry()
	elseif a.Kind == "Returned" then
		hideProgress()
		stopCarry()
		StealFX.Callout(string.upper(a.Text or "It escaped!"), Color3.fromRGB(255, 120, 90), nil, "Tagged")
	elseif a.Kind == "Hunted" then
		client.HUD.Toast("KRAMPUS IS HUNTING YOU! RUN!", "error")
		client.Audio.Play("KrampusRoar")
	elseif a.Kind == "Feed" and type(a.Text) == "string" then
		feedLine(a.Text, a.Big)
	end
end

local function onCallout(c)
	if type(c) ~= "table" or type(c.Text) ~= "string" then
		return
	end
	local sub = c.Sub
	if c.By then
		sub = "by " .. tostring(c.By)
	end
	StealFX.Callout(c.Text, c.Color, sub, c.Sound)
	if c.Key == "Stolen" and c.ThiefId and c.Chase then
		task.spawn(StealFX.ChaseCam, c.ThiefId)
	end
end

local function offlinePopup(data)
	local frame = Widgets.new("Frame", { Size = UDim2.new(0, 420, 0, 220), Position = UDim2.new(0.5, -210, 0.5, -110), BackgroundColor3 = Config.UI.Colors.Panel, ZIndex = 8, Parent = gui })
	Widgets.Corner(frame, 20)
	Widgets.Stroke(frame, 4, Color3.fromRGB(120, 255, 140))
	Widgets.new("UISizeConstraint", { MaxSize = Vector2.new(420, 220), Parent = frame })
	Widgets.Label(frame, "WHILE YOU WERE AWAY", { Size = UDim2.new(0.9, 0, 0.2, 0), Position = UDim2.fromScale(0.05, 0.06), ZIndex = 9 })
	Widgets.Label(frame, "+$" .. Util.FormatCash(data.Cash or 0), { Size = UDim2.new(0.9, 0, 0.32, 0), Position = UDim2.fromScale(0.05, 0.27), TextColor3 = Config.UI.Colors.Cash, ZIndex = 9 })
	Widgets.Label(frame, "your creatures worked " .. Util.FormatLongTime(data.Seconds or 0) .. " (max " .. math.floor(Config.Income.Offline.CapSeconds / 3600) .. " h)", { Size = UDim2.new(0.9, 0, 0.13, 0), Position = UDim2.fromScale(0.05, 0.6), ZIndex = 9 })
	Widgets.Button(frame, "COLLECT!", Color3.fromRGB(70, 200, 110), function()
		frame:Destroy()
	end, { Size = UDim2.new(0.6, 0, 0.2, 0), Position = UDim2.fromScale(0.2, 0.76), ZIndex = 9 })
	client.Audio.Play("OfflineCash")
end

local function onEffect(kind, data)
	if kind == "OfflinePayout" and type(data) == "table" then
		offlinePopup(data)
	elseif kind == "Hatch" and type(data) == "table" then
		local def = GameMath.Creature(data.Creature)
		local rarity = def and GameMath.Rarity(def.Rarity)
		StealFX.Callout("HATCHED: " .. string.upper(GameMath.DisplayName(data.Creature, data.Mut)), rarity and rarity.Color, def and def.Rarity, "Hatch")
	end
end

-- Hide the Steal prompts on my own creatures (client-only change).
local function hideOwnPrompts()
	local map = workspace:FindFirstChild("Map")
	local bases = map and map:FindFirstChild("Bases")
	local index = player:GetAttribute("BaseIndex")
	local base = bases and index and bases:FindFirstChild("Base" .. index)
	local creatures = base and base:FindFirstChild("Creatures")
	if not creatures then
		return
	end
	for _, d in ipairs(creatures:GetDescendants()) do
		if d:IsA("ProximityPrompt") and d.Name == "StealPrompt" then
			d.Enabled = false
		end
	end
end

function StealFX:Start(c)
	client = c
	gui = Widgets.new("ScreenGui", { Name = "SAS_FX", ResetOnSpawn = false, IgnoreGuiInset = true, DisplayOrder = 5, Parent = player:WaitForChild("PlayerGui") })
	vignette = Widgets.new("Frame", { Size = UDim2.fromScale(1, 1), BackgroundColor3 = Color3.fromRGB(255, 0, 30), BackgroundTransparency = 0.9, Visible = false, Parent = gui })
	calloutLabel = Widgets.Label(gui, "", { Size = UDim2.new(0.9, 0, 0.16, 0), Position = UDim2.fromScale(0.5, 0.36), AnchorPoint = Vector2.new(0.5, 0.5), Visible = false })
	Widgets.new("UITextSizeConstraint", { MaxTextSize = 90, Parent = calloutLabel })
	calloutSub = Widgets.Label(gui, "", { Size = UDim2.new(0.6, 0, 0.06, 0), Position = UDim2.fromScale(0.5, 0.47), AnchorPoint = Vector2.new(0.5, 0.5), Visible = false })
	thiefBar = Widgets.new("Frame", { Size = UDim2.new(0, 560, 0, 50), Position = UDim2.new(0.5, -280, 0, 150), BackgroundColor3 = Color3.fromRGB(200, 30, 50), Visible = false, Parent = gui })
	Widgets.Corner(thiefBar, 12)
	Widgets.new("UISizeConstraint", { MaxSize = Vector2.new(560, 50), Parent = thiefBar })
	thiefLabel = Widgets.Label(thiefBar, "", { Size = UDim2.new(0.96, 0, 0.8, 0), Position = UDim2.fromScale(0.02, 0.1) })
	progress = Widgets.new("Frame", { Size = UDim2.new(0, 320, 0, 30), Position = UDim2.new(0.5, -160, 1, -150), BackgroundColor3 = Color3.fromRGB(30, 30, 50), Visible = false, Parent = gui })
	Widgets.Corner(progress, 10)
	progressFill = Widgets.new("Frame", { Size = UDim2.fromScale(0, 1), BackgroundColor3 = Color3.fromRGB(230, 60, 80), Parent = progress })
	Widgets.Corner(progressFill, 10)
	Widgets.Label(progress, "GRABBING... stay close!", { ZIndex = 2 })
	carryLabel = Widgets.Label(gui, "", { Size = UDim2.new(0.6, 0, 0, 44), Position = UDim2.new(0.2, 0, 0, 210), TextColor3 = Color3.fromRGB(120, 255, 140), Visible = false })
	feed = Widgets.new("Frame", { Size = UDim2.new(0, 360, 0, 180), Position = UDim2.new(0, 170, 1, -200), BackgroundTransparency = 1, Parent = gui })
	Widgets.new("UIListLayout", { Padding = UDim.new(0, 2), VerticalAlignment = Enum.VerticalAlignment.Bottom, Parent = feed })

	Remotes.Event("StealAlert").OnClientEvent:Connect(onAlert)
	Remotes.Event("Callout").OnClientEvent:Connect(onCallout)
	Remotes.Event("Effect").OnClientEvent:Connect(onEffect)
	task.spawn(function()
		while gui.Parent do
			hideOwnPrompts()
			task.wait(1)
		end
	end)
	StealFX.HideOwnPrompts = hideOwnPrompts
	-- Revenge: a red beam to the thief's base while the buff lasts.
	c.State.Changed:Connect(function(profile)
		local target = profile and profile.Revenge
		if target and target.BaseIndex and not player:GetAttribute("Carrying") then
			local x, z = GameMath.BaseCenter(target.BaseIndex)
			beamTo(x, z, Color3.fromRGB(255, 60, 70))
			task.delay(math.max(1, target.Until - c.State.Now()), function()
				if not player:GetAttribute("Carrying") then
					clearHomeBeam()
				end
			end)
		end
	end)
end

return StealFX
