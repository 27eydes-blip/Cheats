--[[
	Main  (Script)
	Location: ServerScriptService > Main

	Boots the server. Every system is a ModuleScript in
	ServerScriptService > Server. They all get one shared table `S` so they
	can talk to each other without circular requires.

	Order matters:
		1. Init()  - every module sets itself up (MapBuilder builds the map).
		2. Start() - loops and request listeners begin.
		3. Player join / leave events are forwarded in a fixed order.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))

-- Create every RemoteEvent before any client asks for one.
Remotes.Setup()

local Safe = require(Shared:WaitForChild("Safe", 20))

local ServerFolder = script.Parent:WaitForChild("Server", 20)
if not ServerFolder then
	warn("[SAS] Main (ServerScriptService/Main.server.luau): the 'Server' folder is missing. See README > Setup.")
end

-- Loads a system. If it is missing or throws while loading, the game still
-- starts with a do-nothing stand-in and a clear [SAS] message.
local function load(name: string)
	local module = Safe.Require(ServerFolder, name, name)
	if module == nil then
		Safe.Log(name, "Server/" .. name .. ".luau", "could not be loaded; this system is disabled")
		return Safe.NullModule(name)
	end
	return module
end

local INIT_ORDER = {
	"MapBuilder", -- builds Workspace.Map first; everything else uses it
	"DataManager",
	"BaseManager",
	"BeltManager",
	"StealManager",
	"NurseryManager",
	"NightManager",
	"SecretManager",
	"MonetizationManager",
	"SocialManager",
	"DebugManager",
}

local S = {}
S.Config = Config
for _, name in ipairs(INIT_ORDER) do
	S[name] = load(name)
end

--------------------------------------------------------------------------
-- Shared helpers every module can call
--------------------------------------------------------------------------
local notifyRemote = Remotes.Event("Notify")
local effectRemote = Remotes.Event("Effect")
local calloutRemote = Remotes.Event("Callout")
local profileRemote = Remotes.Event("Profile")
local panelRemote = Remotes.Event("OpenPanel")

local function isPlayer(value: any): boolean
	return typeof(value) == "Instance" and value:IsA("Player")
end

-- Popup for one player. kind: "success" | "error" | "info" | "cash" | "steal" | "night" | "secret"
-- sound: a key from Config.Sounds (played on the client).
function S.Notify(player: any, title: string, text: string, kind: string?, sound: string?)
	if isPlayer(player) then
		notifyRemote:FireClient(player, { Title = title, Text = text, Kind = kind or "info", Sound = sound })
	end
end

function S.NotifyAll(title: string, text: string, kind: string?, sound: string?)
	notifyRemote:FireAllClients({ Title = title, Text = text, Kind = kind or "info", Sound = sound })
end

-- Big centre-screen callout for everyone.
-- data = { Text, Sub, Color, Sound, Kind, OwnerId }
function S.Callout(data: any)
	data.Sound = data.Sound or "Callout"
	calloutRemote:FireAllClients(data)
end

-- Visual effect. With `player` only that player sees it, otherwise everyone.
function S.Effect(kind: string, data: any, player: any)
	if player ~= nil then
		if isPlayer(player) then
			effectRemote:FireClient(player, kind, data)
		end
	else
		effectRemote:FireAllClients(kind, data)
	end
end

function S.OpenPanel(player: any, panel: string, data: any)
	if isPlayer(player) then
		panelRemote:FireClient(player, panel, data)
	end
end

-- Everything the UI needs about one player (inventory, shop, revenge).
function S.BuildProfile(player: Player): any
	local snapshot = S.BaseManager:Snapshot(player)
	if not snapshot then
		return nil
	end
	if S.SocialManager.DecorateProfile then
		S.SocialManager:DecorateProfile(player, snapshot)
	end
	if S.MonetizationManager.DecorateProfile then
		S.MonetizationManager:DecorateProfile(player, snapshot)
	end
	return snapshot
end

function S.PushProfile(player: any)
	if isPlayer(player) then
		local snapshot = S.BuildProfile(player)
		if snapshot then
			profileRemote:FireClient(player, snapshot)
		end
	end
end

-- Server-side position of a player's character (never sent by the client).
function S.GetPosition(player: any): Vector3?
	if not isPlayer(player) then
		return nil
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		return root.Position
	end
	return nil
end

function S.IsAlive(player: any): boolean
	if not isPlayer(player) or player.Parent ~= Players then
		return false
	end
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	return humanoid ~= nil and humanoid.Health > 0 and character:FindFirstChild("HumanoidRootPart") ~= nil
end

-- Server-wide callout when someone gets a strong mutation or a rare creature.
function S.MutationCallout(player: any, typeId: string, mutationId: string?, how: string)
	local creature = Config.GetCreature(typeId)
	local mutation = Config.GetMutation(mutationId)
	if not creature or not isPlayer(player) then
		return
	end
	local rarity = Config.Rarities[creature.Rarity]
	if mutation and mutation.Mult >= Config.MutationAnnounceMult then
		S.Callout({
			Text = string.format("%s %s %s!", mutation.Icon, string.upper(mutation.Name), string.upper(creature.Name)),
			Sub = string.format("%s %s a x%s mutation!", player.DisplayName, how, tostring(mutation.Mult)),
			Color = mutation.Color,
			Sound = "MutationSting",
			Kind = "Mutation",
			OwnerId = player.UserId,
		})
	elseif mutation then
		S.Notify(player, mutation.Icon .. " " .. mutation.Name .. " mutation!", string.format("%s earns x%s", Util.CreatureName(typeId, mutationId), tostring(mutation.Mult)), "success", "MutationSting")
	elseif how ~= "bought" and rarity.Order >= Config.AnnounceRarityOrder then
		S.Callout({
			Text = string.format("%s %s!", creature.Icon, string.upper(creature.Name)),
			Sub = string.format("%s %s a %s creature!", player.DisplayName, how, rarity.Name),
			Color = rarity.Color,
			Sound = "MutationSting",
			Kind = "Mutation",
			OwnerId = player.UserId,
		})
	end
end

--------------------------------------------------------------------------
-- Boot
--------------------------------------------------------------------------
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
	"MonetizationManager", -- starts checking game passes
	"BaseManager", -- character -> base teleports
	"StealManager",
	"SocialManager",
	"DebugManager",
	"DataManager", -- last: starts loading the save; BaseManager assigns a base when it arrives
}

local LEAVE_ORDER = {
	"StealManager", -- first: cancel steals so creatures go home before saving
	"NurseryManager",
	"SocialManager",
	"MonetizationManager",
	"DebugManager",
	"DataManager", -- saves the profile (still needs the base's data table)
	"BaseManager", -- last: frees the base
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

print("⛄ [SAS] " .. Config.GameName .. " server ready. " .. Config.Pitch)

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
