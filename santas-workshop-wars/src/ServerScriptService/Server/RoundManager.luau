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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local RoundManager = {}

local S
local gameState: Folder
local state = "Waiting"
local roundNumber = 0
local points: { [Player]: number } = {}
local ready: { [Player]: boolean } = {}
local skipIntermission = false -- set by the /skipintermission debug command
local endRoundNow = false -- set by the /endround debug command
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

-- Debug commands.
function RoundManager:SkipIntermission()
	skipIntermission = true
end

-- Debug: jump the clock to the final minute.
local skipToFinal = false
function RoundManager:SkipToFinalMinute(): boolean
	-- Outside a round the flag would wait and cut the NEXT round to 60 seconds.
	if state ~= "Playing" then
		return false
	end
	skipToFinal = true
	return true
end

function RoundManager:ForceEndRound()
	if state == "Playing" then
		endRoundNow = true
	end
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
		-- Per-round stats for callouts and the results screen.
		for _, key in ipairs({ "RoundKills", "RoundCaptures", "PlazaSeconds", "RoundStreak" }) do
			player:SetAttribute(key, 0)
		end
		local ok, err = pcall(function()
			S.CharacterDecor:SetCrown(player, false)
			-- AssignPlot already starts the tycoon during Playing; starting it
			-- twice would wipe the Stocking / Gift Bank cash it paid out.
			if S.PlotManager:GetPlot(player) then
				S.TycoonManager:StartRoundFor(player)
			else
				S.PlotManager:AssignPlot(player)
			end
			S.PlotManager:TeleportToPlot(player)
		end)
		if not ok then
			warn("[SWW] RoundManager (Server/RoundManager.luau): Could not start the round for " .. player.Name .. ": " .. tostring(err))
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
	-- Each cleanup step on its own pcall so one failure can't skip the rest.
	for _, step in ipairs({
		function()
			S.UnitManager:ClearAll(true)
		end,
		function()
			S.CaptureZone:Reset()
		end,
		function()
			S.TycoonManager:EndRound()
		end,
		function()
			S.WorldEvents:OnRoundEnd()
		end,
	}) do
		local ok, err = pcall(step)
		if not ok then
			warn("[SWW] RoundManager (Server/RoundManager.luau): round cleanup step failed: " .. tostring(err))
		end
	end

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
	-- Round awards: MVP, most kills, most plaza time (GameMath.RoundAwards).
	local roundStats = {}
	for _, player in ipairs(Players:GetPlayers()) do
		if S.PlotManager:GetPlot(player) then
			roundStats[player.UserId] = {
				Points = points[player] or 0,
				Kills = player:GetAttribute("RoundKills") or 0,
				PlazaSeconds = player:GetAttribute("PlazaSeconds") or 0,
			}
		end
	end
	local awardList = {}
	local awards = GameMath.RoundAwards(roundStats)
	for _, key in ipairs({ "MVP", "MostKills", "MostPlazaTime" }) do
		local award = awards[key]
		local who = award and Players:GetPlayerByUserId(award.UserId)
		if who then
			table.insert(awardList, {
				Key = key,
				UserId = award.UserId,
				Name = who.DisplayName,
				Value = award.Value,
				Color = S.PlotManager:GetPlayerColor(who),
			})
			if key == "MVP" then
				local data = S.DataManager:Get(who)
				if data then
					data.MVPs = (data.MVPs or 0) + 1
				end
			end
		end
	end
	Remotes.Event("RoundEnded"):FireAllClients({
		Round = roundNumber,
		WinnerNames = winnerNames,
		WinnerIds = winnerIds,
		WinnerColor = winnerColor,
		Points = best,
		Leaderboard = leaderboard,
		Awards = awardList,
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
				if S.ShopManager then
					S.ShopManager:CheckNewUnlocks(player) -- Wins-based cosmetics (Antlers)
				end
			end
			-- Santa's Office (+ Throne): bigger round rewards, capped in Config.
			local rewardBonus = S.TycoonManager:GetBuffs(player).WinReward
			cash = math.floor(cash * (1 + rewardBonus))
			xp = math.floor(xp * (1 + rewardBonus))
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
				Awards = awardList,
				Kills = player:GetAttribute("RoundKills") or 0,
				PlazaSeconds = player:GetAttribute("PlazaSeconds") or 0,
				BestStreak = player:GetAttribute("RoundStreak") or 0,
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
			warn("[SWW] RoundManager (Server/RoundManager.luau): Rewards failed for " .. player.Name .. ": " .. tostring(err))
		end
	end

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

		-- Intermission countdown. If EVERY player pressed "Play Again",
		-- skip ahead to the last few seconds.
		setState("Intermission")
		local intermission = round.Intermission
		if Config.IsDebug() then
			intermission = Config.Debug.Intermission
		end
		local timeLeft = intermission
		skipIntermission = false
		local aborted = false
		while timeLeft > 0 do
			if skipIntermission then
				skipIntermission = false
				timeLeft = 0
				break
			end
			local playerCount = #Players:GetPlayers()
			if playerCount > 0 and RoundManager:ReadyCount() >= playerCount and timeLeft > round.ReadySkipTo then
				timeLeft = round.ReadySkipTo
			end
			setTimeLeft(timeLeft)
			task.wait(1)
			if #Players:GetPlayers() >= round.MinPlayers then
				timeLeft -= 1
			else
				-- Too few players now: go back to the Waiting loop above
				-- (instead of flipping Waiting/Intermission every second).
				aborted = true
				break
			end
		end
		if aborted then
			continue
		end

		-- The round. (pcall: one error must never freeze the game loop.)
		local okBegin, errBegin = pcall(RoundManager.BeginRound, RoundManager)
		if not okBegin then
			warn("[SWW] RoundManager (Server/RoundManager.luau): BeginRound error: " .. tostring(errBegin))
			setState("Playing")
		end
		timeLeft = round.Duration
		endRoundNow = false
		skipToFinal = false
		gameState:SetAttribute("FinalMinute", false)
		while timeLeft > 0 and #Players:GetPlayers() > 0 and not endRoundNow do
			if skipToFinal then
				skipToFinal = false
				timeLeft = math.min(timeLeft, Config.FinalMinute.Seconds)
			end
			setTimeLeft(timeLeft)
			-- LAST 60 SECONDS: points x2, faster music, red-gold sky (clients).
			if timeLeft == Config.FinalMinute.Seconds and not gameState:GetAttribute("FinalMinute") then
				gameState:SetAttribute("FinalMinute", true)
				S.Callout("FINAL MINUTE!", "Every point counts DOUBLE! ⭐x" .. Config.FinalMinute.PointsMultiplier, Color3.fromRGB(255, 170, 60), "FinalMinute")
			end
			task.wait(1)
			timeLeft -= 1
		end
		endRoundNow = false
		gameState:SetAttribute("FinalMinute", false)
		setTimeLeft(0)

		-- Celebration.
		local okEnd, errEnd = pcall(RoundManager.EndRound, RoundManager)
		if not okEnd then
			warn("[SWW] RoundManager (Server/RoundManager.luau): EndRound error: " .. tostring(errEnd))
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

-- The game loop restarts itself if anything inside it ever throws.
local function guardedLoop()
	while true do
		local ok, err = pcall(runLoop)
		if not ok then
			Safe.Log("RoundManager", "Server/RoundManager.luau", "round loop crashed, restarting: " .. tostring(err))
			setState("Waiting")
			task.wait(3)
		end
	end
end

function RoundManager:Start()
	local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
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
	task.spawn(guardedLoop)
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
