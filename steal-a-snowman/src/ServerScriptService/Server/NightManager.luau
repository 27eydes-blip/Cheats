--[[
	NightManager  (ModuleScript)
	Location: ServerScriptService > Server > NightManager

	99-Nights hooks: every Config.Night.Interval seconds a BLIZZARD NIGHT.
	  * GameState.Phase goes Day -> Warning (countdown banner) -> Night.
	  * The client darkens the sky and thickens the snow (NightClient).
	  * Every creature earns 2x (BaseManager reads IsNight()).
	  * The belt is luckier (ConveyorManager) and eggs mutate 2x as often.
	  * KRAMPUS walks out of his lair and hunts anyone carrying a stolen
	    creature. If he reaches them, the creature goes home.
	  * At dawn everyone online gets Snowflakes for surviving.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Server = script.Parent
local CreatureBuilder = require(Server:WaitForChild("CreatureBuilder", 20))

local NightManager = {}

local S
local map: Model? = nil
local startedAt = 0
local phase = "Day"
local forcedUntil = 0 -- debug /night
local krampus: Model? = nil
local krampusPos = Vector3.zero
local krampusTarget: Player? = nil
local lastStep = 0
local wanderIndex = 1

NightManager.Clock = function(): number
	return os.clock()
end

function NightManager:IsNight(): boolean
	return phase == "Night"
end

function NightManager:Phase(): string
	return phase
end

function NightManager:KrampusPosition(): Vector3?
	return krampus and krampusPos or nil
end

-- Debug: start a night now for `seconds`.
function NightManager:ForceNight(seconds: number?)
	forcedUntil = self.Clock() + (seconds or Config.T(Config.Night.Duration))
end

local function lairPosition(): Vector3
	local lair = map and map:FindFirstChild("KrampusLair") :: BasePart?
	return lair and lair.Position or Vector3.new(Config.Map.BeltLength / 2 + 56, 0, 18)
end

-- Wander loop along the belt (where the action is).
local WANDER = {
	Vector3.new(80, 0, 14),
	Vector3.new(0, 0, -14),
	Vector3.new(-80, 0, 14),
	Vector3.new(-80, 0, -14),
	Vector3.new(0, 0, 14),
	Vector3.new(80, 0, -14),
}

local function spawnKrampus()
	if krampus then
		return
	end
	local m = CreatureBuilder.Build("KrampusBoss")
	m.Name = "Krampus"
	krampusPos = lairPosition()
	m:PivotTo(CFrame.new(krampusPos))
	local root = m.PrimaryPart
	if root then
		local gui = Instance.new("BillboardGui")
		gui.Name = "Tag"
		gui.Size = UDim2.fromScale(8, 2)
		gui.StudsOffset = Vector3.new(0, 9, 0)
		gui.AlwaysOnTop = true
		gui.MaxDistance = 300
		local label = Instance.new("TextLabel")
		label.Size = UDim2.fromScale(1, 1)
		label.BackgroundTransparency = 1
		label.TextScaled = true
		label.Font = Config.UI.Font
		label.TextColor3 = Color3.fromRGB(255, 80, 60)
		label.TextStrokeTransparency = 0
		label.Text = "KRAMPUS"
		label.Parent = gui
		gui.Parent = root
		local light = Instance.new("PointLight")
		light.Color = Color3.fromRGB(255, 60, 40)
		light.Range = 18
		light.Brightness = 2
		light.Parent = root
	end
	m.Parent = map or workspace
	krampus = m
	wanderIndex = 1
end

local function despawnKrampus()
	if krampus then
		krampus:Destroy()
		krampus = nil
	end
	krampusTarget = nil
end

-- Moves Krampus `dt` seconds: hunt the nearest carrier, else wander.
function NightManager:StepKrampus(dt: number)
	if not krampus then
		return
	end
	local carriers = S.Steal and S.Steal:Carriers() or {}
	local best, bestDist = nil, math.huge
	for _, c in ipairs(carriers) do
		local d = Util.FlatDistance(c.Position, krampusPos)
		if d < bestDist then
			best, bestDist = c, d
		end
	end
	local goal, speed
	if best then
		goal, speed = best.Position, Config.Night.KrampusSpeed
		if krampusTarget ~= best.Thief then
			krampusTarget = best.Thief
			Remotes.Event("StealAlert"):FireClient(best.Thief, { Kind = "Hunted" })
		end
	else
		krampusTarget = nil
		goal, speed = WANDER[wanderIndex], Config.Night.KrampusWanderSpeed
		if Util.FlatDistance(goal, krampusPos) < 3 then
			wanderIndex = wanderIndex % #WANDER + 1
		end
	end
	local flat = Vector3.new(goal.X - krampusPos.X, 0, goal.Z - krampusPos.Z)
	if flat.Magnitude > 0.05 then
		local stepLen = math.min(flat.Magnitude, speed * dt)
		krampusPos += flat.Unit * stepLen
		krampus:PivotTo(CFrame.lookAt(krampusPos, krampusPos + flat.Unit))
	end
	if best and Util.FlatDistance(best.Position, krampusPos) <= Config.Night.KrampusCatchRange then
		S.Steal:Return(best.Thief, "Krampus")
		krampusTarget = nil
	end
end

function NightManager:Step()
	local now = self.Clock()
	local dt = lastStep > 0 and math.min(now - lastStep, 0.5) or 0
	lastStep = now
	local newPhase, left = GameMath.NightPhase(now - startedAt)
	if forcedUntil > now then
		newPhase, left = "Night", forcedUntil - now
	end
	local state = Remotes.GameState()
	state:SetAttribute("Phase", newPhase)
	state:SetAttribute("PhaseLeft", left)
	if newPhase ~= phase then
		local old = phase
		phase = newPhase
		if newPhase == "Night" then
			spawnKrampus()
			S.Callout(nil, "Night", nil, { Sub = "All creatures earn 2x! Krampus hunts thieves!" })
		elseif newPhase == "Warning" then
			S.NotifyAll("A Blizzard Night is coming in " .. math.floor(left) .. " s!", "event", "Wind")
		elseif old == "Night" then
			despawnKrampus()
			S.Callout(nil, "Dawn", nil, { Sub = "+" .. Config.Night.SnowflakesForSurviving .. " Snowflakes" })
			for _, player in ipairs(S.BaseManager:Players()) do
				local data = S.DataManager:Get(player)
				if data then
					data.Snowflakes += Config.Night.SnowflakesForSurviving
					data.Stats.NightsSurvived += 1
					S.BaseManager:MarkDirty(player)
				end
			end
		end
	end
	if phase == "Night" then
		self:StepKrampus(dt)
	end
end

function NightManager:Init(services, builtMap: Model)
	S = services
	map = builtMap
	startedAt = self.Clock()
	Remotes.GameState():SetAttribute("ServerStart", os.time())
end

function NightManager:Start()
	S.Safe.Loop("NightManager", "Server/NightManager.luau", Config.Night.KrampusRetargetSeconds, function()
		self:Step()
	end)
end

return NightManager
