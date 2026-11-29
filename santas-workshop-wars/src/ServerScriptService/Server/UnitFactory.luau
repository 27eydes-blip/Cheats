--[[
	UnitFactory  (ModuleScript)
	Location: ServerScriptService > Server > UnitFactory

	Builds the unit models: Naughty Elf, Snowman Brute, Gingerbread Archer,
	Reindeer Rider and Krampus. Each is a light-weight Humanoid rig:
	one HumanoidRootPart that the Humanoid walks, with decorative parts welded
	to it (no collisions, massless) so dozens of units stay cheap.

	HAND-BUILT UNITS: put a Model named after the unit id
	(e.g. "NaughtyElf") in ServerStorage > Models > Units. It needs a
	Humanoid and a PrimaryPart called HumanoidRootPart. Any part named
	"TeamColor" is painted the owner's color. Its bottom should sit
	Humanoid.HipHeight + RootPart.Size.Y/2 below the root's center.
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local UnitFactory = {}

local C = {
	Skin = Color3.fromRGB(255, 214, 180),
	ElfGreen = Color3.fromRGB(20, 90, 45),
	ElfRed = Color3.fromRGB(120, 16, 30),
	Snow = Color3.fromRGB(245, 248, 255),
	Coal = Color3.fromRGB(25, 25, 30),
	Carrot = Color3.fromRGB(255, 130, 30),
	Stick = Color3.fromRGB(90, 58, 34),
	Fur = Color3.fromRGB(58, 36, 26),
	FurLight = Color3.fromRGB(96, 66, 46),
	Horn = Color3.fromRGB(220, 205, 170),
	Chain = Color3.fromRGB(90, 92, 104),
	Gold = Color3.fromRGB(255, 200, 70),
	Ginger = Color3.fromRGB(176, 104, 50),
	Icing = Color3.fromRGB(250, 250, 250),
	Deer = Color3.fromRGB(140, 92, 56),
	Black = Color3.fromRGB(20, 20, 24),
	Red = Color3.fromRGB(205, 30, 45),
}

-- Per-unit body layout: root size + hip height. The unit's feet are at
-- y = -(HipHeight + RootSize.Y / 2) relative to the root's center.
local LAYOUT = {
	NaughtyElf = { Root = Vector3.new(1.6, 1.6, 1), Hip = 1.2 },
	SnowmanBrute = { Root = Vector3.new(3, 3, 2), Hip = 2 },
	GingerbreadArcher = { Root = Vector3.new(2, 2, 1), Hip = 1.5 },
	ReindeerRider = { Root = Vector3.new(2.4, 2.4, 4), Hip = 2 },
	Krampus = { Root = Vector3.new(3, 4, 2), Hip = 2.5 },
}

--------------------------------------------------------------------------
-- Rig helpers
--------------------------------------------------------------------------
local function newRig(name: string, layout)
	local model = Instance.new("Model")
	model.Name = name

	local root = Instance.new("Part")
	root.Name = "HumanoidRootPart"
	root.Size = layout.Root
	root.Transparency = 1
	root.CanCollide = false
	root.CanTouch = false
	root.CanQuery = false
	root.CFrame = CFrame.new()
	root.Parent = model
	model.PrimaryPart = root

	local humanoid = Instance.new("Humanoid")
	humanoid.RigType = Enum.HumanoidRigType.R15
	humanoid.HipHeight = layout.Hip
	humanoid.RequiresNeck = false
	humanoid.BreakJointsOnDeath = false
	humanoid.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
	humanoid.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff
	humanoid.AutoJumpEnabled = false
	humanoid.Parent = model

	local feet = -(layout.Hip + layout.Root.Y / 2)
	return model, root, feet
end

-- Adds a decorative part welded to the root. offset is relative to the root.
local function add(model: Model, root: BasePart, size: Vector3, offset: CFrame, color: Color3, material: Enum.Material?, shape: Enum.PartType?): Part
	local p = Instance.new("Part")
	p.Size = size
	p.Color = color
	p.Material = material or Enum.Material.SmoothPlastic
	if shape then
		p.Shape = shape
	end
	p.CanCollide = false
	p.CanTouch = false
	p.CanQuery = false
	p.Massless = true
	p.CastShadow = false
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.CFrame = root.CFrame * offset
	local weld = Instance.new("WeldConstraint")
	weld.Part0 = root
	weld.Part1 = p
	weld.Parent = p
	p.Parent = model
	return p
end

local function ball(model, root, d, offset, color, material)
	return add(model, root, Vector3.new(d, d, d), offset, color, material, Enum.PartType.Ball)
end

-- Vertical cylinder.
local function vcyl(model, root, height, d, offset, color, material)
	return add(model, root, Vector3.new(height, d, d), offset * CFrame.Angles(0, 0, math.pi / 2), color, material, Enum.PartType.Cylinder)
end

-- Cylinder pointing forward (-Z).
local function fcyl(model, root, length, d, offset, color, material)
	return add(model, root, Vector3.new(length, d, d), offset * CFrame.Angles(0, math.pi / 2, 0), color, material, Enum.PartType.Cylinder)
end

local function at(x, y, z)
	return CFrame.new(x, y, z)
end

--------------------------------------------------------------------------
-- Unit builders. `F` = feet height relative to the root.
--------------------------------------------------------------------------
local Builders = {}

Builders.NaughtyElf = function(model, root, F, team)
	for _, x in ipairs({ -0.35, 0.35 }) do
		add(model, root, Vector3.new(0.5, 1.2, 0.5), at(x, F + 0.6, 0), C.ElfGreen)
		add(model, root, Vector3.new(0.55, 0.35, 0.95), at(x, F + 0.17, -0.18), C.ElfRed)
		ball(model, root, 0.25, at(x, F + 0.38, -0.65), C.Gold, Enum.Material.Metal) -- jingle bell toe
	end
	add(model, root, Vector3.new(1.4, 1.4, 0.9), at(0, F + 1.9, 0), C.ElfRed, Enum.Material.Fabric)
	local belt = add(model, root, Vector3.new(1.45, 0.3, 0.95), at(0, F + 1.4, 0), team)
	belt.Name = "TeamColor"
	add(model, root, Vector3.new(0.35, 0.3, 0.1), at(0, F + 1.4, -0.5), C.Gold, Enum.Material.Metal)
	for _, x in ipairs({ -0.9, 0.9 }) do
		add(model, root, Vector3.new(0.4, 1.1, 0.4), at(x, F + 1.9, 0) * CFrame.Angles(0, 0, x * 0.25), C.ElfGreen, Enum.Material.Fabric)
	end
	ball(model, root, 1.15, at(0, F + 3.1, 0), C.Skin)
	-- pointy ears
	add(model, root, Vector3.new(0.6, 0.25, 0.2), at(-0.65, F + 3.25, 0) * CFrame.Angles(0, 0, 0.5), C.Skin)
	add(model, root, Vector3.new(0.6, 0.25, 0.2), at(0.65, F + 3.25, 0) * CFrame.Angles(0, 0, -0.5), C.Skin)
	-- mischievous glowing eyes
	ball(model, root, 0.2, at(-0.22, F + 3.2, -0.5), Color3.fromRGB(255, 60, 60), Enum.Material.Neon)
	ball(model, root, 0.2, at(0.22, F + 3.2, -0.5), Color3.fromRGB(255, 60, 60), Enum.Material.Neon)
	-- floppy hat
	vcyl(model, root, 0.3, 1.2, at(0, F + 3.65, 0), C.ElfGreen, Enum.Material.Fabric)
	vcyl(model, root, 0.35, 0.85, at(0.05, F + 3.95, 0.05), C.ElfGreen, Enum.Material.Fabric)
	vcyl(model, root, 0.35, 0.55, at(0.15, F + 4.25, 0.12), C.ElfGreen, Enum.Material.Fabric)
	ball(model, root, 0.35, at(0.3, F + 4.5, 0.2), C.Gold, Enum.Material.Metal)
	local scarf = vcyl(model, root, 0.25, 1.0, at(0, F + 2.65, 0), team, Enum.Material.Fabric)
	scarf.Name = "TeamColor"
	model:SetAttribute("Height", 4.8)
end

Builders.SnowmanBrute = function(model, root, F, team)
	ball(model, root, 3.3, at(0, F + 1.6, 0), C.Snow, Enum.Material.Snow)
	ball(model, root, 2.7, at(0, F + 3.9, 0), C.Snow, Enum.Material.Snow)
	ball(model, root, 2.0, at(0, F + 5.8, 0), C.Snow, Enum.Material.Snow)
	-- coal eyes + angry brows
	ball(model, root, 0.32, at(-0.4, F + 6.0, -0.88), C.Coal)
	ball(model, root, 0.32, at(0.4, F + 6.0, -0.88), C.Coal)
	add(model, root, Vector3.new(0.5, 0.12, 0.12), at(-0.4, F + 6.3, -0.85) * CFrame.Angles(0, 0, -0.4), C.Coal)
	add(model, root, Vector3.new(0.5, 0.12, 0.12), at(0.4, F + 6.3, -0.85) * CFrame.Angles(0, 0, 0.4), C.Coal)
	fcyl(model, root, 1.0, 0.32, at(0, F + 5.75, -1.35), C.Carrot) -- carrot nose
	for i = 0, 2 do
		ball(model, root, 0.3, at(0, F + 3.3 + i * 0.55, -1.3), C.Coal)
	end
	-- stick arms with huge snowball fists
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(2.4, 0.3, 0.3), at(side * 2.2, F + 4.2, -0.3) * CFrame.Angles(0, 0, side * -0.35), C.Stick, Enum.Material.Wood)
		ball(model, root, 1.1, at(side * 3.3, F + 3.8, -0.5), C.Snow, Enum.Material.Snow)
	end
	-- top hat with a team-colored band
	vcyl(model, root, 0.2, 1.9, at(0, F + 6.75, 0), C.Black)
	vcyl(model, root, 1.1, 1.25, at(0, F + 7.35, 0), C.Black)
	local band = vcyl(model, root, 0.28, 1.3, at(0, F + 6.98, 0), team)
	band.Name = "TeamColor"
	local scarf = vcyl(model, root, 0.45, 2.25, at(0, F + 4.95, 0), team, Enum.Material.Fabric)
	scarf.Name = "TeamColor"
	local tail = add(model, root, Vector3.new(0.6, 1.4, 0.2), at(0.6, F + 4.3, -1.15) * CFrame.Angles(0, 0, 0.2), team, Enum.Material.Fabric)
	tail.Name = "TeamColor"
	model:SetAttribute("Height", 8)
end

Builders.GingerbreadArcher = function(model, root, F, team)
	for _, x in ipairs({ -0.45, 0.45 }) do
		add(model, root, Vector3.new(0.7, 1.4, 0.6), at(x, F + 0.7, 0), C.Ginger)
		add(model, root, Vector3.new(0.72, 0.12, 0.62), at(x, F + 0.35, 0), C.Icing)
	end
	add(model, root, Vector3.new(1.8, 1.7, 0.7), at(0, F + 2.2, 0), C.Ginger)
	for i = 0, 2 do
		local color = Color3.fromRGB(230, 40, 60)
		if i == 1 then
			color = Color3.fromRGB(40, 200, 90)
		end
		ball(model, root, 0.3, at(0, F + 1.7 + i * 0.45, -0.38), color) -- gumdrop buttons
	end
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(0.5, 1.4, 0.5), at(side * 1.15, F + 2.3, 0) * CFrame.Angles(0, 0, side * 0.3), C.Ginger)
		add(model, root, Vector3.new(0.52, 0.12, 0.52), at(side * 1.3, F + 1.8, 0), C.Icing)
	end
	fcyl(model, root, 0.7, 1.7, at(0, F + 3.85, 0), C.Ginger) -- flat round head
	ball(model, root, 0.22, at(-0.3, F + 4.0, -0.38), C.Icing)
	ball(model, root, 0.22, at(0.3, F + 4.0, -0.38), C.Icing)
	add(model, root, Vector3.new(0.6, 0.1, 0.05), at(0, F + 3.6, -0.37), C.Icing)
	-- candy cane bow
	for i = -2, 2 do
		local color = C.Red
		if i % 2 == 0 then
			color = C.Icing
		end
		add(model, root, Vector3.new(0.2, 0.6, 0.2), at(1.5, F + 2.4 + i * 0.5, -0.5 - math.abs(i) * -0.15) * CFrame.Angles(i * 0.2, 0, 0), color)
	end
	local scarf = vcyl(model, root, 0.3, 1.2, at(0, F + 3.1, 0), team, Enum.Material.Fabric)
	scarf.Name = "TeamColor"
	model:SetAttribute("Height", 5)
