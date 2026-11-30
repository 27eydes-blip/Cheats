--[[
	DataManager  (ModuleScript)
	Location: ServerScriptService > Server > DataManager

	Saves PERMANENT progress with DataStoreService:
		Level, XP, Wins, stats, cosmetics, daily gift streak, settings and the
		"Stocking" (bonus Candy Cash that is paid out at the start of the next
		round, e.g. the winner bonus).

	Round progress (cash, machines, units, points) is NOT saved: it resets
	every round by design.

	Studio testing: Game Settings > Security > "Enable Studio Access to API
	Services" must be ON or data will not load/save (the game still runs,
	using default data, and prints a warning).
]]

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local DataManager = {}

local S -- services table, filled in Init

-- The shape of a brand-new save file. New fields added here are
-- automatically added to old saves (see Util.Reconcile).
local DEFAULT_DATA = {
	Version = 1,
	Level = 1,
	XP = 0,
	Wins = 0,
	RoundsPlayed = 0,
	TotalPoints = 0,
	UnitsDeployed = 0,
	EnemiesDefeated = 0,
	Stocking = 0, -- Candy Cash waiting for the next round
	LastDaily = 0, -- os.time() of the last daily gift
	DailyStreak = 0,
	Owned = {}, -- [cosmeticId] = true (Robux / special unlocks)
	Equipped = Util.DeepCopy(Config.DefaultEquipped),
	Settings = {
		Graphics = "Auto", -- "Auto" | "Low" | "Medium" | "High"
		Music = true,
		Sfx = true,
		ScreenShake = true,
		Cutscenes = true,
	},
	Receipts = {}, -- recent developer product purchase ids (prevents double grants)
	TutorialDone = false,
	Rebirths = 0, -- permanent income multiplier (see Config.Rebirth)
	Snowflakes = 0, -- event currency
	GiftBank = 0, -- purchased Candy Cash, drip-fed into rounds (no pay-to-win)
	Quests = { Day = 0, List = {} }, -- today's quests: { Id, Progress, Claimed }
	FriendsRewarded = {}, -- [friendUserId as string] = true
	BestRoundPoints = 0,
	BestStreak = 0, -- biggest multi-kill streak
	GiantsSlain = 0, -- Frost Giants beaten (top damage)
	MVPs = 0, -- rounds as MVP
	BestWorkshopLevel = 1,
	GiftsCaught = 0,
	Achievements = {}, -- [achievementId] = os.time() earned
}

local store: DataStore? = nil
local profiles: { [Player]: any } = {}
local canSave: { [Player]: boolean } = {}
local loadedEvent = Instance.new("BindableEvent")

-- Fires (player, data) once a player's data is ready.
DataManager.ProfileLoaded = loadedEvent.Event

local function keyFor(userId: number): string
	return "Player_" .. tostring(userId)
end

-- Runs fn with retries. Returns success, result.
local function withRetries(fn: () -> any, attempts: number): (boolean, any)
	local lastError = nil
	for attempt = 1, attempts do
		local ok, result = pcall(fn)
		if ok then
			return true, result
		end
		lastError = result
		if attempt < attempts then
			task.wait(attempt * 1.5)
		end
	end
	return false, lastError
end

