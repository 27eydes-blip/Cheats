--[[
	ItemBuilder  (ModuleScript)
	Location: ServerScriptService > Server > ItemBuilder

	Builds the 20 tycoon items in the chunky part-based style, ON DEMAND:
	TycoonManager calls ItemBuilder.Build(itemId, level, slotCF, plotColor)
	when an item is bought or upgraded, and swaps the old model for the new
	one. Nothing is pre-built, so 8 plots x 20 items x 3 levels cost no
	parts until someone buys them.

	Every level changes the look:
	  Lv1  the base model (8 x 6.5 stud footprint, under 22 parts)
	  Lv2  8% bigger + 4 twinkling bulbs on top
	  Lv3  16% bigger + a golden star and a gold trim plate
	Lv3 models stay under 30 parts. Small details (bulbs, star spikes,
	trims, toppings) are tagged "Detail", so Low graphics hides them.

	Each model gets a floating billboard with its name and level.

	HAND-BUILT ITEMS: put a Model in ServerStorage > Models > Items named
	after the item id (e.g. "ToyMaker"), optionally with "ToyMaker_Lv2" and
	"ToyMaker_Lv3" for the upgraded looks. Pivot = centre of its base on the
	ground, front facing -Z (towards the gate).

	SLOTS (plot-local studs, -Z = towards the gate / plaza) are in SLOTS
	below; the item's button sits in front of it (ButtonOffset).
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local ItemBuilder = {}

-- Where each item stands on the plot (x, z) and where its button goes,
-- relative to the item. Rows are 13 studs apart, columns at |x| 26 / 38,
-- so the centre walkway (|x| < 21) stays free from the gate to the house.
local FRONT = Vector3.new(0, 0, -6.5)
ItemBuilder.SLOTS = {
	Conveyor = { X = -3, Z = 14, Button = Vector3.new(2, 0, -6.5) },
	ToyMaker = { X = -38, Z = 23, Button = FRONT },
	PresentWrapper = { X = -26, Z = 23, Button = FRONT },
	CookieOven = { X = 26, Z = 23, Button = FRONT },
	CandyCanePress = { X = 38, Z = 23, Button = FRONT },
	HotCocoaStand = { X = -38, Z = 10, Button = FRONT },
	GiftShop = { X = -26, Z = 10, Button = FRONT },
	ElfBunkhouse = { X = 26, Z = 10, Button = FRONT },
	SleighDock = { X = 38, Z = 10, Button = FRONT },
	ReindeerStable = { X = -38, Z = -3, Button = FRONT },
	BarracksWing = { X = -26, Z = -3, Button = FRONT },
	KrampusCave = { X = 26, Z = -3, Button = FRONT },
	SnowmanForge = { X = 38, Z = -3, Button = FRONT },
	NaughtyListVault = { X = -38, Z = -16, Button = FRONT },
	TrainingYard = { X = -26, Z = -16, Button = FRONT },
	NorthPoleGenerator = { X = 26, Z = -16, Button = FRONT },
	StarBeacon = { X = 38, Z = -16, Button = FRONT },
	AuroraTower = { X = 26, Z = -32, Button = FRONT },
	SantasOffice = { X = 38, Z = -32, Button = FRONT },
	ChristmasTreeThrone = { X = -33, Z = 36, Button = Vector3.new(8.5, 0, -3) },
}
ItemBuilder.LevelScale = { 1, 1.08, 1.16 }

local C = {
	Red = Color3.fromRGB(205, 30, 45),
	DarkRed = Color3.fromRGB(130, 20, 30),
	Green = Color3.fromRGB(30, 140, 70),
	DarkGreen = Color3.fromRGB(22, 92, 50),
	Gold = Color3.fromRGB(255, 200, 70),
	White = Color3.fromRGB(248, 248, 252),
	Snow = Color3.fromRGB(244, 249, 255),
	Wood = Color3.fromRGB(150, 100, 60),
	DarkWood = Color3.fromRGB(92, 60, 38),
	Metal = Color3.fromRGB(150, 155, 170),
	Brick = Color3.fromRGB(160, 70, 50),
	Orange = Color3.fromRGB(255, 150, 40),
	Ice = Color3.fromRGB(150, 220, 255),
	Pink = Color3.fromRGB(255, 140, 190),
	Purple = Color3.fromRGB(150, 90, 230),
	Teal = Color3.fromRGB(40, 170, 170),
	Black = Color3.fromRGB(25, 25, 30),
	Stone = Color3.fromRGB(110, 115, 125),
	Warm = Color3.fromRGB(255, 214, 140),
	Brown = Color3.fromRGB(120, 80, 50),
	Hay = Color3.fromRGB(225, 190, 90),
}
local BULB_COLORS = { C.Red, C.Gold, Color3.fromRGB(60, 230, 110), Color3.fromRGB(90, 170, 255) }

--------------------------------------------------------------------------
-- Part helpers. P(x, y, z) = CFrame in the item's local frame.
--------------------------------------------------------------------------
local function newPart(parent: Instance, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?, solid: boolean?): Part
	local p = Instance.new("Part")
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

local function box(m, size, cf, color, material, solid)
	return newPart(m, size, cf, color, material, solid)
end

-- Vertical cylinder.
local function cyl(m, height, diameter, cf, color, material, solid)
	local p = newPart(m, Vector3.new(height, diameter, diameter), cf * CFrame.Angles(0, 0, math.pi / 2), color, material, solid)
	p.Shape = Enum.PartType.Cylinder
	return p
end

-- Cylinder lying along X (wheels, rollers, spools seen from the front).
local function cylX(m, length, diameter, cf, color, material, solid)
	local p = newPart(m, Vector3.new(length, diameter, diameter), cf, color, material, solid)
	p.Shape = Enum.PartType.Cylinder
	return p
end

-- Cylinder facing forward (-Z): dials, targets, round doors.
local function disc(m, thickness, diameter, cf, color, material)
	return cylX(m, thickness, diameter, cf * CFrame.Angles(0, math.pi / 2, 0), color, material)
end

local function ball(m, diameter, cf, color, material)
	local p = newPart(m, Vector3.new(diameter, diameter, diameter), cf, color, material)
	p.Shape = Enum.PartType.Ball
	return p
end

-- Squashed sphere (Ball parts are always round, so use a SpecialMesh).
local function blob(m, size, cf, color, material, solid)
	local p = newPart(m, size, cf, color, material, solid)
	local mesh = Instance.new("SpecialMesh")
	mesh.MeshType = Enum.MeshType.Sphere
	mesh.Parent = p
	return p
end

local function wedge(m, size, cf, color, material, solid)
	local p = Instance.new("WedgePart")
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
	p.Parent = m
	return p
end

local function detail(p: Instance)
	CollectionService:AddTag(p, "Detail")
	return p
end

local function spinner(p: BasePart, speed: number, axis: string)
	CollectionService:AddTag(p, "Spinner")
	p:SetAttribute("SpinSpeed", speed)
	p:SetAttribute("SpinAxis", axis)
end

local function smoke(p: BasePart, rate: number)
	local e = Instance.new("ParticleEmitter")
	e.Name = "Smoke"
	e.Texture = Config.Textures.Smoke
	e.Rate = rate
	e.Lifetime = NumberRange.new(2.5, 4)
	e.Speed = NumberRange.new(2, 4)
	e.SpreadAngle = Vector2.new(10, 10)
	e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.8), NumberSequenceKeypoint.new(1, 3) })
	e.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 1) })
	e.Color = ColorSequence.new(Color3.fromRGB(235, 235, 240))
	e.EmissionDirection = Enum.NormalId.Top
	e.Parent = p
	CollectionService:AddTag(e, "AmbientFX")
