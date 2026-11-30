--[[
	ClientMain  (LocalScript)
	Location: StarterPlayer > StarterPlayerScripts > ClientMain

	Starts every client module in order. A module that fails is logged and
	skipped; the rest still run. Modules get the shared `client` table:
		client.State, client.GraphicsSettings, client.Audio, client.HUD,
		client.Panels, client.StealFX, client.WorldFX, client.Player
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))

local Client = script.Parent:WaitForChild("Client", 20)

local client: { [string]: any } = { Player = Players.LocalPlayer }

local ORDER = { "State", "GraphicsSettings", "Audio", "HUD", "Panels", "StealFX", "WorldFX", "DebugOverlay" }

for _, name in ipairs(ORDER) do
	local module = Safe.Require(Client, name, "ClientMain")
	client[name] = module or Safe.NullModule(name)
end

-- State first (it has no Start(client) signature beyond its own).
Safe.Call("State", "Client/State.luau", client.State.Start)
for _, name in ipairs(ORDER) do
	if name ~= "State" then
		local module = client[name]
		if type(module) == "table" and not module.__SASNull and module.Start then
			Safe.Call(name, "Client/" .. name .. ".luau", module.Start, module, client)
		end
	end
end
