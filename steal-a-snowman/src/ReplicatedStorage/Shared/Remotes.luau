--[[
	Remotes  (ModuleScript)
	Location: ReplicatedStorage > Shared > Remotes

	One place that creates (server) or finds (client) every RemoteEvent,
	RemoteFunction and the replicated GameState folder.

	Client -> server messages are only REQUESTS. Every one goes through
	Server/RemoteGuard (player check, rate limit, pcall) and its handler
	checks cash, ownership, distance and timers on the server.
	tools/audit_remotes.py fails the build if one is missed.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Remotes = {}

-- Client -> server requests.
local CLIENT_TO_SERVER = {
	"SellCreature", -- (uid: string)
	"BuyUpgrade", -- (kind: string)  "Slots" | "Door" | "Lasers" | "Nests"
	"BuyEgg", -- (eggId: string)       from the rotating egg shop
	"PlantEgg", -- (nestIndex: number, eggId: string)
	"HatchEgg", -- (nestIndex: number)
	"CancelSteal", -- ()               drop the creature you are grabbing / carrying
	"SetRevengeTarget", -- (userId: number)
	"SaveSettings", -- (settings: table)
	"EquipSkin", -- (skinId: string)
	"BuyPass", -- (passKey: string)    -> Robux prompt
	"BuyProduct", -- (productKey: string) -> Robux prompt
	"BuyEventItem", -- (itemId: string)
	"TutorialDone", -- ()
}

-- Server -> client messages.
local SERVER_TO_CLIENT = {
	"Notify", -- (data: {Title, Text, Kind, Sound})
	"Callout", -- (data: {Text, Sub, Color, Sound, OwnerId, Kind}) big centre-screen callout
	"Effect", -- (kind: string, data: any) visual effects
	"StealAlert", -- (data) siren + "YOUR SNOWMAN WAS STOLEN!" + chase camera
	"Profile", -- (snapshot: table) the player's inventory for the UI
	"OpenPanel", -- (panelName: string, data: any?)
}

-- RemoteFunctions (client asks, server answers).
local FUNCTION_NAMES = {
	"GetProfile", -- () -> snapshot
	"GetShop", -- () -> { Stock, Bought, RestockIn, Event }
	"GetLeaderboard", -- () -> { { Name, Value } }
}

-- ProximityPrompts handled through RemoteGuard.Prompt (same rate limits).
local PROMPT_NAMES = {
	"PromptBuyBelt",
	"PromptSteal",
	"PromptLock",
	"PromptNest",
	"PromptPresent",
	"PromptCave",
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
Remotes.Functions = FUNCTION_NAMES
Remotes.Prompts = PROMPT_NAMES

-- Default GameState attributes (replicated to every client).
local STATE_DEFAULTS = {
	Night = false, -- Blizzard Night is on
	NightPhaseEnds = 0, -- workspace:GetServerTimeNow() when this day/night ends
	NightNumber = 0,
	RestockAt = 0, -- server time of the next egg restock
	RestockId = 0,
	PresentActive = false, -- a golden present is hidden somewhere
	CaveOpen = false,
	EventOpen = false,
	EventEndsAt = 0,
	Debug = false,
	ServerFps = 60,
	Carriers = 0,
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
		warn("[SAS] Remotes (Shared/Remotes.luau): ReplicatedStorage.Remotes not found. Is ServerScriptService.Main running?")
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
		warn("[SAS] Remotes (Shared/Remotes.luau): RemoteEvent '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteEvent
end

-- Returns the RemoteFunction called `name` (a stub returning nil if missing).
function Remotes.Function(name: string): RemoteFunction
	local remote = getFolder():FindFirstChild(name) or getFolder():WaitForChild(name, 10)
	if not remote then
		warn("[SAS] Remotes (Shared/Remotes.luau): RemoteFunction '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteFunction
end

local function applyDefaults(state: Instance)
	for key, value in pairs(STATE_DEFAULTS) do
		if state:GetAttribute(key) == nil then
			state:SetAttribute(key, value)
		end
	end
end

-- GameState is a Folder whose ATTRIBUTES replicate the world state to every
-- client: Night, NightPhaseEnds, RestockAt, PresentActive, CaveOpen ...
function Remotes.GameState(): Folder
	if RunService:IsServer() then
		local state = ReplicatedStorage:FindFirstChild("GameState")
		if not state then
			state = Instance.new("Folder")
			state.Name = "GameState"
			applyDefaults(state)
			state.Parent = ReplicatedStorage
		end
		return state :: Folder
	end
	local state = ReplicatedStorage:FindFirstChild("GameState") or ReplicatedStorage:WaitForChild("GameState", 30)
	if not state then
		-- Fallback: a local folder with default values so UIs still render.
		if not offlineState then
			warn("[SAS] Remotes (Shared/Remotes.luau): ReplicatedStorage.GameState not found; showing defaults.")
			local offline = Instance.new("Folder")
			offline.Name = "GameState (offline)"
			applyDefaults(offline)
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