end

-- Two-wedge gable roof along X, `w` wide, `d` deep, peak `h` above `y`.
local function gable(m, P, w: number, d: number, h: number, y: number, color, material)
	wedge(m, Vector3.new(w, h, d / 2), P(0, y + h / 2, -d / 4) , color, material, true)
	wedge(m, Vector3.new(w, h, d / 2), P(0, y + h / 2, d / 4) * CFrame.Angles(0, math.pi, 0), color, material, true)
end

local function present(m, cf: CFrame, s: number, color: Color3)
	box(m, Vector3.new(s, s, s), cf, color)
	detail(box(m, Vector3.new(s * 0.25, s + 0.05, s + 0.05), cf, C.Gold))
end

--------------------------------------------------------------------------
-- Builders: fn(m, P, team) -> { W, D, H } footprint/height at scale 1.
-- The front of every item faces -Z (the button side).
--------------------------------------------------------------------------
local B = {}

-- TIER 1: PRODUCTION ------------------------------------------------------
B.Conveyor = function(m, P)
	local belt = box(m, Vector3.new(22, 1, 4), P(0, 1.5, 0), Color3.fromRGB(44, 44, 54), Enum.Material.SmoothPlastic, true)
	belt.Name = "Belt"
	local a0 = Instance.new("Attachment")
	a0.Name = "BeltStart"
	a0.Position = Vector3.new(-10.5, 1.3, 0)
	a0.Parent = belt
	local a1 = Instance.new("Attachment")
	a1.Name = "BeltEnd"
	a1.Position = Vector3.new(10.5, 1.3, 0)
	a1.Parent = belt
	for _, z in ipairs({ -2.2, 2.2 }) do
		box(m, Vector3.new(22, 0.6, 0.5), P(0, 2.2, z), C.Red)
	end
	for _, x in ipairs({ -8, 0, 8 }) do
		box(m, Vector3.new(0.8, 1, 3.6), P(x, 0.5, 0), C.Metal, Enum.Material.Metal, true)
	end
	for _, x in ipairs({ -11, 11 }) do
		cylX(m, 4.2, 1.4, P(x, 1.5, 0) * CFrame.Angles(0, math.pi / 2, 0), C.Gold, Enum.Material.Metal)
	end
	return { W = 22, D = 4.4, H = 2.6, Main = belt }
end

B.ToyMaker = function(m, P)
	local body = box(m, Vector3.new(7, 6, 6), P(0, 3, 0), C.Red, Enum.Material.SmoothPlastic, true)
	box(m, Vector3.new(7.2, 0.5, 6.2), P(0, 6.2, 0), C.Gold, Enum.Material.Metal)
	box(m, Vector3.new(4.5, 2, 4), P(0, 7.4, 0), C.Green)
	local gear = disc(m, 0.6, 3, P(-1.2, 3.4, -3.2), C.Gold, Enum.Material.Metal)
	spinner(gear, 2, "X")
	box(m, Vector3.new(1.8, 1.5, 0.2), P(2.1, 4.4, -3.05), Color3.fromRGB(120, 200, 255), Enum.Material.Neon)
	box(m, Vector3.new(1.6, 0.8, 0.8), P(2.1, 1.2, -3.1), C.Metal, Enum.Material.Metal)
	-- Teddy bear on top.
	ball(m, 1.5, P(0, 9.1, 0), C.Brown, Enum.Material.Fabric)
	detail(ball(m, 0.55, P(-0.55, 9.75, 0), C.Brown, Enum.Material.Fabric))
	detail(ball(m, 0.55, P(0.55, 9.75, 0), C.Brown, Enum.Material.Fabric))
	return { W = 7.2, D = 6.4, H = 9.9, Main = body }
