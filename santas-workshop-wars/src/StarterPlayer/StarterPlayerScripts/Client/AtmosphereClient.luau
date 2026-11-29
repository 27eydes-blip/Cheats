--[[
	AtmosphereClient  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > AtmosphereClient

	Client half of the snow globe (all local, nothing is sent to the server):
	  * Gentle snowfall that follows the camera, sparkly glints on the snow.
	  * Random snow gusts, and heavy snow during the blizzard event.
	  * Northern lights: rippling green / pink / teal ribbons in the sky.
	  * Twinkling string lights (parts tagged "TwinkleLight").
	  * Bobbing floating lanterns ("FloatingLantern"), spinning gears and the
	    spinning tree star ("Spinner" / "SpinModel").
	  * A swirling magical glow spiralling around the center tree.
	  * Snow puffs at players' feet while they walk.
	  * Trees (TreeBuilder): ornaments/bulbs/lights only on nearby trees,
	    filler tiers hidden on Low, a gentle wind sway on the top tiers of
	    trees near you (one looping tween per part, started/stopped by
	    distance), the center star's slow pulsing glow, warm twinkle.
	Everything respects the graphics quality setting.
]]

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local AtmosphereClient = {}

local Client
local fxFolder: Folder
local snowPart: Part
local snowEmitter: ParticleEmitter
local glintPart: Part
local glintEmitter: ParticleEmitter
local auroraBeams: { Beam } = {}
local twinkles: { BasePart } = {}
local twinkleIndex: { [BasePart]: number } = {}
local lanterns: { [BasePart]: { Base: CFrame, Phase: number } } = {}
local spinners: { [BasePart]: { Speed: number, AxisY: boolean } } = {}
local spinModels: { [Model]: boolean } = {}
local swirls: { BasePart } = {}
local puffs: { [Model]: { Emitter: ParticleEmitter, Humanoid: Humanoid, Root: BasePart } } = {}
local treeInfo = { Height = Config.Map.CenterTreeHeight, BaseRadius = 17, TrunkHeight = 8.7 }

local finalTint: ColorCorrectionEffect? = nil
local savedAmbient: Color3? = nil
local finalOn = false
local WIND = Vector3.new(2, -1, 1)
local snowBoost = 1 -- multiplied into the snow rate (gusts, bursts)

local TWINKLE_COLORS = {
	Color3.fromRGB(255, 50, 60),
	Color3.fromRGB(60, 230, 100),
	Color3.fromRGB(255, 205, 60),
	Color3.fromRGB(240, 245, 255),
	Color3.fromRGB(80, 160, 255),
}

local WARM_COLORS = {
	Color3.fromRGB(255, 214, 110),
	Color3.fromRGB(255, 244, 214),
	Color3.fromRGB(255, 120, 80),
	Color3.fromRGB(255, 170, 70),
}
local warmBulbs: { [BasePart]: boolean } = {}
local treeDetailParts: { [Instance]: boolean } = {} -- lit/unlit by tree LOD, not by applyLightQuality

local function quality()
	return Client.GraphicsSettings:Get()
end

local function localPart(name: string, size: Vector3): Part
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.Transparency = 1
	p.Size = size
	p.Parent = fxFolder
	return p
end

--------------------------------------------------------------------------
-- Snow
--------------------------------------------------------------------------
local function createSnow()
	snowPart = localPart("SnowCloud", Vector3.new(150, 1, 150))
	snowEmitter = Instance.new("ParticleEmitter")
	snowEmitter.Name = "Snowfall"
	snowEmitter.Texture = Config.Textures.Snow
	snowEmitter.Shape = Enum.ParticleEmitterShape.Box
	snowEmitter.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume
	snowEmitter.EmissionDirection = Enum.NormalId.Bottom
	snowEmitter.Lifetime = NumberRange.new(5, 6.5)
	snowEmitter.Speed = NumberRange.new(6, 9)
	snowEmitter.SpreadAngle = Vector2.new(20, 20)
	snowEmitter.Acceleration = WIND
	snowEmitter.Drag = 0.3
	snowEmitter.RotSpeed = NumberRange.new(-60, 60)
	snowEmitter.Rotation = NumberRange.new(0, 360)
	snowEmitter.LightEmission = 0.35
	snowEmitter.LightInfluence = 0.6
	snowEmitter.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0.28, 0.12),
		NumberSequenceKeypoint.new(1, 0.22, 0.1),
	})
	snowEmitter.Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 1),
		NumberSequenceKeypoint.new(0.08, 0.05),
		NumberSequenceKeypoint.new(0.85, 0.2),
		NumberSequenceKeypoint.new(1, 1),
	})
	snowEmitter.Color = ColorSequence.new(Color3.fromRGB(255, 255, 255), Color3.fromRGB(205, 225, 255))
	snowEmitter.Parent = snowPart

	glintPart = localPart("SnowGlints", Vector3.new(90, 0.2, 90))
	glintEmitter = Instance.new("ParticleEmitter")
	glintEmitter.Name = "Glints"
	glintEmitter.Texture = Config.Textures.Sparkle
	glintEmitter.Shape = Enum.ParticleEmitterShape.Box
	glintEmitter.Lifetime = NumberRange.new(0.6, 1.2)
	glintEmitter.Speed = NumberRange.new(0, 0)
	glintEmitter.LightEmission = 1
	glintEmitter.Rate = 10
	glintEmitter.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0),
		NumberSequenceKeypoint.new(0.5, 0.22),
		NumberSequenceKeypoint.new(1, 0),
	})
	glintEmitter.Color = ColorSequence.new(Color3.fromRGB(220, 240, 255))
	glintEmitter.Parent = glintPart
