--[[
	GraphicsSettings  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > GraphicsSettings

	The same Low / Medium / High system as Santa's Workshop Wars:
	  * "Auto" = Low on phones/tablets, Medium on computers, and steps down
	    one level if the frame rate stays under Config.AutoDowngradeFps.
	  * Presets live in Config.Graphics (snow rate, post effects, hidden
	    "Detail" parts, twinkle lights, belt FX, shadows, chase cam).
	  * Music / SFX / Chase-cam toggles. Saved on the server (SaveSettings).
	Other client modules read :Get() and listen to .Changed.
]]

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local GraphicsSettings = {}

GraphicsSettings.Choice = "Auto"
GraphicsSettings.Quality = "Medium"
GraphicsSettings.Music = true
GraphicsSettings.Sfx = true
GraphicsSettings.ChaseCam = true

local changedEvent = Instance.new("BindableEvent")
GraphicsSettings.Changed = changedEvent.Event -- (key)

local loaded = false
local saveQueued = false

local function isMobile(): boolean
	return UserInputService.TouchEnabled and not UserInputService.KeyboardEnabled
end

local function resolve(choice: string): string
	if choice == "Auto" or not Config.Graphics[choice] then
		return isMobile() and "Low" or "Medium"
	end
	return choice
end

function GraphicsSettings:Get()
	return Config.Graphics[self.Quality]
end

function GraphicsSettings:IsMobile(): boolean
	return isMobile()
end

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
			ChaseCam = GraphicsSettings.ChaseCam,
		})
	end)
end

local bloom: BloomEffect? = nil
local grade: ColorCorrectionEffect? = nil

-- Applies the active preset to the world (client-side only).
function GraphicsSettings:Apply()
	local preset = self:Get()
	for _, part in ipairs(CollectionService:GetTagged("Detail")) do
		if part:IsA("BasePart") then
			part.LocalTransparencyModifier = preset.HideDetail and 1 or 0
		end
	end
	if not bloom then
		local b = Instance.new("BloomEffect")
		b.Name = "SAS_Bloom"
		b.Intensity = 0.6
		b.Size = 28
		b.Threshold = 0.9
		b.Parent = Lighting
		bloom = b
		local g = Instance.new("ColorCorrectionEffect")
		g.Name = "SAS_Grade"
		g.Saturation = 0.15
		g.Contrast = 0.05
		g.Parent = Lighting
		grade = g
	end
	(bloom :: BloomEffect).Enabled = preset.PostEffects;
	(grade :: ColorCorrectionEffect).Enabled = preset.PostEffects
	Lighting.GlobalShadows = preset.ShadowsOn
end

function GraphicsSettings:SetQuality(choice: string)
	self.Choice = choice
	self.Quality = resolve(choice)
	self:Apply()
	changedEvent:Fire("Quality")
	save()
end

function GraphicsSettings:SetToggle(key: string, on: boolean)
	if key == "Music" or key == "Sfx" or key == "ChaseCam" then
		(self :: any)[key] = on
		changedEvent:Fire(key)
		save()
	end
end

function GraphicsSettings:Load(settings)
	if type(settings) ~= "table" then
		return
	end
	if type(settings.Graphics) == "string" then
		self.Choice = settings.Graphics
		self.Quality = resolve(settings.Graphics)
	end
	for _, key in ipairs({ "Music", "Sfx", "ChaseCam" }) do
		if type(settings[key]) == "boolean" then
			(self :: any)[key] = settings[key]
		end
	end
	self:Apply()
	changedEvent:Fire("Quality")
	changedEvent:Fire("Music")
end

function GraphicsSettings:Start(client)
	self.Quality = resolve(self.Choice)
	self:Apply()
	-- New "Detail" parts (e.g. after a respawn of the map) follow the preset.
	CollectionService:GetInstanceAddedSignal("Detail"):Connect(function(part)
		if part:IsA("BasePart") then
			part.LocalTransparencyModifier = self:Get().HideDetail and 1 or 0
		end
	end)
	local first = true
	client.State.Changed:Connect(function(profile)
		if first and profile and profile.Settings then
			first = false
			self:Load(profile.Settings)
			loaded = true
		end
	end)
	task.delay(20, function()
		loaded = true
	end)
	-- Auto step-down on low FPS (checked every 5 s).
	local frames, elapsed = 0, 0
	RunService.RenderStepped:Connect(function(dt)
		frames += 1
		elapsed += dt
		if elapsed >= 5 then
			local fps = frames / elapsed
			frames, elapsed = 0, 0
			if self.Choice == "Auto" and fps < Config.AutoDowngradeFps and self.Quality ~= "Low" then
				self.Quality = self.Quality == "High" and "Medium" or "Low"
				self:Apply()
				changedEvent:Fire("Quality")
			end
		end
	end)
end

return GraphicsSettings
