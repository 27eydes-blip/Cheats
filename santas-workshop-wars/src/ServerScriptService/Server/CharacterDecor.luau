--[[
	CharacterDecor  (ModuleScript)
	Location: ServerScriptService > Server > CharacterDecor

	Dresses every player for Christmas. By default: Santa hat, elf ears and
	a cozy scarf. Equipped cosmetics (hats, scarves, elf shoes, trails) come
	from the player's saved data, and round winners get a glowing crown.

	Everything is built from parts as Accessories, so it works on R6 and R15
	avatars without uploading meshes. To use your own meshes, put an
	Accessory named after the cosmetic id (e.g. "SantaHat") in
	ServerStorage > Models > Cosmetics and it is used instead.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))

local CharacterDecor = {}

local S
local PREFIX = "SWW_"
local connections: { [Player]: { RBXScriptConnection } } = {} -- per-player hooks, cleared on leave

local C = {
	Red = Color3.fromRGB(205, 30, 45),
	White = Color3.fromRGB(250, 250, 250),
	Green = Color3.fromRGB(30, 140, 70),
	DarkGreen = Color3.fromRGB(16, 80, 40),
	Gold = Color3.fromRGB(255, 205, 70),
	Brown = Color3.fromRGB(100, 64, 38),
}

--------------------------------------------------------------------------
-- Accessory building helpers
--------------------------------------------------------------------------

-- Creates an Accessory whose Handle sits `lift` studs above `attachmentName`.
local function newAccessory(name: string, attachmentName: string, lift: Vector3)
	local accessory = Instance.new("Accessory")
	accessory.Name = PREFIX .. name

	local handle = Instance.new("Part")
	handle.Name = "Handle"
	handle.Size = Vector3.new(0.4, 0.4, 0.4)
	handle.Transparency = 1
	handle.CanCollide = false
	handle.CanTouch = false
	handle.CanQuery = false
	handle.Massless = true
	handle.CFrame = CFrame.new()
	handle.Parent = accessory

	local attachment = Instance.new("Attachment")
	attachment.Name = attachmentName
	attachment.Position = -lift
	attachment.Parent = handle
	return accessory, handle
end

-- Adds a part welded to the handle. offset is relative to the handle.
local function deco(accessory: Accessory, handle: BasePart, size: Vector3, offset: CFrame, color: Color3, material: Enum.Material?, shape: Enum.PartType?)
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
	p.CFrame = handle.CFrame * offset
	local weld = Instance.new("WeldConstraint")
	weld.Part0 = handle
	weld.Part1 = p
	weld.Parent = p
	p.Parent = accessory
	return p
end

local function vcyl(acc, handle, height, d, offset, color, material)
	return deco(acc, handle, Vector3.new(height, d, d), offset * CFrame.Angles(0, 0, math.pi / 2), color, material, Enum.PartType.Cylinder)
end

local function ball(acc, handle, d, offset, color, material)
	return deco(acc, handle, Vector3.new(d, d, d), offset, color, material, Enum.PartType.Ball)
end

--------------------------------------------------------------------------
-- Cosmetic builders. Each returns one or more Accessories.
--------------------------------------------------------------------------
local Builders = {}

local function santaHat(tipColor: Color3, tipMaterial: Enum.Material, star: boolean)
	local acc, h = newAccessory("Hat", "HatAttachment", Vector3.new(0, -0.15, 0))
	vcyl(acc, h, 0.35, 1.4, CFrame.new(0, 0, 0), C.White, Enum.Material.Fabric)
	local tiers = { { 1.18, 0.35, 0 }, { 0.98, 0.7, 0.06 }, { 0.75, 1.0, 0.16 }, { 0.52, 1.27, 0.3 }, { 0.32, 1.45, 0.48 } }
	for _, tier in ipairs(tiers) do
		vcyl(acc, h, 0.42, tier[1], CFrame.new(tier[3], tier[2], 0) * CFrame.Angles(0, 0, -tier[3] * 0.8), C.Red, Enum.Material.Fabric)
	end
	if star then
		local core = ball(acc, h, 0.45, CFrame.new(0.72, 1.5, 0), tipColor, tipMaterial)
		for i = 0, 4 do
			deco(acc, h, Vector3.new(0.12, 0.35, 0.08), CFrame.new(0.72, 1.5, 0) * CFrame.Angles(0, 0, math.rad(72 * i)) * CFrame.new(0, 0.25, 0), tipColor, tipMaterial)
		end
		local light = Instance.new("PointLight")
		light.Color = tipColor
		light.Range = 8
		light.Brightness = 1.5
		light.Parent = core
	else
		ball(acc, h, 0.42, CFrame.new(0.72, 1.5, 0), tipColor, tipMaterial)
	end
	return { acc }
