--[[
	Remotes  (ModuleScript)
	Location: ReplicatedStorage > Shared > Remotes

	Creates (server) or finds (client) every RemoteEvent / RemoteFunction and
	the replicated GameState folder.

	Client -> server messages are only REQUESTS: every one goes through
	ServerScriptService.Server.RemoteGuard (player check, rate limit, pcall)
	and the handler validates its arguments. tools/audit_remotes.py checks it.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local Remotes = {}

-- Client -> server (each guarded by RemoteGuard + Config.RateLimits).
local CLIENT_TO_SERVER = {
	"BuyBelt", -- (beltUid: number)                     buy a creature off the conveyor
	"BuyUpgrade", -- (kind: "Slot"|"Vault"|"Lasers")
	"SellCreature", -- (slot: number)
	"LockBase", -- ()                                    Candy Lock (Candy Cash)
	"FireLasers", -- ()                                  laser candy-cane fence
	"BuyEgg", -- (eggId: string)                        egg shop (rotating stock)
	"PlantEgg", -- (pot: number, eggId: string)
	"HatchEgg", -- (pot: number)
	"StartSteal", -- (ownerUserId: number, slot: number)  phone button alternative to the prompt
	"Tag", -- (carrierUserId: number)                    tag a thief: the creature goes home
	"Revenge", -- (thiefUserId: number)                  revenge buff on someone who robbed you
	"EquipSkin", -- (skinId: string)                     cosmetic base skin
	"BuyEventItem", -- (itemId: string)                  limited-time Snowflake shop
	"BuyPass", -- (passKey: string)                      -> Robux prompt (TODO(ID))
	"BuyProduct", -- (productKey: string)                -> Robux prompt (TODO(ID))
	"SaveSettings", -- (settings: table)
	"TutorialDone", -- ()
}

-- Server -> client.
local SERVER_TO_CLIENT = {
	"Notify", -- ({ Text, Kind, Sound })
	"Callout", -- ({ Key, Text, Color, Sound, Big })    big centre-screen text
	"StealAlert", -- ({ Kind = "Grab"|"Carry"|"Stolen"|"Saved"|"Delivered", ThiefId, OwnerId, Creature, Mut })
	"Profile", -- (snapshot)                            the player's own data for the UI
	"Effect", -- (kind: string, data: any)
	"Leaderboard", -- ({ {Name, UserId, Income}, ... })
}

local FUNCTION_NAMES = {
	"GetProfile", -- () -> snapshot
}

Remotes.ClientToServer = CLIENT_TO_SERVER
Remotes.ServerToClient = SERVER_TO_CLIENT
Remotes.Functions = FUNCTION_NAMES

local folder: Folder? = nil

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
		for _, list in ipairs({ CLIENT_TO_SERVER, SERVER_TO_CLIENT }) do
			for _, name in ipairs(list) do
				if not existing:FindFirstChild(name) then
					local remote = Instance.new("RemoteEvent")
					remote.Name = name
					remote.Parent = existing
				end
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
		warn("[SAS] Remotes (Shared/Remotes.luau): ReplicatedStorage.Remotes not found. Is ServerScriptService.Main running?")
		found = Instance.new("Folder")
		found.Name = "Remotes (offline)"
	end
	folder = found :: Folder
	return found :: Folder
end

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

function Remotes.Event(name: string): RemoteEvent
	local f = getFolder()
	local remote = f:FindFirstChild(name) or f:WaitForChild(name, 10)
	if not remote then
		warn("[SAS] Remotes (Shared/Remotes.luau): RemoteEvent '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteEvent
end

function Remotes.Function(name: string): RemoteFunction
	local f = getFolder()
	local remote = f:FindFirstChild(name) or f:WaitForChild(name, 10)
	if not remote then
		warn("[SAS] Remotes (Shared/Remotes.luau): RemoteFunction '" .. name .. "' is missing; using a stub.")
		return stubRemote(name)
	end
	return remote :: RemoteFunction
end

-- GameState attributes replicate world state to every client:
--   Phase ("Day"|"Warning"|"Night"), PhaseLeft, ShopWindow, ShopLeft,
--   RichestUserId, ServerStart
local DEFAULT_STATE = { Phase = "Day", PhaseLeft = 0, ShopWindow = 0, ShopLeft = 0, RichestUserId = 0, ServerStart = 0 }

local offlineState: Folder? = nil
function Remotes.GameState(): Folder
	if RunService:IsServer() then
		local state = ReplicatedStorage:FindFirstChild("GameState")
		if not state then
			state = Instance.new("Folder")
			state.Name = "GameState"
			for k, v in pairs(DEFAULT_STATE) do
				state:SetAttribute(k, v)
			end
			state.Parent = ReplicatedStorage
		end
		return state
	end
	local state = ReplicatedStorage:FindFirstChild("GameState") or ReplicatedStorage:WaitForChild("GameState", 30)
	if not state then
		if not offlineState then
			local offline = Instance.new("Folder")
			offline.Name = "GameState (offline)"
			for k, v in pairs(DEFAULT_STATE) do
				offline:SetAttribute(k, v)
			end
			offlineState = offline
		end
		return offlineState :: Folder
	end
	return state :: Folder
end

function Remotes.Setup()
	getFolder()
	Remotes.GameState()
end

return Remotes
