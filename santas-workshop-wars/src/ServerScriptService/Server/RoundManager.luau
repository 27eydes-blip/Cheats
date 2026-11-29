--[[
	RoundManager  (ModuleScript)
	Location: ServerScriptService > Server > RoundManager

	The game loop:
		Waiting      -> not enough players yet
		Intermission -> lobby countdown (Config.Round.Intermission seconds)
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

local RoundManager = {}

local S
local gameState: Folder
local state = "Waiting"
local roundNumber = 0
local points: { [Player]: number } = {}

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
	S.UnitManager:ClearAll(true)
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

	-- Rewards for everyone who took part.
	local round = Config.Round
	for _, player in ipairs(Players:GetPlayers()) do
		local data = S.DataManager:Get(player)
		local score = points[player] or 0
		if data and S.PlotManager:GetPlot(player) then
			data.RoundsPlayed += 1
			data.TotalPoints += score
			S.DataManager:AddStocking(player, round.ParticipationCash)
			S.DataManager:AddXP(player, round.ParticipationXP + score * round.XPPerPoint)
		end
	end

	local winnerNames = {}
	local winnerColor = Config.NeutralStarColor
	for _, winner in ipairs(winners) do
		table.insert(winnerNames, winner.DisplayName)
		winnerColor = S.PlotManager:GetPlayerColor(winner)
		local data = S.DataManager:Get(winner)
		if data then
			data.Wins += 1
			S.DataManager:AddStocking(winner, round.WinnerBonusCash)
			S.DataManager:AddXP(winner, round.WinXP)
			S.DataManager:Sync(winner)
		end
		pcall(S.CharacterDecor.SetCrown, S.CharacterDecor, winner, true)
		S.Notify(
			winner,
			"Merry Victory!",
			"🏆 You won! 🍬 " .. Util.FormatNumber(round.WinnerBonusCash) .. " bonus Candy Cash is waiting in your stocking!",
			"success",
			"Victory"
		)
	end

	Remotes.Event("RoundEnded"):FireAllClients({
		Round = roundNumber,
		WinnerNames = winnerNames,
		WinnerColor = winnerColor,
		Points = best,
		Leaderboard = self:GetLeaderboard(),
	})

	-- Everyone gathers around the big tree for the fireworks.
	local all = Players:GetPlayers()
	for i, player in ipairs(all) do
		S.PlotManager:TeleportToPlaza(player, i, #all)
	end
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

		-- Intermission countdown.
		setState("Intermission")
		local timeLeft = round.Intermission
		while timeLeft > 0 do
			setTimeLeft(timeLeft)
			task.wait(1)
			if #Players:GetPlayers() >= round.MinPlayers then
				timeLeft -= 1
			else
				setState("Waiting")
				timeLeft = round.Intermission
				task.wait(1)
				setState("Intermission")
			end
		end

		-- The round. (pcall: one error must never freeze the game loop.)
		local okBegin, errBegin = pcall(RoundManager.BeginRound, RoundManager)
		if not okBegin then
			warn("[RoundManager] BeginRound error: " .. tostring(errBegin))
			setState("Playing")
		end
		timeLeft = round.Duration
		while timeLeft > 0 and #Players:GetPlayers() > 0 do
			setTimeLeft(timeLeft)
			task.wait(1)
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
	task.spawn(runLoop)
end

function RoundManager:PlayerAdded(player: Player)
	points[player] = 0
	player:SetAttribute("Points", 0)
end

function RoundManager:PlayerRemoving(player: Player)
	points[player] = nil
end

return RoundManager