end

Builders.SantaHat = function()
	return santaHat(C.White, Enum.Material.Fabric, false)
end

Builders.StarHat = function()
	return santaHat(C.Gold, Enum.Material.Neon, true)
end

Builders.ElfHat = function()
	local acc, h = newAccessory("Hat", "HatAttachment", Vector3.new(0, -0.15, 0))
	vcyl(acc, h, 0.3, 1.35, CFrame.new(0, 0, 0), C.Red, Enum.Material.Fabric)
	local tiers = { { 1.15, 0.35 }, { 0.92, 0.75 }, { 0.7, 1.15 }, { 0.48, 1.55 }, { 0.28, 1.9 } }
	for i, tier in ipairs(tiers) do
		vcyl(acc, h, 0.45, tier[1], CFrame.new(0, tier[2], -i * 0.04), C.Green, Enum.Material.Fabric)
	end
	ball(acc, h, 0.3, CFrame.new(0, 2.15, -0.25), C.Gold, Enum.Material.Metal)
	return { acc }
end

Builders.Antlers = function()
	local acc, h = newAccessory("Hat", "HatAttachment", Vector3.new(0, -0.05, 0))
	for _, side in ipairs({ -1, 1 }) do
		deco(acc, h, Vector3.new(0.18, 1.1, 0.18), CFrame.new(side * 0.4, 0.45, 0) * CFrame.Angles(0, 0, side * -0.4), C.Brown, Enum.Material.Wood)
		deco(acc, h, Vector3.new(0.15, 0.6, 0.15), CFrame.new(side * 0.75, 0.75, -0.15) * CFrame.Angles(0.5, 0, side * -1.0), C.Brown, Enum.Material.Wood)
		deco(acc, h, Vector3.new(0.15, 0.55, 0.15), CFrame.new(side * 0.68, 1.05, 0.1) * CFrame.Angles(-0.4, 0, side * -0.2), C.Brown, Enum.Material.Wood)
	end
	vcyl(acc, h, 0.15, 1.3, CFrame.new(0, 0, 0), C.Red, Enum.Material.Fabric) -- headband
	return { acc }
end

Builders.FrostCrown = function()
	local acc, h = newAccessory("Hat", "HatAttachment", Vector3.new(0, -0.1, 0))
	local ice = Color3.fromRGB(170, 225, 255)
	vcyl(acc, h, 0.3, 1.3, CFrame.new(0, 0, 0), ice, Enum.Material.Ice)
	for i = 0, 6 do
		local angle = (i / 7) * math.pi * 2
		local height = 0.5 + (i % 2) * 0.25
		deco(acc, h, Vector3.new(0.18, height, 0.18), CFrame.new(math.cos(angle) * 0.55, 0.15 + height / 2, math.sin(angle) * 0.55), ice, Enum.Material.Ice)
	end
	local gem = ball(acc, h, 0.3, CFrame.new(0, 0.35, -0.62), Color3.fromRGB(90, 200, 255), Enum.Material.Neon)
	local light = Instance.new("PointLight")
	light.Color = Color3.fromRGB(120, 210, 255)
	light.Range = 8
	light.Brightness = 1
	light.Parent = gem
	return { acc }
end

Builders.PeppermintHat = function()
	local acc, h = newAccessory("Hat", "HatAttachment", Vector3.new(0, -0.2, 0))
	for i = 0, 3 do
		local color = C.Red
		if i % 2 == 1 then
			color = C.White
		end
		vcyl(acc, h, 0.25, 1.32 - i * 0.12, CFrame.new(0, i * 0.24, 0), color, Enum.Material.Fabric)
	end
	ball(acc, h, 0.45, CFrame.new(0, 1.05, 0), C.White, Enum.Material.Fabric)
	return { acc }
end

