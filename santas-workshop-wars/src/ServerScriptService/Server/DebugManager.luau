--[[
	DebugManager  (ModuleScript)
	Location: ServerScriptService > Server > DebugManager

	Testing tools (see Config.Debug):
	  * Chat commands for the developer only:
	      /cash [amount]  /spawn elf 10  /endround  /skipintermission  /overlay  /help
	    Allowed in Studio playtests, and on live servers only for the game
	    owner and Config.Debug.Admins. Everyone else's
	    commands are ignored silently.
	  * Live numbers for the debug overlay: server unit count and server FPS
	    are written to ReplicatedStorage.GameState attributes once a second.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TextChatService = game:GetService("TextChatService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Safe = require(Shared:WaitForChild("Safe", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local DebugManager = {}

local S
local FILE = "Server/DebugManager.luau"
local lastCommand: { [Player]: number } = {}

-- Short names for /spawn.
local UNIT_ALIASES = {
	elf = "NaughtyElf",
	elves = "NaughtyElf",
	snowman = "SnowmanBrute",
	brute = "SnowmanBrute",
	archer = "GingerbreadArcher",
	gingerbread = "GingerbreadArcher",
	rider = "ReindeerRider",
	reindeer = "ReindeerRider",
	krampus = "Krampus",
	nutcracker = "NutcrackerSoldier",
	soldier = "NutcrackerSoldier",
	witch = "IceWitch",
	ice = "IceWitch",
}

function DebugManager:IsAdmin(player: Player): boolean
	if RunService:IsStudio() then
		return true
	end
	if table.find(Config.Debug.Admins, player.UserId) then
		return true
	end
	-- The owner of a user-owned game. (Group games: add your UserId to
	-- Config.Debug.Admins.)
	return game.CreatorType == Enum.CreatorType.User and player.UserId == game.CreatorId
end

local function reply(player: Player, text: string)
	S.Notify(player, "🛠 Debug", text, "info")
end

local COMMANDS = {}

COMMANDS.help = function(player)
	reply(player, "/cash [amount]  /spawn elf 10  /event giant|rain|blizzard  /final  /sounds  /endround  /skipintermission  /overlay")
end

COMMANDS.cash = function(player, args)
	local amount = tonumber(args[1]) or Config.Debug.FreeCash
	amount = math.clamp(math.floor(amount), 1, 10_000_000)
	if not S.PlotManager:GetPlot(player) then
		reply(player, "You need a workshop first.")
		return
	end
	S.TycoonManager:AddCash(player, amount)
	reply(player, "+🍬 " .. Util.FormatNumber(amount))
end

COMMANDS.spawn = function(player, args)
	local unitType = UNIT_ALIASES[string.lower(args[1] or "elf")] or args[1]
	if not Config.Units.Types[unitType or ""] then
		reply(player, "Unknown unit. Try: elf, snowman, nutcracker, archer, witch, rider, krampus")
		return
	end
	if not S.RoundManager:IsPlaying() then
		reply(player, "Units only spawn during a round (/skipintermission).")
		return
	end
	local count = math.clamp(math.floor(tonumber(args[2]) or 1), 1, Config.Debug.MaxSpawnPerCommand)
	local spawned = 0
	for _ = 1, count do
		if S.UnitManager:AliveCount() >= Config.Units.GlobalCap then
			break
		end
		if S.UnitManager:SpawnUnit(player, unitType) then
			spawned += 1
		end
	end
	reply(player, "Spawned " .. spawned .. "x " .. unitType .. " (server cap " .. Config.Units.GlobalCap .. ")")
end

-- /event giant | rain | blizzard: start a plaza event right now.
local EVENT_ALIASES = { giant = "FrostGiant", boss = "FrostGiant", rain = "PresentRain", presents = "PresentRain", blizzard = "Blizzard", snow = "Blizzard" }
COMMANDS.event = function(player, args)
	local name = EVENT_ALIASES[string.lower(args[1] or "")] or args[1]
	if not S.RoundManager:IsPlaying() then
		reply(player, "Events only run during a round (/skipintermission).")
		return
	end
	if not name or not S.WorldEvents:RunEvent(name) then
		reply(player, "Unknown event. Try: /event giant, /event rain, /event blizzard")
	end
end

-- /final: jump the round clock to the final minute.
COMMANDS.final = function(player)
	if S.RoundManager:SkipToFinalMinute() then
		reply(player, "Skipping to the final minute…")
	else
		reply(player, "Only during a round (/skipintermission).")
	end
end

-- /sounds: prints every Config.Sounds slot that still has no audio ID.
COMMANDS.sounds = function(player)
	local empty = Config.EmptySoundSlots()
	local total = 0
	for _ in pairs(Config.Sounds) do
		total += 1
	end
	print(string.format("[SWW] Sounds: %d of %d slots are empty:", #empty, total))
	for _, key in ipairs(empty) do
		local info = Config.Sounds[key]
		print(string.format("[SWW]   %-16s %-8s (Config.Sounds.%s)", key, info.Category or "SFX", key))
	end
	reply(player, string.format("%d/%d sound slots empty (full list in Output): %s", #empty, total, table.concat(empty, ", ", 1, math.min(#empty, 8))))
end

COMMANDS.endround = function(player)
	S.RoundManager:ForceEndRound()
	reply(player, "Ending the round…")
end

COMMANDS.skipintermission = function(player)
	S.RoundManager:SkipIntermission()
	reply(player, "Skipping the intermission…")
end

COMMANDS.overlay = function(player)
	player:SetAttribute("DebugOverlay", not player:GetAttribute("DebugOverlay"))
end

-- Runs a "/command args" message. Returns true if it was a command.
function DebugManager:Handle(player: Player, message: string): boolean
	if type(message) ~= "string" or string.sub(message, 1, 1) ~= "/" then
		return false
	end
	local words = string.split(string.sub(message, 2), " ")
	local name = string.lower(words[1] or "")
	local command = COMMANDS[name]
	if not command or not self:IsAdmin(player) then
		return false
	end
	-- TextChatCommand + Chatted can both fire for one message: run it once.
	local now = os.clock()
	if lastCommand[player] and now - lastCommand[player] < 0.25 then
		return true
	end
	lastCommand[player] = now
	local args = {}
	for i = 2, #words do
		if words[i] ~= "" then
			table.insert(args, words[i])
		end
	end
	Safe.Call("DebugManager /" .. name, FILE, command, player, args)
	return true
end

-- Chat commands as TextChatCommands (hidden from chat) + Chatted fallback.
local function registerTextCommands()
	local folder = TextChatService:FindFirstChild("TextChatCommands")
	if not folder then
		return
	end
	for name in pairs(COMMANDS) do
		local command = Instance.new("TextChatCommand")
		command.Name = "SWW_" .. name
		command.PrimaryAlias = "/" .. name
		command.Parent = folder
		command.Triggered:Connect(function(source: TextSource, text: string)
			local player = Players:GetPlayerByUserId(source.UserId)
			if player then
				DebugManager:Handle(player, text)
			end
		end)
	end
end

function DebugManager:Init(services)
	S = services
	Remotes.GameState():SetAttribute("Debug", Config.IsDebug())
end

function DebugManager:Start()
	Safe.Call("DebugManager", FILE, registerTextCommands)

	-- Overlay numbers (1 Hz): server units + server heartbeat rate.
	local frames = 0
	RunService.Heartbeat:Connect(function()
		frames += 1
	end)
	local lastTime = os.clock()
	Safe.Loop("DebugManager", FILE, 1, function()
		local now = os.clock()
		local gameState = Remotes.GameState()
		gameState:SetAttribute("UnitCount", S.UnitManager:AliveCount())
		gameState:SetAttribute("ServerFPS", math.floor(frames / math.max(0.001, now - lastTime) + 0.5))
		frames, lastTime = 0, now
	end)
end

function DebugManager:PlayerAdded(player: Player)
	player:SetAttribute("DebugOverlay", Config.IsDebug() and Config.Debug.Overlay)
	player.Chatted:Connect(function(message)
		DebugManager:Handle(player, message)
	end)
end

function DebugManager:PlayerRemoving(player: Player)
	lastCommand[player] = nil
end

return DebugManager
