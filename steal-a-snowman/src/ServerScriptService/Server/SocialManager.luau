--[[
	SocialManager  (ModuleScript)
	Location: ServerScriptService > Server > SocialManager

	  * FRIEND BONUS: +10% income per friend in the same server (max 3).
	  * INVITE REWARD: when a friend joins through your invite
	    (GetJoinData().ReferredByPlayerId) you get Candy Cash + Snowflakes,
	    once per friend ever (saved in FriendsRewarded).
	  * GLOBAL LEADERBOARD of the richest bases (OrderedDataStore of income
	    per second), shown on the GlobalBoard and in the UI.
	  * RICHEST BASE BEACON: the richest base in the server gets a gold beam
	    so everyone knows who to rob (anti-snowball by design).
	The revenge list lives in StealManager (who stole from you + Revenge).
]]

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local SocialManager = {}

local S
local map: Model? = nil
local friends: { [Player]: { [Player]: boolean } } = {}
local board: OrderedDataStore? = nil
local nameCache: { [number]: string } = {}
local lastBoard = {}

-- Injectable friend check (the sims replace it).
SocialManager.AreFriends = function(a: Player, b: Player): boolean
	local ok, result = pcall(function()
		return a:IsFriendsWithAsync(b.UserId)
	end)
	return ok and result == true
end

function SocialManager:FriendCount(player: Player): number
	local n = 0
	for other in pairs(friends[player] or {}) do
		if other.Parent == Players then
			n += 1
		end
	end
	return math.min(n, Config.Income.FriendBonusMax)
end

local function link(a: Player, b: Player)
	friends[a] = friends[a] or {}
	friends[b] = friends[b] or {}
	friends[a][b] = true
	friends[b][a] = true
end

function SocialManager:RewardInvite(referrer: Player, friend: Player): boolean
	local data = S.DataManager:Get(referrer)
	if not data or not S.DataManager:Get(friend) then
		return false
	end
	-- Only once per friend, and never while saving is broken (no farming
	-- by rejoining during an outage).
	local key = tostring(friend.UserId)
	if data.FriendsRewarded[key] or S.DataManager:Persistence(referrer) == "Broken" then
		return false
	end
	data.FriendsRewarded[key] = true
	S.BaseManager:AddCash(referrer, Config.Social.InviteRewardCash)
	data.Snowflakes += Config.Social.InviteRewardSnowflakes
	S.Notify(referrer, friend.DisplayName .. " joined from your invite! +$" .. Config.Social.InviteRewardCash .. " +" .. Config.Social.InviteRewardSnowflakes .. " Snowflakes", "success", "OfflineCash")
	S.BaseManager:PushProfile(referrer)
	return true
end

function SocialManager:ProfileLoaded(player: Player)
	task.spawn(function()
		for _, other in ipairs(Players:GetPlayers()) do
			if other ~= player and SocialManager.AreFriends(player, other) then
				link(player, other)
				S.Notify(other, "Your friend " .. player.DisplayName .. " joined! +10% income together", "info", "Click")
			end
		end
		local ok, joinData = pcall(function()
			return player:GetJoinData()
		end)
		local referrerId = ok and type(joinData) == "table" and joinData.ReferredByPlayerId or nil
		if type(referrerId) == "number" and referrerId ~= 0 then
			local referrer = Players:GetPlayerByUserId(referrerId)
			if referrer and friends[player] and friends[player][referrer] then
				self:RewardInvite(referrer, player)
			end
		end
	end)
end

function SocialManager:PlayerRemoving(player: Player)
	for other in pairs(friends[player] or {}) do
		if friends[other] then
			friends[other][player] = nil
		end
	end
	friends[player] = nil
end