end

Builders.ReindeerRider = function(model, root, F, team)
	add(model, root, Vector3.new(2.2, 2, 4.2), at(0, F + 3.0, 0), C.Deer)
	for _, x in ipairs({ -0.7, 0.7 }) do
		for _, z in ipairs({ -1.5, 1.5 }) do
			add(model, root, Vector3.new(0.5, 2.0, 0.5), at(x, F + 1.0, z), C.Deer)
			add(model, root, Vector3.new(0.6, 0.35, 0.6), at(x, F + 0.17, z), C.Black)
		end
	end
	add(model, root, Vector3.new(1, 1.6, 1), at(0, F + 4.2, -2.0) * CFrame.Angles(math.rad(30), 0, 0), C.Deer)
	add(model, root, Vector3.new(1.1, 1.1, 1.6), at(0, F + 4.9, -2.6), C.Deer)
	local nose = ball(model, root, 0.45, at(0, F + 4.8, -3.45), Color3.fromRGB(255, 40, 40), Enum.Material.Neon)
	local glow = Instance.new("PointLight")
	glow.Color = Color3.fromRGB(255, 60, 60)
	glow.Range = 6
	glow.Brightness = 1
	glow.Parent = nose
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(0.2, 1.3, 0.2), at(side * 0.4, F + 5.9, -2.4) * CFrame.Angles(0, 0, side * -0.35), C.Stick, Enum.Material.Wood)
		add(model, root, Vector3.new(0.18, 0.8, 0.18), at(side * 0.8, F + 6.2, -2.7) * CFrame.Angles(0.5, 0, side * -0.8), C.Stick, Enum.Material.Wood)
	end
	ball(model, root, 0.5, at(0, F + 3.6, -2.2), C.Gold, Enum.Material.Metal) -- bell collar
	local saddle = add(model, root, Vector3.new(2.3, 0.4, 1.6), at(0, F + 4.05, 0.3), team, Enum.Material.Fabric)
	saddle.Name = "TeamColor"
	-- elf rider with a candy cane lance
	add(model, root, Vector3.new(1, 1.2, 0.8), at(0, F + 4.9, 0.3), C.ElfGreen, Enum.Material.Fabric)
	ball(model, root, 0.9, at(0, F + 5.95, 0.3), C.Skin)
	vcyl(model, root, 0.3, 0.95, at(0, F + 6.4, 0.3), C.Red, Enum.Material.Fabric)
	vcyl(model, root, 0.3, 0.6, at(0.05, F + 6.65, 0.35), C.Red, Enum.Material.Fabric)
	ball(model, root, 0.3, at(0.1, F + 6.9, 0.4), C.Snow)
	for i = 0, 4 do
		local color = C.Red
		if i % 2 == 1 then
			color = C.Snow
		end
		fcyl(model, root, 0.8, 0.22, at(0.7, F + 5.0, -0.4 - i * 0.8), color)
	end
	model:SetAttribute("Height", 7.2)