end

B.PresentWrapper = function(m, P)
	local body = box(m, Vector3.new(7, 5, 6), P(0, 2.5, 0), C.Green, Enum.Material.SmoothPlastic, true)
	box(m, Vector3.new(7.2, 0.5, 6.2), P(0, 5.2, 0), C.Gold, Enum.Material.Metal)
	for i, x in ipairs({ -1.8, 1.8 }) do
		local spool = cylX(m, 2.2, 2.2, P(x, 6.6, -0.8), i == 1 and C.Red or C.Gold, Enum.Material.Fabric)
		spinner(spool, 3, "X")
	end
	present(m, P(0, 6.3, 1.8), 1.6, C.Red)
	box(m, Vector3.new(3, 1.6, 0.2), P(0, 2.8, -3.05), C.White)
	detail(box(m, Vector3.new(0.5, 1.7, 0.25), P(0, 2.8, -3.1), C.Red))
	return { W = 7.2, D = 6.2, H = 7.7, Main = body }
end

B.CookieOven = function(m, P)
	local body = box(m, Vector3.new(7, 5, 6), P(0, 2.5, 0), C.Brick, Enum.Material.Brick, true)
	blob(m, Vector3.new(7, 3, 6), P(0, 5.2, 0), C.Brick, Enum.Material.Brick) -- squashed dome
	local mouth = box(m, Vector3.new(3.6, 2, 0.3), P(0, 2.4, -3.05), C.Orange, Enum.Material.Neon)
	mouth.Name = "OvenMouth"
	local chimney = box(m, Vector3.new(1.4, 3, 1.4), P(2.2, 8, 1), C.Metal, Enum.Material.Metal)
	smoke(chimney, 2)
	box(m, Vector3.new(4.5, 0.3, 1), P(0, 1.2, -3.1), C.Metal, Enum.Material.Metal)
	for x = -1, 1 do
		detail(cyl(m, 0.3, 0.8, P(x * 1.3, 1.5, -3.1), Color3.fromRGB(176, 104, 50)))
	end
	return { W = 7, D = 6.5, H = 9.5, Main = body }
end

B.CandyCanePress = function(m, P)
	local base = box(m, Vector3.new(7, 2, 6), P(0, 1, 0), C.White, Enum.Material.SmoothPlastic, true)
	for _, x in ipairs({ -3, 3 }) do
		box(m, Vector3.new(0.8, 6, 0.8), P(x, 5, 0), C.Red)
		detail(box(m, Vector3.new(0.85, 0.6, 0.85), P(x, 4, 0), C.White))
	end
	box(m, Vector3.new(7.4, 1, 1.4), P(0, 8.3, 0), C.Gold, Enum.Material.Metal)
	box(m, Vector3.new(4, 1.4, 3), P(0, 5, 0), C.Metal, Enum.Material.Metal)
	box(m, Vector3.new(0.6, 2.6, 0.6), P(0, 6.6, 0), C.Metal, Enum.Material.Metal)
	-- A finished candy cane leaning on the front.
	for i = 0, 2 do
		box(m, Vector3.new(0.6, 1.2, 0.6), P(2.2, 2.6 + i * 1.2, -3.4), i % 2 == 0 and C.Red or C.White)
	end
	box(m, Vector3.new(0.6, 0.6, 1.6), P(2.2, 6.1, -2.9), C.Red)
	return { W = 7.4, D = 6.4, H = 8.8, Main = base }
end

-- TIER 2: INCOME ----------------------------------------------------------
B.HotCocoaStand = function(m, P)
	local counter = box(m, Vector3.new(7, 3, 3.4), P(0, 1.5, -1.2), C.Wood, Enum.Material.WoodPlanks, true)
	box(m, Vector3.new(7.4, 0.4, 3.8), P(0, 3.2, -1.2), C.White)
	box(m, Vector3.new(7, 5.5, 0.6), P(0, 2.75, 2.7), C.DarkRed, Enum.Material.WoodPlanks, true)
	for i = 0, 3 do
		wedge(m, Vector3.new(1.75, 1.2, 4), P(-2.625 + i * 1.75, 6.1, 0.4), i % 2 == 0 and C.Red or C.White)
	end
	cyl(m, 2, 1.8, P(-1.5, 4.4, -1.2), C.White)
	local cocoa = cyl(m, 0.2, 1.5, P(-1.5, 5.35, -1.2), Color3.fromRGB(110, 60, 35))
	smoke(cocoa, 1)
	box(m, Vector3.new(0.3, 1, 0.6), P(-0.45, 4.4, -1.2), C.White)
	detail(ball(m, 0.5, P(-1.3, 5.5, -1.4), C.Snow))
	box(m, Vector3.new(3.2, 1, 0.2), P(1.6, 4.3, 2.35), C.Gold)
	return { W = 7.4, D = 6, H = 6.7, Main = counter }
end

