--[[
	GraphicsSettings  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > GraphicsSettings

	The local player's settings: graphics quality (Auto / Low / Medium / High),
	music, sound effects, screen shake and the chase camera. Saved on the
	server with the rest of the player's data. Other client modules listen
	to `Changed`.

	"Auto" picks Low on phones/tablets and Medium on computers, and steps
	down one level if the frame rate stays under Config.AutoDowngradeFps.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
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
GraphicsSettings.ChaseCam = true
GraphicsSettings.Fps = 60

local TOGGLES = { "Music", "Sfx", "ScreenShake", "ChaseCam" }
local changedEvent = Instance.new("BindableEvent")
GraphicsSettings.Changed = changedEvent.Event -- fires (key)

local function isMobile(): boolean
	return UserInputService.TouchEnabled and not UserInputService.KeyboardEnabled
end

local function resolve(choice: string): string
	if choice == "Auto" or not Config.Graphics[choice] then
		return isMobile() and "Low" or "Medium"
	end
	return choice
end

-- Returns the active preset table from Config.Graphics.
function GraphicsSettings:Get()
	return Config.Graphics[self.Quality] or Config.Graphics.Medium
end

function GraphicsSettings:IsMobile(): boolean
	return isMobile()
end

-- Saves are debounced (1 s) and never sent before the saved settings
-- arrived, so a slow load can't overwrite them with defaults.
local loaded = false
local saveQueued = false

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
			ChaseCam = GraphicsSettings.ChaseCam,
		})
	end)
end

function GraphicsSettings:SetQuality(choice: string)
	self.Choice = choice
	self.Quality = resolve(choice)
	changedEvent:Fire("Quality")
	save()
end

-- Music / Sfx / ScreenShake / ChaseCam.
function GraphicsSettings:SetToggle(key: string, on: boolean)
	if table.find(TOGGLES, key) then
		(self :: any)[key] = on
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

-- Applies settings loaded from the server (no save back).
function GraphicsSettings:Load(settings: any)
	if type(settings) ~= "table" then
		return
	end
	if type(settings.Graphics) == "string" then
		self.Choice = settings.Graphics
		self.Quality = resolve(settings.Graphics)
	end
	for _, key in ipairs(TOGGLES) do
		if type(settings[key]) == "boolean" then
			(self :: any)[key] = settings[key]
		end
	end
	changedEvent:Fire("Quality")
	for _, key in ipairs(TOGGLES) do
		changedEvent:Fire(key)
	end
end

function GraphicsSettings:Init(_client)
	self.Quality = resolve(self.Choice)
end

function GraphicsSettings:Start()
	-- Pull saved settings once the server has our data.
	task.spawn(function()
		for _ = 1, 20 do
			local ok, data = pcall(function()
				return Remotes.Function("GetProfile"):InvokeServer()
			end)
			if ok and type(data) == "table" then
				if not saveQueued then
					self:Load(data.Settings)
				end
				loaded = true
				return
			end
			task.wait(3)
		end
		loaded = true -- give up waiting; allow saving the current choices
	end)

	-- Measure FPS; on Auto, drop a level after 6 slow seconds in a row.
	local frames, slowSeconds = 0, 0
	RunService.RenderStepped:Connect(function()
		frames += 1
	end)
	task.spawn(function()
		while true do
			task.wait(1)
			self.Fps = frames
			frames = 0
			if self.Fps < Config.AutoDowngradeFps then
				slowSeconds += 1
				if slowSeconds >= 6 then
					slowSeconds = 0
					self:AutoStepDown()
				end
			else
				slowSeconds = 0
			end
		end
	end)
end

return GraphicsSettings
