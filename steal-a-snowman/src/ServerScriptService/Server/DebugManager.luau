--[[
	DebugManager  (ModuleScript)
	Location: ServerScriptService > Server > DebugManager

	Owner-only chat commands while Config.Debug.Enabled is on (with fast
	timers: Config.Debug.FastTimers / TimerScale). Allowed: game.CreatorId,
	Config.Debug.OwnerUserIds, and anyone in a Studio play test when
	Config.Debug.AllowInStudio. Everyone else's chat is ignored.

		/help                     list commands
		/cash 5000                add Candy Cash
		/flakes 100               add Snowflakes
		/spawn Reindeer [Golden]  put a creature on the belt
		/give Yeti [Aurora]       put a creature in your base
		/egg AuroraEgg [3]        add eggs
		/hatch                    every planted egg is ready now
		/night [seconds]          start a Blizzard Night now
		/restock                  personal egg-shop restock
		/offline 3600             pretend you were away for N seconds (pays offline cash)
		/lock [seconds]           lock your base
		/unlock                   clear your lock + cooldowns
		/pass Cash2x|VIP          toggle a pass for testing
		/stealtest                spawn a test creature in the next base and stand by it
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local DebugManager = {}

local S

function DebugManager:IsAllowed(player: Player): boolean
	if not Config.Debug.Enabled then
		return false
	end
	if player.UserId == game.CreatorId then
		return true
	end
	for _, id in ipairs(Config.Debug.OwnerUserIds) do
		if id == player.UserId then
			return true
		end
	end
	return Config.Debug.AllowInStudio and RunService:IsStudio()
end

local COMMANDS: { [string]: (Player, { string }) -> string? } = {}

COMMANDS.help = function()
	return "cash, flakes, spawn, give, egg, hatch, night, restock, offline, lock, unlock, pass, stealtest"
end

COMMANDS.cash = function(player, args)
	local n = tonumber(args[1]) or 10000
	S.BaseManager:AddCash(player, math.clamp(n, 0, 1e12))
	return "+$" .. Util.FormatCash(n)
end

COMMANDS.flakes = function(player, args)
	local data = S.DataManager:Get(player)
	data.Snowflakes += math.clamp(tonumber(args[1]) or 100, 0, 1e6)
	return "Snowflakes: " .. data.Snowflakes
end

COMMANDS.spawn = function(_, args)
	local id = args[1] or "GoldenSanta"
	if not GameMath.Creature(id) then
		return "Unknown creature " .. id
	end
	local mut = GameMath.Mutation(args[2]) and args[2] or nil
	S.Conveyor:Spawn(id, mut)
	return "Spawned " .. GameMath.DisplayName(id, mut) .. " on the belt"
end

COMMANDS.give = function(player, args)
	local id = args[1] or "Reindeer"
	if not GameMath.Creature(id) then
		return "Unknown creature " .. id
	end
	local mut = GameMath.Mutation(args[2]) and args[2] or nil
	local slot = S.BaseManager:AddCreature(player, { Id = id, Mut = mut })
	return slot and ("Gave " .. GameMath.DisplayName(id, mut) .. " (slot " .. slot .. ")") or "Base full"
end

COMMANDS.egg = function(player, args)
	local id = args[1] or "SnowEgg"
	local n = math.clamp(tonumber(args[2]) or 1, 1, 50)
	return S.Nursery:GiveEgg(player, id, n) and ("+" .. n .. " " .. id) or "Unknown egg " .. id
end

COMMANDS.hatch = function(player)
	local data = S.DataManager:Get(player)
	local n = 0
	for key, entry in pairs(data.Nursery) do
		entry.HatchAt = S.BaseManager.Now()
		S.Nursery:RefreshPot(player, tonumber(key) :: number)
		n += 1
	end
	return n .. " egg(s) ready"
end

COMMANDS.night = function(_, args)
	S.Night:ForceNight(tonumber(args[1]))
	return "Night!"
end

COMMANDS.restock = function(player)
	S.Nursery:PersonalRestock(player)
	return "Restocked"
end

COMMANDS.offline = function(player, args)
	local seconds = math.clamp(tonumber(args[1]) or 3600, 0, 30 * 86400)
	local data = S.DataManager:Get(player)
	local pay, counted = GameMath.OfflinePayout(GameMath.RawIncome(data.Base), S.BaseManager.Now() - seconds, S.BaseManager.Now(), {
		VIP = player:GetAttribute("VIP") == true,
		Cash2x = player:GetAttribute("Pass_Cash2x") == true,
	})
	if pay > 0 then
		S.BaseManager:AddCash(player, pay)
	end
	Remotes.Event("Effect"):FireClient(player, "OfflinePayout", { Cash = pay, Seconds = counted })
	return string.format("Offline %ds -> counted %ds -> $%s", seconds, counted, Util.FormatCash(pay))
end

COMMANDS.lock = function(player, args)
	S.BaseManager:Lock(player, tonumber(args[1]) or 60, "Debug")
	return "Locked"
end

COMMANDS.unlock = function(player)
	local data = S.DataManager:Get(player)
	data.LockCooldownUntil = 0
	data.RobuxLockReadyAt = 0
	S.BaseManager:ClearLock(player)
	return "Unlocked, lock cooldowns cleared"
end

COMMANDS.pass = function(player, args)
	local key = args[1] or "Cash2x"
	local attr = key == "VIP" and "VIP" or "Pass_Cash2x"
	S.Monetization:SetPass(player, key, not player:GetAttribute(attr))
	return key .. " = " .. tostring(player:GetAttribute(attr) == true)
end

COMMANDS.stealtest = function(player)
	local mine = S.BaseManager:GetBaseIndex(player)
	for _, other in ipairs(Players:GetPlayers()) do
		local idx = S.BaseManager:GetBaseIndex(other)
		if other ~= player and idx then
			local slot = S.BaseManager:AddCreature(other, { Id = "Reindeer", Mut = "Golden" })
			if slot then
				local x, z = GameMath.SlotWorld(idx, slot)
				local character = player.Character
				if character then
					character:PivotTo(CFrame.new(x + 3, 5, z))
				end
				return "Golden Reindeer placed in " .. other.DisplayName .. "'s slot " .. slot .. ". Press Steal!"
			end
		end
	end
	return "Needs a second player (Studio: Test > Clients and Servers > 2 players). Your base is " .. tostring(mine)
end

-- Runs one chat line. Returns the reply (or nil if not a command).
function DebugManager:Run(player: Player, message: string): string?
	if not self:IsAllowed(player) or type(message) ~= "string" then
		return nil
	end
	if string.sub(message, 1, #Config.Debug.Prefix) ~= Config.Debug.Prefix then
		return nil
	end
	local words = string.split(string.sub(message, #Config.Debug.Prefix + 1), " ")
	local name = string.lower(table.remove(words, 1) or "")
	local fn = COMMANDS[name]
	if not fn then
		return nil
	end
	local ok, reply = pcall(fn, player, words)
	local text = ok and (reply or "ok") or ("error: " .. tostring(reply))
	S.Notify(player, "[debug] " .. text, "info", "Click")
	S.BaseManager:PushProfile(player)
	return text
end

function DebugManager:Init(services)
	S = services
	Remotes.GameState():SetAttribute("Debug", Config.Debug.Enabled)
end

function DebugManager:PlayerAdded(player: Player)
	if not Config.Debug.Enabled then
		return
	end
	player.Chatted:Connect(function(message)
		self:Run(player, message)
	end)
end

return DebugManager