end

local function applySnowRate()
	local preset = quality()
	local rate = preset.SnowRate * snowBoost
	if Remotes.GameState():GetAttribute("Blizzard") then
		if Client.GraphicsSettings.Quality == "Low" then
			rate *= 2
		else
			rate *= 3
		end
	end
	snowEmitter.Rate = math.min(rate, 450)
	glintEmitter.Enabled = preset.GroundSparkles
end

local function applyBlizzard()
	local on = Remotes.GameState():GetAttribute("Blizzard") == true
	local info = TweenInfo.new(4, Enum.EasingStyle.Sine)
	if on then
		snowEmitter.Speed = NumberRange.new(12, 18)
		TweenService:Create(snowEmitter, info, { Acceleration = Vector3.new(18, -4, 8) }):Play()
	else
		snowEmitter.Speed = NumberRange.new(6, 9)
		TweenService:Create(snowEmitter, info, { Acceleration = WIND }):Play()
	end
	applySnowRate()
end

-- A snow gust: wind swings around for a few seconds.
local function gust()
	if Remotes.GameState():GetAttribute("Blizzard") then
		return
	end
	local angle = math.random() * math.pi * 2
	local push = Vector3.new(math.cos(angle) * 14, -2, math.sin(angle) * 14)
	TweenService:Create(snowEmitter, TweenInfo.new(1.5, Enum.EasingStyle.Sine), { Acceleration = push }):Play()
	snowBoost = 1.6
	applySnowRate()
	Client.MusicController:Gust()
	task.delay(4, function()
		snowBoost = 1
		-- A blizzard that started during the gust owns the wind now.
		if Remotes.GameState():GetAttribute("Blizzard") then
			applySnowRate()
			return
		end
		TweenService:Create(snowEmitter, TweenInfo.new(2.5, Enum.EasingStyle.Sine), { Acceleration = WIND }):Play()
		applySnowRate()
	end)
end

-- Extra heavy snowfall for a moment (round end celebration).
function AtmosphereClient:SnowBurst(seconds: number)
	snowBoost = 3
	applySnowRate()
	task.delay(seconds, function()
		snowBoost = 1
		applySnowRate()
	end)
end

--------------------------------------------------------------------------
-- Northern lights
--------------------------------------------------------------------------
local AURORA_HUES = { 0.38, 0.47, 0.86, 0.42, 0.52 }

local function createAurora()
	local anchor = localPart("AuroraAnchor", Vector3.new(1, 1, 1))
	anchor.CFrame = CFrame.new()
	local radius = 520
	for i = 1, #AURORA_HUES do
		local a0 = math.rad(-150 + i * 28)
		local a1 = a0 + math.rad(55 + math.random(0, 25))
		local height = 230 + i * 18
		local att0 = Instance.new("Attachment")
		att0.Position = Vector3.new(math.cos(a0) * radius, height, math.sin(a0) * radius)
		att0.Parent = anchor
		local att1 = Instance.new("Attachment")
		att1.Position = Vector3.new(math.cos(a1) * radius, height + math.random(-30, 30), math.sin(a1) * radius)
		att1.Parent = anchor

		local beam = Instance.new("Beam")
		beam.Name = "Aurora" .. i
		beam.Attachment0 = att0
		beam.Attachment1 = att1
		beam.Segments = 40
		beam.Width0 = 150
		beam.Width1 = 120
		beam.FaceCamera = true
		beam.LightEmission = 1
		beam.LightInfluence = 0
		beam.Brightness = 3
		beam.CurveSize0 = 120
		beam.CurveSize1 = -90
		beam:SetAttribute("Hue", AURORA_HUES[i])
		beam.Parent = anchor
		table.insert(auroraBeams, beam)
	end
