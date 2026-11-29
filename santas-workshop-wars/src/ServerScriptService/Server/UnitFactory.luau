--[[
	UnitFactory  (ModuleScript)
	Location: ServerScriptService > Server > UnitFactory

	Builds the unit models: Naughty Elf, Snowman Brute, Nutcracker Soldier,
	Gingerbread Archer, Ice Witch, Reindeer Rider and Krampus. Each is a
	light-weight Humanoid rig:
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
	NutcrackerSoldier = { Root = Vector3.new(2, 2, 1.2), Hip = 2 },
	IceWitch = { Root = Vector3.new(1.8, 1.8, 1), Hip = 1.6 },
	FrostGiant = { Root = Vector3.new(5, 6, 3.5), Hip = 4 },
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

-- Re-welds `part` to `limb` instead of the root (so it moves with the limb).
local function weldToLimb(part: BasePart, limb: BasePart)
	local weld = part:FindFirstChildOfClass("WeldConstraint")
	if weld then
		weld.Part0 = limb
	end
end

-- Swaps a limb's root weld for a Motor6D hinged at `hinge` (relative to the
-- root). The client animates Motor6D.Transform (march, jaw clack); the server
-- never touches it, so the joint costs nothing on the server.
local function joint(root: BasePart, limb: BasePart, name: string, hinge: CFrame): Motor6D
	local weld = limb:FindFirstChildOfClass("WeldConstraint")
	if weld then
		weld:Destroy()
	end
	local motor = Instance.new("Motor6D")
	motor.Name = name
	motor.Part0 = root
	motor.Part1 = limb
	motor.C0 = hinge
	motor.C1 = limb.CFrame:Inverse() * (root.CFrame * hinge)
	motor.Parent = limb
	return motor
end

-- Tiny looping sparkle emitter at the feet (culled with the other unit FX).
local function footSparkles(root: BasePart, feet: number, name: string, color: Color3, rate: number, size: number)
	local attachment = Instance.new("Attachment")
	attachment.Name = name .. "Attachment"
	attachment.Position = Vector3.new(0, feet + 0.4, 0)
	attachment.Parent = root
	local emitter = Instance.new("ParticleEmitter")
	emitter.Name = name
	emitter.Texture = Config.Textures.Sparkle
	emitter.Rate = rate
	emitter.Lifetime = NumberRange.new(0.6, 1.0)
	emitter.Speed = NumberRange.new(0.3, 0.8)
	emitter.SpreadAngle = Vector2.new(180, 180)
	emitter.LightEmission = 1
	emitter.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, size), NumberSequenceKeypoint.new(1, 0) })
	emitter.Color = ColorSequence.new(color)
	emitter.Parent = attachment
	CollectionService:AddTag(emitter, "UnitFX")
	return emitter
end

--------------------------------------------------------------------------
-- Unit builders. `F` = feet height relative to the root.
--------------------------------------------------------------------------
local Builders = {}

