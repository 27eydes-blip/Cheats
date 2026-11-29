--[[
	Main  (Script)
	Location: ServerScriptService > Main

	Boots the server. Every system is a ModuleScript in
	ServerScriptService > Server. They all get one shared table `S` so they
	can talk to each other without circular requires.

	Order matters:
		1. Init()  - every module sets itself up (MapBuilder builds the map).
		2. Start() - loops and remote listeners begin.
		3. Player join / leave events are forwarded in a fixed order.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Remotes = require(Shared:WaitForChild("Remotes"))
local Config = require(Shared:WaitForChild("Config"))

-- Create every RemoteEvent before any client asks for one.
Remotes.Setup()

local ServerFolder = script.Parent:WaitForChild("Server")
-- A missing module (e.g. forgotten when copying scripts by hand) must not hang
-- the whole server on an infinite WaitForChild: warn and skip it instead.
local function load(name: string)
	local module = ServerFolder:WaitForChild(name, 10)
	if not module then
		warn("[Main] ServerScriptService.Server." .. name .. " is missing! That system is turned off. See README.")
		return nil
	end
	local ok, result = pcall(require, module)
	if not ok then
		warn("[Main] Could not load " .. name .. ": " .. tostring(result))
		return nil
	end
	return result
end

local S = {}
S.Config = Config
S.MapBuilder = load("MapBuilder")
S.DataManager = load("DataManager")
S.CaptureZone = load("CaptureZone")
S.PlotManager = load("PlotManager")
S.TycoonManager = load("TycoonManager")
S.UnitManager = load("UnitManager")
S.RoundManager = load("RoundManager")
S.AtmosphereManager = load("AtmosphereManager")
S.WorldEvents = load("WorldEvents")
S.CharacterDecor = load("CharacterDecor")
S.ShopManager = load("ShopManager")
S.QuestManager = load("QuestManager")
S.EventManager = load("EventManager")
S.MonetizationManager = load("MonetizationManager")
S.SocialManager = load("SocialManager")
S.LeaderboardManager = S.SocialManager -- global leaderboard lives in SocialManager

--------------------------------------------------------------------------
-- Shared helpers every module can call
--------------------------------------------------------------------------
local notifyRemote = Remotes.Event("Notify")
local effectRemote = Remotes.Event("Effect")

-- Popup for one player. kind: "success" | "error" | "info" | "cash" | "capture" | "event" | "round"
-- sound: a key from Config.Sounds (played on the client).
function S.Notify(player: Player, title: string, text: string, kind: string?, sound: string?, color: Color3?)
	notifyRemote:FireClient(player, { Title = title, Text = text, Kind = kind or "info", Sound = sound, Color = color })
end

function S.NotifyAll(title: string, text: string, kind: string?, sound: string?, color: Color3?)
	notifyRemote:FireAllClients({ Title = title, Text = text, Kind = kind or "info", Sound = sound, Color = color })
end

-- Visual effect. With `player` only that player sees it, otherwise everyone.
function S.Effect(kind: string, data: any, player: Player?)
	if player then
		effectRemote:FireClient(player, kind, data)
	else
		effectRemote:FireAllClients(kind, data)
	end
end

--------------------------------------------------------------------------
-- Boot
--------------------------------------------------------------------------
local INIT_ORDER = {
	"MapBuilder", -- builds Workspace.Map first; everything else uses it
	"AtmosphereManager",
	"DataManager",
	"CaptureZone",
	"PlotManager",
	"TycoonManager",
	"UnitManager",
	"RoundManager",
	"WorldEvents",
	"CharacterDecor",
	"EventManager",
	"QuestManager",
	"MonetizationManager",
	"SocialManager",
	"ShopManager",
}

for _, name in ipairs(INIT_ORDER) do
	local module = S[name]
	if module and module.Init then
		local ok, err = pcall(module.Init, module, S)
		if not ok then
			warn("[Main] " .. name .. ".Init failed: " .. tostring(err))
		end
	end
end

for _, name in ipairs(INIT_ORDER) do
	local module = S[name]
	if module and module.Start then
		local ok, err = pcall(module.Start, module)
		if not ok then
			warn("[Main] " .. name .. ".Start failed: " .. tostring(err))
		end
	end
end

--------------------------------------------------------------------------
-- Players
--------------------------------------------------------------------------
local JOIN_ORDER = {
	"DataManager", -- leaderstats + start loading saves
	"RoundManager",
	"TycoonManager",
	"UnitManager",
	"PlotManager", -- assigning a plot may start the player's tycoon
	"CharacterDecor",
}

local LEAVE_ORDER = {
	"UnitManager",
	"TycoonManager",
	"PlotManager",
	"RoundManager",
	"QuestManager",
	"SocialManager",
	"ShopManager",
	"CharacterDecor", -- only runs if it defines PlayerRemoving
	"DataManager", -- last: saves the profile
}

local function onPlayerAdded(player: Player)
	for _, name in ipairs(JOIN_ORDER) do
		local module = S[name]
		if module and module.PlayerAdded then
			local ok, err = pcall(module.PlayerAdded, module, player)
			if not ok then
				warn("[Main] " .. name .. ".PlayerAdded failed: " .. tostring(err))
			end
		end
	end
end

local function onPlayerRemoving(player: Player)
	for _, name in ipairs(LEAVE_ORDER) do
		local module = S[name]
		if module and module.PlayerRemoving then
			local ok, err = pcall(module.PlayerRemoving, module, player)
			if not ok then
				warn("[Main] " .. name .. ".PlayerRemoving failed: " .. tostring(err))
			end
		end
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(onPlayerRemoving)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

print("🎄 [Main] " .. Config.GameName .. " server ready. Ho Ho Ho!")

-- Debug mode (or RunTestsInStudio while in Studio): run the pure-math tests
-- once (results in the Output window).
local RunService = game:GetService("RunService")
if Config.Debug == true or (Config.RunTestsInStudio == true and RunService:IsStudio()) then
	local harnessModule = Shared:FindFirstChild("TestHarness")
	if harnessModule and harnessModule:IsA("ModuleScript") then
		local ok, err = pcall(function()
			require(harnessModule).Run()
		end)
		if not ok then
			warn("[Main] TestHarness failed to run: " .. tostring(err))
		end
	else
		warn("[Main] Config.Debug is on but ReplicatedStorage.Shared.TestHarness is missing.")
	end
end