end

local function animateAurora(t: number)
	for i, beam in ipairs(auroraBeams) do
		local hue = (beam:GetAttribute("Hue") + math.sin(t * 0.05 + i) * 0.06) % 1
		if finalOn then
			hue = (0.02 + i * 0.025 + math.sin(t * 0.3 + i) * 0.02) % 1 -- red-gold aurora in the final minute
		end
		beam.CurveSize0 = 120 + math.sin(t * 0.3 + i) * 70
		beam.CurveSize1 = -90 + math.cos(t * 0.23 + i * 1.7) * 70
		beam.Color = ColorSequence.new({
			ColorSequenceKeypoint.new(0, Color3.fromHSV(hue, 0.75, 1)),
			ColorSequenceKeypoint.new(0.5, Color3.fromHSV((hue + 0.06) % 1, 0.6, 1)),
			ColorSequenceKeypoint.new(1, Color3.fromHSV((hue + 0.4) % 1, 0.6, 1)),
		})
		beam.Transparency = NumberSequence.new({
			NumberSequenceKeypoint.new(0, 1),
			NumberSequenceKeypoint.new(0.2, 0.55 + math.sin(t * 0.9 + i) * 0.15),
			NumberSequenceKeypoint.new(0.5, 0.45 + math.sin(t * 0.6 + i * 2) * 0.2),
			NumberSequenceKeypoint.new(0.8, 0.6 + math.cos(t * 0.8 + i) * 0.15),
			NumberSequenceKeypoint.new(1, 1),
		})
	end
end

--------------------------------------------------------------------------
-- Twinkling lights
--------------------------------------------------------------------------
local function addTwinkle(part: Instance)
	if part:IsA("BasePart") and not twinkleIndex[part] then
		table.insert(twinkles, part)
		twinkleIndex[part] = #twinkles
		if part:GetAttribute("Palette") == "Warm" then
			warmBulbs[part] = true
		end
		local light = part:FindFirstChildOfClass("PointLight")
		if light and not CollectionService:HasTag(part, "TreeDetail") then
			light.Enabled = Client.GraphicsSettings.Quality ~= "Low"
		end
	end
end