Builders.NaughtyElf = function(model, root, F, team, skin)
	-- "Candy" skin (Candy Stripe Elves cosmetic): red and white candy suit.
	local green, red = C.ElfGreen, C.ElfRed
	if skin == "Candy" then
		green, red = Color3.fromRGB(250, 250, 250), Color3.fromRGB(230, 40, 80)
	end
	for _, x in ipairs({ -0.35, 0.35 }) do
		add(model, root, Vector3.new(0.5, 1.2, 0.5), at(x, F + 0.6, 0), green)
		add(model, root, Vector3.new(0.55, 0.35, 0.95), at(x, F + 0.17, -0.18), red)
		ball(model, root, 0.25, at(x, F + 0.38, -0.65), C.Gold, Enum.Material.Metal) -- jingle bell toe
	end
	add(model, root, Vector3.new(1.4, 1.4, 0.9), at(0, F + 1.9, 0), red, Enum.Material.Fabric)
	local belt = add(model, root, Vector3.new(1.45, 0.3, 0.95), at(0, F + 1.4, 0), team)
	belt.Name = "TeamColor"
	add(model, root, Vector3.new(0.35, 0.3, 0.1), at(0, F + 1.4, -0.5), C.Gold, Enum.Material.Metal)
	for _, x in ipairs({ -0.9, 0.9 }) do
		add(model, root, Vector3.new(0.4, 1.1, 0.4), at(x, F + 1.9, 0) * CFrame.Angles(0, 0, x * 0.25), green, Enum.Material.Fabric)
	end
	ball(model, root, 1.15, at(0, F + 3.1, 0), C.Skin)
	-- pointy ears
	add(model, root, Vector3.new(0.6, 0.25, 0.2), at(-0.65, F + 3.25, 0) * CFrame.Angles(0, 0, 0.5), C.Skin)
	add(model, root, Vector3.new(0.6, 0.25, 0.2), at(0.65, F + 3.25, 0) * CFrame.Angles(0, 0, -0.5), C.Skin)
	-- mischievous glowing eyes
	ball(model, root, 0.2, at(-0.22, F + 3.2, -0.5), Color3.fromRGB(255, 60, 60), Enum.Material.Neon)
	ball(model, root, 0.2, at(0.22, F + 3.2, -0.5), Color3.fromRGB(255, 60, 60), Enum.Material.Neon)
	-- floppy hat
	vcyl(model, root, 0.3, 1.2, at(0, F + 3.65, 0), green, Enum.Material.Fabric)
	vcyl(model, root, 0.35, 0.85, at(0.05, F + 3.95, 0.05), green, Enum.Material.Fabric)
	vcyl(model, root, 0.35, 0.55, at(0.15, F + 4.25, 0.12), green, Enum.Material.Fabric)
	ball(model, root, 0.35, at(0.3, F + 4.5, 0.2), C.Gold, Enum.Material.Metal)
	local scarf = vcyl(model, root, 0.25, 1.0, at(0, F + 2.65, 0), team, Enum.Material.Fabric)
	scarf.Name = "TeamColor"
	model:SetAttribute("Height", 4.8)
end

Builders.SnowmanBrute = function(model, root, F, team, skin)
	-- "Frostbound" skin (earned by beating a Frost Giant): glacier-blue body, glowing eyes.
	local snow, snowMaterial, coal, coalMaterial = C.Snow, Enum.Material.Snow, C.Coal, Enum.Material.SmoothPlastic
	if skin == "Frostbound" then
		snow, snowMaterial = Color3.fromRGB(170, 220, 255), Enum.Material.Glacier
		coal, coalMaterial = Color3.fromRGB(90, 230, 255), Enum.Material.Neon
	end
	ball(model, root, 3.3, at(0, F + 1.6, 0), snow, snowMaterial)
	ball(model, root, 2.7, at(0, F + 3.9, 0), snow, snowMaterial)
	ball(model, root, 2.0, at(0, F + 5.8, 0), snow, snowMaterial)
	-- coal eyes + angry brows
	ball(model, root, 0.32, at(-0.4, F + 6.0, -0.88), coal, coalMaterial)
	ball(model, root, 0.32, at(0.4, F + 6.0, -0.88), coal, coalMaterial)
	add(model, root, Vector3.new(0.5, 0.12, 0.12), at(-0.4, F + 6.3, -0.85) * CFrame.Angles(0, 0, -0.4), C.Coal)
	add(model, root, Vector3.new(0.5, 0.12, 0.12), at(0.4, F + 6.3, -0.85) * CFrame.Angles(0, 0, 0.4), C.Coal)
	fcyl(model, root, 1.0, 0.32, at(0, F + 5.75, -1.35), C.Carrot) -- carrot nose
	for i = 0, 2 do
		ball(model, root, 0.3, at(0, F + 3.3 + i * 0.55, -1.3), C.Coal)
	end
	-- stick arms with huge snowball fists
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(2.4, 0.3, 0.3), at(side * 2.2, F + 4.2, -0.3) * CFrame.Angles(0, 0, side * -0.35), C.Stick, Enum.Material.Wood)
		ball(model, root, 1.1, at(side * 3.3, F + 3.8, -0.5), snow, snowMaterial)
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