end

Builders.Krampus = function(model, root, F, team, skin)
	-- Frost Krampus (premium skin, cosmetic only): icy fur and blue eyes.
	local fur, furLight, eyeColor = C.Fur, C.FurLight, Color3.fromRGB(255, 120, 30)
	if skin == "Frost" then
		fur, furLight, eyeColor = Color3.fromRGB(150, 200, 235), Color3.fromRGB(225, 245, 255), Color3.fromRGB(90, 220, 255)
	end
	for _, x in ipairs({ -0.7, 0.7 }) do
		add(model, root, Vector3.new(0.9, 2.6, 0.9), at(x, F + 1.5, 0.1), fur, Enum.Material.Fabric)
		add(model, root, Vector3.new(1, 0.4, 1.1), at(x, F + 0.2, 0), C.Black) -- hooves
	end
	add(model, root, Vector3.new(3, 3.2, 2), at(0, F + 4.4, 0), fur, Enum.Material.Fabric)
	add(model, root, Vector3.new(2, 2, 0.3), at(0, F + 4.6, -1.05), furLight, Enum.Material.Fabric)
	local sash = add(model, root, Vector3.new(3.1, 0.5, 2.1), at(0, F + 3.1, 0), team, Enum.Material.Fabric)
	sash.Name = "TeamColor"
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(0.8, 3.2, 0.8), at(side * 1.95, F + 3.9, 0) * CFrame.Angles(0, 0, side * 0.12), fur, Enum.Material.Fabric)
		for k = -1, 1 do
			add(model, root, Vector3.new(0.15, 0.6, 0.15), at(side * 2.1 + k * 0.2, F + 2.1, -0.3), C.Horn) -- claws
		end
	end
	add(model, root, Vector3.new(1.8, 1.8, 1.6), at(0, F + 6.8, -0.1), fur, Enum.Material.Fabric)
	add(model, root, Vector3.new(1, 0.7, 0.8), at(0, F + 6.4, -1.1), furLight, Enum.Material.Fabric)
	add(model, root, Vector3.new(0.3, 0.9, 0.1), at(0.15, F + 5.8, -1.45) * CFrame.Angles(0, 0, 0.15), Color3.fromRGB(200, 40, 70)) -- tongue
	-- glowing eyes
	local eye = nil
	for _, x in ipairs({ -0.4, 0.4 }) do
		eye = ball(model, root, 0.38, at(x, F + 7.05, -0.9), eyeColor, Enum.Material.Neon)
	end
	local eyeLight = Instance.new("PointLight")
	eyeLight.Color = eyeColor
	eyeLight.Range = 9
	eyeLight.Brightness = 1.5
	eyeLight.Parent = eye
	-- curled horns
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(0.45, 1.1, 0.45), at(side * 0.7, F + 8.0, 0) * CFrame.Angles(0, 0, side * -0.35), C.Horn)
		add(model, root, Vector3.new(0.38, 1.0, 0.38), at(side * 1.05, F + 8.85, 0.3) * CFrame.Angles(0.6, 0, side * -0.1), C.Horn)
		add(model, root, Vector3.new(0.3, 0.8, 0.3), at(side * 1.1, F + 9.3, 0.9) * CFrame.Angles(1.4, 0, 0), C.Horn)
		ball(model, root, 0.3, at(side * 0.75, F + 8.2, -0.2), Color3.fromRGB(30, 130, 60)) -- holly berry leaf
	end
	-- rattling chains with golden bells across the chest
	for i = 0, 8 do
		local t = i / 8
		local pos = Vector3.new(-1.4 + t * 2.8, F + 5.6 - t * 2.4, -1.1)
		add(model, root, Vector3.new(0.25, 0.5, 0.15), CFrame.new(pos) * CFrame.Angles(0, (i % 2) * math.pi / 2, 0.7), C.Chain, Enum.Material.Metal)
		if i % 4 == 2 then
			ball(model, root, 0.35, CFrame.new(pos + Vector3.new(0, -0.35, -0.1)), C.Gold, Enum.Material.Metal)
		end
	end
	for i = 0, 4 do
		add(model, root, Vector3.new(0.25, 0.5, 0.15), at(2.2, F + 1.8 - i * 0.4, -0.2) * CFrame.Angles(0, (i % 2) * math.pi / 2, 0), C.Chain, Enum.Material.Metal)
	end
	-- naughty sack on his back
	local sack = add(model, root, Vector3.new(2, 2.4, 1.6), at(0, F + 4.8, 1.6), Color3.fromRGB(120, 90, 60), Enum.Material.Fabric)
	sack.Shape = Enum.PartType.Ball
	model:SetAttribute("Height", 9.8)