Builders.ElfEars = function(character: Model)
	local acc, h = newAccessory("Ears", "FaceCenterAttachment", Vector3.new(0, 0, 0))
	local head = character:FindFirstChild("Head")
	local skin = (head and head:IsA("BasePart") and head.Color) or Color3.fromRGB(255, 214, 180)
	for _, side in ipairs({ -1, 1 }) do
		deco(acc, h, Vector3.new(0.6, 0.22, 0.15), CFrame.new(side * 0.72, 0.12, 0.05) * CFrame.Angles(0, 0, side * 0.55), skin)
	end
	return { acc }
end

local function scarf(colorA: Color3, colorB: Color3, striped: boolean)
	local acc, h = newAccessory("Neck", "NeckAttachment", Vector3.new(0, -0.15, 0))
	vcyl(acc, h, 0.42, 1.5, CFrame.new(0, 0, 0), colorA, Enum.Material.Fabric)
	if striped then
		for i = 0, 3 do
			local color = colorA
			if i % 2 == 1 then
				color = colorB
			end
			deco(acc, h, Vector3.new(0.4, 0.3, 0.15), CFrame.new(0.35, -0.3 - i * 0.3, -0.55), color, Enum.Material.Fabric)
		end
	else
		deco(acc, h, Vector3.new(0.4, 1.1, 0.15), CFrame.new(0.35, -0.65, -0.55), colorA, Enum.Material.Fabric)
		deco(acc, h, Vector3.new(0.42, 0.15, 0.17), CFrame.new(0.35, -1.05, -0.55), colorB, Enum.Material.Fabric)
	end
	vcyl(acc, h, 0.12, 1.52, CFrame.new(0, 0.05, 0), colorB, Enum.Material.Fabric)
	return { acc }
end

Builders.Scarf = function()
	return scarf(C.Red, C.White, false)
end

Builders.CandyScarf = function()
	return scarf(C.Red, C.White, true)
end

Builders.GoldScarf = function()
	return scarf(C.Gold, Color3.fromRGB(255, 245, 200), true)
end

Builders.ElfShoes = function()
	local list = {}
	for _, side in ipairs({ "Left", "Right" }) do
		local acc, h = newAccessory("Feet" .. side, side .. "FootAttachment", Vector3.new(0, 0.25, 0))
		deco(acc, h, Vector3.new(0.85, 0.5, 1.3), CFrame.new(0, 0, -0.15), C.Green, Enum.Material.Fabric)
		deco(acc, h, Vector3.new(0.3, 0.3, 0.55), CFrame.new(0, 0.2, -0.95) * CFrame.Angles(0.7, 0, 0), C.Green, Enum.Material.Fabric)
		ball(acc, h, 0.25, CFrame.new(0, 0.42, -1.12), C.Gold, Enum.Material.Metal)
		table.insert(list, acc)
	end
	return list
end

-- Trails go on the HumanoidRootPart (not accessories).
local TRAILS = {
	SnowTrail = ColorSequence.new(Color3.fromRGB(255, 255, 255), Color3.fromRGB(150, 210, 255)),
	CandyTrail = ColorSequence.new({
		ColorSequenceKeypoint.new(0, C.Red),
		ColorSequenceKeypoint.new(0.25, C.Red),
		ColorSequenceKeypoint.new(0.26, C.White),
		ColorSequenceKeypoint.new(0.5, C.White),
		ColorSequenceKeypoint.new(0.51, C.Red),
		ColorSequenceKeypoint.new(0.75, C.Red),
		ColorSequenceKeypoint.new(0.76, C.White),
		ColorSequenceKeypoint.new(1, C.White),
	}),
	GingerTrail = ColorSequence.new(Color3.fromRGB(176, 104, 50), Color3.fromRGB(250, 250, 250)),
	SnowGlobeTrail = ColorSequence.new({
		ColorSequenceKeypoint.new(0, Color3.fromRGB(180, 230, 255)),
		ColorSequenceKeypoint.new(0.5, Color3.fromRGB(255, 255, 255)),
		ColorSequenceKeypoint.new(1, Color3.fromRGB(255, 210, 120)),
	}),
	AuroraTrail = ColorSequence.new({
		ColorSequenceKeypoint.new(0, Color3.fromRGB(80, 255, 170)),
		ColorSequenceKeypoint.new(0.5, Color3.fromRGB(255, 110, 220)),
		ColorSequenceKeypoint.new(1, Color3.fromRGB(60, 220, 255)),
	}),
}

