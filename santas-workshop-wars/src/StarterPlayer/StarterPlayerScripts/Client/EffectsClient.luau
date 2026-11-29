--[[
	EffectsClient  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > EffectsClient

	Every one-shot visual, played locally when the server sends an Effect:
	  * Presents that pop open with confetti and sparkles on purchases.
	  * Hit sparks, snow puffs when units fall, sparkles when units spawn,
	    candy-cane darts for Gingerbread Archers, Krampus slams.
	  * Santa's sleigh flying across the sky with a sparkle trail and bells.
	  * Fireworks + a snowfall burst when the round winner is announced.
	  * A glowing path of lights guiding new players to their workshop.
	  * Little presents riding the conveyor belts, and buy-button price colors.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local EffectsClient = {}

local Client
local player = Players.LocalPlayer
local fxFolder: Folder
local emitterPool: { [string]: { Part: Part, Emitter: ParticleEmitter } } = {}

local FESTIVE = {
	Color3.fromRGB(255, 60, 70),
	Color3.fromRGB(60, 230, 110),
	Color3.fromRGB(255, 210, 70),
	Color3.fromRGB(245, 245, 255),
	Color3.fromRGB(90, 170, 255),
	Color3.fromRGB(255, 120, 210),
}

local MAX_DISTANCE = 260

local function quality()
	return Client.GraphicsSettings:Get()
end

-- Calls into sibling client modules. ClientMain skips a module that failed to
-- load, and one missing module must not abort a whole effect (that would
-- leak its parts or stop the rest of a hit batch).
local function playSound(key: string)
	local music = Client.MusicController
	if music then
		music:Play(key)
	end
end

local function shakeAt(position: Vector3, intensity: number, duration: number, range: number)
	local camera = Client.CameraFX
	if camera then
		camera:ShakeAt(position, intensity, duration, range)
	end
end

-- Waits (in a background thread) until `name` appears. On a slow phone the
-- big generated map can take longer than any fixed timeout to replicate, and
-- giving up meant price colors / machine pop-ins never worked that session.
local function waitForever(parent: Instance, name: string): Instance
	local child = parent:FindFirstChild(name)
	while not child do
		child = parent:WaitForChild(name, 30)
	end
	return child
end

local function cameraPosition(): Vector3
	local camera = Workspace.CurrentCamera
	if camera then
		return camera.CFrame.Position
	end
	return Vector3.zero
end

local function isNear(pos: Vector3): boolean
	return (pos - cameraPosition()).Magnitude <= MAX_DISTANCE
end

local function localPart(props: { [string]: any }): Part
	local p: any = Instance.new("Part")
	p.Anchored = true
	p.CanCollide = false
	p.CanQuery = false
	p.CanTouch = false
	p.CastShadow = false
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	for key, value in pairs(props) do
		if key ~= "Parent" then
			p[key] = value
		end
	end
	p.Parent = props.Parent or fxFolder -- Parent last
	return p
end

--------------------------------------------------------------------------
-- Particle burst pool (one invisible part + emitter per effect and color)
--------------------------------------------------------------------------
local PRESETS = {
	Hit = function(e: ParticleEmitter)
		e.Texture = Config.Textures.Sparkle
		e.Lifetime = NumberRange.new(0.25, 0.45)
		e.Speed = NumberRange.new(8, 14)
		e.SpreadAngle = Vector2.new(180, 180)
		e.LightEmission = 1
		e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.6), NumberSequenceKeypoint.new(1, 0) })
	end,
	Puff = function(e: ParticleEmitter)
		e.Texture = Config.Textures.Snow
		e.Lifetime = NumberRange.new(0.8, 1.3)
		e.Speed = NumberRange.new(3, 8)
		e.SpreadAngle = Vector2.new(180, 180)
		e.Drag = 2
		e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1.4), NumberSequenceKeypoint.new(1, 3.2) })
		e.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.15), NumberSequenceKeypoint.new(1, 1) })
	end,
	Sparkle = function(e: ParticleEmitter)
		e.Texture = Config.Textures.Sparkle
		e.Lifetime = NumberRange.new(0.6, 1.2)
		e.Speed = NumberRange.new(3, 7)
		e.SpreadAngle = Vector2.new(180, 180)
		e.Acceleration = Vector3.new(0, 4, 0)
		e.LightEmission = 1
		e.Drag = 1
		e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.7), NumberSequenceKeypoint.new(1, 0) })
	end,
	Confetti = function(e: ParticleEmitter)
		e.Texture = Config.Textures.Confetti
		e.Lifetime = NumberRange.new(1.6, 2.6)
		e.Speed = NumberRange.new(16, 26)
		e.SpreadAngle = Vector2.new(45, 45)
		e.EmissionDirection = Enum.NormalId.Top
		e.Acceleration = Vector3.new(0, -26, 0)
		e.Drag = 1.6
		e.RotSpeed = NumberRange.new(-300, 300)
		e.Rotation = NumberRange.new(0, 360)
		e.LightEmission = 0.5
		e.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.45), NumberSequenceKeypoint.new(1, 0.3) })
	end,
}

