--[[
	DebugManager  (ModuleScript)
	Location: ServerScriptService > Server > DebugManager

	Testing tools (see Config.Debug):
	  * Config.Debug.Enabled = true (Studio only by default) makes the long
	    timers 10x faster: hatching, restock, night cycle, secrets.
	  * Chat commands for the OWNER ONLY:
	      /cash [amount]  /creature santa golden  /egg frost 3  /night  /day
	      /restock  /present  /dummy  /unlock  /sounds  /overlay  /help
	    Allowed in Studio playtests, and on live servers only for the game
	    owner and Config.Debug.Admins. Everyone else's commands are ignored
	    silently.
	  * Live numbers for the debug overlay (server FPS) in GameState.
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

-- Short names for /creature, /egg and mutations.
local CREATURE_ALIASES = {
	snowman = "Snowman", elf = "Elf", gingerbread = "GingerbreadMan", cookie = "GingerbreadMan",
	penguin = "PenguinElf", reindeer = "Reindeer", nutcracker = "Nutcracker", krampus = "KrampusCub",
	cub = "KrampusCub", fairy = "IceFairy", yeti = "Yeti", santa = "GoldenSanta", dragon = "AuroraDragon",
	plum = "SugarPlumFairy", star = "NorthStarSpirit",
}
local EGG_ALIASES = { snow = "SnowEgg", frost = "FrostEgg", golden = "GoldenEgg", gold = "GoldenEgg", aurora = "AuroraEgg", festive = "FestiveEgg" }
local MUTATION_ALIASES = { frozen = "Frozen", golden = "Golden", gold = "Golden", candy = "Candy", glitter = "Glitter", aurora = "Aurora" }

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
	reply(player, "/cash [n]  /creature santa golden  /egg frost 3  /night  /day  /restock  /present  /dummy  /unlock  /sounds  /overlay")
end

COMMANDS.cash = function(player, args)
	local amount = math.clamp(math.floor(tonumber(args[1]) or Config.Debug.FreeCash), 1, 1e12)
	if S.BaseManager:AddCash(player, amount) then
		reply(player, "+🍬 " .. Util.Short(amount))
	else
		reply(player, "You need a base first.")
	end
end

COMMANDS.creature = function(player, args)
	local typeId = CREATURE_ALIASES[string.lower(args[1] or "snowman")] or args[1]
	local mutation = MUTATION_ALIASES[string.lower(args[2] or "")]
	if not Config.GetCreature(typeId) then
		reply(player, "Unknown creature. Try: snowman, elf, reindeer, fairy, yeti, santa, dragon, star")
		return
	end
	local record = S.BaseManager:AddCreature(player, typeId, mutation)
	reply(player, record and ("Added " .. Util.CreatureName(typeId, mutation)) or "Your base is full.")
	S.PushProfile(player)
end

COMMANDS.egg = function(player, args)
	local eggId = EGG_ALIASES[string.lower(args[1] or "snow")] or args[1]
	if not Config.GetEgg(eggId) then
		reply(player, "Unknown egg. Try: snow, frost, golden, aurora, festive")
		return
	end
	local added = S.NurseryManager:GiveEgg(player, eggId, tonumber(args[2]) or 1) or 0
	reply(player, "+" .. added .. " " .. Config.Eggs[eggId].Name)
end

COMMANDS.night = function(player)
	S.NightManager:ForceNight()
	reply(player, "Blizzard Night started.")
end

COMMANDS.day = function(player)
	S.NightManager:ForceDay()
	reply(player, "Night ended.")
end

COMMANDS.restock = function(player)
	S.NurseryManager:ForceRestock()
	reply(player, "Egg shop restocked.")
end

COMMANDS.present = function(player)
	S.SecretManager:SpawnPresent()
	local position = S.SecretManager:PresentPosition()
	reply(player, position and string.format("Golden present hidden at (%d, %d).", position.X, position.Z) or "No secret spots found.")
end

COMMANDS.dummy = function(player)
	local base = S.BaseManager:AssignDummy()
	reply(player, base and ("Dummy moved into Base " .. base.Index .. ". Go steal from it!") or "No free base.")
end

COMMANDS.unlock = function(player)
	for _, base in ipairs(S.BaseManager:AllBases()) do
		if base.Owner then
			base.ShieldUntil = 0
			base.LockReadyAt = 0
			base.Data.PlaySeconds = math.max(base.Data.PlaySeconds, Config.Steal.NewbieShield)
			S.BaseManager:DropLock(base)
		end
	end
	reply(player, "Every lock, shield and newbie protection is off.")
end

COMMANDS.sounds = function(player)
	local empty = Config.EmptySoundSlots()
	print("[SAS] Empty sound slots (" .. #empty .. "): " .. table.concat(empty, ", "))
	reply(player, #empty .. " empty sound slots (full list in the Output window).")
end

COMMANDS.overlay = function(player)
	player:SetAttribute("DebugOverlay", not player:GetAttribute("DebugOverlay"))
end

-- Runs a "/command args" message. Returns true if it was a command.
function DebugManager:Handle(player: Player, message: string): boolean
	if type(message) ~= "string" or string.sub(message, 1, 1) ~= "/" or #message > 100 then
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
		command.Name = "SAS_" .. name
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
	if Config.IsDebug() then
		print(string.format("[SAS] DEBUG MODE: timers run %dx faster. Chat /help for commands.", Config.TimeScale()))
	end
end

function DebugManager:Start()
	Safe.Call("DebugManager", FILE, registerTextCommands)

	-- Overlay numbers (1 Hz): server heartbeat rate.
	local frames = 0
	RunService.Heartbeat:Connect(function()
		frames += 1
	end)
	local lastTime = os.clock()
	Safe.Loop("DebugManager", FILE, 1, function()
		local now = os.clock()
		Remotes.GameState():SetAttribute("ServerFps", math.floor(frames / math.max(0.001, now - lastTime) + 0.5))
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
