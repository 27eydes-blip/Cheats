--[[
	MapBuilder  (ModuleScript)
	Location: ServerScriptService > Server > MapBuilder

	Builds the whole Christmas Wonderland map out of parts when the game
	starts, so the game is playable before you have modeled anything:

		Workspace
		└─ Map (Folder)
		   ├─ Ground, Boundary, FrozenStarPlaza, ZoneRing, LobbySpawn
		   ├─ CenterTree (Model)  └─ TreeStar (Model)
		   ├─ Plots (Folder)      └─ Plot1 … Plot8 (Models)
		   ├─ Paths, Lights, Decor (Folders)

	HAND-BUILT MAP: if a Folder called "Map" already exists in Workspace,
	nothing is generated and your map is used instead. It must follow the
	same names (see README "Models to build by hand").

	HAND-BUILT MODELS: you can also keep the generated map but replace single
	pieces. Put Models in ServerStorage > Models and they are used instead
	of the generated version (pivot = center of the base, facing -Z):
		ChristmasTree, Snowman, GingerbreadHouse, ReindeerStatue, PresentPile,
		CandyCane, and Items > <ItemId> for each tycoon machine.
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local MapBuilder = {}
MapBuilder.Map = nil :: Folder?

local MAP = Config.Map
local GROUND_Y = MAP.GroundY

--------------------------------------------------------------------------
-- Palette
--------------------------------------------------------------------------
local C = {
	Snow = Color3.fromRGB(240, 246, 255),
	SnowShade = Color3.fromRGB(214, 226, 245),
	Ice = Color3.fromRGB(175, 220, 255),
	Pine = Color3.fromRGB(26, 104, 58),
	PineDark = Color3.fromRGB(16, 78, 44),
	Trunk = Color3.fromRGB(92, 58, 36),
	Wood = Color3.fromRGB(120, 78, 48),
	DarkWood = Color3.fromRGB(78, 48, 30),
	Red = Color3.fromRGB(205, 30, 45),
	DarkRed = Color3.fromRGB(130, 16, 30),
	Green = Color3.fromRGB(30, 140, 70),
	Gold = Color3.fromRGB(255, 200, 70),
	White = Color3.fromRGB(250, 250, 250),
	Black = Color3.fromRGB(20, 20, 24),
	Orange = Color3.fromRGB(255, 140, 30),
	WarmLight = Color3.fromRGB(255, 196, 110),
	Gingerbread = Color3.fromRGB(165, 96, 46),
	Brick = Color3.fromRGB(150, 62, 48),
	Metal = Color3.fromRGB(70, 72, 84),
	Path = Color3.fromRGB(196, 188, 214),
	Hay = Color3.fromRGB(226, 190, 90),
}

local BULB_COLORS = {
	Color3.fromRGB(255, 50, 60), -- red
	Color3.fromRGB(60, 230, 100), -- green
	Color3.fromRGB(255, 205, 60), -- gold
	Color3.fromRGB(240, 245, 255), -- white
}

local PRESENT_COLORS = {
	Color3.fromRGB(205, 30, 45),
	Color3.fromRGB(30, 140, 70),
	Color3.fromRGB(60, 110, 220),
	Color3.fromRGB(240, 240, 250),
	Color3.fromRGB(160, 70, 200),
	Color3.fromRGB(255, 190, 50),
}

-- Shared property sets
local DECOR = { CanCollide = false, CastShadow = false, CanQuery = false, CanTouch = false }
local SOLID = { CanCollide = true }

--------------------------------------------------------------------------
-- Part helpers
--------------------------------------------------------------------------
local function newPart(className: string, parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?, props: { [string]: any }?): BasePart
	local p: any = Instance.new(className)
	p.Anchored = true
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	if props then
		-- CanCollide first: CanQuery can only be turned off on non-colliding parts.
		if props.CanCollide ~= nil then
			p.CanCollide = props.CanCollide
		end
		for key, value in pairs(props) do
			if key ~= "CanCollide" then
				p[key] = value
			end
		end
	end
	p.Parent = parent
	return p
end

local function part(parent, size, cf, color, material, props)
	return newPart("Part", parent, size, cf, color, material, props)
end

-- Vertical cylinder centered at cf.
local function cyl(parent, height, diameter, cf, color, material, props)
	local p = part(parent, Vector3.new(height, diameter, diameter), cf * CFrame.Angles(0, 0, math.pi / 2), color, material, props)
	p.Shape = Enum.PartType.Cylinder
	return p
end

-- Cylinder whose axis is the cf's own X axis (use for wheels, gears, spools).
local function cylX(parent, length, diameter, cf, color, material, props)
	local p = part(parent, Vector3.new(length, diameter, diameter), cf, color, material, props)
	p.Shape = Enum.PartType.Cylinder
	return p
end

local function ball(parent, diameter, cf, color, material, props)
	local p = part(parent, Vector3.new(diameter, diameter, diameter), cf, color, material, props)
	p.Shape = Enum.PartType.Ball
	return p
end

-- Squashed sphere (snowdrifts, mounds, mountains).
local function blob(parent, size, cf, color, material, props)
	local p = part(parent, size, cf, color, material, props)
	local mesh = Instance.new("SpecialMesh")
	mesh.MeshType = Enum.MeshType.Sphere
	mesh.Parent = p
	return p
end

local function wedge(parent, size, cf, color, material, props)
	return newPart("WedgePart", parent, size, cf, color, material, props)
end

-- Cylinder stretched from point a to point b.
local function segment(parent, a: Vector3, b: Vector3, thickness: number, color, material, props)
	local delta = b - a
	local length = delta.Magnitude
	if length < 0.01 then
		return nil
	end
	local mid = (a + b) / 2
	if math.abs(delta.Unit.Y) > 0.999 then
		return cyl(parent, length, thickness, CFrame.new(mid), color, material, props)
	end
	local cf = CFrame.lookAt(mid, b) * CFrame.Angles(0, math.pi / 2, 0)
	return cylX(parent, length, thickness, cf, color, material, props)
end

-- Box stretched from a to b (rails, beams).
local function beam(parent, a: Vector3, b: Vector3, width: number, height: number, color, material, props)
	local length = (b - a).Magnitude
	return part(parent, Vector3.new(width, height, length), CFrame.lookAt((a + b) / 2, b), color, material, props)
end

local function model(parent: Instance, name: string): Model
	local m = Instance.new("Model")
	m.Name = name
	m.Parent = parent
	return m
end

local function addLight(parentPart: Instance, color: Color3, range: number, brightness: number)
	local light = Instance.new("PointLight")
	light.Color = color
	light.Range = range
	light.Brightness = brightness
	light.Shadows = false
	light.Parent = parentPart
	return light
end

local function tag(inst: Instance, tagName: string)
	CollectionService:AddTag(inst, tagName)
end

-- Looks for a hand-built replacement in ServerStorage > Models.
local function getOverride(path: { string }): Model?
	local node: Instance? = ServerStorage:FindFirstChild("Models")
	for _, name in ipairs(path) do
		if not node then
			return nil
		end
		node = node:FindFirstChild(name)
	end
	if node and node:IsA("Model") then
		return node:Clone()
	end
	return nil
end

local function placeOverride(override: Model, parent: Instance, cf: CFrame, name: string?)
	override:PivotTo(cf)
	if name then
		override.Name = name
	end
	override.Parent = parent
	return override
end

--------------------------------------------------------------------------
-- Lights and particles
--------------------------------------------------------------------------
local bulbCounter = 0

-- One glowing bulb. Tagged "TwinkleLight" so clients can twinkle it.
local function bulb(parent, pos: Vector3, size: number?)
	bulbCounter += 1
	local color = BULB_COLORS[bulbCounter % #BULB_COLORS + 1]
	local p = ball(parent, size or 0.55, CFrame.new(pos), color, Enum.Material.Neon, DECOR)
	p.Name = "Bulb"
	p:SetAttribute("BaseColor", color)
	tag(p, "TwinkleLight")
	if bulbCounter % MAP.PointLightEvery == 0 then
		addLight(p, color, 7, 1.2)
	end
	return p
end

-- A sagging strand of bulbs from a to b.
local function stringLights(parent, a: Vector3, b: Vector3, spacing: number, sag: number)
	local distance = (b - a).Magnitude
	local count = math.max(1, math.floor(distance / spacing))
	for i = 0, count do
		local t = i / count
		local pos = a:Lerp(b, t) - Vector3.new(0, sag * 4 * t * (1 - t), 0)
		bulb(parent, pos)
	end
end

local function smokeEmitter(parentPart: BasePart, rate: number)
	local emitter = Instance.new("ParticleEmitter")
	emitter.Name = "ChimneySmoke"
	emitter.Texture = Config.Textures.Smoke
	emitter.Rate = rate
	emitter.Lifetime = NumberRange.new(4, 7)
	emitter.Speed = NumberRange.new(3, 5)
	emitter.SpreadAngle = Vector2.new(12, 12)
	emitter.Acceleration = Vector3.new(1.2, 0.4, 0.6)
	emitter.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 1.2),
		NumberSequenceKeypoint.new(1, 6),
	})
	emitter.Transparency = NumberSequence.new({
		NumberSequenceKeypoint.new(0, 0.35),
		NumberSequenceKeypoint.new(1, 1),
	})
	emitter.Color = ColorSequence.new(Color3.fromRGB(215, 215, 225))
	emitter.RotSpeed = NumberRange.new(-20, 20)
	emitter.Rotation = NumberRange.new(0, 360)
	emitter.EmissionDirection = Enum.NormalId.Top
	emitter.Parent = parentPart
	tag(emitter, "AmbientFX")
	return emitter
end

local function sparkleEmitter(parentPart: BasePart, color: Color3, rate: number, size: number?)
	local emitter = Instance.new("ParticleEmitter")
	emitter.Name = "Sparkles"
	emitter.Texture = Config.Textures.Sparkle
	emitter.Rate = rate
	emitter.Lifetime = NumberRange.new(1, 2)
	emitter.Speed = NumberRange.new(1, 3)
	emitter.SpreadAngle = Vector2.new(180, 180)
	emitter.LightEmission = 1
	emitter.Size = NumberSequence.new({
		NumberSequenceKeypoint.new(0, size or 0.6),
		NumberSequenceKeypoint.new(1, 0),
	})
	emitter.Color = ColorSequence.new(color)
	emitter.Parent = parentPart
	tag(emitter, "AmbientFX")
	return emitter
