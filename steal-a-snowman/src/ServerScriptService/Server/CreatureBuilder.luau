--[[
	CreatureBuilder  (ModuleScript)
	Location: ServerScriptService > Server > CreatureBuilder

	Builds the chunky low-poly Christmas creatures from a handful of parts
	(6-18 each) so a full server stays light on phones:

		CreatureBuilder.Build("Reindeer", "Golden") -> Model (PrimaryPart "Root")

	SWAP IN REAL MODELS: put a Model named like Config.Creatures[i].Model
	(e.g. "Snowman") in ServerStorage > CreatureModels. It is cloned instead
	of the built-in one (give it a PrimaryPart; its pivot = the feet).

	Models are built standing at the origin, facing -Z, all parts anchored
	and non-colliding. Mutations recolour the "Body" parts and add a glow.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local CreatureBuilder = {}

local BALL = Enum.PartType.Ball
local CYL = Enum.PartType.Cylinder
local M = Enum.Material

local function rgb(r, g, b)
	return Color3.fromRGB(r, g, b)
end

local WHITE = rgb(245, 248, 255)
local BLACK = rgb(30, 30, 38)
local RED = rgb(220, 40, 50)
local GREEN = rgb(40, 160, 70)
local GOLD = rgb(255, 196, 50)
local SKIN = rgb(255, 205, 170)
local BROWN = rgb(130, 80, 45)

-- p(model, size, cframe, color, opts) -> Part
-- opts: Shape, Material, Role ("Body" | "Accent" | "Eye"), Neon, Transparency, Name
local function p(model: Model, size: Vector3, cf: CFrame, color: Color3, opts: { [string]: any }?): BasePart
	local o = opts or {}
	local part: BasePart
	if o.Wedge then
		part = Instance.new("WedgePart")
	else
		local plain = Instance.new("Part")
		if o.Shape then
			plain.Shape = o.Shape
		end
		part = plain
	end
	part.Name = o.Name or "Part"
	part.Size = size
	part.CFrame = cf
	part.Color = color
	part.Material = o.Neon and M.Neon or (o.Material or M.SmoothPlastic)
	part.Transparency = o.Transparency or 0
	part.Anchored = true
	part.CanCollide = false
	part.CanQuery = false
	part.CanTouch = false
	part.CastShadow = false
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part:SetAttribute("Role", o.Role or "Accent")
	part.Parent = model
	return part
end

local function at(x, y, z)
	return CFrame.new(x, y, z)
end
-- Cylinder standing up (Roblox cylinders lie along X).
local function upright(x, y, z)
	return CFrame.new(x, y, z) * CFrame.Angles(0, 0, math.rad(90))
end
local function eyes(model, y, z, spread, size)
	p(model, Vector3.new(size, size, size), at(-spread, y, z), BLACK, { Shape = BALL, Role = "Eye" })
	p(model, Vector3.new(size, size, size), at(spread, y, z), BLACK, { Shape = BALL, Role = "Eye" })
end

local BUILDERS: { [string]: (Model) -> () } = {}

BUILDERS.Snowman = function(m)
	p(m, Vector3.new(3.2, 3.2, 3.2), at(0, 1.5, 0), WHITE, { Shape = BALL, Role = "Body", Material = M.Snow })
	p(m, Vector3.new(2.4, 2.4, 2.4), at(0, 3.6, 0), WHITE, { Shape = BALL, Role = "Body", Material = M.Snow })
	p(m, Vector3.new(1.8, 1.8, 1.8), at(0, 5.2, 0), WHITE, { Shape = BALL, Role = "Body", Material = M.Snow })
	p(m, Vector3.new(0.9, 0.3, 0.3), at(0, 5.2, -1) * CFrame.Angles(0, math.rad(90), 0), rgb(255, 140, 30), { Name = "Nose" })
	eyes(m, 5.5, -0.75, 0.35, 0.28)
	p(m, Vector3.new(0.3, 2.3, 2.3), upright(0, 4.5, 0), RED, { Shape = CYL, Name = "Scarf" })
	p(m, Vector3.new(0.15, 2.1, 2.1), upright(0, 6, 0), BLACK, { Shape = CYL, Name = "Brim" })
	p(m, Vector3.new(1.2, 1.3, 1.3), upright(0, 6.65, 0), BLACK, { Shape = CYL, Name = "Hat" })
	p(m, Vector3.new(0.25, 1.35, 1.35), upright(0, 6.25, 0), RED, { Shape = CYL, Name = "HatBand" })
end

BUILDERS.Elf = function(m)
	p(m, Vector3.new(0.7, 1.4, 0.8), at(-0.45, 0.7, 0), GREEN, { Role = "Body" })
	p(m, Vector3.new(0.7, 1.4, 0.8), at(0.45, 0.7, 0), GREEN, { Role = "Body" })
	p(m, Vector3.new(2, 1.9, 1.3), at(0, 2.3, 0), GREEN, { Role = "Body" })
	p(m, Vector3.new(2.05, 0.35, 1.35), at(0, 1.7, 0), BLACK, { Name = "Belt" })
	p(m, Vector3.new(0.4, 0.4, 0.1), at(0, 1.7, -0.7), GOLD, { Name = "Buckle", Material = M.Metal })
	p(m, Vector3.new(1.8, 1.8, 1.8), at(0, 4.1, 0), SKIN, { Shape = BALL })
	eyes(m, 4.25, -0.78, 0.35, 0.25)
	p(m, Vector3.new(0.5, 0.9, 0.3), at(-1.05, 4.3, 0) * CFrame.Angles(0, 0, math.rad(35)), SKIN, { Wedge = true, Name = "Ear" })
	p(m, Vector3.new(0.5, 0.9, 0.3), at(1.05, 4.3, 0) * CFrame.Angles(0, 0, math.rad(-35)), SKIN, { Wedge = true, Name = "Ear" })
	p(m, Vector3.new(1.7, 1.4, 1.7), at(0, 5.4, 0), RED, { Wedge = true, Role = "Body", Name = "Hat" })
	p(m, Vector3.new(0.6, 0.6, 0.6), at(0, 6.2, 0.6), WHITE, { Shape = BALL, Name = "Pom" })
end

BUILDERS.Gingerbread = function(m)
	local dough = rgb(190, 110, 50)
	p(m, Vector3.new(0.9, 1.6, 0.7), at(-0.6, 0.8, 0), dough, { Role = "Body" })
	p(m, Vector3.new(0.9, 1.6, 0.7), at(0.6, 0.8, 0), dough, { Role = "Body" })
	p(m, Vector3.new(2.3, 2.2, 0.8), at(0, 2.6, 0), dough, { Role = "Body" })
	p(m, Vector3.new(1.6, 0.8, 0.7), at(-1.7, 3, 0) * CFrame.Angles(0, 0, math.rad(25)), dough, { Role = "Body" })
	p(m, Vector3.new(1.6, 0.8, 0.7), at(1.7, 3, 0) * CFrame.Angles(0, 0, math.rad(-25)), dough, { Role = "Body" })
	p(m, Vector3.new(2, 2, 0.8), upright(0, 4.6, 0) * CFrame.Angles(0, math.rad(90), 0), dough, { Shape = CYL, Role = "Body", Name = "Head" })
	eyes(m, 4.8, -0.45, 0.4, 0.3)
	p(m, Vector3.new(0.9, 0.15, 0.1), at(0, 4.2, -0.42), WHITE, { Name = "Smile" })
	p(m, Vector3.new(0.35, 0.35, 0.35), at(0, 3.1, -0.42), RED, { Shape = BALL, Name = "Button" })
	p(m, Vector3.new(0.35, 0.35, 0.35), at(0, 2.3, -0.42), GREEN, { Shape = BALL, Name = "Button" })
	p(m, Vector3.new(2.35, 0.15, 0.1), at(0, 1.55, -0.42), WHITE, { Name = "Icing" })
end

BUILDERS.PenguinElf = function(m)
	p(m, Vector3.new(3, 3.4, 3), at(0, 1.8, 0), BLACK, { Shape = BALL, Role = "Body" })
	p(m, Vector3.new(2.2, 2.6, 1.4), at(0, 1.7, -0.9), WHITE, { Shape = BALL, Name = "Belly" })
	p(m, Vector3.new(2.2, 2.2, 2.2), at(0, 3.9, 0), BLACK, { Shape = BALL, Role = "Body" })
	eyes(m, 4.1, -1, 0.4, 0.3)
	p(m, Vector3.new(0.6, 0.4, 0.8), at(0, 3.75, -1.2) * CFrame.Angles(0, math.rad(180), 0), rgb(255, 160, 30), { Wedge = true, Name = "Beak" })
	p(m, Vector3.new(1.1, 0.3, 1.2), at(-0.6, 0.15, -0.4), rgb(255, 160, 30), { Name = "Foot" })
	p(m, Vector3.new(1.1, 0.3, 1.2), at(0.6, 0.15, -0.4), rgb(255, 160, 30), { Name = "Foot" })
	p(m, Vector3.new(1.8, 1.3, 1.8), at(0, 5.3, 0), GREEN, { Wedge = true, Name = "Hat" })
	p(m, Vector3.new(0.5, 0.5, 0.5), at(0, 6.05, 0.6), RED, { Shape = BALL, Name = "Pom" })
end

BUILDERS.Reindeer = function(m)
	local fur = BROWN
	p(m, Vector3.new(2, 1.8, 3.6), at(0, 2.6, 0), fur, { Role = "Body" })
	for _, x in ipairs({ -0.65, 0.65 }) do
		for _, z in ipairs({ -1.3, 1.3 }) do
			p(m, Vector3.new(0.5, 1.8, 0.5), at(x, 0.9, z), rgb(100, 60, 35), { Role = "Body" })
		end
	end
	p(m, Vector3.new(0.9, 1.8, 0.9), at(0, 3.9, -1.6) * CFrame.Angles(math.rad(-20), 0, 0), fur, { Role = "Body", Name = "Neck" })
	p(m, Vector3.new(1.3, 1.2, 1.7), at(0, 4.8, -2.1), fur, { Role = "Body", Name = "Head" })
	p(m, Vector3.new(0.55, 0.55, 0.55), at(0, 4.6, -3), RED, { Shape = BALL, Neon = true, Name = "Nose" })
	eyes(m, 5.1, -2.7, 0.45, 0.25)
	local antler = rgb(235, 215, 170)
	p(m, Vector3.new(0.25, 1.6, 0.25), at(-0.5, 6, -1.9) * CFrame.Angles(0, 0, math.rad(20)), antler, { Name = "Antler" })
	p(m, Vector3.new(0.25, 1.6, 0.25), at(0.5, 6, -1.9) * CFrame.Angles(0, 0, math.rad(-20)), antler, { Name = "Antler" })
	p(m, Vector3.new(0.9, 0.22, 0.22), at(-0.95, 6.3, -1.9), antler, { Name = "Antler" })
	p(m, Vector3.new(0.9, 0.22, 0.22), at(0.95, 6.3, -1.9), antler, { Name = "Antler" })
	p(m, Vector3.new(0.5, 0.5, 0.7), at(0, 3, 1.9), WHITE, { Name = "Tail" })
	p(m, Vector3.new(2.1, 0.4, 0.4), at(0, 3.4, -1.3), RED, { Name = "Collar" })
end

BUILDERS.Nutcracker = function(m)
	p(m, Vector3.new(0.75, 1.6, 0.8), at(-0.45, 0.8, 0), rgb(40, 60, 160), { Role = "Body" })
	p(m, Vector3.new(0.75, 1.6, 0.8), at(0.45, 0.8, 0), rgb(40, 60, 160), { Role = "Body" })
	p(m, Vector3.new(1.8, 0.5, 1), at(0, 0.25, -0.1), BLACK, { Name = "Boots" })
	p(m, Vector3.new(2, 2.2, 1.3), at(0, 2.7, 0), RED, { Role = "Body" })
	p(m, Vector3.new(2.05, 0.3, 1.35), at(0, 1.8, 0), GOLD, { Material = M.Metal, Name = "Belt" })
	p(m, Vector3.new(0.3, 1.8, 0.1), at(0, 2.8, -0.68), GOLD, { Material = M.Metal, Name = "Trim" })
	p(m, Vector3.new(1.5, 1.6, 1.4), at(0, 4.6, 0), SKIN, {})
	eyes(m, 4.9, -0.72, 0.35, 0.25)
	p(m, Vector3.new(1.2, 0.5, 0.2), at(0, 4.15, -0.72), WHITE, { Name = "Beard" })
	p(m, Vector3.new(1.6, 2, 1.5), at(0, 6.4, 0), BLACK, { Role = "Body", Name = "Hat" })
	p(m, Vector3.new(1.65, 0.3, 1.55), at(0, 5.55, 0), GOLD, { Material = M.Metal, Name = "HatBand" })
	p(m, Vector3.new(0.4, 0.4, 0.4), at(0, 6.7, -0.8), GOLD, { Shape = BALL, Material = M.Metal, Name = "Badge" })
end

BUILDERS.IceFairy = function(m)
	local ice = rgb(170, 225, 255)
	p(m, Vector3.new(2.6, 2.4, 2.6), at(0, 1.4, 0), ice, { Role = "Body", Name = "Dress" })
	p(m, Vector3.new(1.3, 1.6, 1), at(0, 3.2, 0), ice, { Role = "Body" })
	p(m, Vector3.new(1.5, 1.5, 1.5), at(0, 4.5, 0), rgb(220, 240, 255), { Shape = BALL })
	eyes(m, 4.6, -0.65, 0.3, 0.22)
	p(m, Vector3.new(0.15, 2.6, 1.6), at(-0.9, 3.6, 0.7) * CFrame.Angles(0, math.rad(-30), math.rad(20)), rgb(200, 245, 255), { Material = M.Ice, Transparency = 0.35, Name = "Wing" })
	p(m, Vector3.new(0.15, 2.6, 1.6), at(0.9, 3.6, 0.7) * CFrame.Angles(0, math.rad(30), math.rad(-20)), rgb(200, 245, 255), { Material = M.Ice, Transparency = 0.35, Name = "Wing" })
	p(m, Vector3.new(0.15, 1.8, 0.15), at(1.1, 3.4, -0.5), WHITE, { Name = "Wand" })
	p(m, Vector3.new(0.5, 0.5, 0.5), at(1.1, 4.4, -0.5), rgb(140, 230, 255), { Shape = BALL, Neon = true, Name = "WandStar" })
	p(m, Vector3.new(1, 0.3, 1), at(0, 5.3, 0), rgb(200, 240, 255), { Material = M.Ice, Name = "Tiara" })
end

BUILDERS.KrampusCub = function(m)
	local fur = rgb(70, 45, 40)
	p(m, Vector3.new(3, 3, 2.8), at(0, 2, 0), fur, { Shape = BALL, Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(0.6, 1.2, 0.6), at(-0.7, 0.5, 0), rgb(50, 35, 30), { Role = "Body" })
	p(m, Vector3.new(0.6, 1.2, 0.6), at(0.7, 0.5, 0), rgb(50, 35, 30), { Role = "Body" })
	p(m, Vector3.new(2.2, 2, 2), at(0, 4, -0.2), fur, { Shape = BALL, Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.3, 0.8, 0.8), at(0, 3.7, -1), rgb(140, 100, 90), { Name = "Snout" })
	p(m, Vector3.new(0.4, 0.6, 0.15), at(0, 3.2, -1.3), RED, { Name = "Tongue" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(-0.4, 4.4, -1), rgb(255, 210, 60), { Shape = BALL, Neon = true, Role = "Eye" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(0.4, 4.4, -1), rgb(255, 210, 60), { Shape = BALL, Neon = true, Role = "Eye" })
	p(m, Vector3.new(0.4, 1.3, 0.6), at(-0.7, 5.3, 0) * CFrame.Angles(0, 0, math.rad(25)), rgb(230, 220, 200), { Wedge = true, Name = "Horn" })
	p(m, Vector3.new(0.4, 1.3, 0.6), at(0.7, 5.3, 0) * CFrame.Angles(0, 0, math.rad(-25)), rgb(230, 220, 200), { Wedge = true, Name = "Horn" })
	p(m, Vector3.new(0.4, 0.4, 0.4), at(0, 2.8, 1.4), GOLD, { Shape = BALL, Material = M.Metal, Name = "Bell" })
end

BUILDERS.Yeti = function(m)
	local fur = rgb(240, 245, 255)
	p(m, Vector3.new(1, 1.6, 1), at(-0.8, 0.8, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1, 1.6, 1), at(0.8, 0.8, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(3.4, 3, 2.4), at(0, 3, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1, 2.6, 1), at(-2.1, 2.9, 0) * CFrame.Angles(0, 0, math.rad(-12)), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1, 2.6, 1), at(2.1, 2.9, 0) * CFrame.Angles(0, 0, math.rad(12)), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(2.4, 2, 2), at(0, 5.4, 0), fur, { Shape = BALL, Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.6, 1.1, 0.4), at(0, 5.3, -0.9), rgb(120, 170, 230), { Name = "Face" })
	eyes(m, 5.5, -1.1, 0.35, 0.28)
	p(m, Vector3.new(0.7, 0.2, 0.1), at(0, 5, -1.12), WHITE, { Name = "Teeth" })
	p(m, Vector3.new(2.5, 0.3, 2.5), at(0, 4.4, 0), rgb(60, 140, 220), { Name = "Scarf" })
end

BUILDERS.GoldenSanta = function(m)
	p(m, Vector3.new(0.9, 1.4, 0.9), at(-0.6, 0.7, 0), BLACK, { Name = "Boot" })
	p(m, Vector3.new(0.9, 1.4, 0.9), at(0.6, 0.7, 0), BLACK, { Name = "Boot" })
	p(m, Vector3.new(3.4, 3.2, 3.2), at(0, 2.8, 0), GOLD, { Shape = BALL, Role = "Body", Material = M.Foil })
	p(m, Vector3.new(3.45, 0.45, 3.25), at(0, 2.4, 0), BLACK, { Name = "Belt" })
	p(m, Vector3.new(0.7, 0.6, 0.2), at(0, 2.4, -1.65), rgb(255, 240, 160), { Neon = true, Name = "Buckle" })
	p(m, Vector3.new(2, 2, 2), at(0, 5, 0), SKIN, { Shape = BALL })
	p(m, Vector3.new(2, 1.6, 1.2), at(0, 4.5, -0.6), WHITE, { Shape = BALL, Name = "Beard" })
	eyes(m, 5.3, -0.9, 0.35, 0.25)
	p(m, Vector3.new(0.45, 0.45, 0.45), at(0, 5, -1.05), rgb(255, 130, 120), { Shape = BALL, Name = "Nose" })
	p(m, Vector3.new(2.1, 1.6, 2.1), at(0, 6.4, 0), GOLD, { Wedge = true, Role = "Body", Material = M.Foil, Name = "Hat" })
	p(m, Vector3.new(2.2, 0.4, 2.2), at(0, 5.7, 0), WHITE, { Name = "HatTrim" })
	p(m, Vector3.new(0.7, 0.7, 0.7), at(0, 7.3, 0.8), WHITE, { Shape = BALL, Name = "Pom" })
	p(m, Vector3.new(0.8, 0.8, 0.8), at(0, 9, 0), rgb(255, 230, 120), { Shape = BALL, Neon = true, Name = "Halo" })
end

BUILDERS.AuroraStag = function(m)
	local body = rgb(70, 230, 200)
	p(m, Vector3.new(2.2, 2, 4), at(0, 3, 0), body, { Role = "Body", Material = M.Glass, Transparency = 0.1 })
	for _, x in ipairs({ -0.7, 0.7 }) do
		for _, z in ipairs({ -1.4, 1.4 }) do
			p(m, Vector3.new(0.45, 2.2, 0.45), at(x, 1.1, z), rgb(40, 180, 170), { Role = "Body" })
		end
	end
	p(m, Vector3.new(1, 2, 1), at(0, 4.5, -1.8) * CFrame.Angles(math.rad(-20), 0, 0), body, { Role = "Body" })
	p(m, Vector3.new(1.4, 1.3, 1.9), at(0, 5.4, -2.3), body, { Role = "Body" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(-0.45, 5.6, -3.2), WHITE, { Shape = BALL, Neon = true, Role = "Eye" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(0.45, 5.6, -3.2), WHITE, { Shape = BALL, Neon = true, Role = "Eye" })
	local glow = rgb(150, 255, 230)
	for _, side in ipairs({ -1, 1 }) do
		p(m, Vector3.new(0.25, 2.4, 0.25), at(side * 0.6, 7, -2.1) * CFrame.Angles(0, 0, math.rad(-side * 25)), glow, { Neon = true, Name = "Antler" })
		p(m, Vector3.new(1.3, 0.22, 0.22), at(side * 1.3, 7.6, -2.1), glow, { Neon = true, Name = "Antler" })
		p(m, Vector3.new(0.22, 1, 0.22), at(side * 1.9, 8.1, -2.1), glow, { Neon = true, Name = "Antler" })
	end
	p(m, Vector3.new(2.3, 0.3, 3), at(0, 4.1, 0.2), rgb(190, 120, 255), { Neon = true, Name = "AuroraBand" })
end

BUILDERS.FrostPhoenix = function(m)
	local ice = rgb(120, 210, 255)
	p(m, Vector3.new(2.2, 2.6, 2.2), at(0, 2.8, 0), ice, { Shape = BALL, Role = "Body", Material = M.Glass, Transparency = 0.1 })
	p(m, Vector3.new(1.6, 1.6, 1.6), at(0, 4.6, -0.5), ice, { Shape = BALL, Role = "Body", Material = M.Glass })
	p(m, Vector3.new(0.4, 0.5, 0.9), at(0, 4.5, -1.5) * CFrame.Angles(0, math.rad(180), 0), GOLD, { Wedge = true, Name = "Beak" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(-0.4, 4.8, -1.15), WHITE, { Shape = BALL, Neon = true, Role = "Eye" })
	p(m, Vector3.new(0.3, 0.3, 0.3), at(0.4, 4.8, -1.15), WHITE, { Shape = BALL, Neon = true, Role = "Eye" })
	local wing = rgb(170, 240, 255)
	p(m, Vector3.new(4, 0.25, 1.8), at(-2.4, 3.6, 0.3) * CFrame.Angles(0, 0, math.rad(25)), wing, { Neon = true, Name = "Wing" })
	p(m, Vector3.new(4, 0.25, 1.8), at(2.4, 3.6, 0.3) * CFrame.Angles(0, 0, math.rad(-25)), wing, { Neon = true, Name = "Wing" })
	p(m, Vector3.new(0.9, 0.25, 3), at(0, 2.3, 2) * CFrame.Angles(math.rad(30), 0, 0), wing, { Neon = true, Name = "Tail" })
	p(m, Vector3.new(0.3, 1.2, 0.3), at(-0.5, 0.6, 0), GOLD, { Name = "Leg" })
	p(m, Vector3.new(0.3, 1.2, 0.3), at(0.5, 0.6, 0), GOLD, { Name = "Leg" })
	p(m, Vector3.new(0.3, 1, 0.3), at(0, 5.7, -0.3), rgb(200, 250, 255), { Neon = true, Name = "Crest" })
end

-- The night-event Krampus (big, scary, ~16 parts).
BUILDERS.KrampusBoss = function(m)
	local fur = rgb(55, 35, 30)
	p(m, Vector3.new(1.4, 4, 1.4), at(-1, 2, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.4, 4, 1.4), at(1, 2, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(4.4, 4.6, 3), at(0, 6.2, 0), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.2, 4.4, 1.2), at(-2.9, 5.8, -0.3) * CFrame.Angles(math.rad(-25), 0, math.rad(-10)), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.2, 4.4, 1.2), at(2.9, 5.8, -0.3) * CFrame.Angles(math.rad(-25), 0, math.rad(10)), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(3, 2.8, 2.8), at(0, 9.6, -0.3), fur, { Role = "Body", Material = M.Fabric })
	p(m, Vector3.new(1.8, 1.2, 1.2), at(0, 9.2, -1.8), rgb(120, 80, 70), { Name = "Snout" })
	p(m, Vector3.new(0.7, 1.4, 0.2), at(0, 8.2, -2.3), RED, { Name = "Tongue" })
	p(m, Vector3.new(0.5, 0.5, 0.5), at(-0.6, 10.1, -1.75), rgb(255, 60, 30), { Shape = BALL, Neon = true, Role = "Eye" })
	p(m, Vector3.new(0.5, 0.5, 0.5), at(0.6, 10.1, -1.75), rgb(255, 60, 30), { Shape = BALL, Neon = true, Role = "Eye" })
	for _, side in ipairs({ -1, 1 }) do
		p(m, Vector3.new(0.6, 2.4, 0.9), at(side * 1.2, 11.8, 0) * CFrame.Angles(0, 0, math.rad(-side * 30)), rgb(220, 205, 180), { Wedge = true, Name = "Horn" })
		p(m, Vector3.new(0.5, 1.6, 0.7), at(side * 2.2, 12.9, 0.3) * CFrame.Angles(0, 0, math.rad(-side * 70)), rgb(220, 205, 180), { Wedge = true, Name = "Horn" })
	end
	p(m, Vector3.new(4.5, 0.6, 3.1), at(0, 5, 0), rgb(90, 90, 100), { Material = M.Metal, Name = "Chains" })
	p(m, Vector3.new(0.8, 0.8, 0.8), at(0, 5, -1.6), GOLD, { Shape = BALL, Material = M.Metal, Name = "Bell" })
	p(m, Vector3.new(2.4, 3, 1.6), at(0, 6.5, 2.2), rgb(120, 90, 60), { Material = M.WoodPlanks, Name = "Sack" })
end

-- Recolours a model for a mutation.
function CreatureBuilder.ApplyMutation(model: Model, mutId: string?)
	local mut = GameMath.Mutation(mutId)
	if not mut then
		return
	end
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("BasePart") and d:GetAttribute("Role") == "Body" then
			if mut.Id == "Frozen" then
				d.Color = d.Color:Lerp(mut.Color, 0.6)
				d.Material = M.Ice
			elseif mut.Id == "Candy" then
				d.Color = mut.Color
				d.Material = M.SmoothPlastic
			elseif mut.Id == "Glitter" then
				d.Color = d.Color:Lerp(mut.Color, 0.5)
				d.Material = M.Foil
			elseif mut.Id == "Golden" then
				d.Color = mut.Color
				d.Material = M.Foil
			elseif mut.Id == "Aurora" then
				d.Color = mut.Color
				d.Material = M.Neon
			end
		end
	end
	model:SetAttribute("Mutation", mut.Id)
	-- One glow light for the rare mutations (kept cheap: one per creature).
	if mut.Mult >= 3 then
		local root = model.PrimaryPart
		if root then
			local light = Instance.new("PointLight")
			light.Color = mut.Color
			light.Range = 10
			light.Brightness = 1.5
			light.Parent = root
		end
	end
end

local function finish(model: Model, height: number)
	local root = Instance.new("Part")
	root.Name = "Root"
	root.Size = Vector3.new(2, height, 2)
	root.CFrame = CFrame.new(0, height / 2, 0)
	root.Transparency = 1
	root.Anchored = true
	root.CanCollide = false
	root.CanQuery = false
	root.CanTouch = false
	root.Parent = model
	model.PrimaryPart = root
	model.WorldPivot = CFrame.new(0, 0, 0)
end

-- Returns a fresh Model for creatureId (with mutation) at the origin.
function CreatureBuilder.Build(creatureId: string, mutId: string?): Model
	local def = GameMath.Creature(creatureId)
	local model: Model
	local folder = ServerStorage:FindFirstChild("CreatureModels")
	local custom = def and folder and folder:FindFirstChild(def.Model)
	if custom and custom:IsA("Model") then
		model = custom:Clone()
		for _, d in ipairs(model:GetDescendants()) do
			if d:IsA("BasePart") then
				d.Anchored = true
				d.CanCollide = false
				if d:GetAttribute("Role") == nil then
					d:SetAttribute("Role", "Body")
				end
			end
		end
		if not model.PrimaryPart then
			finish(model, 6)
		end
		model:PivotTo(CFrame.new())
	else
		model = Instance.new("Model")
		local builder = BUILDERS[creatureId] or BUILDERS.Snowman
		builder(model)
		finish(model, creatureId == "KrampusBoss" and 12 or 6)
	end
	model.Name = creatureId
	model:SetAttribute("CreatureId", creatureId)
	CreatureBuilder.ApplyMutation(model, mutId)
	return model
end

CreatureBuilder.Ids = {}
for id in pairs(BUILDERS) do
	table.insert(CreatureBuilder.Ids, id)
end
table.sort(CreatureBuilder.Ids)

return CreatureBuilder