B.GiftShop = function(m, P)
	local walls = box(m, Vector3.new(7, 5, 6), P(0, 2.5, 0), C.Teal, Enum.Material.WoodPlanks, true)
	gable(m, P, 7.6, 6.6, 2.6, 5, C.Snow, Enum.Material.Snow)
	box(m, Vector3.new(1.6, 3, 0.2), P(-1.8, 1.5, -3.05), C.DarkWood, Enum.Material.Wood)
	box(m, Vector3.new(2.6, 1.8, 0.2), P(1.4, 2.6, -3.05), C.Warm, Enum.Material.Neon)
	box(m, Vector3.new(4, 0.9, 0.3), P(0, 4.4, -3.15), C.Gold)
	present(m, P(1.2, 0.5, -3.1), 0.9, C.Purple)
	present(m, P(2.6, 0.45, -3.1), 0.8, C.Pink)
	return { W = 7.6, D = 6.6, H = 7.6, Main = walls }
end

B.ElfBunkhouse = function(m, P)
	local cabin = box(m, Vector3.new(7, 4.5, 6), P(0, 2.25, 0), C.Wood, Enum.Material.WoodPlanks, true)
	gable(m, P, 7.6, 6.6, 2.6, 4.5, C.Red)
	box(m, Vector3.new(1.6, 2.8, 0.2), P(0, 1.4, -3.05), C.DarkGreen, Enum.Material.Wood)
	for _, x in ipairs({ -2.4, 2.4 }) do
		disc(m, 0.2, 1.4, P(x, 2.8, -3.05), C.Warm, Enum.Material.Neon)
	end
	local chimney = box(m, Vector3.new(1, 2.4, 1), P(2.4, 6.4, 1.2), C.Brick, Enum.Material.Brick)
	smoke(chimney, 1.5)
	detail(box(m, Vector3.new(3, 0.7, 0.2), P(0, 3.6, -3.1), C.Gold))
	return { W = 7.6, D = 6.6, H = 7.6, Main = cabin }
end

B.SleighDock = function(m, P)
	local deck = box(m, Vector3.new(8, 0.8, 6.4), P(0, 0.4, 0), C.Wood, Enum.Material.WoodPlanks, true)
	for _, x in ipairs({ -3, -1 }) do
		box(m, Vector3.new(1.8, 1.8, 1.8), P(x, 1.7, 1.8), C.Brown, Enum.Material.WoodPlanks)
		detail(box(m, Vector3.new(1.85, 0.3, 1.85), P(x, 1.7, 1.8), C.Gold, Enum.Material.Metal))
	end
	-- Red sleigh with gold runners and a sack of presents.
	box(m, Vector3.new(2.6, 1.4, 4.4), P(2, 2.1, -0.4), C.Red, Enum.Material.SmoothPlastic, true)
	box(m, Vector3.new(2.6, 1.2, 0.5), P(2, 3.2, 1.6), C.Red)
	for _, x in ipairs({ 0.9, 3.1 }) do
		box(m, Vector3.new(0.3, 0.3, 5), P(x, 1.15, -0.4), C.Gold, Enum.Material.Metal)
	end
	ball(m, 1.9, P(2, 3.6, 0), C.Brown, Enum.Material.Fabric)
	-- Little crane.
	box(m, Vector3.new(0.5, 5, 0.5), P(-3.4, 3.3, -2.4), C.DarkWood, Enum.Material.Wood)
	box(m, Vector3.new(3, 0.4, 0.4), P(-2, 5.6, -2.4), C.DarkWood, Enum.Material.Wood)
	detail(box(m, Vector3.new(0.12, 1.8, 0.12), P(-0.7, 4.6, -2.4), C.Black))
	return { W = 8, D = 6.4, H = 5.8, Main = deck }
end

B.ReindeerStable = function(m, P, team)
	local floor = box(m, Vector3.new(8, 0.5, 6.4), P(0, 0.25, 0), C.Wood, Enum.Material.WoodPlanks, true)
	box(m, Vector3.new(8, 5, 0.6), P(0, 2.75, 2.9), C.DarkWood, Enum.Material.WoodPlanks, true)
	box(m, Vector3.new(0.6, 5, 6.4), P(-3.7, 2.75, 0), C.DarkWood, Enum.Material.WoodPlanks, true)
	box(m, Vector3.new(8.6, 0.8, 7), P(0, 5.6, 0), C.Wood, Enum.Material.WoodPlanks)
	box(m, Vector3.new(8.8, 0.5, 7.2), P(0, 6.2, 0), C.Snow, Enum.Material.Snow)
	box(m, Vector3.new(2.4, 1.4, 1.8), P(-2.2, 1.2, 1.6), C.Hay, Enum.Material.Grass)
	-- Reindeer with a glowing red nose.
	box(m, Vector3.new(1.4, 1.4, 2.8), P(1.2, 2.2, -0.2), C.Brown)
	box(m, Vector3.new(1.2, 1.4, 0.4), P(1.2, 0.9, -1.3), C.Brown)
	box(m, Vector3.new(1.2, 1.4, 0.4), P(1.2, 0.9, 0.9), C.Brown)
	box(m, Vector3.new(0.9, 0.9, 1.2), P(1.2, 3.3, -1.8), C.Brown)
	ball(m, 0.4, P(1.2, 3.2, -2.5), Color3.fromRGB(255, 40, 40), Enum.Material.Neon)
	for _, x in ipairs({ 0.85, 1.55 }) do
		detail(box(m, Vector3.new(0.15, 1, 0.15), P(x, 4.2, -1.7) * CFrame.Angles(0, 0, (x - 1.2) * -1.4), C.DarkWood))
	end
	local blanket = box(m, Vector3.new(1.5, 0.3, 1.4), P(1.2, 2.95, -0.1), team, Enum.Material.Fabric)
	blanket.Name = "PlotColor"
	return { W = 8.8, D = 7.2, H = 6.5, Main = floor }
