--[[
	RoundManager  (ModuleScript)
	Location: ServerScriptService > Server > RoundManager

	The game loop:
		Waiting      -> not enough players yet
		Intermission -> lobby countdown (Config.Round.Intermission seconds,
		                Config.DebugIntermission when Config.Debug is on)
		Playing      -> 10 minute round; tycoons + units + capture scoring active
		Ending       -> winner banner, crown, fireworks, rewards

	Round state is replicated through attributes on ReplicatedStorage.GameState
	(State, TimeLeft, Round) so every client UI can read it.
	Points are per round. Wins / XP / Stocking rewards are saved by DataManager.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))
local GameMath = require(Shared:WaitForChild("GameMath"))

local RoundManager = {}

local S
local gameState: Folder
local state = "Waiting"
local roundNumber = 0
local points: { [Player]: number } = {}
local ready: { [Player]: boolean } = {}
local readyLimiter = nil

local function updateReady()
	local count = 0
	for player in pairs(ready) do
		if player.Parent then
			count += 1
		end
	end
	gameState:SetAttribute("ReadyCount", count)
	return count
end

function RoundManager:ReadyCount(): number
	return updateReady()
end

local function setState(newState: string)
	state = newState
	gameState:SetAttribute("State", newState)
end

local function setTimeLeft(seconds: number)
	gameState:SetAttribute("TimeLeft", seconds)
end

--------------------------------------------------------------------------
-- Public API
--------------------------------------------------------------------------
function RoundManager:IsPlaying(): boolean
	return state == "Playing"
end

function RoundManager:GetState(): string
	return state
end

function RoundManager:GetPoints(player: Player): number
	return points[player] or 0
end

function RoundManager:AddPoints(player: Player, amount: number)
	points[player] = (points[player] or 0) + amount
	player:SetAttribute("Points", points[player])
	S.DataManager:SetStat(player, "Points", points[player])
end

-- Sorted list of every player's round points (for the leaderboard UI).
function RoundManager:GetLeaderboard()
	local list = {}
	for _, player in ipairs(Players:GetPlayers()) do
		table.insert(list, {
			UserId = player.UserId,
			Name = player.DisplayName,
			Points = points[player] or 0,
			Color = S.PlotManager:GetPlayerColor(player),
			VIP = player:GetAttribute("VIP") == true,
		})
	end
	table.sort(list, function(a, b)
		if a.Points == b.Points then
			return a.Name < b.Name
		end
		return a.Points > b.Points
	end)
	return list
end

--------------------------------------------------------------------------
-- Round flow
--------------------------------------------------------------------------
function RoundManager:BeginRound()
	ready = {}
	updateReady()
	roundNumber += 1
	gameState:SetAttribute("Round", roundNumber)

	S.UnitManager:ClearAll(false)
	S.CaptureZone:Reset()
	setState("Playing") -- must be set before tycoons reset so buttons appear

	for _, player in ipairs(Players:GetPlayers()) do
		points[player] = 0
		player:SetAttribute("Points", 0)
		S.DataManager:SetStat(player, "Points", 0)
		local ok, err = pcall(function()
			S.CharacterDecor:SetCrown(player, false)
			if not S.PlotManager:GetPlot(player) then
				S.PlotManager:AssignPlot(player)
			end
			S.TycoonManager:StartRoundFor(player)
			S.PlotManager:TeleportToPlot(player)
		end)
		if not ok then
			warn("[RoundManager] Could not start the round for " .. player.Name .. ": " .. tostring(err))
		end
	end

	S.WorldEvents:OnRoundStart()
	S.NotifyAll(
		"Ho Ho Ho!",
		"Round " .. roundNumber .. " begins! Build your workshop and storm the Frozen Star Plaza! 🎄",
		"round",
		"CaptureChime"
	)
end