-- NUTCRACKER SOLDIER (42 parts): classic toy soldier on a blocky wooden-doll
-- body. Legs, arms and jaw are Motor6D joints named LegL/LegR/ArmL/ArmR/Jaw
-- so the client can play the stiff march and the jaw clack.
-- skin "RoyalGuard" = the golden Royal Guard cosmetic (same stats).
Builders.NutcrackerSoldier = function(model, root, F, team, skin)
	local coat, trim, button, plume = C.Red, C.Gold, C.Gold, C.Gold
	local coatMaterial = Enum.Material.SmoothPlastic
	if skin == "RoyalGuard" then
		coat, trim, button, plume = Color3.fromRGB(240, 190, 60), Color3.fromRGB(255, 250, 235), Color3.fromRGB(255, 250, 235), C.Red
		coatMaterial = Enum.Material.Metal
	end
	local white = Color3.fromRGB(248, 248, 252)
	local wood = Color3.fromRGB(246, 214, 178)
	local woodJaw = Color3.fromRGB(232, 196, 158)

	-- Legs: white pants + black boots, hinged at the hip.
	for _, side in ipairs({ -1, 1 }) do
		local leg = add(model, root, Vector3.new(0.72, 2.3, 0.72), at(side * 0.46, F + 1.95, 0), white)
		local boot = add(model, root, Vector3.new(0.82, 1.15, 0.98), at(side * 0.46, F + 0.58, -0.06), C.Black)
		weldToLimb(boot, leg)
		joint(root, leg, side < 0 and "LegL" or "LegR", at(side * 0.46, F + 3.05, 0))
	end
	-- Belt + buckle, coat, gold placket and collar.
	add(model, root, Vector3.new(2.06, 0.42, 1.3), at(0, F + 3.2, 0), white)
	add(model, root, Vector3.new(0.5, 0.36, 0.1), at(0, F + 3.2, -0.68), trim, Enum.Material.Metal)
	add(model, root, Vector3.new(2.0, 2.4, 1.22), at(0, F + 4.4, 0), coat, coatMaterial)
	add(model, root, Vector3.new(0.26, 2.0, 0.06), at(0, F + 4.6, -0.63), trim, Enum.Material.Metal)
	add(model, root, Vector3.new(2.06, 0.3, 1.28), at(0, F + 5.55, 0), trim, Enum.Material.Metal)
	-- Two rows of big gold buttons.
	for row = 0, 2 do
		for _, x in ipairs({ -0.42, 0.42 }) do
			ball(model, root, 0.34, at(x, F + 3.85 + row * 0.55, -0.62), button, Enum.Material.Metal)
		end
	end
	-- Team-colored sash + epaulettes.
	local sash = add(model, root, Vector3.new(0.32, 2.6, 1.26), at(0, F + 4.4, 0) * CFrame.Angles(0, 0, 0.55), team, Enum.Material.Fabric)
	sash.Name = "TeamColor"
	for _, side in ipairs({ -1, 1 }) do
		local epaulette = add(model, root, Vector3.new(0.8, 0.3, 0.9), at(side * 1.22, F + 5.72, 0), team, Enum.Material.Fabric)
		epaulette.Name = "TeamColor"
	end
	-- Arms: red sleeves, gold cuffs, white gloves, hinged at the shoulder.
	local rightArm: BasePart? = nil
	for _, side in ipairs({ -1, 1 }) do
		local sleeve = add(model, root, Vector3.new(0.6, 2.2, 0.62), at(side * 1.32, F + 4.5, 0), coat, coatMaterial)
		local cuff = add(model, root, Vector3.new(0.66, 0.3, 0.68), at(side * 1.32, F + 3.5, 0), trim, Enum.Material.Metal)
		local glove = add(model, root, Vector3.new(0.56, 0.5, 0.56), at(side * 1.32, F + 3.12, 0), white)
		weldToLimb(cuff, sleeve)
		weldToLimb(glove, sleeve)
		joint(root, sleeve, side < 0 and "ArmL" or "ArmR", at(side * 1.32, F + 5.5, 0))
		if side > 0 then
			rightArm = sleeve
		end
	end
	-- Sabre held upright in the right glove.
	local blade = add(model, root, Vector3.new(0.14, 2.2, 0.3), at(1.32, F + 4.1, -0.45), Color3.fromRGB(215, 222, 235), Enum.Material.Metal)
	local hilt = add(model, root, Vector3.new(0.5, 0.18, 0.45), at(1.32, F + 3.0, -0.45), trim, Enum.Material.Metal)
	if rightArm then
		weldToLimb(blade, rightArm)
		weldToLimb(hilt, rightArm)
	end
	-- Blocky wooden head with a hinged jaw (the nutcracker part!).
	add(model, root, Vector3.new(1.5, 1.15, 1.3), at(0, F + 6.65, 0), wood, Enum.Material.Wood)
	local jaw = add(model, root, Vector3.new(1.4, 0.55, 1.2), at(0, F + 5.86, 0.02), woodJaw, Enum.Material.Wood)
	local teeth = add(model, root, Vector3.new(1.0, 0.2, 0.06), at(0, F + 6.06, -0.6), white)
	weldToLimb(teeth, jaw)
	joint(root, jaw, "Jaw", at(0, F + 6.12, 0.55))
	add(model, root, Vector3.new(1.12, 0.12, 0.05), at(0, F + 6.16, -0.66), Color3.fromRGB(200, 30, 50)) -- painted smile
	for _, x in ipairs({ -0.52, 0.52 }) do
		ball(model, root, 0.36, at(x, F + 6.4, -0.6), Color3.fromRGB(255, 130, 150)) -- rosy cheeks
		add(model, root, Vector3.new(0.2, 0.26, 0.05), at(x * 0.6, F + 6.86, -0.66), C.Black) -- painted eyes
	end
	add(model, root, Vector3.new(0.26, 0.34, 0.3), at(0, F + 6.56, -0.78), wood, Enum.Material.Wood) -- nose
	add(model, root, Vector3.new(0.95, 0.2, 0.12), at(0, F + 6.32, -0.7), white) -- moustache
	-- Tall black bearskin hat, gold band and a gold plume.
	add(model, root, Vector3.new(1.62, 2.5, 1.52), at(0, F + 8.45, 0), C.Black, Enum.Material.Fabric)
	ball(model, root, 1.62, at(0, F + 9.6, 0), C.Black, Enum.Material.Fabric)
	add(model, root, Vector3.new(1.66, 0.26, 1.56), at(0, F + 7.32, 0), trim, Enum.Material.Metal)
	add(model, root, Vector3.new(0.22, 1.3, 0.22), at(0.66, F + 9.3, -0.4), plume)
	ball(model, root, 0.55, at(0.66, F + 10.05, -0.4), plume, Enum.Material.Neon)
	-- Tiny gold sparkle trail.
	footSparkles(root, F, "GoldSparkles", Color3.fromRGB(255, 215, 90), 2, 0.3)
	model:SetAttribute("Height", 10.3)
	model:SetAttribute("Anim", "Nutcracker")