--------------------------------------------------------------------------
-- Leaderstats (shown in the default Roblox player list)
--------------------------------------------------------------------------
local function createLeaderstats(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"

	local points = Instance.new("IntValue")
	points.Name = "Points"
	points.Parent = stats

	local cash = Instance.new("IntValue")
	cash.Name = "Candy"
	cash.Parent = stats

	local wins = Instance.new("IntValue")
	wins.Name = "Wins"
	wins.Parent = stats

	stats.Parent = player
end

function DataManager:SetStat(player: Player, name: string, value: number)
	local stats = player:FindFirstChild("leaderstats")
	local stat = stats and stats:FindFirstChild(name)
	if stat then
		(stat :: IntValue).Value = math.floor(value)
	end
end

--------------------------------------------------------------------------
-- Loading / saving
--------------------------------------------------------------------------
-- SESSION LOCK: while a server has a player's data loaded it stamps the save
-- with its JobId (LockJob) and a time (LockTime, refreshed by every autosave).
-- Another server (e.g. the player hopped servers quickly) waits for that
-- stamp to be released before loading, so an old server's final save can
-- never be overwritten by stale data. A lock older than LOCK_TIMEOUT
-- (crashed server) is taken over.
local LOCK_TIMEOUT = 150 -- must be longer than AutosaveSeconds
local LOCK_POLL_SECONDS = 3
local LOCK_MAX_WAIT = 45 -- after this, take the lock over even if it looks fresh

local saving: { [Player]: boolean } = {} -- a save is in flight
local released: { [Player]: boolean } = {} -- the final (lock-releasing) save happened

local function load(player: Player)
	local data = nil
	local ok = false
	if store then
		local started = os.clock()
		while true do
			local lockedElsewhere = false
			local force = os.clock() - started >= LOCK_MAX_WAIT
			ok, data = withRetries(function()
				return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
					lockedElsewhere = false -- the transform can run more than once
					if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId and not force then
						if os.time() - (old.LockTime or 0) < LOCK_TIMEOUT then
							lockedElsewhere = true
							return nil -- cancel the write, try again shortly
						end
					end
					if type(old) ~= "table" then
						old = Util.DeepCopy(DEFAULT_DATA)
					end
					old.LockJob = game.JobId
					old.LockTime = os.time()
					return old
				end)
			end, 3)
			if not ok or not lockedElsewhere or not player.Parent then
				break
			end
			task.wait(LOCK_POLL_SECONDS)
		end
	end

	if not ok then
		warn("[SWW] DataManager (Server/DataManager.luau): Could not load data for " .. player.Name .. ". Using defaults; progress will NOT be saved this session.")
		data = nil
		canSave[player] = false
	else
		-- No table back means the lock was never taken (the player left while
		-- another server still held it): defaults must not be saved over it.
		canSave[player] = type(data) == "table"
	end

	if type(data) ~= "table" then
		data = Util.DeepCopy(DEFAULT_DATA)
	end
	Util.Reconcile(data, DEFAULT_DATA)
	return data
end

-- releaseLock = true on the final save when the player leaves.
-- Saves for one player never overlap (a later save waits for the earlier
-- one), and nothing can re-take the lock after it was released.
function DataManager:Save(player: Player, releaseLock: boolean?): boolean
	local data = profiles[player]
	if not data or not store or not canSave[player] then
		return false
	end
	if released[player] then
		return false
	end
	local waitUntil = os.clock() + 30
	while saving[player] and os.clock() < waitUntil do
		task.wait(0.1)
	end
	if released[player] then
		return false
	end
	saving[player] = true
	if releaseLock then
		released[player] = true
	end

	local wrote = false
	local ok, err = withRetries(function()
		wrote = false
		return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
			wrote = false
			-- Another server took over this player's data: don't overwrite it.
			if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId then
				return nil
			end
			if releaseLock then
				data.LockJob = nil
			else
				data.LockJob = game.JobId
			end
			data.LockTime = os.time()
			wrote = true
			return data
		end)
	end, 3)
	saving[player] = nil
	if not ok then
		warn("[SWW] DataManager (Server/DataManager.luau): Save failed for " .. player.Name .. ": " .. tostring(err))
		return false
	end
	if not wrote then
		warn("[SWW] DataManager (Server/DataManager.luau): " .. player.Name .. "'s data is locked by another server; this save was skipped.")
		return false
	end
	return true
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------

-- Returns the player's data table (or nil while loading).
-- Change fields directly, then call DataManager:Sync(player) if the change
-- should be visible to the client.
function DataManager:Get(player: Player)
	return profiles[player]
end

-- Yields until the player's data is loaded (or timeout). Returns data or nil.
function DataManager:WaitForProfile(player: Player, timeout: number?)
	local limit = os.clock() + (timeout or 20)
	while not profiles[player] and player.Parent and os.clock() < limit do
		task.wait(0.1)
	end
	return profiles[player]
end

-- True when the player's data loaded from the DataStore and will be saved
-- (false during an outage / Studio without API access). Rewards that are
-- "once per player" check this so they can't be farmed by rejoining.
function DataManager:CanSave(player: Player): boolean
	return canSave[player] == true and profiles[player] ~= nil
end