local function removeTwinkle(part: Instance)
	local index = twinkleIndex[part :: BasePart]
	if index then
		local last = twinkles[#twinkles]
		twinkles[index] = last
		twinkleIndex[last] = index
		twinkles[#twinkles] = nil
		twinkleIndex[part :: BasePart] = nil
	end
end

local function twinkleStep()
	local count = #twinkles
	if count == 0 then
		return
	end
	for _ = 1, quality().TwinklePerStep do
		local bulb = twinkles[math.random(1, count)]
		if bulb and bulb.Parent then
			local roll = math.random()
			if roll < 0.35 then
				bulb.Transparency = 0.6 -- dim flicker
			elseif roll < 0.45 then
				local palette = warmBulbs[bulb] and WARM_COLORS or TWINKLE_COLORS
				bulb.Color = palette[math.random(1, #palette)]
				bulb.Transparency = 0
			else
				bulb.Transparency = 0
				local base = bulb:GetAttribute("BaseColor")
				if base then
					bulb.Color = base
				end
			end
		end
	end
end

local function applyLightQuality()
	local on = Client.GraphicsSettings.Quality ~= "Low"
	for _, bulb in ipairs(twinkles) do
		local light = bulb:FindFirstChildOfClass("PointLight")
		if light and not treeDetailParts[bulb] then
			light.Enabled = on
		end
	end
end

--------------------------------------------------------------------------
-- Lanterns, spinners and the center-tree swirl
--------------------------------------------------------------------------
local function addLantern(part: Instance)
	if part:IsA("BasePart") then
		lanterns[part] = { Base = part.CFrame, Phase = math.random() * math.pi * 2 }
	end
end

local function createSwirl()
	local map = Workspace:WaitForChild("Map", 30)
	local tree = map and map:FindFirstChild("CenterTree")
	if tree then
		treeInfo.Height = tree:GetAttribute("Height") or treeInfo.Height
		treeInfo.BaseRadius = tree:GetAttribute("BaseRadius") or treeInfo.BaseRadius
		treeInfo.TrunkHeight = tree:GetAttribute("TrunkHeight") or treeInfo.TrunkHeight
	end
	for k = 1, 3 do
		local orb = localPart("Swirl" .. k, Vector3.new(0.8, 0.8, 0.8))
		orb.Shape = Enum.PartType.Ball
		orb.Material = Enum.Material.Neon
		orb.Color = Color3.fromRGB(255, 225, 140)
		orb.Transparency = 0
		local a0 = Instance.new("Attachment")
		a0.Position = Vector3.new(0, 0.6, 0)
		a0.Parent = orb
		local a1 = Instance.new("Attachment")
		a1.Position = Vector3.new(0, -0.6, 0)
		a1.Parent = orb
		local trail = Instance.new("Trail")
		trail.Attachment0 = a0
		trail.Attachment1 = a1
		trail.Lifetime = 1.8
		trail.LightEmission = 1
		trail.Color = ColorSequence.new(Color3.fromRGB(255, 220, 120), Color3.fromRGB(180, 230, 255))
		trail.Transparency = NumberSequence.new(0, 1)
		trail.WidthScale = NumberSequence.new(1, 0.2)
		trail.Parent = orb
		local light = Instance.new("PointLight")
		light.Color = Color3.fromRGB(255, 220, 140)
		light.Range = 10
		light.Brightness = 1.5
		light.Parent = orb
		table.insert(swirls, orb)
	end
end

local function animateSwirl(t: number)
	local enabled = quality().Swirl
	local top = treeInfo.Height * 0.8
	for k, orb in ipairs(swirls) do
		if (orb.Transparency == 0) ~= enabled then
			orb.Transparency = enabled and 0 or 1
			for _, child in ipairs(orb:GetChildren()) do
				if child:IsA("Trail") or child:IsA("PointLight") then
					child.Enabled = enabled
				end
			end
		end
		if enabled then
			local angle = t * 1.1 + k * math.pi * 2 / 3
			local frac = (math.sin(t * 0.35 + k * 2) + 1) / 2
			local y = treeInfo.TrunkHeight + frac * (top - treeInfo.TrunkHeight)
			local shrink = math.clamp((y - treeInfo.TrunkHeight) / top, 0, 1)
			local r = treeInfo.BaseRadius * (1 - shrink * 0.8) + 2.5
			orb.CFrame = CFrame.new(math.cos(angle) * r, Config.Map.GroundY + y, math.sin(angle) * r)
		end
	end
end

--------------------------------------------------------------------------
-- Snow puffs at players' feet
--------------------------------------------------------------------------
local function addPuffs(character: Model)
	local root = character:WaitForChild("HumanoidRootPart", 10)
	local humanoid = character:WaitForChild("Humanoid", 10)
	if not root or not humanoid then
		return
	end
	local attachment = Instance.new("Attachment")
	attachment.Name = "SWW_Feet"
	attachment.Position = Vector3.new(0, -2.8, 0)
	attachment.Parent = root
	local emitter = Instance.new("ParticleEmitter")
	emitter.Texture = Config.Textures.Snow
	emitter.Rate = 0
	emitter.Lifetime = NumberRange.new(0.5, 0.9)
	emitter.Speed = NumberRange.new(2, 4)
	emitter.SpreadAngle = Vector2.new(50, 50)
	emitter.Acceleration = Vector3.new(0, -6, 0)
	emitter.EmissionDirection = Enum.NormalId.Top
	emitter.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 1.2) })
	emitter.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.3), NumberSequenceKeypoint.new(1, 1) })
	emitter.Color = ColorSequence.new(Color3.fromRGB(245, 250, 255))
	emitter.Parent = attachment
	puffs[character] = { Emitter = emitter, Humanoid = humanoid :: Humanoid, Root = root :: BasePart }
	character.AncestryChanged:Connect(function(_, parent)
		if not parent then
			puffs[character] = nil
		end
	end)
end

local function watchPlayer(player: Player)
	player.CharacterAdded:Connect(function(character)
		task.spawn(addPuffs, character)
	end)
	if player.Character then
		task.spawn(addPuffs, player.Character)
	end
end

local function updatePuffs(cameraPos: Vector3)
	local lowQuality = Client.GraphicsSettings.Quality == "Low"
	for _, info in pairs(puffs) do
		local rate = 0
		if (info.Root.Position - cameraPos).Magnitude < 120 then
			local moving = info.Humanoid.MoveDirection.Magnitude > 0.1
			local grounded = info.Humanoid.FloorMaterial ~= Enum.Material.Air
			if moving and grounded then
				rate = 14
				if lowQuality then
					rate = 5
				end
			end
		end
		info.Emitter.Rate = rate
	end