end

-- TIER 3: ARMY ------------------------------------------------------------
B.BarracksWing = function(m, P, team)
	local tower = box(m, Vector3.new(6, 6, 6), P(0, 3, 0), Color3.fromRGB(70, 110, 85), Enum.Material.Concrete, true)
	box(m, Vector3.new(6.2, 0.5, 6.2), P(0, 6.25, 0), C.Snow, Enum.Material.Snow)
	for _, x in ipairs({ -2.4, 2.4 }) do
		for _, z in ipairs({ -2.4, 2.4 }) do
			box(m, Vector3.new(1.2, 1.2, 1.2), P(x, 7, z), Color3.fromRGB(70, 110, 85), Enum.Material.Concrete)
		end
	end
	box(m, Vector3.new(2, 3, 0.2), P(0, 1.5, -3.05), C.DarkWood, Enum.Material.Wood)
	for _, x in ipairs({ -3.4, 3.4 }) do
		cyl(m, 4, 0.7, P(x, 2, -3.2), C.Red)
		detail(cyl(m, 0.5, 0.75, P(x, 2.8, -3.2), C.White))
	end
	cyl(m, 4, 0.25, P(0, 9.5, 0), C.Gold, Enum.Material.Metal)
	local flag = box(m, Vector3.new(0.15, 1.4, 2.2), P(0, 10.6, -1.2), team, Enum.Material.Fabric)
	flag.Name = "PlotColor"
	return { W = 7.2, D = 6.4, H = 11.5, Main = tower }
end

B.KrampusCave = function(m, P)
	local rock = blob(m, Vector3.new(7.5, 5.5, 6), P(0, 2.4, 0.2), C.Stone, Enum.Material.Slate, true)
	blob(m, Vector3.new(5, 3, 4.4), P(-0.6, 5.2, 0.6), C.Stone, Enum.Material.Slate)
	box(m, Vector3.new(3.2, 3, 0.4), P(0, 1.6, -2.75), C.Black, Enum.Material.Slate)
	for _, x in ipairs({ -0.6, 0.6 }) do
		ball(m, 0.45, P(x, 2.3, -2.95), Color3.fromRGB(255, 60, 40), Enum.Material.Neon)
	end
	for _, side in ipairs({ -1, 1 }) do
		box(m, Vector3.new(0.5, 1.8, 0.5), P(side * 1.4, 7, 0.5) * CFrame.Angles(0, 0, side * -0.5), Color3.fromRGB(220, 205, 170))
	end
	for i = 0, 3 do
		detail(box(m, Vector3.new(0.25, 0.5, 0.15), P(-1.8 + i * 0.25, 3.4 - i * 0.45, -2.9) * CFrame.Angles(0, (i % 2) * math.pi / 2, 0.6), C.Metal, Enum.Material.Metal))
	end
	return { W = 7.5, D = 6.2, H = 8, Main = rock }
end

B.SnowmanForge = function(m, P)
	local base = box(m, Vector3.new(6.5, 2, 5), P(-0.4, 1, 0.4), C.Brick, Enum.Material.Brick, true)
	local fire = box(m, Vector3.new(2.2, 0.4, 2.2), P(-1.8, 2.2, 0.8), C.Orange, Enum.Material.Neon)
	smoke(fire, 2)
	box(m, Vector3.new(2.8, 1.1, 1.3), P(1, 2.6, -0.6), C.Black, Enum.Material.Metal)
	box(m, Vector3.new(1.2, 0.6, 1.3), P(2.6, 2.9, -0.6), C.Black, Enum.Material.Metal)
	box(m, Vector3.new(0.25, 1.6, 0.25), P(0.4, 3.9, -0.6) * CFrame.Angles(0, 0, 0.6), C.Wood, Enum.Material.Wood)
	-- A freshly forged snowman.
	ball(m, 2, P(2.4, 1, -2.4), C.Snow, Enum.Material.Snow)
	ball(m, 1.5, P(2.4, 2.6, -2.4), C.Snow, Enum.Material.Snow)
	ball(m, 1.1, P(2.4, 3.8, -2.4), C.Snow, Enum.Material.Snow)
	detail(box(m, Vector3.new(0.2, 0.2, 0.7), P(2.4, 3.8, -3.1), C.Orange))
	cyl(m, 0.9, 0.8, P(2.4, 4.7, -2.4), C.Black)
	return { W = 7, D = 6.2, H = 5.2, Main = base }
end

B.NaughtyListVault = function(m, P)
	local vault = box(m, Vector3.new(6, 6, 6), P(0, 3, 0), Color3.fromRGB(55, 55, 66), Enum.Material.DiamondPlate, true)
	box(m, Vector3.new(6.2, 0.6, 6.2), P(0, 6.3, 0), C.Snow, Enum.Material.Snow)
	disc(m, 0.5, 4.4, P(0, 3, -3.05), Color3.fromRGB(95, 95, 108), Enum.Material.Metal)
	local wheel = disc(m, 0.4, 2.2, P(0, 3, -3.35), C.Gold, Enum.Material.Metal)
	spinner(wheel, 0.8, "X")
	for _, y in ipairs({ 0.6, 5.4 }) do
		box(m, Vector3.new(6.1, 0.4, 0.2), P(0, y, -3.05), Color3.fromRGB(255, 40, 40), Enum.Material.Neon)
	end
	-- The list itself, unrolling over the top.
	cylX(m, 3, 0.6, P(0, 6.9, 0), C.White)
	detail(box(m, Vector3.new(2.6, 0.05, 2.5), P(0, 6.62, -1.6), Color3.fromRGB(250, 245, 225)))
	return { W = 6.2, D = 6.7, H = 7.2, Main = vault }