end

--------------------------------------------------------------------------
-- Shared extras: health bar + march trail
--------------------------------------------------------------------------
-- topY = height of the unit's head relative to the root center.
local function addHealthBar(_model: Model, root: BasePart, team: Color3, topY: number)
	local gui = Instance.new("BillboardGui")
	gui.Name = "HealthGui"
	gui.Size = UDim2.new(3, 0, 0.45, 0)
	gui.StudsOffset = Vector3.new(0, topY + 0.8, 0)
	gui.MaxDistance = 90
	gui.LightInfluence = 0
	gui.AlwaysOnTop = false
	gui.Parent = root

	local back = Instance.new("Frame")
	back.Name = "Back"
	back.Size = UDim2.fromScale(1, 1)
	back.BackgroundColor3 = Color3.fromRGB(20, 20, 30)
	back.BorderSizePixel = 0
	back.Parent = gui
	local stroke = Instance.new("UIStroke")
	stroke.Color = team
	stroke.Thickness = 2
	stroke.Parent = back
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0.5, 0)
	corner.Parent = back

	local fill = Instance.new("Frame")
	fill.Name = "Fill"
	fill.Size = UDim2.fromScale(1, 1)
	fill.BackgroundColor3 = team
	fill.BorderSizePixel = 0
	fill.Parent = back
	local fillCorner = Instance.new("UICorner")
	fillCorner.CornerRadius = UDim.new(0.5, 0)
	fillCorner.Parent = fill
