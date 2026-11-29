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
local EVENT_NAMES = {
	-- client -> server
	"BuyUnit", -- (unitTypeId: string, amount: number)
	"BuyUpgrade", -- (upgradeId: string)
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

	-- server -> client
	"Notify", -- (data: {Title, Text, Kind, Sound})
	"ZoneUpdate", -- (state: table) capture bar + leaderboard, every second
	"RoundEnded", -- (results: table)
	"Effect", -- (kind: string, data: any) visual effects
	"OpenPanel", -- (panelName: string)
	"PlotAssigned", -- (plotIndex: number, spawnPosition: Vector3)
	"RoundResults", -- (myResults: table) personal results screen
}

-- Server -> client only. The server still connects a do-nothing listener to each, so a client that fires
-- them (exploit or bug) is dropped quietly instead of filling the queue and the output with warnings.
local SERVER_TO_CLIENT = {
	Notify = true, ZoneUpdate = true, RoundEnded = true, Effect = true,
	OpenPanel = true, PlotAssigned = true, RoundResults = true,
}

local FUNCTION_NAMES = {
	"GetShopData", -- client asks for profile/cosmetic/daily info
}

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
		for _, name in ipairs(EVENT_NAMES) do
			local remote = existing:FindFirstChild(name)
			if not remote then
				remote = Instance.new("RemoteEvent")
				remote.Name = name
				remote.Parent = existing
			end
			if SERVER_TO_CLIENT[name] and remote:IsA("RemoteEvent") then
				remote.OnServerEvent:Connect(function() end)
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
	else
		folder = ReplicatedStorage:WaitForChild("Remotes")
	end

	return folder :: Folder
end

-- Returns the RemoteEvent called `name`.
function Remotes.Event(name: string): RemoteEvent
	return getFolder():WaitForChild(name) :: RemoteEvent
end

-- Returns the RemoteFunction called `name`.
function Remotes.Function(name: string): RemoteFunction
	return getFolder():WaitForChild(name) :: RemoteFunction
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
	return ReplicatedStorage:WaitForChild("GameState") :: Folder
end

-- Call once on the server at startup so every remote exists before
-- any client asks for it.
function Remotes.Setup()
	getFolder()
	Remotes.GameState()
end

return Remotes