local function addTrail(character: Model, trailId: string)
	local root = character:FindFirstChild("HumanoidRootPart")
	local colors = TRAILS[trailId]
	if not root or not colors then
		return
	end
	local a0 = Instance.new("Attachment")
	a0.Name = PREFIX .. "TrailTop"
	a0.Position = Vector3.new(0, 0.6, 0.4)
	a0.Parent = root
	local a1 = Instance.new("Attachment")
	a1.Name = PREFIX .. "TrailBottom"
	a1.Position = Vector3.new(0, -1.6, 0.4)
	a1.Parent = root

	local trail = Instance.new("Trail")
	trail.Name = PREFIX .. "Trail"
	trail.Attachment0 = a0
	trail.Attachment1 = a1
	trail.Color = colors
	trail.Lifetime = 0.7
	trail.LightEmission = 0.8
	trail.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.2), NumberSequenceKeypoint.new(1, 1) })
	trail.WidthScale = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1), NumberSequenceKeypoint.new(1, 0.2) })
	trail.Parent = root

	local sparkles = Instance.new("ParticleEmitter")
	sparkles.Name = PREFIX .. "TrailSparkles"
	sparkles.Texture = Config.Textures.Sparkle
	sparkles.Rate = 6
	sparkles.Lifetime = NumberRange.new(0.6, 1)
	sparkles.Speed = NumberRange.new(0.5, 1.5)
	sparkles.SpreadAngle = Vector2.new(180, 180)
	sparkles.LightEmission = 1
	sparkles.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.35), NumberSequenceKeypoint.new(1, 0) })
	sparkles.Color = colors
	sparkles.Parent = a1
end

-- Winner's crown floating above the head.
local function crown()
	local acc, h = newAccessory("Crown", "HatAttachment", Vector3.new(0, 1.9, 0))
	vcyl(acc, h, 0.4, 1.3, CFrame.new(0, 0, 0), C.Gold, Enum.Material.Metal)
	for i = 0, 7 do
		local angle = (i / 8) * math.pi * 2
		local offset = CFrame.new(math.cos(angle) * 0.55, 0.4, math.sin(angle) * 0.55)
		deco(acc, h, Vector3.new(0.22, 0.5, 0.22), offset, C.Gold, Enum.Material.Metal)
		if i % 2 == 0 then
			ball(acc, h, 0.2, offset * CFrame.new(0, 0.3, 0), C.Red, Enum.Material.Neon)
		end
	end
	local light = Instance.new("PointLight")
	light.Color = C.Gold
	light.Range = 12
	light.Brightness = 2
	light.Parent = h
	local sparkles = Instance.new("ParticleEmitter")
	sparkles.Texture = Config.Textures.Sparkle
	sparkles.Rate = 12
	sparkles.Lifetime = NumberRange.new(0.8, 1.4)
	sparkles.Speed = NumberRange.new(1, 2)
	sparkles.SpreadAngle = Vector2.new(180, 180)
	sparkles.LightEmission = 1
	sparkles.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 0) })
	sparkles.Color = ColorSequence.new(C.Gold)
	sparkles.Parent = h
	return { acc }
end