end

local function addTrail(root: BasePart, feet: number, team: Color3)
	local attachment = Instance.new("Attachment")
	attachment.Name = "FeetAttachment"
	attachment.Position = Vector3.new(0, feet + 0.2, 0)
	attachment.Parent = root

	-- Snow puffs kicked up while marching.
	local puffs = Instance.new("ParticleEmitter")
	puffs.Name = "SnowPuffs"
	puffs.Texture = Config.Textures.Snow
	puffs.Rate = 5
	puffs.Lifetime = NumberRange.new(0.6, 1)
	puffs.Speed = NumberRange.new(1, 3)
	puffs.SpreadAngle = Vector2.new(60, 60)
	puffs.Acceleration = Vector3.new(0, -4, 0)
	puffs.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.6), NumberSequenceKeypoint.new(1, 1.4) })
	puffs.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.3), NumberSequenceKeypoint.new(1, 1) })
	puffs.Color = ColorSequence.new(Color3.fromRGB(240, 246, 255))
	puffs.EmissionDirection = Enum.NormalId.Top
	puffs.Parent = attachment
	CollectionService:AddTag(puffs, "UnitFX")

	-- Team colored sparkles.
	local sparkles = Instance.new("ParticleEmitter")
	sparkles.Name = "Sparkles"
	sparkles.Texture = Config.Textures.Sparkle
	sparkles.Rate = 3
	sparkles.Lifetime = NumberRange.new(0.8, 1.2)
	sparkles.Speed = NumberRange.new(0.5, 1)
	sparkles.SpreadAngle = Vector2.new(180, 180)
	sparkles.LightEmission = 1
	sparkles.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 0) })
	sparkles.Color = ColorSequence.new(team:Lerp(Color3.new(1, 1, 1), 0.4))
	sparkles.Parent = attachment
	CollectionService:AddTag(sparkles, "UnitFX")
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------

