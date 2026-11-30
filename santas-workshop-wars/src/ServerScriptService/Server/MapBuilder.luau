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
		Snowman, GingerbreadHouse, ReindeerStatue, PresentPile, CandyCane,
		and the trees (CenterTree, TallPine, RoundSpruce, DecoratedTree,
		FrostedTree: see TreeBuilder). Tycoon items are built on demand by
		ItemBuilder (Items > <ItemId>, <ItemId>_Lv2, <ItemId>_Lv3).
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local TreeBuilder = require(script.Parent:WaitForChild("TreeBuilder", 20))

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

	-- Glowing capture circle in the controller's color (CaptureZone recolors
	-- every part and light in ZoneRing): a bright outer band, a soft inner
	-- band, and orbs + banners on the pillars around the plaza.
	local ring = model(map, "ZoneRing")
	local segments = MAP.PlazaRingSegments
	for band, info in ipairs({ { R, 1.8, 0 }, { R - 3.2, 0.9, 0.45 } }) do
		local r, width, transparency = info[1], info[2], info[3]
		for i = 1, segments do
			local angle = (i / segments) * math.pi * 2
			local pos = Vector3.new(math.cos(angle) * r, GROUND_Y + 0.12, math.sin(angle) * r)
			local tangent = Vector3.new(-math.sin(angle), 0, math.cos(angle))
			local seg = part(ring, Vector3.new(width, 0.3, (2 * math.pi * r / segments) * (band == 1 and 0.82 or 0.6)), CFrame.lookAt(pos, pos + tangent), Config.NeutralStarColor, Enum.Material.Neon, DECOR)
			seg.Name = "RingLight"
			seg.Transparency = transparency
		end
	end

	-- Raised snow-stone curb around the plaza (the "bigger ring").
	local curb = model(map, "PlazaCurb")
	local curbCount = 32
	local pathCount = math.clamp(MAP.PlotCount, 4, 8)
	for i = 1, curbCount do
		local angle = (i / curbCount) * math.pi * 2
		local r = R + 4.2
		-- Leave a gap where a plot path enters, so units and players do not
		-- walk through a solid-looking marble block (the curb is non-collide).
		local onPath = false
		for j = 1, pathCount do
			local pathAngle = (j - 1) / pathCount * math.pi * 2
			local diff = math.atan2(math.sin(angle - pathAngle), math.cos(angle - pathAngle))
			if math.abs(diff) * r < 8 then
				onPath = true
			end
		end
		if onPath then
			continue
		end
		local pos = Vector3.new(math.cos(angle) * r, GROUND_Y + 0.35, math.sin(angle) * r)
		local tangent = Vector3.new(-math.sin(angle), 0, math.cos(angle))
		part(curb, Vector3.new(1.6, 0.7, (2 * math.pi * r / curbCount) + 0.1), CFrame.lookAt(pos, pos + tangent), Color3.fromRGB(226, 232, 245), Enum.Material.Marble, DECOR)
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

	-- Pillars between the paths: candy-striped marble shafts, a glowing orb
	-- and a hanging banner, both in the controller's color (in ZoneRing).
	local plotCount = math.clamp(MAP.PlotCount, 4, 8)
	local pillars = model(map, "PlazaPillars")
	for i = 1, plotCount do
		local angle = ((i - 0.5) / plotCount) * math.pi * 2
		local dir = Vector3.new(math.cos(angle), 0, math.sin(angle))
		local base = dir * (R + 7) + Vector3.new(0, GROUND_Y, 0)
		local face = CFrame.lookAt(base, Vector3.new(0, GROUND_Y, 0))
		part(pillars, Vector3.new(4, 1.2, 4), face * CFrame.new(0, 0.6, 0), Color3.fromRGB(226, 232, 245), Enum.Material.Marble, SOLID)
		cyl(pillars, 12, 2, face * CFrame.new(0, 7.2, 0), C.White, Enum.Material.Marble, SOLID)
		for _, y in ipairs({ 4, 7.2, 10.4 }) do
			cyl(pillars, 0.9, 2.15, face * CFrame.new(0, y, 0), C.Red, Enum.Material.SmoothPlastic, DECOR)
		end
		part(pillars, Vector3.new(3, 0.8, 3), face * CFrame.new(0, 13.6, 0), C.Gold, Enum.Material.Metal, DECOR)
		local orb = ball(ring, 2.2, face * CFrame.new(0, 15.2, 0), Config.NeutralStarColor, Enum.Material.Neon, DECOR)
		orb.Name = "PillarOrb"
		addLight(orb, Config.NeutralStarColor, 18, 1.4)
		part(pillars, Vector3.new(3.8, 0.3, 0.3), face * CFrame.new(0, 12.6, -1.25), C.Gold, Enum.Material.Metal, DECOR)
		local banner = part(ring, Vector3.new(3.2, 6, 0.15), face * CFrame.new(0, 9.4, -1.25), Config.NeutralStarColor, Enum.Material.Fabric, DECOR)
		banner.Name = "Banner"
		local tip = wedge(ring, Vector3.new(0.15, 1.2, 1.6), face * CFrame.new(0, 5.8, -1.25) * CFrame.Angles(0, math.pi / 2, math.pi), Config.NeutralStarColor, Enum.Material.Fabric, DECOR)
		tip.Name = "BannerTip"
		tag(part(pillars, Vector3.new(4.4, 0.6, 4.4), face * CFrame.new(0, 14.2, 0), C.Snow, Enum.Material.Snow, DECOR), "Detail")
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

	-- (The presents under the big tree are part of the CenterTree model now.)
