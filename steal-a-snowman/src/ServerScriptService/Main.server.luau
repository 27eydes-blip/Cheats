--[[
	Main  (Script)
	Location: ServerScriptService > Main

	Boots the server: creates the remotes, builds the map, loads every
	manager (a broken one is logged and skipped, never fatal), wires the
	player lifecycle and runs the TestHarness in Studio play tests.

	Services table `S` (passed to every manager's Init):
		S.DataManager, S.BaseManager, S.Conveyor, S.Steal, S.Nursery,
		S.Night, S.Secrets, S.Social, S.Monetization, S.Debug,
		S.Notify(player, text, kind, sound), S.NotifyAll(text, kind, sound),
		S.Callout(playerOrNil, key, formatArgs, extra), S.Safe
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ServerScriptService = game:GetService("ServerScriptService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

Remotes.Setup()

local Server = ServerScriptService:WaitForChild("Server", 20)

local S: { [string]: any } = { Safe = Safe, Config = Config }

function S.Notify(player: Player, text: string, kind: string?, sound: string?)
	Remotes.Event("Notify"):FireClient(player, { Text = text, Kind = kind or "info", Sound = sound })
end

function S.NotifyAll(text: string, kind: string?, sound: string?)
	Remotes.Event("Notify"):FireAllClients({ Text = text, Kind = kind or "info", Sound = sound })
end

-- Big centre-screen callout from Config.Callouts[key]; target nil = everyone.
function S.Callout(target: Player?, key: string, args: { any }?, extra: { [string]: any }?)
	local def = Config.Callouts[key]
	if not def then
		return
	end
	local ok, text = pcall(string.format, def.Text, table.unpack(args or {}))
	local payload = { Key = key, Text = ok and text or def.Text, Color = def.Color, Sound = def.Sound }
	for k, v in pairs(extra or {}) do
		payload[k] = v
	end
	if target then
		Remotes.Event("Callout"):FireClient(target, payload)
	else
		Remotes.Event("Callout"):FireAllClients(payload)
	end
end

-- Build the map first: managers look up bases, belt and secrets in it.
local MapBuilder = Safe.Require(Server, "MapBuilder", "Main")
local map = nil
if MapBuilder then
	local ok, result = Safe.Call("MapBuilder", "Server/MapBuilder.luau", function()
		return MapBuilder:Build()
	end)
	map = ok and result or nil
end
if not map then
	map = Instance.new("Model")
	map.Name = "Map"
	map.Parent = workspace
end

-- Service key -> module name, in start order. Missing modules are skipped.
local MANAGERS = {
	{ "DataManager", "DataManager" },
	{ "BaseManager", "BaseManager" },
	{ "Conveyor", "ConveyorManager" },
	{ "Steal", "StealManager" },
	{ "Nursery", "NurseryManager" },
	{ "Night", "NightManager" },
	{ "Secrets", "SecretManager" },
	{ "Social", "SocialManager" },
	{ "Monetization", "MonetizationManager" },
	{ "Debug", "DebugManager" },
}

local loaded = {}
for _, entry in ipairs(MANAGERS) do
	local key, name = entry[1], entry[2]
	if Server:FindFirstChild(name) then
		local module = Safe.Require(Server, name, "Main")
		if module then
			S[key] = module
			table.insert(loaded, { Key = key, Name = name, Module = module })
		end
	end
end

for _, m in ipairs(loaded) do
	if m.Module.Init then
		Safe.Call(m.Name, "Server/" .. m.Name .. ".luau", function()
			m.Module:Init(S, map)
		end)
	end
end
for _, m in ipairs(loaded) do
	if m.Module.Start then
		Safe.Call(m.Name, "Server/" .. m.Name .. ".luau", function()
			m.Module:Start()
		end)
	end
end

local function call(method: string, ...)
	for _, m in ipairs(loaded) do
		local fn = m.Module[method]
		if fn and m.Key ~= "DataManager" then
			Safe.Call(m.Name, "Server/" .. m.Name .. ".luau", fn, m.Module, ...)
		end
	end
end

local function onPlayerAdded(player: Player)
	player.CharacterAdded:Connect(function(character)
		call("CharacterAdded", player, character)
	end)
	call("PlayerAdded", player)
	if S.DataManager then
		S.DataManager:PlayerAdded(player)
	end
end

if S.DataManager then
	S.DataManager.ProfileLoaded:Connect(function(player, data)
		call("ProfileLoaded", player, data)
	end)
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

Players.PlayerRemoving:Connect(function(player)
	-- Everyone else first (a carried creature returns to its owner), the
	-- final save last.
	call("PlayerRemoving", player)
	if S.DataManager then
		S.DataManager:PlayerRemoving(player)
	end
end)

-- Studio: run the rule tests on every play test.
if RunService:IsStudio() and Config.RunTestsInStudio then
	task.spawn(function()
		local tests = ServerScriptService:FindFirstChild("Tests")
		local harness = tests and Safe.Require(tests, "TestHarness", "Main")
		if harness then
			harness.Run()
		end
	end)
end

print(string.format("[SAS] %s %s started (%d managers)", Config.GameName, Config.Version, #loaded))
