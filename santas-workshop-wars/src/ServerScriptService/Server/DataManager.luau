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

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Util = require(Shared:WaitForChild("Util"))
local GameMath = require(Shared:WaitForChild("GameMath"))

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
}

local store: DataStore? = nil
local profiles: { [Player]: any } = {}
local canSave: { [Player]: boolean } = {}
local loadedEvent = Instance.new("BindableEvent")
local activeSaves = 0 -- saves still running (BindToClose waits for them)
local finalSaves: { [number]: number } = {} -- [userId] = final (leave) saves still running

-- True for a real, finite number (rejects NaN, inf and non-numbers).
local function isFinite(n: any): boolean
	return type(n) == "number" and n == n and n ~= math.huge and n ~= -math.huge
end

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
	if not isFinite(value) then
		return -- IntValue can't hold NaN / inf
	end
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
-- with its JobId. Another server (e.g. the player hopped servers quickly)
-- waits for that stamp to be released before loading, so an old server's
-- final save can never be overwritten by stale data.
-- Seconds before a stuck lock (crashed server) is ignored. Must be longer
-- than AutosaveSeconds, because every autosave refreshes the lock.
local LOCK_TIMEOUT = 150

-- Returns data, ownsLock (true when this server stamped the session lock).
local function load(player: Player)
	local data = nil
	local ok = false
	local ownsLock = false
	if store then
		for attempt = 1, 6 do
			local lockedElsewhere = false
			local force = attempt == 6 -- last try: take over the lock
			ok, data = withRetries(function()
				return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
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
			if ok and not lockedElsewhere then
				ownsLock = true
			end
			if not ok or not lockedElsewhere or not player.Parent then
				break
			end
			task.wait(3)
		end
	end

	if not ok then
		warn("[DataManager] Could not load data for " .. player.Name .. ". Using defaults; progress will NOT be saved this session.")
		data = nil
		canSave[player] = false
	else
		canSave[player] = true
	end

	if type(data) ~= "table" then
		data = Util.DeepCopy(DEFAULT_DATA)
	end
	Util.Reconcile(data, DEFAULT_DATA)
	return data, ownsLock
end

-- Clears this server's session lock without touching the saved data
-- (used when a player left while their data was still loading).
local function releaseLockOnly(player: Player)
	if not store then
		return
	end
	withRetries(function()
		return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
			if type(old) == "table" and old.LockJob == game.JobId then
				old.LockJob = nil
				return old
			end
			return nil
		end)
	end, 3)
end

local function saveData(player: Player, data, releaseLock: boolean?): boolean
	if not data or not store then
		return false
	end
	local superseded = false
	activeSaves += 1
	local ok, err = withRetries(function()
		return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
			-- Another server took over this player's data: don't overwrite it.
			if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId then
				return nil
			end
			-- A normal save (autosave, receipt...) that finishes AFTER the player
			-- left must not stamp the lock again: the final save already released it.
			if not releaseLock and profiles[player] ~= data then
				superseded = true
				return nil
			end
			if releaseLock then
				data.LockJob = nil
			else
				data.LockJob = game.JobId
			end
			data.LockTime = os.time()
			return data
		end)
	end, 3)
	activeSaves -= 1
	if superseded then
		return false
	end
	if not ok then
		warn("[DataManager] Save failed for " .. player.Name .. ": " .. tostring(err))
	elseif err == nil then
		-- UpdateAsync returned nil: another server owns the lock now.
		warn("[DataManager] " .. player.Name .. "'s data is locked by another server; this save was skipped.")
		return false
	end
	return ok
end

-- releaseLock = true on the final save when the player leaves.
function DataManager:Save(player: Player, releaseLock: boolean?): boolean
	if not canSave[player] then
		return false
	end
	return saveData(player, profiles[player], releaseLock)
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
	if not data or not isFinite(amount) or amount <= 0 then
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
	if not data or not isFinite(amount) or amount <= 0 then
		return -- stocking is cash: never NaN / inf / negative
	end
	data.Stocking = math.max(0, (isFinite(data.Stocking) and data.Stocking or 0) + math.floor(amount))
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
	if not isFinite(amount) or amount <= 0 then
		return 0 -- a corrupted save can't inject NaN / negative cash
	end
	return math.floor(amount)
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
		warn("[DataManager] DataStores unavailable (" .. tostring(result) .. "). Turn on 'Enable Studio Access to API Services' to test saving.")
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
		-- Also wait for saves already running (e.g. PlayerRemoving saves of
		-- players kicked by the shutdown, who are no longer in GetPlayers).
		local deadline = os.clock() + 25
		while (pending > 0 or activeSaves > 0) and os.clock() < deadline do
			task.wait(0.2)
		end
	end)
end

function DataManager:PlayerAdded(player: Player)
	createLeaderstats(player)
	task.spawn(function()
		-- Rejoined THIS server right after leaving: wait for the final save of
		-- the old session, or we would load the stale copy and later save it
		-- over the newer data.
		local waitUntil = os.clock() + 30
		while (finalSaves[player.UserId] or 0) > 0 and player.Parent and os.clock() < waitUntil do
			task.wait(0.2)
		end
		local data, ownsLock = load(player)
		if not player.Parent then
			-- Left while loading: PlayerRemoving already ran, so clean up here
			-- and give the session lock back (or their next server waits for it).
			canSave[player] = nil
			if ownsLock then
				releaseLockOnly(player)
			end
			return
		end
		profiles[player] = data
		self:Sync(player)
		if not canSave[player] and store then
			-- (No store = Studio without API access: the Output warning is enough.)
			-- Tell the player: they can still play, but nothing will be saved
			-- (their real save is left untouched).
			S.Notify(
				player,
				"Santa's list is stuck! ❄",
				"We couldn't load your saved progress. You can still play, but this session won't be saved. Rejoin later to get it back.",
				"error",
				"Error"
			)
		end
		loadedEvent:Fire(player, data)
	end)
end

function DataManager:PlayerRemoving(player: Player)
	-- Clear the profile BEFORE the final save so any autosave still in flight
	-- sees the player is gone and doesn't re-stamp the session lock.
	local data = profiles[player]
	local allowed = canSave[player]
	profiles[player] = nil
	canSave[player] = nil
	if data and allowed then
		local userId = player.UserId
		finalSaves[userId] = (finalSaves[userId] or 0) + 1
		saveData(player, data, true)
		finalSaves[userId] -= 1
		if finalSaves[userId] <= 0 then
			finalSaves[userId] = nil
		end
	end
end

return DataManager