end

--------------------------------------------------------------------------
-- Trees: detail level by distance, wind sway near the camera, star pulse
--------------------------------------------------------------------------
type TreeGroup = {
	Model: Model,
	Center: boolean,
	Detail: { Instance },
	LOD: { BasePart },
	Sway: { [BasePart]: CFrame },
	Tweens: { Tween },
	Pivot: Vector3?,
	DetailShown: boolean?,
	LODShown: boolean?,
	Swaying: boolean,
	Period: number,
}
local treeGroups: { [Model]: TreeGroup } = {}
local starLights: { PointLight } = {}
local SWAY_AXIS = Vector3.new(WIND.Z, 0, -WIND.X).Unit -- tilt along the wind

local function treeOf(inst: Instance): Model?
	local node = inst.Parent
	while node and node ~= Workspace do
		if node:IsA("Model") and CollectionService:HasTag(node, "Tree") then
			return node
		end
		node = node.Parent
	end
	return nil
end

local function groupFor(model: Model): TreeGroup
	local group = treeGroups[model]
	if not group then
		local seed = (math.floor(model:GetPivot().Position.X * 7 + model:GetPivot().Position.Z * 3) % 10) / 10
		group = {
			Model = model,
			Center = model.Name == "CenterTree",
			Detail = {},
			LOD = {},
			Sway = {},
			Tweens = {},
			Swaying = false,
			Period = (2 + seed) / math.max(Config.Trees.SwaySpeed, 0.1),
		}
		treeGroups[model] = group
	end
	return group
end

local function setDetailVisible(inst: Instance, on: boolean)
	if inst:IsA("BasePart") then
		inst.LocalTransparencyModifier = on and 0 or 1
		local light = inst:FindFirstChildOfClass("PointLight")
		if light then
			light.Enabled = on
		end
	elseif inst:IsA("Light") then
		inst.Enabled = on
	end
end

local function stopSway(group: TreeGroup)
	for _, tween in ipairs(group.Tweens) do
		tween:Cancel()
	end
	table.clear(group.Tweens)
	for part, base in pairs(group.Sway) do
		if part.Parent then
			part.CFrame = base
		end
	end
	group.Swaying = false
end

local function startSway(group: TreeGroup)
	if not group.Pivot then
		-- Sway around the bottom of the swaying tiers, on the trunk axis.
		local minY = math.huge
		for part, base in pairs(group.Sway) do
			minY = math.min(minY, base.Position.Y - part.Size.Y / 2)
		end
		local p = group.Model:GetPivot().Position
		group.Pivot = Vector3.new(p.X, minY, p.Z)
	end
	local pivot = CFrame.new(group.Pivot :: Vector3)
	local tilt = pivot * CFrame.fromAxisAngle(SWAY_AXIS, math.rad(Config.Trees.SwayDegrees)) * pivot:Inverse()
	local info = TweenInfo.new(group.Period, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true)
	for part, base in pairs(group.Sway) do
		if part.Parent then
			local tween = TweenService:Create(part, info, { CFrame = tilt * base })
			tween:Play()
			table.insert(group.Tweens, tween)
		end
	end
	group.Swaying = true
end

local function addTreePart(inst: Instance, kind: string)
	local model = treeOf(inst)
	if not model then
		return
	end
	local group = groupFor(model)
	if kind == "TreeDetail" then
		table.insert(group.Detail, inst)
		treeDetailParts[inst] = true
		group.DetailShown = nil -- re-apply on the next LOD pass
	elseif kind == "TreeLOD" and inst:IsA("BasePart") then
		table.insert(group.LOD, inst)
		group.LODShown = nil
	elseif kind == "TreeSway" and inst:IsA("BasePart") then
		if group.Swaying then
			stopSway(group)
		end
		group.Sway[inst] = inst.CFrame
		group.Pivot = nil
	end
end

