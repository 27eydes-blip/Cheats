--[[
	WorldEvents  (ModuleScript)
	Location: ServerScriptService > Server > WorldEvents

	Timed magic during a round:
	  * Santa's sleigh flies across the sky (clients animate it) and drops
	    gift boxes. Touch a gift for bonus Jingle Cash.
	  * Plaza events (Config.PlazaEvents), one every ~2 minutes, never the
	    same twice in a row and none in the last 45 s:
	      Frost Giant  a boss that attacks every army (UnitManager:SpawnBoss)
	      Present Rain 16 gifts fall into the plaza for bonus Candy Cash
	      Blizzard     heavy snow, thick fog, every unit marches slower
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local WorldEvents = {}

local S
local elapsed = 0
local blizzardActive = false
local nextEventAt = math.huge
local lastEvent: string? = nil
local giftsFolder: Folder
local roundToken = 0 -- invalidates delayed callbacks from an old round

local GIFT_COLORS = {
	Color3.fromRGB(205, 30, 45),
	Color3.fromRGB(30, 150, 70),
	Color3.fromRGB(60, 110, 230),
	Color3.fromRGB(170, 70, 210),
}

--------------------------------------------------------------------------
-- Gift boxes
--------------------------------------------------------------------------
local function rewardGift(player: Player, gift: BasePart, amount: number)
	if S.RoundManager:IsPlaying() and S.PlotManager:GetPlot(player) then
		S.TycoonManager:AddCash(player, amount)
	else
		S.DataManager:AddStocking(player, amount)
	end
	S.Effect("Confetti", { Position = gift.Position, Color = gift.Color })
	if S.QuestManager then
		S.QuestManager:Progress(player, "CatchGifts", 1)
	end
	local data = S.DataManager:Get(player)
	if data then
		data.GiftsCaught = (data.GiftsCaught or 0) + 1
	end
	if S.EventManager then
		S.EventManager:AddSnowflakes(player, Config.Event.SnowflakesPerGift)
	end
	S.Notify(player, "Santa's Gift!", "🎁 +🍬 " .. Util.FormatNumber(amount) .. " Jingle Cash!", "cash", "GiftPop")
end

-- opts: { Cash, FallTime, Lit, Lifetime } (defaults = Santa's sleigh gifts)
local function dropGift(position: Vector3, token: number, opts: any?)
	if token ~= roundToken then
		return
	end
	opts = opts or {}
	local cash = opts.Cash or Config.Sleigh.GiftCash
	local color = GIFT_COLORS[math.random(1, #GIFT_COLORS)]

	local box = Instance.new("Part")
	box.Name = "SantaGift"
	box.Size = Vector3.new(3, 3, 3)
	box.Color = color
	box.Material = Enum.Material.SmoothPlastic
	box.Anchored = true
	box.CanCollide = false
	box.CFrame = CFrame.new(position) * CFrame.Angles(0, math.random() * math.pi, 0)

	-- Ribbons are welded (unanchored) so they follow the anchored box.
	for _, size in ipairs({ Vector3.new(0.6, 3.05, 3.05), Vector3.new(3.05, 3.05, 0.6) }) do
		local ribbon = Instance.new("Part")
		ribbon.Size = size
		ribbon.Color = Color3.fromRGB(255, 205, 70)
		ribbon.Material = Enum.Material.SmoothPlastic
		ribbon.CanCollide = false
		ribbon.CanTouch = false
		ribbon.Massless = true
		ribbon.CFrame = box.CFrame
		local weld = Instance.new("WeldConstraint")
		weld.Part0 = box
		weld.Part1 = ribbon
		weld.Parent = ribbon
		ribbon.Parent = box
	end

	if opts.Lit ~= false then
		local light = Instance.new("PointLight")
		light.Color = Color3.fromRGB(255, 220, 140)
		light.Range = 14
		light.Brightness = 2
		light.Parent = box
	end

	local sparkles = Instance.new("ParticleEmitter")
	sparkles.Texture = Config.Textures.Sparkle
	sparkles.Rate = 10
	sparkles.Lifetime = NumberRange.new(1, 1.5)
	sparkles.Speed = NumberRange.new(1, 2)
	sparkles.SpreadAngle = Vector2.new(180, 180)
	sparkles.LightEmission = 1
	sparkles.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.8), NumberSequenceKeypoint.new(1, 0) })
	sparkles.Color = ColorSequence.new(Color3.fromRGB(255, 230, 150))
	sparkles.Parent = box

	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.new(4, 0, 2, 0)
	gui.StudsOffset = Vector3.new(0, 3.5, 0)
	gui.MaxDistance = 200
	gui.LightInfluence = 0
	gui.AlwaysOnTop = true
	gui.Parent = box
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = "🎁"
	label.TextScaled = true
	label.Parent = gui

	box.Parent = giftsFolder

	-- Float down to the snow.
	local groundCF = CFrame.new(position.X, Config.Map.GroundY + 1.6, position.Z) * box.CFrame.Rotation
	local fall = TweenService:Create(box, TweenInfo.new(opts.FallTime or 5, Enum.EasingStyle.Sine, Enum.EasingDirection.Out), { CFrame = groundCF })
	fall:Play()

	local claimed = false
	box.Touched:Connect(function(hit)
		if claimed then
			return
		end
		local player = Players:GetPlayerFromCharacter(hit.Parent)
		if not player then
			return
		end
		local humanoid = hit.Parent:FindFirstChildOfClass("Humanoid")
		if not humanoid or humanoid.Health <= 0 then
			return
		end
		-- Anti-exploit: the character must really be next to the gift.
		local root = hit.Parent:FindFirstChild("HumanoidRootPart")
		if not root or (root.Position - box.Position).Magnitude > 12 then
			return
		end
		claimed = true
		rewardGift(player, box, cash)
		box:Destroy()
	end)

	task.delay(opts.Lifetime or Config.Sleigh.GiftLifetime, function()
		if box.Parent then
			box:Destroy()
		end
	end)
end

--------------------------------------------------------------------------
-- Santa's sleigh
--------------------------------------------------------------------------
function WorldEvents:SleighFlyover()
	local cfg = Config.Sleigh
	local token = roundToken
	local angle = math.random() * math.pi * 2
	local far = Config.Map.Radius + 160
	local start = Vector3.new(math.cos(angle) * far, cfg.Height, math.sin(angle) * far)
	local finish = Vector3.new(-start.X, cfg.Height, -start.Z)
	-- Offset the line a little so it doesn't always cross the exact center.
	local side = Vector3.new(-math.sin(angle), 0, math.cos(angle)) * Util.RandomRange(-80, 80)
	start += side
	finish += side

	Remotes.Event("Effect"):FireAllClients("Sleigh", { Start = start, Finish = finish, Duration = cfg.Duration })
	S.NotifyAll("Ho Ho Ho!", "Santa's sleigh is flying over! Catch the falling gifts! 🛷🎁", "event", "SleighBells")

	-- Drop gifts along the part of the route that is over the map.
	for i = 1, cfg.GiftsPerFlight do
		local t = (i + 0.5) / (cfg.GiftsPerFlight + 1)
		local pos = start:Lerp(finish, t)
		local flat = Vector3.new(pos.X, 0, pos.Z)
		if flat.Magnitude < Config.Map.Radius - 25 then
			task.delay(cfg.Duration * t, dropGift, pos - Vector3.new(0, 4, 0), token)
		end
	end
end

--------------------------------------------------------------------------
-- Plaza events (Config.PlazaEvents): Frost Giant, Present Rain, Blizzard
--------------------------------------------------------------------------
function WorldEvents:StartBlizzard()
	if blizzardActive then
		return
	end
	blizzardActive = true
	S.AtmosphereManager:SetBlizzard(true)
	S.Callout("BLIZZARD!", "❄ Every unit marches slower for " .. Config.Blizzard.Duration .. " s ❄", Color3.fromRGB(170, 220, 255), "Callout")
	local token = roundToken
	task.delay(Config.Blizzard.Duration, function()
		if token == roundToken and blizzardActive then
			blizzardActive = false
			S.AtmosphereManager:SetBlizzard(false)
			S.NotifyAll("The storm passes", "The skies clear over the workshops. ✨", "info")
		end
	end)
end

function WorldEvents:PresentRain()
	local cfg = Config.PlazaEvents.PresentRain
	local token = roundToken
	local center = S.CaptureZone:GetCenter()
	local radius = S.CaptureZone:GetRadius() * 0.85
	S.Callout("PRESENT RAIN!", "Grab the falling gifts in the plaza: +🍬" .. cfg.Cash .. " each!", Color3.fromRGB(255, 120, 160), "PresentRain")
	for i = 1, cfg.Count do
		local angle = math.random() * math.pi * 2
		local r = math.sqrt(math.random()) * radius
		local pos = center + Vector3.new(math.cos(angle) * r, 45, math.sin(angle) * r)
		task.delay((i - 1) / cfg.Count * cfg.Duration, dropGift, pos, token, {
			Cash = cfg.Cash,
			FallTime = cfg.FallTime,
			Lit = false, -- 16 falling lights would be too much for phones
			Lifetime = cfg.Lifetime,
		})
	end
end

function WorldEvents:FrostGiant()
	if S.UnitManager:SpawnBoss("FrostGiant") then
		local boss = Config.Bosses.FrostGiant
		S.Callout("FROST GIANT!", "It attacks EVERY army. Most damage wins 🍬" .. boss.RewardCash .. " + " .. boss.RewardPoints .. " points!", boss.Color, "BossRoar")
	end
end

-- Starts a plaza event by name (also used by the debug /event command).
function WorldEvents:RunEvent(name: string): boolean
	if name == "FrostGiant" then
		self:FrostGiant()
	elseif name == "PresentRain" then
		self:PresentRain()
	elseif name == "Blizzard" then
		self:StartBlizzard()
	else
		return false
	end
	lastEvent = name
	return true
end

local function eventStep()
	local cfg = Config.PlazaEvents
	if elapsed < nextEventAt then
		return
	end
	local timeLeft = Remotes.GameState():GetAttribute("TimeLeft") or 0
	if timeLeft <= cfg.NoneInLastSeconds then
		nextEventAt = math.huge
		return
	end
	WorldEvents:RunEvent(GameMath.PickPlazaEvent(math.random(), lastEvent))
	nextEventAt = elapsed + math.random(cfg.MinGap, cfg.MaxGap)
end

--------------------------------------------------------------------------
-- Round hooks
--------------------------------------------------------------------------
function WorldEvents:OnRoundStart()
	roundToken += 1
	elapsed = 0
	blizzardActive = false
	lastEvent = nil
	nextEventAt = Config.PlazaEvents.FirstAt
	S.AtmosphereManager:SetBlizzard(false)
	giftsFolder:ClearAllChildren()
end

function WorldEvents:OnRoundEnd()
	roundToken += 1
	nextEventAt = math.huge
	if blizzardActive then
		blizzardActive = false
		S.AtmosphereManager:SetBlizzard(false)
	end
	giftsFolder:ClearAllChildren()
end

function WorldEvents:Init(services)
	S = services
	giftsFolder = Instance.new("Folder")
	giftsFolder.Name = "SantaGifts"
	giftsFolder.Parent = Workspace
end

function WorldEvents:Start()
	Safe.Loop("WorldEvents", "Server/WorldEvents.luau", 1, function()
		if S.RoundManager:IsPlaying() then
			elapsed += 1
			local sleigh = Config.Sleigh
			if elapsed >= sleigh.FirstFlight and (elapsed - sleigh.FirstFlight) % sleigh.Interval == 0 then
				self:SleighFlyover()
			end
			eventStep()
		end
	end)
end

return WorldEvents
