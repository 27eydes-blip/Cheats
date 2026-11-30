--[[
	WorldFX  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > WorldFX

	Christmas wonderland look, all client-side and preset-aware:
	  * bright snowy day lighting + falling snow around the camera,
	  * Blizzard Night: the sky darkens, fog + heavy snow roll in (tweened),
	    music switches to the night layer,
	  * twinkling string lights (tag "TwinkleLight"; off on Low),
	  * countdown billboards over your own nursery pots.
]]

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local WorldFX = {}

local player = Players.LocalPlayer
local client: any = nil
local snowPart: BasePart? = nil
local snow: ParticleEmitter? = nil
local atmosphere: Atmosphere? = nil
local isNight = false

local DAY = { ClockTime = 14.5, Brightness = 2.4, Ambient = Color3.fromRGB(150, 160, 190), OutdoorAmbient = Color3.fromRGB(170, 180, 210), FogEnd = 900, FogColor = Color3.fromRGB(220, 232, 255) }
local NIGHT = { ClockTime = 0.5, Brightness = 0.6, Ambient = Color3.fromRGB(60, 70, 120), OutdoorAmbient = Color3.fromRGB(70, 80, 140), FogEnd = 260, FogColor = Color3.fromRGB(70, 80, 140) }

local function applySky(night: boolean, instant: boolean?)
	local goal = night and NIGHT or DAY
	if instant then
		for k, v in pairs(goal) do
			(Lighting :: any)[k] = v
		end
	else
		TweenService:Create(Lighting, TweenInfo.new(4), goal):Play()
	end
	if atmosphere then
		TweenService:Create(atmosphere, TweenInfo.new(4), { Density = night and 0.45 or 0.25, Haze = night and 2.5 or 1 }):Play()
	end
	local preset = client.GraphicsSettings:Get()
	if snow then
		snow.Rate = preset.SnowRate * (night and 3 or 1)
		snow.Speed = night and NumberRange.new(14, 22) or NumberRange.new(4, 7)
	end
	client.Audio.SetMood(night and "Night" or "Day")
end

local function makeSnow()
	local p = Instance.new("Part")
	p.Name = "SAS_Snow"
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.Transparency = 1
	p.Size = Vector3.new(120, 1, 120)
	p.Parent = workspace
	local e = Instance.new("ParticleEmitter")
	e.Texture = "rbxasset://textures/particles/sparkles_main.dds"
	e.Color = ColorSequence.new(Color3.new(1, 1, 1))
	e.Size = NumberSequence.new(0.25)
	e.Lifetime = NumberRange.new(6, 9)
	e.Speed = NumberRange.new(4, 7)
	e.SpreadAngle = Vector2.new(15, 15)
	e.Acceleration = Vector3.new(1, -2, 0)
	e.EmissionDirection = Enum.NormalId.Bottom
	e.LightEmission = 0.4
	e.Parent = p
	snowPart, snow = p, e
end

local function twinkle()
	local preset = client.GraphicsSettings:Get()
	if not preset.Twinkle then
		return
	end
	local lights = CollectionService:GetTagged("TwinkleLight")
	for _ = 1, math.min(10, #lights) do
		local part = lights[math.random(1, #lights)]
		if part:IsA("BasePart") then
			part.Transparency = part.Transparency > 0 and 0 or 0.6
		end
	end
end

local potGuis: { [Instance]: TextLabel } = {}
local function updatePots()
	local map = workspace:FindFirstChild("Map")
	local index = player:GetAttribute("BaseIndex")
	local base = map and index and map:FindFirstChild("Bases") and map.Bases:FindFirstChild("Base" .. index)
	local pots = base and base:FindFirstChild("Pots")
	if not pots then
		return
	end
	local now = client.State.Now()
	for _, pot in ipairs(pots:GetChildren()) do
		if pot:IsA("BasePart") and pot:GetAttribute("Pot") then
			local hatchAt = pot:GetAttribute("HatchAt")
			local label = potGuis[pot]
			if hatchAt and not label then
				local gui = Instance.new("BillboardGui")
				gui.Size = UDim2.fromScale(5, 1.6)
				gui.StudsOffset = Vector3.new(0, 5.5, 0)
				gui.MaxDistance = 60
				gui.Adornee = pot
				gui.Parent = pot
				local l = Instance.new("TextLabel")
				l.Size = UDim2.fromScale(1, 1)
				l.BackgroundTransparency = 1
				l.TextScaled = true
				l.Font = Enum.Font.FredokaOne
				l.TextColor3 = Color3.new(1, 1, 1)
				l.TextStrokeTransparency = 0
				l.Parent = gui
				potGuis[pot] = l
				label = l
			end
			if label then
				if not hatchAt then
					(label.Parent :: Instance):Destroy()
					potGuis[pot] = nil
				else
					local state = GameMath.PotState({ Egg = pot:GetAttribute("Egg"), HatchAt = hatchAt }, now)
					label.Text = state == "Ready" and "READY! Open NURSERY" or Util.FormatLongTime(hatchAt - now)
					label.TextColor3 = state == "Ready" and Color3.fromRGB(255, 220, 80) or Color3.new(1, 1, 1)
				end
			end
		end
	end
end

-- One 0.1 s step (snow follows the camera, twinkle, pot timers).
function WorldFX.Tick(tick: number)
	local camera = workspace.CurrentCamera
	if snowPart and camera then
		snowPart.CFrame = CFrame.new(camera.CFrame.Position + Vector3.new(0, 40, 0))
	end
	if tick % 3 == 0 then
		twinkle()
	end
	if tick % 5 == 0 then
		updatePots()
	end
end

function WorldFX:Start(c)
	client = c
	local existing = Lighting:FindFirstChildOfClass("Atmosphere")
	if existing then
		atmosphere = existing
	else
		local a = Instance.new("Atmosphere")
		a.Color = Color3.fromRGB(210, 225, 255)
		a.Decay = Color3.fromRGB(140, 160, 220)
		a.Density = 0.25
		a.Haze = 1
		a.Parent = Lighting
		atmosphere = a
	end
	makeSnow()
	local state = Remotes.GameState()
	isNight = state:GetAttribute("Phase") == "Night"
	applySky(isNight, true)
	state:GetAttributeChangedSignal("Phase"):Connect(function()
		local night = state:GetAttribute("Phase") == "Night"
		if night ~= isNight then
			isNight = night
			applySky(night)
		end
	end)
	c.GraphicsSettings.Changed:Connect(function(key)
		if key == "Quality" then
			applySky(isNight, true)
		end
	end)
	task.spawn(function()
		local tick = 0
		while true do
			tick += 1
			WorldFX.Tick(tick)
			task.wait(0.1)
		end
	end)
end

return WorldFX