-- Runs a few times a second: cheap (one distance check per tree).
local function treeLODStep()
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	local preset = quality()
	local cameraPos = camera.CFrame.Position
	local detailDistance = preset.TreeDetailDistance or 0
	local swayDistance = preset.TreeSwayDistance or 0
	local lowTiers = preset.TreeLowTiers == true
	for model, group in pairs(treeGroups) do
		if not model.Parent then
			stopSway(group)
			treeGroups[model] = nil
			continue
		end
		local distance = (model:GetPivot().Position - cameraPos).Magnitude
		-- The center tree is the showpiece: it keeps detail twice as far away.
		local limit = group.Center and detailDistance * 2 or detailDistance
		local showDetail = detailDistance > 0 and distance <= limit
		if group.DetailShown ~= showDetail then
			group.DetailShown = showDetail
			for _, inst in ipairs(group.Detail) do
				setDetailVisible(inst, showDetail)
			end
		end
		local showLOD = not lowTiers
		if group.LODShown ~= showLOD then
			group.LODShown = showLOD
			for _, part in ipairs(group.LOD) do
				part.LocalTransparencyModifier = showLOD and 0 or 1
			end
		end
		local sway = swayDistance > 0 and distance <= swayDistance and next(group.Sway) ~= nil
		if sway and not group.Swaying then
			startSway(group)
		elseif not sway and group.Swaying then
			stopSway(group)
		end
	end
end

local function addStar(model: Instance)
	local light = model:FindFirstChild("StarLight", true)
	if light and light:IsA("PointLight") then
		light:SetAttribute("BaseBrightness", light.Brightness)
		table.insert(starLights, light)
	end
end

local function pulseStars(t: number)
	local on = Client.GraphicsSettings.Quality ~= "Low"
	for _, light in ipairs(starLights) do
		if light.Enabled ~= on then
			light.Enabled = on
		end
		if on then
			local base = light:GetAttribute("BaseBrightness") or 3
			light.Brightness = base * (0.75 + 0.25 * math.sin(t * 1.4))
		end
	end
end

local function watchTrees()
	for _, kind in ipairs({ "TreeDetail", "TreeLOD", "TreeSway" }) do
		for _, inst in ipairs(CollectionService:GetTagged(kind)) do
			addTreePart(inst, kind)
		end
		CollectionService:GetInstanceAddedSignal(kind):Connect(function(inst)
			addTreePart(inst, kind)
		end)
	end
	for _, m in ipairs(CollectionService:GetTagged("TreeStarPulse")) do
		addStar(m)
	end
	CollectionService:GetInstanceAddedSignal("TreeStarPulse"):Connect(addStar)
	Safe.Loop("AtmosphereClient.TreeLOD", "Client/AtmosphereClient.luau", 0.4, treeLODStep)
end

-- Graphics preset changed: force every tree to re-apply its detail level.
local function refreshTrees()
	for _, group in pairs(treeGroups) do
		group.DetailShown = nil
		group.LODShown = nil
	end
	treeLODStep()
end

--------------------------------------------------------------------------
-- Quality
--------------------------------------------------------------------------
--------------------------------------------------------------------------
-- Unit particle budget: with 150 units on the map, only the nearest
-- MaxUnitEmitters within UnitFXDistance emit (per graphics preset).
--------------------------------------------------------------------------
local unitEmitters: { [ParticleEmitter]: boolean } = {}

local function cullUnitFX()
	local preset = quality()
	local camera = Workspace.CurrentCamera
	if not camera then
		return
	end
	local cameraPos = camera.CFrame.Position
	local candidates = {}
	for emitter in pairs(unitEmitters) do
		local holder = emitter.Parent
		if not holder or not emitter:IsDescendantOf(Workspace) then
			if emitter.Enabled then
				emitter.Enabled = false
			end
		else
			local pos = (holder:IsA("Attachment") and holder.WorldPosition) or (holder:IsA("BasePart") and holder.Position) or nil
			local distance = (pos and (pos - cameraPos).Magnitude) or math.huge
			if preset.UnitFX and distance <= preset.UnitFXDistance then
				table.insert(candidates, { Emitter = emitter, Distance = distance })
			elseif emitter.Enabled then
				emitter.Enabled = false
			end
		end
	end
	table.sort(candidates, function(a, b)
		return a.Distance < b.Distance
	end)
	for i, entry in ipairs(candidates) do
		local on = i <= preset.MaxUnitEmitters
		if entry.Emitter.Enabled ~= on then
			entry.Emitter.Enabled = on
		end
	end
end

--------------------------------------------------------------------------
-- Final minute: the sky turns red-gold (local ColorCorrection + ambient)
--------------------------------------------------------------------------

