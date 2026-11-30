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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Config = require(Shared:WaitForChild("Config", 20))

-- Create every RemoteEvent before any client asks for one.
Remotes.Setup()

local Safe = require(Shared:WaitForChild("Safe", 20))

local ServerFolder = script.Parent:WaitForChild("Server", 20)
if not ServerFolder then
	warn("[SWW] SWW (ServerScriptService/Main.server.luau): Main (ServerScriptService/Main.server.luau): the 'Server' folder is missing. See README step D.")
end

-- Loads a system. If it is missing or throws while loading, the game still
-- starts with a do-nothing stand-in and a clear [SWW] message.
local function load(name: string)
	local module = Safe.Require(ServerFolder, name, name)
	if module == nil then
		Safe.Log(name, "Server/" .. name .. ".luau", "could not be loaded; this system is disabled")
		return Safe.NullModule(name)
	end
	return module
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
S.AchievementManager = load("AchievementManager")
S.DebugManager = load("DebugManager")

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
-- Big centre-screen callout for everyone ("MERRY CAPTURE!"). `owner` = the
-- player it's about (their client adds confetti + a shake).
local calloutRemote = Remotes.Event("Callout")
function S.Callout(text: string, sub: string?, color: Color3?, sound: string?, position: Vector3?, owner: Player?, fx: string?)
	calloutRemote:FireAllClients({
		Text = text,
		Sub = sub or "",
		Color = color,
		Sound = sound or "Callout",
		Position = position,
		OwnerId = owner and owner.UserId or 0,
		FX = fx, -- capture effect cosmetic (Config.ZoneEffects)
	})
end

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
	"AchievementManager",
	"DebugManager",
}

for _, name in ipairs(INIT_ORDER) do
	local module = S[name]
	if module.Init then
		local ok, err = pcall(module.Init, module, S)
		if not ok then
			Safe.Log(name, "Server/" .. name .. ".luau", "Init failed: " .. tostring(err))
		end
	end
end

for _, name in ipairs(INIT_ORDER) do
	local module = S[name]
	if module.Start then
		local ok, err = pcall(module.Start, module)
		if not ok then
			Safe.Log(name, "Server/" .. name .. ".luau", "Start failed: " .. tostring(err))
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
	"DebugManager",
}

local LEAVE_ORDER = {
	"UnitManager",
	"TycoonManager",
	"PlotManager",
	"RoundManager",
	"QuestManager",
	"SocialManager",
	"ShopManager",
	"DebugManager",
	"DataManager", -- last: saves the profile
}

local function onPlayerAdded(player: Player)
	for _, name in ipairs(JOIN_ORDER) do
		local module = S[name]
		if module.PlayerAdded then
			local ok, err = pcall(module.PlayerAdded, module, player)
			if not ok then
				Safe.Log(name, "Server/" .. name .. ".luau", "PlayerAdded failed: " .. tostring(err))
			end
		end
	end
end

local function onPlayerRemoving(player: Player)
	for _, name in ipairs(LEAVE_ORDER) do
		local module = S[name]
		if module.PlayerRemoving then
			local ok, err = pcall(module.PlayerRemoving, module, player)
			if not ok then
				Safe.Log(name, "Server/" .. name .. ".luau", "PlayerRemoving failed: " .. tostring(err))
			end
		end
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(onPlayerRemoving)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

print("🎄 [SWW] " .. Config.GameName .. " server ready. Ho Ho Ho!")

-- Logic tests (Studio only): ServerScriptService > Tests > TestHarness.
if game:GetService("RunService"):IsStudio() and Config.RunTestsInStudio then
	local tests = script.Parent:FindFirstChild("Tests")
	local harness = tests and tests:FindFirstChild("TestHarness")
	if harness then
		task.spawn(function()
			local ok, err = pcall(function()
				require(harness).Run()
			end)
			if not ok then
				Safe.Log("TestHarness", "Tests/TestHarness.luau", "crashed: " .. tostring(err))
			end
		end)
	end
end
