--[[
	DataManager  (ModuleScript)
	Location: ServerScriptService > Server > DataManager

	Saves everything a player owns with DataStoreService: Candy Cash,
	creatures, upgrades, eggs, nests, revenge list, settings.

	Safety:
	  * RETRIES: every DataStore call is retried with a growing delay.
	  * SESSION LOCK: while a server has a save loaded it stamps it with its
	    JobId. Another server waits for the stamp to be released, so a quick
	    server hop can never load stale data and duplicate creatures.
	  * If loading fails the player still plays, but NOTHING is saved (and
	    no offline cash is paid), so a DataStore outage can't wipe a save.
	  * OFFLINE EARNINGS use os.time() on the SERVER (LastSeen is written by
	    the server on every save) and GameMath.OfflinePayout caps them.

	Studio testing: Game Settings > Security > "Enable Studio Access to API
	Services" must be ON or data will not load/save.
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

local FILE = "Server/DataManager.luau"

-- The shape of a brand-new save file. New fields added here are
-- automatically added to old saves (see Util.Reconcile).
local DEFAULT_DATA = {
	Version = 1,
	Cash = Config.Economy.StartingCash,
	TotalEarned = 0,
	Creatures = {}, -- { Uid, Type, Mut?, Slot }
	NextUid = 1,
	Upgrades = { Slots = 0, Door = 0, Lasers = 0, Nests = 0 },
	Eggs = {}, -- [eggId] = count
	Nests = {}, -- { Slot, Egg, ReadyAt (os.time) }
	Shop = { RestockId = 0, Reroll = 0, Bought = {} },
	EventBought = {}, -- [itemId] = count
	LastSeen = 0, -- os.time() of the last save (offline earnings)
	PlaySeconds = 0,
	StolenBy = {}, -- newest first: { UserId, Name, Type, Mut, Time }
	Stats = { Steals = 0, Robbed = 0, Tags = 0, Hatched = 0, Bought = 0, Secrets = 0 },
	CaveClaimAt = 0,
	RobuxLockReadyAt = 0, -- os.time() when the next Robux lock may start
	Owned = {}, -- [skinId] = true
	Skin = "Default",
	Settings = { Graphics = "Auto", Music = true, Sfx = true, ScreenShake = true, ChaseCam = true },
	Receipts = {}, -- recent developer product purchase ids (prevents double grants)
	TutorialDone = false,
}

-- A fresh save table (also used for debug dummies).
function DataManager.NewData(): any
	return Util.DeepCopy(DEFAULT_DATA)
end

local store: DataStore? = nil
local profiles: { [Player]: any } = {}
local canSave: { [Player]: boolean } = {}
local lastSeenAtLoad: { [Player]: number } = {}
local loadedEvent = Instance.new("BindableEvent")

-- Fires (player) once a player's data is ready. Read it with
-- DataManager:Get(player): a table sent through the event would be a copy.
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
DataManager.WithRetries = withRetries

--------------------------------------------------------------------------
-- Cleaning a loaded save (never trust old data blindly)
--------------------------------------------------------------------------
local function cleanNumber(value: any, min: number, max: number, fallback: number): number
	if type(value) ~= "number" or value ~= value then
		return fallback
	end
	return math.clamp(value, min, max)
end

function DataManager.Clean(data: any)
	-- A field of the wrong type (corrupted save) is reset to its default.
	for key, default in pairs(DEFAULT_DATA) do
		if data[key] ~= nil and type(data[key]) ~= type(default) then
			data[key] = Util.DeepCopy(default)
		end
	end
	Util.Reconcile(data, DEFAULT_DATA)
	data.Cash = math.floor(cleanNumber(data.Cash, 0, Config.Economy.MaxCash, Config.Economy.StartingCash))
	data.TotalEarned = cleanNumber(data.TotalEarned, 0, math.huge, 0)
	data.NextUid = math.floor(cleanNumber(data.NextUid, 1, 2 ^ 50, 1))
	data.LastSeen = cleanNumber(data.LastSeen, 0, 2 ^ 40, 0)
	data.PlaySeconds = cleanNumber(data.PlaySeconds, 0, 2 ^ 40, 0)
	for _, kind in ipairs(Config.UpgradeOrder) do
		data.Upgrades[kind] = math.floor(cleanNumber(data.Upgrades[kind], 0, GameMath.MaxLevel(kind), 0))
	end
	if type(data.Creatures) ~= "table" then
		data.Creatures = {}
	end
	local removed = GameMath.SanitizeCreatures(data.Creatures, GameMath.SlotCount(data.Upgrades.Slots))
	if type(data.Eggs) ~= "table" then
		data.Eggs = {}
	end
	for eggId, count in pairs(data.Eggs) do
		if Config.GetEgg(eggId) then
			data.Eggs[eggId] = math.floor(cleanNumber(count, 0, Config.EggCap, 0))
		else
			data.Eggs[eggId] = nil
		end
	end
	if type(data.Nests) ~= "table" then
		data.Nests = {}
	end
	local nestCount = GameMath.NestCount(data.Upgrades.Nests)
	local usedNests = {}
	for index = #data.Nests, 1, -1 do
		local nest = data.Nests[index]
		local ok = type(nest) == "table"
			and Config.GetEgg(nest.Egg) ~= nil
			and type(nest.Slot) == "number"
			and nest.Slot >= 1
			and nest.Slot <= nestCount
			and math.floor(nest.Slot) == nest.Slot
			and type(nest.ReadyAt) == "number"
			and not usedNests[nest.Slot]
		if ok then
			usedNests[nest.Slot] = true
		else
			table.remove(data.Nests, index)
		end
	end
	if not Config.Skins[data.Skin] then
		data.Skin = "Default"
	end
	while #data.StolenBy > Config.Social.RevengeKeep do
		table.remove(data.StolenBy)
	end
	return removed
end

--------------------------------------------------------------------------
-- Leaderstats (shown in the default Roblox player list)
--------------------------------------------------------------------------
local function createLeaderstats(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"

	local cash = Instance.new("IntValue")
	cash.Name = "Cash"
	cash.Parent = stats

	local income = Instance.new("IntValue")
	income.Name = "Per Sec"
	income.Parent = stats

	local steals = Instance.new("IntValue")
	steals.Name = "Steals"
	steals.Parent = stats

	stats.Parent = player
end

function DataManager:SetStat(player: Player, name: string, value: number)
	local stats = player:FindFirstChild("leaderstats")
	local stat = stats and stats:FindFirstChild(name)
	if stat then
		(stat :: IntValue).Value = math.floor(math.min(value, 2 ^ 53))
	end
end

--------------------------------------------------------------------------
-- Loading / saving
--------------------------------------------------------------------------
local saving: { [Player]: boolean } = {} -- a save is in flight
local released: { [Player]: boolean } = {} -- the final (lock-releasing) save happened

local function load(player: Player)
	local data = nil
	local ok = false
	local settings = Config.Data
	if store then
		local started = os.clock()
		local lockedElsewhere = false
		while true do
			lockedElsewhere = false
			local force = os.clock() - started >= settings.LockMaxWait
			ok, data = withRetries(function()
				return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
					lockedElsewhere = false -- the transform can run more than once
					if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId and not force then
						if os.time() - (old.LockTime or 0) < settings.LockTimeout then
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
			end, settings.Retries)
			if not ok or not lockedElsewhere or not player.Parent then
				break
			end
			task.wait(settings.LockPollSeconds)
		end
		if lockedElsewhere then
			ok = false -- the player left while another server still held the save
		end
	end

	if not ok or type(data) ~= "table" then
		warn("[SAS] DataManager (" .. FILE .. "): Could not load data for " .. player.Name .. ". Using defaults; progress will NOT be saved this session.")
		data = Util.DeepCopy(DEFAULT_DATA)
		canSave[player] = false
	else
		canSave[player] = true
	end

	local removed = DataManager.Clean(data)
	if removed > 0 then
		warn(string.format("[SAS] DataManager (%s): removed %d bad creature record(s) from %s's save.", FILE, removed, player.Name))
	end
	-- Remember when they were last seen, then stamp "now" so offline cash
	-- can only ever be claimed once per absence.
	lastSeenAtLoad[player] = canSave[player] and data.LastSeen or 0
	data.LastSeen = os.time()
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
			data.LastSeen = os.time()
			wrote = true
			return data
		end)
	end, Config.Data.Retries)
	saving[player] = nil
	if not ok then
		warn("[SAS] DataManager (" .. FILE .. "): Save failed for " .. player.Name .. ": " .. tostring(err))
		return false
	end
	if not wrote then
		warn("[SAS] DataManager (" .. FILE .. "): " .. player.Name .. "'s data is locked by another server; this save was skipped.")
		return false
	end
	return true
end

-- Saves soon without blocking the caller (used right after a steal so the
-- loser's save is written before the winner's: a crash in between can lose
-- a creature but never duplicate it).
function DataManager:SaveSoon(first: Player?, second: Player?)
	task.spawn(function()
		if first and profiles[first] then
			self:Save(first)
		end
		if second and profiles[second] then
			self:Save(second)
		end
	end)
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------

-- Returns the player's data table (or nil while loading).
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

-- True when the player's data loaded from the DataStore and will be saved.
function DataManager:CanSave(player: Player): boolean
	return canSave[player] == true and profiles[player] ~= nil
end

-- Offline earnings for this visit. Pays at most once: the second call
-- returns 0. Returns payout, secondsCounted.
function DataManager:TakeOfflinePayout(player: Player, isVIP: boolean?, doubleCash: boolean?): (number, number)
	local data = profiles[player]
	local lastSeen = lastSeenAtLoad[player]
	if not data or not lastSeen then
		return 0, 0
	end
	lastSeenAtLoad[player] = nil
	return GameMath.OfflinePayout(GameMath.BaseIncome(data.Creatures), lastSeen, os.time(), isVIP, doubleCash)
end

-- A new unique creature id for this player's save.
function DataManager.NewUid(userId: number, data: any): string
	local uid = string.format("%d_%d", userId, data.NextUid)
	data.NextUid += 1
	return uid
end

--------------------------------------------------------------------------
-- Lifecycle (called by Main)
--------------------------------------------------------------------------
function DataManager:Init(_services)
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore(Config.Data.StoreName)
	end)
	if ok then
		store = result
	else
		warn("[SAS] DataManager (" .. FILE .. "): DataStores unavailable (" .. tostring(result) .. "). Turn on 'Enable Studio Access to API Services' to test saving.")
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
		-- Also wait for saves already in flight (a player who just left).
		local deadline = os.clock() + 25
		while (pending > 0 or next(saving) ~= nil) and os.clock() < deadline do
			task.wait(0.2)
		end
	end)
end

local function forget(player: Player)
	profiles[player] = nil
	canSave[player] = nil
	saving[player] = nil
	released[player] = nil
	lastSeenAtLoad[player] = nil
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
			forget(player)
			return
		end
		profiles[player] = data
		loadedEvent:Fire(player)
	end)
end

function DataManager:PlayerRemoving(player: Player)
	self:Save(player, true)
	forget(player)
end

return DataManager
