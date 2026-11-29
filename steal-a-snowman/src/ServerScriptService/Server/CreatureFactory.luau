--[[
	CreatureFactory  (ModuleScript)
	Location: ServerScriptService > Server > CreatureFactory

	Builds the creature models. Each one is a chunky low-poly figure made of
	at most Config.Budget.CreatureParts parts, welded to an invisible Root.

	MODELS TO SWAP IN: put your own Model in ServerStorage > CreatureModels
	named like Config.Creatures[i].Model (e.g. "Snowman", "GoldenSanta",
	"Krampus"). It is used instead of the built-in one. Give it a PrimaryPart
	whose bottom is the creature's feet; everything is welded for you.

		CreatureFactory.Build(typeId, mutationId) -> Model (Root is PrimaryPart)
		CreatureFactory.BuildEgg(eggId) -> Model
		CreatureFactory.BuildKrampus() -> Model
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local CreatureFactory = {}

local WHITE = Color3.fromRGB(245, 248, 255)
local BLACK = Color3.fromRGB(30, 30, 36)
local RED = Color3.fromRGB(214, 48, 49)
local GREEN = Color3.fromRGB(46, 160, 80)
local ORANGE = Color3.fromRGB(255, 140, 40)
local BROWN = Color3.fromRGB(150, 92, 50)
local SKIN = Color3.fromRGB(255, 214, 170)
local GOLD = Color3.fromRGB(255, 205, 60)
local BLUE = Color3.fromRGB(70, 120, 220)
local ICE = Color3.fromRGB(150, 220, 255)
local PINK = Color3.fromRGB(255, 150, 220)
local PURPLE = Color3.fromRGB(160, 100, 240)
local TEAL = Color3.fromRGB(80, 235, 200)
local DARK = Color3.fromRGB(70, 50, 60)

-- One part: { shape, sizeX, sizeY, sizeZ, x, y, z, color, material?, transparency? }
-- shape: "B" block, "S" sphere, "C" upright cylinder, "W" wedge. y = 0 is the feet.
local BLUEPRINTS: { [string]: { any } } = {
	Snowman = {
		{ "S", 3.4, 3.4, 3.4, 0, 1.7, 0, WHITE },
		{ "S", 2.6, 2.6, 2.6, 0, 4.0, 0, WHITE },
		{ "S", 1.9, 1.9, 1.9, 0, 5.8, 0, WHITE },
		{ "B", 0.4, 0.4, 1.0, 0, 5.8, -1.1, ORANGE },
		{ "S", 0.3, 0.3, 0.3, -0.4, 6.2, -0.85, BLACK },
		{ "S", 0.3, 0.3, 0.3, 0.4, 6.2, -0.85, BLACK },
		{ "C", 2.2, 0.2, 2.2, 0, 6.7, 0, BLACK },
		{ "C", 1.4, 1.2, 1.4, 0, 7.3, 0, BLACK },
		{ "C", 2.3, 0.5, 2.3, 0, 5.0, 0, RED },
	},
	Elf = {
		{ "B", 0.8, 1.4, 0.9, -0.5, 0.7, 0, GREEN },
		{ "B", 0.8, 1.4, 0.9, 0.5, 0.7, 0, GREEN },
		{ "B", 2.2, 2.0, 1.4, 0, 2.4, 0, GREEN },
		{ "B", 2.3, 0.4, 1.5, 0, 1.8, 0, BLACK },
		{ "S", 2.0, 2.0, 2.0, 0, 4.4, 0, SKIN },
		{ "B", 0.5, 0.9, 0.3, -1.15, 4.6, 0, SKIN },
		{ "B", 0.5, 0.9, 0.3, 1.15, 4.6, 0, SKIN },
		{ "C", 2.1, 0.5, 2.1, 0, 5.3, 0, RED },
		{ "W", 1.6, 1.8, 1.6, 0, 6.4, 0, RED },
		{ "S", 0.6, 0.6, 0.6, 0, 7.3, 0.6, WHITE },
	},
	GingerbreadMan = {
		{ "B", 1.0, 1.6, 0.8, -0.7, 0.8, 0, BROWN },
		{ "B", 1.0, 1.6, 0.8, 0.7, 0.8, 0, BROWN },
		{ "B", 2.6, 2.4, 0.9, 0, 2.8, 0, BROWN },
		{ "B", 1.4, 0.9, 0.8, -2.0, 3.3, 0, BROWN },
		{ "B", 1.4, 0.9, 0.8, 2.0, 3.3, 0, BROWN },
		{ "C", 2.4, 0.9, 2.4, 0, 5.0, 0, BROWN, nil, nil, "flat" },
		{ "B", 2.7, 0.25, 1.0, 0, 2.0, 0, WHITE },
		{ "S", 0.45, 0.45, 0.45, 0, 3.4, -0.5, RED },
		{ "S", 0.45, 0.45, 0.45, 0, 2.7, -0.5, GREEN },
		{ "S", 0.35, 0.35, 0.35, -0.5, 5.3, -0.45, WHITE },
		{ "S", 0.35, 0.35, 0.35, 0.5, 5.3, -0.45, WHITE },
	},
	PenguinElf = {
		{ "B", 1.0, 0.3, 1.4, -0.6, 0.15, -0.2, ORANGE },
		{ "B", 1.0, 0.3, 1.4, 0.6, 0.15, -0.2, ORANGE },
		{ "S", 3.0, 3.6, 2.8, 0, 2.1, 0, BLACK },
		{ "S", 2.2, 2.8, 1.6, 0, 2.0, -0.8, WHITE },
		{ "S", 2.0, 2.0, 2.0, 0, 4.4, 0, BLACK },
		{ "B", 0.6, 0.4, 0.8, 0, 4.3, -1.1, ORANGE },
		{ "S", 0.35, 0.35, 0.35, -0.45, 4.8, -0.85, WHITE },
		{ "S", 0.35, 0.35, 0.35, 0.45, 4.8, -0.85, WHITE },
		{ "C", 2.0, 0.4, 2.0, 0, 5.3, 0, WHITE },
		{ "W", 1.5, 1.6, 1.5, 0, 6.3, 0, GREEN },
	},
	Reindeer = {
		{ "B", 0.6, 2.0, 0.6, -0.8, 1.0, -1.3, BROWN },
		{ "B", 0.6, 2.0, 0.6, 0.8, 1.0, -1.3, BROWN },
		{ "B", 0.6, 2.0, 0.6, -0.8, 1.0, 1.3, BROWN },
		{ "B", 0.6, 2.0, 0.6, 0.8, 1.0, 1.3, BROWN },
		{ "B", 2.2, 2.0, 4.0, 0, 3.0, 0, BROWN },
		{ "B", 1.2, 2.0, 1.2, 0, 4.6, -1.8, BROWN },
		{ "B", 1.6, 1.5, 2.0, 0, 6.0, -2.2, BROWN },
		{ "S", 0.7, 0.7, 0.7, 0, 5.9, -3.3, RED, "Neon" },
		{ "B", 0.3, 1.8, 0.3, -0.7, 7.5, -1.8, Color3.fromRGB(235, 220, 190) },
		{ "B", 0.3, 1.8, 0.3, 0.7, 7.5, -1.8, Color3.fromRGB(235, 220, 190) },
		{ "B", 2.4, 0.3, 0.3, 0, 8.0, -1.8, Color3.fromRGB(235, 220, 190) },
		{ "S", 0.8, 0.8, 0.8, 0, 3.6, 2.2, WHITE },
	},
	Nutcracker = {
		{ "B", 0.9, 2.4, 1.0, -0.6, 1.2, 0, BLUE },
		{ "B", 0.9, 2.4, 1.0, 0.6, 1.2, 0, BLUE },
		{ "B", 2.4, 2.6, 1.5, 0, 3.7, 0, RED },
		{ "B", 2.5, 0.4, 1.6, 0, 2.6, 0, GOLD },
		{ "B", 0.7, 2.4, 0.9, -1.6, 3.7, 0, RED },
		{ "B", 0.7, 2.4, 0.9, 1.6, 3.7, 0, RED },
		{ "B", 1.8, 1.8, 1.7, 0, 5.9, 0, SKIN },
		{ "B", 1.6, 0.9, 0.5, 0, 5.3, -0.9, WHITE },
		{ "C", 2.0, 2.2, 2.0, 0, 7.9, 0, BLACK },
		{ "C", 2.2, 0.3, 2.2, 0, 6.9, 0, GOLD },
		{ "B", 0.25, 3.2, 0.25, 2.1, 3.6, -0.6, Color3.fromRGB(200, 205, 215), "Metal" },
	},
	KrampusCub = {
		{ "B", 0.9, 1.2, 1.0, -0.6, 0.6, 0, DARK },
		{ "B", 0.9, 1.2, 1.0, 0.6, 0.6, 0, DARK },
		{ "S", 3.0, 3.0, 2.6, 0, 2.4, 0, DARK },
		{ "S", 2.4, 2.2, 2.2, 0, 4.6, 0, DARK },
		{ "W", 0.5, 1.6, 0.6, -0.8, 6.1, 0, Color3.fromRGB(235, 220, 190) },
		{ "W", 0.5, 1.6, 0.6, 0.8, 6.1, 0, Color3.fromRGB(235, 220, 190) },
		{ "S", 0.45, 0.45, 0.45, -0.5, 4.9, -0.95, GOLD, "Neon" },
		{ "S", 0.45, 0.45, 0.45, 0.5, 4.9, -0.95, GOLD, "Neon" },
		{ "B", 0.5, 1.0, 0.2, 0, 3.9, -1.1, RED },
		{ "B", 0.7, 0.7, 2.0, -1.7, 2.6, 0, DARK },
		{ "B", 0.7, 0.7, 2.0, 1.7, 2.6, 0, DARK },
	},
	IceFairy = {
		{ "W", 2.0, 2.6, 2.0, 0, 2.3, 0, ICE, "Ice" },
		{ "B", 1.3, 1.4, 1.0, 0, 3.9, 0, WHITE },
		{ "S", 1.7, 1.7, 1.7, 0, 5.4, 0, SKIN },
		{ "S", 1.9, 1.2, 1.9, 0, 6.0, 0.2, WHITE },
		{ "B", 2.6, 3.0, 0.15, -1.8, 4.6, 0.7, ICE, "Glass", 0.4 },
		{ "B", 2.6, 3.0, 0.15, 1.8, 4.6, 0.7, ICE, "Glass", 0.4 },
		{ "B", 0.2, 2.4, 0.2, 1.3, 3.9, -0.8, WHITE },
		{ "S", 0.8, 0.8, 0.8, 1.3, 5.3, -0.8, ICE, "Neon" },
		{ "S", 0.6, 0.6, 0.6, 0, 1.0, 0, ICE, "Neon", 0.3 },
	},
	Yeti = {
		{ "B", 1.5, 1.8, 1.6, -1.0, 0.9, 0, WHITE },
		{ "B", 1.5, 1.8, 1.6, 1.0, 0.9, 0, WHITE },
		{ "S", 4.6, 4.6, 3.8, 0, 3.9, 0, WHITE },
		{ "S", 3.0, 2.8, 2.8, 0, 6.8, 0, WHITE },
		{ "B", 1.9, 1.5, 0.4, 0, 6.8, -1.3, ICE },
		{ "S", 0.4, 0.4, 0.4, -0.45, 7.1, -1.5, BLACK },
		{ "S", 0.4, 0.4, 0.4, 0.45, 7.1, -1.5, BLACK },
		{ "B", 1.3, 3.6, 1.4, -2.9, 3.6, 0, WHITE },
		{ "B", 1.3, 3.6, 1.4, 2.9, 3.6, 0, WHITE },
		{ "W", 0.5, 1.0, 0.5, -0.9, 8.4, 0, ICE },
		{ "W", 0.5, 1.0, 0.5, 0.9, 8.4, 0, ICE },
	},
	GoldenSanta = {
		{ "B", 1.1, 1.4, 1.3, -0.7, 0.7, 0, BLACK },
		{ "B", 1.1, 1.4, 1.3, 0.7, 0.7, 0, BLACK },
		{ "S", 3.8, 3.6, 3.2, 0, 3.0, 0, GOLD, "Metal" },
		{ "C", 3.7, 0.5, 3.7, 0, 2.6, 0, BLACK },
		{ "B", 0.9, 0.7, 0.3, 0, 2.6, -1.8, WHITE },
		{ "S", 2.2, 2.2, 2.2, 0, 5.6, 0, SKIN },
		{ "S", 2.3, 1.8, 1.4, 0, 5.0, -0.8, WHITE },
		{ "C", 2.5, 0.6, 2.5, 0, 6.5, 0, WHITE },
		{ "W", 1.9, 2.0, 1.9, 0, 7.8, 0, GOLD, "Metal" },
		{ "S", 0.8, 0.8, 0.8, 0, 8.8, 0.8, WHITE },
		{ "S", 2.4, 2.8, 2.4, 1.6, 3.2, 1.8, Color3.fromRGB(190, 140, 40) },
		{ "S", 0.6, 0.6, 0.6, 0, 7.0, 0, GOLD, "Neon", 0.2 },
	},
	AuroraDragon = {
		{ "B", 1.0, 1.4, 1.2, -1.0, 0.7, -1.0, PURPLE },
		{ "B", 1.0, 1.4, 1.2, 1.0, 0.7, -1.0, PURPLE },
		{ "B", 1.0, 1.4, 1.2, -1.0, 0.7, 1.6, PURPLE },
		{ "B", 1.0, 1.4, 1.2, 1.0, 0.7, 1.6, PURPLE },
		{ "S", 3.4, 3.2, 5.2, 0, 2.9, 0.3, TEAL },
		{ "B", 1.4, 2.6, 1.4, 0, 4.9, -2.0, TEAL },
		{ "B", 1.9, 1.6, 2.6, 0, 6.6, -2.8, TEAL },
		{ "S", 0.5, 0.5, 0.5, -0.6, 7.0, -3.7, GOLD, "Neon" },
		{ "S", 0.5, 0.5, 0.5, 0.6, 7.0, -3.7, GOLD, "Neon" },
		{ "W", 4.2, 0.3, 3.4, -3.0, 5.2, 0.6, PURPLE, "Neon", 0.25 },
		{ "W", 4.2, 0.3, 3.4, 3.0, 5.2, 0.6, PURPLE, "Neon", 0.25 },
		{ "W", 1.0, 1.0, 3.6, 0, 2.6, 4.4, TEAL },
		{ "W", 0.5, 1.4, 0.6, -0.6, 8.0, -2.2, WHITE },
		{ "W", 0.5, 1.4, 0.6, 0.6, 8.0, -2.2, WHITE },
	},
	SugarPlumFairy = {
		{ "W", 2.4, 2.8, 2.4, 0, 2.4, 0, PURPLE },
		{ "S", 2.6, 1.0, 2.6, 0, 1.4, 0, PINK },
		{ "B", 1.3, 1.4, 1.0, 0, 4.1, 0, PINK },
		{ "S", 1.8, 1.8, 1.8, 0, 5.7, 0, SKIN },
		{ "S", 2.0, 1.4, 2.0, 0, 6.3, 0.2, PURPLE },
		{ "B", 2.8, 3.2, 0.15, -1.9, 4.9, 0.7, PINK, "Glass", 0.4 },
		{ "B", 2.8, 3.2, 0.15, 1.9, 4.9, 0.7, PINK, "Glass", 0.4 },
		{ "B", 0.2, 2.6, 0.2, 1.4, 4.1, -0.8, WHITE },
		{ "S", 0.9, 0.9, 0.9, 1.4, 5.6, -0.8, PINK, "Neon" },
		{ "S", 0.7, 0.7, 0.7, 0, 7.3, 0, GOLD, "Neon" },
	},
	NorthStarSpirit = {
		{ "S", 2.6, 2.6, 2.6, 0, 4.5, 0, Color3.fromRGB(255, 250, 200), "Neon" },
		{ "B", 0.7, 7.0, 0.7, 0, 4.5, 0, Color3.fromRGB(255, 240, 150), "Neon" },
		{ "B", 7.0, 0.7, 0.7, 0, 4.5, 0, Color3.fromRGB(255, 240, 150), "Neon" },
		{ "B", 0.7, 0.7, 4.0, 0, 4.5, 0, Color3.fromRGB(255, 240, 150), "Neon" },
		{ "S", 4.6, 4.6, 4.6, 0, 4.5, 0, Color3.fromRGB(120, 255, 240), "ForceField", 0.5 },
		{ "S", 0.4, 0.4, 0.4, -0.5, 4.9, -1.25, BLACK },
		{ "S", 0.4, 0.4, 0.4, 0.5, 4.9, -1.25, BLACK },
		{ "S", 1.6, 0.5, 1.6, 0, 0.4, 0, Color3.fromRGB(120, 255, 240), "Neon", 0.4 },
	},
	Krampus = {
		{ "B", 1.8, 4.0, 2.0, -1.4, 2.0, 0, DARK },
		{ "B", 1.8, 4.0, 2.0, 1.4, 2.0, 0, DARK },
		{ "B", 5.4, 5.0, 3.4, 0, 6.5, 0, DARK },
		{ "B", 1.6, 5.0, 1.8, -3.6, 6.0, 0, DARK },
		{ "B", 1.6, 5.0, 1.8, 3.6, 6.0, 0, DARK },
		{ "B", 3.2, 3.0, 3.0, 0, 10.5, -0.2, Color3.fromRGB(90, 60, 70) },
		{ "W", 0.9, 3.4, 1.0, -1.3, 13.6, 0, Color3.fromRGB(235, 220, 190) },
		{ "W", 0.9, 3.4, 1.0, 1.3, 13.6, 0, Color3.fromRGB(235, 220, 190) },
		{ "S", 0.7, 0.7, 0.7, -0.75, 11.0, -1.7, RED, "Neon" },
		{ "S", 0.7, 0.7, 0.7, 0.75, 11.0, -1.7, RED, "Neon" },
		{ "B", 0.8, 2.4, 0.3, 0, 9.0, -1.8, RED },
		{ "S", 3.6, 4.2, 3.2, 0, 7.5, 2.6, Color3.fromRGB(120, 80, 40) },
		{ "B", 5.6, 0.6, 3.6, 0, 4.2, 0, RED },
		{ "S", 1.0, 1.0, 1.0, 0, 3.4, -1.9, GOLD, "Metal" },
	},
}
CreatureFactory.Blueprints = BLUEPRINTS

local function newPart(spec: { any }): BasePart
	local shape = spec[1]
	local part: BasePart
	if shape == "W" then
		part = Instance.new("WedgePart")
	else
		local block = Instance.new("Part")
		if shape == "S" then
			block.Shape = Enum.PartType.Ball
			-- A Ball must be a cube in Roblox; a SpecialMesh makes squashed spheres.
			if spec[2] ~= spec[3] or spec[3] ~= spec[4] then
				block.Shape = Enum.PartType.Block
				local mesh = Instance.new("SpecialMesh")
				mesh.MeshType = Enum.MeshType.Sphere
				mesh.Parent = block
			end
		elseif shape == "C" then
			block.Shape = Enum.PartType.Cylinder
		end
		part = block
	end
	local size = Vector3.new(spec[2], spec[3], spec[4])
	local cf = CFrame.new(spec[5], spec[6], spec[7])
	if shape == "C" then
		-- Roblox cylinders lie along X: stand them up (or face the camera for "flat").
		if spec[11] == "flat" then
			size = Vector3.new(spec[4] > spec[3] and spec[3] or spec[4], spec[2], spec[2])
			cf = cf * CFrame.Angles(0, math.rad(90), 0)
		else
			size = Vector3.new(spec[3], spec[2], spec[4])
			cf = cf * CFrame.Angles(0, 0, math.rad(90))
		end
	end
	part.Size = size
	part.CFrame = cf
	part.Color = spec[8]
	part.Material = (Enum.Material :: any)[spec[9] or "SmoothPlastic"]
	part.Transparency = spec[10] or 0
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part.Anchored = false
	part.CanCollide = false
	part.CanTouch = false
	part.CanQuery = false
	part.Massless = true
	part.CastShadow = false
	return part
end

-- Recolours a model for a mutation (and tags it for client sparkles).
local function applyMutation(model: Model, mutationId: string?)
	local mutation = Config.GetMutation(mutationId)
	if not mutation then
		return
	end
	local index = 0
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("BasePart") and d.Name ~= "Root" then
			index += 1
			if mutation.Id == "Frozen" then
				d.Color = d.Color:Lerp(mutation.Color, 0.65)
				d.Material = Enum.Material.Ice
			elseif mutation.Id == "Golden" then
				d.Color = mutation.Color:Lerp(d.Color, 0.15)
				d.Material = Enum.Material.Metal
			elseif mutation.Id == "Candy" then
				d.Color = index % 2 == 0 and Color3.fromRGB(255, 255, 255) or mutation.Color
			elseif mutation.Id == "Glitter" then
				d.Color = d.Color:Lerp(mutation.Color, 0.6)
				if index % 3 == 0 then
					d.Material = Enum.Material.Neon
				end
			elseif mutation.Id == "Aurora" then
				d.Color = index % 2 == 0 and mutation.Color or Color3.fromRGB(170, 110, 255)
				d.Material = Enum.Material.Neon
			end
		end
	end
	model:SetAttribute("Mutation", mutation.Id)
	CollectionService:AddTag(model, "Mutated")
end

local function weldAll(model: Model, root: BasePart)
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("BasePart") and d ~= root then
			d.Anchored = false
			d.CanCollide = false
			d.Massless = true
			local weld = Instance.new("WeldConstraint")
			weld.Part0 = root
			weld.Part1 = d
			weld.Parent = d
		end
	end
end

local function fromBlueprint(name: string, blueprint: { any }): Model
	local model = Instance.new("Model")
	model.Name = name
	local root = Instance.new("Part")
	root.Name = "Root"
	root.Size = Vector3.new(3, 1, 3)
	root.CFrame = CFrame.new(0, 0.5, 0)
	root.Transparency = 1
	root.Anchored = true
	root.CanCollide = false
	root.CanTouch = false
	root.CanQuery = false
	root.Massless = true
	root.Parent = model
	for _, spec in ipairs(blueprint) do
		newPart(spec).Parent = model
	end
	model.PrimaryPart = root
	weldAll(model, root)
	return model
end

-- A custom model from ServerStorage > CreatureModels, made safe to use.
local function fromStorage(modelName: string): Model?
	local folder = ServerStorage:FindFirstChild("CreatureModels")
	local template = folder and folder:FindFirstChild(modelName)
	if not template or not template:IsA("Model") then
		return nil
	end
	local model = template:Clone()
	local root = model.PrimaryPart or model:FindFirstChildWhichIsA("BasePart", true)
	if not root then
		model:Destroy()
		return nil
	end
	model.PrimaryPart = root
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("BasePart") then
			d.CanCollide = false
			d.CanTouch = false
			d.Massless = true
		elseif d:IsA("Script") or d:IsA("LocalScript") then
			d:Destroy() -- never run scripts that came inside a model
		end
	end
	weldAll(model, root)
	root.Anchored = true
	model:SetAttribute("Custom", true)
	return model
end

-- Builds a creature standing with its feet at the origin. Root (anchored)
-- is the PrimaryPart; move the model with Model:PivotTo().
function CreatureFactory.Build(typeId: string, mutationId: string?): Model
	local creature = Config.GetCreature(typeId)
	local modelName = creature and creature.Model or typeId
	local model = fromStorage(modelName) or fromBlueprint(typeId, BLUEPRINTS[typeId] or BLUEPRINTS.Snowman)
	model.Name = typeId
	model:SetAttribute("Type", typeId)
	applyMutation(model, mutationId)
	CollectionService:AddTag(model, "Creature")
	return model
end

function CreatureFactory.BuildKrampus(): Model
	local model = fromStorage(Config.Night.Krampus.Model) or fromBlueprint("Krampus", BLUEPRINTS.Krampus)
	model.Name = "Krampus"
	return model
end

-- A chunky egg (2 parts) for nests and the shop stall.
function CreatureFactory.BuildEgg(eggId: string): Model
	local egg = Config.GetEgg(eggId)
	local color = egg and egg.Color or WHITE
	local model = fromBlueprint(eggId, {
		{ "S", 2.2, 2.9, 2.2, 0, 1.45, 0, color },
		{ "S", 2.3, 0.7, 2.3, 0, 1.5, 0, Color3.new(1, 1, 1):Lerp(color, 0.4), eggId == "AuroraEgg" and "Neon" or "SmoothPlastic" },
	})
	model:SetAttribute("Egg", eggId)
	return model
end

-- Number of visible parts in a built-in creature (tests / budgets).
function CreatureFactory.PartCount(typeId: string): number
	local blueprint = BLUEPRINTS[typeId]
	return blueprint and #blueprint or 0
end

return CreatureFactory
