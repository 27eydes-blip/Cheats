--[[
	MapBuilder  (ModuleScript)
	Location: ServerScriptService > Server > MapBuilder

	Builds the whole map from code into Workspace > Map (so the place file
	can stay empty). Simple and chunky on purpose: under Config.Budget.MapParts.

		Map
		  Ground, Belt (conveyor through the middle), BeltStart, BeltEnd
		  Bases > Base1..Base8   (4 on each side of the belt)
		      Floor, Walls, Door, Lasers, Dome, LockPad, Sign, Spawn,
		      Slots > Slot1..16, Nests > Nest1..3, Creatures (models at runtime)
		  EggShop, Leaderboard, LobbySpawn
		  Decor (trees, string lights, snow piles, mountains)
		  Secrets > SecretSpots (hidden present spots), Cave (opens at night)

	If Workspace already has a "Map" model (you built your own), it is used
	as it is, and anything missing is reported in the Output.
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local MapBuilder = {}

local SNOW = Color3.fromRGB(240, 245, 252)
local SNOW_SHADE = Color3.fromRGB(214, 226, 240)
local ICE = Color3.fromRGB(160, 215, 250)
local RED = Color3.fromRGB(214, 48, 49)
local WHITE = Color3.fromRGB(255, 255, 255)
local GREEN = Color3.fromRGB(36, 128, 70)
local DARK_GREEN = Color3.fromRGB(24, 96, 56)
local WOOD = Color3.fromRGB(120, 78, 46)
local GOLD = Color3.fromRGB(255, 205, 60)
local BELT = Color3.fromRGB(52, 56, 70)
local ROCK = Color3.fromRGB(150, 164, 186)

local LIGHT_COLORS = { RED, GOLD, Color3.fromRGB(80, 200, 120), Color3.fromRGB(90, 160, 255) }

-- Hidden spots for the golden present (x, z). Behind bases, behind trees,
-- behind the shop: places you only find by exploring.
local SECRET_SPOTS = {
	{ -92, 96 }, { -22, 104 }, { 70, 100 }, { 108, 60 },
	{ -108, -64 }, { -40, -104 }, { 30, -106 }, { -128, 6 },
	{ 132, -18 }, { 96, -98 },
}
MapBuilder.CavePosition = Vector3.new(128, 0, 118) -- far corner, behind the tree line

--------------------------------------------------------------------------
-- Part helpers
--------------------------------------------------------------------------
local function part(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3, material: Enum.Material?, props: { [string]: any }?): Part
	local p = Instance.new("Part")
	p.Name = name
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.SmoothPlastic
	p.Anchored = true
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.CastShadow = false
	if props then
		local writable: any = p
		for key, value in pairs(props) do
			writable[key] = value
		end
	end
	p.Parent = parent
	return p
end

local NO_TOUCH = { CanCollide = false, CanTouch = false, CanQuery = false }

-- Upright cylinder (Roblox cylinders lie along X).
local function cylinder(parent: Instance, name: string, diameter: number, height: number, position: Vector3, color: Color3, material: Enum.Material?, props: { [string]: any }?): Part
	local p = part(parent, name, Vector3.new(height, diameter, diameter), CFrame.new(position) * CFrame.Angles(0, 0, math.rad(90)), color, material, props)
	p.Shape = Enum.PartType.Cylinder
	return p
end

local function folder(parent: Instance, name: string): Folder
	local f = Instance.new("Folder")
	f.Name = name
	f.Parent = parent
	return f
end

local function model(parent: Instance, name: string): Model
	local m = Instance.new("Model")
	m.Name = name
	m.Parent = parent
	return m
end

local function billboard(parent: Instance, name: string, text: string, size: UDim2, offsetY: number, maxDistance: number): TextLabel
	local gui = Instance.new("BillboardGui")
	gui.Name = name
	gui.Size = size
	gui.StudsOffset = Vector3.new(0, offsetY, 0)
	gui.AlwaysOnTop = false
	gui.MaxDistance = maxDistance
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Text = text
	label.TextScaled = true
	label.Font = Enum.Font.FredokaOne
	label.TextColor3 = WHITE
	label.TextStrokeTransparency = 0.2
	label.RichText = true
	label.Parent = gui
	gui.Parent = parent
	return label
end
MapBuilder.Billboard = billboard

local function prompt(parent: Instance, name: string, action: string, object: string, hold: number, distance: number): ProximityPrompt
	local p = Instance.new("ProximityPrompt")
	p.Name = name
	p.ActionText = action
	p.ObjectText = object
	p.HoldDuration = hold
	p.MaxActivationDistance = distance
	p.RequiresLineOfSight = false
	p.KeyboardKeyCode = Enum.KeyCode.E
	p.Parent = parent
	return p
end
MapBuilder.Prompt = prompt

-- Chunky pine: trunk + three stacked discs + a snow cap (5 parts).
local function tree(parent: Instance, x: number, z: number, scale: number, snowy: boolean)
	local m = model(parent, "Tree")
	cylinder(m, "Trunk", 1.6 * scale, 3 * scale, Vector3.new(x, 1.5 * scale, z), WOOD)
	local y = 3 * scale
	for tier = 1, 3 do
		local diameter = (9 - tier * 2.2) * scale
		local height = 3.4 * scale
		cylinder(m, "Tier" .. tier, diameter, height, Vector3.new(x, y + height / 2, z), tier % 2 == 0 and DARK_GREEN or GREEN, nil, NO_TOUCH)
		y += height * 0.8
	end
	if snowy then
		local cap = cylinder(m, "SnowCap", 2.6 * scale, 1.2 * scale, Vector3.new(x, y + 0.9 * scale, z), SNOW, nil, NO_TOUCH)
		CollectionService:AddTag(cap, "Detail")
	end
end

--------------------------------------------------------------------------
-- Bases
--------------------------------------------------------------------------
-- World CFrame of base `index` (1..8). Local -Z points at the belt.
function MapBuilder.BaseCFrame(index: number): CFrame
	local base = Config.Base
	local perSide = base.Count / 2
	local column = (index - 1) % perSide
	local x = (column - (perSide - 1) / 2) * base.SpacingX
	if index <= perSide then
		return CFrame.new(x, 0, base.OffsetZ)
	end
	return CFrame.new(x, 0, -base.OffsetZ) * CFrame.Angles(0, math.rad(180), 0)
end

local function buildBase(parent: Instance, index: number): Model
	local base = Config.Base
	local skin = Config.Skins.Default
	local cf = MapBuilder.BaseCFrame(index)
	local m = model(parent, "Base" .. index)
	m:SetAttribute("Index", index)
	m:SetAttribute("OwnerId", 0)
	m:SetAttribute("OwnerName", "")
	m:SetAttribute("LockedUntil", 0)
	local w, d = base.Width, base.Depth

	local floor = part(m, "Floor", Vector3.new(w, 1, d), cf * CFrame.new(0, 0.5, 0), skin.Floor, Enum.Material.SmoothPlastic)
	m.PrimaryPart = floor
	CollectionService:AddTag(floor, "SkinFloor")

	local walls = folder(m, "Walls")
	local back = part(walls, "Back", Vector3.new(w, 12, 1.5), cf * CFrame.new(0, 7, d / 2 - 0.75), skin.Wall)
	local left = part(walls, "Left", Vector3.new(1.5, 7, d), cf * CFrame.new(-w / 2 + 0.75, 4.5, 0), skin.Wall)
	local right = part(walls, "Right", Vector3.new(1.5, 7, d), cf * CFrame.new(w / 2 - 0.75, 4.5, 0), skin.Wall)
	for _, wall in ipairs({ back, left, right }) do
		CollectionService:AddTag(wall, "SkinWall")
	end
	-- Snowy roof edge + front posts and beam (the "vault" frame).
	local trim = part(walls, "BackTrim", Vector3.new(w + 1, 1.2, 2.5), cf * CFrame.new(0, 13.4, d / 2 - 0.75), skin.Trim, Enum.Material.Snow, NO_TOUCH)
	local postL = part(walls, "PostL", Vector3.new(2, 11, 2), cf * CFrame.new(-w / 2 + 1, 6.5, -d / 2 + 1), skin.Trim)
	local postR = part(walls, "PostR", Vector3.new(2, 11, 2), cf * CFrame.new(w / 2 - 1, 6.5, -d / 2 + 1), skin.Trim)
	local beam = part(walls, "Beam", Vector3.new(w, 1.6, 2), cf * CFrame.new(0, 12.8, -d / 2 + 1), skin.Trim, nil, NO_TOUCH)
	for _, t in ipairs({ trim, postL, postR, beam }) do
		CollectionService:AddTag(t, "SkinTrim")
	end

	-- Vault door: a slab that grows with the Door upgrade (hidden at level 0).
	local door = part(m, "Door", Vector3.new(10, 10, 1), cf * CFrame.new(-w / 2 + 7, 6, -d / 2 + 1), Color3.fromRGB(110, 120, 140), Enum.Material.Metal, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })
	door:SetAttribute("Level", 0)

	-- Candy-cane lasers across the entrance (one per Lasers level).
	local lasers = folder(m, "Lasers")
	for level = 1, GameMath.MaxLevel("Lasers") do
		local laser = part(lasers, "Laser" .. level, Vector3.new(w - 4, 0.35, 0.35), cf * CFrame.new(0, 1.5 + level * 2.2, -d / 2 + 1), level % 2 == 0 and WHITE or RED, Enum.Material.Neon, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })
		laser:SetAttribute("Level", level)
	end

	-- Lock dome (shown while the base is locked).
	local dome = part(m, "Dome", Vector3.new(w + 2, 16, d + 2), cf * CFrame.new(0, 8.5, 0), Color3.fromRGB(120, 200, 255), Enum.Material.ForceField, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })
	dome:SetAttribute("Shown", false)

	-- Lock pad by the entrance.
	local pad = cylinder(m, "LockPad", 5, 0.5, (cf * CFrame.new(w / 2 - 5, 1.25, -d / 2 + 4)).Position, GOLD, Enum.Material.Neon)
	prompt(pad, "LockPrompt", "Lock base", "🔒 60 seconds", 0, 10)
	billboard(pad, "PadLabel", "🔒 LOCK", UDim2.fromOffset(110, 36), 3, 60)

	-- Sign over the entrance.
	local sign = part(m, "Sign", Vector3.new(16, 4, 0.6), cf * CFrame.new(0, 15.6, -d / 2 + 1), Color3.fromRGB(60, 40, 30), Enum.Material.Wood, NO_TOUCH)
	billboard(sign, "SignGui", "Empty base", UDim2.fromOffset(260, 70), 0, 220)

	part(m, "Spawn", Vector3.new(6, 1, 6), cf * CFrame.new(0, 1, -d / 2 + 9), WHITE, nil, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })

	-- Creature pedestals (all 16 exist; the locked ones are hidden).
	local slots = folder(m, "Slots")
	for slot = 1, GameMath.MaxSlots() do
		local x, z = GameMath.SlotOffset(slot)
		local pedestal = cylinder(slots, "Slot" .. slot, 5, 0.6, (cf * CFrame.new(x, 1.3, z)).Position, slot <= base.StartSlots and Color3.fromRGB(190, 215, 240) or SNOW_SHADE, nil, { Transparency = slot <= base.StartSlots and 0 or 1, CanCollide = false })
		pedestal:SetAttribute("Slot", slot)
	end

	-- Nursery nests along the left wall.
	local nests = folder(m, "Nests")
	for nest = 1, GameMath.NestCount(99) do
		local x, z = GameMath.NestOffset(nest)
		local bowl = cylinder(nests, "Nest" .. nest, 4.5, 1, (cf * CFrame.new(x, 1.5, z)).Position, Color3.fromRGB(170, 120, 70), Enum.Material.Wood, { Transparency = nest <= base.StartNests and 0 or 1, CanCollide = false })
		bowl:SetAttribute("Nest", nest)
		local nestPrompt = prompt(bowl, "NestPrompt", "Plant an egg", "🪺 Nest " .. nest, 0, 9)
		nestPrompt.Enabled = nest <= base.StartNests
		billboard(bowl, "NestGui", "", UDim2.fromOffset(130, 44), 4.5, 70)
	end

	folder(m, "Creatures")
	return m
