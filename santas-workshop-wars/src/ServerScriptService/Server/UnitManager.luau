--[[
	UnitManager  (ModuleScript)
	Location: ServerScriptService > Server > UnitManager

	Owns every unit on the battlefield.
	  * BuyUnit remote: validates, charges Candy Cash and queues the unit.
	  * Spawner: releases one queued unit per SpawnInterval from the plot gate,
	    as long as the player's army capacity and the server cap allow it.
	  * Runs UnitAI for all units in a single loop.
	  * Handles damage, deaths, and batches hit/death effects into one
	    remote call per AI tick (instead of one per hit).
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
local UnitFactory = require(script.Parent:WaitForChild("UnitFactory", 20))
local UnitAI = require(script.Parent:WaitForChild("UnitAI", 20))

local UnitManager = {}
UnitManager.Units = {} -- array of unit records (see SpawnUnit)
UnitManager.Paused = false

local S
local queues: { [Player]: { string } } = {}
local nextSpawn: { [Player]: number } = {}
local slotsUsed: { [Player]: number } = {}
local lastBell: { [number]: number } = {}
local pendingEffects = {}
local unitsFolder: Folder
local buyLimiter = RateLimiter.new(8, 1)
local nextId = 0

-- MODEL POOL: dead units' models are parked (Parent = nil) and reused for
-- the next unit of the same type + skin, instead of building ~30 parts again.
local POOL_LIMIT = 40 -- per type/skin
local pool: { [string]: { Model } } = {}
local fills: { [Model]: Frame } = setmetatable({}, { __mode = "k" }) :: any
UnitManager.PoolStats = { Built = 0, Reused = 0 }

local function takeFromPool(key: string): Model?
	local list = pool[key]
	if list and #list > 0 then
		return table.remove(list)
	end
	return nil
end

local function recycle(model: Model?)
	if not model then
		return
	end
	local key = model:GetAttribute("PoolKey")
	local list = key and pool[key]
	if not list and key then
		list = {}
		pool[key] = list
	end
	if list and #list < POOL_LIMIT then
		model.Parent = nil
		table.insert(list, model)
	else
		model:Destroy()
	end
end

local DISABLED_STATES = {
	Enum.HumanoidStateType.FallingDown,
	Enum.HumanoidStateType.Ragdoll,
	Enum.HumanoidStateType.Climbing,
	Enum.HumanoidStateType.Swimming,
	Enum.HumanoidStateType.Seated,
	Enum.HumanoidStateType.PlatformStanding,
	Enum.HumanoidStateType.Flying,
	Enum.HumanoidStateType.Jumping,
	Enum.HumanoidStateType.GettingUp,
	Enum.HumanoidStateType.StrafingNoPhysics,
}

local function speedMultiplier(): number
	if Remotes.GameState():GetAttribute("Blizzard") then
		return Config.Blizzard.UnitSpeedMultiplier
	end
	return 1
end

local function syncArmy(player: Player)
	if not player.Parent then
		return
	end
	player:SetAttribute("UnitSlots", slotsUsed[player] or 0)
	player:SetAttribute("QueueCount", #(queues[player] or {}))
	player:SetAttribute("UnitCap", S.TycoonManager:GetUnitCap(player))
end

--------------------------------------------------------------------------
-- Effects batching
--------------------------------------------------------------------------
function UnitManager:QueueEffect(kind: string, a: any, b: any, c: any)
	if #pendingEffects < 120 then
		table.insert(pendingEffects, { kind, a, b, c })
	end
end

local function flushEffects()
	if #pendingEffects > 0 then
		Remotes.Event("Effect"):FireAllClients("Batch", pendingEffects)
		pendingEffects = {}
	end
end

--------------------------------------------------------------------------
-- Queries
--------------------------------------------------------------------------
function UnitManager:AliveCount(): number
	local n = 0
	for _, unit in ipairs(self.Units) do
		if unit.Alive then
			n += 1
		end
	end
	return n
end

function UnitManager:GetSlotsUsed(player: Player): number
	return slotsUsed[player] or 0
end

--------------------------------------------------------------------------
-- Spawning
--------------------------------------------------------------------------
function UnitManager:SpawnUnit(player: Player, unitType: string)
	local plot = S.PlotManager:GetPlot(player)
	local stats = Config.Units.Types[unitType]
	if not plot or not stats then
		return nil
	end

	local skin = nil
	if unitType == "Krampus" and player:GetAttribute("Pass_FrostKrampus") then
		skin = "Frost" -- cosmetic only: same stats
	end
	-- Unit skin cosmetic (e.g. the golden Royal Guard Nutcracker), same stats.
	local data = S.DataManager:Get(player)
	local skinId = data and data.Equipped and data.Equipped.UnitSkin
	local skinCosmetic = skinId and skinId ~= "None" and Config.GetCosmetic(skinId)
	if skinCosmetic and skinCosmetic.UnitType == unitType and skinCosmetic.Skin then
		skin = skinCosmetic.Skin
	end
	local poolKey = unitType .. "|" .. (skin or "")
	local model = takeFromPool(poolKey)
	local fresh = model == nil
	if model then
		UnitFactory.Recolor(model, plot.Color)
		UnitManager.PoolStats.Reused += 1
	else
		model = UnitFactory.Build(unitType, plot.Color, skin)
		model:SetAttribute("PoolKey", poolKey)
		UnitManager.PoolStats.Built += 1
	end
	model = model :: Model
	nextId += 1
	model.Name = unitType .. "_" .. nextId
	model:SetAttribute("OwnerId", player.UserId)
	model:SetAttribute("OwnerName", player.DisplayName)
	model:SetAttribute("UnitType", unitType)

	local rootHeight = UnitFactory.RootHeight(model)
	local spawnCF = plot.UnitSpawnCFrame
	local offset = spawnCF * CFrame.new((math.random() - 0.5) * 6, 0, (math.random() - 0.5) * 3)
	local pos = Vector3.new(offset.Position.X, Config.Map.GroundY + rootHeight + 0.2, offset.Position.Z)
	local forward = Vector3.new(spawnCF.LookVector.X, 0, spawnCF.LookVector.Z)
	if forward.Magnitude < 0.1 then
		forward = Vector3.new(0, 0, -1)
	end
	model:PivotTo(CFrame.lookAt(pos, pos + forward.Unit))

	local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	local root = model.PrimaryPart :: BasePart
	if fresh then
		for _, state in ipairs(DISABLED_STATES) do
			humanoid:SetStateEnabled(state, false)
		end
		-- HP lives in the unit record (so models can be pooled); the Humanoid
		-- itself never dies.
		humanoid:SetStateEnabled(Enum.HumanoidStateType.Dead, false)
		humanoid.MaxHealth = 100
		humanoid.Health = 100
		local fill = model:FindFirstChild("Fill", true)
		if fill and fill:IsA("Frame") then
			fills[model] = fill
		end
	end
	humanoid.WalkSpeed = stats.WalkSpeed * speedMultiplier()
	model:SetAttribute("Skin", skin)

	model.Parent = unitsFolder
	pcall(function()
		root:SetNetworkOwner(nil) -- the server simulates units (exploit-proof)
	end)

	-- Tycoon item buffs (Training Yard, Snowman Forge, Krampus Cave, Throne),
	-- already clamped by Config.Tycoon.BuffCaps. Fixed for the unit's life.
	local healthMultiplier, damageMultiplier = GameMath.UnitMultipliers(S.TycoonManager:GetBuffs(player), unitType)
	local maxHP = stats.Health * healthMultiplier
	local unit: any = {
		Id = nextId,
		Model = model,
		Humanoid = humanoid,
		Root = root,
		Owner = player,
		OwnerId = player.UserId,
		Color = plot.Color,
		Type = unitType,
		Stats = stats,
		Slots = stats.Slots or 1,
		HP = maxHP,
		MaxHP = maxHP,
		DamageScale = damageMultiplier,
		Fill = fills[model],
		Alive = true,
		Pos = pos,
		Waypoints = plot.Waypoints,
		WaypointIndex = 1,
		Jitter = Vector3.new((math.random() - 0.5) * 6, 0, (math.random() - 0.5) * 6),
		NextAttack = 0,
		Charged = true,
		InPlaza = false,
		Fighting = false,
		EnvSpeed = speedMultiplier(),
		Speed = humanoid.WalkSpeed,
	}
	table.insert(self.Units, unit)
	slotsUsed[player] = (slotsUsed[player] or 0) + unit.Slots

	if unit.Fill then
		unit.Fill.Size = UDim2.fromScale(1, 1)
	end

	-- Sleigh bells at the gate (throttled so a big queue isn't noisy).
	local now = os.clock()
	if plot.UnitSpawnPart and (not lastBell[plot.Index] or now - lastBell[plot.Index] > 1.5) then
		lastBell[plot.Index] = now
		local bells = Util.MakeSound("SleighBells", plot.UnitSpawnPart, { RollOffMaxDistance = 140 })
		if bells then
			bells:Play()
			game:GetService("Debris"):AddItem(bells, 4)
		end
	end
	self:QueueEffect("Spawn", pos, plot.Color)

	if data then
		data.UnitsDeployed += 1
	end
	syncArmy(player)
	return unit
end

--------------------------------------------------------------------------
-- Combat
--------------------------------------------------------------------------
function UnitManager:Damage(target, amount: number, attacker)
	if not target.Alive then
		return
	end
	target.LastAttacker = attacker
	-- Bosses remember who hurt them (for the slayer reward).
	if target.DamageBy and attacker and attacker.Owner then
		target.DamageBy[attacker.Owner] = (target.DamageBy[attacker.Owner] or 0) + amount
	end
	target.HP = math.max(0, target.HP - amount)
	target.HealthDirty = true -- the bar is redrawn once per AI tick
	if target.HP <= 0 then
		self:Kill(target, attacker)
	end
end

-- Multi-kill streaks per player -> "DOUBLE ELF RUSH!" callouts.
local streaks: { [Player]: { Count: number, Last: number, LastCallout: number } } = {}

local function trackStreak(killer, victim)
	local owner = killer.Owner
	if not owner or not owner.Parent then
		return
	end
	local cfg = Config.Callouts
	local now = os.clock()
	local streak = streaks[owner]
	if not streak or now - streak.Last > cfg.MultiKillWindow then
		streak = { Count = 0, Last = now, LastCallout = streak and streak.LastCallout or 0 }
		streaks[owner] = streak
	end
	streak.Count += 1
	streak.Last = now
	local text = GameMath.StreakCallout(streak.Count, killer.Type)
	-- Big streaks always shout; small ones are rate limited per player.
	if text and (streak.Count >= 5 or now - streak.LastCallout >= cfg.PerPlayerGap) then
		streak.LastCallout = now
		S.Callout(text, owner.DisplayName, killer.Color, "StreakCallout", victim.Root and victim.Root.Position or nil, owner)
	end
	local data = S.DataManager:Get(owner)
	if data then
		data.BestStreak = math.max(data.BestStreak or 0, streak.Count)
	end
	owner:SetAttribute("RoundStreak", math.max(owner:GetAttribute("RoundStreak") or 0, streak.Count))
end

-- Frost Giant beaten: the top damage dealer gets the big reward, everyone
-- else who hit it gets a share.
local function rewardBoss(unit)
	local cfg = unit.Stats
	local best, bestDamage = nil, 0
	for player, amount in pairs(unit.DamageBy or {}) do
		if player.Parent and amount > bestDamage then
			best, bestDamage = player, amount
		end
	end
	for player in pairs(unit.DamageBy or {}) do
		if player.Parent and S.PlotManager:GetPlot(player) then
			local cash = (player == best) and cfg.RewardCash or cfg.ShareCash
			S.TycoonManager:AddCash(player, cash)
			S.Notify(player, "Frost Giant beaten!", "+🍬 " .. Util.FormatNumber(cash) .. " for the fight! ❄", "cash", "GiantSlain")
		end
	end
	if best then
		S.RoundManager:AddPoints(best, cfg.RewardPoints)
		best:SetAttribute("GiantsSlain", (best:GetAttribute("GiantsSlain") or 0) + 1)
		local data = S.DataManager:Get(best)
		if data then
			data.GiantsSlain = (data.GiantsSlain or 0) + 1
		end
		S.Callout("GIANT SLAYER!", best.DisplayName .. " +" .. cfg.RewardPoints .. " points", S.PlotManager:GetPlayerColor(best), "GiantSlain", unit.Root.Position, best)
	else
		S.Callout("THE GIANT SHATTERS!", "", cfg.Color, "GiantSlain", unit.Root.Position)
	end
end

function UnitManager:Kill(unit, killer)
	if not unit.Alive then
		return
	end
	unit.Alive = false
	if unit.IsBoss then
		-- Stop the boss music layer straight away instead of on the next boss tick.
		Remotes.GameState():SetAttribute("BossAlive", self:BossAlive())
		if killer then
			rewardBoss(unit)
		end
	end
	if killer and killer.Owner and not unit.IsBoss then
		trackStreak(killer, unit)
	end
	local owner = unit.Owner -- nil for neutral Snow Goons
	if owner then
		slotsUsed[owner] = math.max(0, (slotsUsed[owner] or 0) - unit.Slots)
	end

	if unit.Root and unit.Root.Parent then
		self:QueueEffect("Puff", unit.Root.Position, unit.Color)
	end
	if killer and killer.Owner and killer.Owner.Parent then
		killer.Owner:SetAttribute("RoundKills", (killer.Owner:GetAttribute("RoundKills") or 0) + 1)
		local data = S.DataManager:Get(killer.Owner)
		if data then
			data.EnemiesDefeated += 1
		end
		if S.QuestManager then
			S.QuestManager:Progress(killer.Owner, "DefeatEnemies", 1)
		end
		if S.EventManager then
			S.EventManager:AddSnowflakes(killer.Owner, Config.Event.SnowflakesPerKill)
		end
	end
	local model = unit.Model
	task.delay(0.1, function()
		recycle(model)
	end)
	if owner then
		syncArmy(owner)
	end
end

--------------------------------------------------------------------------
-- Neutral Snow Goons (see Config.Neutral)
--------------------------------------------------------------------------
function UnitManager:NeutralCount(): number
	local n = 0
	for _, unit in ipairs(self.Units) do
		if unit.Alive and unit.OwnerId == Config.Neutral.OwnerId then
			n += 1
		end
	end
	return n
end

function UnitManager:SpawnNeutral()
	local cfg = Config.Neutral
	local stats = Config.Units.Types[cfg.UnitType]
	if not stats then
		return nil
	end
	local center = S.CaptureZone:GetCenter()
	local radius = S.CaptureZone:GetRadius()
	local poolKey = cfg.UnitType .. "|neutral"
	local model = takeFromPool(poolKey)
	local fresh = model == nil
	if model then
		UnitFactory.Recolor(model, cfg.Color)
	else
		model = UnitFactory.Build(cfg.UnitType, cfg.Color, nil)
		model:SetAttribute("PoolKey", poolKey)
	end
	model = model :: Model
	nextId += 1
	model.Name = "SnowGoon_" .. nextId
	model:SetAttribute("OwnerId", cfg.OwnerId)
	model:SetAttribute("OwnerName", cfg.Name)
	model:SetAttribute("UnitType", cfg.UnitType)

	local angle = math.random() * math.pi * 2
	local r = radius * Util.RandomRange(0.5, 0.8)
	local pos = center + Vector3.new(math.cos(angle) * r, UnitFactory.RootHeight(model) + 0.2, math.sin(angle) * r)
	model:PivotTo(CFrame.lookAt(pos, Vector3.new(center.X, pos.Y, center.Z)))
	local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	local root = model.PrimaryPart :: BasePart
	if fresh then
		for _, state in ipairs(DISABLED_STATES) do
			humanoid:SetStateEnabled(state, false)
		end
		humanoid:SetStateEnabled(Enum.HumanoidStateType.Dead, false)
		local fill = model:FindFirstChild("Fill", true)
		if fill and fill:IsA("Frame") then
			fills[model] = fill
		end
	end
	humanoid.WalkSpeed = stats.WalkSpeed * 0.8 * speedMultiplier()
	model.Parent = unitsFolder
	pcall(function()
		root:SetNetworkOwner(nil)
	end)
	local hp = stats.Health * cfg.HealthScale
	local unit: any = {
		Id = nextId,
		Model = model,
		Humanoid = humanoid,
		Root = root,
		Owner = nil,
		OwnerId = cfg.OwnerId,
		Color = cfg.Color,
		Type = cfg.UnitType,
		Stats = stats,
		Slots = 0,
		HP = hp,
		MaxHP = hp,
		DamageScale = cfg.DamageScale,
		Fill = fills[model],
		Alive = true,
		Pos = pos,
		Waypoints = {},
		WaypointIndex = 1,
		Jitter = Vector3.zero,
		NextAttack = 0,
		Charged = false,
		InPlaza = true, -- they guard the plaza
		Fighting = false,
		EnvSpeed = speedMultiplier() * 0.8,
		Speed = humanoid.WalkSpeed,
	}
	if unit.Fill then
		unit.Fill.Size = UDim2.fromScale(1, 1)
	end
	table.insert(self.Units, unit)
	self:QueueEffect("Spawn", pos, cfg.Color)
	return unit
end

--------------------------------------------------------------------------
-- Bosses (Config.Bosses): neutral units that attack every army
--------------------------------------------------------------------------
function UnitManager:BossAlive(kind: string?): boolean
	for _, unit in ipairs(self.Units) do
		if unit.Alive and unit.IsBoss and (not kind or unit.Type == kind) then
			return true
		end
	end
	return false
end

function UnitManager:SpawnBoss(kind: string)
	local cfg = Config.Bosses[kind]
	if not cfg or self:BossAlive(kind) then
		return nil
	end
	local center = S.CaptureZone:GetCenter()
	local model = UnitFactory.Build(kind, cfg.Color, nil)
	nextId += 1
	model.Name = kind .. "_" .. nextId
	model:SetAttribute("OwnerId", cfg.OwnerId)
	model:SetAttribute("OwnerName", cfg.DisplayName)
	model:SetAttribute("UnitType", kind)
	model:SetAttribute("Boss", true)
	local angle = math.random() * math.pi * 2
	local pos = center + Vector3.new(math.cos(angle) * 8, UnitFactory.RootHeight(model) + 0.2, math.sin(angle) * 8)
	model:PivotTo(CFrame.lookAt(pos, Vector3.new(center.X, pos.Y, center.Z)))
	local humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	local root = model.PrimaryPart :: BasePart
	for _, state in ipairs(DISABLED_STATES) do
		humanoid:SetStateEnabled(state, false)
	end
	humanoid:SetStateEnabled(Enum.HumanoidStateType.Dead, false)
	humanoid.WalkSpeed = cfg.WalkSpeed * speedMultiplier()
	model.Parent = unitsFolder
	pcall(function()
		root:SetNetworkOwner(nil)
	end)
	local hp = GameMath.BossHealth(kind, #Players:GetPlayers())
	local fill = model:FindFirstChild("Fill", true)
	local unit: any = {
		Id = nextId,
		Model = model,
		Humanoid = humanoid,
		Root = root,
		Owner = nil,
		OwnerId = cfg.OwnerId,
		Color = cfg.Color,
		Type = kind,
		Stats = cfg,
		Slots = 0,
		HP = hp,
		MaxHP = hp,
		Fill = (fill and fill:IsA("Frame")) and fill or nil,
		Alive = true,
		Pos = pos,
		Waypoints = {},
		WaypointIndex = 1,
		Jitter = Vector3.zero,
		NextAttack = 0,
		Charged = false,
		InPlaza = true,
		Fighting = false,
		EnvSpeed = speedMultiplier(),
		Speed = humanoid.WalkSpeed,
		IsBoss = true,
		CaptureWeight = cfg.CaptureWeight,
		DamageBy = {},
		ExpiresAt = os.clock() + cfg.Lifetime,
	}
	table.insert(self.Units, unit)
	self:QueueEffect("Slam", pos)
	Remotes.GameState():SetAttribute("BossAlive", true) -- boss music layer
	return unit
end

-- Bosses that outstay their Lifetime stomp away (no reward).
local function bossStep(self)
	local now = os.clock()
	for _, unit in ipairs(self.Units) do
		if unit.Alive and unit.IsBoss and now >= unit.ExpiresAt then
			unit.Alive = false
			self:QueueEffect("Puff", unit.Root.Position, unit.Color)
			unit.Model:Destroy()
			S.Callout("THE GIANT STOMPS AWAY", "Nobody beat it this time…", unit.Color, "BossRoar")
		end
	end
	-- After the expiry loop, so a boss that just stomped away stops the music now.
	Remotes.GameState():SetAttribute("BossAlive", self:BossAlive())
end

local function neutralStep(self)
	local cfg = Config.Neutral
	if not cfg.Enabled or not S.RoundManager:IsPlaying() then
		return
	end
	if #Players:GetPlayers() >= cfg.OnlyWhenPlayersBelow then
		return
	end
	if self:NeutralCount() < cfg.MaxAlive and self:AliveCount() < Config.Units.GlobalCap then
		self:SpawnNeutral()
	end
end

-- Redraws health bars that changed this tick (one property write per unit).
function UnitManager:UpdateHealthBars()
	for _, unit in ipairs(self.Units) do
		if unit.HealthDirty and unit.Alive then
			unit.HealthDirty = false
			if unit.Fill then
				unit.Fill.Size = UDim2.fromScale(math.clamp(unit.HP / unit.MaxHP, 0, 1), 1)
			end
		end
	end
end

-- Removes dead records from the array.
function UnitManager:Compact()
	local alive = {}
	for _, unit in ipairs(self.Units) do
		if unit.Alive then
			table.insert(alive, unit)
		end
	end
	self.Units = alive
end

-- Removes every unit and queued unit of one player.
function UnitManager:ClearPlayer(player: Player)
	for _, unit in ipairs(self.Units) do
		if unit.Owner == player and unit.Alive then
			unit.Alive = false
			recycle(unit.Model)
		end
	end
	self:Compact()
	queues[player] = {}
	slotsUsed[player] = 0
	syncArmy(player)
end

-- Removes every unit (round start / round end).
function UnitManager:ClearAll(withEffects: boolean?)
	for _, unit in ipairs(self.Units) do
		if unit.Alive then
			unit.Alive = false
			if withEffects and unit.Root.Parent then
				self:QueueEffect("Puff", unit.Root.Position, unit.Color)
			end
			recycle(unit.Model)
		end
	end
	self.Units = {}
	flushEffects()
	for _, player in ipairs(Players:GetPlayers()) do
		queues[player] = {}
		slotsUsed[player] = 0
		syncArmy(player)
	end
end

--------------------------------------------------------------------------
-- Buying
--------------------------------------------------------------------------
local function onBuyUnit(player: Player, unitType: any, amount: any)
	if not buyLimiter:Allow(player) then
		return
	end
	if type(unitType) ~= "string" then
		return
	end
	local stats = Config.Units.Types[unitType]
	if not stats then
		return
	end
	local count = math.clamp(math.floor(tonumber(amount) or 1), 1, 5)

	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "Recruit units once the round begins. ❄", "error", "Error")
		return
	end
	local plot = S.PlotManager:GetPlot(player)
	if not plot then
		return
	end
	if stats.Requires and not S.TycoonManager:HasItem(player, stats.Requires) then
		local item = Config.GetItem(stats.Requires)
		local itemName = (item and item.Name) or stats.Requires
		S.Notify(player, "Locked!", "Build the " .. itemName .. " to unlock " .. stats.DisplayName .. ". 🔒", "error", "Error")
		return
	end

	local queue = queues[player]
	if not queue then
		queue = {}
		queues[player] = queue
	end
	local room = Config.Units.MaxQueue - #queue
	if room <= 0 then
		S.Notify(player, "Barracks full!", "Wait for your queue to march out. 🏰", "error", "Error")
		return
	end
	count = math.min(count, room)

	local bought = 0
	for _ = 1, count do
		if S.TycoonManager:SpendCash(player, stats.Cost) then
			table.insert(queue, unitType)
			bought += 1
		else
			break
		end
	end

	if bought == 0 then
		S.Notify(player, "Not enough Candy Cash!", stats.DisplayName .. " costs 🍬 " .. Util.FormatNumber(stats.Cost) .. ".", "error", "Error")
		return
	end

	if S.QuestManager then
		S.QuestManager:Progress(player, "RecruitUnits", bought)
		if unitType == "Krampus" then
			S.QuestManager:Progress(player, "RecruitKrampus", bought)
		end
	end
	local label = stats.DisplayName
	if bought > 1 then
		label = bought .. "x " .. stats.DisplayName
	end
	S.Notify(player, "Ho Ho Ho!", label .. " recruited! " .. stats.Icon, "success", "PurchaseDing")
	local door = plot.Model:FindFirstChild("BarracksDoor", true)
	if door and door:IsA("BasePart") then
		S.Effect("Confetti", { Position = door.Position + Vector3.new(0, 4, 0), Color = plot.Color }, player)
	end
	syncArmy(player)
end

local function spawnStep(now: number)
	local alive = UnitManager:AliveCount()
	for player, queue in pairs(queues) do
		if player.Parent and #queue > 0 and now >= (nextSpawn[player] or 0) then
			local unitType = queue[1]
			local stats = Config.Units.Types[unitType]
			local slots = (stats and stats.Slots) or 1
			local cap = S.TycoonManager:GetUnitCap(player)
			if (slotsUsed[player] or 0) + slots <= cap and alive < Config.Units.GlobalCap then
				table.remove(queue, 1)
				if UnitManager:SpawnUnit(player, unitType) then
					alive += 1
				end
				-- Cheap units stream out faster, big ones need longer. The Star
				-- Beacon (and Throne) shave off up to BuffCaps.SpawnSpeed.
				local delay = (stats and stats.SpawnTime) or Config.Units.SpawnInterval
				delay *= 1 - S.TycoonManager:GetBuffs(player).SpawnSpeed
				if Config.IsDebug() and Config.Debug.InstantSpawn then
					delay = 0.1
				end
				nextSpawn[player] = now + delay
			end
		end
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function UnitManager:Init(services)
	S = services
	unitsFolder = Instance.new("Folder")
	unitsFolder.Name = "Units"
	unitsFolder.Parent = Workspace
end

function UnitManager:Start()
	UnitAI.Init(S)
	RemoteGuard.On("BuyUnit", onBuyUnit)

	-- Neutral Snow Goons: a few guards right after the round starts, then one
	-- every RespawnSeconds while the server is small.
	Remotes.GameState():GetAttributeChangedSignal("State"):Connect(function()
		if Remotes.GameState():GetAttribute("State") == "Playing" and Config.Neutral.Enabled then
			task.delay(Config.Neutral.FirstSpawnDelay, function()
				for _ = 1, 3 do
					Safe.Call("UnitManager.Neutral", "Server/UnitManager.luau", neutralStep, self)
				end
			end)
		end
	end)
	Safe.Loop("UnitManager.Neutral", "Server/UnitManager.luau", Config.Neutral.RespawnSeconds, function()
		neutralStep(self)
	end)
	Safe.Loop("UnitManager.Bosses", "Server/UnitManager.luau", 1, function()
		bossStep(self)
	end)

	-- Blizzard slows everyone down.
	Remotes.GameState():GetAttributeChangedSignal("Blizzard"):Connect(function()
		local multiplier = speedMultiplier()
		local now = os.clock()
		for _, unit in ipairs(self.Units) do
			if unit.Alive then
				local neutral = unit.OwnerId == Config.Neutral.OwnerId and not unit.IsBoss
				unit.EnvSpeed = neutral and multiplier * 0.8 or multiplier
				UnitAI.ApplySpeed(unit, now) -- keeps an Ice Witch slow on top
			end
		end
	end)

	-- Aurora Tower: your units inside the plaza slowly heal (capped).
	Safe.Loop("UnitManager.AuroraHeal", "Server/UnitManager.luau", 1, function()
		if not S.RoundManager:IsPlaying() or self.Paused then
			return
		end
		local healByOwner: { [Player]: number } = {}
		-- unit.InPlaza never goes back to false, so check the real position too:
		-- a unit that chased an enemy out of the plaza should not be healed.
		local plazaCenter = S.CaptureZone:GetCenter()
		local plazaRadius = S.CaptureZone:GetRadius()
		for _, unit in ipairs(self.Units) do
			local owner = unit.Owner
			if
				unit.Alive
				and owner
				and unit.InPlaza
				and unit.HP < unit.MaxHP
				and Util.FlatDistance(unit.Pos, plazaCenter) <= plazaRadius
			then
				local heal = healByOwner[owner]
				if heal == nil then
					heal = S.TycoonManager:GetBuffs(owner).HealPerSecond
					healByOwner[owner] = heal
				end
				if heal > 0 then
					unit.HP = math.min(unit.MaxHP, unit.HP + unit.MaxHP * heal)
					unit.HealthDirty = true
				end
			end
		end
	end)

	-- Spawner.
	Safe.Loop("UnitManager.Spawner", "Server/UnitManager.luau", 0.25, function()
		if S.RoundManager:IsPlaying() and not self.Paused then
			spawnStep(os.clock())
		end
	end)

	-- AI.
	task.spawn(function()
		while true do
			task.wait(Config.Units.AIStep)
			if S.RoundManager:IsPlaying() and not self.Paused then
				Safe.Call("UnitAI", "Server/UnitAI.luau", UnitAI.Step, self, os.clock())
				Safe.Call("UnitManager", "Server/UnitManager.luau", self.UpdateHealthBars, self)
				Safe.Call("UnitManager", "Server/UnitManager.luau", self.Compact, self)
			end
			Safe.Call("UnitManager", "Server/UnitManager.luau", flushEffects)
		end
	end)
end

function UnitManager:PlayerAdded(player: Player)
	queues[player] = {}
	slotsUsed[player] = 0
	syncArmy(player)
end

function UnitManager:PlayerRemoving(player: Player)
	streaks[player] = nil
	self:ClearPlayer(player)
	queues[player] = nil
	slotsUsed[player] = nil
	nextSpawn[player] = nil
end

return UnitManager
