--[[
	TreeBuilder  (ModuleScript)
	Location: ServerScriptService > Server > TreeBuilder

	Every tree in the game, in a chunky classic-Roblox low-poly style.

	  * The CENTER TREE (Frozen Star Plaza showpiece, about 120 parts):
	    7 cone tiers, each made of 4 wedges, so it reads as a cone from every
	    side. Each tier is slightly offset and rotated, wears a snow cap, and
	    carries ornaments. There's a thick trunk on a snowy mound, a warm
	    spiral of twinkling bulbs, hanging candy canes, presents at the base,
	    a big glowing star and a soft sparkle volume.
	  * Four GIANT TREE varieties (40 parts or fewer each), built ONCE as
	    templates and cloned:
	        TallPine       tiered cone, heavy snow
	        RoundSpruce    fat and round (stacked snowy puffs)
	        DecoratedTree  mini Christmas tree with lights, ornaments and a star
	        FrostedTree    bare tree with frosted branches
	    Each clone gets its own seeded scale, rotation and slight tint.

	Tags used by the client (AtmosphereClient):
	  "Tree"        on every tree model (detail level + sway bookkeeping)
	  "TreeDetail"  ornaments, bulbs, canes: hidden on Low and on distant trees
	  "TreeLOD"     filler tiers hidden on Low ("fewer tiers")
	  "TreeSway"    top tiers that sway gently in the wind near players
	  "TwinkleLight" + attribute Palette = "Warm": warm twinkling bulbs

	Hand-built replacements: ServerStorage > Models > CenterTree / TallPine /
	RoundSpruce / DecoratedTree (or the legacy name ChristmasTree) / FrostedTree.
	Pivot = centre of the trunk base on the ground.
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local TreeBuilder = {}

TreeBuilder.Varieties = { "TallPine", "RoundSpruce", "DecoratedTree", "FrostedTree" }

-- Footprint radius (studs) of each template at scale 1, used for placement.
TreeBuilder.Radius = {
	TallPine = 11,
	RoundSpruce = 13,
	DecoratedTree = 7,
	FrostedTree = 9,
}

local C = {
	Pine = Color3.fromRGB(34, 120, 62),
	PineDark = Color3.fromRGB(22, 92, 50),
	Snow = Color3.fromRGB(244, 249, 255),
	Trunk = Color3.fromRGB(110, 70, 40),
	Bark = Color3.fromRGB(96, 78, 66),
	Frost = Color3.fromRGB(225, 240, 255),
	Gold = Color3.fromRGB(255, 205, 70),
	Red = Color3.fromRGB(220, 40, 50),
	Blue = Color3.fromRGB(70, 130, 255),
	White = Color3.fromRGB(250, 250, 250),
}
local ORNAMENTS = { C.Red, C.Gold, C.Blue }
local WARM_BULBS = {
	Color3.fromRGB(255, 205, 90), -- gold
	Color3.fromRGB(255, 240, 200), -- warm white
	Color3.fromRGB(255, 90, 70), -- red
	Color3.fromRGB(255, 150, 60), -- amber
}
local PRESENTS = {
	Color3.fromRGB(205, 30, 45),
	Color3.fromRGB(30, 150, 70),
	Color3.fromRGB(60, 110, 230),
	Color3.fromRGB(170, 70, 210),
	Color3.fromRGB(245, 245, 250),
}

--------------------------------------------------------------------------
-- Part helpers (everything Anchored; decoration never collides or blocks raycasts)
--------------------------------------------------------------------------
local function newPart(className: string, parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?, solid: boolean?): BasePart
	local p: any = Instance.new(className)
	p.Anchored = true
	p.CanCollide = solid == true
	if not solid then
		p.CanQuery = false
		p.CanTouch = false
	end
	p.CastShadow = false
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.SmoothPlastic
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

local function cyl(parent, height, diameter, cf, color, material, solid)
	local p = newPart("Part", parent, Vector3.new(height, diameter, diameter), cf * CFrame.Angles(0, 0, math.pi / 2), color, material, solid)
	p.Shape = Enum.PartType.Cylinder
	return p
end

local function ball(parent, diameter, cf, color, material)
	local p = newPart("Part", parent, Vector3.new(diameter, diameter, diameter), cf, color, material)
	p.Shape = Enum.PartType.Ball
	return p
end

local function blob(parent, size, cf, color, material)
	local p = newPart("Part", parent, size, cf, color, material)
	local mesh = Instance.new("SpecialMesh")
	mesh.MeshType = Enum.MeshType.Sphere
	mesh.Parent = p
	return p
end

local function segment(parent, a: Vector3, b: Vector3, thickness: number, color, material)
	local delta = b - a
	local p = newPart("Part", parent, Vector3.new(delta.Magnitude, thickness, thickness), CFrame.lookAt((a + b) / 2, b) * CFrame.Angles(0, math.pi / 2, 0), color, material)
	p.Shape = Enum.PartType.Cylinder
	return p
end

local function tag(inst: Instance, name: string)
	CollectionService:AddTag(inst, name)
end

local function tagAll(list: { Instance }, name: string)
	for _, inst in ipairs(list) do
		tag(inst, name)
	end
end

-- One cone tier: 4 wedges around the centre, slopes facing out ("cross
-- gable"). Every side shows a clean triangle, the chunky classic look.
-- `count` = 2 builds only two opposite wedges (cheap snow caps).
local function coneTier(parent, base: Vector3, width: number, height: number, yaw: number, color, material, name: string, count: number?, depth: number?): { BasePart }
	local parts = {}
	local n = count or 4
	local stepAngle = (math.pi * 2) / 4
	for i = 0, 3 do
		if n == 4 or i % 2 == 0 then
			local angle = yaw + i * stepAngle
			local dir = Vector3.new(math.sin(angle), 0, math.cos(angle))
			local d = depth or width / 2
			local pos = base + dir * (d / 2) + Vector3.new(0, height / 2, 0)
			-- WedgePart: full height at its back (+Z), slope down to the front (-Z).
			-- lookAt points -Z outward, so the low edge sits on the outside.
			local w = newPart("WedgePart", parent, Vector3.new(width, height, d), CFrame.lookAt(pos, pos + dir), color, material)
			w.Name = name
			table.insert(parts, w)
		end
	end
	return parts
end

-- Classic stacked tiers: every tier is `overlap` steps tall, so the next
-- tier sits on its shoulders and each one shows a skirt (overlap 2 = each
-- tier is half hidden by the one above). Widths shrink linearly by `shrink`.
local function tierLayout(tiers: number, trunkH: number, topY: number, w0: number, shrink: number, overlap: number)
	local step = (topY - trunkH) / ((tiers - 1) + overlap)
	local function width(i: number): number
		return w0 * (1 - shrink * i / (tiers - 1))
	end
	return step, step * overlap, width
end

-- White cap with the SAME slope as its tier, covering the top of the tier's
-- visible skirt (`snowBand` = how far below the next tier the snow reaches,
-- in steps) and bulging slightly out so it reads as a thick layer of snow.
local function snowCap(parent, base: Vector3, width: number, height: number, step: number, yaw: number, snowBand: number, count: number?): { BasePart }
	local capScale = math.clamp(1 - (step * (1 - snowBand)) / height, 0.2, 0.95)
	local h = height * capScale
	local capBase = base + Vector3.new(0, height - h + 0.3, 0)
	-- Same slope, shallower depth, but the FULL side width of the tier, so the
	-- snow covers the whole top band of every face (and the gable edges).
	return coneTier(parent, capBase, width + 0.7, h, yaw, C.Snow, Enum.Material.Snow, "SnowCap", count, width * capScale / 2 + 0.35)
end

local bulbCount = 0
local function bulb(parent, pos: Vector3, size: number, withLight: boolean?)
	bulbCount += 1
	local color = WARM_BULBS[bulbCount % #WARM_BULBS + 1]
	local p = ball(parent, size, CFrame.new(pos), color, Enum.Material.Neon)
	p.Name = "Bulb"
	p:SetAttribute("BaseColor", color)
	p:SetAttribute("Palette", "Warm")
	tag(p, "TwinkleLight")
	tag(p, "TreeDetail")
	if withLight then
		local light = Instance.new("PointLight")
		light.Color = color
		light.Range = 10
		light.Brightness = 1.2
		light.Shadows = false
		light.Parent = p
	end
	return p
end

local function ornament(parent, pos: Vector3, size: number, index: number)
	local o = ball(parent, size, CFrame.new(pos), ORNAMENTS[index % #ORNAMENTS + 1], Enum.Material.SmoothPlastic)
	o.Reflectance = 0.3
	o.Name = "Ornament"
	tag(o, "TreeDetail")
	return o
end

-- Point on one of a tier's 4 visible sides. Four wedges in a cross show a
-- vertical triangle "wall" on each side (the wedges' gable ends, at
-- width/2 from the centre) with the slopes tucked behind it, so decorations
-- go on those walls. `angle` = the side's facing (yaw + k * 90 deg), `along`
-- 0 = bottom .. 1 = apex, `side` slides across the wall (-0.5 .. 0.5 of the
-- tier width; keep |side| around 0.3+ on upper tiers so the tier below
-- doesn't hide it), `out` lifts the point off the wall.
local function facePoint(base: Vector3, width: number, height: number, angle: number, along: number, out: number, side: number?): Vector3
	local dir = Vector3.new(math.sin(angle), 0, math.cos(angle))
	local across = Vector3.new(dir.Z, 0, -dir.X)
	return base + dir * (width / 2 + out) + across * (width * (side or 0) * (1 - along)) + Vector3.new(0, height * along, 0)
end

local function star(parent, pos: Vector3, size: number): Model
	local m = Instance.new("Model")
	m.Name = "TreeStar"
	local core = ball(m, size * 0.55, CFrame.new(pos), C.Gold, Enum.Material.Neon)
	core.Name = "Core"
	for ring = 0, 1 do
		for i = 0, 4 do
			local cf = CFrame.new(pos) * CFrame.Angles(0, ring * math.pi / 2, 0) * CFrame.Angles(0, 0, math.rad(72 * i)) * CFrame.new(0, size * 0.5, 0)
			local spike = newPart("Part", m, Vector3.new(size * 0.28, size * 0.7, size * 0.16), cf, C.Gold, Enum.Material.Neon)
			spike.Name = "Spike"
		end
	end
	local light = Instance.new("PointLight")
	light.Name = "StarLight"
	light.Color = C.Gold
	light.Range = 45
	light.Brightness = 3
	light.Shadows = false
	light.Parent = core
	local sparkles = Instance.new("ParticleEmitter")
	sparkles.Name = "Sparkles"
	sparkles.Texture = Config.Textures.Sparkle
	sparkles.Rate = 6
	sparkles.Lifetime = NumberRange.new(1, 2)
	sparkles.Speed = NumberRange.new(1, 3)
	sparkles.SpreadAngle = Vector2.new(180, 180)
	sparkles.LightEmission = 1
	sparkles.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1.1), NumberSequenceKeypoint.new(1, 0) })
	sparkles.Color = ColorSequence.new(C.Gold)
	sparkles.Parent = core
	tag(sparkles, "AmbientFX")
	m.PrimaryPart = core
	tag(m, "SpinModel")
	m:SetAttribute("SpinSpeed", 0.5)
	tag(m, "TreeStarPulse")
	m.Parent = parent
	return m
end

local function present(parent, cf: CFrame, size: Vector3, index: number)
	local color = PRESENTS[index % #PRESENTS + 1]
	local ribbon = C.Gold
	if color == C.Gold then
		ribbon = C.Red
	end
	newPart("Part", parent, size, cf, color, Enum.Material.SmoothPlastic)
	-- One ribbon band wrapped over the top.
	newPart("Part", parent, Vector3.new(size.X * 0.22, size.Y + 0.08, size.Z + 0.08), cf, ribbon, Enum.Material.SmoothPlastic)
end

--------------------------------------------------------------------------
-- CENTER TREE (about 120 parts)
--------------------------------------------------------------------------
function TreeBuilder.BuildCenterTree(parent: Instance, basePos: Vector3, height: number, rng: Random)
	local override = ServerStorage:FindFirstChild("Models")
	override = override and override:FindFirstChild("CenterTree")
	if override and override:IsA("Model") then
		local clone = override:Clone()
		clone.Name = "CenterTree"
		clone:PivotTo(CFrame.new(basePos))
		clone.Parent = parent
		tag(clone, "Tree")
		return clone, clone:FindFirstChild("TreeStar", true)
	end

	local tree = Instance.new("Model")
	tree.Name = "CenterTree"
	local tiers = Config.Trees.CenterTiers
	local trunkH = height * 0.12
	local w0 = height * 0.52
	local step, tierH, tierWidth = tierLayout(tiers, trunkH, height * 0.9, w0, 0.76, 2.1)
	local function tierHeight(_i: number): number
		return tierH
	end

	-- Thick trunk on a snowy mound.
	local trunk = cyl(tree, trunkH + 2, height * 0.1, CFrame.new(basePos + Vector3.new(0, (trunkH + 2) / 2, 0)), C.Trunk, Enum.Material.Wood, true)
	trunk.Name = "Trunk"
	trunk.CanQuery = true
	blob(tree, Vector3.new(height * 0.2, 2.4, height * 0.2), CFrame.new(basePos), C.Snow, Enum.Material.Snow).Name = "SnowMound"

	local ornamentIndex = 0
	local bulbIndex = 0
	local caneCount = 0
	for i = 0, tiers - 1 do
		local w, h = tierWidth(i), tierHeight(i)
		-- Slight offset + rotation: not perfectly symmetrical.
		local offset = Vector3.new(rng:NextNumber(-1, 1), 0, rng:NextNumber(-1, 1)) * (w * 0.025)
		local yaw = math.rad(rng:NextNumber(-9, 9))
		local base = basePos + offset + Vector3.new(0, trunkH + i * step, 0)
		local green = C.Pine
		if i % 2 == 1 then
			green = C.PineDark
		end
		local tierParts = coneTier(tree, base, w, h, yaw, green, Enum.Material.Grass, "Foliage")
		local capParts = snowCap(tree, base, w, h, step, yaw, 0.25)
		if i == 1 or i == 3 then
			tagAll(tierParts, "TreeLOD") -- filler tiers hidden on Low
			tagAll(capParts, "TreeLOD")
		end

		-- Ornaments: two per tier on opposite faces (12 in total, tiers 0-5).
		if i < tiers - 1 then
			for k = 0, 1 do
				ornamentIndex += 1
				local angle = yaw + (k * 2 + (i % 2)) * (math.pi / 2)
				local across = (k == 0 and 0.32 or -0.32) + rng:NextNumber(-0.04, 0.04)
				ornament(tree, facePoint(base, w, h, angle, 0.12, 0.6, across), 1.6 + w * 0.05, ornamentIndex)
			end
		end
		-- Warm spiral of bulbs: 3 per tier stepping round the faces (18).
		if i < tiers - 1 then
			for k = 0, 2 do
				bulbIndex += 1
				-- Each bulb moves one slope round and slides sideways: a spiral.
				local angle = yaw + (bulbIndex % 4) * (math.pi / 2)
				local along = 0.05 + k * 0.1
				local side = (bulbIndex % 2 == 0) and 0.38 or -0.38
				local withLight = bulbIndex % 6 == 0 -- 3 real lights on the whole tree
				bulb(tree, facePoint(base, w, h, angle, along, 0.5, side), 1.3, withLight)
			end
		end
		-- Hanging candy canes on tiers 1-5 (5 canes, 2 parts each).
		if i >= 1 and i <= 5 then
			caneCount += 1
			local angle = yaw + (caneCount % 4) * (math.pi / 2) + math.pi / 2
			local hook = facePoint(base, w, h, angle, 0.06, 0.25, 0.3)
			local stick = cyl(tree, 1.8, 0.32, CFrame.new(hook - Vector3.new(0, 0.9, 0)), C.White, Enum.Material.SmoothPlastic)
			stick.Name = "CandyCane"
			tag(stick, "TreeDetail")
			local curl = segment(tree, hook, hook + Vector3.new(0.45, 0.45, 0), 0.32, C.Red, Enum.Material.SmoothPlastic)
			curl.Name = "CandyCane"
			tag(curl, "TreeDetail")
		end
		if i >= tiers - 2 then
			tagAll(tierParts, "TreeSway")
			tagAll(capParts, "TreeSway")
		end
	end

	-- Big glowing star (11 parts) above the top tier.
	local starSize = height * 0.11
	local topBase = trunkH + (tiers - 1) * step + tierHeight(tiers - 1)
	local treeStar = star(tree, basePos + Vector3.new(0, topBase + starSize * 0.35, 0), starSize)

	-- Wrapped presents piled around the base (5 presents, 2 parts each).
	for k = 0, 4 do
		local angle = k * (math.pi * 2 / 5) + rng:NextNumber(-0.2, 0.2)
		local r = w0 / 2 + 1.5 + rng:NextNumber(0, 2)
		local s = rng:NextNumber(2.2, 3.4)
		local size = Vector3.new(s, s * rng:NextNumber(0.7, 1.1), s)
		local pos = basePos + Vector3.new(math.cos(angle) * r, size.Y / 2, math.sin(angle) * r)
		present(tree, CFrame.new(pos) * CFrame.Angles(0, rng:NextNumber(0, math.pi), 0), size, k)
	end

	-- Invisible volume with gentle sparkles drifting around the tree.
	local volume = newPart("Part", tree, Vector3.new(w0 * 0.7, height * 0.6, w0 * 0.7), CFrame.new(basePos + Vector3.new(0, height * 0.45, 0)), C.Gold, Enum.Material.SmoothPlastic)
	volume.Name = "SparkleVolume"
	volume.Transparency = 1
	local sparkle = Instance.new("ParticleEmitter")
	sparkle.Name = "Sparkles"
	sparkle.Texture = Config.Textures.Sparkle
	sparkle.Rate = 5
	sparkle.Lifetime = NumberRange.new(1.5, 2.5)
	sparkle.Speed = NumberRange.new(0.2, 0.8)
	sparkle.LightEmission = 1
	sparkle.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(0.5, 0.5), NumberSequenceKeypoint.new(1, 0) })
	sparkle.Color = ColorSequence.new(Color3.fromRGB(255, 236, 170))
	sparkle.Shape = Enum.ParticleEmitterShape.Box
	sparkle.ShapeStyle = Enum.ParticleEmitterShapeStyle.Volume
	sparkle.Parent = volume
	tag(sparkle, "AmbientFX")

	tree:SetAttribute("Height", height)
	tree:SetAttribute("BaseRadius", w0 / 2)
	tree:SetAttribute("TrunkHeight", trunkH)
	tree:SetAttribute("TreeType", "Center")
	tree.WorldPivot = CFrame.new(basePos)
	tag(tree, "Tree")
	tree.Parent = parent
	return tree, treeStar
end

--------------------------------------------------------------------------
-- GIANT TREE TEMPLATES (built at the origin, scale 1, 40 parts or fewer)
--------------------------------------------------------------------------
local Templates = {}

-- Tall pine: 5 tiers, heavy snow. 38 parts.
Templates.TallPine = function(m: Model, rng: Random)
	local height = 46
	local tiers = 5
	local trunkH = height * 0.12
	local step, tierH, tw = tierLayout(tiers, trunkH, height, height * 0.46, 0.7, 2)
	local function th(_i)
		return tierH
	end
	cyl(m, trunkH + 2, 3.2, CFrame.new(0, (trunkH + 2) / 2, 0), C.Trunk, Enum.Material.Wood, true).Name = "Trunk"
	blob(m, Vector3.new(9, 1.8, 9), CFrame.new(), C.Snow, Enum.Material.Snow).Name = "SnowMound"
	for i = 0, tiers - 1 do
		local yaw = math.rad(rng:NextNumber(-10, 10))
		local base = Vector3.new(rng:NextNumber(-0.4, 0.4), trunkH + i * step, rng:NextNumber(-0.4, 0.4))
		local green = C.Pine
		if i % 2 == 1 then
			green = C.PineDark
		end
		local tierParts = coneTier(m, base, tw(i), th(i), yaw, green, Enum.Material.Grass, "Foliage")
		-- Heavy snow: full caps on the top 3 tiers, two-sided on the bottom 2.
		local capCount = 4
		if i < 2 then
			capCount = 2
		end
		local capParts = snowCap(m, base, tw(i), th(i), step, yaw, 0.38, capCount)
		if i == 1 then
			tagAll(tierParts, "TreeLOD")
			tagAll(capParts, "TreeLOD")
		end
		if i >= tiers - 2 then
			tagAll(tierParts, "TreeSway")
			tagAll(capParts, "TreeSway")
		end
	end
end

-- Fat round spruce: wide, short, puffy snowy layers. 9 parts.
Templates.RoundSpruce = function(m: Model, rng: Random)
	cyl(m, 5, 3.4, CFrame.new(0, 2.5, 0), C.Trunk, Enum.Material.Wood, true).Name = "Trunk"
	blob(m, Vector3.new(10, 1.8, 10), CFrame.new(), C.Snow, Enum.Material.Snow).Name = "SnowMound"
	local layers = {
		{ Size = Vector3.new(26, 12, 26), Y = 9 },
		{ Size = Vector3.new(20, 10, 20), Y = 15.5 },
		{ Size = Vector3.new(12, 8.5, 12), Y = 21 },
	}
	for i, layer in ipairs(layers) do
		local green = C.Pine
		if i % 2 == 0 then
			green = C.PineDark
		end
		local cf = CFrame.new(rng:NextNumber(-0.4, 0.4), layer.Y, rng:NextNumber(-0.4, 0.4)) * CFrame.Angles(0, rng:NextNumber(0, math.pi), 0)
		local puff = blob(m, layer.Size, cf, green, Enum.Material.Grass)
		puff.Name = "Foliage"
		local cap = blob(m, Vector3.new(layer.Size.X * 0.82, layer.Size.Y * 0.32, layer.Size.Z * 0.82), cf + Vector3.new(0, layer.Size.Y * 0.36, 0), C.Snow, Enum.Material.Snow)
		cap.Name = "SnowCap"
		if i == #layers then
			tag(puff, "TreeSway")
			tag(cap, "TreeSway")
		end
	end
end

-- Decorated mini Christmas tree: 4 tiers, lights, ornaments, star. 39 parts:
-- trunk, mound, 16 tier wedges, 8 snow-cap wedges, 6 bulbs, 4 ornaments, 3 star.
Templates.DecoratedTree = function(m: Model, rng: Random)
	local height = 20
	local tiers = 4
	local trunkH = height * 0.12
	local w0 = height * 0.62
	local step, tierH, tw = tierLayout(tiers, trunkH, height * 0.9, w0, 0.6, 2)
	local function th(_i)
		return tierH
	end
	cyl(m, trunkH + 1, 1.8, CFrame.new(0, (trunkH + 1) / 2, 0), C.Trunk, Enum.Material.Wood, true).Name = "Trunk"
	blob(m, Vector3.new(6, 1.2, 6), CFrame.new(), C.Snow, Enum.Material.Snow).Name = "SnowMound"
	local bulbs, ornaments = 0, 0
	for i = 0, tiers - 1 do
		local yaw = math.rad(rng:NextNumber(-8, 8))
		local base = Vector3.new(0, trunkH + i * step, 0)
		local tierParts = coneTier(m, base, tw(i), th(i), yaw, C.Pine, Enum.Material.Grass, "Foliage")
		local capParts = {}
		if i >= tiers - 2 then
			capParts = snowCap(m, base, tw(i), th(i), step, yaw, 0.25)
			tagAll(tierParts, "TreeSway")
			tagAll(capParts, "TreeSway")
		end
		if i < 3 then
			for k = 0, 1 do
				bulbs += 1
				bulb(m, facePoint(base, tw(i), th(i), yaw + (bulbs % 4) * math.pi / 2, 0.08 + k * 0.14, 0.3, k == 0 and 0.36 or -0.36), 0.8, false)
			end
		end
		if i < 2 then
			for k = 0, 1 do
				ornaments += 1
				ornament(m, facePoint(base, tw(i), th(i), yaw + (k * 2 + 1) * math.pi / 2, 0.1, 0.4, k == 0 and -0.3 or 0.3), 1.1, ornaments)
			end
		end
	end
	-- Small star: glowing core + two crossed spikes, the only real light.
	local top = Vector3.new(0, trunkH + (tiers - 1) * step + th(tiers - 1) + 0.6, 0)
	local core = ball(m, 1.4, CFrame.new(top), C.Gold, Enum.Material.Neon)
	core.Name = "StarCore"
	newPart("Part", m, Vector3.new(0.4, 2.4, 0.4), CFrame.new(top) * CFrame.Angles(0, 0, math.rad(45)), C.Gold, Enum.Material.Neon).Name = "StarSpike"
	newPart("Part", m, Vector3.new(0.4, 2.4, 0.4), CFrame.new(top) * CFrame.Angles(0, 0, math.rad(-45)), C.Gold, Enum.Material.Neon).Name = "StarSpike"
	local light = Instance.new("PointLight")
	light.Color = C.Gold
	light.Range = 14
	light.Brightness = 1.5
	light.Shadows = false
	light.Parent = core
	tag(light, "TreeDetail")
end

-- Bare snowy tree with frosted branches. 21 parts.
Templates.FrostedTree = function(m: Model, rng: Random)
	local trunkParts = {
		{ H = 10, D = 2.6, Y = 5 },
		{ H = 9, D = 2.0, Y = 14.5 },
		{ H = 7, D = 1.4, Y = 22.5 },
	}
	for _, t in ipairs(trunkParts) do
		cyl(m, t.H, t.D, CFrame.new(0, t.Y, 0), C.Bark, Enum.Material.Wood, t.Y < 10).Name = "Trunk"
	end
	blob(m, Vector3.new(8, 1.6, 8), CFrame.new(), C.Snow, Enum.Material.Snow).Name = "SnowMound"
	local top = ball(m, 2.6, CFrame.new(0, 26.5, 0), C.Frost, Enum.Material.Snow)
	top.Name = "Frost"
	tag(top, "TreeSway")
	for i = 1, 8 do
		local angle = i * (math.pi * 2 / 8) + rng:NextNumber(-0.25, 0.25)
		local y = 9 + i * 1.8
		local length = 8.5 - i * 0.45 + rng:NextNumber(-0.8, 0.8)
		local dir = Vector3.new(math.cos(angle), 0.55, math.sin(angle)).Unit
		local from = Vector3.new(0, y, 0)
		local tip = from + dir * length
		local branch = segment(m, from, tip, 0.7, C.Bark, Enum.Material.Wood)
		branch.Name = "Branch"
		local frost = ball(m, 1.6 + rng:NextNumber(0, 0.5), CFrame.new(tip), C.Frost, Enum.Material.Snow)
		frost.Name = "Frost"
		if i >= 6 then
			tag(branch, "TreeSway")
			tag(frost, "TreeSway")
		end
	end
end

-- Builds every template once (or uses a hand-built override).
function TreeBuilder.BuildTemplates(folder: Instance, rng: Random): { [string]: Model }
	local templates = {}
	local overrides = ServerStorage:FindFirstChild("Models")
	for _, variety in ipairs(TreeBuilder.Varieties) do
		local custom = overrides and (overrides:FindFirstChild(variety) or (variety == "DecoratedTree" and overrides:FindFirstChild("ChristmasTree")))
		local m: Model
		if custom and custom:IsA("Model") then
			m = custom:Clone()
		else
			m = Instance.new("Model")
			Templates[variety](m, rng)
			m.WorldPivot = CFrame.new()
		end
		m.Name = variety
		m:SetAttribute("TreeType", variety)
		tag(m, "Tree")
		m.Parent = folder
		templates[variety] = m
	end
	return templates
end

-- Clones a template at `cf` with a scale and a slight seeded tint.
function TreeBuilder.Place(templates, variety: string, parent: Instance, cf: CFrame, scale: number, rng: Random): Model?
	local template = templates[variety]
	if not template then
		return nil
	end
	local tree = template:Clone()
	tree:PivotTo(cf)
	if math.abs(scale - 1) > 0.01 then
		pcall(function()
			tree:ScaleTo(scale)
		end)
	end
	-- Slight tint so no two trees are identical: a bit darker, bluer or warmer.
	local amount = Config.Trees.TintAmount * rng:NextNumber(0.3, 1)
	local tints = { Color3.fromRGB(10, 60, 30), Color3.fromRGB(40, 110, 110), Color3.fromRGB(90, 140, 40) }
	local tint = tints[rng:NextInteger(1, #tints)]
	for _, d in ipairs(tree:GetDescendants()) do
		if d:IsA("BasePart") and d.Name == "Foliage" then
			d.Color = d.Color:Lerp(tint, amount)
		end
	end
	tree.Parent = parent
	return tree
end

-- Weighted random variety from Config.Trees.Mix.
function TreeBuilder.PickVariety(rng: Random): string
	local total = 0
	for _, variety in ipairs(TreeBuilder.Varieties) do
		total += Config.Trees.Mix[variety] or 0
	end
	local roll = rng:NextNumber(0, total)
	for _, variety in ipairs(TreeBuilder.Varieties) do
		roll -= Config.Trees.Mix[variety] or 0
		if roll <= 0 then
			return variety
		end
	end
	return TreeBuilder.Varieties[1]
end

return TreeBuilder
