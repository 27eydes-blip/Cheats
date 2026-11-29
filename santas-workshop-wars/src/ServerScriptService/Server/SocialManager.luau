--[[
	SocialManager  (ModuleScript)
	Location: ServerScriptService > Server > SocialManager

	  * Friend bonus: playing in the same server as a Roblox friend gives
	    BOTH players Candy Cash (stocking) + Snowflakes, once per friend.
	    The client's "Invite friends" button opens Roblox's invite prompt.
	  * Global leaderboard: all-time Wins and Points in OrderedDataStores,
	    shown on the glowing board by the plaza and in the 🏆 Top panel.
	  * Emotes: validated, rate-limited celebration bursts everyone sees.
	  * Join your friend: teleports you to the server a friend is playing
	    in (the friendship is checked on the server).
]]

local DataStoreService = game:GetService("DataStoreService")
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TeleportService = game:GetService("TeleportService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local SocialManager = {}

local S
local winsStore: OrderedDataStore? = nil
local pointsStore: OrderedDataStore? = nil
local nameCache: { [number]: string } = {}
local emoteLimiter = RateLimiter.new(Config.RateLimits.Emote[1], Config.RateLimits.Emote[2])
local joinLimiter = RateLimiter.new(Config.RateLimits.JoinFriend[1], Config.RateLimits.JoinFriend[2])
local lastRecorded: { [Player]: number } = {}

local EMOTES = {}
for _, emote in ipairs(Config.Social.Emotes) do
	EMOTES[emote.Id] = emote
end

--------------------------------------------------------------------------
-- Friend bonus
--------------------------------------------------------------------------
local function isFriends(a: Player, b: Player): boolean
	local ok, result = pcall(function()
		return a:IsFriendsWithAsync(b.UserId)
	end)
	return ok and result == true
end

local function rewardPair(a: Player, b: Player)
	for _, pair in ipairs({ { a, b }, { b, a } }) do
		local player, friend = pair[1], pair[2]
		local data = S.DataManager:Get(player)
		local key = tostring(friend.UserId)
		if data and S.DataManager:CanSave(player) and not data.FriendsRewarded[key] then
			data.FriendsRewarded[key] = true
			S.DataManager:AddStocking(player, Config.Social.FriendBonusCash)
			if S.EventManager then
				S.EventManager:AddSnowflakes(player, Config.Social.FriendBonusSnowflakes, true)
			end
			S.Notify(
				player,
				"Friends make it merrier! 🎄",
				"Playing with " .. friend.DisplayName .. ": +🍬 " .. Config.Social.FriendBonusCash .. " (stocking) +❄ " .. Config.Social.FriendBonusSnowflakes,
				"success",
				"GiftPop"
			)
		elseif data then
			S.Notify(player, "Ho Ho Ho!", "Your friend " .. friend.DisplayName .. " is here! 🎅", "info")
		end
	end
end

local function checkFriends(player: Player)
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= player and isFriends(player, other) then
			S.DataManager:WaitForProfile(other, 10)
			rewardPair(player, other)
		end
	end
end

--------------------------------------------------------------------------
-- Global leaderboard
--------------------------------------------------------------------------
local function nameFor(userId: number): string
	if nameCache[userId] then
		return nameCache[userId]
	end
	local ok, name = pcall(function()
		return Players:GetNameFromUserIdAsync(userId)
	end)
	if ok and name then
		nameCache[userId] = name
		return name
	end
	return "Elf #" .. tostring(userId)
end

-- Writes a player's all-time Wins / Points (throttled to once per 60 s).
function SocialManager:Record(player: Player)
	local data = S.DataManager:Get(player)
	if not data or not winsStore or not pointsStore then
		return
	end
	-- A profile that failed to load holds default stats; writing them would
	-- wipe the player's real all-time entry on the global boards.
	if not S.DataManager:CanSave(player) then
		return
	end
	local now = os.clock()
	if lastRecorded[player] and now - lastRecorded[player] < 60 then
		return
	end
	lastRecorded[player] = now
	local key = tostring(player.UserId)
	local wins, total = math.floor(data.Wins), math.floor(data.TotalPoints)
	task.spawn(function()
		pcall(function()
			(winsStore :: OrderedDataStore):SetAsync(key, wins)
		end)
		pcall(function()
			(pointsStore :: OrderedDataStore):SetAsync(key, total)
		end)
	end)
end

local function fetchTop(store: OrderedDataStore?)
	if not store then
		return {}
	end
	local ok, pages = pcall(function()
		return store:GetSortedAsync(false, Config.Social.GlobalBoardSize)
	end)
	if not ok or not pages then
		return {}
	end
	local list = {}
	for rank, entry in ipairs(pages:GetCurrentPage()) do
		local userId = tonumber(entry.key) or 0
		table.insert(list, { Rank = rank, Name = nameFor(userId), Value = entry.value })
	end
	return list
end

local function paintBoard(top)
	local map = S.MapBuilder.Map
	local board = map and map:FindFirstChild("GlobalBoard", true)
	local list = board and board:FindFirstChild("List", true)
	if not list then
		return
	end
	for _, child in ipairs(list:GetChildren()) do
		if child:IsA("TextLabel") then
			child:Destroy()
		end
	end
	for i, entry in ipairs(top.Wins) do
		local label = Instance.new("TextLabel")
		label.BackgroundTransparency = 1
		label.Size = UDim2.new(1, 0, 0.085, 0)
		label.LayoutOrder = i
		label.Font = Enum.Font.FredokaOne
		label.TextScaled = true
		label.TextColor3 = Color3.fromRGB(255, 255, 255)
		if i == 1 then
			label.TextColor3 = Color3.fromRGB(255, 210, 70)
		end
		label.Text = string.format("#%d  %s  •  🏆 %s", i, entry.Name, Util.FormatNumber(entry.Value))
		label.Parent = list
	end
end

local function refreshBoard()
	local top = { Wins = fetchTop(winsStore), Points = fetchTop(pointsStore) }
	Remotes.GameState():SetAttribute("GlobalBoard", HttpService:JSONEncode(top))
	paintBoard(top)
end

--------------------------------------------------------------------------
-- Emotes + join friend
--------------------------------------------------------------------------
local function onEmote(player: Player, emoteId: any)
	if not emoteLimiter:Allow(player) or type(emoteId) ~= "string" then
		return
	end
	local emote = EMOTES[emoteId]
	if not emote then
		return
	end
	S.Effect("Emote", { UserId = player.UserId, Icon = emote.Icon })
end

-- The client only says WHICH friend; the server looks up where that
-- friend really is (the client's job id is never trusted).
local function onJoinFriend(player: Player, friendId: any, _clientJobId: any)
	if not joinLimiter:Allow(player) then
		return
	end
	if type(friendId) ~= "number" or friendId ~= friendId or friendId <= 0 then
		return
	end
	local ok, friends = pcall(function()
		return player:IsFriendsWithAsync(friendId)
	end)
	if not ok or not friends then
		S.Notify(player, "Hmm…", "You can only join your Roblox friends. 🎄", "error", "Error")
		return
	end
	-- pcall returns (ok, isCurrentInstance, errorMessage, placeId, jobId).
	-- The first value says the friend is in THIS server, not that the lookup worked.
	local lookupOk, isCurrentInstance, _, friendPlace, friendJob = pcall(TeleportService.GetPlayerPlaceInstanceAsync, TeleportService, friendId)
	if lookupOk and (isCurrentInstance or friendJob == game.JobId) then
		S.Notify(player, "Ho Ho Ho!", "Your friend is already in this server! 🎄", "info")
		return
	end
	if not lookupOk or friendPlace ~= game.PlaceId or type(friendJob) ~= "string" or friendJob == "" then
		S.Notify(player, "Hmm…", "Couldn't find your friend's server right now. 🎄", "error", "Error")
		return
	end
	S.Notify(player, "Ho Ho Ho!", "Sleighing you over to your friend's server… 🛷", "info", "SleighBells")
	local options = Instance.new("TeleportOptions")
	options.ServerInstanceId = friendJob
	local teleported, err = pcall(function()
		TeleportService:TeleportAsync(game.PlaceId, { player }, options)
	end)
	if not teleported then
		S.Notify(player, "Oops!", "Couldn't join that server (" .. tostring(err) .. ").", "error", "Error")
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function SocialManager:Init(services)
	S = services
	pcall(function()
		winsStore = DataStoreService:GetOrderedDataStore(Config.Social.WinsStore)
		pointsStore = DataStoreService:GetOrderedDataStore(Config.Social.PointsStore)
	end)
end

function SocialManager:Start()
	RemoteGuard.On("Emote", onEmote)
	RemoteGuard.On("JoinFriend", onJoinFriend)
	-- Teleports usually fail asynchronously: tell the player.
	TeleportService.TeleportInitFailed:Connect(function(player, _result, message)
		S.Notify(player, "Oops!", "Couldn't join that server: " .. tostring(message), "error", "Error")
	end)
	S.DataManager.ProfileLoaded:Connect(function(player)
		task.spawn(checkFriends, player)
	end)
	task.spawn(function()
		while true do
			local ok, err = pcall(refreshBoard)
			if not ok then
				warn("[SWW] SocialManager (Server/SocialManager.luau): " .. tostring(err))
			end
			task.wait(Config.Social.GlobalBoardRefresh)
		end
	end)
end

function SocialManager:PlayerRemoving(player: Player)
	-- Final write so the board includes this session (bypasses the throttle).
	lastRecorded[player] = nil
	self:Record(player)
	lastRecorded[player] = nil
end

return SocialManager
