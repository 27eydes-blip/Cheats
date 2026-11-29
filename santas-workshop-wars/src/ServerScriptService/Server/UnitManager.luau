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

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))
local UnitFactory = require(script.Parent:WaitForChild("UnitFactory"))
local UnitAI = require(script.Parent:WaitForChild("UnitAI"))

local UnitManager = {}
UnitManager.Units = {} -- array of unit records (see SpawnUnit)
UnitManager.Paused = false

local S
local queues: { [Player]: { string } } = {}
-- parallel to queues: true for a unit bought in the round's last Config.Round.QueueRefundGrace seconds (refunded
-- at QueueRefundLateRate only, so round cash can't be parked in the queue and carried into the next round)
local queueLate: { [Player]: { boolean } } = {}
local nextSpawn: { [Player]: number } = {}
local slotsUsed: { [Player]: number } = {}
local lastBell: { [number]: number } = {}
local pendingEffects = {}
local unitsFolder: Folder
local buyLimiter = RateLimiter.new(8, 1)
local nextId = 0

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
	-- Caps are enforced here too, so no caller can ever push an army past its
	-- slot cap (Krampus = 3 slots) or the server past GlobalCap.
	local slots = stats.Slots or 1
	if (slotsUsed[player] or 0) + slots > S.TycoonManager:GetUnitCap(player) then
		return nil
	end
	if self:AliveCount() >= Config.Units.GlobalCap then
		return nil
	end

	local skin = nil
	if unitType == "Krampus" and player:GetAttribute("Pass_FrostKrampus") then
		skin = "Frost" -- cosmetic only: same stats
	end
	local model = UnitFactory.Build(unitType, plot.Color, skin)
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
	for _, state in ipairs(DISABLED_STATES) do
		humanoid:SetStateEnabled(state, false)
	end
	humanoid.MaxHealth = stats.Health
	humanoid.Health = stats.Health
	humanoid.WalkSpeed = stats.WalkSpeed * speedMultiplier()

	model.Parent = unitsFolder
	pcall(function()
		root:SetNetworkOwner(nil) -- the server simulates units (exploit-proof)
	end)

	local unit = {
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
		Alive = true,
		Pos = pos,
		Waypoints = plot.Waypoints,
		WaypointIndex = 1,
		Jitter = Vector3.new((math.random() - 0.5) * 6, 0, (math.random() - 0.5) * 6),
		NextAttack = 0,
		Charged = true,
		InPlaza = false,
		Fighting = false,
	}
	table.insert(self.Units, unit)
	slotsUsed[player] = (slotsUsed[player] or 0) + unit.Slots

	-- Health bar.
	local fill = root:FindFirstChild("Fill", true)
	humanoid.HealthChanged:Connect(function(health)
		if fill and fill:IsA("Frame") then
			fill.Size = UDim2.fromScale(math.clamp(health / humanoid.MaxHealth, 0, 1), 1)
		end
	end)
	humanoid.Died:Connect(function()
		self:Kill(unit, nil)
	end)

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

	local data = S.DataManager:Get(player)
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
	local humanoid = target.Humanoid
	humanoid.Health = math.max(0, humanoid.Health - amount)
	if humanoid.Health <= 0 then
		self:Kill(target, attacker)
	end
end

function UnitManager:Kill(unit, killer)
	if not unit.Alive then
		return
	end
	unit.Alive = false
	local owner = unit.Owner
	slotsUsed[owner] = math.max(0, (slotsUsed[owner] or 0) - unit.Slots)

	if unit.Root and unit.Root.Parent then
		self:QueueEffect("Puff", unit.Root.Position, unit.Color)
	end
	if killer and killer.Owner and killer.Owner.Parent then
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
		if model then
			model:Destroy()
		end
	end)
	syncArmy(owner)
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
			unit.Model:Destroy()
		end
	end
	self:Compact()
	queues[player] = {}
	queueLate[player] = {}
	slotsUsed[player] = 0
	syncArmy(player)
end