end

B.TrainingYard = function(m, P)
	local yard = box(m, Vector3.new(8, 0.3, 6.4), P(0, 0.15, 0), C.Snow, Enum.Material.Snow, true)
	for _, x in ipairs({ -2.2, 2.2 }) do
		box(m, Vector3.new(0.4, 3, 0.4), P(x, 1.8, 0.6), C.Wood, Enum.Material.Wood)
		disc(m, 0.3, 2.4, P(x, 3.6, 0.4), C.Red)
		disc(m, 0.32, 1.6, P(x, 3.6, 0.38), C.White)
		detail(disc(m, 0.34, 0.8, P(x, 3.6, 0.36), C.Red))
	end
	box(m, Vector3.new(3.4, 2, 0.5), P(0, 1.3, 2.7), C.DarkWood, Enum.Material.Wood)
	for i = 0, 1 do
		box(m, Vector3.new(0.25, 3, 0.25), P(-0.6 + i * 1.2, 1.8, 2.4) * CFrame.Angles(0.2, 0, 0), i == 0 and C.Red or C.White)
	end
	return { W = 8, D = 6.4, H = 4.8, Main = yard }
end

-- TIER 4: MAGIC -----------------------------------------------------------
B.NorthPoleGenerator = function(m, P)
	local base = cyl(m, 1, 6.4, P(0, 0.5, 0), C.Metal, Enum.Material.DiamondPlate, true)
	cyl(m, 8, 1, P(0, 5, 0), C.White, Enum.Material.SmoothPlastic, true)
	for i = 0, 2 do
		detail(cyl(m, 0.6, 1.06, P(0, 2.5 + i * 2.2, 0), C.Red))
	end
	ball(m, 1.6, P(0, 9.6, 0), C.Gold, Enum.Material.Neon)
	for _, y in ipairs({ 3, 6 }) do
		cyl(m, 0.5, 3, P(0, y, 0), Color3.fromRGB(80, 90, 110), Enum.Material.Metal)
	end
	for _, x in ipairs({ -2.4, 2.4 }) do
		box(m, Vector3.new(0.3, 4, 0.3), P(x, 3, 0), Color3.fromRGB(110, 230, 255), Enum.Material.Neon)
		ball(m, 0.6, P(x, 5.2, 0), Color3.fromRGB(110, 230, 255), Enum.Material.Neon)
	end
	return { W = 6.4, D = 6.4, H = 10.4, Main = base }
end

B.StarBeacon = function(m, P)
	local pedestal = cyl(m, 2, 4, P(0, 1, 0), C.White, Enum.Material.Marble, true)
	cyl(m, 0.4, 4.4, P(0, 2.2, 0), C.Gold, Enum.Material.Metal)
	cyl(m, 6, 0.8, P(0, 5.2, 0), C.White, Enum.Material.Marble)
	ball(m, 1.8, P(0, 9.4, 0), C.Gold, Enum.Material.Neon)
	for k = 0, 4 do
		local angle = k * math.pi * 2 / 5
		local spike = box(m, Vector3.new(0.5, 1.7, 0.4), P(0, 9.4, 0) * CFrame.Angles(0, 0, angle) * CFrame.new(0, 1.2, 0), C.Gold, Enum.Material.Neon)
		if k > 0 then
			detail(spike)
		end
	end
	return { W = 4.4, D = 4.4, H = 11, Main = pedestal }
end

B.AuroraTower = function(m, P)
	local base = cyl(m, 4, 5, P(0, 2, 0), C.White, Enum.Material.Marble, true)
	cyl(m, 4, 3.8, P(0, 6, 0), Color3.fromRGB(220, 240, 255), Enum.Material.Marble)
	cyl(m, 3, 2.6, P(0, 9.5, 0), C.White, Enum.Material.Marble)
	local crystal = box(m, Vector3.new(1.6, 3, 1.6), P(0, 12.6, 0) * CFrame.Angles(0, math.rad(45), 0), C.Ice, Enum.Material.Neon)
	crystal.Transparency = 0.1
	local colors = { Color3.fromRGB(80, 255, 160), Color3.fromRGB(80, 220, 255), Color3.fromRGB(255, 120, 220) }
	for k, color in ipairs(colors) do
		local angle = k * math.pi * 2 / 3
		box(m, Vector3.new(0.3, 7, 0.3), P(math.cos(angle) * 2.2, 6, math.sin(angle) * 2.2) * CFrame.Angles(0, -angle, 0.25), color, Enum.Material.Neon)
	end
	for _, x in ipairs({ -1.2, 1.2 }) do
		detail(box(m, Vector3.new(0.6, 1, 0.2), P(x, 6.4, -1.95), C.Ice, Enum.Material.Neon))
	end
	return { W = 5, D = 5, H = 14.1, Main = base }
end

