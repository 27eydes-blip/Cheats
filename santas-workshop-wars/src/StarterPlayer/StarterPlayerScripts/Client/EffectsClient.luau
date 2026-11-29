--[[
	EffectsClient  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > EffectsClient

	Every one-shot visual, played locally when the server sends an Effect:
	  * Presents that pop open with confetti and sparkles on purchases.
	  * Hit sparks, snow puffs when units fall, sparkles when units spawn,
	    candy-cane darts for Gingerbread Archers, Krampus slams.
	  * Ice Witch bolts, ice-shard hits and chimes; Nutcracker jaw clacks
	    and their stiff toy-soldier march (Motor6D.Transform, local only).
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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local EffectsClient = {}

local Client
local player = Players.LocalPlayer
local fxFolder: Folder
local emitterPool: { [string]: { Emitters: { ParticleEmitter }, Next: number } } = {}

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
		p[key] = value
	end
	p.Parent = props.Parent or fxFolder
	return p
end

--------------------------------------------------------------------------
-- Particle burst pool (a few invisible parts + emitters per effect and color)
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
	Ice = function(e: ParticleEmitter)
		e.Texture = Config.Textures.Sparkle
		e.Lifetime = NumberRange.new(0.3, 0.6)
		e.Speed = NumberRange.new(5, 10)
		e.SpreadAngle = Vector2.new(180, 180)
		e.LightEmission = 1
		e.Drag = 3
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

-- Emit() only queues particles; they appear where the part is at the next
-- render step. One server batch can ask for several bursts of the same kind
-- and color in one frame, so each key cycles through a small ring of emitters
-- instead of moving a single one (all bursts would land on the last spot).
local POOL_RING = 6

local function getEmitter(kind: string, color: Color3?): ParticleEmitter
	local c = color or Color3.new(1, 1, 1)
	local key = kind .. ":" .. c:ToHex()
	local entry = emitterPool[key]
	if not entry then
		entry = { Emitters = {}, Next = 0 }
		emitterPool[key] = entry
	end
	entry.Next = entry.Next % POOL_RING + 1
	local emitter = entry.Emitters[entry.Next]
	if not emitter then
		local part = localPart({ Name = "Pool_" .. key, Size = Vector3.new(0.2, 0.2, 0.2), Transparency = 1 })
		emitter = Instance.new("ParticleEmitter")
		emitter.Rate = 0
		PRESETS[kind](emitter)
		emitter.Color = ColorSequence.new(c)
		emitter.Parent = part
		entry.Emitters[entry.Next] = emitter
	end
	return emitter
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
		Client.MusicController:Play("GiftPop")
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

-- Capture-effect cosmetic (Config.ZoneEffects) over the plaza: coloured
-- confetti + sparkles, and an expanding glowing ring for some effects.
function EffectsClient:ZoneBurst(pos: Vector3, fxId: string)
	local fx = Config.ZoneEffects[fxId]
	if not fx or not isNear(pos) then
		return
	end
	local count = quality().ConfettiCount
	for i, color in ipairs(fx.Colors) do
		burst("Confetti", pos + Vector3.new(0, 6, 0), math.ceil(math.min(fx.Count, count * 2) / #fx.Colors), color)
		burst("Sparkle", pos + Vector3.new(0, 4 + i, 0), 12, color)
	end
	if fx.Ring and Client.GraphicsSettings.Quality ~= "Low" then
		local ring = localPart({
			Shape = Enum.PartType.Cylinder,
			Size = Vector3.new(0.3, 4, 4),
			CFrame = CFrame.new(pos + Vector3.new(0, 0.5, 0)) * CFrame.Angles(0, 0, math.pi / 2),
			Color = fx.Colors[1],
			Material = Enum.Material.Neon,
			Transparency = 0.2,
		})
		TweenService:Create(ring, TweenInfo.new(1.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
			Size = Vector3.new(0.3, Config.Map.PlazaRadius * 2.2, Config.Map.PlazaRadius * 2.2),
			Transparency = 1,
		}):Play()
		task.delay(1.3, function()
			ring:Destroy()
		end)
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
-- Ice Witch: bolt, ice-shard hit, chime
--------------------------------------------------------------------------
local ICE = Color3.fromRGB(150, 225, 255)
local lastSound: { [string]: number } = {}

-- Plays a short positional sound, at most once per `gap` seconds per key.
local function soundAt(key: string, pos: Vector3, gap: number)
	-- Respect the Sound Effects toggle, and build nothing for an empty slot.
	if not Client.GraphicsSettings.Sfx or not Util.IsSoundSet(key) then
		return
	end
	local now = os.clock()
	if now - (lastSound[key] or 0) < gap or (pos - cameraPosition()).Magnitude > 120 then
		return
	end
	lastSound[key] = now
	local anchor = localPart({ Size = Vector3.new(0.2, 0.2, 0.2), CFrame = CFrame.new(pos), Transparency = 1 })
	local sound = Util.MakeSound(key, anchor, { RollOffMaxDistance = 120 })
	if sound then
		sound:Play()
	end
	game:GetService("Debris"):AddItem(anchor, 2)
end

local function iceBolt(from: Vector3, to: Vector3, travel: number)
	if not isNear(from) then
		return
	end
	local direction = to - from
	if direction.Magnitude < 0.5 then
		return
	end
	local orb = localPart({
		Shape = Enum.PartType.Ball,
		Size = Vector3.new(0.8, 0.8, 0.8),
		CFrame = CFrame.new(from),
		Color = ICE,
		Material = Enum.Material.Neon,
	})
	local tail = localPart({
		Size = Vector3.new(0.3, 0.3, 1.6),
		CFrame = CFrame.lookAt(from, to) * CFrame.new(0, 0, 0.8),
		Color = Color3.fromRGB(225, 245, 255),
		Material = Enum.Material.Neon,
		Transparency = 0.3,
	})
	local info = TweenInfo.new(math.max(0.05, travel), Enum.EasingStyle.Linear)
	TweenService:Create(orb, info, { CFrame = CFrame.new(to) }):Play()
	TweenService:Create(tail, info, { CFrame = CFrame.lookAt(to, to + direction) * CFrame.new(0, 0, 0.8) }):Play()
	task.delay(travel + 0.05, function()
		orb:Destroy()
		tail:Destroy()
	end)
end

-- Ice shards burst out of the target (4 tiny parts on Medium/High).
local function iceHit(pos: Vector3, slowed: boolean)
	if not isNear(pos) then
		return
	end
	local at = pos + Vector3.new(0, 2, 0)
	burst("Ice", at, slowed and 14 or 6, ICE)
	soundAt("IceChime", at, 0.15)
	if Client.GraphicsSettings.Quality == "Low" or not slowed then
		return
	end
	for k = 1, 4 do
		local angle = k * math.pi / 2 + math.random() * 0.6
		local shard = localPart({
			Size = Vector3.new(0.25, 0.9, 0.25),
			CFrame = CFrame.new(at) * CFrame.Angles(math.random() * 3, angle, 0.6),
			Color = ICE,
			Material = Enum.Material.Ice,
			Transparency = 0.1,
		})
		local out = Vector3.new(math.cos(angle) * 2.2, 1.2 + math.random(), math.sin(angle) * 2.2)
		TweenService:Create(shard, TweenInfo.new(0.45, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
			CFrame = shard.CFrame + out,
			Transparency = 1,
		}):Play()
		task.delay(0.5, function()
			shard:Destroy()
		end)
	end
end

--------------------------------------------------------------------------
-- Nutcracker: stiff toy-soldier march + jaw clack (Motor6D.Transform)
--------------------------------------------------------------------------
type Marcher = { Root: BasePart, Joints: { [string]: Motor6D }, Phase: number, Clack: number }
local marchers: { [Model]: Marcher } = {}
local MARCH_DISTANCE = { Low = 50, Medium = 100, High = 140 }

local function addMarcher(model: Instance)
	if not model:IsA("Model") or model:GetAttribute("Anim") ~= "Nutcracker" or marchers[model] then
		return
	end
	local root = model.PrimaryPart or model:FindFirstChild("HumanoidRootPart")
	if not root or not root:IsA("BasePart") then
		return
	end
	local joints = {}
	for _, d in ipairs(model:GetDescendants()) do
		if d:IsA("Motor6D") then
			joints[d.Name] = d
		end
	end
	marchers[model] = { Root = root, Joints = joints, Phase = math.random() * math.pi * 2, Clack = -1 }
end

local function clack(model: any)
	if typeof(model) ~= "Instance" or not model:IsA("Model") then
		return
	end
	addMarcher(model)
	local marcher = marchers[model]
	if marcher and marcher.Root.Parent then
		marcher.Clack = os.clock()
		soundAt("NutcrackerClack", marcher.Root.Position, 0.12)
	end
end

local function animateMarchers(dt: number)
	if os.clock() < Client.CameraFX.HitStopUntil then
		return -- hit-stop: the toy soldiers freeze for a beat
	end
	local camera = cameraPosition()
	local limit = MARCH_DISTANCE[Client.GraphicsSettings.Quality] or 100
	local now = os.clock()
	for model, m in pairs(marchers) do
		if not model.Parent then
			marchers[model] = nil -- recycled to the pool; re-added when it spawns again
		elseif (m.Root.Position - camera).Magnitude <= limit then
			local velocity = m.Root.AssemblyLinearVelocity
			local walking = Vector3.new(velocity.X, 0, velocity.Z).Magnitude > 1.5
			local swing = 0
			if walking then
				m.Phase += dt * 7
				local s = math.sin(m.Phase)
				-- Snappy, straight-legged stride: hold at the ends, flick through the middle.
				swing = math.sign(s) * math.abs(s) ^ 0.35
			end
			local j = m.Joints
			if j.LegL then
				j.LegL.Transform = CFrame.Angles(swing * 0.42, 0, 0)
			end
			if j.LegR then
				j.LegR.Transform = CFrame.Angles(-swing * 0.42, 0, 0)
			end
			if j.ArmL then
				j.ArmL.Transform = CFrame.Angles(-swing * 0.32, 0, 0)
			end
			if j.ArmR then
				j.ArmR.Transform = CFrame.Angles(swing * 0.32, 0, 0)
			end
			if j.Jaw then
				local since = now - m.Clack
				local open = 0
				if since >= 0 and since < 0.3 then
					open = 0.55 * math.abs(math.sin(math.pi * since / 0.15)) -- two quick clacks
				end
				j.Jaw.Transform = CFrame.Angles(-open, 0, 0)
			end
		end
	end
end

local function watchUnits()
	local folder = Workspace:WaitForChild("Units", 30)
	if not folder then
		return
	end
	for _, child in ipairs(folder:GetChildren()) do
		task.defer(addMarcher, child)
	end
	folder.ChildAdded:Connect(function(child)
		task.wait() -- let the joints replicate
		addMarcher(child)
	end)
	RunService.Stepped:Connect(function(_, dt)
		animateMarchers(dt)
	end)
end

--------------------------------------------------------------------------
-- Santa's sleigh
--------------------------------------------------------------------------
local function buildSleigh(): Model
	local models = ReplicatedStorage:FindFirstChild("Models")
	local custom = models and models:FindFirstChild("Sleigh")
	if custom and custom:IsA("Model") then
		return custom:Clone()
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
	local start: Vector3, finish: Vector3, duration: number = data.Start, data.Finish, data.Duration or 18
	local sleigh = buildSleigh()
	sleigh.Parent = fxFolder
	local direction = Vector3.new(finish.X - start.X, 0, finish.Z - start.Z).Unit
	local bells = Util.MakeSound("SleighBells", sleigh.PrimaryPart, {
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
	Client.MusicController:Play("Fireworks")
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
	Client.AtmosphereClient:SnowBurst(8)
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
	-- PlotAssigned arrives while the main menu / intro flyover is up. Wait for
	-- the player to have control, so the orbs do not show through the menu,
	-- the hint toast is not lost in the hidden HUD and the 90 s limit does
	-- not run out unseen.
	while Client.MainMenu and Client.MainMenu.IsBusy and Client.MainMenu:IsBusy() do
		task.wait(0.3)
	end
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

	Client.UIController:Notify({
		Title = "Ho Ho Ho!",
		Text = "Follow the glowing lights to your workshop! 🏠",
		Kind = "info",
	})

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

-- Your own buy / upgrade pads squash down when you step on them (local only).
local padPressed: { [BasePart]: number } = {}
local function pressPad(pad: BasePart)
	local now = os.clock()
	if (padPressed[pad] or 0) > now then
		return
	end
	padPressed[pad] = now + 0.7
	local rest = pad.CFrame
	TweenService:Create(pad, TweenInfo.new(0.07, Enum.EasingStyle.Quad), { CFrame = rest - Vector3.new(0, 0.25, 0) }):Play()
	task.delay(0.09, function()
		TweenService:Create(pad, TweenInfo.new(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { CFrame = rest }):Play()
	end)
	burst("Sparkle", pad.Position + Vector3.new(0, 1, 0), 10, Color3.fromRGB(255, 215, 90))
end

local function updateButtonColors()
	local index = player:GetAttribute("PlotIndex")
	local map = Workspace:FindFirstChild("Map")
	local plots = map and map:FindFirstChild("Plots")
	local plot = plots and index and plots:FindFirstChild("Plot" .. index)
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
	local map = Workspace:WaitForChild("Map", 30)
	if not map then
		return
	end
	local plots = map:WaitForChild("Plots", 30)
	if not plots then
		return
	end
	local connection: RBXScriptConnection? = nil
	local function hook()
		if connection then
			connection:Disconnect()
			connection = nil
		end
		local index = player:GetAttribute("PlotIndex")
		local plot = index and plots:FindFirstChild("Plot" .. index)
		local buttons = plot and plot:FindFirstChild("Buttons")
		if buttons then
			local function hookPad(button: Instance)
				local pad = button:FindFirstChild("Pad", true)
				if pad and pad:IsA("BasePart") then
					pad.Touched:Connect(function(hit)
						local character = player.Character
						if character and hit:IsDescendantOf(character) then
							pressPad(pad)
						end
					end)
				end
			end
			for _, button in ipairs(buttons:GetChildren()) do
				hookPad(button)
			end
			connection = buttons.ChildAdded:Connect(function(button)
				task.wait(0.1)
				hookPad(button)
				updateButtonColors()
			end)
		end
		updateButtonColors()
	end
	player:GetAttributeChangedSignal("PlotIndex"):Connect(hook)
	player:GetAttributeChangedSignal("Cash"):Connect(updateButtonColors)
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
	Client.CameraFX:ShakeAt(pivot.Position, 0.25, 0.3, 60)
end

local function watchMachines()
	local map = Workspace:WaitForChild("Map", 30)
	local plots = map and map:WaitForChild("Plots", 30)
	if not plots then
		return
	end
	for _, plot in ipairs(plots:GetChildren()) do
		local items = plot:WaitForChild("Items", 10)
		if items then
			items.ChildAdded:Connect(function(child)
				task.spawn(popIn, child)
			end)
		end
	end
end

--------------------------------------------------------------------------
-- Impact ring on big hits + presents bursting out of defeated units
--------------------------------------------------------------------------
local livePresents = 0
local MAX_PRESENTS = 36

local function impactRing(pos: Vector3, color: Color3?)
	if Client.GraphicsSettings.Quality == "Low" or not isNear(pos) then
		return
	end
	local ring = localPart({
		Shape = Enum.PartType.Cylinder,
		Size = Vector3.new(0.2, 2, 2),
		CFrame = CFrame.new(pos + Vector3.new(0, 0.4, 0)) * CFrame.Angles(0, 0, math.pi / 2),
		Color = color or Color3.new(1, 1, 1),
		Material = Enum.Material.Neon,
		Transparency = 0.2,
	})
	TweenService:Create(ring, TweenInfo.new(0.3, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Size = Vector3.new(0.2, 12, 12),
		Transparency = 1,
	}):Play()
	game:GetService("Debris"):AddItem(ring, 0.35)
end

local function deathPresents(pos: Vector3, color: Color3?)
	if (pos - cameraPosition()).Magnitude > 120 then
		return
	end
	local level = Client.GraphicsSettings.Quality
	local count = (level == "Low" and 0) or (level == "Medium" and 3) or 4
	soundAt("UnitDeath", pos, 0.1)
	for i = 1, count do
		if livePresents >= MAX_PRESENTS then
			return
		end
		livePresents += 1
		local s = Util.RandomRange(0.6, 1)
		local box = localPart({
			Size = Vector3.new(s, s, s),
			CFrame = CFrame.new(pos + Vector3.new(0, 2, 0)),
			Color = (i == 1 and color) or FESTIVE[math.random(1, #FESTIVE)],
			Material = Enum.Material.SmoothPlastic,
		})
		local angle = (i / count) * math.pi * 2 + math.random()
		local out = Vector3.new(math.cos(angle), 0, math.sin(angle)) * Util.RandomRange(2.5, 4.5)
		local peak = pos + out * 0.5 + Vector3.new(0, Util.RandomRange(3.5, 5.5), 0)
		local land = pos + out + Vector3.new(0, 0.3, 0)
		local spin = CFrame.Angles(math.random() * 3, math.random() * 3, math.random() * 3)
		TweenService:Create(box, TweenInfo.new(0.28, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { CFrame = CFrame.new(peak) * spin }):Play()
		task.delay(0.28, function()
			TweenService:Create(box, TweenInfo.new(0.32, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { CFrame = CFrame.new(land) * spin * spin }):Play()
			task.delay(0.6, function()
				TweenService:Create(box, TweenInfo.new(0.3), { Transparency = 1, Size = Vector3.new(0.1, 0.1, 0.1) }):Play()
				task.delay(0.32, function()
					box:Destroy()
					livePresents -= 1
				end)
			end)
		end)
	end
end

local function onBatch(list)
	if type(list) ~= "table" then
		return
	end
	-- A round-end ClearAll or a big fight sends many Hit/Puff entries at
	-- once, so keep the particle counts small on Low (phones).
	local lowFx = Client.GraphicsSettings.Quality == "Low"
	for _, entry in ipairs(list) do
		local kind, a, b, c = entry[1], entry[2], entry[3], entry[4]
		if kind == "Hit" and typeof(a) == "Vector3" then
			burst("Hit", a + Vector3.new(0, 2, 0), lowFx and 3 or 8, b)
			local amount = tonumber(c) or 0
			damageNumber(a, amount, b)
			if amount >= Config.Units.BigHitDamage then
				-- Big hit: hit-stop, FOV punch, flash, ring, heavy thud.
				Client.CameraFX:HitStop(a, amount / Config.Units.BigHitDamage)
				impactRing(a, b)
				soundAt("BigHit", a, 0.12)
			else
				soundAt("Hit", a, 0.08)
			end
		elseif kind == "Puff" and typeof(a) == "Vector3" then
			burst("Puff", a, lowFx and 6 or 18, nil)
			if not lowFx then
				burst("Sparkle", a, 10, b)
			end
			deathPresents(a, b)
		elseif kind == "Spawn" and typeof(a) == "Vector3" then
			burst("Sparkle", a, 14, b)
		elseif kind == "Dart" and typeof(a) == "Vector3" and typeof(b) == "Vector3" then
			dart(a, b, tonumber(c) or 0.3)
		elseif kind == "Charge" and typeof(a) == "Vector3" then
			burst("Sparkle", a + Vector3.new(0, 2, 0), 24, Color3.fromRGB(255, 205, 70))
		elseif kind == "Slam" and typeof(a) == "Vector3" then
			burst("Puff", a, 30, nil)
			Client.CameraFX:ShakeAt(a, 0.6, 0.4, 60)
		elseif kind == "IceBolt" and typeof(a) == "Vector3" and typeof(b) == "Vector3" then
			iceBolt(a, b, tonumber(c) or 0.3)
		elseif kind == "IceHit" and typeof(a) == "Vector3" then
			iceHit(a, b == true)
		elseif kind == "Clack" then
			clack(a)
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
			Client.CameraFX:ShakeAt(data.Position, 0.5, 0.6, 120)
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
	task.spawn(watchUnits)
	task.spawn(function()
		while true do
			task.wait(1.3)
			local ok, err = pcall(conveyorStep)
			if not ok then
				warn("[SWW] EffectsClient (Client/EffectsClient.luau): " .. tostring(err))
			end
		end
	end)
end

return EffectsClient