local function applyFinalMinute()
	local on = Remotes.GameState():GetAttribute("FinalMinute") == true
	if on == finalOn then
		return
	end
	finalOn = on
	local info = TweenInfo.new(3, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut)
	if not finalTint then
		local effect = Instance.new("ColorCorrectionEffect")
		effect.Name = "SWW_FinalMinute"
		effect.TintColor = Color3.new(1, 1, 1)
		effect.Parent = Lighting
		finalTint = effect
	end
	if on then
		savedAmbient = Lighting.OutdoorAmbient
		TweenService:Create(finalTint :: ColorCorrectionEffect, info, { TintColor = Config.FinalMinute.SkyTint, Saturation = 0.15 }):Play()
		TweenService:Create(Lighting, info, { OutdoorAmbient = Config.FinalMinute.SkyAmbient }):Play()
	else
		TweenService:Create(finalTint :: ColorCorrectionEffect, info, { TintColor = Color3.new(1, 1, 1), Saturation = 0 }):Play()
		if savedAmbient then
			TweenService:Create(Lighting, info, { OutdoorAmbient = savedAmbient }):Play()
		end
	end
end

local function applyQuality()
	local preset = quality()
	applySnowRate()
	for _, beam in ipairs(auroraBeams) do
		beam.Enabled = preset.Aurora
	end
	cullUnitFX()
	for _, emitter in ipairs(CollectionService:GetTagged("AmbientFX")) do
		if emitter:IsA("ParticleEmitter") and emitter.Name == "Sparkles" then
			emitter.Enabled = Client.GraphicsSettings.Quality ~= "Low"
		end
	end
	for _, effect in ipairs(Lighting:GetChildren()) do
		if effect:IsA("BloomEffect") or effect:IsA("SunRaysEffect") then
			effect.Enabled = preset.PostEffects
		end
	end
	-- Low: hide small decorations (ornaments, icicles, gumdrops, drifts) locally.
	local hide = 0
	if preset.HideDetail then
		hide = 1
	end
	for _, part in ipairs(CollectionService:GetTagged("Detail")) do
		if part:IsA("BasePart") then
			part.LocalTransparencyModifier = hide
		end
	end
	applyLightQuality()
	refreshTrees()
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function AtmosphereClient:Init(client)
	Client = client
	fxFolder = Instance.new("Folder")
	fxFolder.Name = "SWW_LocalFX"
	fxFolder.Parent = Workspace
	createSnow()
	createAurora()
end