local function getEmitter(kind: string, color: Color3?): ParticleEmitter
	local c = color or Color3.new(1, 1, 1)
	local key = kind .. ":" .. c:ToHex()
	local entry = emitterPool[key]
	if not entry then
		local part = localPart({ Name = "Pool_" .. key, Size = Vector3.new(0.2, 0.2, 0.2), Transparency = 1 })
		local emitter = Instance.new("ParticleEmitter")
		emitter.Rate = 0
		local preset = PRESETS[kind] or PRESETS.Sparkle
		preset(emitter)
		emitter.Color = ColorSequence.new(c)
		emitter.Parent = part
		entry = { Part = part, Emitter = emitter }
		emitterPool[key] = entry
	end
	return entry.Emitter
end

local function burst(kind: string, pos: Vector3, count: number, color: Color3?)
	if not isNear(pos) then
		return
	end
	local emitter = getEmitter(kind, color)
	local part = emitter.Parent :: Part
	part.CFrame = CFrame.new(pos)
	emitter:Emit(count)
end

--------------------------------------------------------------------------
-- Purchase: a present pops open with confetti
--------------------------------------------------------------------------
local function presentPop(pos: Vector3, color: Color3?)
	if not isNear(pos) then
		return
	end
	local boxColor = color or FESTIVE[math.random(1, #FESTIVE)]
	local box = localPart({ Size = Vector3.new(0.4, 0.4, 0.4), CFrame = CFrame.new(pos), Color = boxColor, Material = Enum.Material.SmoothPlastic })
	local lid = localPart({ Size = Vector3.new(0.5, 0.2, 0.5), CFrame = CFrame.new(pos + Vector3.new(0, 0.3, 0)), Color = Color3.fromRGB(255, 205, 70), Material = Enum.Material.SmoothPlastic })
	local grow = TweenInfo.new(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
	TweenService:Create(box, grow, { Size = Vector3.new(2.6, 2.6, 2.6) }):Play()
	TweenService:Create(lid, grow, { Size = Vector3.new(3, 0.6, 3), CFrame = CFrame.new(pos + Vector3.new(0, 1.6, 0)) }):Play()

	task.delay(0.3, function()
		local preset = quality()
		for i = 1, 4 do
			burst("Confetti", pos + Vector3.new(0, 1.5, 0), math.ceil(preset.ConfettiCount / 4), FESTIVE[(i + math.random(0, 5)) % #FESTIVE + 1])
		end
		burst("Sparkle", pos + Vector3.new(0, 1.5, 0), 20, Color3.fromRGB(255, 230, 150))
		local fly = TweenInfo.new(0.8, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
		TweenService:Create(lid, fly, {
			CFrame = CFrame.new(pos + Vector3.new(math.random(-2, 2), 7, math.random(-2, 2))) * CFrame.Angles(math.random() * 3, 0, math.random() * 3),
			Transparency = 1,
		}):Play()
		TweenService:Create(box, TweenInfo.new(0.6, Enum.EasingStyle.Back, Enum.EasingDirection.In), {
			Size = Vector3.new(0.2, 0.2, 0.2),
			Transparency = 1,
		}):Play()
		playSound("GiftPop")
		task.wait(0.9)
		box:Destroy()
		lid:Destroy()
	end)
end

-- Public particle burst (used by SocialClient emotes).
function EffectsClient:Burst(kind: string, pos: Vector3, count: number, color: Color3?)
	if kind == "Confetti" then
		for i = 1, 3 do
			burst("Confetti", pos, math.ceil(count / 3), FESTIVE[(i * 2) % #FESTIVE + 1])
		end
	else
		burst(kind, pos, count, color)
	end
end

function EffectsClient:LocalConfetti()
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		presentPop(root.Position + Vector3.new(0, 3, 0), nil)
	end
end

--------------------------------------------------------------------------
-- Gingerbread archer dart
--------------------------------------------------------------------------
local function dart(from: Vector3, to: Vector3, travel: number)
	if not isNear(from) then
		return
	end
	local direction = to - from
	if direction.Magnitude < 0.5 then
		return
	end
	local p = localPart({
		Size = Vector3.new(0.25, 0.25, 1.4),
		CFrame = CFrame.lookAt(from, to),
		Color = Color3.fromRGB(220, 30, 50),
		Material = Enum.Material.Neon,
	})
	local tip = localPart({
		Size = Vector3.new(0.3, 0.3, 0.4),
		CFrame = CFrame.lookAt(from, to) * CFrame.new(0, 0, -0.8),
		Color = Color3.new(1, 1, 1),
		Material = Enum.Material.Neon,
	})
	local info = TweenInfo.new(math.max(0.05, travel), Enum.EasingStyle.Linear)
	TweenService:Create(p, info, { CFrame = CFrame.lookAt(to, to + direction) }):Play()
	TweenService:Create(tip, info, { CFrame = CFrame.lookAt(to, to + direction) * CFrame.new(0, 0, -0.8) }):Play()
	task.delay(travel + 0.05, function()
		p:Destroy()
		tip:Destroy()
	end)
end

--------------------------------------------------------------------------
-- Santa's sleigh
--------------------------------------------------------------------------
local function buildSleigh(): Model
	local models = ReplicatedStorage:FindFirstChild("Models")
	local custom = models and models:FindFirstChild("Sleigh")
	if custom and custom:IsA("Model") then
		local clone = custom:Clone()
		-- It is flown with PivotTo: unanchored or colliding parts would fall
		-- apart or shove players around.
		for _, d in ipairs(clone:GetDescendants()) do
			if d:IsA("BasePart") then
				d.Anchored = true
				d.CanCollide = false
				d.CanTouch = false
				d.CanQuery = false
			end
		end
		return clone
	end

	local sleigh = Instance.new("Model")
	sleigh.Name = "SantaSleigh"
	local function add(size: Vector3, offset: CFrame, color: Color3, material: Enum.Material?, shape: Enum.PartType?)
		local p = localPart({ Size = size, CFrame = offset, Color = color, Material = material or Enum.Material.SmoothPlastic, Parent = sleigh })
		if shape then
			p.Shape = shape
		end
		return p
	end
	local red = Color3.fromRGB(200, 25, 40)
	local gold = Color3.fromRGB(255, 205, 70)
	local brown = Color3.fromRGB(130, 85, 50)

	local body = add(Vector3.new(5, 3, 8), CFrame.new(0, 2, 0), red)
	body.Name = "Body"
	sleigh.PrimaryPart = body
	add(Vector3.new(5.2, 0.4, 8.2), CFrame.new(0, 3.5, 0), gold, Enum.Material.Metal)
	add(Vector3.new(5, 3, 1), CFrame.new(0, 4, 3.6), red)
	for _, x in ipairs({ -2.2, 2.2 }) do
		add(Vector3.new(0.3, 0.3, 10), CFrame.new(x, 0.2, -0.6), gold, Enum.Material.Metal)
		add(Vector3.new(0.3, 1.4, 0.3), CFrame.new(x, 0.9, -5.2) * CFrame.Angles(0.6, 0, 0), gold, Enum.Material.Metal)
	end
	-- Santa
	add(Vector3.new(2.6, 2.6, 2.6), CFrame.new(0, 4.8, 1.5), red, Enum.Material.Fabric, Enum.PartType.Ball)
	add(Vector3.new(1.6, 1.6, 1.6), CFrame.new(0, 6.6, 1.3), Color3.fromRGB(255, 214, 180), nil, Enum.PartType.Ball)
	add(Vector3.new(1.5, 1.2, 0.6), CFrame.new(0, 6.0, 0.6), Color3.new(1, 1, 1), Enum.Material.Fabric)
	add(Vector3.new(1.8, 0.4, 1.8), CFrame.new(0, 7.3, 1.3), Color3.new(1, 1, 1), Enum.Material.Fabric)
	add(Vector3.new(1.2, 1, 1.2), CFrame.new(0, 7.9, 1.4), red, Enum.Material.Fabric)
	add(Vector3.new(2.6, 2.6, 2.6), CFrame.new(1.2, 4.6, 3.2), brown, Enum.Material.Fabric, Enum.PartType.Ball) -- toy sack
	-- Reindeer
	for row = 1, 2 do
		for _, x in ipairs({ -1.4, 1.4 }) do
			local z = -7 - row * 5
			add(Vector3.new(1.4, 1.4, 3), CFrame.new(x, 2.5, z), brown)
			add(Vector3.new(0.9, 0.9, 1.2), CFrame.new(x, 3.6, z - 1.8), brown)
			for _, side in ipairs({ -0.3, 0.3 }) do
				add(Vector3.new(0.15, 1.2, 0.15), CFrame.new(x + side, 4.5, z - 1.6) * CFrame.Angles(0, 0, side * -1.2), Color3.fromRGB(90, 58, 34))
			end
			for _, legZ in ipairs({ -1, 1 }) do
				add(Vector3.new(0.3, 1.4, 0.3), CFrame.new(x, 1.3, z + legZ), brown)
			end
			if row == 2 then
				local nose = add(Vector3.new(0.45, 0.45, 0.45), CFrame.new(x, 3.5, z - 2.45), Color3.fromRGB(255, 40, 40), Enum.Material.Neon, Enum.PartType.Ball)
				local light = Instance.new("PointLight")
				light.Color = Color3.fromRGB(255, 60, 60)
				light.Range = 16
				light.Brightness = 2
				light.Parent = nose
			end
		end
	end
	add(Vector3.new(0.12, 0.12, 12), CFrame.new(-1.2, 3, -9), gold, Enum.Material.Neon)
	add(Vector3.new(0.12, 0.12, 12), CFrame.new(1.2, 3, -9), gold, Enum.Material.Neon)

	local glow = Instance.new("PointLight")
	glow.Color = Color3.fromRGB(255, 220, 140)
	glow.Range = 30
	glow.Brightness = 2
	glow.Parent = body
	local trail = Instance.new("ParticleEmitter")
	trail.Texture = Config.Textures.Sparkle
	trail.Rate = 40
	trail.Lifetime = NumberRange.new(2, 3)
	trail.Speed = NumberRange.new(0.5, 2)
	trail.SpreadAngle = Vector2.new(180, 180)
	trail.Acceleration = Vector3.new(0, -3, 0)
	trail.LightEmission = 1
	trail.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1), NumberSequenceKeypoint.new(1, 0) })
	trail.Color = ColorSequence.new(Color3.fromRGB(255, 230, 150), Color3.fromRGB(180, 220, 255))
	trail.Parent = body
	return sleigh
end

local function flySleigh(data)
	if type(data) ~= "table" then
		return
	end
	local start, finish = data.Start, data.Finish
	if typeof(start) ~= "Vector3" or typeof(finish) ~= "Vector3" then
		return
	end
	local duration = math.max(1, tonumber(data.Duration) or 18)
	local flat = Vector3.new(finish.X - start.X, 0, finish.Z - start.Z)
	if flat.Magnitude < 1 then
		return -- no direction to face (lookAt would give a NaN CFrame)
	end
	local direction = flat.Unit
	local sleigh = buildSleigh()
	sleigh.Parent = fxFolder
	-- A hand-built sleigh may have no PrimaryPart: hang the bells on any part.
	local bellPart = sleigh.PrimaryPart or sleigh:FindFirstChildWhichIsA("BasePart", true)
	local bells = Util.MakeSound("SleighBells", bellPart, {
		Looped = true,
		RollOffMaxDistance = 700,
		RollOffMinDistance = 60,
	})
	if bells and Client.GraphicsSettings.Sfx then
		bells:Play()
	end
	local began = os.clock()
	local connection
	connection = RunService.RenderStepped:Connect(function()
		local alpha = (os.clock() - began) / duration
		if alpha >= 1 then
			connection:Disconnect()
			sleigh:Destroy()
			return
		end
		local pos = start:Lerp(finish, alpha) + Vector3.new(0, math.sin(alpha * math.pi * 6) * 3, 0)
		sleigh:PivotTo(CFrame.lookAt(pos, pos + direction))
	end)
end

--------------------------------------------------------------------------
-- Fireworks
--------------------------------------------------------------------------
local function firework(base: Vector3)
	local color = FESTIVE[math.random(1, #FESTIVE)]
	local rocket = localPart({ Size = Vector3.new(0.6, 1.4, 0.6), CFrame = CFrame.new(base), Color = color, Material = Enum.Material.Neon })
	local height = Util.RandomRange(55, 85)
	local topPos = base + Vector3.new(Util.RandomRange(-8, 8), height, Util.RandomRange(-8, 8))
	local rise = TweenService:Create(rocket, TweenInfo.new(1.1, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { CFrame = CFrame.new(topPos) })
	rise:Play()
	rise.Completed:Wait()

	rocket.Transparency = 1
	local emitter = Instance.new("ParticleEmitter")
	emitter.Texture = Config.Textures.Sparkle
	emitter.Rate = 0
	emitter.Lifetime = NumberRange.new(1.2, 1.9)
	emitter.Speed = NumberRange.new(24, 38)
	emitter.SpreadAngle = Vector2.new(180, 180)
	emitter.Drag = 2.2
	emitter.Acceleration = Vector3.new(0, -8, 0)
	emitter.LightEmission = 1
	emitter.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1.4), NumberSequenceKeypoint.new(1, 0) })
	emitter.Color = ColorSequence.new(color, Color3.new(1, 1, 1))
	emitter.Parent = rocket
	emitter:Emit(70)
	local flash = Instance.new("PointLight")
	flash.Color = color
	flash.Range = 60
	flash.Brightness = 6
	flash.Parent = rocket
	TweenService:Create(flash, TweenInfo.new(1.2), { Brightness = 0 }):Play()
	playSound("Fireworks")
	task.delay(2.5, function()
		rocket:Destroy()
	end)
end

local function celebrate()
	local map = Workspace:FindFirstChild("Map")
	local center = Vector3.new(0, Config.Map.GroundY, 0)
	local plaza = map and map:FindFirstChild("FrozenStarPlaza")
	if plaza and plaza:IsA("BasePart") then
		center = Vector3.new(plaza.Position.X, Config.Map.GroundY, plaza.Position.Z)
	end
	if Client.AtmosphereClient then
		Client.AtmosphereClient:SnowBurst(8)
	end
	local rockets = quality().FireworkRockets
	for i = 1, rockets do
		task.delay(i * 0.45 + math.random() * 0.3, function()
			local angle = math.random() * math.pi * 2
			local r = Util.RandomRange(15, 40)
			firework(center + Vector3.new(math.cos(angle) * r, 2, math.sin(angle) * r))
		end)
	end
end

--------------------------------------------------------------------------
-- Guide path to your workshop
--------------------------------------------------------------------------
local guideFolder: Folder? = nil

local function clearGuide()
	if guideFolder then
		guideFolder:Destroy()
		guideFolder = nil
	end
end

local function showGuide(_plotIndex: number, target: Vector3)
	clearGuide()
	local character = player.Character or player.CharacterAdded:Wait()
	local root = character:WaitForChild("HumanoidRootPart", 10) :: BasePart?
	if not root then
		return
	end
	local start = root.Position
	local distance = Util.FlatDistance(start, target)
	if distance < 40 then
		return
	end

	local folder = Instance.new("Folder")
	folder.Name = "GuidePath"
	folder.Parent = fxFolder
	guideFolder = folder
	local color = player:GetAttribute("PlotColor") or Color3.fromRGB(255, 205, 70)

	local orbs = {}
	local count = math.min(70, math.floor(distance / 5))
	for i = 1, count do
		local p = start:Lerp(target, i / count)
		local orb = localPart({
			Shape = Enum.PartType.Ball,
			Size = Vector3.new(0.9, 0.9, 0.9),
			CFrame = CFrame.new(p.X, Config.Map.GroundY + 1, p.Z),
			Color = color,
			Material = Enum.Material.Neon,
			Parent = folder,
		})
		if i % 6 == 0 then
			local light = Instance.new("PointLight")
			light.Color = color
			light.Range = 8
			light.Brightness = 1.5
			light.Parent = orb
		end
		table.insert(orbs, orb)
	end

	-- A glowing beacon over your workshop.
	local beacon = localPart({
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(60, 3, 3),
		CFrame = CFrame.new(target.X, Config.Map.GroundY + 30, target.Z) * CFrame.Angles(0, 0, math.pi / 2),
		Color = color,
		Material = Enum.Material.Neon,
		Transparency = 0.55,
		Parent = folder,
	})
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(18, 0, 4, 0)
	gui.StudsOffsetWorldSpace = Vector3.new(0, 34, 0)
	gui.AlwaysOnTop = true
	gui.LightInfluence = 0
	gui.Parent = beacon
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = "🏠 Your Workshop! 🎄"
	label.TextScaled = true
	label.Font = Enum.Font.LuckiestGuy
	label.TextColor3 = color
	label.TextStrokeTransparency = 0
	label.Parent = gui

	if Client.UIController then
		Client.UIController:Notify({
			Title = "Ho Ho Ho!",
			Text = "Follow the glowing lights to your workshop! 🏠",
			Kind = "info",
		})
	end

	local began = os.clock()
	local connection
	connection = RunService.RenderStepped:Connect(function()
		local t = os.clock()
		local character2 = player.Character
		local root2 = character2 and character2:FindFirstChild("HumanoidRootPart")
		local done = not folder.Parent or t - began > 90
		if root2 and root2:IsA("BasePart") and Util.FlatDistance(root2.Position, target) < 18 then
			done = true
		end
		if done then
			connection:Disconnect()
			if guideFolder == folder then
				clearGuide()
			end
			return
		end
		for i, orb in ipairs(orbs) do
			orb.Transparency = 0.15 + 0.6 * (0.5 + 0.5 * math.sin(t * 6 - i * 0.45))
		end
	end)
end

--------------------------------------------------------------------------
-- Conveyor presents + buy-button price colors
--------------------------------------------------------------------------
local function conveyorStep()
	local map = Workspace:FindFirstChild("Map")
	local plots = map and map:FindFirstChild("Plots")
	if not plots or not quality().ConveyorPresents then
		return
	end
	local camPos = cameraPosition()
	for _, plot in ipairs(plots:GetChildren()) do
		local items = plot:FindFirstChild("Items")
		local conveyor = items and items:FindFirstChild("Conveyor")
		local belt = conveyor and conveyor:FindFirstChild("Belt", true)
		if belt and belt:IsA("BasePart") and (belt.Position - camPos).Magnitude < 170 then
			local a = belt:FindFirstChild("BeltStart")
			local b = belt:FindFirstChild("BeltEnd")
			if a and b and a:IsA("Attachment") and b:IsA("Attachment") then
				local s = Util.RandomRange(0.9, 1.4)
				local gift = localPart({
					Size = Vector3.new(s, s, s),
					CFrame = CFrame.new(a.WorldPosition + Vector3.new(0, s / 2 - 0.6, 0)) * belt.CFrame.Rotation,
					Color = FESTIVE[math.random(1, #FESTIVE)],
					Material = Enum.Material.SmoothPlastic,
				})
				local ribbon = localPart({
					Size = Vector3.new(s * 0.25, s + 0.05, s + 0.05),
					CFrame = gift.CFrame,
					Color = Color3.fromRGB(255, 205, 70),
					Material = Enum.Material.SmoothPlastic,
				})
				local info = TweenInfo.new(3.2, Enum.EasingStyle.Linear)
				local endCF = CFrame.new(b.WorldPosition + Vector3.new(0, s / 2 - 0.6, 0)) * belt.CFrame.Rotation
				TweenService:Create(gift, info, { CFrame = endCF }):Play()
				TweenService:Create(ribbon, info, { CFrame = endCF }):Play()
				task.delay(3.2, function()
					gift:Destroy()
					ribbon:Destroy()
				end)
			end
		end
	end
end

-- Your plot is the one PlotManager stamped with OwnerId = your UserId
-- (hand-built maps don't have to name plots "Plot<Index>").
local function findMyPlot(plots: Instance?): Instance?
	if not plots then
		return nil
	end
	for _, plot in ipairs(plots:GetChildren()) do
		if plot:GetAttribute("OwnerId") == player.UserId then
			return plot
		end
	end
	return nil
end

local function updateButtonColors()
	local map = Workspace:FindFirstChild("Map")
	local plot = findMyPlot(map and map:FindFirstChild("Plots"))
	local buttons = plot and plot:FindFirstChild("Buttons")
	if not buttons then
		return
	end
	local cash = player:GetAttribute("Cash") or 0
	for _, button in ipairs(buttons:GetChildren()) do
		local pad = button:FindFirstChild("Pad", true)
		local cost = pad and pad:GetAttribute("Cost")
		local label = pad and pad:FindFirstChild("CostLabel", true)
		if cost and label and label:IsA("TextLabel") then
			if cash >= cost then
				label.TextColor3 = Color3.fromRGB(120, 255, 140)
			else
				label.TextColor3 = Color3.fromRGB(255, 110, 110)
			end
		end
	end
end

local function watchOwnButtons()
	local map = waitForever(Workspace, "Map")
	local plots = waitForever(map, "Plots")
	local connection: RBXScriptConnection? = nil
	local function hook()
		if connection then
			connection:Disconnect()
			connection = nil
		end
		local plot = findMyPlot(plots)
		local buttons = plot and plot:FindFirstChild("Buttons")
		if buttons then
			connection = buttons.ChildAdded:Connect(function()
				task.wait(0.1)
				updateButtonColors()
			end)
		end
		updateButtonColors()
	end
	player:GetAttributeChangedSignal("PlotIndex"):Connect(hook)
	player:GetAttributeChangedSignal("Cash"):Connect(updateButtonColors)
	-- Ownership lives on the plot (OwnerId): re-hook when any plot changes hands.
	local function watchOwner(plot: Instance)
		plot:GetAttributeChangedSignal("OwnerId"):Connect(hook)
	end
	for _, plot in ipairs(plots:GetChildren()) do
		watchOwner(plot)
	end
	plots.ChildAdded:Connect(function(plot)
		watchOwner(plot)
		hook()
	end)
	hook()
end

--------------------------------------------------------------------------
-- Effect dispatcher
--------------------------------------------------------------------------
--------------------------------------------------------------------------
-- Floating damage numbers (pooled count, capped per quality preset)
--------------------------------------------------------------------------
local activeNumbers = 0

local function damageNumber(pos: Vector3, amount: number, color: Color3?)
	if amount <= 0 or activeNumbers >= quality().DamageNumbers then
		return
	end
	if (pos - cameraPosition()).Magnitude > 85 then
		return
	end
	activeNumbers += 1
	local big = amount >= Config.Units.BigHitDamage
	local start = pos + Vector3.new(Util.RandomRange(-1.2, 1.2), 4, Util.RandomRange(-1.2, 1.2))
	local anchor = localPart({ Size = Vector3.new(0.2, 0.2, 0.2), CFrame = CFrame.new(start), Transparency = 1 })
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(80, 36)
	gui.AlwaysOnTop = true
	gui.LightInfluence = 0
	gui.MaxDistance = 90
	gui.Parent = anchor
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = tostring(math.floor(amount))
	label.Font = Enum.Font.LuckiestGuy
	label.TextScaled = true
	label.TextColor3 = Color3.new(1, 1, 1)
	if big then
		label.Text = tostring(math.floor(amount)) .. "!"
		label.TextColor3 = Color3.fromRGB(255, 210, 70)
		gui.Size = UDim2.fromOffset(120, 54)
	end
	label.TextStrokeTransparency = 0
	label.TextStrokeColor3 = (color and Util.Darken(color, 0.4)) or Color3.new(0, 0, 0)
	label.Parent = gui
	local scale = Instance.new("UIScale")
	scale.Scale = 0.4
	scale.Parent = label
	TweenService:Create(scale, TweenInfo.new(0.18, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
	TweenService:Create(anchor, TweenInfo.new(0.9, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		CFrame = CFrame.new(start + Vector3.new(0, 3.5, 0)),
	}):Play()
	TweenService:Create(label, TweenInfo.new(0.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In, 0, false, 0.4), {
		TextTransparency = 1,
		TextStrokeTransparency = 1,
	}):Play()
	task.delay(0.95, function()
		anchor:Destroy()
		activeNumbers -= 1
	end)
end

--------------------------------------------------------------------------
-- Machines rise out of the snow when bought (local animation only)
--------------------------------------------------------------------------
local function popIn(model: Instance)
	if not model:IsA("Model") then
		return
	end
	task.wait() -- let all descendants replicate
	local pivot = model:GetPivot()
	if (pivot.Position - cameraPosition()).Magnitude > 200 then
		return
	end
	local parts = {}
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("BasePart") and d.Anchored then
			table.insert(parts, d)
			if #parts > 150 then
				return -- too big to animate cheaply
			end
		end
	end
	for i, part in ipairs(parts) do
		local target = part.CFrame
		part.CFrame = target - Vector3.new(0, 6, 0)
		local info = TweenInfo.new(0.55, Enum.EasingStyle.Back, Enum.EasingDirection.Out, 0, false, (i % 12) * 0.02)
		TweenService:Create(part, info, { CFrame = target }):Play()
	end
	shakeAt(pivot.Position, 0.25, 0.3, 60)
end

local function watchMachines()
	local map = waitForever(Workspace, "Map")
	local plots = waitForever(map, "Plots")
	-- Plots can still be replicating: watch each one in its own thread (no
	-- serial 10 s waits) and also catch plots that arrive later.
	local watched: { [Instance]: boolean } = {}
	local function watchPlot(plot: Instance)
		if watched[plot] then
			return
		end
		watched[plot] = true
		local items = plot:WaitForChild("Items", 10)
		if items then
			items.ChildAdded:Connect(function(child)
				task.spawn(popIn, child)
			end)
		end
	end
	plots.ChildAdded:Connect(function(plot)
		task.spawn(watchPlot, plot)
	end)
	for _, plot in ipairs(plots:GetChildren()) do
		task.spawn(watchPlot, plot)
	end
end

local function onBatch(list)
	if type(list) ~= "table" then
		return
	end
	for _, entry in ipairs(list) do
		local kind, a, b, c = entry[1], entry[2], entry[3], entry[4]
		if kind == "Hit" and typeof(a) == "Vector3" then
			burst("Hit", a + Vector3.new(0, 2, 0), 8, b)
			local amount = tonumber(c) or 0
			damageNumber(a, amount, b)
			if amount >= Config.Units.BigHitDamage then
				shakeAt(a, 0.35, 0.25, 45)
			end
		elseif kind == "Puff" and typeof(a) == "Vector3" then
			burst("Puff", a, 18, nil)
			burst("Sparkle", a, 10, b)
		elseif kind == "Spawn" and typeof(a) == "Vector3" then
			burst("Sparkle", a, 14, b)
		elseif kind == "Dart" and typeof(a) == "Vector3" and typeof(b) == "Vector3" then
			dart(a, b, tonumber(c) or 0.3)
		elseif kind == "Charge" and typeof(a) == "Vector3" then
			burst("Sparkle", a + Vector3.new(0, 2, 0), 24, Color3.fromRGB(255, 205, 70))
		elseif kind == "Slam" and typeof(a) == "Vector3" then
			burst("Puff", a, 30, nil)
			shakeAt(a, 0.6, 0.4, 60)
		end
	end
end

function EffectsClient:Init(client)
	Client = client
	fxFolder = Instance.new("Folder")
	fxFolder.Name = "SWW_Effects"
	fxFolder.Parent = Workspace
end

function EffectsClient:Start()
	Remotes.Event("Effect").OnClientEvent:Connect(function(kind, data)
		if kind == "Batch" then
			onBatch(data)
		elseif kind == "Confetti" and type(data) == "table" and typeof(data.Position) == "Vector3" then
			presentPop(data.Position, data.Color)
		elseif kind == "Coins" and type(data) == "table" and typeof(data.Position) == "Vector3" then
			burst("Sparkle", data.Position, 30, Color3.fromRGB(255, 205, 70))
			burst("Confetti", data.Position, 12, Color3.fromRGB(255, 205, 70))
		elseif kind == "Sleigh" then
			flySleigh(data)
		elseif kind == "Rebirth" and type(data) == "table" and typeof(data.Position) == "Vector3" then
			presentPop(data.Position + Vector3.new(0, 3, 0), data.Color)
			burst("Sparkle", data.Position + Vector3.new(0, 4, 0), 60, Color3.fromRGB(200, 170, 255))
			for i = 1, 3 do
				task.delay(i * 0.3, firework, data.Position + Vector3.new(math.random(-10, 10), 1, math.random(-10, 10)))
			end
			shakeAt(data.Position, 0.5, 0.6, 120)
		elseif kind == "Fireworks" then
			celebrate()
		end
	end)
	Remotes.Event("RoundEnded").OnClientEvent:Connect(celebrate)
	Remotes.Event("PlotAssigned").OnClientEvent:Connect(function(index, position)
		if typeof(position) == "Vector3" then
			task.spawn(showGuide, index, position)
		end
	end)

	task.spawn(watchOwnButtons)
	task.spawn(watchMachines)
	task.spawn(function()
		while true do
			task.wait(1.3)
			local ok, err = pcall(conveyorStep)
			if not ok then
				warn("[EffectsClient] " .. tostring(err))
			end
		end
	end)
end

return EffectsClient