--------------------------------------------------------------------------
-- Applying
--------------------------------------------------------------------------
local function removeOld(character: Model)
	for _, d in ipairs(character:GetDescendants()) do
		if string.sub(d.Name, 1, #PREFIX) == PREFIX then
			d:Destroy()
		end
	end
end

local function buildCosmetic(id: string, character: Model)
	local folder = ServerStorage:FindFirstChild("Models")
	folder = folder and folder:FindFirstChild("Cosmetics")
	local custom = folder and folder:FindFirstChild(id)
	if custom and custom:IsA("Accessory") then
		local clone = custom:Clone()
		clone.Name = PREFIX .. id
		return { clone }
	end
	local builder = Builders[id]
	if builder then
		return builder(character)
	end
	return {}
end

-- Saved Equipped ids come from a DataStore and can be stale or junk: only
-- wear ids Config knows, in their own slot, that the player still owns.
-- (Same rules as ShopManager's isUnlocked; Robux/Event/Special need Owned.)
local function wearableId(data, player: Player, slot: string, id: any): string?
	if type(id) ~= "string" or id == "None" then
		return nil
	end
	local cosmetic = Config.GetCosmetic(id)
	if not cosmetic or cosmetic.Slot ~= slot then
		return nil
	end
	local unlock = cosmetic.Unlock or {}
	if unlock.Type == "Default" then
		return id
	end
	if not data then
		return nil -- no profile: defaults only
	end
	if type(data.Owned) == "table" and data.Owned[id] == true then
		return id
	end
	if unlock.Type == "Level" then
		return (tonumber(data.Level) or 0) >= (unlock.Value or math.huge) and id or nil
	elseif unlock.Type == "Wins" then
		return (tonumber(data.Wins) or 0) >= (unlock.Value or math.huge) and id or nil
	elseif unlock.Type == "VIP" then
		return player:GetAttribute("VIP") == true and id or nil
	end
	return nil
end

-- Rebuilds every cosmetic on the player's current character.
function CharacterDecor:Apply(player: Player)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not character or not humanoid or not character.Parent or not player.Parent then
		return -- no character, or it is being removed (AddAccessory would error)
	end
	removeOld(character)

	local data = S.DataManager and S.DataManager:Get(player)
	local saved = (data and type(data.Equipped) == "table" and data.Equipped) or Config.DefaultEquipped
	local equipped = {}
	for _, slot in ipairs(Config.CosmeticSlots) do
		equipped[slot] = wearableId(data, player, slot, saved[slot])
	end

	if Config.RemoveAvatarHats and equipped.Hat then
		for _, child in ipairs(character:GetChildren()) do
			if child:IsA("Accessory") and child.AccessoryType == Enum.AccessoryType.Hat then
				child:Destroy()
			end
		end
	end

	for _, slot in ipairs(Config.CosmeticSlots) do
		local id = equipped[slot]
		if id then
			if slot == "Trail" then
				addTrail(character, id)
			else
				for _, accessory in ipairs(buildCosmetic(id, character)) do
					humanoid:AddAccessory(accessory)
				end
			end
		end
	end

	-- VIP name tag above the head.
	local head = character:FindFirstChild("Head")
	if player:GetAttribute("VIP") and head then
		local tag = Instance.new("BillboardGui")
		tag.Name = PREFIX .. "VIPTag"
		tag.Size = UDim2.fromOffset(110, 28)
		tag.StudsOffset = Vector3.new(0, 2.6, 0)
		tag.MaxDistance = 60
		tag.LightInfluence = 0
		tag.Parent = head
		local label = Instance.new("TextLabel")
		label.BackgroundTransparency = 1
		label.Size = UDim2.fromScale(1, 1)
		label.Text = "👑 VIP"
		label.Font = Enum.Font.LuckiestGuy
		label.TextScaled = true
		label.TextColor3 = C.Gold
		label.TextStrokeTransparency = 0
		label.Parent = tag
	end

	if player:GetAttribute("Crowned") then
		for _, accessory in ipairs(crown()) do
			humanoid:AddAccessory(accessory)
		end
	end
end

function CharacterDecor:SetCrown(player: Player, on: boolean)
	if (player:GetAttribute("Crowned") == true) == on then
		return
	end
	player:SetAttribute("Crowned", on)
	self:Apply(player)
end

function CharacterDecor:Init(services)
	S = services
	if not S.DataManager then
		return -- DataManager failed to load: everyone wears the defaults
	end
	-- If saved cosmetics arrive after the character was dressed, redress.
	S.DataManager.ProfileLoaded:Connect(function(player)
		if player.Parent and player.Character then
			task.spawn(function()
				self:Apply(player)
			end)
		end
	end)
end

function CharacterDecor:PlayerAdded(player: Player)
	-- Main can call this twice for a player who joins while it is looping
	-- over the players already in the server: hook each player only once.
	if connections[player] then
		return
	end
	local function dress()
		-- Wait for saved cosmetics (falls back to defaults if slow).
		if S.DataManager then
			S.DataManager:WaitForProfile(player, 8)
		end
		task.wait(0.2)
		if not player.Parent then
			return -- left while we waited; the character is being destroyed
		end
		self:Apply(player)
	end
	connections[player] = {
		player.CharacterAppearanceLoaded:Connect(function()
			task.spawn(dress)
		end),
	}
	if player.Character then
		task.spawn(dress)
	end
end

function CharacterDecor:PlayerRemoving(player: Player)
	local list = connections[player]
	connections[player] = nil
	if list then
		for _, connection in ipairs(list) do
			connection:Disconnect()
		end
	end
end

return CharacterDecor