end

--------------------------------------------------------------------------
-- Trees (TreeBuilder): one seeded RNG + templates built once and cloned
--------------------------------------------------------------------------
local treeRng: Random? = nil
local treeTemplates = nil

local function trees()
	if not treeTemplates then
		treeRng = Random.new(Config.Trees.Seed)
		local folder = ServerStorage:FindFirstChild("SWW_TreeTemplates")
		if not folder then
			folder = Instance.new("Folder")
			folder.Name = "SWW_TreeTemplates"
			folder.Parent = ServerStorage
		end
		treeTemplates = TreeBuilder.BuildTemplates(folder, treeRng :: Random)
	end
	return treeTemplates, treeRng :: Random
end

local function buildCenterTree(map: Folder)
	local _, rng = trees()
	TreeBuilder.BuildCenterTree(map, Vector3.new(0, GROUND_Y, 0), MAP.CenterTreeHeight, rng)
end

--------------------------------------------------------------------------
-- Tycoon plot
--------------------------------------------------------------------------
local function buildWorkshop(plot: Model, L: (number, number, number) -> CFrame)
	local w = model(plot, "Workshop")
	part(w, Vector3.new(40, 14, 16), L(0, 7, 34), Color3.fromRGB(150, 46, 40), Enum.Material.WoodPlanks, SOLID).Name = "Walls"
	part(w, Vector3.new(40.6, 1.2, 16.6), L(0, 0.6, 34), C.White, Enum.Material.SmoothPlastic, SOLID)
	-- Candy-cane corner posts (red / white stripes).
	for _, x in ipairs({ -20.3, 20.3 }) do
		for i = 0, 3 do
			cyl(w, 3.5, 1.3, L(x, 1.75 + i * 3.5, 25.9), i % 2 == 0 and C.Red or C.White, Enum.Material.SmoothPlastic, DECOR)
		end
	end

	-- Big snow-covered gable roof with a deep overhang (thick snow layer on top).
	wedge(w, Vector3.new(42.6, 9, 10.5), L(0, 18.5, 28.75), C.DarkRed, Enum.Material.WoodPlanks, SOLID).Name = "RoofWood"
	wedge(w, Vector3.new(42.6, 9, 10.5), L(0, 18.5, 39.25) * CFrame.Angles(0, math.pi, 0), C.DarkRed, Enum.Material.WoodPlanks, SOLID).Name = "RoofWood"
	wedge(w, Vector3.new(43, 7.4, 8.6), L(0, 20.3, 29.9), C.Snow, Enum.Material.Snow, DECOR)
	wedge(w, Vector3.new(43, 7.4, 8.6), L(0, 20.3, 38.1) * CFrame.Angles(0, math.pi, 0), C.Snow, Enum.Material.Snow, DECOR)
	-- Candy trim along the front eave.
	for i = 0, 10 do
		local trim = part(w, Vector3.new(3.9, 0.8, 0.8), L(-19.5 + i * 3.9, 13.7, 23.3), i % 2 == 0 and C.Red or C.White, Enum.Material.SmoothPlastic, DECOR)
		if i % 2 == 0 then
			trim.Name = "CandyTrim"
		end
	end
	-- Snow piles around the house.
	for _, spot in ipairs({ { -16, 24.4 }, { 16, 24.4 }, { -17, 44.6 }, { 17, 44.6 }, { -9, 24.6 }, { 9, 24.6 } }) do
		local big = math.abs(spot[1]) > 12
		tag(blob(w, big and Vector3.new(7, 3.2, 6) or Vector3.new(5, 1.8, 2.4), L(spot[1], 0.3, spot[2]), C.Snow, Enum.Material.Snow, DECOR), "Detail")
	end
	-- Warm porch lamps by the door.
	for _, x in ipairs({ -4, 4 }) do
		local lamp = part(w, Vector3.new(0.9, 1.3, 0.9), L(x, 9.6, 25.3), C.WarmLight, Enum.Material.Neon, DECOR)
		lamp.Name = "PorchLamp"
	end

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
	icicles(w, L(-21, 13.2, 23.4).Position, L(21, 13.2, 23.4).Position, 1.6)
	icicles(w, L(-21, 13.2, 44.6).Position, L(21, 13.2, 44.6).Position, 2)
	stringLights(w, L(-21, 14.6, 23.1).Position, L(21, 14.6, 23.1).Position, 3.5, 0.6)
	-- Above the roof snow cap (its surface is ~23.8 at the ridge), or the bulbs are buried.
	stringLights(w, L(-21, 24.5, 34).Position, L(21, 24.5, 34).Position, 5, 0.3)

	-- Chimney with glowing embers, smoke and a crackling fireplace sound.
	part(w, Vector3.new(4, 13, 4), L(12, 20.5, 38), C.Brick, Enum.Material.Brick, SOLID)
	part(w, Vector3.new(4.6, 0.8, 4.6), L(12, 27.2, 38), C.Snow, Enum.Material.Snow, DECOR)
	local embers = part(w, Vector3.new(3, 0.3, 3), L(12, 27.7, 38), C.Orange, Enum.Material.Neon, DECOR)
	addLight(embers, C.Orange, 12, 2)
	smokeEmitter(embers, 4)
	local fireplace = part(w, Vector3.new(1, 1, 1), L(12, 3, 34), C.Orange, Enum.Material.SmoothPlastic, DECOR)
	fireplace.Name = "FireplaceSound"
	fireplace.Transparency = 1
	tag(fireplace, "FireplaceSound")

	-- WORKSHOP LEVEL decorations (hidden until TycoonManager shows them as
	-- the plot's Workshop Level rises; see Config.Tycoon.WorkshopLevels).
	local function levelGroup(level: number): Model
		local g = model(w, "WorkshopLevel" .. level)
		g:SetAttribute("WorkshopLevel", level)
		return g
	end
	local function hideGroup(g: Model)
		for _, d in ipairs(g:GetDescendants()) do
			if d:IsA("BasePart") then
				d:SetAttribute("ShowTransparency", d.Transparency)
				d.Transparency = 1
			elseif d:IsA("ParticleEmitter") or d:IsA("Light") then
				d.Enabled = false
			end
		end
	end
	-- Level 2: wreaths on the windows.
	local g2 = levelGroup(2)
	for _, x in ipairs({ -12, 12 }) do
		wreath(g2, L(x, 8, 25.3), 1.3)
	end
	-- Level 3: more lit windows (upper row + both sides).
	local g3 = levelGroup(3)
	for _, x in ipairs({ -12, 12 }) do
		part(g3, Vector3.new(5, 1.6, 0.3), L(x, 12, 25.85), C.WarmLight, Enum.Material.Neon, DECOR)
	end
	for _, x in ipairs({ -20.25, 20.25 }) do
		part(g3, Vector3.new(0.3, 4, 5), L(x, 8, 34), C.WarmLight, Enum.Material.Neon, DECOR)
	end
	-- Level 4: a second chimney with extra smoke.
	local g4 = levelGroup(4)
	part(g4, Vector3.new(3.4, 11, 3.4), L(-12, 20.5, 38), C.Brick, Enum.Material.Brick, DECOR)
	part(g4, Vector3.new(4, 0.8, 4), L(-12, 26.2, 38), C.Snow, Enum.Material.Snow, DECOR)
	local embers2 = part(g4, Vector3.new(2.6, 0.3, 2.6), L(-12, 26.7, 38), C.Orange, Enum.Material.Neon, DECOR)
	smokeEmitter(embers2, 4)
	-- Level 5: bigger roof with a bell tower on the ridge.
	local g5 = levelGroup(5)
	part(g5, Vector3.new(6, 5, 6), L(0, 25.5, 34), C.DarkRed, Enum.Material.WoodPlanks, DECOR)
	wedge(g5, Vector3.new(7.4, 3.2, 3.7), L(0, 29.6, 32.15), C.Snow, Enum.Material.Snow, DECOR)
	wedge(g5, Vector3.new(7.4, 3.2, 3.7), L(0, 29.6, 35.85) * CFrame.Angles(0, math.pi, 0), C.Snow, Enum.Material.Snow, DECOR)
	ball(g5, 1.6, L(0, 25.1, 30.9), C.Gold, Enum.Material.Metal, DECOR)
	-- Level 6: golden star on the bell tower + lights down the roof.
	local g6 = levelGroup(6)
	ball(g6, 1.8, L(0, 32.7, 34), C.Gold, Enum.Material.Neon, DECOR)
	part(g6, Vector3.new(0.4, 3.4, 0.4), L(0, 32.7, 34) * CFrame.Angles(0, 0, math.rad(45)), C.Gold, Enum.Material.Neon, DECOR)
	part(g6, Vector3.new(0.4, 3.4, 0.4), L(0, 32.7, 34) * CFrame.Angles(0, 0, math.rad(-45)), C.Gold, Enum.Material.Neon, DECOR)
	for _, x in ipairs({ -21.5, 21.5 }) do
		part(g6, Vector3.new(0.4, 0.4, 13.9), L(x, 18.5, 28.75) * CFrame.Angles(math.rad(-40.6), 0, 0), C.Gold, Enum.Material.Neon, DECOR)
	end
	for _, g in ipairs({ g2, g3, g4, g5, g6 }) do
		hideGroup(g)
	end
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
		local count = math.max(1, math.floor((b - a).Magnitude / 12))
		local prevTop = nil
		for i = 0, count do
			local p = a:Lerp(b, i / count)
			local base = L(p.X, 0, p.Z).Position
			part(fence, Vector3.new(0.8, 4, 0.8), CFrame.new(base + Vector3.new(0, 2, 0)), C.Wood, Enum.Material.Wood, SOLID)
			part(fence, Vector3.new(1, 0.4, 1), CFrame.new(base + Vector3.new(0, 4.2, 0)), C.Snow, Enum.Material.Snow, DECOR)
			local top = base + Vector3.new(0, 4.1, 0)
			if prevTop then
				beam(fence, prevTop - Vector3.new(0, 1.5, 0), top - Vector3.new(0, 1.5, 0), 0.3, 0.5, C.Wood, Enum.Material.Wood, SOLID)
				stringLights(fence, prevTop, top, 8, 0.8)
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
	part(b, Vector3.new(16, 10, 12), L(-30, 5, -32), Color3.fromRGB(36, 92, 60), Enum.Material.Concrete, SOLID)
	part(b, Vector3.new(16.6, 0.8, 12.6), L(-30, 10.2, -32), C.Snow, Enum.Material.Snow, DECOR)
	for _, x in ipairs({ -37, -32.3, -27.7, -23 }) do
		part(b, Vector3.new(2, 2, 2), L(x, 11.6, -37.5), C.Snow, Enum.Material.Snow, DECOR)
	end
	for _, x in ipairs({ -38, -22 }) do
		for i = 0, 4 do
			local color = C.Red
			if i % 2 == 1 then
				color = C.White
			end
			cyl(b, 2.2, 1.8, L(x, 1.1 + i * 2.2, -38), color, Enum.Material.SmoothPlastic, DECOR)
		end
	end
	local door = part(b, Vector3.new(5, 7, 0.4), L(-30, 3.5, -38.2), C.DarkWood, Enum.Material.Wood, SOLID)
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
	cyl(b, 8, 0.4, L(-30, 14, -32), C.Gold, Enum.Material.Metal, DECOR)
	local flag = part(b, Vector3.new(0.2, 2.6, 4), L(-30, 16.5, -34), C.White, Enum.Material.Fabric, DECOR)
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
	local level = Instance.new("TextLabel")
	level.Name = "WorkshopLevelLabel"
	level.BackgroundTransparency = 1
	level.Position = UDim2.fromScale(0, 1)
	level.Size = UDim2.fromScale(1, 0.45)
	level.Text = ""
	level.TextScaled = true
	level.Font = Enum.Font.FredokaOne
	level.TextColor3 = C.Gold
	level.TextStrokeTransparency = 0
	level.Parent = signGui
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

	-- Buttons and items are built on demand by TycoonManager (ItemBuilder):
	-- 20 item slots, see ItemBuilder.SLOTS.
	local buttons = Instance.new("Folder")
	buttons.Name = "Buttons"
	buttons.Parent = plot
	local items = Instance.new("Folder")
	items.Name = "Items"
	items.Parent = plot

	-- Little decorations inside the plot (clear of the 20 item slots).
	local templates, rng = trees()
	local yard = TreeBuilder.Place(templates, "DecoratedTree", plot, L(36, 0, 35) * CFrame.Angles(0, rng:NextNumber(0, math.pi * 2), 0), 0.85, rng)
	if yard then
		yard.Name = "YardTree"
	end
	presentPile(plot, L(-14, 0, -36).Position, 3)
end

-- Path from each plot gate to the plaza, lined with posts and lights.
local function buildPaths(map: Folder)
	local paths = Instance.new("Folder")
	paths.Name = "Paths"
	paths.Parent = map
	for index, plotCF in ipairs(plotFrames) do
		local startZ = -MAP.PlotSize / 2
		-- End at the plaza edge (hidden under the ring band): running into the
		-- plaza disc puts two coplanar tops on top of each other and they flicker.
		local endZ = -(MAP.PlotDistance - MAP.PlazaRadius)
		local length = math.abs(endZ - startZ)
		local midZ = (startZ + endZ) / 2
		local pathPart = part(paths, Vector3.new(14, 0.3, length), plotCF * CFrame.new(0, -0.1, midZ), C.Path, Enum.Material.Cobblestone, SOLID)
		pathPart.Name = "Path" .. index

		local spacing = 18
		local posts = math.floor(length / spacing)
		for _, side in ipairs({ -1, 1 }) do
			local prev = nil
			for i = 0, posts do
				local z = startZ - i * spacing
				local base = (plotCF * CFrame.new(side * 8.5, 0, z)).Position
				if i % 4 == 1 then
					candyCane(paths, base, 6, (plotCF.RightVector * side))
				else
					stripedPost(paths, base, 4)
				end
				local top = base + Vector3.new(0, 4.4, 0)
				if prev then
					stringLights(paths, prev, top, 8, 1)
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

-- Spots already taken by decor / trees: { Pos, Radius }.
local occupied: { { Pos: Vector3, Radius: number } } = {}

local function occupy(pos: Vector3, radius: number)
	table.insert(occupied, { Pos = Vector3.new(pos.X, GROUND_Y, pos.Z), Radius = radius })
end

local function isFree(pos: Vector3, radius: number): boolean
	for _, spot in ipairs(occupied) do
		local dx, dz = spot.Pos.X - pos.X, spot.Pos.Z - pos.Z
		if math.sqrt(dx * dx + dz * dz) < spot.Radius + radius then
			return false
		end
	end
	return true
end

local function randomClearPoint(minR: number, maxR: number, margin: number): Vector3?
	for _ = 1, 30 do
		local angle = math.random() * math.pi * 2
		local r = minR + math.random() * (maxR - minR)
		local pos = Vector3.new(math.cos(angle) * r, GROUND_Y, math.sin(angle) * r)
		if isClear(pos, margin) and isFree(pos, margin + 2) then
			return pos
		end
	end
	return nil
end

-- Groves of trees: between plots and around the outer ring. Seeded, so the
-- forest is identical on every server. Never on paths, gates, plots (and
-- their buy buttons) or the plaza: isClear() + the occupied list.
local function plantGroves(parent: Instance)
	local templates, rng = trees()
	local cfg = Config.Trees
	local count = #plotFrames
	local planted = 0

	local function tryPlant(pos: Vector3): boolean
		local variety = TreeBuilder.PickVariety(rng)
		local scale = rng:NextNumber(cfg.ScaleMin, cfg.ScaleMax)
		local radius = (TreeBuilder.Radius[variety] or 10) * scale
		if not isClear(pos, radius) or not isFree(pos, radius) then
			return false
		end
		local tree = TreeBuilder.Place(templates, variety, parent, CFrame.new(pos) * CFrame.Angles(0, rng:NextNumber(0, math.pi * 2), 0), scale, rng)
		if tree then
			occupy(pos, radius)
			planted += 1
			return true
		end
		return false
	end

	for i = 1, count do
		-- Grove between plot i and i+1.
		local between = ((i - 0.5) / count) * math.pi * 2
		local groveCenter = Vector3.new(math.cos(between), 0, math.sin(between)) * rng:NextNumber(238, 256)
		local placed = 0
		for _ = 1, 24 do
			if placed >= cfg.GroveSize then
				break
			end
			local offset = Vector3.new(rng:NextNumber(-22, 22), 0, rng:NextNumber(-22, 22))
			if tryPlant(groveCenter + offset) then
				placed += 1
			end
		end
		-- Outer ring behind plot i.
		local behind = ((i - 1) / count) * math.pi * 2
		placed = 0
		for _ = 1, 24 do
			if placed >= cfg.RingTreesPerPlot then
				break
			end
			local angle = behind + rng:NextNumber(-0.38, 0.38)
			local r = rng:NextNumber(286, 304)
			if tryPlant(Vector3.new(math.cos(angle) * r, GROUND_Y, math.sin(angle) * r)) then
				placed += 1
			end
		end
	end
	return planted
end

-- Snow colour patches, ice patches and a lantern-lit footpath ring that
-- links every plot path between the plaza and the gingerbread houses.
local function buildGroundDetail(decor: Instance)
	local ground = Instance.new("Folder")
	ground.Name = "GroundDetail"
	ground.Parent = decor
	local shades = { Color3.fromRGB(232, 240, 255), Color3.fromRGB(222, 232, 250), Color3.fromRGB(246, 249, 255), Color3.fromRGB(228, 238, 246) }
	local placed = 0
	-- Snow patches all share one top height, so two that overlap z-fight:
	-- keep them apart from each other.
	local patches: { { Pos: Vector3, Radius: number } } = {}
	for _ = 1, 120 do
		if placed >= MAP.SnowPatches then
			break
		end
		local size = math.random(26, 60)
		local pos = randomClearPoint(70, MAP.Radius - 30, size / 2)
		if pos then
			for _, other in ipairs(patches) do
				local dx, dz = other.Pos.X - pos.X, other.Pos.Z - pos.Z
				if math.sqrt(dx * dx + dz * dz) < other.Radius + size / 2 then
					pos = nil
					break
				end
			end
		end
		if pos then
			table.insert(patches, { Pos = pos, Radius = size / 2 })
			local patch = cyl(ground, 0.06, size, CFrame.new(pos + Vector3.new(0, 0.02, 0)), shades[math.random(1, #shades)], Enum.Material.Snow, DECOR)
			patch.Name = "SnowPatch"
			placed += 1
		end
	end
	placed = 0
	for _ = 1, 60 do
		if placed >= MAP.IcePatches then
			break
		end
		local size = math.random(8, 16)
		local pos = randomClearPoint(80, MAP.Radius - 40, size / 2 + 2)
		-- Not on the footpath ring: its top is only 0.01 above the ice and flickers.
		if pos and math.abs(Vector3.new(pos.X, 0, pos.Z).Magnitude - MAP.FootpathRadius) < size / 2 + 3 then
			pos = nil
		end
		if pos then
			local ice = cyl(ground, 0.12, size, CFrame.new(pos + Vector3.new(0, 0.04, 0)), C.Ice, Enum.Material.Glacier, DECOR)
			ice.Name = "IcePatch"
			ice.Reflectance = 0.3
			ice.Transparency = 0.15
			occupy(pos, size / 2)
			placed += 1
		end
	end

	-- Footpath ring with lanterns.
	local path = Instance.new("Folder")
	path.Name = "Footpath"
	path.Parent = decor
	local r = MAP.FootpathRadius
	local pieces = 48
	for i = 1, pieces do
		local angle = (i / pieces) * math.pi * 2
		local pos = Vector3.new(math.cos(angle) * r, GROUND_Y + 0.05, math.sin(angle) * r)
		local tangent = Vector3.new(-math.sin(angle), 0, math.cos(angle))
		part(path, Vector3.new(6, 0.12, (2 * math.pi * r / pieces) + 0.4), CFrame.lookAt(pos, pos + tangent), Color3.fromRGB(205, 196, 220), Enum.Material.Cobblestone, DECOR)
	end
	local lanterns = MAP.FootpathLanterns
	for i = 1, lanterns do
		local angle = ((i - 0.25) / lanterns) * math.pi * 2
		local side = (i % 2 == 0) and 4.2 or -4.2
		local base = Vector3.new(math.cos(angle) * (r + side), GROUND_Y, math.sin(angle) * (r + side))
		cyl(path, 5, 0.35, CFrame.new(base + Vector3.new(0, 2.5, 0)), C.Black, Enum.Material.Metal, DECOR)
		local lamp = part(path, Vector3.new(1, 1.3, 1), CFrame.new(base + Vector3.new(0, 5.4, 0)), C.WarmLight, Enum.Material.Neon, DECOR)
		lamp.Name = "PathLantern"
		part(path, Vector3.new(1.4, 0.3, 1.4), CFrame.new(base + Vector3.new(0, 6.2, 0)), C.Snow, Enum.Material.Snow, DECOR)
		if i % MAP.FootpathLightEvery == 0 then
			addLight(lamp, C.WarmLight, 16, 1.2)
		end
		occupy(base, 1.5)
	end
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

		-- Presents and a snowman between plots (the grove grows around them).
		presentPile(decor, dir * 222 + side * 12, 6)
		occupy(dir * 222 + side * 12, 5)
		snowman(decor, CFrame.new(dir * 220 - side * 12) * facing.Rotation, 1)
		occupy(dir * 220 - side * 12, 4)

		-- Gingerbread house near the plaza, facing it.
		gingerbreadHouse(decor, CFrame.new(dir * 112) * facing.Rotation, 1)
		occupy(dir * 112, 10)
		candyCane(decor, dir * 104 + side * 9, 8, -dir)
		candyCane(decor, dir * 104 - side * 9, 8, -dir)

		-- Frozen pond with a snowy rim.
		local pondCenter = dir * 168
		occupy(pondCenter, 15)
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

	buildGroundDetail(decor)

	-- Tree groves (seeded): between plots and around the outer ring.
	local groves = Instance.new("Folder")
	groves.Name = "Trees"
	groves.Parent = decor
	plantGroves(groves)

	-- Scattered snowdrifts, candy canes and floating lanterns.
	for _ = 1, 28 do
		local pos = randomClearPoint(60, MAP.Radius - 30, 2)
		if pos then
			tag(blob(decor, Vector3.new(math.random(6, 14), math.random(2, 4), math.random(6, 12)), CFrame.new(pos) * CFrame.Angles(0, math.random() * math.pi, 0), C.Snow, Enum.Material.Snow, DECOR), "Detail")
		end
	end
	for _ = 1, 6 do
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
			-- (Missing buttons / items are fine: TycoonManager builds them
			-- with ItemBuilder when they are needed.)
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
	-- Seeded so every server gets the same layout (trees, drifts, lanterns).
	math.randomseed(Config.Trees.Seed)
	table.clear(occupied)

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
	print(string.format("[SWW] MapBuilder: built the Christmas Wonderland: %d parts in %.2fs", partCount, os.clock() - startTime))
	-- The shared math.random was seeded for a fixed layout; reseed it so
	-- gameplay rolls (plaza events, drop spots) differ between servers.
	math.randomseed(math.floor(os.clock() * 1e6) + os.time())
	return map
end

function MapBuilder:Init(_services)
	self:Build()
end

return MapBuilder