end

-- ICE WITCH (28 parts): pale blue skin, flowing white and icy-blue robe,
-- crystal crown, long white hair and a snowflake staff with a glowing tip.
Builders.IceWitch = function(model, root, F, team, skin)
	local skinTone = Color3.fromRGB(175, 212, 245)
	local ice = Color3.fromRGB(110, 195, 255)
	local robeWhite = Color3.fromRGB(245, 250, 255)
	local robeBlue = Color3.fromRGB(70, 140, 225)
	local robeDeep = Color3.fromRGB(40, 90, 185)
	local glow = Color3.fromRGB(140, 230, 255)
	if skin == "Aurora" then -- Aurora Ice Witch (Robux skin): northern-lights purple and green
		robeBlue, robeDeep = Color3.fromRGB(110, 70, 200), Color3.fromRGB(50, 30, 120)
		glow, ice = Color3.fromRGB(110, 255, 180), Color3.fromRGB(150, 255, 210)
	end

	-- Flowing robe: flared blue hem, white skirt, team sash, blue bodice, fur collar.
	add(model, root, Vector3.new(2.6, 0.9, 2.2), at(0, F + 0.45, 0), robeDeep, Enum.Material.Fabric)
	add(model, root, Vector3.new(2.1, 2.2, 1.7), at(0, F + 1.9, 0), robeWhite, Enum.Material.Fabric)
	local sash = add(model, root, Vector3.new(2.16, 0.36, 1.76), at(0, F + 2.9, 0), team, Enum.Material.Fabric)
	sash.Name = "TeamColor"
	add(model, root, Vector3.new(1.6, 1.4, 1.1), at(0, F + 3.7, 0), robeBlue, Enum.Material.Fabric)
	add(model, root, Vector3.new(1.8, 0.36, 1.3), at(0, F + 4.45, 0), robeWhite, Enum.Material.Fabric)
	add(model, root, Vector3.new(2.0, 3.6, 0.2), at(0, F + 2.6, 0.9) * CFrame.Angles(-0.12, 0, 0), robeDeep, Enum.Material.Fabric) -- cape
	add(model, root, Vector3.new(0.4, 0.4, 0.06), at(0, F + 3.75, -0.58) * CFrame.Angles(0, 0, math.rad(45)), robeWhite, Enum.Material.Ice) -- snowflake brooch
	-- Bell sleeves and pale hands.
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(0.55, 1.6, 0.6), at(side * 0.98, F + 3.55, -0.1) * CFrame.Angles(0, 0, side * 0.25), robeBlue, Enum.Material.Fabric)
		ball(model, root, 0.42, at(side * 1.18, F + 2.75, -0.2), skinTone)
	end
	-- Head, glowing ice eyes, long white hair and a crystal crown.
	ball(model, root, 1.12, at(0, F + 5.05, 0), skinTone)
	for _, x in ipairs({ -0.2, 0.2 }) do
		ball(model, root, 0.17, at(x, F + 5.12, -0.5), glow, Enum.Material.Neon)
	end
	add(model, root, Vector3.new(1.16, 1.9, 0.5), at(0, F + 4.45, 0.4), robeWhite, Enum.Material.Fabric) -- hair down the back
	add(model, root, Vector3.new(1.2, 0.42, 1.2), at(0, F + 5.5, 0.05), robeWhite, Enum.Material.Fabric) -- hair on top
	for _, x in ipairs({ -0.55, 0.55 }) do
		add(model, root, Vector3.new(0.3, 1.25, 0.34), at(x, F + 4.55, -0.08), robeWhite, Enum.Material.Fabric) -- side locks
	end
	add(model, root, Vector3.new(1.24, 0.2, 1.24), at(0, F + 5.78, 0.05), ice, Enum.Material.Glass)
	for k, x in ipairs({ -0.4, 0, 0.4 }) do
		local tall = (k == 2) and 0.9 or 0.6
		local crystal = add(model, root, Vector3.new(0.24, tall, 0.24), at(x, F + 5.88 + tall / 2, -0.45) * CFrame.Angles(0, math.rad(45), x * -0.4), ice, Enum.Material.Ice)
		crystal.Transparency = 0.15
	end
	-- Snowflake staff: shaft, three crossed neon bars and a glowing tip.
	add(model, root, Vector3.new(0.2, 5.6, 0.2), at(1.5, F + 2.8, -0.35), Color3.fromRGB(200, 215, 240), Enum.Material.Metal)
	for k = 0, 2 do
		add(model, root, Vector3.new(0.14, 1.3, 0.14), at(1.5, F + 5.9, -0.35) * CFrame.Angles(0, 0, k * math.pi / 3), ice, Enum.Material.Ice)
	end
	local tip = ball(model, root, 0.45, at(1.5, F + 5.9, -0.35), glow, Enum.Material.Neon)
	tip.Name = "StaffTip"
	local light = Instance.new("PointLight")
	light.Color = glow
	light.Range = 6
	light.Brightness = 1
	light.Parent = tip
	-- Frosty mist at her feet (culled like other unit FX).
	local mist = footSparkles(root, F - 0.2, "FrostMist", Color3.fromRGB(215, 240, 255), 4, 1.1)
	mist.Texture = Config.Textures.Smoke
	mist.LightEmission = 0.3
	mist.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.6), NumberSequenceKeypoint.new(1, 1) })
	mist.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.8), NumberSequenceKeypoint.new(1, 1.8) })
	model:SetAttribute("Height", 6.7)
	model:SetAttribute("StaffTipY", F + 5.9)