--------------------------------------------------------------------------
-- Richest beacon + leaderboard
--------------------------------------------------------------------------
function SocialManager:UpdateBeacon()
	local richest, best = nil, 0
	for _, player in ipairs(S.BaseManager:Players()) do
		local income = S.BaseManager:Income(player)
		if income > best then
			richest, best = player, income
		end
	end
	Remotes.GameState():SetAttribute("RichestUserId", richest and richest.UserId or 0)
	if not Config.Social.RichestBeacon or not map then
		return richest
	end
	for i = 1, Config.Map.BaseCount do
		local base = S.BaseManager:BaseModel(i)
		local beacon = base and base:FindFirstChild("Beacon") :: BasePart?
		if beacon then
			local on = richest ~= nil and S.BaseManager:GetBaseIndex(richest) == i
			beacon.Transparency = on and 0.35 or 1
			beacon:SetAttribute("On", on)
		end
	end
	return richest
end

local function nameOf(userId: number): string
	if nameCache[userId] then
		return nameCache[userId]
	end
	local online = Players:GetPlayerByUserId(userId)
	if online then
		nameCache[userId] = online.DisplayName
		return online.DisplayName
	end
	local ok, name = pcall(function()
		return Players:GetNameFromUserIdAsync(userId)
	end)
	nameCache[userId] = ok and name or ("Player " .. userId)
	return nameCache[userId]
end

-- Returns the top list { {UserId, Name, Income}, ... }.
function SocialManager:RefreshLeaderboard()
	local entries = {}
	if board then
		for _, player in ipairs(S.BaseManager:Players()) do
			local income = math.floor(S.BaseManager:Income(player))
			if income > 0 and player.UserId > 0 then
				pcall(function()
					(board :: OrderedDataStore):SetAsync(tostring(player.UserId), income)
				end)
			end
		end
		local ok, pages = pcall(function()
			return (board :: OrderedDataStore):GetSortedAsync(false, Config.Social.LeaderboardSize)
		end)
		if ok and pages then
			local okPage, page = pcall(function()
				return pages:GetCurrentPage()
			end)
			if okPage then
				for _, item in ipairs(page) do
					local id = tonumber(item.key)
					if id then
						table.insert(entries, { UserId = id, Name = nameOf(id), Income = item.value })
					end
				end
			end
		end
	end
	if #entries == 0 then
		-- Studio / outage: this server's bases.
		for _, player in ipairs(S.BaseManager:Players()) do
			table.insert(entries, { UserId = player.UserId, Name = player.DisplayName, Income = math.floor(S.BaseManager:Income(player)) })
		end
		table.sort(entries, function(a, b)
			return a.Income > b.Income
		end)
		while #entries > Config.Social.LeaderboardSize do
			table.remove(entries)
		end
	end
	lastBoard = entries
	Remotes.Event("Leaderboard"):FireAllClients(entries)
	local boardPart = map and map:FindFirstChild("GlobalBoard")
	local gui = boardPart and boardPart:FindFirstChild("BoardGui")
	local label: any = gui and gui:FindFirstChild("Label")
	if label then
		local lines = { "RICHEST BASES" }
		for i, e in ipairs(entries) do
			table.insert(lines, string.format("%d. %s  $%s/s", i, e.Name, Util.FormatCash(e.Income)))
		end
		label.Text = table.concat(lines, "\n")
	end
	return entries
end

function SocialManager:Leaderboard()
	return lastBoard
end

function SocialManager:Init(services, builtMap: Model)
	S = services
	map = builtMap
	local ok, result = pcall(function()
		return DataStoreService:GetOrderedDataStore(Config.Social.LeaderboardStore)
	end)
	if ok then
		board = result
	end
end

function SocialManager:Start()
	S.Safe.Loop("SocialManager", "Server/SocialManager.luau", 5, function()
		self:UpdateBeacon()
	end)
	task.delay(10, function()
		self:RefreshLeaderboard()
	end)
	S.Safe.Loop("SocialManager", "Server/SocialManager.luau", Config.Social.LeaderboardRefresh, function()
		self:RefreshLeaderboard()
	end)
end

return SocialManager
