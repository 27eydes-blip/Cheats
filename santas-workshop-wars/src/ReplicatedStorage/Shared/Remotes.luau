--[[
	Remotes  (ModuleScript)
	Location: ReplicatedStorage > Shared > Remotes

	One place that creates (server) or finds (client) every RemoteEvent,
	RemoteFunction and the replicated GameState folder.

	Client -> Server requests are only REQUESTS. The server validates every
	single one (cash, ownership, round state, rate limits) before acting.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Remotes = {}

-- RemoteEvents used by the game.
-- Client -> server requests (every one is guarded by RemoteGuard + Config.RateLimits).
local CLIENT_TO_SERVER = {
	"BuyUnit", -- (unitTypeId: string, amount: number)
	"BuyUpgrade", -- (itemId: string) buy or upgrade a tycoon item
	"ClaimDaily", -- ()
	"EquipCosmetic", -- (slot: string, cosmeticId: string)
	"BuyCosmetic", -- (cosmeticId: string)  -> Robux prompt
	"SaveSettings", -- (settings: table)
	"TutorialDone", -- ()
	"Rebirth", -- ()
	"ClaimQuest", -- (questIndex: number)
	"BuyEventItem", -- (cosmeticId: string)  Snowflakes
	"BuyPass", -- (passKey: string)          -> Robux prompt
	"BuyCashPack", -- (packKey: string)      -> Robux prompt
	"ReadyUp", -- ()                         "Play Again" button
	"Emote", -- (emoteId: string)
	"JoinFriend", -- (friendUserId: number, jobId: string)
}

-- Server -> client messages.
local SERVER_TO_CLIENT = {
	"Notify", -- (data: {Title, Text, Kind, Sound})
	"ZoneUpdate", -- (state: table) capture bar + leaderboard, every second
	"RoundEnded", -- (results: table)
	"Effect", -- (kind: string, data: any) visual effects
	"OpenPanel", -- (panelName: string)
	"PlotAssigned", -- (plotIndex: number, spawnPosition: Vector3)
	"RoundResults", -- (myResults: table) personal results screen
	"Callout", -- (data: {Text, Sub, Color, Sound, Position, OwnerId, FX}) big centre-screen callout
	"Achievement", -- (data: {Id, Name, Icon, Text, XP, Snowflakes, Count, Total}) toast
}

local EVENT_NAMES = {}
for _, name in ipairs(CLIENT_TO_SERVER) do
	table.insert(EVENT_NAMES, name)
end
for _, name in ipairs(SERVER_TO_CLIENT) do
	table.insert(EVENT_NAMES, name)
end

Remotes.ClientToServer = CLIENT_TO_SERVER
Remotes.ServerToClient = SERVER_TO_CLIENT

local FUNCTION_NAMES = {
	"GetShopData", -- client asks for profile/cosmetic/daily info
}

local folder: Folder? = nil
local offlineState: Folder? = nil

local function getFolder(): Folder
	if folder then
		return folder
	end

	if RunService:IsServer() then
		local existing = ReplicatedStorage:FindFirstChild("Remotes")
		if not existing then
			existing = Instance.new("Folder")
			existing.Name = "Remotes"
			existing.Parent = ReplicatedStorage
		end
		for _, name in ipairs(EVENT_NAMES) do
			if not existing:FindFirstChild(name) then
				local remote = Instance.new("RemoteEvent")
				remote.Name = name
				remote.Parent = existing
			end
		end
		for _, name in ipairs(FUNCTION_NAMES) do
			if not existing:FindFirstChild(name) then
				local remote = Instance.new("RemoteFunction")
				remote.Name = name
				remote.Parent = existing
			end
		end
		folder = existing
		return existing
	end
	local found = ReplicatedStorage:WaitForChild("Remotes", 30)
	if not found then
		-- Server never created them (Main failed?): use an empty local folder so
		-- the client UI still loads; every remote becomes a harmless stub.
		warn("[SWW] SWW (Shared/Remotes.luau): Remotes (Shared/Remotes.luau): ReplicatedStorage.Remotes not found. Is ServerScriptService.Main running?")
		found = Instance.new("Folder")
		found.Name = "Remotes (offline)"
	end
	folder = found :: Folder
	return found :: Folder
end

-- Stand-in for a missing remote: connecting and firing do nothing.
local stubs: { [string]: any } = {}
local function stubRemote(name: string): any
	if not stubs[name] then
		local never = Instance.new("BindableEvent")
		stubs[name] = {
			Name = name,
			OnClientEvent = never.Event,
			OnServerEvent = never.Event,
			FireServer = function() end,
			FireClient = function() end,
			FireAllClients = function() end,
			InvokeServer = function()
				return nil
			end,
		}
	end
	return stubs[name]
end

-- Returns the RemoteEvent called `name` (a no-op stub if it never appears).
function Remotes.Event(name: string): RemoteEvent
	local remote = getFolder():FindFirstChild(name) or getFolder():WaitForChild(name, 10)
	if not remote then
		warn("[SWW] SWW (Shared/Remotes.luau): Remotes (Shared/Remotes.luau): RemoteEvent '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteEvent
end

-- Returns the RemoteFunction called `name` (a stub returning nil if missing).
function Remotes.Function(name: string): RemoteFunction
	local remote = getFolder():FindFirstChild(name) or getFolder():WaitForChild(name, 10)
	if not remote then
		warn("[SWW] SWW (Shared/Remotes.luau): Remotes (Shared/Remotes.luau): RemoteFunction '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteFunction
end

-- GameState is a Folder whose ATTRIBUTES replicate the round state to
-- every client: State, TimeLeft, Round, Blizzard, ControllerId.
function Remotes.GameState(): Folder
	if RunService:IsServer() then
		local state = ReplicatedStorage:FindFirstChild("GameState")
		if not state then
			state = Instance.new("Folder")
			state.Name = "GameState"
			state:SetAttribute("State", "Waiting")
			state:SetAttribute("TimeLeft", 0)
			state:SetAttribute("Round", 0)
			state:SetAttribute("Blizzard", false)
			state:SetAttribute("ControllerId", 0)
			state.Parent = ReplicatedStorage
		end
		return state
	end
	local state = ReplicatedStorage:FindFirstChild("GameState") or ReplicatedStorage:WaitForChild("GameState", 30)
	if not state then
		-- Fallback: a local folder with default values so UIs still render.
		if not offlineState then
			warn("[SWW] SWW (Shared/Remotes.luau): Remotes (Shared/Remotes.luau): ReplicatedStorage.GameState not found; showing defaults.")
			local offline = Instance.new("Folder")
			offline.Name = "GameState (offline)"
			offline:SetAttribute("State", "Waiting")
			offline:SetAttribute("TimeLeft", 0)
			offline:SetAttribute("Round", 0)
			offline:SetAttribute("Blizzard", false)
			offline:SetAttribute("ControllerId", 0)
			offlineState = offline
		end
		return offlineState :: Folder
	end
	return state :: Folder
end

-- Call once on the server at startup so every remote exists before
-- any client asks for it.
function Remotes.Setup()
	getFolder()
	Remotes.GameState()
end

return Remotes