function AtmosphereClient:Start()
	-- Tagged decorations.
	for _, part in ipairs(CollectionService:GetTagged("TwinkleLight")) do
		addTwinkle(part)
	end
	CollectionService:GetInstanceAddedSignal("TwinkleLight"):Connect(addTwinkle)
	CollectionService:GetInstanceRemovedSignal("TwinkleLight"):Connect(removeTwinkle)

	for _, part in ipairs(CollectionService:GetTagged("FloatingLantern")) do
		addLantern(part)
	end
	CollectionService:GetInstanceAddedSignal("FloatingLantern"):Connect(addLantern)
	CollectionService:GetInstanceRemovedSignal("FloatingLantern"):Connect(function(part)
		lanterns[part :: BasePart] = nil
	end)

	local function addSpinner(part)
		if part:IsA("BasePart") then
			-- Cache the attributes once (no GetAttribute calls per frame).
			spinners[part] = { Speed = part:GetAttribute("SpinSpeed") or 1, AxisY = part:GetAttribute("SpinAxis") == "Y" }
		end
	end
	for _, part in ipairs(CollectionService:GetTagged("Spinner")) do
		addSpinner(part)
	end
	CollectionService:GetInstanceAddedSignal("Spinner"):Connect(addSpinner)
	CollectionService:GetInstanceRemovedSignal("Spinner"):Connect(function(part)
		spinners[part :: BasePart] = nil
	end)
	for _, m in ipairs(CollectionService:GetTagged("SpinModel")) do
		if m:IsA("Model") then
			spinModels[m] = true
		end
	end
	CollectionService:GetInstanceAddedSignal("SpinModel"):Connect(function(m)
		if m:IsA("Model") then
			spinModels[m] = true
		end
	end)

	CollectionService:GetInstanceAddedSignal("AmbientFX"):Connect(function(emitter)
		if emitter:IsA("ParticleEmitter") and emitter.Name == "Sparkles" then
			emitter.Enabled = Client.GraphicsSettings.Quality ~= "Low"
		end
	end)
	-- Unit trails/puffs: tracked here and culled by distance + budget (see cullUnitFX).
	for _, emitter in ipairs(CollectionService:GetTagged("UnitFX")) do
		if emitter:IsA("ParticleEmitter") then
			unitEmitters[emitter] = true
			emitter.Enabled = false
		end
	end
	CollectionService:GetInstanceAddedSignal("UnitFX"):Connect(function(emitter)
		if emitter:IsA("ParticleEmitter") then
			unitEmitters[emitter] = true
			emitter.Enabled = false -- the next cull pass decides
		end
	end)
	CollectionService:GetInstanceRemovedSignal("UnitFX"):Connect(function(emitter)
		unitEmitters[emitter :: ParticleEmitter] = nil
	end)
	Safe.Loop("AtmosphereClient.UnitFX", "Client/AtmosphereClient.luau", 0.5, cullUnitFX)

	CollectionService:GetInstanceAddedSignal("Detail"):Connect(function(part)
		if part:IsA("BasePart") and quality().HideDetail then
			part.LocalTransparencyModifier = 1
		end
	end)

	task.spawn(createSwirl)
	watchTrees()

	for _, player in ipairs(Players:GetPlayers()) do
		watchPlayer(player)
	end
	Players.PlayerAdded:Connect(watchPlayer)

	-- Weather.
	local gameState = Remotes.GameState()
	gameState:GetAttributeChangedSignal("Blizzard"):Connect(applyBlizzard)
	gameState:GetAttributeChangedSignal("FinalMinute"):Connect(applyFinalMinute)
	Client.GraphicsSettings.Changed:Connect(function(key)
		if key == "Quality" then
			applyQuality()
		end
	end)
	applyQuality()
	applyBlizzard()
	applyFinalMinute() -- joined while the final minute is already running

	task.spawn(function()
		while true do
			task.wait(Util.RandomRange(25, 50))
			Safe.Call("AtmosphereClient", "Client/AtmosphereClient.luau", gust)
		end
	end)

	-- Twinkle at ~12 Hz.
	Safe.Loop("AtmosphereClient.Twinkle", "Client/AtmosphereClient.luau", 0.08, twinkleStep)

	-- Auto quality: if FPS stays under Config.AutoDowngradeFps for two
	-- 5-second windows in a row, step down one preset (only when "Auto").
	local frames, windowStart, slowWindows = 0, os.clock(), 0
	RunService.RenderStepped:Connect(function()
		frames += 1
		local now = os.clock()
		if now - windowStart >= 5 then
			local fps = frames / (now - windowStart)
			frames, windowStart = 0, now
			if fps < Config.AutoDowngradeFps then
				slowWindows += 1
			else
				slowWindows = 0
			end
			if slowWindows >= 2 and Client.GraphicsSettings:AutoStepDown() then
				slowWindows = 0
				Client.UIController:Notify({
					Title = "Smoother sleigh ride",
					Text = "Graphics set to " .. Client.GraphicsSettings.Quality .. " for a better frame rate. ❄",
					Kind = "info",
				})
			end
		end
	end)

	-- Per-frame animation.
	local auroraTimer = 0
	local puffTimer = 0
	RunService.RenderStepped:Connect(function(dt)
		local camera = Workspace.CurrentCamera
		if not camera then
			return
		end
		local t = os.clock()
		local cameraPos = camera.CFrame.Position

		snowPart.CFrame = CFrame.new(cameraPos + Vector3.new(0, 45, 0))
		glintPart.CFrame = CFrame.new(cameraPos.X, Config.Map.GroundY + 0.5, cameraPos.Z)

		local preset = quality()
		if preset.Aurora then
			auroraTimer += dt
			if auroraTimer > 0.066 then
				auroraTimer = 0
				animateAurora(t)
			end
		end

		if preset.Lanterns then
			for part, info in pairs(lanterns) do
				if part.Parent then
					part.CFrame = info.Base * CFrame.new(0, math.sin(t * 0.8 + info.Phase) * 1.2, 0) * CFrame.Angles(0, t * 0.3 + info.Phase, 0)
				else
					lanterns[part] = nil
				end
			end
		end

		-- Gears/spools only spin near the camera, and not at all on Low.
		if Client.GraphicsSettings.Quality ~= "Low" then
			for part, info in pairs(spinners) do
				if part.Parent then
					if (part.Position - cameraPos).Magnitude < 150 then
						local speed = info.Speed * dt
						if info.AxisY then
							part.CFrame *= CFrame.Angles(0, speed, 0)
						else
							part.CFrame *= CFrame.Angles(speed, 0, 0)
						end
					end
				else
					spinners[part] = nil
				end
			end
		end
		for m in pairs(spinModels) do
			if m.Parent then
				m:PivotTo(m:GetPivot() * CFrame.Angles(0, (m:GetAttribute("SpinSpeed") or 1) * dt, 0))
			else
				spinModels[m] = nil
			end
		end

		animateSwirl(t)
		pulseStars(t)

		puffTimer += dt
		if puffTimer > 0.1 then
			puffTimer = 0
			updatePuffs(cameraPos)
		end
	end)
end

return AtmosphereClient