end

-- FROST GIANT (boss, 30 parts): a 16-stud ice golem with glowing eyes, an
-- icicle crown and crystal spikes. It attacks every army.
Builders.FrostGiant = function(model, root, F, _team)
	local ice = Color3.fromRGB(150, 210, 250)
	local deep = Color3.fromRGB(80, 150, 220)
	local snow = Color3.fromRGB(240, 248, 255)
	local glow = Color3.fromRGB(120, 240, 255)
	for _, side in ipairs({ -1, 1 }) do
		add(model, root, Vector3.new(2.4, 4.6, 2.4), at(side * 1.5, F + 2.3, 0), ice, Enum.Material.Glacier)
		add(model, root, Vector3.new(2.8, 1, 3.2), at(side * 1.5, F + 0.5, -0.2), snow, Enum.Material.Snow)
	end
	add(model, root, Vector3.new(5.6, 1.6, 3.6), at(0, F + 5.2, 0), deep, Enum.Material.Ice)
	add(model, root, Vector3.new(7, 6, 4.2), at(0, F + 9, 0), ice, Enum.Material.Glacier)
	add(model, root, Vector3.new(4, 3, 0.4), at(0, F + 9.5, -2.15), snow, Enum.Material.Snow) -- frosty chest
	for _, side in ipairs({ -1, 1 }) do
		local shoulder = add(model, root, Vector3.new(3.4, 3, 3.4), at(side * 4.2, F + 11.4, 0), snow, Enum.Material.Snow)
		shoulder.Shape = Enum.PartType.Ball
		add(model, root, Vector3.new(2, 6, 2), at(side * 4.6, F + 7.6, -0.4) * CFrame.Angles(0.2, 0, side * 0.12), ice, Enum.Material.Glacier)
		local fist = add(model, root, Vector3.new(3.2, 3.2, 3.2), at(side * 5, F + 4.4, -1.2), snow, Enum.Material.Snow)
		fist.Shape = Enum.PartType.Ball
		add(model, root, Vector3.new(0.8, 2.6, 0.8), at(side * 4.2, F + 13.6, 0.4) * CFrame.Angles(0, math.rad(45), side * -0.4), glow, Enum.Material.Ice) -- shoulder crystal
	end
	add(model, root, Vector3.new(3.6, 3, 3.2), at(0, F + 13.5, -0.2), ice, Enum.Material.Glacier) -- head
	for _, x in ipairs({ -0.7, 0.7 }) do
		ball(model, root, 0.6, at(x, F + 13.8, -1.85), glow, Enum.Material.Neon)
	end
	for k = -1, 1 do
		add(model, root, Vector3.new(0.4, 1.4, 0.4), at(k * 0.7, F + 11.6, -1.7) * CFrame.Angles(0, 0, k * 0.15), snow, Enum.Material.Ice) -- icicle beard
	end
	for k = -2, 2 do
		local tall = (k == 0) and 2.4 or 1.6
		add(model, root, Vector3.new(0.5, tall, 0.5), at(k * 0.75, F + 15 + tall / 2, -0.2) * CFrame.Angles(0, math.rad(45), k * -0.15), glow, Enum.Material.Ice) -- icicle crown
	end
	for k = 0, 2 do
		add(model, root, Vector3.new(0.9, 2.8 - k * 0.4, 0.9), at(0, F + 10.6 - k * 2, 2.3) * CFrame.Angles(-0.5, math.rad(45), 0), glow, Enum.Material.Ice) -- back spikes
	end
	local mist = footSparkles(root, F, "FrostMist", Color3.fromRGB(215, 240, 255), 6, 2.5)
	mist.Texture = Config.Textures.Smoke
	mist.LightEmission = 0.3
	model:SetAttribute("Height", 17.5)
	model:SetAttribute("BossBar", true)
