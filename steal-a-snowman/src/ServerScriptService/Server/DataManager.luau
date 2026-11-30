--[[
	DataManager  (ModuleScript)
	Location: ServerScriptService > Server > DataManager

	Saves each player's progress with DataStoreService: Candy Cash, the
	creatures in their base, upgrades, eggs + nursery timers, revenge list,
	Snowflakes, cosmetics, settings and the LastOnline timestamp used for
	offline earnings (server time only: os.time()).

	* Retries: every DataStore call retries with back-off (Config.Data.Retries).
	* Session lock: while a server holds a player's data it stamps LockJob +
	  LockTime. Another server waits for the stamp to clear before loading,
	  so a fast server hop can't load stale data and dupe creatures. A stamp
	  older than Config.Data.LockTimeout (crashed server) is taken over.
	* If a load FAILS (outage) the session is "Broken": nothing is saved and
	  that player's base can't be stolen from / steal into (no dupes).

	Studio: Game Settings > Security > "Enable Studio Access to API Services"
	must be ON to test saving. Without it the game runs with fresh data
	("None" persistence) and steals still work (nothing persists).
]]

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local DataManager = {}

local DEFAULT_DATA = {
	Version = 1,
	Cash = Config.Income.StartCash,
	LifetimeCash = 0,
	LastOnline = 0, -- os.time() of the last save / leave (offline earnings)
	NextUid = 1, -- creature unique ids (per player)
	Base = {}, -- [tostring(slot)] = { Id, Mut, Uid, At }
	Upgrades = { Slots = 0, Vault = 0, Lasers = 0 },
	LockCooldownUntil = 0,
	RobuxLockReadyAt = 0,
	Eggs = {}, -- [eggId] = count
	Nursery = {}, -- [tostring(pot)] = { Egg, PlantedAt, HatchAt }
	ShopBuys = { Window = -1, Counts = {}, PersonalSeed = 0 },
	StolenBy = {}, -- recent thieves (revenge list): { UserId, Name, Creature, Mut, At }
	Stats = { Steals = 0, TimesStolen = 0, Saves = 0, Hatched = 0, NightsSurvived = 0, BestIncome = 0 },
	Secrets = {}, -- [secretId] = os.time() last claimed
	Snowflakes = 0, -- event currency
	Owned = {}, -- [skinId] = true
	Skin = "Classic",
	FriendsRewarded = {}, -- [tostring(userId)] = true
	Receipts = {}, -- recent developer product purchase ids (no double grants)
	Settings = { Graphics = "Auto", Music = true, Sfx = true, ChaseCam = true },
	TutorialDone = false,
}
DataManager.DEFAULT_DATA = DEFAULT_DATA

local store: DataStore? = nil
local profiles: { [Player]: any } = {}
local canSave: { [Player]: boolean } = {}
local saving: { [Player]: boolean } = {}
local released: { [Player]: boolean } = {}
local loadedEvent = Instance.new("BindableEvent")
DataManager.ProfileLoaded = loadedEvent.Event -- (player, data)

local function keyFor(userId: number): string
	return "Player_" .. tostring(userId)
end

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

local function createLeaderstats(player: Player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local cash = Instance.new("StringValue")
	cash.Name = "Cash"
	cash.Value = "0"
	cash.Parent = stats
	local income = Instance.new("StringValue")
	income.Name = "Per Sec"
	income.Value = "0"
	income.Parent = stats
	local steals = Instance.new("IntValue")
	steals.Name = "Steals"
	steals.Parent = stats
	stats.Parent = player
end

function DataManager:SetStat(player: Player, name: string, value: any)
	local stats = player:FindFirstChild("leaderstats")
	local stat: any = stats and stats:FindFirstChild(name)
	if stat then
		stat.Value = value
	end
end

local function load(player: Player)
	local data = nil
	local ok = false
	if store then
		local started = os.clock()
		while true do
			local lockedElsewhere = false
			local force = os.clock() - started >= Config.Data.LockMaxWait
			ok, data = withRetries(function()
				return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
					lockedElsewhere = false
					if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId and not force then
						if os.time() - (old.LockTime or 0) < Config.Data.LockTimeout then
							lockedElsewhere = true
							return nil
						end
					end
					if type(old) ~= "table" then
						old = Util.DeepCopy(DEFAULT_DATA)
					end
					old.LockJob = game.JobId
					old.LockTime = os.time()
					return old
				end)
			end, Config.Data.Retries)
			if not ok or not lockedElsewhere or not player.Parent then
				break
			end
			task.wait(Config.Data.LockPollSeconds)
		end
	end
	if store and not ok then
		warn("[SAS] DataManager (Server/DataManager.luau): could not load " .. player.Name .. "'s data. Progress will NOT be saved this session.")
		canSave[player] = false
	else
		canSave[player] = store ~= nil and type(data) == "table"
	end
	if type(data) ~= "table" then
		data = Util.DeepCopy(DEFAULT_DATA)
	end
	Util.Reconcile(data, DEFAULT_DATA)
	return data
