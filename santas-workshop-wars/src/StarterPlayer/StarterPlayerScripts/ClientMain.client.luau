--[[
	ClientMain  (LocalScript)
	Location: StarterPlayer > StarterPlayerScripts > ClientMain

	Boots every client module in StarterPlayerScripts > Client.
	Modules receive one shared table (`Client`) so they can call each other.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Shared = ReplicatedStorage:WaitForChild("Shared", 30)
local Safe = require(Shared:WaitForChild("Safe", 30))

local ClientFolder = script.Parent:WaitForChild("Client", 20)

local ORDER = {
	"GraphicsSettings", -- first: everyone reads the quality preset
	"MusicController",
	"UIController", -- HUD + scaled ScreenGui helper
	"ShopUI", -- pop-up windows (uses UIController)
	"SettingsUI", -- registers the Settings panel in ShopUI
	"AtmosphereClient",
	"CameraFX", -- screen shake, round-start pan, victory cutscene
	"EffectsClient",
	"CalloutUI", -- big centre-screen callouts (captures, streaks, events)
	"MainMenu", -- main menu + intro flyover on join
	"TutorialController", -- first-time player arrow + hints
	"ResultsUI", -- end-of-round results + Play Again
	"SpectateController", -- spectate mode
	"SocialClient", -- emotes, invite, global board, join-a-friend
	"DebugOverlay", -- FPS / units / round / controller (debug only)
}

local Client = {}
for _, name in ipairs(ORDER) do
	-- A missing or broken module becomes a do-nothing stand-in (logged).
	Client[name] = Safe.Require(ClientFolder, name, name) or Safe.NullModule(name)
end

for _, name in ipairs(ORDER) do
	local module = Client[name]
	if module.Init then
		local ok, err = pcall(module.Init, module, Client)
		if not ok then
			Safe.Log(name, "Client/" .. name .. ".luau", "Init failed: " .. tostring(err))
		end
	end
end

for _, name in ipairs(ORDER) do
	local module = Client[name]
	if module.Start then
		local ok, err = pcall(module.Start, module)
		if not ok then
			Safe.Log(name, "Client/" .. name .. ".luau", "Start failed: " .. tostring(err))
		end
	end
end