end

--------------------------------------------------------------------------
-- Shared extras: health bar + march trail
--------------------------------------------------------------------------
-- topY = height of the unit's head relative to the root center.
local function addHealthBar(model: Model, root: BasePart, team: Color3, topY: number)
	local gui = Instance.new("BillboardGui")
	gui.Name = "HealthGui"
	gui.Size = UDim2.new(3, 0, 0.45, 0)
	gui.StudsOffset = Vector3.new(0, topY + 0.8, 0)
	gui.MaxDistance = 90
	if model:GetAttribute("BossBar") then
		-- Bosses: a big bar with a name, visible across the map.
		gui.Size = UDim2.new(12, 0, 1.4, 0)
		gui.MaxDistance = 400
		gui.AlwaysOnTop = true
		local name = Instance.new("TextLabel")
		name.BackgroundTransparency = 1
		name.Size = UDim2.new(1, 0, 1.2, 0)
		name.Position = UDim2.fromScale(0, -1.25)
		name.Text = "🧊 FROST GIANT 🧊"
		name.TextScaled = true
		name.Font = Enum.Font.LuckiestGuy
		name.TextColor3 = Color3.fromRGB(200, 240, 255)
		name.TextStrokeTransparency = 0
		name.Parent = gui
	end
	gui.LightInfluence = 0
	-- Only the boss bar shows through walls; normal bars stay behind scenery.
	gui.AlwaysOnTop = model:GetAttribute("BossBar") == true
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
-- skin: optional cosmetic skin name ("Frost" for the Frost Krampus pass,
-- "RoyalGuard" for the golden Nutcracker cosmetic).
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