end

--------------------------------------------------------------------------
-- Decorations
--------------------------------------------------------------------------

-- 3D star made of a glowing core and 10 spikes.
local function makeStar(parent: Instance, pos: Vector3, size: number): Model
	local star = model(parent, "TreeStar")
	local core = ball(star, size * 0.55, CFrame.new(pos), C.Gold, Enum.Material.Neon, DECOR)
	core.Name = "Core"
	for ring = 0, 1 do
		local ringRotation = CFrame.Angles(0, ring * math.pi / 2, 0)
		for i = 0, 4 do
			local cf = CFrame.new(pos) * ringRotation * CFrame.Angles(0, 0, math.rad(72 * i)) * CFrame.new(0, size * 0.5, 0)
			local spike = part(star, Vector3.new(size * 0.28, size * 0.7, size * 0.16), cf, C.Gold, Enum.Material.Neon, DECOR)
			spike.Name = "Spike"
		end
	end
	addLight(core, C.Gold, 45, 3).Name = "StarLight"
	sparkleEmitter(core, C.Gold, 8, 1.2)
	star.PrimaryPart = core
	tag(star, "SpinModel")
	star:SetAttribute("SpinSpeed", 0.6)
	return star
end

-- Layered Christmas tree with snow caps, ornaments and lights.
-- opts: { Simple = bool, Name = string, Center = bool, NoStar = bool }
local function christmasTree(parent: Instance, basePos: Vector3, height: number, opts: { [string]: any }?)
	local options = opts or {}
	if not options.Center then
		local override = getOverride({ "ChristmasTree" })
		if override then
			return placeOverride(override, parent, CFrame.new(basePos), options.Name), nil
		end
	end

	local tree = model(parent, options.Name or "ChristmasTree")
	local trunkH = height * 0.14
	cyl(tree, trunkH, math.max(1.2, height * 0.08), CFrame.new(basePos + Vector3.new(0, trunkH / 2, 0)), C.Trunk, Enum.Material.Wood, SOLID)

	local tiers = 6
	if options.Simple then
		tiers = 4
	end
	local baseD = height * 0.56
	local tierH = height * 0.2
	local step = (height * 0.7 - trunkH) / (tiers - 1)
	local greens = { C.PineDark, C.Pine }
	local ornamentColors = { C.Red, C.Gold, Color3.fromRGB(70, 130, 255), Color3.fromRGB(230, 230, 240) }

	for i = 0, tiers - 1 do
		local frac = i / (tiers - 1)
		local d = baseD * (1 - frac * 0.8)
		local y = trunkH + i * step + tierH / 2
		local center = basePos + Vector3.new(0, y, 0)
		cyl(tree, tierH, d, CFrame.new(center), greens[i % 2 + 1], Enum.Material.Grass, DECOR)
		cyl(tree, 0.5, d * 0.8, CFrame.new(center + Vector3.new(0, tierH / 2 + 0.2, 0)), C.Snow, Enum.Material.Snow, DECOR)

		local count = 3
		if not options.Simple then
			count = math.max(5, math.floor(d / 2.6))
		end
		for k = 1, count do
			local angle = (k / count) * math.pi * 2 + i * 0.7
			local r = d / 2 + 0.15
			local pos = center + Vector3.new(math.cos(angle) * r, -tierH * 0.32, math.sin(angle) * r)
			if options.Simple or k % 3 == 0 then
				bulb(tree, pos, 0.4 + height * 0.012)
			else
				local orn = ball(tree, 0.5 + height * 0.02, CFrame.new(pos), ornamentColors[(k + i) % #ornamentColors + 1], Enum.Material.SmoothPlastic, DECOR)
				orn.Reflectance = 0.35
				orn.Name = "Ornament"
				tag(orn, "Detail")
			end
		end
	end

	local topY = trunkH + (tiers - 1) * step + tierH
	local star = nil
	if not options.NoStar then
		local starSize = math.max(2, height * 0.08)
		star = makeStar(tree, basePos + Vector3.new(0, topY + starSize * 0.45, 0), starSize)
	end

	tree:SetAttribute("Height", height)
	tree:SetAttribute("BaseRadius", baseD / 2)
	tree:SetAttribute("TrunkHeight", trunkH)
	return tree, star
end

-- Striped candy cane pole with a hook. `facing` = horizontal unit vector the hook points to.
local function candyCane(parent: Instance, basePos: Vector3, height: number, facing: Vector3)
	local override = getOverride({ "CandyCane" })
	if override then
		return placeOverride(override, parent, CFrame.lookAt(basePos, basePos + facing))
	end
	local cane = model(parent, "CandyCane")
	local segments = 8
	local thick = height * 0.09
	local stripe = { C.Red, C.White }
	for i = 0, segments - 1 do
		local y = (i + 0.5) * height / segments
		cyl(cane, height / segments, thick, CFrame.new(basePos + Vector3.new(0, y, 0)), stripe[i % 2 + 1], Enum.Material.SmoothPlastic, SOLID)
	end
	local r = height * 0.15
	local top = basePos + Vector3.new(0, height, 0)
	local center = top + facing * r
	local prev = top
	local steps = 6
	for j = 1, steps do
		local theta = math.pi * j / steps
		local p = center - facing * (r * math.cos(theta)) + Vector3.new(0, r * math.sin(theta), 0)
		segment(cane, prev, p, thick, stripe[j % 2 + 1], Enum.Material.SmoothPlastic, DECOR)
		ball(cane, thick, CFrame.new(p), stripe[j % 2 + 1], Enum.Material.SmoothPlastic, DECOR)
		prev = p
	end
	return cane
end

-- Short striped post (cheaper than a full candy cane) with a gold cap.
local function stripedPost(parent: Instance, basePos: Vector3, height: number)
	local thick = 0.7
	cyl(parent, height / 2, thick, CFrame.new(basePos + Vector3.new(0, height * 0.25, 0)), C.Red, Enum.Material.SmoothPlastic, SOLID)
	cyl(parent, height / 2, thick, CFrame.new(basePos + Vector3.new(0, height * 0.75, 0)), C.White, Enum.Material.SmoothPlastic, SOLID)
	ball(parent, thick * 1.4, CFrame.new(basePos + Vector3.new(0, height + 0.2, 0)), C.Gold, Enum.Material.Neon, DECOR)
end

-- Wrapped present with ribbon and bow.
local function present(parent: Instance, cf: CFrame, size: Vector3, color: Color3, ribbon: Color3)
	part(parent, size, cf, color, Enum.Material.SmoothPlastic, SOLID)
	part(parent, Vector3.new(size.X * 0.18, size.Y + 0.06, size.Z + 0.06), cf, ribbon, Enum.Material.SmoothPlastic, DECOR)
	part(parent, Vector3.new(size.X + 0.06, size.Y + 0.06, size.Z * 0.18), cf, ribbon, Enum.Material.SmoothPlastic, DECOR)
	local bowSize = math.min(size.X, size.Z) * 0.3
	ball(parent, bowSize, cf * CFrame.new(-bowSize * 0.4, size.Y / 2 + bowSize * 0.3, 0), ribbon, Enum.Material.SmoothPlastic, DECOR)
	ball(parent, bowSize, cf * CFrame.new(bowSize * 0.4, size.Y / 2 + bowSize * 0.3, 0), ribbon, Enum.Material.SmoothPlastic, DECOR)
end

local function presentPile(parent: Instance, basePos: Vector3, count: number)
	local override = getOverride({ "PresentPile" })
	if override then
		return placeOverride(override, parent, CFrame.new(basePos))
	end
	local pile = model(parent, "PresentPile")
	for _ = 1, count do
		local s = 1.5 + math.random() * 2.2
		local size = Vector3.new(s, s * (0.7 + math.random() * 0.5), s)
		local offset = Vector3.new(math.random(-30, 30) / 10, size.Y / 2, math.random(-30, 30) / 10)
		local cf = CFrame.new(basePos + offset) * CFrame.Angles(0, math.random() * math.pi, 0)
		local color = PRESENT_COLORS[math.random(1, #PRESENT_COLORS)]
		local ribbon = C.Gold
		if color == C.Gold then
			ribbon = C.Red
		end
		present(pile, cf, size, color, ribbon)
	end
	return pile
end

-- Classic snowman with coal eyes, carrot nose, scarf and top hat.
local function snowman(parent: Instance, cf: CFrame, s: number)
	local override = getOverride({ "Snowman" })
	if override then
		return placeOverride(override, parent, cf)
	end
	local m = model(parent, "Snowman")
	local function W(x, y, z)
		return cf * CFrame.new(x * s, y * s, z * s)
	end
	ball(m, 4 * s, W(0, 2, 0), C.Snow, Enum.Material.Snow, SOLID)
	ball(m, 3 * s, W(0, 5, 0), C.Snow, Enum.Material.Snow, DECOR)
	ball(m, 2.2 * s, W(0, 7.4, 0), C.Snow, Enum.Material.Snow, DECOR)
	ball(m, 0.3 * s, W(-0.4, 7.7, -0.95), C.Black, Enum.Material.SmoothPlastic, DECOR)
	ball(m, 0.3 * s, W(0.4, 7.7, -0.95), C.Black, Enum.Material.SmoothPlastic, DECOR)
	cylX(m, 1.1 * s, 0.3 * s, W(0, 7.4, -1.5) * CFrame.Angles(0, math.pi / 2, 0), C.Orange, Enum.Material.SmoothPlastic, DECOR)
	for i = 0, 2 do
		ball(m, 0.32 * s, W(0, 4.3 + i * 0.6, -1.45), C.Black, Enum.Material.SmoothPlastic, DECOR)
	end
	cyl(m, 0.5 * s, 2.3 * s, W(0, 6.3, 0), C.Red, Enum.Material.Fabric, DECOR)
	part(m, Vector3.new(0.6, 1.6, 0.25) * s, W(0.6, 5.6, -1.1) * CFrame.Angles(0, 0, 0.15), C.Red, Enum.Material.Fabric, DECOR)
	cyl(m, 0.2 * s, 2.2 * s, W(0, 8.45, 0), C.Black, Enum.Material.SmoothPlastic, DECOR)
	cyl(m, 1.4 * s, 1.4 * s, W(0, 9.2, 0), C.Black, Enum.Material.SmoothPlastic, DECOR)
	cyl(m, 0.3 * s, 1.45 * s, W(0, 8.7, 0), C.Red, Enum.Material.SmoothPlastic, DECOR)
	segment(m, W(-1.3, 5.3, 0).Position, W(-3, 6.6, 0).Position, 0.25 * s, C.DarkWood, Enum.Material.Wood, DECOR)
	segment(m, W(1.3, 5.3, 0).Position, W(3, 6.6, 0).Position, 0.25 * s, C.DarkWood, Enum.Material.Wood, DECOR)
	return m
end

-- Reindeer statue with antlers and a glowing nose.
local function reindeer(parent: Instance, cf: CFrame, s: number, bodyColor: Color3?)
	local override = getOverride({ "ReindeerStatue" })
	if override then
		return placeOverride(override, parent, cf)
	end
	local m = model(parent, "ReindeerStatue")
	local color = bodyColor or Color3.fromRGB(140, 92, 56)
	local function W(x, y, z)
		return cf * CFrame.new(x * s, y * s, z * s)
	end
	part(m, Vector3.new(2.2, 2, 4.4) * s, W(0, 3.6, 0), color, Enum.Material.SmoothPlastic, SOLID)
	for _, x in ipairs({ -0.7, 0.7 }) do
		for _, z in ipairs({ -1.6, 1.6 }) do
			part(m, Vector3.new(0.5, 2.6, 0.5) * s, W(x, 1.3, z), color, Enum.Material.SmoothPlastic, DECOR)
			part(m, Vector3.new(0.6, 0.4, 0.6) * s, W(x, 0.2, z), C.Black, Enum.Material.SmoothPlastic, DECOR)
		end
	end
	segment(m, W(0, 4.2, -1.8).Position, W(0, 5.6, -2.6).Position, 0.9 * s, color, Enum.Material.SmoothPlastic, DECOR)
	part(m, Vector3.new(1.1, 1.1, 1.8) * s, W(0, 6, -3.1), color, Enum.Material.SmoothPlastic, DECOR)
	local nose = ball(m, 0.5 * s, W(0, 5.9, -4.05), Color3.fromRGB(255, 40, 40), Enum.Material.Neon, DECOR)
	addLight(nose, Color3.fromRGB(255, 60, 60), 6, 1)
	ball(m, 0.6 * s, W(0, 4.4, -2.2), C.Gold, Enum.Material.Metal, DECOR) -- collar bell
	for _, side in ipairs({ -1, 1 }) do
		local base = W(side * 0.35, 6.5, -2.9).Position
		local tip = W(side * 1.1, 8.1, -2.6).Position
		segment(m, base, tip, 0.2 * s, C.DarkWood, Enum.Material.Wood, DECOR)
		segment(m, base:Lerp(tip, 0.5), W(side * 1.5, 7.7, -3.1).Position, 0.18 * s, C.DarkWood, Enum.Material.Wood, DECOR)
		segment(m, base:Lerp(tip, 0.75), W(side * 0.6, 8.3, -2.2).Position, 0.16 * s, C.DarkWood, Enum.Material.Wood, DECOR)
	end
	ball(m, 0.6 * s, W(0, 4, 2.3), C.White, Enum.Material.SmoothPlastic, DECOR) -- tail
	return m
end

-- Gingerbread house with icing roof, gumdrops and glowing windows. Faces -Z of cf.
local function gingerbreadHouse(parent: Instance, cf: CFrame, s: number)
	local override = getOverride({ "GingerbreadHouse" })
	if override then
		return placeOverride(override, parent, cf)
	end
	local m = model(parent, "GingerbreadHouse")
	local function W(x, y, z)
		return cf * CFrame.new(x * s, y * s, z * s)
	end
	part(m, Vector3.new(12, 8, 10) * s, W(0, 4, 0), C.Gingerbread, Enum.Material.SmoothPlastic, SOLID)
	wedge(m, Vector3.new(13, 4, 6) * s, W(0, 10, -2.75), C.White, Enum.Material.SmoothPlastic, SOLID)
	wedge(m, Vector3.new(13, 4, 6) * s, W(0, 10, 2.75) * CFrame.Angles(0, math.pi, 0), C.White, Enum.Material.SmoothPlastic, SOLID)
	part(m, Vector3.new(13.2, 0.5, 0.7) * s, W(0, 8, -5.6), C.White, Enum.Material.SmoothPlastic, DECOR)
	part(m, Vector3.new(13.2, 0.5, 0.7) * s, W(0, 8, 5.6), C.White, Enum.Material.SmoothPlastic, DECOR)
	part(m, Vector3.new(2.6, 4.2, 0.3) * s, W(0, 2.1, -5.05), C.DarkRed, Enum.Material.SmoothPlastic, DECOR)
	ball(m, 0.4 * s, W(0.8, 2.2, -5.25), C.Gold, Enum.Material.Metal, DECOR)
	for _, x in ipairs({ -3.6, 3.6 }) do
		local window = part(m, Vector3.new(2.2, 2.2, 0.2) * s, W(x, 4.6, -5.05), C.WarmLight, Enum.Material.Neon, DECOR)
		if x < 0 then
			addLight(window, C.WarmLight, 10, 1)
		end
		part(m, Vector3.new(2.6, 0.35, 0.3) * s, W(x, 4.6, -5.1), C.White, Enum.Material.SmoothPlastic, DECOR)
		part(m, Vector3.new(0.35, 2.6, 0.3) * s, W(x, 4.6, -5.1), C.White, Enum.Material.SmoothPlastic, DECOR)
	end
	for i = -5, 5, 2 do
		tag(ball(m, 0.9 * s, W(i, 12.1, 0), PRESENT_COLORS[(i + 7) % #PRESENT_COLORS + 1], Enum.Material.SmoothPlastic, DECOR), "Detail")
	end
	for i = -5, 5 do
		tag(ball(m, 0.45 * s, W(i, 0.4, -5.2), PRESENT_COLORS[(i + 9) % #PRESENT_COLORS + 1], Enum.Material.SmoothPlastic, DECOR), "Detail")
	end
	return m
end

-- Floating lantern that bobs on clients (tag "FloatingLantern").
local function floatingLantern(parent: Instance, pos: Vector3)
	local lantern = cyl(parent, 1.6, 1.2, CFrame.new(pos), Color3.fromRGB(255, 170, 60), Enum.Material.Neon, DECOR)
	lantern.Name = "Lantern"
	addLight(lantern, Color3.fromRGB(255, 170, 80), 12, 1.4)
	tag(lantern, "FloatingLantern")
	return lantern
end

local function lampPost(parent: Instance, basePos: Vector3, height: number)
	cyl(parent, height, 0.6, CFrame.new(basePos + Vector3.new(0, height / 2, 0)), C.PineDark, Enum.Material.Metal, SOLID)
	local lamp = part(parent, Vector3.new(1.4, 1.8, 1.4), CFrame.new(basePos + Vector3.new(0, height + 0.9, 0)), C.WarmLight, Enum.Material.Neon, DECOR)
	part(parent, Vector3.new(1.9, 0.4, 1.9), CFrame.new(basePos + Vector3.new(0, height + 2, 0)), C.Snow, Enum.Material.Snow, DECOR)
	addLight(lamp, C.WarmLight, 20, 1.6)
	return lamp
end

-- Hanging icicles along an edge.
local function icicles(parent: Instance, a: Vector3, b: Vector3, spacing: number)
	local count = math.floor((b - a).Magnitude / spacing)
	for i = 0, count do
		local length = 0.8 + math.random() * 2.2
		local pos = a:Lerp(b, i / math.max(1, count)) - Vector3.new(0, length / 2, 0)
		local icicle = part(parent, Vector3.new(0.35, length, 0.35), CFrame.new(pos), C.Ice, Enum.Material.Ice, DECOR)
		icicle.Transparency = 0.2
		icicle.Reflectance = 0.3
		icicle.Name = "Icicle"
		tag(icicle, "Detail")
	end
end

-- Wreath (ring of greenery with berries and a red bow) facing -Z of cf.
local function wreath(parent: Instance, cf: CFrame, radius: number)
	local count = 12
	for i = 1, count do
		local angle = (i / count) * math.pi * 2
		ball(parent, radius * 0.55, cf * CFrame.new(math.cos(angle) * radius, math.sin(angle) * radius, 0), C.PineDark, Enum.Material.Grass, DECOR)
		if i % 4 == 0 then
			ball(parent, radius * 0.22, cf * CFrame.new(math.cos(angle) * radius, math.sin(angle) * radius, -radius * 0.25), C.Red, Enum.Material.SmoothPlastic, DECOR)
		end
	end
	part(parent, Vector3.new(radius * 0.7, radius * 0.45, 0.3), cf * CFrame.new(-radius * 0.35, -radius, -0.3) * CFrame.Angles(0, 0, 0.3), C.Red, Enum.Material.SmoothPlastic, DECOR)
	part(parent, Vector3.new(radius * 0.7, radius * 0.45, 0.3), cf * CFrame.new(radius * 0.35, -radius, -0.3) * CFrame.Angles(0, 0, -0.3), C.Red, Enum.Material.SmoothPlastic, DECOR)
	ball(parent, radius * 0.3, cf * CFrame.new(0, -radius, -0.35), C.DarkRed, Enum.Material.SmoothPlastic, DECOR)
end

local function stocking(parent: Instance, cf: CFrame)
	part(parent, Vector3.new(1, 2, 0.4), cf, C.Red, Enum.Material.Fabric, DECOR)
	part(parent, Vector3.new(1.2, 0.6, 0.5), cf * CFrame.new(0, 1.1, 0), C.White, Enum.Material.Fabric, DECOR)
	part(parent, Vector3.new(1.2, 0.8, 0.4), cf * CFrame.new(0.45, -1, 0), C.Red, Enum.Material.Fabric, DECOR)
end

--------------------------------------------------------------------------
-- Placement checks (keep decor off paths, plots and the plaza)
--------------------------------------------------------------------------
local plotFrames: { CFrame } = {}

local function plotCFrame(index: number, count: number): CFrame
	local angle = (index - 1) / count * math.pi * 2
	local pos = Vector3.new(math.cos(angle) * MAP.PlotDistance, GROUND_Y, math.sin(angle) * MAP.PlotDistance)
	return CFrame.lookAt(pos, Vector3.new(0, GROUND_Y, 0))
end

local function isClear(pos: Vector3, margin: number): boolean
	local flat = Vector3.new(pos.X, GROUND_Y, pos.Z)
	if flat.Magnitude < MAP.PlazaRadius + 8 + margin then
		return false
	end
	if flat.Magnitude > MAP.Radius - 10 then
		return false
	end
	local half = MAP.PlotSize / 2
	for _, cf in ipairs(plotFrames) do
		local localPos = cf:PointToObjectSpace(flat)
		-- inside the plot (+ margin)
		if math.abs(localPos.X) < half + 6 + margin and math.abs(localPos.Z) < half + 6 + margin then
			return false
		end
		-- on the path from the gate to the plaza (path runs along local -Z)
		if math.abs(localPos.X) < 12 + margin and localPos.Z < 0 and localPos.Z > -(MAP.PlotDistance + 5) then
			return false
		end
	end
	return true
end

--------------------------------------------------------------------------
-- Map sections
--------------------------------------------------------------------------
local function buildGround(map: Folder)
	local ground = cyl(map, 4, MAP.Radius * 2, CFrame.new(0, GROUND_Y - 2, 0), C.Snow, Enum.Material.Snow, SOLID)
	ground.Name = "Ground"

	-- Snowy hills on the horizon.
	local hills = Instance.new("Folder")
	hills.Name = "Hills"
	hills.Parent = map
	for i = 1, 16 do
		local angle = (i / 16) * math.pi * 2 + math.random() * 0.2
		local r = MAP.Radius + 70 + math.random(0, 60)
		local size = Vector3.new(math.random(90, 150), math.random(40, 90), math.random(70, 120))
		local cf = CFrame.new(math.cos(angle) * r, GROUND_Y, math.sin(angle) * r) * CFrame.Angles(0, -angle, 0)
		blob(hills, size, cf, C.SnowShade, Enum.Material.Snow, DECOR)
	end

	-- Invisible wall so nobody walks off the edge.
	local boundary = Instance.new("Folder")
	boundary.Name = "Boundary"
	boundary.Parent = map
	local segments = 40
	local wallR = MAP.Radius - 2
	local width = 2 * wallR * math.tan(math.pi / segments) + 1
	for i = 1, segments do
		local angle = (i / segments) * math.pi * 2
		local pos = Vector3.new(math.cos(angle) * wallR, GROUND_Y + 25, math.sin(angle) * wallR)
		local wall = part(boundary, Vector3.new(width, 50, 2), CFrame.lookAt(pos, Vector3.new(0, pos.Y, 0)), C.Ice, Enum.Material.SmoothPlastic, SOLID)
		wall.Transparency = 1
		wall.CastShadow = false
		wall.Name = "Wall"
	end
end

local function buildPlaza(map: Folder)
	local R = MAP.PlazaRadius
	local plaza = cyl(map, 0.4, R * 2, CFrame.new(0, GROUND_Y - 0.15, 0), C.Ice, Enum.Material.Glacier, SOLID)
	plaza.Name = "FrozenStarPlaza"
	plaza.Reflectance = 0.15
	plaza:SetAttribute("Radius", R)

	-- Glowing ring that shows the controller's color (CaptureZone recolors it).
	local ring = model(map, "ZoneRing")
	local lights = 40
	for i = 1, lights do
		local angle = (i / lights) * math.pi * 2
		local pos = Vector3.new(math.cos(angle) * R, GROUND_Y + 0.12, math.sin(angle) * R)
		local tangent = Vector3.new(-math.sin(angle), 0, math.cos(angle))
		local seg = part(ring, Vector3.new(1.2, 0.3, (2 * math.pi * R / lights) * 0.7), CFrame.lookAt(pos, pos + tangent), Config.NeutralStarColor, Enum.Material.Neon, DECOR)
		seg.Name = "RingLight"
	end

	-- Candy-stripe border just outside the ring.
	local border = model(map, "PlazaBorder")
	local count = 48
	for i = 1, count do
		local angle = (i / count) * math.pi * 2
		local pos = Vector3.new(math.cos(angle) * (R + 1.8), GROUND_Y + 0.1, math.sin(angle) * (R + 1.8))
		local tangent = Vector3.new(-math.sin(angle), 0, math.cos(angle))
		local color = C.Red
		if i % 2 == 0 then
			color = C.White
		end
		part(border, Vector3.new(2, 0.3, (2 * math.pi * (R + 1.8) / count) + 0.05), CFrame.lookAt(pos, pos + tangent), color, Enum.Material.SmoothPlastic, DECOR)
	end

	-- Lamp posts between the paths.
	local plotCount = math.clamp(MAP.PlotCount, 4, 8)
	local posts = model(map, "PlazaLamps")
	for i = 1, plotCount do
		local angle = ((i - 0.5) / plotCount) * math.pi * 2
		lampPost(posts, Vector3.new(math.cos(angle) * (R + 5), GROUND_Y, math.sin(angle) * (R + 5)), 11)
	end

	-- Lobby spawn (players appear here when they join and between rounds).
	local spawn = Instance.new("SpawnLocation")
	spawn.Name = "LobbySpawn"
	spawn.Anchored = true
	spawn.Size = Vector3.new(8, 0.4, 8)
	spawn.CFrame = CFrame.new(0, GROUND_Y + 0.1, -(R - 12))
	spawn.Color = C.Gold
	spawn.Material = Enum.Material.Neon
	spawn.Transparency = 0.3
	spawn.Neutral = true
	spawn.Duration = 0
	spawn.TopSurface = Enum.SurfaceType.Smooth
	spawn.Parent = map

	-- Global leaderboard board (SocialManager fills "List").
	do
		local wheelCount = math.clamp(MAP.PlotCount, 4, 8)
		local angle = ((wheelCount - 1.5) / wheelCount) * math.pi * 2
		local dir = Vector3.new(math.cos(angle), 0, math.sin(angle))
		local base = dir * (R + 40) -- between the plaza statues (64) and the gingerbread houses (112)
		local boardModel = model(map, "GlobalBoard")
		local face = CFrame.lookAt(base + Vector3.new(0, 9, 0), Vector3.new(0, 9, 0))
		for _, side in ipairs({ -1, 1 }) do
			cyl(boardModel, 9, 0.8, CFrame.new((face * CFrame.new(side * 7.5, -4.5, 0)).Position), C.Red, Enum.Material.SmoothPlastic, SOLID)
		end
		local board = part(boardModel, Vector3.new(16, 11, 0.6), face, C.PineDark, Enum.Material.SmoothPlastic, SOLID)
		board.Name = "Board"
		part(boardModel, Vector3.new(16.8, 0.8, 1.2), face * CFrame.new(0, 5.9, 0), C.Snow, Enum.Material.Snow, DECOR)
		local gui = Instance.new("SurfaceGui")
		gui.Name = "BoardGui"
		gui.Face = Enum.NormalId.Front
		gui.CanvasSize = Vector2.new(800, 550)
		gui.LightInfluence = 0
		gui.Parent = board
		local title = Instance.new("TextLabel")
		title.BackgroundTransparency = 1
		title.Size = UDim2.fromScale(1, 0.14)
		title.Text = "🏆 ALL-TIME NICE LIST 🏆"
		title.Font = Enum.Font.LuckiestGuy
		title.TextScaled = true
		title.TextColor3 = C.Gold
		title.Parent = gui
		local list = Instance.new("Frame")
		list.Name = "List"
		list.BackgroundTransparency = 1
		list.Position = UDim2.fromScale(0.05, 0.16)
		list.Size = UDim2.fromScale(0.9, 0.82)
		list.Parent = gui
		local layout = Instance.new("UIListLayout")
		layout.SortOrder = Enum.SortOrder.LayoutOrder
		layout.Padding = UDim.new(0.005, 0)
		layout.Parent = list
		stringLights(boardModel, (face * CFrame.new(-8, 5.6, -0.6)).Position, (face * CFrame.new(8, 5.6, -0.6)).Position, 1.5, 0.4)
	end

	-- Present piles under the big tree.
	for i = 1, 6 do
		local angle = (i / 6) * math.pi * 2 + 0.3
		presentPile(map, Vector3.new(math.cos(angle) * 14, GROUND_Y, math.sin(angle) * 14), 4)
	end
end

local function buildCenterTree(map: Folder)
	local height = MAP.CenterTreeHeight
	local tree = christmasTree(map, Vector3.new(0, GROUND_Y, 0), height, { Center = true, Name = "CenterTree" })

	-- Three spiral strands of lights wrapping the tree.
	local trunkH = tree:GetAttribute("TrunkHeight")
	local baseR = tree:GetAttribute("BaseRadius")
	local strands = 3
	local perStrand = 46
	for s = 1, strands do
		for i = 0, perStrand do
			local t = i / perStrand
			local y = trunkH + 2 + t * (height * 0.74)
			local r = baseR * (1 - t * 0.8) + 0.6
			local angle = t * math.pi * 7 + (s / strands) * math.pi * 2
			bulb(tree, Vector3.new(math.cos(angle) * r, GROUND_Y + y, math.sin(angle) * r), 0.7)
		end
	end
	tree:SetAttribute("Height", height)
end

--------------------------------------------------------------------------
-- Tycoon plot
--------------------------------------------------------------------------
local function buildWorkshop(plot: Model, L: (number, number, number) -> CFrame)
	local w = model(plot, "Workshop")
	part(w, Vector3.new(40, 14, 16), L(0, 7, 34), Color3.fromRGB(150, 46, 40), Enum.Material.WoodPlanks, SOLID)
	part(w, Vector3.new(40.6, 1.2, 16.6), L(0, 0.6, 34), C.White, Enum.Material.SmoothPlastic, SOLID)
	for _, x in ipairs({ -20, 20 }) do
		part(w, Vector3.new(1, 14, 1), L(x, 7, 26), C.White, Enum.Material.SmoothPlastic, DECOR)
	end

	-- Snow-covered gable roof.
	wedge(w, Vector3.new(42, 7, 9), L(0, 17.5, 29.5), C.Snow, Enum.Material.Snow, SOLID)
	wedge(w, Vector3.new(42, 7, 9), L(0, 17.5, 38.5) * CFrame.Angles(0, math.pi, 0), C.Snow, Enum.Material.Snow, SOLID)
	part(w, Vector3.new(42, 0.6, 0.6), L(0, 14, 25), C.DarkRed, Enum.Material.SmoothPlastic, DECOR)

	-- Door, windows, wreath, stockings.
	part(w, Vector3.new(6, 9, 0.4), L(0, 4.5, 25.8), C.DarkWood, Enum.Material.Wood, DECOR)
	ball(w, 0.6, L(2, 4.5, 25.5), C.Gold, Enum.Material.Metal, DECOR)
	for _, x in ipairs({ -12, 12 }) do
		local window = part(w, Vector3.new(6, 4.5, 0.3), L(x, 8, 25.85), C.WarmLight, Enum.Material.Neon, DECOR)
		addLight(window, C.WarmLight, 14, 1.2)
		part(w, Vector3.new(6.6, 0.5, 0.4), L(x, 8, 25.7), C.White, Enum.Material.SmoothPlastic, DECOR)
		part(w, Vector3.new(0.5, 5, 0.4), L(x, 8, 25.7), C.White, Enum.Material.SmoothPlastic, DECOR)
		part(w, Vector3.new(7, 0.6, 1.2), L(x, 5.5, 25.4), C.Snow, Enum.Material.Snow, DECOR)
	end
	wreath(w, L(0, 11.2, 25.4), 1.4)
	stocking(w, L(-5, 7, 25.6))
	stocking(w, L(5, 7, 25.6))

	-- Icicles and lights on the eaves and ridge.
	icicles(w, L(-21, 13.9, 25.1).Position, L(21, 13.9, 25.1).Position, 1.4)
	icicles(w, L(-21, 13.9, 42.9).Position, L(21, 13.9, 42.9).Position, 1.8)
	stringLights(w, L(-21, 14.3, 24.8).Position, L(21, 14.3, 24.8).Position, 2.2, 0.6)
	stringLights(w, L(-21, 21.2, 34).Position, L(21, 21.2, 34).Position, 3, 0.3)

	-- Chimney with glowing embers, smoke and a crackling fireplace sound.
	part(w, Vector3.new(4, 11, 4), L(12, 19.5, 38), C.Brick, Enum.Material.Brick, SOLID)
	part(w, Vector3.new(4.6, 0.8, 4.6), L(12, 25.2, 38), C.Snow, Enum.Material.Snow, DECOR)
	local embers = part(w, Vector3.new(3, 0.3, 3), L(12, 25.7, 38), C.Orange, Enum.Material.Neon, DECOR)
	addLight(embers, C.Orange, 12, 2)
	smokeEmitter(embers, 4)
	local fireplace = part(w, Vector3.new(1, 1, 1), L(12, 3, 34), C.Orange, Enum.Material.SmoothPlastic, DECOR)
	fireplace.Name = "FireplaceSound"
	fireplace.Transparency = 1
	tag(fireplace, "FireplaceSound")
end

local function buildFence(plot: Model, L: (number, number, number) -> CFrame)
	local fence = model(plot, "Fence")
	local h = MAP.PlotSize / 2 - 1
	local lines = {
		{ Vector3.new(-h, 0, h), Vector3.new(h, 0, h) },
		{ Vector3.new(-h, 0, -h), Vector3.new(-h, 0, h) },
		{ Vector3.new(h, 0, -h), Vector3.new(h, 0, h) },
		{ Vector3.new(-h, 0, -h), Vector3.new(-9, 0, -h) },
		{ Vector3.new(9, 0, -h), Vector3.new(h, 0, -h) },
	}
	for _, line in ipairs(lines) do
		local a, b = line[1], line[2]
		local count = math.max(1, math.floor((b - a).Magnitude / 9))
		local prevTop = nil
		for i = 0, count do
			local p = a:Lerp(b, i / count)
			local base = L(p.X, 0, p.Z).Position
			part(fence, Vector3.new(0.8, 4, 0.8), CFrame.new(base + Vector3.new(0, 2, 0)), C.Wood, Enum.Material.Wood, SOLID)
			part(fence, Vector3.new(1, 0.4, 1), CFrame.new(base + Vector3.new(0, 4.2, 0)), C.Snow, Enum.Material.Snow, DECOR)
			local top = base + Vector3.new(0, 4.1, 0)
			if prevTop then
				beam(fence, prevTop - Vector3.new(0, 1.5, 0), top - Vector3.new(0, 1.5, 0), 0.3, 0.5, C.Wood, Enum.Material.Wood, SOLID)
				stringLights(fence, prevTop, top, 3.5, 0.8)
			end
			prevTop = top
		end
	end
end

local function buildGate(plot: Model, L: (number, number, number) -> CFrame)
	local gate = model(plot, "Gate")
	local z = -MAP.PlotSize / 2
	for _, x in ipairs({ -8, 8 }) do
		for i = 0, 5 do
			local color = C.Red
			if i % 2 == 1 then
				color = C.White
			end
			cyl(gate, 2, 1.6, L(x, 1 + i * 2, z), color, Enum.Material.SmoothPlastic, SOLID)
		end
		ball(gate, 2, L(x, 12.6, z), C.Gold, Enum.Material.Neon, DECOR)
	end
	local arch = part(gate, Vector3.new(18, 1.6, 1.6), L(0, 12.2, z), C.White, Enum.Material.SmoothPlastic, DECOR)
	arch.Name = "PlotColor"
	stringLights(gate, L(-8, 11, z - 1).Position, L(8, 11, z - 1).Position, 1.6, 1.4)
	local star = ball(gate, 2.2, L(0, 14.2, z), C.Gold, Enum.Material.Neon, DECOR)
	addLight(star, C.Gold, 14, 1.5)

	local spawnPart = part(gate, Vector3.new(4, 1, 4), L(0, 3, z - 7), C.Gold, Enum.Material.SmoothPlastic, DECOR)
	spawnPart.Name = "UnitSpawn"
	spawnPart.Transparency = 1
end

local function buildCollector(plot: Model, L: (number, number, number) -> CFrame)
	local pad = part(plot, Vector3.new(8, 1, 8), L(16, 0.6, 14), C.Gold, Enum.Material.SmoothPlastic, SOLID)
	pad.Name = "Collector"
	pad.Reflectance = 0.2
	part(plot, Vector3.new(9, 0.6, 9), L(16, 0.3, 14), C.Red, Enum.Material.Neon, DECOR)
	sparkleEmitter(pad, C.Gold, 3, 0.5)

	local gui = Instance.new("BillboardGui")
	gui.Name = "CollectorGui"
	gui.Size = UDim2.new(10, 0, 4, 0)
	gui.StudsOffset = Vector3.new(0, 4.5, 0)
	gui.MaxDistance = 120
	gui.LightInfluence = 0
	gui.Parent = pad

	local amount = Instance.new("TextLabel")
	amount.Name = "Amount"
	amount.BackgroundTransparency = 1
	amount.Size = UDim2.fromScale(1, 0.6)
	amount.Text = "🎁 0"
	amount.TextScaled = true
	amount.Font = Enum.Font.LuckiestGuy
	amount.TextColor3 = C.Gold
	amount.TextStrokeTransparency = 0
	amount.Parent = gui

	local hint = Instance.new("TextLabel")
	hint.Name = "Hint"
	hint.BackgroundTransparency = 1
	hint.Position = UDim2.fromScale(0, 0.6)
	hint.Size = UDim2.fromScale(1, 0.4)
	hint.Text = "Step here for Jingle Cash!"
	hint.TextScaled = true
	hint.Font = Enum.Font.FredokaOne
	hint.TextColor3 = C.White
	hint.TextStrokeTransparency = 0
	hint.Parent = gui
end

local function buildBarracks(plot: Model, L: (number, number, number) -> CFrame)
	local b = model(plot, "Barracks")
	part(b, Vector3.new(16, 10, 12), L(-30, 5, -30), Color3.fromRGB(36, 92, 60), Enum.Material.Concrete, SOLID)
	part(b, Vector3.new(16.6, 0.8, 12.6), L(-30, 10.2, -30), C.Snow, Enum.Material.Snow, DECOR)
	for _, x in ipairs({ -37, -32.3, -27.7, -23 }) do
		part(b, Vector3.new(2, 2, 2), L(x, 11.6, -35.5), C.Snow, Enum.Material.Snow, DECOR)
	end
	for _, x in ipairs({ -38, -22 }) do
		for i = 0, 4 do
			local color = C.Red
			if i % 2 == 1 then
				color = C.White
			end
			cyl(b, 2.2, 1.8, L(x, 1.1 + i * 2.2, -36), color, Enum.Material.SmoothPlastic, DECOR)
		end
	end
	local door = part(b, Vector3.new(5, 7, 0.4), L(-30, 3.5, -36.2), C.DarkWood, Enum.Material.Wood, SOLID)
	door.Name = "BarracksDoor"
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "BarracksPrompt"
	prompt.ActionText = "Open Barracks"
	prompt.ObjectText = "⚔ Barracks"
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 14
	prompt.RequiresLineOfSight = false
	prompt.Parent = door

	-- Flag in the owner's color.
	cyl(b, 8, 0.4, L(-30, 14, -30), C.Gold, Enum.Material.Metal, DECOR)
	local flag = part(b, Vector3.new(0.2, 2.6, 4), L(-30, 16.5, -32), C.White, Enum.Material.Fabric, DECOR)
	flag.Name = "PlotColor"

	local gui = Instance.new("BillboardGui")
	gui.Name = "BarracksGui"
	gui.Size = UDim2.new(10, 0, 2.5, 0)
	gui.StudsOffset = Vector3.new(0, 9, 0)
	gui.MaxDistance = 120
	gui.LightInfluence = 0
	gui.Parent = door
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = "⚔ BARRACKS ⚔"
	label.TextScaled = true
	label.Font = Enum.Font.LuckiestGuy
	label.TextColor3 = C.White
	label.TextStrokeTransparency = 0
	label.Parent = gui
end

-- Purchase button. Every item gets one; TycoonManager shows/hides them.
local function buildButton(folder: Folder, item, index: number, L: (number, number, number) -> CFrame)
	local button = model(folder, "Button_" .. item.Id)
	local x = -24 + (index - 1) * 8
	part(button, Vector3.new(5.8, 0.4, 5.8), L(x, 0.3, -8), C.Gold, Enum.Material.Metal, DECOR)
	local pad = part(button, Vector3.new(5, 0.6, 5), L(x, 0.5, -8), C.Green, Enum.Material.Neon, SOLID)
	pad.Name = "Pad"
	pad:SetAttribute("ItemId", item.Id)

	local gift = part(button, Vector3.new(1.6, 1.6, 1.6), L(x, 3, -8), C.Red, Enum.Material.SmoothPlastic, DECOR)
	part(button, Vector3.new(0.35, 1.7, 1.7), L(x, 3, -8), C.Gold, Enum.Material.SmoothPlastic, DECOR)
	gift.Name = "Gift"

	local gui = Instance.new("BillboardGui")
	gui.Name = "ButtonGui"
	gui.Size = UDim2.new(8, 0, 3, 0)
	gui.StudsOffset = Vector3.new(0, 5, 0)
	gui.MaxDistance = 80
	gui.LightInfluence = 0
	gui.Parent = pad
	local nameLabel = Instance.new("TextLabel")
	nameLabel.Name = "NameLabel"
	nameLabel.BackgroundTransparency = 1
	nameLabel.Size = UDim2.fromScale(1, 0.55)
	nameLabel.Text = item.Name
	nameLabel.TextScaled = true
	nameLabel.Font = Enum.Font.LuckiestGuy
	nameLabel.TextColor3 = C.White
	nameLabel.TextStrokeTransparency = 0
	nameLabel.Parent = gui
	local costLabel = Instance.new("TextLabel")
	costLabel.Name = "CostLabel"
	costLabel.BackgroundTransparency = 1
	costLabel.Position = UDim2.fromScale(0, 0.55)
	costLabel.Size = UDim2.fromScale(1, 0.45)
	costLabel.Text = "🍬 " .. tostring(item.Cost)
	costLabel.TextScaled = true
	costLabel.Font = Enum.Font.FredokaOne
	costLabel.TextColor3 = C.Gold
	costLabel.TextStrokeTransparency = 0
	costLabel.Parent = gui
end

-- Each machine is built by its own function, at the position in the plot
-- where it appears once bought.
local ItemBuilders = {}

ItemBuilders.Conveyor = function(m: Model, L)
	local belt = part(m, Vector3.new(40, 1, 4), L(-10, 1.5, 14), Color3.fromRGB(44, 44, 54), Enum.Material.SmoothPlastic, SOLID)
	belt.Name = "Belt"
	local a0 = Instance.new("Attachment")
	a0.Name = "BeltStart"
	a0.Position = Vector3.new(-19, 1.3, 0)
	a0.Parent = belt
	local a1 = Instance.new("Attachment")
	a1.Name = "BeltEnd"
	a1.Position = Vector3.new(19, 1.3, 0)
	a1.Parent = belt
	for _, z in ipairs({ 11.8, 16.2 }) do
		part(m, Vector3.new(40, 0.6, 0.5), L(-10, 2.2, z), C.Red, Enum.Material.SmoothPlastic, DECOR)
	end
	for _, x in ipairs({ -28, -18, -8, 2 }) do
		part(m, Vector3.new(0.8, 1, 3.6), L(x, 0.5, 14), C.Metal, Enum.Material.Metal, SOLID)
	end
	for _, x in ipairs({ -30, 10 }) do
		cylX(m, 4.2, 1.4, L(x, 1.5, 14) * CFrame.Angles(0, math.pi / 2, 0), C.Gold, Enum.Material.Metal, DECOR)
	end
	stringLights(m, L(-30, 2.6, 11.6).Position, L(10, 2.6, 11.6).Position, 2.5, 0)
end

ItemBuilders.ToyMaker = function(m: Model, L)
	part(m, Vector3.new(8, 7, 6), L(-24, 3.5, 22), Color3.fromRGB(190, 40, 50), Enum.Material.SmoothPlastic, SOLID)
	part(m, Vector3.new(8.2, 0.6, 6.2), L(-24, 7, 22), C.Gold, Enum.Material.Metal, DECOR)
	part(m, Vector3.new(5, 2, 4), L(-24, 8.3, 22), C.Green, Enum.Material.SmoothPlastic, DECOR)
	local gear = cylX(m, 0.6, 3.2, L(-24, 4, 18.8) * CFrame.Angles(0, math.pi / 2, 0), C.Gold, Enum.Material.Metal, DECOR)
	gear.Name = "Gear"
	tag(gear, "Spinner")
	gear:SetAttribute("SpinSpeed", 2)
	gear:SetAttribute("SpinAxis", "X")
	part(m, Vector3.new(2, 2, 0.2), L(-21.2, 5.2, 18.9), Color3.fromRGB(120, 200, 255), Enum.Material.Neon, DECOR)
	part(m, Vector3.new(1.8, 1, 3), L(-24, 2.3, 17.4), C.Metal, Enum.Material.Metal, DECOR)
	ball(m, 1.6, L(-24, 10, 22), C.Gold, Enum.Material.Neon, DECOR)
end

ItemBuilders.PresentWrapper = function(m: Model, L)
	part(m, Vector3.new(8, 6, 6), L(-12, 3, 22), C.Green, Enum.Material.SmoothPlastic, SOLID)
	part(m, Vector3.new(8.2, 0.6, 6.2), L(-12, 6, 22), C.Gold, Enum.Material.Metal, DECOR)
	for i, x in ipairs({ -14, -10 }) do
		local color = C.Red
		if i == 2 then
			color = C.Gold
		end
		local spool = cylX(m, 2.4, 2.4, L(x, 7.5, 22), color, Enum.Material.Fabric, DECOR)
		tag(spool, "Spinner")
		spool:SetAttribute("SpinSpeed", 3)
		spool:SetAttribute("SpinAxis", "X")
	end
	present(m, L(-12, 2, 18), Vector3.new(2, 2, 2), C.Red, C.Gold)
end

ItemBuilders.CookieOven = function(m: Model, L)
	part(m, Vector3.new(8, 6, 6), L(0, 3, 22), C.Brick, Enum.Material.Brick, SOLID)
	blob(m, Vector3.new(8, 4, 6), L(0, 6, 22), C.Brick, Enum.Material.Brick, DECOR)
	local mouth = part(m, Vector3.new(4, 2.4, 0.3), L(0, 2.6, 18.9), C.Orange, Enum.Material.Neon, DECOR)
	addLight(mouth, C.Orange, 12, 2)
	local chimney = part(m, Vector3.new(1.5, 3, 1.5), L(2.5, 8.5, 23), C.Metal, Enum.Material.Metal, DECOR)
	smokeEmitter(chimney, 2)
	part(m, Vector3.new(5, 0.3, 2), L(0, 1.5, 17.6), C.Metal, Enum.Material.Metal, DECOR)
	for i = -2, 2 do
		cyl(m, 0.3, 0.9, L(i, 1.8, 17.6), C.Gingerbread, Enum.Material.SmoothPlastic, DECOR)
	end
end

ItemBuilders.UpgradeStation = function(m: Model, L)
	local pedestal = cyl(m, 3, 5, L(32, 1.5, 20), C.White, Enum.Material.Marble, SOLID)
	pedestal.Name = "Pedestal"
	cyl(m, 0.5, 6, L(32, 3.2, 20), C.Gold, Enum.Material.Metal, DECOR)
	local orb = ball(m, 2.5, L(32, 6, 20), Color3.fromRGB(110, 230, 255), Enum.Material.Neon, DECOR)
	orb.Name = "Orb"
	addLight(orb, Color3.fromRGB(110, 230, 255), 14, 1.5)
	sparkleEmitter(orb, Color3.fromRGB(160, 240, 255), 6, 0.6)
	tag(orb, "FloatingLantern")
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "UpgradePrompt"
	prompt.ActionText = "Upgrade Workshop"
	prompt.ObjectText = "🔧 Upgrade Station"
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 12
	prompt.RequiresLineOfSight = false
	prompt.Parent = pedestal
	for _, offset in ipairs({ Vector3.new(-4, 0, 0), Vector3.new(4, 0, 0) }) do
		stripedPost(m, L(32 + offset.X, 0, 20).Position, 4)
	end
end

ItemBuilders.ReindeerStable = function(m: Model, L)
	part(m, Vector3.new(16, 0.5, 18), L(-36, 0.35, -12), C.Wood, Enum.Material.WoodPlanks, SOLID)
	part(m, Vector3.new(1, 9, 18), L(-43.5, 4.5, -12), C.DarkWood, Enum.Material.WoodPlanks, SOLID)
	for _, z in ipairs({ -20.5, -3.5 }) do
		part(m, Vector3.new(16, 9, 1), L(-36, 4.5, z), C.DarkWood, Enum.Material.WoodPlanks, SOLID)
	end
	part(m, Vector3.new(17, 1, 19), L(-36, 9.5, -12), C.Wood, Enum.Material.WoodPlanks, SOLID)
	part(m, Vector3.new(17.4, 0.8, 19.4), L(-36, 10.3, -12), C.Snow, Enum.Material.Snow, DECOR)
	icicles(m, L(-27.5, 9, -21).Position, L(-27.5, 9, -3).Position, 1.6)
	for _, z in ipairs({ -18, -15 }) do
		part(m, Vector3.new(3, 2, 2.4), L(-41, 1.6, z), C.Hay, Enum.Material.Grass, DECOR)
	end
	reindeer(m, L(-35, 0.6, -10) * CFrame.Angles(0, -math.pi / 2, 0), 0.9)
	local lamp = ball(m, 1, L(-36, 8.4, -12), C.WarmLight, Enum.Material.Neon, DECOR)
	addLight(lamp, C.WarmLight, 16, 1.4)
end

ItemBuilders.NaughtyListVault = function(m: Model, L)
	part(m, Vector3.new(12, 10, 12), L(36, 5, -12), Color3.fromRGB(55, 55, 66), Enum.Material.DiamondPlate, SOLID)
	part(m, Vector3.new(12.4, 0.8, 12.4), L(36, 10.4, -12), C.Snow, Enum.Material.Snow, DECOR)
	local door = cylX(m, 0.6, 7, L(29.8, 5, -12), Color3.fromRGB(95, 95, 108), Enum.Material.Metal, DECOR)
	door.Name = "VaultDoor"
	local wheel = cylX(m, 0.5, 3, L(29.4, 5, -12), C.Gold, Enum.Material.Metal, DECOR)
	tag(wheel, "Spinner")
	wheel:SetAttribute("SpinSpeed", 0.8)
	wheel:SetAttribute("SpinAxis", "X")
	for _, y in ipairs({ 1.2, 8.8 }) do
		part(m, Vector3.new(0.3, 0.5, 12.2), L(29.9, y, -12), Color3.fromRGB(255, 40, 40), Enum.Material.Neon, DECOR)
	end
	local glow = part(m, Vector3.new(1, 1, 1), L(29, 5, -12), Color3.fromRGB(255, 40, 40), Enum.Material.SmoothPlastic, DECOR)
	glow.Transparency = 1
	addLight(glow, Color3.fromRGB(255, 50, 50), 16, 1.8)
	for _ = 1, 8 do
		ball(m, 1 + math.random() * 0.8, L(30 + math.random() * 3, 0.6, -4 + math.random() * 3), C.Black, Enum.Material.Slate, DECOR)
	end
	-- Draped chains.
	for i = 0, 7 do
		local t = i / 7
		local p = L(29.6, 9 - math.sin(t * math.pi) * 3, -17.5 + t * 11)
		part(m, Vector3.new(0.3, 0.6, 0.9), p * CFrame.Angles(i % 2 * math.pi / 2, 0, 0), C.Metal, Enum.Material.Metal, DECOR)
	end

	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(10, 0, 2.5, 0)
	gui.StudsOffset = Vector3.new(0, 8, 0)
	gui.MaxDistance = 100
	gui.LightInfluence = 0
	gui.Parent = door
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = "📜 NAUGHTY LIST 📜"
	label.TextScaled = true
	label.Font = Enum.Font.Creepster
	label.TextColor3 = Color3.fromRGB(255, 70, 70)
	label.TextStrokeTransparency = 0
	label.Parent = gui
end

local function buildItems(plot: Model, plotCF: CFrame, L)
	local items = Instance.new("Folder")
	items.Name = "Items"
	items.Parent = plot
	for _, item in ipairs(Config.Tycoon.Items) do
		local m: Model
		local override = getOverride({ "Items", item.Id })
		if override then
			m = override
			m.Name = item.Id
			-- Pivot hand-built machines onto the generated slot position.
			local slots = {
				Conveyor = L(-10, 0, 14),
				ToyMaker = L(-24, 0, 22),
				PresentWrapper = L(-12, 0, 22),
				CookieOven = L(0, 0, 22),
				UpgradeStation = L(32, 0, 20),
				ReindeerStable = L(-36, 0, -12),
				NaughtyListVault = L(36, 0, -12),
			}
			m:PivotTo(slots[item.Id] or plotCF)
			m.Parent = items
		else
			m = model(items, item.Id)
			local builder = ItemBuilders[item.Id]
			if builder then
				builder(m, L)
			else
				-- Unknown item id (added in Config): simple placeholder machine.
				part(m, Vector3.new(6, 6, 6), L(0, 3, 0), C.Red, Enum.Material.SmoothPlastic, SOLID)
			end
		end
		m:SetAttribute("ItemId", item.Id)
	end
end

-- Sign above the workshop with the owner's name.
local function buildSign(plot: Model, L: (number, number, number) -> CFrame)
	local sign = part(plot, Vector3.new(1, 1, 1), L(0, 27, 34), C.Gold, Enum.Material.SmoothPlastic, DECOR)
	sign.Name = "Sign"
	sign.Transparency = 1
	local signGui = Instance.new("BillboardGui")
	signGui.Name = "SignGui"
	signGui.Size = UDim2.new(30, 0, 6, 0)
	signGui.MaxDistance = 400
	signGui.LightInfluence = 0
	signGui.Parent = sign
	local title = Instance.new("TextLabel")
	title.Name = "Title"
	title.BackgroundTransparency = 1
	title.Size = UDim2.fromScale(1, 1)
	title.Text = "🎄 Empty Workshop 🎄"
	title.TextScaled = true
	title.Font = Enum.Font.LuckiestGuy
	title.TextColor3 = C.White
	title.TextStrokeTransparency = 0
	title.Parent = signGui

end

local function buildPlot(plotsFolder: Folder, index: number, count: number)
	local plotCF = plotCFrame(index, count)
	local function L(x: number, y: number, z: number): CFrame
		return plotCF * CFrame.new(x, y, z)
	end

	local plot = model(plotsFolder, "Plot" .. index)
	plot:SetAttribute("Index", index)

	local base = part(plot, Vector3.new(MAP.PlotSize, 1, MAP.PlotSize), L(0, -0.4, 0), Color3.fromRGB(232, 240, 255), Enum.Material.Snow, SOLID)
	base.Name = "Base"
	plot.PrimaryPart = base

	local spawnPart = part(plot, Vector3.new(4, 1, 4), L(0, 0.6, 0), C.Gold, Enum.Material.SmoothPlastic, DECOR)
	spawnPart.Name = "PlayerSpawn"
	spawnPart.Transparency = 1

	buildSign(plot, L)

	buildWorkshop(plot, L)
	buildFence(plot, L)
	buildGate(plot, L)
	buildCollector(plot, L)
	buildBarracks(plot, L)

	local buttons = Instance.new("Folder")
	buttons.Name = "Buttons"
	buttons.Parent = plot
	for i, item in ipairs(Config.Tycoon.Items) do
		buildButton(buttons, item, i, L)
	end
	buildItems(plot, plotCF, L)

	-- Little decorations inside the plot.
	christmasTree(plot, L(-36, 0, 34).Position, 18, { Simple = true, Name = "YardTree" })
	christmasTree(plot, L(36, 0, 34).Position, 18, { Simple = true, Name = "YardTree" })
	snowman(plot, L(24, 0, -34) * CFrame.Angles(0, math.pi, 0), 0.7)
	presentPile(plot, L(-14, 0, -36).Position, 3)
end

-- Path from each plot gate to the plaza, lined with posts and lights.
local function buildPaths(map: Folder)
	local paths = Instance.new("Folder")
	paths.Name = "Paths"
	paths.Parent = map
	for index, plotCF in ipairs(plotFrames) do
		local startZ = -MAP.PlotSize / 2
		local endZ = -(MAP.PlotDistance - MAP.PlazaRadius + 2)
		local length = math.abs(endZ - startZ)
		local midZ = (startZ + endZ) / 2
		local pathPart = part(paths, Vector3.new(14, 0.3, length), plotCF * CFrame.new(0, -0.1, midZ), C.Path, Enum.Material.Cobblestone, SOLID)
		pathPart.Name = "Path" .. index

		local spacing = 14
		local posts = math.floor(length / spacing)
		for _, side in ipairs({ -1, 1 }) do
			local prev = nil
			for i = 0, posts do
				local z = startZ - i * spacing
				local base = (plotCF * CFrame.new(side * 8.5, 0, z)).Position
				if i % 3 == 1 then
					candyCane(paths, base, 6, (plotCF.RightVector * side))
				else
					stripedPost(paths, base, 4)
				end
				local top = base + Vector3.new(0, 4.4, 0)
				if prev then
					stringLights(paths, prev, top, 3.5, 1)
				end
				prev = top
				if i % 4 == 2 then
					tag(blob(paths, Vector3.new(6, 2.4, 8), CFrame.new(base + plotCF.RightVector * side * 3.5), C.Snow, Enum.Material.Snow, DECOR), "Detail")
				end
			end
		end
		-- A couple of lanterns floating above each path.
		for i = 1, 2 do
			local z = startZ - length * (i / 3)
			floatingLantern(paths, (plotCF * CFrame.new(0, 14 + i * 3, z)).Position)
		end
	end
end

local function randomClearPoint(minR: number, maxR: number, margin: number): Vector3?
	for _ = 1, 30 do
		local angle = math.random() * math.pi * 2
		local r = minR + math.random() * (maxR - minR)
		local pos = Vector3.new(math.cos(angle) * r, GROUND_Y, math.sin(angle) * r)
		if isClear(pos, margin) then
			return pos
		end
	end
	return nil
end

local function buildDecor(map: Folder)
	local decor = Instance.new("Folder")
	decor.Name = "Decor"
	decor.Parent = map
	local count = #plotFrames

	for i = 1, count do
		local angle = ((i - 0.5) / count) * math.pi * 2
		local dir = Vector3.new(math.cos(angle), 0, math.sin(angle))
		local side = Vector3.new(-dir.Z, 0, dir.X)
		local facing = CFrame.lookAt(Vector3.zero, -dir) -- faces the center

		-- Giant tree between plots, with presents and a snowman.
		christmasTree(decor, dir * 238, 44, { Name = "GiantTree" })
		presentPile(decor, dir * 222 + side * 12, 6)
		snowman(decor, CFrame.new(dir * 220 - side * 12) * facing.Rotation, 1)

		-- Gingerbread house near the plaza, facing it.
		gingerbreadHouse(decor, CFrame.new(dir * 112) * facing.Rotation, 1)
		candyCane(decor, dir * 104 + side * 9, 8, -dir)
		candyCane(decor, dir * 104 - side * 9, 8, -dir)

		-- Frozen pond with a snowy rim.
		local pondCenter = dir * 168
		local pond = cyl(decor, 0.3, 24, CFrame.new(pondCenter + Vector3.new(0, GROUND_Y + 0.02, 0)), C.Ice, Enum.Material.Ice, SOLID)
		pond.Name = "FrozenPond"
		pond.Reflectance = 0.35
		for k = 1, 10 do
			local a = (k / 10) * math.pi * 2
			tag(blob(decor, Vector3.new(5, 1.6, 4), CFrame.new(pondCenter + Vector3.new(math.cos(a) * 12.5, GROUND_Y, math.sin(a) * 12.5)) * CFrame.Angles(0, -a, 0), C.Snow, Enum.Material.Snow, DECOR), "Detail")
		end

		-- Alternate reindeer statues and snowmen around the plaza.
		local nearPlaza = dir * 64
		if i % 2 == 0 then
			reindeer(decor, CFrame.new(nearPlaza + side * 3) * facing.Rotation, 1.2)
			reindeer(decor, CFrame.new(nearPlaza - side * 3) * facing.Rotation, 1.2, Color3.fromRGB(170, 120, 80))
		else
			snowman(decor, CFrame.new(nearPlaza) * facing.Rotation, 1.1)
		end
	end

	-- Ring of simple trees around the outside.
	local ringCount = 30
	for i = 1, ringCount do
		local angle = (i / ringCount) * math.pi * 2
		local r = MAP.Radius - 22 + math.random(-4, 4)
		local pos = Vector3.new(math.cos(angle) * r, GROUND_Y, math.sin(angle) * r)
		if isClear(pos, -6) then
			christmasTree(decor, pos, 26 + math.random(0, 12), { Simple = true, Name = "PineTree", NoStar = (i % 3 ~= 0) })
		end
	end

	-- Scattered snowdrifts, candy canes and floating lanterns.
	for _ = 1, 40 do
		local pos = randomClearPoint(60, MAP.Radius - 30, 2)
		if pos then
			tag(blob(decor, Vector3.new(math.random(6, 14), math.random(2, 4), math.random(6, 12)), CFrame.new(pos) * CFrame.Angles(0, math.random() * math.pi, 0), C.Snow, Enum.Material.Snow, DECOR), "Detail")
		end
	end
	for _ = 1, 12 do
		local pos = randomClearPoint(70, MAP.Radius - 30, 3)
		if pos then
			local a = math.random() * math.pi * 2
			candyCane(decor, pos, 10, Vector3.new(math.cos(a), 0, math.sin(a)))
		end
	end
	for _ = 1, 26 do
		local pos = randomClearPoint(50, MAP.Radius - 20, 0)
		if pos then
			floatingLantern(decor, pos + Vector3.new(0, 14 + math.random() * 18, 0))
		end
	end
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------

-- Warns about anything a hand-built map is missing.
function MapBuilder:Validate(map: Instance)
	local required = { "FrozenStarPlaza", "CenterTree", "Plots" }
	for _, name in ipairs(required) do
		if not map:FindFirstChild(name) then
			warn("[SWW] MapBuilder (Server/MapBuilder.luau): Hand-built Map is missing '" .. name .. "'. See README.")
		end
	end
	local plots = map:FindFirstChild("Plots")
	if plots then
		for _, plot in ipairs(plots:GetChildren()) do
			for _, child in ipairs({ "Base", "PlayerSpawn", "Gate", "Sign", "Collector", "Barracks", "Buttons", "Items" }) do
				if not plot:FindFirstChild(child, true) then
					warn(string.format("[SWW] MapBuilder: %s is missing '%s'.", plot.Name, child))
				end
			end
		end
	end
end

-- A hand-built Map that is missing pieces gets simple generated ones, so
-- the game always starts. Every generated piece is logged with [SWW].
function MapBuilder:FillMissing(map: Instance)
	local function note(what: string)
		warn("[SWW] SWW (Server/MapBuilder.luau): MapBuilder: hand-built Map has no " .. what .. "; generated a simple one.")
	end
	if not map:FindFirstChild("FrozenStarPlaza") then
		note("FrozenStarPlaza")
		buildPlaza(map :: Folder)
	end
	if not map:FindFirstChild("CenterTree") then
		note("CenterTree")
		buildCenterTree(map :: Folder)
	end

	local plotsFolder = map:FindFirstChild("Plots")
	local hasPlot = false
	if plotsFolder then
		for _, child in ipairs(plotsFolder:GetChildren()) do
			if child:IsA("Model") then
				hasPlot = true
			end
		end
	end
	local count = math.clamp(MAP.PlotCount, 4, 8)
	if not plotsFolder or not hasPlot then
		note("Plots")
		if not plotsFolder then
			plotsFolder = Instance.new("Folder")
			plotsFolder.Name = "Plots"
			plotsFolder.Parent = map
		end
		for i = 1, count do
			plotFrames[i] = plotCFrame(i, count)
			buildPlot(plotsFolder :: Folder, i, count)
		end
		return
	end

	-- Fill in missing pieces of each hand-built plot.
	for _, plot in ipairs((plotsFolder :: Instance):GetChildren()) do
		if plot:IsA("Model") then
			local pivot = plot:GetPivot().Position
			local flat = Vector3.new(pivot.X, GROUND_Y, pivot.Z)
			local plotCF = CFrame.lookAt(flat, Vector3.new(0, GROUND_Y, 0))
			if flat.Magnitude < 1 then
				plotCF = CFrame.new(flat)
			end
			local function L(x: number, y: number, z: number): CFrame
				return plotCF * CFrame.new(x, y, z)
			end
			local label = plot.Name .. "."
			if not plot:FindFirstChild("Base", true) then
				note(label .. "Base")
				local base = part(plot, Vector3.new(MAP.PlotSize, 1, MAP.PlotSize), L(0, -0.4, 0), C.Snow, Enum.Material.Snow, SOLID)
				base.Name = "Base"
			end
			if not plot:FindFirstChild("PlayerSpawn", true) then
				note(label .. "PlayerSpawn")
				local spawnPart = part(plot, Vector3.new(4, 1, 4), L(0, 0.6, 0), C.Gold, Enum.Material.SmoothPlastic, DECOR)
				spawnPart.Name = "PlayerSpawn"
				spawnPart.Transparency = 1
			end
			if not plot:FindFirstChild("UnitSpawn", true) then
				note(label .. "Gate/UnitSpawn")
				buildGate(plot, L)
			end
			if not plot:FindFirstChild("Sign", true) then
				note(label .. "Sign")
				buildSign(plot, L)
			end
			if not plot:FindFirstChild("Collector", true) then
				note(label .. "Collector")
				buildCollector(plot, L)
			end
			if not plot:FindFirstChild("BarracksDoor", true) then
				note(label .. "Barracks")
				buildBarracks(plot, L)
			end
			local buttons = plot:FindFirstChild("Buttons")
			if not buttons then
				buttons = Instance.new("Folder")
				buttons.Name = "Buttons"
				buttons.Parent = plot
			end
			local items = plot:FindFirstChild("Items")
			if not items then
				items = Instance.new("Folder")
				items.Name = "Items"
				items.Parent = plot
			end
			for index, item in ipairs(Config.Tycoon.Items) do
				if not buttons:FindFirstChild("Button_" .. item.Id) then
					note(label .. "Buttons.Button_" .. item.Id)
					buildButton(buttons :: Folder, item, index, L)
				end
				if not items:FindFirstChild(item.Id) then
					note(label .. "Items." .. item.Id)
					local m = model(items, item.Id)
					local builder = ItemBuilders[item.Id]
					if builder then
						builder(m, L)
					else
						part(m, Vector3.new(6, 6, 6), L(0, 3, 20), C.Red, Enum.Material.SmoothPlastic, SOLID)
					end
					m:SetAttribute("ItemId", item.Id)
				end
			end
		end
	end
end

function MapBuilder:Build(): Folder
	local existing = Workspace:FindFirstChild("Map")
	if existing then
		print("[SWW] SWW: MapBuilder: using the hand-built Map in Workspace.")
		local ok, err = pcall(self.FillMissing, self, existing)
		if not ok then
			warn("[SWW] SWW (Server/MapBuilder.luau): MapBuilder (Server/MapBuilder.luau): filling in missing map pieces failed: " .. tostring(err))
		end
		self.Map = existing
		return existing
	end

	local startTime = os.clock()
	local map = Instance.new("Folder")
	map.Name = "Map"

	local count = math.clamp(MAP.PlotCount, 4, 8)
	for i = 1, count do
		plotFrames[i] = plotCFrame(i, count)
	end

	buildGround(map)
	buildPlaza(map)
	buildCenterTree(map)

	local plots = Instance.new("Folder")
	plots.Name = "Plots"
	plots.Parent = map
	for i = 1, count do
		buildPlot(plots, i, count)
	end

	buildPaths(map)
	buildDecor(map)

	map.Parent = Workspace
	self.Map = map

	local partCount = 0
	for _, d in ipairs(map:GetDescendants()) do
		if d:IsA("BasePart") then
			partCount += 1
		end
	end
	print(string.format("[MapBuilder] Built the Christmas Wonderland: %d parts in %.2fs", partCount, os.clock() - startTime))
	return map
end

function MapBuilder:Init(_services)
	self:Build()
end

return MapBuilder