function RoundManager:EndRound()
	setState("Ending")
	setTimeLeft(Config.Round.EndCelebration)
	S.WorldEvents:OnRoundEnd()
	S.UnitManager:ClearAll(true, true) -- queued (paid, unspawned) units are refunded into the stocking
	S.TycoonManager:EndRound()
	S.CaptureZone:Reset()

	-- Find the winner(s): highest points, must be above 0.
	local best = 0
	local winners: { Player } = {}
	for player, score in pairs(points) do
		if player.Parent then
			if score > best then
				best = score
				winners = { player }
			elseif score == best and score > 0 then
				table.insert(winners, player)
			end
		end
	end
	if best <= 0 then
		winners = {}
	end

	-- Winner announcement for everyone (clients play the victory cutscene).
	local round = Config.Round
	local isWinner: { [Player]: boolean } = {}
	local winnerNames, winnerIds = {}, {}
	local winnerColor = Config.NeutralStarColor
	for _, winner in ipairs(winners) do
		isWinner[winner] = true
		table.insert(winnerNames, winner.DisplayName)
		table.insert(winnerIds, winner.UserId)
		winnerColor = S.PlotManager:GetPlayerColor(winner)
		pcall(S.CharacterDecor.SetCrown, S.CharacterDecor, winner, true)
	end
	local leaderboard = self:GetLeaderboard()
	local rankOf = {}
	for i, entry in ipairs(leaderboard) do
		rankOf[entry.UserId] = i
	end
	Remotes.Event("RoundEnded"):FireAllClients({
		Round = roundNumber,
		WinnerNames = winnerNames,
		WinnerIds = winnerIds,
		WinnerColor = winnerColor,
		Points = best,
		Leaderboard = leaderboard,
	})

	-- Personal rewards + results screen. pcall per player: one bad profile
	-- must not stop everyone else's rewards.
	local eventCfg = Config.Event
	for _, player in ipairs(Players:GetPlayers()) do
		local ok, err = pcall(function()
			local data = S.DataManager:Get(player)
			if not data or not S.PlotManager:GetPlot(player) then
				return
			end
			local score = points[player] or 0
			local won = isWinner[player] == true
			local levelBefore = data.Level
			local cash = round.ParticipationCash
			local xp = round.ParticipationXP + score * round.XPPerPoint
			data.RoundsPlayed += 1
			data.TotalPoints += score
			data.BestRoundPoints = math.max(data.BestRoundPoints or 0, score)
			if won then
				data.Wins += 1
				cash += round.WinnerBonusCash
				xp += round.WinXP
			end
			if player:GetAttribute("VIP") then
				cash = math.floor(cash * (1 + Config.Monetization.VipStockingBonus))
			end
			S.DataManager:AddStocking(player, cash)
			local xpShown = math.floor(xp * GameMath.XPMultiplier(player:GetAttribute("Pass_DoublePoints") == true, player:GetAttribute("VIP") == true))
			S.DataManager:AddXP(player, xp)

			local flakes = 0
			if S.EventManager and S.EventManager:IsActive() then
				flakes = eventCfg.SnowflakesPerRound + score * eventCfg.SnowflakesPerPoint
				if won then
					flakes += eventCfg.SnowflakesPerWin
				end
				S.EventManager:AddSnowflakes(player, flakes)
			end
			if S.QuestManager then
				S.QuestManager:Progress(player, "PlayRounds", 1)
				if won then
					S.QuestManager:Progress(player, "WinRound", 1)
				end
			end
			if S.LeaderboardManager then
				S.LeaderboardManager:Record(player)
			end
			S.DataManager:Sync(player)
			if won then
				S.Notify(
					player,
					"Merry Victory!",
					"🏆 You won! 🍬 " .. Util.FormatNumber(cash) .. " Candy Cash is waiting in your stocking!",
					"success",
					"Victory"
				)
			end
			Remotes.Event("RoundResults"):FireClient(player, {
				Rank = rankOf[player.UserId] or 0,
				PlayerCount = #leaderboard,
				Points = score,
				Best = data.BestRoundPoints,
				Won = won,
				XP = xpShown,
				Cash = cash,
				Snowflakes = math.floor(flakes),
				LevelBefore = levelBefore,
				Level = data.Level,
				XPNow = data.XP,
				XPNext = Config.XPForLevel(data.Level),
			})
		end)
		if not ok then
			warn("[RoundManager] Rewards failed for " .. player.Name .. ": " .. tostring(err))
		end
	end

	-- Everyone gathers around the big tree for the fireworks.
	local all = Players:GetPlayers()
	for i, player in ipairs(all) do
		S.PlotManager:TeleportToPlaza(player, i, #all)
	end
end

-- Lobby time between rounds. Config.Debug shortens it for quick testing.
local function intermissionLength(): number
	if Config.Debug == true then
		local debugLength = tonumber(Config.DebugIntermission)
		if debugLength and debugLength > 0 then
			return debugLength
		end
		return 5
	end
	return Config.Round.Intermission
end

local function runLoop()
	local round = Config.Round
	while true do
		-- Waiting for enough players.
		while #Players:GetPlayers() < round.MinPlayers do
			setState("Waiting")
			setTimeLeft(0)
			task.wait(1)
		end

		-- Intermission countdown. If EVERY player pressed "Play Again",
		-- skip ahead to the last few seconds.
		setState("Intermission")
		local timeLeft = intermissionLength()
		local enoughPlayers = true
		while timeLeft > 0 do
			local playerCount = #Players:GetPlayers()
			if playerCount < round.MinPlayers then
				-- Someone left: back to Waiting (the outer loop restarts the full countdown).
				enoughPlayers = false
				break
			end
			if playerCount > 0 and RoundManager:ReadyCount() >= playerCount and timeLeft > round.ReadySkipTo then
				timeLeft = round.ReadySkipTo
			end
			setTimeLeft(timeLeft)
			task.wait(1)
			timeLeft -= 1
		end
		if not enoughPlayers then
			continue
		end

		-- The round. (pcall: one error must never freeze the game loop.)
		local okBegin, errBegin = pcall(RoundManager.BeginRound, RoundManager)
		if not okBegin then
			warn("[RoundManager] BeginRound error: " .. tostring(errBegin))
			setState("Playing")
		end
		-- Each second is timed against a fixed end time: task.wait(1) always
		-- oversleeps a little, which used to stretch a 600 s round by several seconds.
		timeLeft = round.Duration
		local roundEnds = os.clock() + round.Duration
		while timeLeft > 0 and #Players:GetPlayers() > 0 do
			setTimeLeft(timeLeft)
			task.wait(math.max(0, roundEnds - (timeLeft - 1) - os.clock()))
			timeLeft -= 1
		end
		setTimeLeft(0)

		-- Celebration.
		local okEnd, errEnd = pcall(RoundManager.EndRound, RoundManager)
		if not okEnd then
			warn("[RoundManager] EndRound error: " .. tostring(errEnd))
			setState("Ending")
		end
		for t = round.EndCelebration, 1, -1 do
			setTimeLeft(t)
			task.wait(1)
		end
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function RoundManager:Init(services)
	S = services
	gameState = Remotes.GameState()
	setState("Waiting")
end

function RoundManager:Start()
	local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
	local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))
	readyLimiter = RateLimiter.new(Config.RateLimits.ReadyUp[1], Config.RateLimits.ReadyUp[2])
	-- "Play Again" button on the results screen.
	RemoteGuard.On("ReadyUp", function(player)
		if not readyLimiter:Allow(player) then
			return
		end
		if state == "Intermission" or state == "Ending" or state == "Waiting" then
			ready[player] = true
			updateReady()
		end
	end)
	task.spawn(runLoop)
end

function RoundManager:PlayerAdded(player: Player)
	points[player] = 0
	player:SetAttribute("Points", 0)
end

function RoundManager:PlayerRemoving(player: Player)
	points[player] = nil
	ready[player] = nil
	task.defer(updateReady)
end

return RoundManager