end

-- Saves one player. Saves never overlap; nothing re-takes a released lock.
function DataManager:Save(player: Player, releaseLock: boolean?): boolean
	local data = profiles[player]
	if not data or not store or not canSave[player] or released[player] then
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
	data.LastOnline = os.time()
	local wrote = false
	local ok, err = withRetries(function()
		return (store :: DataStore):UpdateAsync(keyFor(player.UserId), function(old)
			wrote = false
			if type(old) == "table" and old.LockJob and old.LockJob ~= game.JobId then
				return nil -- another server owns this data now
			end
			data.LockJob = if releaseLock then nil else game.JobId
			data.LockTime = os.time()
			wrote = true
			return data
		end)
	end, Config.Data.Retries)
	saving[player] = nil
	if not ok then
		warn("[SAS] DataManager (Server/DataManager.luau): save failed for " .. player.Name .. ": " .. tostring(err))
		return false
	end
	if not wrote then
		warn("[SAS] DataManager (Server/DataManager.luau): " .. player.Name .. "'s data is locked by another server; save skipped.")
		return false
	end
	return true
end

-- "Saved" (DataStore working), "None" (no DataStore, e.g. Studio without
-- API access: nothing persists) or "Broken" (load failed: never save).
function DataManager:Persistence(player: Player): string
	if not store then
		return "None"
	end
	return canSave[player] and "Saved" or "Broken"
end

-- Used by steals: save NOW and report success. With no DataStore (Studio)
-- there is nothing to dupe, so it counts as success.
function DataManager:SaveNow(player: Player): boolean
	local persistence = self:Persistence(player)
	if persistence == "None" then
		return true
	elseif persistence == "Broken" then
		return false
	end
	return self:Save(player)
end

function DataManager:Get(player: Player)
	return profiles[player]
end

function DataManager:WaitForProfile(player: Player, timeout: number?)
	local limit = os.clock() + (timeout or 30)
	while not profiles[player] and player.Parent and os.clock() < limit do
		task.wait(0.1)
	end
	return profiles[player]
end

function DataManager:NewUid(player: Player): number
	local data = profiles[player]
	local uid = data.NextUid
	data.NextUid += 1
	return uid
end

-- Remembers a receipt id; returns false if it was already granted.
function DataManager:AddReceipt(player: Player, receiptId: string): boolean
	local data = profiles[player]
	if not data then
		return false
	end
	for _, id in ipairs(data.Receipts) do
		if id == receiptId then
			return false
		end
	end
	table.insert(data.Receipts, receiptId)
	while #data.Receipts > 50 do
		table.remove(data.Receipts, 1)
	end
	return true
end

function DataManager:Init(_services)
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore(Config.Data.StoreName)
	end)
	if ok then
		store = result
	else
		warn("[SAS] DataManager (Server/DataManager.luau): DataStores unavailable (" .. tostring(result) .. "). Turn on 'Enable Studio Access to API Services' to test saving.")
	end
end

function DataManager:Start()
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
	game:BindToClose(function()
		if not store then
			return
		end
		local pending = 0
		for _, player in ipairs(Players:GetPlayers()) do
			pending += 1
			task.spawn(function()
				self:Save(player, true)
				pending -= 1
			end)
		end
		local deadline = os.clock() + 25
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
			if canSave[player] then
				profiles[player] = data
				self:Save(player, true)
			end
			profiles[player] = nil
			canSave[player] = nil
			released[player] = nil
			return
		end
		profiles[player] = data
		loadedEvent:Fire(player, data)
	end)
end

-- Called by Main AFTER the other managers ran their PlayerRemoving (so a
-- carried creature has been returned to its owner before the final save).
function DataManager:PlayerRemoving(player: Player)
	if profiles[player] then
		self:Save(player, true)
	end
	profiles[player] = nil
	canSave[player] = nil
	saving[player] = nil
	released[player] = nil
end

return DataManager
