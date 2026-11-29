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

local function save()
	Remotes.Event("SaveSettings"):FireServer({
		Graphics = GraphicsSettings.Choice,
		Music = GraphicsSettings.Music,
		Sfx = GraphicsSettings.Sfx,
	})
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
		local ok, data = pcall(function()
			return Remotes.Function("GetShopData"):InvokeServer()
		end)
		if ok and type(data) == "table" then
			self:Load(data.Settings)
		end
	end)
end

return GraphicsSettings