-- Returns a new unit Model (not parented). The root is at the origin.
-- skin: optional cosmetic skin name (e.g. "Frost" for the Frost Krampus pass).
function UnitFactory.Build(unitType: string, teamColor: Color3, skin: string?): Model
	local overrideFolder = ServerStorage:FindFirstChild("Models")
	overrideFolder = overrideFolder and overrideFolder:FindFirstChild("Units")
	local template = nil
	if overrideFolder and skin then
		template = overrideFolder:FindFirstChild(unitType .. "_" .. skin) -- e.g. Krampus_Frost
	end
	template = template or (overrideFolder and overrideFolder:FindFirstChild(unitType))
	if template and template:IsA("Model") and template:FindFirstChildOfClass("Humanoid") and template.PrimaryPart then
		local clone = template:Clone()
		for _, d in ipairs(clone:GetDescendants()) do
			if d:IsA("BasePart") and d.Name == "TeamColor" then
				d.Color = teamColor
			end
		end
		local humanoid = clone:FindFirstChildOfClass("Humanoid")
		local feet = -(humanoid.HipHeight + clone.PrimaryPart.Size.Y / 2)
		if not clone:FindFirstChild("HealthGui", true) then
			addHealthBar(clone, clone.PrimaryPart, teamColor, clone:GetExtentsSize().Y + feet)
		end
		addTrail(clone.PrimaryPart, feet, teamColor)
		return clone
	end

	local layout = LAYOUT[unitType] or LAYOUT.NaughtyElf
	local model, root, feet = newRig(unitType, layout)
	local builder = Builders[unitType] or Builders.NaughtyElf
	builder(model, root, feet, teamColor, skin)
	local height = model:GetAttribute("Height") or 5
	addHealthBar(model, root, teamColor, height + feet)
	addTrail(root, feet, teamColor)
	return model
end

-- Repaints a pooled unit for a new owner (team parts, health bar, sparkles).
function UnitFactory.Recolor(model: Model, teamColor: Color3)
	for _, d in ipairs(model:GetDescendants()) do
		local isTeamPart = d:IsA("BasePart") and d.Name == "TeamColor"
		local isBarStroke = d:IsA("UIStroke") and d.Parent ~= nil and d.Parent.Name == "Back"
		if isTeamPart or isBarStroke then
			(d :: any).Color = teamColor
		elseif d:IsA("Frame") and d.Name == "Fill" then
			d.BackgroundColor3 = teamColor
			d.Size = UDim2.fromScale(1, 1)
		elseif d:IsA("ParticleEmitter") and d.Name == "Sparkles" then
			d.Color = ColorSequence.new(teamColor:Lerp(Color3.new(1, 1, 1), 0.4))
		end
	end
end

-- Distance from the ground to the root center (used to place units).
function UnitFactory.RootHeight(model: Model): number
	local humanoid = model:FindFirstChildOfClass("Humanoid")
	local root = model.PrimaryPart
	if humanoid and root then
		return humanoid.HipHeight + root.Size.Y / 2
	end
	return 3
end

return UnitFactory
