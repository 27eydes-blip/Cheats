--[[
	SocialManager  (ModuleScript)
	Location: ServerScriptService > Server > SocialManager

	Friend features (there is NO trading or gifting on purpose: nothing a
	player owns can be sent to another player, so there is nothing to dupe):

	  * FRIEND BONUS: +10% cash per friend in your server (max +30%). The
	    Invite button on the client opens Roblox's invite prompt.
	  * REVENGE: your save remembers the last players who robbed you. The
	    Revenge button lists them; "Track" points an arrow at their base.
	    Stealing back is twice as fast and pays a bonus (see StealManager).
	  * RICHEST BASES: a global leaderboard (OrderedDataStore) shown on the
	    board in the map and in the Top panel.
	  * Player settings and the tutorial flag are saved here too.
]]

local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local SocialManager = {}

local S
local board: any = nil -- OrderedDataStore
local top: { any } = {} -- { { UserId, Name, Value } }
local names: { [number]: string } = {}

--------------------------------------------------------------------------
-- Friend bonus
--------------------------------------------------------------------------
-- Counts each player's friends in this server and stores it on their base.
function SocialManager:RefreshFriends(leaving: Player?)
	local players = Players:GetPlayers()
	local index = leaving and table.find(players, leaving)
	if index then
		table.remove(players, index) -- still listed while PlayerRemoving runs
	end
	for _, player in ipairs(players) do
		local base = S.BaseManager:GetBase(player)
		if base then
			local count = 0
			for _, other in ipairs(players) do
				if other ~= player then
					local ok, friends = pcall(function()
						return player:IsFriendsWith(other.UserId)
					end)
					if ok and friends then
						count += 1
					end
				end
			end
			if base.Owner == player and count ~= base.Friends then
				local before = GameMath.FriendBonus(base.Friends)
				base.Friends = count
				local after = GameMath.FriendBonus(count)
				player:SetAttribute("FriendBonus", after)
				if after > before then
					S.Notify(player, "🤝 Friend bonus!", string.format("+%d%% Candy Cash while your friends are here.", math.floor(after * 100 + 0.5)), "success", "PurchaseDing")
				end
			end
		end
	end
end

--------------------------------------------------------------------------
-- Revenge
--------------------------------------------------------------------------
-- Adds the revenge list (who robbed me, are they here, where is their base)
-- to the profile snapshot.
function SocialManager:DecorateProfile(player: Player, snapshot: any)
	local list = {}
	local now = os.time()
	for _, entry in ipairs(snapshot.StolenBy or {}) do
		local thiefBase = S.BaseManager:GetBaseByUserId(entry.UserId)
		table.insert(list, {
			UserId = entry.UserId,
			Name = entry.Name,
			Creature = Util.CreatureName(entry.Type, entry.Mut),
			Ago = math.max(0, now - (entry.Time or now)),
			Online = thiefBase ~= nil,
			BaseIndex = thiefBase and thiefBase.Index or 0,
			Active = now - (entry.Time or 0) < Config.Social.RevengeSeconds,
		})
	end
	snapshot.Revenge = list
	snapshot.RevengeTarget = player:GetAttribute("RevengeTarget") or 0
	snapshot.FriendBonus = player:GetAttribute("FriendBonus") or 0
end

-- Points the player's revenge arrow at a thief's base (0 clears it).
function SocialManager:SetRevengeTarget(player: Player, userId: number): boolean
	local base = S.BaseManager:GetBase(player)
	if not base then
		return false
	end
	if userId == 0 then
		player:SetAttribute("RevengeTarget", 0)
		player:SetAttribute("RevengeBase", 0)
		return true
	end
	local robbedMe = false
	for _, entry in ipairs(base.Data.StolenBy) do
		if entry.UserId == userId then
			robbedMe = true
			break
		end
	end
	local thiefBase = S.BaseManager:GetBaseByUserId(userId)
	if not robbedMe or not thiefBase then
		S.Notify(player, "Revenge", robbedMe and "They aren't in this server right now." or "That player never robbed you.", "error", "Error")
		return false
	end
	player:SetAttribute("RevengeTarget", userId)
	player:SetAttribute("RevengeBase", thiefBase.Index)
	S.Notify(player, "😈 Revenge!", string.format("Follow the arrow to %s's base. Stealing back is 2x faster.", thiefBase.Name), "steal", "Callout")
	return true
end

--------------------------------------------------------------------------
-- Global leaderboard
--------------------------------------------------------------------------
local function nameFor(userId: number): string
	if names[userId] then
		return names[userId]
	end
	local online = Players:GetPlayerByUserId(userId)
	local name = online and online.DisplayName or nil
	if not name then
		local ok, result = pcall(function()
			return Players:GetNameFromUserIdAsync(userId)
		end)
		name = ok and result or ("Player " .. userId)
	end
	names[userId] = name :: string
	return name :: string
end

