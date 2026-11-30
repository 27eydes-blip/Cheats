--[[
	QuestManager  (ModuleScript)
	Location: ServerScriptService > Server > QuestManager

	Daily quests: every player gets Config.Quests.PerDay quests per UTC day
	(picked deterministically from Config.Quests.Pool). Other systems report
	progress with:

		S.QuestManager:Progress(player, "RecruitUnits", 3)

	Kinds: RecruitUnits, RecruitKrampus, BuildMachines, BuyUpgrades,
	HoldPlaza (seconds), DefeatEnemies, CollectCash, PlayRounds, WinRound,
	CatchGifts. The client claims finished quests with the ClaimQuest remote;
	the server checks the quest is really complete and not claimed yet.

	Progress is pushed to the client as a JSON string attribute "QuestState"
	(cheap to replicate, easy for the UI to read).
]]

local HttpService = game:GetService("HttpService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local QuestManager = {}

local S
local limiter = RateLimiter.new(Config.RateLimits.ClaimQuest[1], Config.RateLimits.ClaimQuest[2])
local dirty: { [Player]: boolean } = {}

-- Makes sure the player's quest list is for today. Returns the list.
local function ensureToday(player: Player, data)
	local today = GameMath.DayNumber(os.time())
	if data.Quests.Day ~= today or #data.Quests.List == 0 then
		local list = {}
		for _, id in ipairs(GameMath.PickQuests(today, player.UserId, Config.Quests.PerDay)) do
			table.insert(list, { Id = id, Progress = 0, Claimed = false })
		end
		data.Quests = { Day = today, List = list }
		dirty[player] = true
	end
	return data.Quests.List
end

local function sync(player: Player)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	local list = ensureToday(player, data)
	local out = {}
	for index, entry in ipairs(list) do
		local quest = Config.GetQuest(entry.Id)
		if quest then
			table.insert(out, {
				Index = index, -- the SERVER list index (unknown ids are skipped)
				Id = entry.Id,
				Text = quest.Text,
				Goal = quest.Goal,
				Progress = math.min(entry.Progress, quest.Goal),
				Claimed = entry.Claimed,
				XP = quest.XP,
				Cash = quest.Cash,
				Snowflakes = quest.Snowflakes,
			})
		end
	end
	local readyCount = 0
	for _, entry in ipairs(out) do
		if not entry.Claimed and entry.Progress >= entry.Goal then
			readyCount += 1
		end
	end
	player:SetAttribute("QuestState", HttpService:JSONEncode(out))
	player:SetAttribute("QuestsReady", readyCount)
	dirty[player] = nil
end

-- Adds progress to every quest of this kind.
function QuestManager:Progress(player: Player, kind: string, amount: number?)
	local data = S.DataManager:Get(player)
	if not data or type(kind) ~= "string" then
		return
	end
	local add = amount or 1
	if type(add) ~= "number" or add ~= add or add <= 0 then
		return
	end
	for _, entry in ipairs(ensureToday(player, data)) do
		local quest = Config.GetQuest(entry.Id)
		if quest and quest.Kind == kind and not entry.Claimed and entry.Progress < quest.Goal then
			local before = entry.Progress
			entry.Progress = math.min(quest.Goal, entry.Progress + add)
			dirty[player] = true
			if before < quest.Goal and entry.Progress >= quest.Goal then
				S.Notify(player, "Quest complete!", "✅ " .. quest.Text .. " - claim it in Quests!", "success", "QuestComplete")
			end
		end
	end
end

local function onClaim(player: Player, index: any)
	if not limiter:Allow(player) then
		return
	end
	if type(index) ~= "number" or index ~= index then
		return
	end
	index = math.floor(index)
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	local list = ensureToday(player, data)
	local entry = list[index]
	if not entry or entry.Claimed then
		return
	end
	local quest = Config.GetQuest(entry.Id)
	if not quest or entry.Progress < quest.Goal then
		return
	end
	entry.Claimed = true
	S.DataManager:AddStocking(player, quest.Cash)
	if S.EventManager then
		S.EventManager:AddSnowflakes(player, quest.Snowflakes, true)
	end
	S.DataManager:AddXP(player, quest.XP)
	S.Notify(
		player,
		"Ho Ho Ho! Quest reward!",
		"+" .. quest.XP .. " XP  +🍬 " .. Util.FormatNumber(quest.Cash) .. " (stocking)  +❄ " .. quest.Snowflakes,
		"success",
		"QuestComplete"
	)
	sync(player)
end

function QuestManager:Init(services)
	S = services
end

function QuestManager:Start()
	RemoteGuard.On("ClaimQuest", onClaim)
	S.DataManager.ProfileLoaded:Connect(function(player)
		sync(player)
	end)
	-- Push progress at most twice a second (progress can change many times per tick).
	Safe.Loop("QuestManager", "Server/QuestManager.luau", 0.5, function()
		for player in pairs(dirty) do
			if player.Parent then
				sync(player)
			else
				dirty[player] = nil
			end
		end
	end)
	-- Roll over to new quests at midnight UTC for players who stay online.
	Safe.Loop("QuestManager", "Server/QuestManager.luau", 60, function()
		for _, player in ipairs(game:GetService("Players"):GetPlayers()) do
			local data = S.DataManager:Get(player)
			if data and data.Quests.Day ~= GameMath.DayNumber(os.time()) then
				sync(player)
			end
		end
	end)
end

function QuestManager:PlayerRemoving(player: Player)
	dirty[player] = nil
end

return QuestManager
