--[[
	GraphicsSettings  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > GraphicsSettings

	The local player's settings: graphics quality (Auto / Low / Medium / High),
	music on/off and sound effects on/off. Saved on the server with the rest
	of the player's data. Other client modules listen to `Changed`.

	"Auto" picks Low on phones/tablets and Medium on computers.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))

local GraphicsSettings = {}

GraphicsSettings.Choice = "Auto" -- what the player picked
GraphicsSettings.Quality = "Medium" -- what is actually used (never "Auto")
GraphicsSettings.Music = true
GraphicsSettings.Sfx = true
GraphicsSettings.ScreenShake = true
GraphicsSettings.Cutscenes = true

local changedEvent = Instance.new("BindableEvent")
GraphicsSettings.Changed = changedEvent.Event -- fires (key)

local function isMobile(): boolean
	return UserInputService.TouchEnabled and not UserInputService.KeyboardEnabled
end

local function resolve(choice: string): string
	if choice == "Auto" or not Config.Graphics[choice] then
		if isMobile() then
			return "Low"
		end
		return "Medium"
	end
	return choice
end

-- Returns the active preset table from Config.Graphics.
function GraphicsSettings:Get()
	return Config.Graphics[self.Quality]
end

function GraphicsSettings:IsMobile(): boolean
	return isMobile()
end

local SAVE_DELAY = 1 -- seconds after the last change
local saveToken = 0
local savePending = false
local changedLocally = false -- the player changed something before the saved settings arrived

-- Sends the current settings right now (if a save is waiting).
local function flushSave()
	if not savePending then
		return
	end
	savePending = false
	Remotes.Event("SaveSettings"):FireServer({
		Graphics = GraphicsSettings.Choice,
		Music = GraphicsSettings.Music,
		Sfx = GraphicsSettings.Sfx,
		ScreenShake = GraphicsSettings.ScreenShake,
		Cutscenes = GraphicsSettings.Cutscenes,
	})
end

-- Debounced: a burst of taps sends ONE request with the final state ~1 s
-- after the last tap (the server rate-limits SaveSettings, so sending every
-- tap could drop the last, most important one).
local function save()
	changedLocally = true
	savePending = true
	saveToken += 1
	local token = saveToken
	task.delay(SAVE_DELAY, function()
		if token == saveToken then
			flushSave()
		end
	end)
end

function GraphicsSettings:SetQuality(choice: string)
	self.Choice = choice
	self.Quality = resolve(choice)
	changedEvent:Fire("Quality")
	save()
end

function GraphicsSettings:SetMusic(on: boolean)
	self.Music = on
	changedEvent:Fire("Music")
	save()
end

-- Generic toggle for ScreenShake / Cutscenes.
function GraphicsSettings:SetToggle(key: string, on: boolean)
	if key == "ScreenShake" or key == "Cutscenes" then
		self[key] = on
		changedEvent:Fire(key)
		save()
	end
end

-- Auto quality: step down one level when the frame rate stays low.
function GraphicsSettings:AutoStepDown(): boolean
	if self.Choice ~= "Auto" then
		return false
	end
	if self.Quality == "High" then
		self.Quality = "Medium"
	elseif self.Quality == "Medium" then
		self.Quality = "Low"
	else
		return false
	end
	changedEvent:Fire("Quality")
	return true
end

function GraphicsSettings:SetSfx(on: boolean)
	self.Sfx = on
	changedEvent:Fire("Sfx")
	save()
end

-- Applies settings loaded from the server (no save back).
function GraphicsSettings:Load(settings)
	if type(settings) ~= "table" then
		return
	end
	if type(settings.Graphics) == "string" then
		self.Choice = settings.Graphics
		self.Quality = resolve(settings.Graphics)
	end
	if type(settings.Music) == "boolean" then
		self.Music = settings.Music
	end
	if type(settings.Sfx) == "boolean" then
		self.Sfx = settings.Sfx
	end
	if type(settings.ScreenShake) == "boolean" then
		self.ScreenShake = settings.ScreenShake
	end
	if type(settings.Cutscenes) == "boolean" then
		self.Cutscenes = settings.Cutscenes
	end
	changedEvent:Fire("Quality")
	changedEvent:Fire("Music")
	changedEvent:Fire("Sfx")
end

function GraphicsSettings:Init(_client)
	self.Quality = resolve(self.Choice)
end

function GraphicsSettings:Start()
	-- Best effort: send a waiting save if we leave before the debounce fires.
	local Players = game:GetService("Players")
	Players.PlayerRemoving:Connect(function(leaving)
		if leaving == Players.LocalPlayer then
			flushSave()
		end
	end)

	-- Pull saved settings once the server has our data.
	-- The server answers nil while our save is still loading (>10 s on a slow
	-- DataStore) or when several UIs ask at once (rate limit), so retry.
	task.spawn(function()
		for attempt = 1, 6 do
			local ok, data = pcall(function()
				return Remotes.Function("GetShopData"):InvokeServer()
			end)
			if ok and type(data) == "table" then
				-- Don't undo a choice the player already made this session.
				if not changedLocally then
					self:Load(data.Settings)
				end
				return
			end
			task.wait(2 * attempt)
		end
	end)
end

return GraphicsSettings