local function drawBoard()
	local map = S.MapBuilder:GetMap()
	local model = map and map:FindFirstChild("Leaderboard")
	local boardPart = model and model:FindFirstChild("Board")
	local gui = boardPart and boardPart:FindFirstChild("BoardGui")
	local label = gui and gui:FindFirstChild("Label")
	if not label then
		return
	end
	local lines = { "🏆 RICHEST BASES" }
	for rank, entry in ipairs(top) do
		table.insert(lines, string.format("%d. %s  🍬 %s", rank, entry.Name, Util.Short(entry.Value)))
	end
	if #top == 0 then
		table.insert(lines, "Be the first!")
	end
	label.Text = table.concat(lines, "\n")
end

-- Writes everyone's net worth and reads the top list.
function SocialManager:RefreshLeaderboard()
	if not board then
		drawBoard()
		return
	end
	for _, player in ipairs(Players:GetPlayers()) do
		local base = S.BaseManager:GetBase(player)
		if base and S.DataManager:CanSave(player) then
			local worth = math.min(GameMath.NetWorth(base.Data.Cash, base.Data.Creatures), 2 ^ 52)
			S.DataManager.WithRetries(function()
				board:SetAsync(tostring(player.UserId), worth)
			end, 2)
		end
	end
	local ok, pages = S.DataManager.WithRetries(function()
		return board:GetSortedAsync(false, Config.Social.LeaderboardSize)
	end, 2)
	if ok and pages then
		local list = {}
		for _, entry in ipairs(pages:GetCurrentPage()) do
			local userId = tonumber(entry.key) or 0
			table.insert(list, { UserId = userId, Name = nameFor(userId), Value = entry.value })
		end
		top = list
	end
	drawBoard()
end

function SocialManager:GetTop(): { any }
	return top
end

--------------------------------------------------------------------------
-- Settings + tutorial
--------------------------------------------------------------------------
local GRAPHICS = { Auto = true, Low = true, Medium = true, High = true }

function SocialManager:SaveSettings(player: Player, settings: any): boolean
	local data = S.DataManager:Get(player)
	if not data or type(settings) ~= "table" then
		return false
	end
	if type(settings.Graphics) == "string" and GRAPHICS[settings.Graphics] then
		data.Settings.Graphics = settings.Graphics
	end
	for _, key in ipairs({ "Music", "Sfx", "ScreenShake", "ChaseCam" }) do
		if type(settings[key]) == "boolean" then
			data.Settings[key] = settings[key]
		end
	end
	return true
end

--------------------------------------------------------------------------
-- Requests
--------------------------------------------------------------------------
local function onSetRevengeTarget(player: Player, userId: any)
	if type(userId) ~= "number" or userId ~= userId or math.floor(userId) ~= userId or math.abs(userId) > 2 ^ 53 then
		return
	end
	SocialManager:SetRevengeTarget(player, userId)
end

local function onSaveSettings(player: Player, settings: any)
	if type(settings) ~= "table" then
		return
	end
	SocialManager:SaveSettings(player, settings)
end

local function onTutorialDone(player: Player)
	local data = S.DataManager:Get(player)
	if data then
		data.TutorialDone = true
	end
end

local function onGetLeaderboard(_player: Player)
	return top
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function SocialManager:Init(services)
	S = services
	local ok, result = pcall(function()
		return DataStoreService:GetOrderedDataStore(Config.Social.LeaderboardStore)
	end)
	if ok then
		board = result
	end
end

function SocialManager:Start()
	RemoteGuard.On("SetRevengeTarget", onSetRevengeTarget)
	RemoteGuard.On("SaveSettings", onSaveSettings)
	RemoteGuard.On("TutorialDone", onTutorialDone)
	RemoteGuard.OnInvoke("GetLeaderboard", onGetLeaderboard)
	S.DataManager.ProfileLoaded:Connect(function()
		task.defer(function()
			self:RefreshFriends(nil)
		end)
	end)
	task.spawn(function()
		task.wait(5)
		while true do
			local ok, err = pcall(self.RefreshLeaderboard, self)
			if not ok then
				warn("[SAS] SocialManager (Server/SocialManager.luau): leaderboard refresh failed: " .. tostring(err))
			end
			task.wait(Config.Social.LeaderboardRefresh)
		end
	end)
	task.spawn(function()
		while true do
			task.wait(30)
			pcall(self.RefreshFriends, self, nil)
		end
	end)
end

function SocialManager:PlayerRemoving(player: Player)
	-- Anyone tracking this player loses their arrow; friend counts change.
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= player and other:GetAttribute("RevengeTarget") == player.UserId then
			other:SetAttribute("RevengeTarget", 0)
			other:SetAttribute("RevengeBase", 0)
		end
	end
	-- In its own thread: IsFriendsWith can yield and must not delay the save.
	task.spawn(function()
		pcall(self.RefreshFriends, self, player)
	end)
end

return SocialManager