-- Refunds every queued (paid for, not yet spawned) unit. Round cash is wiped when the next round starts, so
-- the refund goes into the player's Stocking, which is paid out at the start of the next round.
function UnitManager:RefundQueues()
	for player, queue in pairs(queues) do
		if player.Parent and #queue > 0 then
			local total = 0
			local late = queueLate[player] or {}
			local lateRate = math.clamp(tonumber(Config.Round.QueueRefundLateRate) or 0.25, 0, 1)
			for i, unitType in ipairs(queue) do
				local stats = Config.Units.Types[unitType]
				if stats then
					total += if late[i] then math.floor(stats.Cost * lateRate) else stats.Cost
				end
			end
			if total > 0 and S.DataManager then
				S.DataManager:AddStocking(player, total)
				S.Notify(player, "Refunded!", "🍬 " .. Util.FormatNumber(total) .. " for " .. #queue .. " queued unit(s) went into your stocking.", "info", "CashCollect")
			end
		end
		queues[player] = {}
		queueLate[player] = {}
	end
end

-- Removes every unit (round start / round end). refund = pay back units still waiting in the queue.
function UnitManager:ClearAll(withEffects: boolean?, refund: boolean?)
	if refund then
		self:RefundQueues()
	end
	for _, unit in ipairs(self.Units) do
		if unit.Alive then
			unit.Alive = false
			if withEffects and unit.Root.Parent then
				self:QueueEffect("Puff", unit.Root.Position, unit.Color)
			end
			unit.Model:Destroy()
		end
	end
	self.Units = {}
	flushEffects()
	for _, player in ipairs(Players:GetPlayers()) do
		queues[player] = {}
		queueLate[player] = {}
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
	if not RemoteGuard.String(unitType, 32) then
		return
	end
	local stats = Config.Units.Types[unitType]
	if not stats then
		return
	end
	-- amount: optional whole number 1..100 (the UI sends 1 or 5), clamped to 5. Tables, strings, NaN, inf, negatives and fractions are rejected.
	local count = 1
	if amount ~= nil then
		if not RemoteGuard.Int(amount, 1, 100) then
			return
		end
		count = math.clamp(amount, 1, 5)
	end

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
	local gameState = ReplicatedStorage:FindFirstChild("GameState")
	local timeLeft = gameState and tonumber(gameState:GetAttribute("TimeLeft"))
	local isLate = timeLeft ~= nil and timeLeft <= (tonumber(Config.Round.QueueRefundGrace) or 30)
	queueLate[player] = queueLate[player] or {}
	for _ = 1, count do
		if S.TycoonManager:SpendCash(player, stats.Cost) then
			table.insert(queue, unitType)
			table.insert(queueLate[player], isLate)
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
				if queueLate[player] then
					table.remove(queueLate[player], 1)
				end
				if UnitManager:SpawnUnit(player, unitType) then
					alive += 1
				end
				-- Cheap units stream out faster, big ones need longer.
				nextSpawn[player] = now + ((stats and stats.SpawnTime) or Config.Units.SpawnInterval)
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

	-- Blizzard slows everyone down.
	Remotes.GameState():GetAttributeChangedSignal("Blizzard"):Connect(function()
		local multiplier = speedMultiplier()
		for _, unit in ipairs(self.Units) do
			if unit.Alive then
				unit.Humanoid.WalkSpeed = unit.Stats.WalkSpeed * multiplier
			end
		end
	end)

	-- Spawner.
	task.spawn(function()
		while true do
			task.wait(0.25)
			if S.RoundManager:IsPlaying() and not self.Paused then
				-- pcall: one bad spawn (model build, sound, profile) must never kill the spawner for the whole server.
				local ok, err = pcall(spawnStep, os.clock())
				if not ok then
					warn("[UnitManager] Spawner: " .. tostring(err))
				end
			end
		end
	end)

	-- AI.
	task.spawn(function()
		while true do
			task.wait(Config.Units.AIStep)
			if S.RoundManager:IsPlaying() and not self.Paused then
				local ok, err = pcall(UnitAI.Step, self, os.clock())
				if not ok then
					warn("[UnitAI] " .. tostring(err))
				end
				self:Compact()
			end
			flushEffects()
		end
	end)
end

function UnitManager:PlayerAdded(player: Player)
	queues[player] = {}
	queueLate[player] = {}
	slotsUsed[player] = 0
	syncArmy(player)
end

function UnitManager:PlayerRemoving(player: Player)
	self:ClearPlayer(player)
	queues[player] = nil
	queueLate[player] = nil
	slotsUsed[player] = nil
	nextSpawn[player] = nil
end

return UnitManager
