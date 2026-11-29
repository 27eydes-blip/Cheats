--[[
	WorldClient  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > WorldClient

	Everything the local player sees in the 3D world that does not need the
	server. All of it follows the Low / Medium / High graphics preset:

	  * the bright snowy day look and the dark Blizzard Night (sky, fog, tint)
	  * falling snow around the camera
	  * twinkling string lights; parts tagged "Detail" hidden on Low
	  * creatures in bases bob a little; mutated ones sparkle
	  * nest countdowns ("0:32" / "READY!")
	  * prompts: you can't "steal" your own creatures or use other players'
	    lock pads and nests; the egg shop / nest prompts open the Eggs window
	  * the green "run home" arrow while carrying, the red revenge arrow, and
	    the red "Krampus is hunting YOU" warning
]]

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")
local ProximityPromptService = game:GetService("ProximityPromptService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local WorldClient = {}

local Client
local player = Players.LocalPlayer
local map: Instance? = nil
local snowPart: Part? = nil
local snowEmitter: ParticleEmitter? = nil
local bloom: BloomEffect? = nil
local tint: ColorCorrectionEffect? = nil
local atmosphere: Atmosphere? = nil
local bobbing: { [BasePart]: CFrame } = {} -- Root -> resting CFrame
local promptDistance: { [ProximityPrompt]: number } = {} -- original MaxActivationDistance
local homeBeam: Beam? = nil
local revengeBeam: Beam? = nil

local DAY = { ClockTime = 13.5, Brightness = 2.6, Ambient = Color3.fromRGB(150, 160, 190), OutdoorAmbient = Color3.fromRGB(170, 180, 210), FogColor = Color3.fromRGB(215, 230, 250), FogEnd = 900 }
local NIGHT = { ClockTime = 0, Brightness = 1.1, Ambient = Color3.fromRGB(60, 70, 120), OutdoorAmbient = Color3.fromRGB(50, 60, 110), FogColor = Color3.fromRGB(40, 50, 90), FogEnd = 260 }

local function preset()
	return Client.GraphicsSettings:Get()
end

--------------------------------------------------------------------------
-- Sky: day <-> Blizzard Night
--------------------------------------------------------------------------
local function applySky(instant: boolean)
	local night = Remotes.GameState():GetAttribute("Night") == true
	local quality = preset()
	local goal = table.clone(night and NIGHT or DAY)
	if not quality.NightFog then
		goal.FogEnd = 2000
	end
	local seconds = (instant or not quality.PostEffects) and 0 or 3
	if seconds == 0 then
		for key, value in pairs(goal) do
			(Lighting :: any)[key] = value
		end
	else
		TweenService:Create(Lighting, TweenInfo.new(seconds), goal):Play()
	end
	Lighting.GlobalShadows = quality.Shadows
	if bloom then
		bloom.Enabled = quality.PostEffects
	end
	if tint then
		tint.Enabled = quality.PostEffects
		local color = night and Color3.fromRGB(190, 205, 255) or Color3.fromRGB(255, 255, 255)
		TweenService:Create(tint, TweenInfo.new(math.max(0.1, seconds)), { TintColor = color, Saturation = night and -0.15 or 0.08 }):Play()
	end
	if atmosphere then
		atmosphere.Density = (quality.NightFog and night) and 0.42 or 0.25
	end
	if snowEmitter then
		-- A blizzard: three times the snow, blowing sideways.
		snowEmitter.Rate = quality.SnowRate * (night and 3 or 1)
		snowEmitter.Acceleration = night and Vector3.new(14, -6, 4) or Vector3.new(1, -3, 0)
	end
end

local function buildSky()
	local newBloom = Instance.new("BloomEffect")
	newBloom.Intensity = 0.5
	newBloom.Size = 22
	newBloom.Threshold = 1.1
	newBloom.Parent = Lighting
	bloom = newBloom
	local newTint = Instance.new("ColorCorrectionEffect")
	newTint.Parent = Lighting
	tint = newTint
	atmosphere = Lighting:FindFirstChildOfClass("Atmosphere")
	if not atmosphere then
		local created = Instance.new("Atmosphere")
		created.Density = 0.25
		created.Color = Color3.fromRGB(220, 232, 255)
		created.Decay = Color3.fromRGB(180, 200, 240)
		created.Haze = 1
		created.Parent = Lighting
		atmosphere = created
	end

	-- Snow: one emitter on an invisible part that follows the camera.
	local part = Instance.new("Part")
	part.Name = "SAS_Snow"
	part.Size = Vector3.new(120, 1, 120)
	part.Anchored = true
	part.CanCollide = false
	part.CanQuery = false
	part.CanTouch = false
	part.Transparency = 1
	local emitter = Instance.new("ParticleEmitter")
	emitter.Texture = "rbxasset://textures/particles/sparkles_main.dds"
	emitter.Size = NumberSequence.new(0.35)
	emitter.Lifetime = NumberRange.new(5, 7)
	emitter.Speed = NumberRange.new(6, 10)
	emitter.EmissionDirection = Enum.NormalId.Bottom
	emitter.SpreadAngle = Vector2.new(12, 12)
	emitter.Color = ColorSequence.new(Color3.fromRGB(255, 255, 255))
	emitter.LightEmission = 0.4
	emitter.Parent = part
	part.Parent = workspace
	snowPart, snowEmitter = part, emitter
end

--------------------------------------------------------------------------
-- Detail + twinkle lights
--------------------------------------------------------------------------
local function applyDetail()
	local hide = preset().HideDetail
	for _, part in ipairs(CollectionService:GetTagged("Detail")) do
		if part:IsA("BasePart") then
			part.LocalTransparencyModifier = hide and 1 or 0
		end
	end
end

local LIGHT_COLORS = { Color3.fromRGB(214, 48, 49), Color3.fromRGB(255, 205, 60), Color3.fromRGB(80, 200, 120), Color3.fromRGB(90, 160, 255), Color3.fromRGB(255, 255, 255) }
local function twinkle()
	local perStep = preset().TwinklePerStep
	if perStep <= 0 then
		return
	end
	local bulbs = CollectionService:GetTagged("TwinkleLight")
	for _ = 1, math.min(perStep, #bulbs) do
		local bulb = bulbs[math.random(1, #bulbs)]
		if bulb:IsA("BasePart") then
			local color = LIGHT_COLORS[math.random(1, #LIGHT_COLORS)]
			bulb.Color = color
			local light = bulb:FindFirstChildOfClass("PointLight")
			if light then
				light.Color = color
			end
		end
	end
end

--------------------------------------------------------------------------
-- Creatures: bob, sparkles, prompts
--------------------------------------------------------------------------
local MUTATION_SPARKLE = "MutationSparkle"

-- Makes a prompt usable or not for THIS player without touching Enabled
-- (the server owns Enabled; a local change could get stuck).
local function setUsable(prompt: Instance?, usable: boolean)
	if prompt and prompt:IsA("ProximityPrompt") then
		if not promptDistance[prompt] then
			promptDistance[prompt] = prompt.MaxActivationDistance
		end
		prompt.MaxActivationDistance = usable and promptDistance[prompt] or 0
	end
end


local function decorateCreature(model: Instance)
	if not model:IsA("Model") then
		return
	end
	local root = model.PrimaryPart or model:FindFirstChild("Root")
	if not root or not root:IsA("BasePart") then
		return
	end
	-- Your own creatures can't be "stolen".
	local prompt = root:FindFirstChild("StealPrompt")
	if model:GetAttribute("OwnerId") == player.UserId then
		setUsable(prompt, false)
	end
	if model:GetAttribute("Slot") and root.Anchored then
		bobbing[root] = root.CFrame
	end
	local mutation = Config.GetMutation(model:GetAttribute("Mutation"))
	if mutation and preset().MutationSparkles and not root:FindFirstChild(MUTATION_SPARKLE) then
		local sparkle = Instance.new("ParticleEmitter")
		sparkle.Name = MUTATION_SPARKLE
		sparkle.Texture = "rbxasset://textures/particles/sparkles_main.dds"
		sparkle.Color = ColorSequence.new(mutation.Color)
		sparkle.Size = NumberSequence.new(0.5, 0)
		sparkle.Lifetime = NumberRange.new(0.8, 1.4)
		sparkle.Rate = 4 + mutation.Mult
		sparkle.Speed = NumberRange.new(2, 4)
		sparkle.SpreadAngle = Vector2.new(180, 180)
		sparkle.LightEmission = 0.8
		sparkle.Parent = root
	end
end

local function bobCreatures(now: number)
	local distance = preset().CreatureBobDistance
	local camera = workspace.CurrentCamera
	if not camera then
		return
	end
	local eye = camera.CFrame.Position
	for root, rest in pairs(bobbing) do
		if not root.Parent or not root.Anchored then
			bobbing[root] = nil
		elseif distance > 0 and (rest.Position - eye).Magnitude < distance then
			local phase = rest.Position.X * 0.37 + rest.Position.Z * 0.11
			root.CFrame = rest * CFrame.new(0, math.abs(math.sin(now * 2.2 + phase)) * 0.45, 0) * CFrame.Angles(0, math.sin(now * 1.1 + phase) * 0.12, 0)
		elseif root.CFrame ~= rest then
			root.CFrame = rest
		end
	end
end

-- Other players' lock pads and nests are not for you.
local function fixBasePrompts()
	local bases = map and map:FindFirstChild("Bases")
	if not bases then
		return
	end
	for _, base in ipairs(bases:GetChildren()) do
		local mine = base:GetAttribute("OwnerId") == player.UserId
		local pad = base:FindFirstChild("LockPad")
		local lockPrompt = pad and pad:FindFirstChild("LockPrompt")
		setUsable(lockPrompt, mine)
		local nests = base:FindFirstChild("Nests")
		if nests then
			for _, bowl in ipairs(nests:GetChildren()) do
				local nestPrompt = bowl:FindFirstChild("NestPrompt")
				setUsable(nestPrompt, mine)
				-- Countdown above every planted egg.
				local label = bowl:FindFirstChild("NestGui") and bowl.NestGui:FindFirstChild("Label")
				local eggId = bowl:GetAttribute("Egg")
				local readyAt = bowl:GetAttribute("ReadyAt")
				if label and label:IsA("TextLabel") then
					local egg = Config.GetEgg(eggId)
					if egg and type(readyAt) == "number" then
						local left = readyAt - workspace:GetServerTimeNow()
						label.Text = left > 0 and string.format("%s %s\n%s", egg.Icon, egg.Name, Util.FormatTime(left)) or (egg.Icon .. " READY!\n🐣 Hatch me")
					else
						label.Text = ""
					end
				end
			end
		end
	end
end

--------------------------------------------------------------------------
-- Arrows (beams from your character to a base)
--------------------------------------------------------------------------
local function baseFloor(index: number): BasePart?
	local bases = map and map:FindFirstChild("Bases")
	local base = bases and bases:FindFirstChild("Base" .. index)
	local floor = base and base:FindFirstChild("Floor")
	return floor and floor:IsA("BasePart") and floor or nil
end

local function makeBeam(color: Color3, target: BasePart): Beam?
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root then
		return nil
	end
	local a0 = Instance.new("Attachment")
	a0.Name = "SAS_BeamStart"
	a0.Parent = root
	local a1 = Instance.new("Attachment")
	a1.Name = "SAS_BeamEnd"
	a1.Position = Vector3.new(0, 3, 0)
	a1.Parent = target
	local beam = Instance.new("Beam")
	beam.Attachment0 = a0
	beam.Attachment1 = a1
	beam.Color = ColorSequence.new(color)
	beam.Width0 = 2.5
	beam.Width1 = 2.5
	beam.FaceCamera = true
	beam.LightEmission = 1
	beam.Transparency = NumberSequence.new(0.15)
	beam.Parent = root
	return beam
end

local function dropBeam(beam: Beam?)
	if beam then
		if beam.Attachment0 then
			beam.Attachment0:Destroy()
		end
		if beam.Attachment1 then
			beam.Attachment1:Destroy()
		end
		beam:Destroy()
	end
end

local function updateArrows()
	-- Green: home, while carrying.
	local carrying = (player:GetAttribute("Carrying") or "") ~= ""
	local homeIndex = player:GetAttribute("BaseIndex") or 0
	if carrying and not (homeBeam and homeBeam.Parent) then
		local floor = baseFloor(homeIndex)
		homeBeam = floor and makeBeam(Color3.fromRGB(90, 255, 130), floor) or nil
	elseif not carrying and homeBeam then
		dropBeam(homeBeam)
		homeBeam = nil
	end
	-- Red: the base of the player you are taking revenge on.
	local revengeIndex = player:GetAttribute("RevengeBase") or 0
	local wanted = revengeIndex > 0 and not carrying
	if wanted and not (revengeBeam and revengeBeam.Parent) then
		local floor = baseFloor(revengeIndex)
		revengeBeam = floor and makeBeam(Color3.fromRGB(255, 70, 70), floor) or nil
	elseif not wanted and revengeBeam then
		dropBeam(revengeBeam)
		revengeBeam = nil
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function WorldClient:Init(client)
	Client = client
	map = workspace:WaitForChild("Map", 20)
	buildSky()
end

function WorldClient:Start()
	applySky(true)
	applyDetail()
	Remotes.GameState():GetAttributeChangedSignal("Night"):Connect(function()
		applySky(false)
	end)
	Client.GraphicsSettings.Changed:Connect(function(key)
		if key == "Quality" then
			applySky(true)
			applyDetail()
		end
	end)

	for _, model in ipairs(CollectionService:GetTagged("Creature")) do
		decorateCreature(model)
	end
	CollectionService:GetInstanceAddedSignal("Creature"):Connect(function(model)
		task.defer(decorateCreature, model) -- attributes and prompt are set right after the tag
		task.delay(0.5, decorateCreature, model)
	end)
	CollectionService:GetInstanceAddedSignal("Detail"):Connect(applyDetail)

	-- The egg shop and nest prompts open the Eggs window on this client.
	ProximityPromptService.PromptTriggered:Connect(function(prompt)
		if prompt.Name == "ShopPrompt" or prompt.Name == "NestPrompt" then
			Client.UIController:Open("Eggs")
		end
	end)

	Remotes.Event("Effect").OnClientEvent:Connect(function(kind, data)
		if kind == "KrampusHunt" and type(data) == "table" and data.TargetId == player.UserId then
			Client.CameraFX:Shake(1, 0.8)
			Client.CalloutUI:Show({ Text = "😈 KRAMPUS IS HUNTING YOU!", Sub = "He is faster than you. Get home NOW!", Color = Color3.fromRGB(255, 70, 70), Sound = "KrampusRoar", Kind = "NightWarn" })
		elseif kind == "Hatch" and type(data) == "table" and data.BaseIndex == player:GetAttribute("BaseIndex") then
			Client.SoundController:Play("EggCrack")
			Client.CameraFX:Punch(6)
		elseif kind == "Bought" then
			Client.UIController:PulseCash()
		elseif kind == "Lasers" then
			Client.SoundController:Play("LaserZap")
		end
	end)

	RunService.RenderStepped:Connect(function()
		local camera = workspace.CurrentCamera
		if camera and snowPart then
			snowPart.CFrame = CFrame.new(camera.CFrame.Position + Vector3.new(0, 34, 0))
		end
		bobCreatures(os.clock())
	end)

	task.spawn(function()
		while true do
			pcall(twinkle)
			pcall(fixBasePrompts)
			pcall(updateArrows)
			task.wait(0.5)
		end
	end)
	player.CharacterAdded:Connect(function()
		homeBeam, revengeBeam = nil, nil -- they lived on the old character
	end)
end

return WorldClient
