--[[
	ClientMain  (LocalScript)
	Location: StarterPlayer > StarterPlayerScripts > ClientMain

	Boots every client module in StarterPlayerScripts > Client.
	Modules receive one shared table (`Client`) so they can call each other.
]]

local ClientFolder = script.Parent:WaitForChild("Client")

local ORDER = {
	"GraphicsSettings", -- first: everyone reads the quality preset
	"MusicController",
	"UIController", -- HUD + scaled ScreenGui helper
	"ShopUI", -- pop-up windows (uses UIController)
	"SettingsUI", -- registers the Settings panel in ShopUI
	"AtmosphereClient",
	"CameraFX", -- screen shake, round-start pan, victory cutscene
	"EffectsClient",
	"TutorialController", -- first-time player arrow + hints
	"ResultsUI", -- end-of-round results + Play Again
	"SpectateController", -- spectate mode
	"SocialClient", -- emotes, invite, global board, join-a-friend
}

local Client = {}
for _, name in ipairs(ORDER) do
	-- One module that errors while loading (or is missing) must not stop the whole client from booting.
	local moduleScript = ClientFolder:WaitForChild(name, 10)
	if moduleScript then
		local ok, result = pcall(require, moduleScript)
		if ok and type(result) == "table" then
			Client[name] = result
		else
			warn("[ClientMain] " .. name .. " failed to load: " .. tostring(result))
		end
	else
		warn("[ClientMain] Client module missing: " .. name)
	end
end

for _, name in ipairs(ORDER) do
	local module = Client[name]
	if module and module.Init then
		local ok, err = pcall(module.Init, module, Client)
		if not ok then
			warn("[ClientMain] " .. name .. ".Init failed: " .. tostring(err))
		end
	end
end

for _, name in ipairs(ORDER) do
	local module = Client[name]
	if module and module.Start then
		local ok, err = pcall(module.Start, module)
		if not ok then
			warn("[ClientMain] " .. name .. ".Start failed: " .. tostring(err))
		end
	end
end