B.SantasOffice = function(m, P)
	local walls = box(m, Vector3.new(7, 5, 6), P(0, 2.5, 0), C.Brick, Enum.Material.Brick, true)
	gable(m, P, 7.6, 6.6, 2.4, 5, C.Snow, Enum.Material.Snow)
	box(m, Vector3.new(1.6, 3, 0.2), P(-1.8, 1.5, -3.05), C.DarkGreen, Enum.Material.Wood)
	box(m, Vector3.new(2.4, 1.8, 0.2), P(1.5, 2.8, -3.05), C.Warm, Enum.Material.Neon)
	box(m, Vector3.new(4.4, 0.9, 0.3), P(0, 4.45, -3.15), C.Gold)
	-- Mailbox full of letters to Santa.
	box(m, Vector3.new(0.3, 2, 0.3), P(3.3, 1, -3.2), C.Black)
	box(m, Vector3.new(1, 1.2, 1), P(3.3, 2.5, -3.1), C.Red)
	detail(box(m, Vector3.new(0.1, 0.5, 0.7), P(3.3, 3.3, -3.1), C.White))
	return { W = 7.6, D = 7.2, H = 7.4, Main = walls }
end

B.ChristmasTreeThrone = function(m, P)
	-- Lifted off the floor: at y 0.05 its top is level with the plot floor and flickers.
	box(m, Vector3.new(3, 0.1, 5), P(0, 0.2, -2.5), C.Red, Enum.Material.Fabric)
	local base = box(m, Vector3.new(4, 1, 3.6), P(0, 0.5, 0.6), C.Gold, Enum.Material.Metal, true)
	box(m, Vector3.new(3.2, 1, 2.8), P(0, 1.5, 0.4), C.Red, Enum.Material.Fabric)
	box(m, Vector3.new(3.4, 4.5, 0.6), P(0, 3.5, 2.1), C.Gold, Enum.Material.Metal)
	for _, x in ipairs({ -1.8, 1.8 }) do
		box(m, Vector3.new(0.5, 1.4, 2.8), P(x, 2.2, 0.4), C.Gold, Enum.Material.Metal)
	end
	-- Tree-shaped back: two snowy green tiers.
	-- (Wedges turned sideways so the front shows a triangle; high side to the middle.)
	for i, size in ipairs({ 4.4, 3 }) do
		local y = 5.6 + (i - 1) * 2
		wedge(m, Vector3.new(1, 2.6, size / 2), P(-size / 4, y, 2.2) * CFrame.Angles(0, math.pi / 2, 0), C.DarkGreen, Enum.Material.Grass)
		wedge(m, Vector3.new(1, 2.6, size / 2), P(size / 4, y, 2.2) * CFrame.Angles(0, -math.pi / 2, 0), C.DarkGreen, Enum.Material.Grass)
	end
	-- Floating golden crown with a ruby.
	cyl(m, 0.7, 2.2, P(0, 10.6, 1.8), C.Gold, Enum.Material.Metal)
	for k = 0, 3 do
		local angle = k * math.pi / 2
		detail(box(m, Vector3.new(0.4, 0.8, 0.4), P(math.cos(angle) * 0.9, 11.3, 1.8 + math.sin(angle) * 0.9), C.Gold, Enum.Material.Metal))
	end
	ball(m, 0.6, P(0, 10.6, 0.7), C.Red, Enum.Material.Neon)
	return { W = 4.4, D = 6, H = 11.8, Main = base }
end

--------------------------------------------------------------------------
-- Level dressing
--------------------------------------------------------------------------
local function dressLevel(m: Model, P, size, level: number)
	if level >= 2 then
		-- 4 twinkling bulbs hanging on the outside corners.
		local hw, hd = size.W / 2 + 0.2, size.D / 2 * 0.7 -- on the sides (rows are tight front-to-back)
		local corners = { { -hw, -hd }, { hw, -hd }, { hw, hd }, { -hw, hd } }
		for i, c in ipairs(corners) do
			local color = BULB_COLORS[i]
			-- Low items (the Conveyor) have rollers at the ends: put the bulbs above them.
			local y = size.H < 4 and size.H + 0.4 or size.H * 0.62
			local bulb = ball(m, 0.7, P(c[1], y, c[2]), color, Enum.Material.Neon)
			bulb.Name = "Bulb"
			bulb:SetAttribute("BaseColor", color)
			CollectionService:AddTag(bulb, "TwinkleLight")
			detail(bulb)
		end
	end
	if level >= 3 then
		-- Gold trim plate + a golden star on top.
		detail(box(m, Vector3.new(size.W + 0.2, 0.2, size.D + 0.2), P(0, 0.1, 0), C.Gold, Enum.Material.Metal))
		local starY = size.H + 1.2
		ball(m, 1, P(0, starY, 0), C.Gold, Enum.Material.Neon).Name = "LevelStar"
		detail(box(m, Vector3.new(0.3, 2, 0.3), P(0, starY, 0) * CFrame.Angles(0, 0, math.rad(45)), C.Gold, Enum.Material.Neon))
		detail(box(m, Vector3.new(0.3, 2, 0.3), P(0, starY, 0) * CFrame.Angles(0, 0, math.rad(-45)), C.Gold, Enum.Material.Neon))
	end
end

