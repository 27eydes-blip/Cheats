--[[
	MapBuilder  (ModuleScript)
	Location: ServerScriptService > Server > MapBuilder

	Builds the whole snowy low-poly map from code (no place file needed):

		Workspace.Map
		  Ground, Mountains, Belt (+ PresentFactory, SnowChute)
		  Bases.Base1..Base8   (Floor, Walls, Entrance, VaultDoor, Lasers,
		                        Slots.Slot1..20, Pots.Pot1..4, Sign, LockDome,
		                        Beacon, Spawn)
		  Decor (pines, lamp posts, presents, giant snowman)
		  Secrets.GoldenPresent (top of the Giant Tree, hidden ice steps)
		  Secrets.HiddenCave    (behind the frozen waterfall past the belt end)
		  GlobalBoard           (richest bases leaderboard)
		  KrampusLair           (where the night Krampus spawns)

	Positions come from GameMath's layout functions so the server rules and
	the map always agree. Part count is checked against Config.Map.Budget by
	tools/run_sim.py map. Decorative bits are tagged "Detail" so Low graphics
	can hide them.

	SWAP IN REAL ART: replace any part after Build() (keep the names the
	managers look up: Floor, VaultDoor, Laser*, Slots, Pots, Sign, LockDome,
	Beacon, Spawn, GoldenPresent, HiddenCave, GlobalBoard).
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local MapBuilder = {}

local M = Enum.Material
local BALL = Enum.PartType.Ball
local CYL = Enum.PartType.Cylinder

local function rgb(r, g, b)
	return Color3.fromRGB(r, g, b)
end

local SNOW = rgb(240, 246, 255)
local ICE = rgb(170, 220, 255)
local RED = rgb(225, 45, 55)
local WHITE = rgb(250, 250, 255)
local PINE = rgb(40, 120, 80)
local WOOD = rgb(120, 80, 50)
local GOLD = rgb(255, 200, 60)

-- Base floor colours (bright and readable from far away).
MapBuilder.BaseColors = {
	rgb(255, 120, 130),
	rgb(120, 200, 255),
	rgb(140, 230, 140),
	rgb(255, 210, 110),
	rgb(200, 150, 255),
	rgb(255, 160, 220),
	rgb(130, 240, 220),
	rgb(255, 170, 100),
}

local function part(parent: Instance, name: string, size: Vector3, cf: CFrame, color: Color3, opts: { [string]: any }?): BasePart
	local o = opts or {}
	local p: BasePart
	if o.Wedge then
		p = Instance.new("WedgePart")
	else
		local plain = Instance.new("Part")
		if o.Shape then
			plain.Shape = o.Shape
		end
		p = plain
	end
	p.Name = name
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = o.Material or M.SmoothPlastic
	p.Transparency = o.Transparency or 0
	p.Anchored = true
	p.CanCollide = o.CanCollide ~= false
	p.CastShadow = o.Shadow == true
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	if o.CanCollide == false then
		p.CanQuery = o.CanQuery == true
		p.CanTouch = false
	end
	if o.Detail then
		CollectionService:AddTag(p, "Detail")
	end
	if o.Twinkle then
		CollectionService:AddTag(p, "TwinkleLight")
	end
	p.Parent = parent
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

local function upright(x: number, y: number, z: number): CFrame
	return CFrame.new(x, y, z) * CFrame.Angles(0, 0, math.rad(90))
end

local function light(p: BasePart, color: Color3, range: number, brightness: number?)
	local l = Instance.new("PointLight")
	l.Color = color
	l.Range = range
	l.Brightness = brightness or 1.2
	l.Shadows = false
	l.Parent = p
	return l
end

local function billboard(adornee: BasePart, name: string, text: string, size: UDim2, offset: Vector3, color: Color3?)
	local gui = Instance.new("BillboardGui")
	gui.Name = name
	gui.Size = size
	gui.StudsOffset = offset
	gui.AlwaysOnTop = false
	gui.MaxDistance = 220
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.Text = text
	label.TextScaled = true
	label.Font = Config.UI.Font
	label.TextColor3 = color or WHITE
	label.TextStrokeTransparency = 0.2
	label.Parent = gui
	gui.Parent = adornee
	return gui
end

--------------------------------------------------------------------------
-- Pieces
--------------------------------------------------------------------------
local function pineTree(parent: Instance, x: number, z: number, scale: number)
	local m = model(parent, "Pine")
	part(m, "Trunk", Vector3.new(1.4, 4, 1.4) * scale, CFrame.new(x, 2 * scale, z), WOOD, { Material = M.Wood })
	for i, w in ipairs({ 9, 7, 5 }) do
		local y = (3 + i * 3.2) * scale
		part(m, "Tier", Vector3.new(w, 3.6, w) * scale, CFrame.new(x, y, z) * CFrame.Angles(0, math.rad(45 * i), 0), PINE, {})
		part(m, "Snow", Vector3.new(w * 0.8, 0.8, w * 0.8) * scale, CFrame.new(x, y + 2 * scale, z) * CFrame.Angles(0, math.rad(45 * i), 0), SNOW, { Material = M.Snow, Detail = true })
	end
	return m
end

local function lampPost(parent: Instance, x: number, z: number, withLight: boolean)
	local m = model(parent, "LampPost")
	part(m, "Pole", Vector3.new(0.7, 9, 0.7), CFrame.new(x, 4.5, z), RED, {})
	part(m, "Stripe", Vector3.new(0.75, 1, 0.75), CFrame.new(x, 6, z), WHITE, { Detail = true })
	part(m, "Stripe", Vector3.new(0.75, 1, 0.75), CFrame.new(x, 3, z), WHITE, { Detail = true })
	local bulb = part(m, "Bulb", Vector3.new(1.8, 1.8, 1.8), CFrame.new(x, 9.6, z), rgb(255, 230, 160), { Shape = BALL, Material = M.Neon, CanCollide = false })
	if withLight then
		light(bulb, rgb(255, 210, 150), 24, 1.4)
	end
	return m
end

local function presentPile(parent: Instance, x: number, z: number, seed: number)
	local rng = Random.new(seed)
	local colors = { RED, rgb(40, 170, 90), rgb(60, 120, 230), GOLD, rgb(200, 90, 230) }
	for i = 1, 3 do
		local s = rng:NextNumber(1.6, 3)
		local c = colors[rng:NextInteger(1, #colors)]
		local px, pz = x + rng:NextNumber(-2, 2), z + rng:NextNumber(-2, 2)
		local box = part(parent, "Present", Vector3.new(s, s, s), CFrame.new(px, s / 2 + (i == 3 and 1.6 or 0), pz) * CFrame.Angles(0, rng:NextNumber(0, 3), 0), c, { Detail = i == 3 })
		part(parent, "Ribbon", Vector3.new(s + 0.05, s + 0.05, 0.4), box.CFrame, WHITE, { Detail = true, CanCollide = false })
	end
end

local function buildGround(map: Instance)
	part(map, "Ground", Vector3.new(460, 2, 340), CFrame.new(0, -1, 0), SNOW, { Material = M.Snow })
	local mountains = folder(map, "Mountains")
	local rng = Random.new(42)
	-- A ring of chunky snowy peaks around the edge (big wedges = few parts).
	local ring = 26
	for i = 1, ring do
		local a = (i / ring) * math.pi * 2
		local rx, rz = 250, 190
		local x, z = math.cos(a) * rx, math.sin(a) * rz
		local h = rng:NextNumber(40, 75)
		local w = rng:NextNumber(50, 70)
		local face = CFrame.lookAt(Vector3.new(x, h / 2, z), Vector3.new(0, h / 2, 0))
		-- A wedge's slope runs down toward its -Z face, and `face` looks at the
		-- map centre, so the slope faces the players and the tall side is outside.
		part(mountains, "Peak", Vector3.new(w, h, 60), face, rgb(232, 240, 252), { Wedge = true, Material = M.Snow })
		part(mountains, "Rock", Vector3.new(w * 0.5, h * 0.45, 26), face * CFrame.new(0, -h * 0.27, 14), rgb(120, 130, 150), { Wedge = true, Material = M.Slate, Detail = true })
	end
end

local function buildBelt(map: Instance)
	local belt = model(map, "Belt")
	local L = Config.Map.BeltLength
	local W = Config.Map.BeltWidth
	part(belt, "Track", Vector3.new(L, 1.2, W), CFrame.new(0, 0.6, 0), rgb(60, 60, 80), { Material = M.DiamondPlate })
	-- Candy-cane stripes on the belt (the client scrolls a texture over these on Medium/High).
	local stripes = 24
	for i = 1, stripes do
		local x = -L / 2 + (i - 0.5) * (L / stripes)
		part(belt, "Stripe", Vector3.new(2.4, 0.1, W - 1), CFrame.new(x, 1.25, 0), i % 2 == 0 and RED or WHITE, { Detail = true, CanCollide = false })
	end
	for _, side in ipairs({ -1, 1 }) do
		part(belt, "Rail", Vector3.new(L, 1.4, 0.8), CFrame.new(0, 1.9, side * (W / 2 + 0.4)), RED, {})
		part(belt, "RailCap", Vector3.new(L, 0.3, 0.9), CFrame.new(0, 2.7, side * (W / 2 + 0.4)), WHITE, { Detail = true })
	end
	-- String lights along the rails (Neon twinkle, no real lights).
	for i = 1, 20 do
		local x = -L / 2 + (i - 0.5) * (L / 20)
		local colors = { RED, rgb(60, 230, 120), GOLD, rgb(90, 160, 255) }
		for _, side in ipairs({ -1, 1 }) do
			part(belt, "Bulb", Vector3.new(0.6, 0.6, 0.6), CFrame.new(x, 3.1, side * (W / 2 + 0.4)), colors[(i % 4) + 1], { Shape = BALL, Material = M.Neon, CanCollide = false, Twinkle = true, Detail = true })
		end
	end
	-- Present Factory at the start, Snow Chute at the end.
	local fx = -L / 2 - 8
	local factory = model(map, "PresentFactory")
	part(factory, "Body", Vector3.new(16, 14, 18), CFrame.new(fx, 7, 0), RED, {})
	part(factory, "Roof", Vector3.new(17, 2, 19), CFrame.new(fx, 15, 0), SNOW, { Material = M.Snow })
	part(factory, "Chimney", Vector3.new(3, 7, 3), CFrame.new(fx - 3, 19, 4), rgb(150, 70, 60), { Material = M.Brick })
	part(factory, "Mouth", Vector3.new(1, 6, W), CFrame.new(fx + 8.1, 4, 0), rgb(30, 20, 40), {})
	local sign = part(factory, "Sign", Vector3.new(1, 4, 14), CFrame.new(fx + 8.6, 11, 0), GOLD, { Material = M.Neon, CanCollide = false })
	billboard(sign, "SignGui", "NEW CREATURES!", UDim2.fromScale(16, 3), Vector3.new(0, 4, 0), GOLD)
	local chute = model(map, "SnowChute")
	part(chute, "Funnel", Vector3.new(12, 10, 16), CFrame.new(L / 2 + 6, 5, 0), ICE, { Material = M.Ice })
	part(chute, "Cap", Vector3.new(13, 2, 17), CFrame.new(L / 2 + 6, 11, 0), SNOW, { Material = M.Snow })
end

local function buildBase(parent: Instance, index: number): Model
	local cx, cz, fwd = GameMath.BaseCenter(index)
	local size = Config.Map.BaseSize
	local half = size / 2
	local base = model(parent, "Base" .. index)
	base:SetAttribute("Index", index)
	base:SetAttribute("OwnerId", 0)
	local color = MapBuilder.BaseColors[index] or WHITE
	-- Facing: base-local "forward" (toward the belt) is world +Z * fwd.
	local function w(lx: number, ly: number, lf: number): CFrame
		local x, z = GameMath.BaseToWorld(index, lx, lf)
		return CFrame.new(x, ly, z) * CFrame.Angles(0, fwd > 0 and math.rad(180) or 0, 0)
	end
	local floor = part(base, "Floor", Vector3.new(size, 1, size), CFrame.new(cx, 0.5, cz), color, { Material = M.SmoothPlastic })
	floor:SetAttribute("BaseIndex", index)
	part(base, "FloorTrim", Vector3.new(size + 1, 0.6, size + 1), CFrame.new(cx, 0.3, cz), WHITE, { Detail = true })

	-- Walls: back + sides full, front with an entrance gap.
	local walls = model(base, "Walls")
	local wallH = 4
	local gap = 14
	part(walls, "Back", Vector3.new(size, wallH, 1), w(0, 1 + wallH / 2, -half + 0.5), WHITE, { Material = M.Snow })
	part(walls, "Left", Vector3.new(1, wallH, size), w(-half + 0.5, 1 + wallH / 2, 0), WHITE, { Material = M.Snow })
	part(walls, "Right", Vector3.new(1, wallH, size), w(half - 0.5, 1 + wallH / 2, 0), WHITE, { Material = M.Snow })
	local frontLen = (size - gap) / 2
	part(walls, "FrontL", Vector3.new(frontLen, wallH, 1), w(-half + frontLen / 2, 1 + wallH / 2, half - 0.5), WHITE, { Material = M.Snow })
	part(walls, "FrontR", Vector3.new(frontLen, wallH, 1), w(half - frontLen / 2, 1 + wallH / 2, half - 0.5), WHITE, { Material = M.Snow })

	-- Candy-cane entrance pillars.
	local entrance = model(base, "Entrance")
	for _, side in ipairs({ -1, 1 }) do
		local lx = side * (gap / 2 + 0.8)
		part(entrance, "Pillar", Vector3.new(9, 1.6, 1.6), w(lx, 5.5, half - 0.5) * CFrame.Angles(0, 0, math.rad(90)), RED, { Shape = CYL })
		part(entrance, "Band", Vector3.new(0.8, 1.7, 1.7), w(lx, 7, half - 0.5) * CFrame.Angles(0, 0, math.rad(90)), WHITE, { Shape = CYL, Detail = true })
		part(entrance, "Band", Vector3.new(0.8, 1.7, 1.7), w(lx, 4, half - 0.5) * CFrame.Angles(0, 0, math.rad(90)), WHITE, { Shape = CYL, Detail = true })
		part(entrance, "Hook", Vector3.new(1.6, 2, 1.6), w(lx - side * 0.6, 10.5, half - 0.5), RED, { Shape = BALL })
	end
	-- Vault door: two slabs beside the gap; BaseManager grows them with each level.
	local vault = model(base, "VaultDoor")
	part(vault, "SlabL", Vector3.new(1.4, 6, 1.6), w(-gap / 2 - 2.4, 4, half + 0.6), rgb(150, 160, 180), { Material = M.Metal })
	part(vault, "SlabR", Vector3.new(1.4, 6, 1.6), w(gap / 2 + 2.4, 4, half + 0.6), rgb(150, 160, 180), { Material = M.Metal })
	vault:SetAttribute("Level", 0)
	-- Laser candy-cane fence across the entrance (hidden until fired).
	local lasers = model(base, "Lasers")
	for i = 1, 3 do
		local beam = part(lasers, "Laser" .. i, Vector3.new(gap, 0.25, 0.25), w(0, 1.5 + i * 1.3, half - 0.5), rgb(255, 50, 80), { Material = M.Neon, CanCollide = false, Transparency = 1 })
		beam:SetAttribute("Laser", true)
	end

	-- Creature slots.
	local slots = folder(base, "Slots")
	for s = 1, Config.Base.MaxSlots do
		local lx, lf = GameMath.SlotLocal(s)
		local pad = part(slots, "Slot" .. s, Vector3.new(0.4, 5, 5), w(lx, 1.2, lf) * CFrame.Angles(0, 0, math.rad(90)), WHITE, { Shape = CYL, Material = M.Ice })
		pad:SetAttribute("Slot", s)
	end
	-- Nursery pots along the back wall.
	local pots = folder(base, "Pots")
	for i = 1, Config.Map.PotCount + Config.Monetization.VIPExtraPots do
		local lx, lf = GameMath.PotLocal(i)
		local pot = part(pots, "Pot" .. i, Vector3.new(2.4, 4, 4), w(lx, 2.2, lf) * CFrame.Angles(0, 0, math.rad(90)), rgb(170, 100, 60), { Shape = CYL, Material = M.Wood })
		pot:SetAttribute("Pot", i)
		part(pots, "Soil" .. i, Vector3.new(0.3, 3.4, 3.4), w(lx, 3.45, lf) * CFrame.Angles(0, 0, math.rad(90)), rgb(90, 60, 40), { Shape = CYL, CanCollide = false })
	end

	-- Sign over the back wall: owner name + income.
	local sign = part(base, "Sign", Vector3.new(16, 5, 1), w(0, 8, -half + 0.5), rgb(30, 40, 80), {})
	billboard(sign, "SignGui", "Empty Base", UDim2.fromScale(18, 5), Vector3.new(0, 1, 0), WHITE)
	-- Lock dome (shown while the base is locked) and the richest-base beacon.
	local dome = part(base, "LockDome", Vector3.new(size + 6, 26, size + 6), CFrame.new(cx, 1, cz), rgb(120, 200, 255), { Shape = BALL, Material = M.ForceField, CanCollide = false, Transparency = 1 })
	dome:SetAttribute("Locked", false)
	local beacon = part(base, "Beacon", Vector3.new(3, 120, 3), CFrame.new(cx, 60, cz), GOLD, { Material = M.Neon, CanCollide = false, Transparency = 1 })
	beacon:SetAttribute("On", false)
	-- Spawn point (players respawn here).
	local spawnPart = part(base, "Spawn", Vector3.new(6, 0.2, 6), w(0, 1.1, half - 8), rgb(255, 255, 255), { CanCollide = false, Transparency = 0.6, Material = M.Neon })
	spawnPart:SetAttribute("BaseIndex", index)
	return base
end

local function buildDecor(map: Instance)
	local decor = folder(map, "Decor")
	local rng = Random.new(1225)
	-- Pines along the outer edges (outside the bases).
	local spots = {
		{ -190, -130 }, { -140, -135 }, { -60, -140 }, { 20, -138 }, { 90, -140 }, { 150, -132 }, { 195, -110 },
		{ -195, 120 }, { -130, 138 }, { -50, 140 }, { 30, 136 }, { 110, 140 }, { 170, 128 }, { 200, 90 },
		{ -200, 40 }, { -205, -40 },
	}
	for i, s in ipairs(spots) do
		pineTree(decor, s[1] + rng:NextNumber(-4, 4), s[2] + rng:NextNumber(-4, 4), rng:NextNumber(1.2, 1.9))
		if i % 3 == 0 then
			presentPile(decor, s[1] + 8, s[2] + (s[2] > 0 and -6 or 6), i)
		end
	end
	-- Lamp posts along both sides of the belt (half have real lights: budget).
	local L = Config.Map.BeltLength
	for i = 0, 6 do
		local x = -L / 2 + 10 + i * ((L - 20) / 6)
		lampPost(decor, x, -9.5, i % 2 == 0)
		lampPost(decor, x, 9.5, i % 2 == 1)
	end
	-- A giant decor snowman by the factory (a photo spot).
	local sm = model(decor, "GiantSnowman")
	local gx, gz = -L / 2 - 26, -22
	part(sm, "Bottom", Vector3.new(14, 14, 14), CFrame.new(gx, 6, gz), SNOW, { Shape = BALL, Material = M.Snow })
	part(sm, "Middle", Vector3.new(10, 10, 10), CFrame.new(gx, 15, gz), SNOW, { Shape = BALL, Material = M.Snow })
	part(sm, "Head", Vector3.new(7, 7, 7), CFrame.new(gx, 22, gz), SNOW, { Shape = BALL, Material = M.Snow })
	part(sm, "Nose", Vector3.new(1, 1, 4), CFrame.new(gx, 22, gz + 4.5), rgb(255, 140, 30), {})
	part(sm, "Hat", Vector3.new(6, 6, 6), upright(gx, 27.5, gz), rgb(30, 30, 40), { Shape = CYL })
	part(sm, "Scarf", Vector3.new(1.5, 9, 9), upright(gx, 19, gz), RED, { Shape = CYL })
end

local function buildSecrets(map: Instance)
	local secrets = folder(map, "Secrets")
	-- 1) The Giant Tree with a golden present on the top branch. Hidden,
	-- almost-invisible ice steps spiral up around it.
	local tx, tz = -200, -95
	local tree = model(secrets, "GiantTree")
	part(tree, "Trunk", Vector3.new(5, 20, 5), CFrame.new(tx, 10, tz), WOOD, { Material = M.Wood })
	for i, wdt in ipairs({ 30, 24, 18, 12, 7 }) do
		local y = 10 + i * 7
		part(tree, "Tier", Vector3.new(wdt, 8, wdt), CFrame.new(tx, y, tz) * CFrame.Angles(0, math.rad(30 * i), 0), PINE, {})
		part(tree, "Snow", Vector3.new(wdt * 0.75, 1.4, wdt * 0.75), CFrame.new(tx, y + 4.4, tz) * CFrame.Angles(0, math.rad(30 * i), 0), SNOW, { Material = M.Snow })
	end
	local steps = model(secrets, "IceSteps")
	for i = 1, 14 do
		local a = i * 0.75
		local r = 19 - i * 0.6
		part(steps, "Step", Vector3.new(4, 0.8, 4), CFrame.new(tx + math.cos(a) * r, 2.5 + i * 3, tz + math.sin(a) * r), ICE, { Material = M.Glass, Transparency = 0.7 })
	end
	local present = part(secrets, "GoldenPresent", Vector3.new(3, 3, 3), CFrame.new(tx + 3, 48, tz), GOLD, { Material = M.Foil })
	present:SetAttribute("SecretId", "GoldenPresent")
	part(secrets, "GoldenRibbon", Vector3.new(3.1, 3.1, 0.6), present.CFrame, RED, { CanCollide = false })
	light(present, GOLD, 12, 1.2)
	part(secrets, "Perch", Vector3.new(6, 1, 6), CFrame.new(tx + 3, 46, tz), ICE, { Material = M.Ice })

	-- 2) Hidden Glacier Cave behind a frozen waterfall past the belt's end.
	local cx = Config.Map.BeltLength / 2 + 70
	local cave = model(secrets, "Cave")
	part(cave, "Cliff", Vector3.new(30, 34, 50), CFrame.new(cx + 10, 17, 0), rgb(130, 150, 175), { Material = M.Slate })
	part(cave, "CliffSnow", Vector3.new(31, 3, 51), CFrame.new(cx + 10, 35, 0), SNOW, { Material = M.Snow })
	-- The "waterfall" is walk-through ice: the cave's secret entrance.
	part(cave, "FrozenFalls", Vector3.new(2, 24, 14), CFrame.new(cx - 6, 12, 0), rgb(190, 235, 255), { Material = M.Glacier, Transparency = 0.25, CanCollide = false })
	part(cave, "Hollow", Vector3.new(16, 12, 12), CFrame.new(cx + 2, 6, 0), rgb(40, 50, 80), { CanCollide = false, Transparency = 0 })
	local egg = part(secrets, "HiddenCave", Vector3.new(2.4, 3.2, 2.4), CFrame.new(cx + 4, 2.6, 0), rgb(120, 240, 255), { Shape = BALL, Material = M.Neon })
	egg:SetAttribute("SecretId", "HiddenCave")
	part(cave, "Pedestal", Vector3.new(4, 1, 4), CFrame.new(cx + 4, 0.5, 0), ICE, { Material = M.Ice })
	light(egg, rgb(120, 240, 255), 14, 1.5)
	for i = 1, 4 do
		part(cave, "Icicle", Vector3.new(0.8, 3, 0.8), CFrame.new(cx - 6.5, 22 - (i % 2), -6 + i * 2.6) * CFrame.Angles(math.rad(180), 0, 0), ICE, { Wedge = true, Material = M.Ice, CanCollide = false, Detail = true })
	end
	-- Krampus comes out of a lair next to the cave at night.
	local lair = part(map, "KrampusLair", Vector3.new(10, 0.4, 10), CFrame.new(cx - 14, 0.2, 18), rgb(80, 20, 30), { CanCollide = false, Material = M.Neon, Transparency = 0.5 })
	lair:SetAttribute("Spawn", true)
end

local function buildBoard(map: Instance)
	local x = -Config.Map.BeltLength / 2 - 8
	local board = part(map, "GlobalBoard", Vector3.new(1, 18, 26), CFrame.new(x - 20, 10, 24) * CFrame.Angles(0, math.rad(90), 0), rgb(30, 40, 90), {})
	part(map, "BoardFrame", Vector3.new(1.2, 19, 27), board.CFrame * CFrame.new(0, 0, 0.1), GOLD, { Detail = true })
	local gui = Instance.new("SurfaceGui")
	gui.Name = "BoardGui"
	gui.Face = Enum.NormalId.Front
	gui.CanvasSize = Vector2.new(520, 360)
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Name = "Label"
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextColor3 = WHITE
	label.Font = Config.UI.Font
	label.TextScaled = true
	label.Text = "RICHEST BASES\n(loading...)"
	label.Parent = gui
	gui.Parent = board
end

-- Builds (or rebuilds) Workspace.Map and returns it.
function MapBuilder:Build(): Model
	local old = workspace:FindFirstChild("Map")
	if old then
		old:Destroy()
	end
	local map = Instance.new("Model")
	map.Name = "Map"
	buildGround(map)
	buildBelt(map)
	local bases = folder(map, "Bases")
	for i = 1, Config.Map.BaseCount do
		buildBase(bases, i)
	end
	buildDecor(map)
	buildSecrets(map)
	buildBoard(map)
	local lobby = Instance.new("SpawnLocation")
	lobby.Name = "LobbySpawn"
	lobby.Size = Vector3.new(8, 1, 8)
	lobby.CFrame = CFrame.new(-Config.Map.BeltLength / 2 - 20, 0.5, 18)
	lobby.Anchored = true
	lobby.Neutral = true
	lobby.Color = GOLD
	lobby.Material = M.Neon
	lobby.Transparency = 0.4
	lobby.Parent = map
	map.Parent = workspace
	return map
end

return MapBuilder