-- Pushes permanent values to player attributes so client UIs can read them.
function DataManager:Sync(player: Player)
	local data = profiles[player]
	if not data then
		return
	end
	player:SetAttribute("Level", data.Level)
	player:SetAttribute("XP", data.XP)
	player:SetAttribute("XPNext", Config.XPForLevel(data.Level))
	player:SetAttribute("Wins", data.Wins)
	player:SetAttribute("Stocking", data.Stocking)
	player:SetAttribute("TutorialDone", data.TutorialDone == true)
	player:SetAttribute("Rebirths", data.Rebirths)
	player:SetAttribute("Snowflakes", math.floor(data.Snowflakes))
	player:SetAttribute("GiftBank", data.GiftBank)
	self:SetStat(player, "Wins", data.Wins)
end

-- Adds XP and handles level ups. Returns the number of levels gained.
function DataManager:AddXP(player: Player, amount: number): number
	local data = profiles[player]
	if not data or amount <= 0 then
		return 0
	end
	-- 2x XP pass / VIP bonus.
	local multiplier = GameMath.XPMultiplier(player:GetAttribute("Pass_DoublePoints") == true, player:GetAttribute("VIP") == true)
	local level, xp, gained = GameMath.AddXP(data.Level, data.XP, amount * multiplier)
	data.Level, data.XP = level, xp
	if gained > 0 then
		data.Stocking += Config.LevelUpStockingBonus * gained
	end
	self:Sync(player)
	if gained > 0 then
		S.Notify(
			player,
			"Ho Ho Ho! Level " .. data.Level .. "!",
			"🎉 +🍬 " .. Config.LevelUpStockingBonus * gained .. " in your stocking!",
			"success",
			"Victory"
		)
		if S.ShopManager then
			S.ShopManager:CheckNewUnlocks(player)
		end
	end
	return gained
end

-- Adds Candy Cash to the player's Stocking (paid out next round).
function DataManager:AddStocking(player: Player, amount: number)
	local data = profiles[player]
	if not data then
		return
	end
	data.Stocking += math.floor(amount)
	self:Sync(player)
end

-- Removes and returns the Stocking (called when a round starts).
function DataManager:TakeStocking(player: Player): number
	local data = profiles[player]
	if not data then
		return 0
	end
	local amount = data.Stocking
	data.Stocking = 0
	self:Sync(player)
	return amount
end

--------------------------------------------------------------------------
-- Lifecycle (called by Main)
--------------------------------------------------------------------------
function DataManager:Init(services)
	S = services
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore(Config.Data.StoreName)
	end)
	if ok then
		store = result
	else
		warn("[SWW] DataManager (Server/DataManager.luau): DataStores unavailable (" .. tostring(result) .. "). Turn on 'Enable Studio Access to API Services' to test saving.")
	end
end

function DataManager:Start()
	-- Autosave loop.
	task.spawn(function()
		while true do
			task.wait(Config.Data.AutosaveSeconds)
			for _, player in ipairs(Players:GetPlayers()) do
				task.spawn(function()
					self:Save(player)
				end)
			end
		end
	end)

	-- Save everyone when the server shuts down.
	game:BindToClose(function()
		if RunService:IsStudio() and not store then
			return
		end
		local pending = 0
		for _, player in ipairs(Players:GetPlayers()) do
			pending += 1
			task.spawn(function()
				self:Save(player, true) -- release the session lock
				pending -= 1
			end)
		end
		local deadline = os.clock() + 25
		-- Also wait for saves already running: the PlayerRemoving save of
		-- someone who just left is not counted in "pending".
		while (pending > 0 or next(saving) ~= nil) and os.clock() < deadline do
			task.wait(0.2)
		end
	end)
end

function DataManager:PlayerAdded(player: Player)
	createLeaderstats(player)
	task.spawn(function()
		local data = load(player)
		if not player.Parent then
			-- Left while loading: release the lock we just took, then forget them.
			if canSave[player] then
				profiles[player] = data
				self:Save(player, true)
			end
			profiles[player] = nil
			canSave[player] = nil
			saving[player] = nil
			released[player] = nil
			return
		end
		profiles[player] = data
		self:Sync(player)
		loadedEvent:Fire(player, data)
	end)
end

function DataManager:PlayerRemoving(player: Player)
	self:Save(player, true)
	profiles[player] = nil
	canSave[player] = nil
	saving[player] = nil
	released[player] = nil
end

return DataManager
