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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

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

-- Saves are debounced (1 s) and never sent before the saved settings
-- arrived, so a slow load can't overwrite them with defaults.
local loaded = false
local saveQueued = false
-- Keys the player changed this session before the load arrived; the load
-- keeps those and applies the saved value for every other key.
local dirty: { [string]: boolean } = {}

local function save()
	if saveQueued then
		return
	end
	saveQueued = true
	task.delay(1, function()
		while not loaded do
			task.wait(0.5)
		end
		saveQueued = false
		Remotes.Event("SaveSettings"):FireServer({
			Graphics = GraphicsSettings.Choice,
			Music = GraphicsSettings.Music,
			Sfx = GraphicsSettings.Sfx,
			ScreenShake = GraphicsSettings.ScreenShake,
			Cutscenes = GraphicsSettings.Cutscenes,
		})
	end)
end

function GraphicsSettings:SetQuality(choice: string)
	self.Choice = choice
	self.Quality = resolve(choice)
	dirty.Graphics = true
	changedEvent:Fire("Quality")
	save()
end

function GraphicsSettings:SetMusic(on: boolean)
	self.Music = on
	dirty.Music = true
	changedEvent:Fire("Music")
	save()
end

-- Generic toggle for ScreenShake / Cutscenes.
function GraphicsSettings:SetToggle(key: string, on: boolean)
	if key == "ScreenShake" or key == "Cutscenes" then
		self[key] = on
		dirty[key] = true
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
	dirty.Sfx = true
	changedEvent:Fire("Sfx")
	save()
end

-- Applies settings loaded from the server (no save back).
function GraphicsSettings:Load(settings)
	if type(settings) ~= "table" then
		return
	end
	if type(settings.Graphics) == "string" and not dirty.Graphics then
		self.Choice = settings.Graphics
		self.Quality = resolve(settings.Graphics)
	end
	if type(settings.Music) == "boolean" and not dirty.Music then
		self.Music = settings.Music
	end
	if type(settings.Sfx) == "boolean" and not dirty.Sfx then
		self.Sfx = settings.Sfx
	end
	if type(settings.ScreenShake) == "boolean" and not dirty.ScreenShake then
		self.ScreenShake = settings.ScreenShake
	end
	if type(settings.Cutscenes) == "boolean" and not dirty.Cutscenes then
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
	-- Pull saved settings once the server has our data.
	task.spawn(function()
		for _ = 1, 20 do
			local ok, data = pcall(function()
				return Remotes.Function("GetShopData"):InvokeServer()
			end)
			if ok and type(data) == "table" then
				-- Load skips keys the player already changed this session.
				self:Load(data.Settings)
				loaded = true
				return
			end
			task.wait(3)
		end
		loaded = true -- give up waiting; allow saving the current choices
	end)
end

return GraphicsSettings
