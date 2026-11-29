--[[
	NightManager  (ModuleScript)
	Location: ServerScriptService > Server > NightManager

	The Blizzard Night (99 Nights hooks). Every few minutes:
	  * a countdown banner (GameState.NightPhaseEnds) and a warning callout,
	  * the sky darkens (the client reads GameState.Night),
	  * every creature earns 2x and belt mutations are twice as likely,
	  * the hidden cave opens,
	  * KRAMPUS roams the map and hunts anyone carrying a stolen creature.
	    He is faster than a carrier; if he touches one, the creature runs home.

	The schedule is GameMath.NightState(seconds since the server started).
	Krampus is moved by the server; tags are decided in StealManager with
	KrampusPosition(), never by a client.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local CreatureFactory = require(script.Parent:WaitForChild("CreatureFactory", 20))

local NightManager = {}

local S
local startedAt = 0
local offset = 0 -- debug: /night and /day shift the schedule
local isNight = false
local nightNumber = 0
local warned = false
local krampus: Model? = nil
local krampusPosition: Vector3? = nil
local krampusTarget: Player? = nil
local waypoint = 1

-- Krampus patrols a loop around the belt when nobody is carrying.
local WAYPOINTS = {
	Vector3.new(-70, 0, 22), Vector3.new(0, 0, 26), Vector3.new(70, 0, 22),
	Vector3.new(96, 0, 0), Vector3.new(70, 0, -22), Vector3.new(0, 0, -26),
	Vector3.new(-70, 0, -22), Vector3.new(-100, 0, 0),
}

function NightManager:IsNight(): boolean
	return isNight
end

function NightManager:KrampusPosition(): Vector3?
	return krampusPosition
end

function NightManager:KrampusTarget(): Player?
	return krampusTarget
end

local function spawnKrampus()
	local model = CreatureFactory.BuildKrampus()
	local start = WAYPOINTS[#WAYPOINTS]
	model:PivotTo(CFrame.new(start))
	model.Parent = S.MapBuilder:GetMap() or Workspace
	krampus = model
	krampusPosition = start
	krampusTarget = nil
	waypoint = 1
end

local function removeKrampus()
	if krampus then
		krampus:Destroy()
	end
	krampus = nil
	krampusPosition = nil
	krampusTarget = nil
end

-- Moves Krampus `dt` seconds towards the nearest carrier (or along his patrol).
function NightManager:StepKrampus(dt: number)
	local position = krampusPosition
	if not krampus or not position then
		return
	end
	local settings = Config.Night.Krampus
	local target: Vector3? = nil
	local targetPlayer: Player? = nil
	local best = settings.HuntRange
	if S.StealManager and S.StealManager.GetCarriers then
		for _, carrier in ipairs(S.StealManager:GetCarriers() or {}) do
			local flat = Vector3.new(carrier.Position.X, 0, carrier.Position.Z)
			local distance = (flat - position).Magnitude
			if distance < best then
				best, target, targetPlayer = distance, flat, carrier.Player
			end
		end
	end
	local speed = settings.Speed
	if not target then
		speed = settings.WanderSpeed
		target = WAYPOINTS[waypoint]
		if (target - position).Magnitude < 3 then
			waypoint = waypoint % #WAYPOINTS + 1
			target = WAYPOINTS[waypoint]
		end
	end
	if targetPlayer ~= krampusTarget then
		krampusTarget = targetPlayer
		if targetPlayer then
			S.Effect("KrampusHunt", { TargetId = targetPlayer.UserId })
			S.Notify(targetPlayer, "😈 KRAMPUS IS COMING!", "He hunts thieves. RUN!", "night", "KrampusRoar")
		end
	end
	local goalPosition: Vector3 = target :: Vector3
	local delta = goalPosition - position
	local distance = delta.Magnitude
	if distance > 0.05 then
		local newPosition = position + delta.Unit * math.min(speed * dt, distance)
		krampusPosition = newPosition
		local root = krampus.PrimaryPart
		if root and dt > 0 then
			-- Tween the anchored Root so clients see smooth movement.
			local goal = CFrame.lookAt(newPosition + Vector3.new(0, 0.5, 0), newPosition + Vector3.new(0, 0.5, 0) + delta.Unit)
			TweenService:Create(root, TweenInfo.new(dt, Enum.EasingStyle.Linear), { CFrame = goal }):Play()
		end
	end
end

local function publish(left: number)
	local state = Remotes.GameState()
	state:SetAttribute("Night", isNight)
	state:SetAttribute("NightPhaseEnds", Workspace:GetServerTimeNow() + left)
	state:SetAttribute("NightNumber", nightNumber)
end

local function beginNight(left: number)
	isNight = true
	warned = false
	spawnKrampus()
	if S.SecretManager and S.SecretManager.SetCaveOpen then
		S.SecretManager:SetCaveOpen(true)
	end
	publish(left)
	S.Callout({
		Text = "❄️ BLIZZARD NIGHT " .. nightNumber .. "!",
		Sub = "Everything earns 2x. Krampus hunts thieves. Something opened in the mountains...",
		Color = Color3.fromRGB(140, 190, 255),
		Sound = "NightHorn",
		Kind = "Night",
	})
	S.Effect("NightStart", { Seconds = left, Number = nightNumber })
end

local function endNight(left: number)
	isNight = false
	warned = false
	removeKrampus()
	if S.SecretManager and S.SecretManager.SetCaveOpen then
		S.SecretManager:SetCaveOpen(false)
	end
	publish(left)
	S.Callout({ Text = "☀️ The blizzard is over", Sub = "Krampus went home. For now.", Color = Color3.fromRGB(255, 220, 140), Sound = "Callout", Kind = "Day" })
	S.Effect("NightEnd", {})
end

-- Checks the schedule and moves Krampus. Called every Config.Steal.Step.
function NightManager:Tick(dt: number)
	local scale = Config.TimeScale()
	local night, left, number = GameMath.NightState(os.clock() - startedAt + offset, scale)
	nightNumber = number
	if night and not isNight then
		beginNight(left)
	elseif not night and isNight then
		endNight(left)
	elseif not night and not warned and left <= Config.Night.WarnSeconds / scale then
		warned = true
		publish(left)
		S.Callout({ Text = "❄️ Blizzard Night in " .. math.ceil(left) .. "...", Sub = "Lock your base. Krampus is coming.", Color = Color3.fromRGB(140, 190, 255), Sound = "Countdown", Kind = "NightWarn" })
	end
	if isNight then
		self:StepKrampus(dt)
	end
end

-- Debug: jump to the start of the next night / the next day.
function NightManager:ForceNight()
	if not isNight then
		local _, left = GameMath.NightState(os.clock() - startedAt + offset, Config.TimeScale())
		offset += left
		self:Tick(0)
	end
end

function NightManager:ForceDay()
	if isNight then
		local _, left = GameMath.NightState(os.clock() - startedAt + offset, Config.TimeScale())
		offset += left
		self:Tick(0)
	end
end

function NightManager:Init(services)
	S = services
	startedAt = os.clock()
end

function NightManager:Start()
	local _, left = GameMath.NightState(0, Config.TimeScale())
	publish(left)
	task.spawn(function()
		while true do
			local dt = task.wait(Config.Steal.Step)
			local ok, err = pcall(self.Tick, self, dt)
			if not ok then
				warn("[SAS] NightManager (Server/NightManager.luau): Tick failed: " .. tostring(err))
			end
		end
	end)
end

return NightManager
