--[[
	RemoteGuard  (ModuleScript)
	Location: ServerScriptService > Server > RemoteGuard

	The single front door for every client -> server request:
		RemoteGuard.On("SellCreature", onSellCreature)        -- RemoteEvent
		RemoteGuard.OnInvoke("GetProfile", onGetProfile)      -- RemoteFunction
		RemoteGuard.Prompt("PromptSteal", prompt, onSteal)    -- ProximityPrompt

	For every request it:
	  1. checks the sender is a real Player still in the game,
	  2. applies the per-player rate limit from Config.RateLimits[name],
	  3. runs the handler inside pcall (a bad request can't break the server),
	  4. counts rejected requests; heavy spammers are logged (never trusted).
	Handlers still validate their own argument types and game rules.
	tools/audit_remotes.py fails the build if a remote or prompt skips this.

	Validation helpers: RemoteGuard.String(v, maxLen), RemoteGuard.Int(v, min, max)
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))

local RemoteGuard = {}

local strikes: { [Player]: number } = {}
local SPAM_WARN_AT = 200 -- rejected requests before we log the player
local promptLimiters: { [string]: any } = {}

RemoteGuard.Rejected = 0 -- total rejected requests (debug overlay / tests)

local function isPlayer(value: any): boolean
	return typeof(value) == "Instance" and value:IsA("Player") and value.Parent == Players
end

local function strike(player: Player, name: string)
	RemoteGuard.Rejected += 1
	strikes[player] = (strikes[player] or 0) + 1
	if strikes[player] == SPAM_WARN_AT then
		warn(string.format("[SAS] RemoteGuard (Server/RemoteGuard.luau): %s (%d) is spamming requests (last: %s).", player.Name, player.UserId, name))
	end
end

local function limiterFor(name: string)
	local limits = Config.RateLimits[name] or { 5, 1 }
	return RateLimiter.new(limits[1], limits[2])
end

-- Connects a guarded handler to the RemoteEvent `name`.
function RemoteGuard.On(name: string, handler: (Player, ...any) -> ())
	local limiter = limiterFor(name)
	Remotes.Event(name).OnServerEvent:Connect(function(player, ...)
		if not isPlayer(player) then
			return
		end
		if not limiter:Allow(player) then
			strike(player, name)
			return
		end
		local ok, err = pcall(handler, player, ...)
		if not ok then
			warn("[SAS] RemoteGuard (Server/RemoteGuard.luau): " .. name .. " handler error: " .. tostring(err))
		end
	end)
end

-- Guarded RemoteFunction (returns nil when rejected).
function RemoteGuard.OnInvoke(name: string, handler: (Player, ...any) -> any)
	local limiter = limiterFor(name)
	Remotes.Function(name).OnServerInvoke = function(player, ...)
		if not isPlayer(player) or not limiter:Allow(player) then
			if isPlayer(player) then
				strike(player, name)
			end
			return nil
		end
		local ok, result = pcall(handler, player, ...)
		if not ok then
			warn("[SAS] RemoteGuard (Server/RemoteGuard.luau): " .. name .. " invoke error: " .. tostring(result))
			return nil
		end
		return result
	end
end

-- Guarded ProximityPrompt. Every prompt registered under the same `name`
-- shares one per-player rate limit. The handler gets (player, prompt) and
-- must still check distance and game rules itself: an exploiter can fire a
-- prompt from anywhere.
function RemoteGuard.Prompt(name: string, prompt: ProximityPrompt, handler: (Player, ProximityPrompt) -> ())
	local limiter = promptLimiters[name]
	if not limiter then
		limiter = limiterFor(name)
		promptLimiters[name] = limiter
	end
	prompt.Triggered:Connect(function(player)
		if not isPlayer(player) then
			return
		end
		if not limiter:Allow(player) then
			strike(player, name)
			return
		end
		local ok, err = pcall(handler, player, prompt)
		if not ok then
			warn("[SAS] RemoteGuard (Server/RemoteGuard.luau): " .. name .. " prompt error: " .. tostring(err))
		end
	end)
end

-- True if v is a string of at most maxLen characters.
function RemoteGuard.String(v: any, maxLen: number?): boolean
	return type(v) == "string" and #v <= (maxLen or 64)
end

-- True if v is a whole, finite number in [min, max].
function RemoteGuard.Int(v: any, min: number, max: number): boolean
	return type(v) == "number" and v == v and v >= min and v <= max and math.floor(v) == v
end

Players.PlayerRemoving:Connect(function(player)
	strikes[player] = nil
end)

return RemoteGuard