local function addBillboard(main: BasePart, slotCF: CFrame, topY: number, item, level: number)
	local gui = Instance.new("BillboardGui")
	gui.Name = "ItemGui"
	gui.Size = UDim2.new(7, 0, 1.8, 0)
	gui.StudsOffsetWorldSpace = Vector3.new(0, topY - (main.Position.Y - slotCF.Position.Y) + 1.8, 0)
	gui.MaxDistance = 70
	gui.LightInfluence = 0
	gui.Parent = main
	local label = Instance.new("TextLabel")
	label.Name = "ItemLabel"
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = string.format("%s %s  Lv%d %s", item.Icon, item.Name, level, string.rep("★", level) .. string.rep("☆", Config.Tycoon.MaxLevel - level))
	label.TextScaled = true
	label.Font = Enum.Font.FredokaOne
	label.TextColor3 = level >= Config.Tycoon.MaxLevel and C.Gold or C.White
	label.TextStrokeTransparency = 0
	label.Parent = gui
end

local function findOverride(itemId: string, level: number): Model?
	local models = ServerStorage:FindFirstChild("Models")
	local items = models and models:FindFirstChild("Items")
	if not items then
		return nil
	end
	local found = items:FindFirstChild(itemId .. "_Lv" .. level) or items:FindFirstChild(itemId)
	if found and found:IsA("Model") then
		return found
	end
	return nil
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------

-- CFrame of an item's slot on a plot (plotCF = plot centre on the ground).
function ItemBuilder.SlotCFrame(plotCF: CFrame, itemId: string): CFrame
	local slot = ItemBuilder.SLOTS[itemId] or { X = 0, Z = 0 }
	return plotCF * CFrame.new(slot.X, 0, slot.Z)
end

-- Where the item's button pad goes.
function ItemBuilder.ButtonCFrame(plotCF: CFrame, itemId: string): CFrame
	local slot = ItemBuilder.SLOTS[itemId] or { X = 0, Z = 0, Button = FRONT }
	local offset = slot.Button or FRONT
	return plotCF * CFrame.new(slot.X + offset.X, 0, slot.Z + offset.Z)
end

-- Builds the item model for `level` (1..3) at its slot. Not parented.
function ItemBuilder.Build(itemId: string, level: number, plotCF: CFrame, team: Color3?): Model
	local item = Config.GetItem(itemId)
	assert(item, "unknown item " .. tostring(itemId))
	level = math.clamp(level, 1, Config.Tycoon.MaxLevel)
	local slotCF = ItemBuilder.SlotCFrame(plotCF, itemId)
	local scale = ItemBuilder.LevelScale[level]

	local override = findOverride(itemId, level)
	local m: Model
	if override then
		m = override:Clone()
		m:PivotTo(slotCF)
	else
		m = Instance.new("Model")
		local function P(x: number, y: number, z: number): CFrame
			return slotCF * CFrame.new(x, y, z)
		end
		local builder = B[itemId]
		local size
		if builder then
			size = builder(m, P, team or C.Red)
		else
			local main = box(m, Vector3.new(6, 6, 6), P(0, 3, 0), C.Red, Enum.Material.SmoothPlastic, true)
			size = { W = 6, D = 6, H = 6, Main = main }
		end
		dressLevel(m, P, size, level)
		m.PrimaryPart = size.Main
		m.WorldPivot = slotCF
		if scale ~= 1 then
			pcall(function()
				m:ScaleTo(scale)
			end)
		end
		local topY = size.H * scale + (level >= 3 and 2.4 or 0)
		addBillboard(size.Main, slotCF, topY, item, level)
	end
	m.Name = itemId
	m:SetAttribute("ItemId", itemId)
	m:SetAttribute("Level", level)
	return m
end

-- A buy / upgrade button pad (Pad part with CostLabel + NameLabel). Not parented.
function ItemBuilder.BuildButton(itemId: string, plotCF: CFrame): Model
	local item = Config.GetItem(itemId)
	local cf = ItemBuilder.ButtonCFrame(plotCF, itemId)
	local button = Instance.new("Model")
	button.Name = "Button_" .. itemId
	box(button, Vector3.new(4.6, 0.4, 4.6), cf * CFrame.new(0, 0.3, 0), C.Gold, Enum.Material.Metal)
	local pad = box(button, Vector3.new(4, 0.6, 4), cf * CFrame.new(0, 0.5, 0), C.Green, Enum.Material.Neon, true)
	pad.Name = "Pad"
	pad:SetAttribute("ItemId", itemId)
	local gift = box(button, Vector3.new(1.4, 1.4, 1.4), cf * CFrame.new(0, 2.6, 0), C.Red)
	gift.Name = "Gift"
	detail(box(button, Vector3.new(0.3, 1.5, 1.5), cf * CFrame.new(0, 2.6, 0), C.Gold))

	local gui = Instance.new("BillboardGui")
	gui.Name = "ButtonGui"
	gui.Size = UDim2.new(7, 0, 2.6, 0)
	gui.StudsOffset = Vector3.new(0, 4.4, 0)
	gui.MaxDistance = 80
	gui.LightInfluence = 0
	gui.Parent = pad
	local nameLabel = Instance.new("TextLabel")
	nameLabel.Name = "NameLabel"
	nameLabel.BackgroundTransparency = 1
	nameLabel.Size = UDim2.fromScale(1, 0.55)
	nameLabel.Text = (item and (item.Icon .. " " .. item.Name)) or itemId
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
	costLabel.Text = ""
	costLabel.TextScaled = true
	costLabel.Font = Enum.Font.FredokaOne
	costLabel.TextColor3 = C.Gold
	costLabel.TextStrokeTransparency = 0
	costLabel.Parent = gui
	return button
end

return ItemBuilder