end

--------------------------------------------------------------------------
-- The rest of the map
--------------------------------------------------------------------------
local function buildBelt(map: Instance)
	local belt = Config.Belt
	local half = belt.Length / 2
	local m = model(map, "Belt")
	part(m, "Track", Vector3.new(belt.Length, 1.6, 8), CFrame.new(0, 0.8, 0), BELT, Enum.Material.DiamondPlate)
	-- Candy-cane rails: alternating red / white blocks (16 per side).
	for side = -1, 1, 2 do
		for i = 0, 15 do
			part(m, "Rail", Vector3.new(belt.Length / 16, 0.8, 0.8), CFrame.new(-half + (i + 0.5) * belt.Length / 16, 2, side * 4.2), i % 2 == 0 and RED or WHITE, nil, NO_TOUCH)
		end
	end
	-- Santa's workshop tunnel at the start, a chimney chute at the end.
	local start = model(map, "BeltStart")
	part(start, "Hut", Vector3.new(16, 14, 16), CFrame.new(-half - 8, 7, 0), RED)
	part(start, "Roof", Vector3.new(19, 3, 19), CFrame.new(-half - 8, 15.5, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
	part(start, "Mouth", Vector3.new(1, 7, 9), CFrame.new(-half - 0.4, 5, 0), Color3.fromRGB(25, 25, 32), nil, NO_TOUCH)
	billboard(part(start, "Title", Vector3.new(1, 1, 1), CFrame.new(-half - 8, 19, 0), WHITE, nil, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false }), "TitleGui", "🎅 SANTA'S CONVEYOR", UDim2.fromOffset(320, 60), 0, 260)
	local finish = model(map, "BeltEnd")
	part(finish, "Chute", Vector3.new(12, 10, 12), CFrame.new(half + 6, 5, 0), Color3.fromRGB(150, 70, 60), Enum.Material.Brick)
	part(finish, "ChuteSnow", Vector3.new(14, 1.5, 14), CFrame.new(half + 6, 10.7, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
	part(finish, "Mouth", Vector3.new(1, 7, 9), CFrame.new(half + 0.4, 5, 0), Color3.fromRGB(25, 25, 32), nil, NO_TOUCH)
	m:SetAttribute("StartX", -half)
	m:SetAttribute("Length", belt.Length)
end

local function buildEggShop(map: Instance)
	local m = model(map, "EggShop")
	local origin = CFrame.new(-112, 0, 30) * CFrame.Angles(0, math.rad(-90), 0) -- faces the map
	part(m, "Counter", Vector3.new(14, 4, 5), origin * CFrame.new(0, 2, 0), WOOD, Enum.Material.Wood)
	part(m, "PostL", Vector3.new(1, 10, 1), origin * CFrame.new(-6.5, 5, 2), WHITE)
	part(m, "PostR", Vector3.new(1, 10, 1), origin * CFrame.new(6.5, 5, 2), WHITE)
	part(m, "Awning", Vector3.new(16, 1, 8), origin * CFrame.new(0, 10.5, 1) * CFrame.Angles(math.rad(-8), 0, 0), RED, nil, NO_TOUCH)
	part(m, "AwningSnow", Vector3.new(16.5, 0.8, 8.5), origin * CFrame.new(0, 11.4, 1) * CFrame.Angles(math.rad(-8), 0, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
	local sign = part(m, "Sign", Vector3.new(1, 1, 1), origin * CFrame.new(0, 14, 0), WHITE, nil, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })
	billboard(sign, "ShopGui", "🥚 EGG SHOP", UDim2.fromOffset(280, 80), 0, 240)
	local stand = cylinder(m, "ShopPad", 7, 0.4, (origin * CFrame.new(0, 0.6, -7)).Position, GOLD, Enum.Material.Neon)
	prompt(stand, "ShopPrompt", "Open the egg shop", "🥚 Restocks every 5 minutes", 0, 12)
end

local function buildLeaderboard(map: Instance)
	local m = model(map, "Leaderboard")
	local origin = CFrame.new(112, 0, 30) * CFrame.Angles(0, math.rad(90), 0) -- faces the map
	part(m, "PostL", Vector3.new(1.5, 16, 1.5), origin * CFrame.new(-8, 8, 0), WOOD, Enum.Material.Wood)
	part(m, "PostR", Vector3.new(1.5, 16, 1.5), origin * CFrame.new(8, 8, 0), WOOD, Enum.Material.Wood)
	local board = part(m, "Board", Vector3.new(18, 12, 1), origin * CFrame.new(0, 10, 0), Color3.fromRGB(40, 44, 70))
	part(m, "Snow", Vector3.new(19, 1, 2), origin * CFrame.new(0, 16.4, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
	local gui = Instance.new("SurfaceGui")
	gui.Name = "BoardGui"
	gui.Face = Enum.NormalId.Front
	gui.CanvasSize = Vector2.new(540, 360)
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextColor3 = WHITE
	label.Font = Enum.Font.FredokaOne
	label.TextSize = 30
	label.TextWrapped = true
	label.RichText = true
	label.TextYAlignment = Enum.TextYAlignment.Top
	label.Text = "🏆 RICHEST BASES\n(loading...)"
	label.Parent = gui
	gui.Parent = board
end

local function buildDecor(map: Instance)
	local decor = folder(map, "Decor")
	local rng = GameMath.Rng(2024)

	-- String lights along both sides of the belt (poles + bulbs).
	local lights = folder(decor, "Lights")
	local lightCount = 0
	for side = -1, 1, 2 do
		for i = 0, 5 do
			local x = -75 + i * 30
			cylinder(lights, "Pole", 0.7, 9, Vector3.new(x, 4.5, side * 12), i % 2 == 0 and RED or WHITE)
			local bulb = part(lights, "Bulb", Vector3.new(1.4, 1.4, 1.4), CFrame.new(x, 9.6, side * 12), LIGHT_COLORS[(i + (side > 0 and 0 or 2)) % #LIGHT_COLORS + 1], Enum.Material.Neon, NO_TOUCH)
			bulb.Shape = Enum.PartType.Ball
			CollectionService:AddTag(bulb, "TwinkleLight")
			if i % 2 == 0 then
				local light = Instance.new("PointLight")
				light.Color = bulb.Color
				light.Range = 22
				light.Brightness = 1.2
				light.Parent = bulb
				lightCount += 1
			end
		end
	end

	-- Trees in a ring around the play area, thick enough to hide secrets.
	local trees = folder(decor, "Trees")
	local spots = {}
	for i = 1, 46 do
		local angle = (i / 46) * math.pi * 2
		local radiusX = 150 + rng() * 26
		local radiusZ = 118 + rng() * 22
		table.insert(spots, { math.cos(angle) * radiusX, math.sin(angle) * radiusZ, 1.5 + rng() * 1.3 })
	end
	-- A few inside the ring, between the bases and the edge.
	for _, extra in ipairs({ { -120, 70 }, { -128, -40 }, { 124, -60 }, { 100, 96 }, { -60, 108 }, { 44, 110 }, { -70, -110 }, { 60, -112 }, { 136, 20 }, { -136, 20 } }) do
		table.insert(spots, { extra[1], extra[2], 1.3 + rng() * 0.8 })
	end
	for _, spot in ipairs(spots) do
		-- Keep the cave mouth clear.
		local dx, dz = spot[1] - MapBuilder.CavePosition.X, spot[2] - MapBuilder.CavePosition.Z
		if dx * dx + dz * dz > 26 * 26 then
			tree(trees, spot[1], spot[2], spot[3], rng() < 0.7)
		end
	end

	-- Snow piles (detail: hidden on Low graphics).
	local piles = folder(decor, "SnowPiles")
	for _ = 1, 22 do
		local x, z = (rng() - 0.5) * 280, (rng() - 0.5) * 220
		if math.abs(z) > 14 and not (math.abs(z) > 36 and math.abs(z) < 82 and math.abs(x) < 92) then
			local pile = part(piles, "SnowPile", Vector3.new(6 + rng() * 6, 2.4, 6 + rng() * 6), CFrame.new(x, 0.6, z), SNOW_SHADE, Enum.Material.Snow, NO_TOUCH)
			local mesh = Instance.new("SpecialMesh") -- a Ball part can't be squashed; a sphere mesh can
			mesh.MeshType = Enum.MeshType.Sphere
			mesh.Parent = pile
			CollectionService:AddTag(pile, "Detail")
		end
	end

	-- Mountains: a low-poly wall around the map.
	local mountains = folder(decor, "Mountains")
	for i = 1, 20 do
		local angle = (i / 20) * math.pi * 2
		local x, z = math.cos(angle) * 215, math.sin(angle) * 175
		local height = 50 + rng() * 45
		local m = part(mountains, "Mountain", Vector3.new(74, height, 74), CFrame.new(x, height / 2 - 6, z) * CFrame.Angles(0, rng() * math.pi, 0), ROCK, Enum.Material.Slate)
		local cap = part(mountains, "Peak", Vector3.new(52, 14, 52), m.CFrame * CFrame.new(0, height / 2 + 4, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
		cap.Name = "Peak"
	end
	return lightCount
end

local function buildSecrets(map: Instance)
	local secrets = folder(map, "Secrets")
	local spots = folder(secrets, "SecretSpots")
	for index, spot in ipairs(SECRET_SPOTS) do
		local marker = part(spots, "Spot" .. index, Vector3.new(1, 1, 1), CFrame.new(spot[1], 2.5, spot[2]), WHITE, nil, { Transparency = 1, CanCollide = false, CanTouch = false, CanQuery = false })
		marker:SetAttribute("Index", index)
	end

	-- Hidden ice cave: a rock shell with an ice wall that melts at night.
	local cave = model(secrets, "Cave")
	local origin = CFrame.new(MapBuilder.CavePosition) * CFrame.Angles(0, math.rad(40), 0) -- the mouth faces the map
	part(cave, "Floor", Vector3.new(26, 1, 26), origin * CFrame.new(0, 0.3, 0), ICE, Enum.Material.Ice)
	part(cave, "Back", Vector3.new(30, 20, 4), origin * CFrame.new(0, 10, 14), ROCK, Enum.Material.Slate)
	part(cave, "Left", Vector3.new(4, 20, 30), origin * CFrame.new(-14, 10, 0), ROCK, Enum.Material.Slate)
	part(cave, "Right", Vector3.new(4, 20, 30), origin * CFrame.new(14, 10, 0), ROCK, Enum.Material.Slate)
	part(cave, "Roof", Vector3.new(32, 4, 32), origin * CFrame.new(0, 21, 0), ROCK, Enum.Material.Slate)
	part(cave, "RoofSnow", Vector3.new(34, 2, 34), origin * CFrame.new(0, 24, 0), SNOW, Enum.Material.Snow, NO_TOUCH)
	local door = part(cave, "IceWall", Vector3.new(24, 19, 3), origin * CFrame.new(0, 9.8, -13.5), ICE, Enum.Material.Ice, { Transparency = 0.15 })
	door:SetAttribute("Open", false)
	local nest = cylinder(cave, "AncientNest", 8, 1.6, (origin * CFrame.new(0, 1.6, 5)).Position, Color3.fromRGB(110, 230, 215), Enum.Material.Neon)
	local glow = Instance.new("PointLight")
	glow.Color = nest.Color
	glow.Range = 30
	glow.Brightness = 2
	glow.Parent = nest
	prompt(nest, "CavePrompt", "Search the ancient nest", "🌌 ???", 1, 12)
	billboard(nest, "CaveGui", "🌌 Ancient Nest", UDim2.fromOffset(200, 46), 5, 60)
	-- Icicles (detail).
	for i = -2, 2 do
		local icicle = part(cave, "Icicle", Vector3.new(1.2, 5, 1.2), origin * CFrame.new(i * 4.5, 16.5, -4 + (i % 2) * 6), ICE, Enum.Material.Ice, NO_TOUCH)
		CollectionService:AddTag(icicle, "Detail")
	end
end

--------------------------------------------------------------------------
-- Build
--------------------------------------------------------------------------
-- Names every other system looks for.
MapBuilder.Required = { "Ground", "Belt", "Bases", "EggShop", "Leaderboard", "LobbySpawn", "Secrets" }
MapBuilder.RequiredInBase = { "Floor", "Walls", "Door", "Lasers", "Dome", "LockPad", "Sign", "Spawn", "Slots", "Nests", "Creatures" }

function MapBuilder:Build(): Model
	local existing = Workspace:FindFirstChild("Map")
	if existing then
		-- A hand-built map: use it, but say what is missing.
		for _, name in ipairs(MapBuilder.Required) do
			if not existing:FindFirstChild(name) then
				warn("[SAS] MapBuilder (Server/MapBuilder.luau): your Workspace.Map has no '" .. name .. "'. Delete Workspace.Map to use the generated map.")
			end
		end
		self.Map = existing
		return existing :: Model
	end

	local map = Instance.new("Model")
	map.Name = "Map"

	part(map, "Ground", Vector3.new(520, 4, 440), CFrame.new(0, -2, 0), SNOW, Enum.Material.Snow)
	-- Packed-snow paths from the belt to each side's bases.
	part(map, "PathNorth", Vector3.new(190, 0.2, 24), CFrame.new(0, 0.1, 24), SNOW_SHADE, Enum.Material.Snow, NO_TOUCH)
	part(map, "PathSouth", Vector3.new(190, 0.2, 24), CFrame.new(0, 0.1, -24), SNOW_SHADE, Enum.Material.Snow, NO_TOUCH)

	buildBelt(map)

	local bases = folder(map, "Bases")
	for index = 1, Config.Base.Count do
		buildBase(bases, index)
	end

	buildEggShop(map)
	buildLeaderboard(map)

	local spawn = Instance.new("SpawnLocation")
	spawn.Name = "LobbySpawn"
	spawn.Size = Vector3.new(12, 1, 12)
	spawn.CFrame = CFrame.new(0, 0.5, 22)
	spawn.Anchored = true
	spawn.Color = RED
	spawn.Material = Enum.Material.SmoothPlastic
	spawn.TopSurface = Enum.SurfaceType.Smooth
	spawn.Neutral = true
	spawn.Duration = 0
	spawn.Parent = map

	local lightCount = buildDecor(map)
	buildSecrets(map)
	map:SetAttribute("PointLights", lightCount)

	map.Parent = Workspace
	self.Map = map
	return map
end

function MapBuilder:Init(_services)
	self:Build()
end

function MapBuilder:GetMap(): Model?
	return self.Map
end

function MapBuilder:GetBaseModel(index: number): Model?
	local map = self.Map
	local bases = map and map:FindFirstChild("Bases")
	return bases and bases:FindFirstChild("Base" .. index) :: Model?
end

function MapBuilder:GetSecretSpots(): { BasePart }
	local map = self.Map
	local secrets = map and map:FindFirstChild("Secrets")
	local spots = secrets and secrets:FindFirstChild("SecretSpots")
	local list = {}
	if spots then
		for _, child in ipairs(spots:GetChildren()) do
			if child:IsA("BasePart") then
				table.insert(list, child)
			end
		end
	end
	return list
end

return MapBuilder
