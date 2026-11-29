--[[
	AtmosphereManager  (ModuleScript)
	Location: ServerScriptService > Server > AtmosphereManager

	Server half of the Christmas snow-globe mood:
	  * Lighting: permanent magical night with a huge moon, stars, blue/purple
	    sky, low mist (Atmosphere), Bloom, ColorCorrection and SunRays.
	  * Crackling fireplace sounds inside every workshop.
	  * Blizzard on/off (thick fog + a GameState flag clients use for heavy snow).

	The client half (AtmosphereClient) adds snowfall around the camera,
	aurora ribbons, twinkling lights, floating lanterns and music.

	Want to hand-tune Lighting in Studio instead? Give the Lighting service
	an attribute "CustomLighting" = true and this script leaves it alone.
]]

local CollectionService = game:GetService("CollectionService")
local Lighting = game:GetService("Lighting")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local AtmosphereManager = {}

local S
local atmosphere: Atmosphere? = nil

-- Normal vs blizzard atmosphere values.
local CALM = { Density = 0.33, Haze = 1.6, Glare = 0.4, Offset = 0.15 }
local STORM = { Density = 0.62, Haze = 3.2, Glare = 0, Offset = 0.05 }

local function clearLighting()
	for _, child in ipairs(Lighting:GetChildren()) do
		if child:IsA("Sky") or child:IsA("Atmosphere") or child:IsA("PostEffect") or child:IsA("Clouds") then
			child:Destroy()
		end
	end
end

local function setupLighting()
	if Lighting:GetAttribute("CustomLighting") then
		atmosphere = Lighting:FindFirstChildOfClass("Atmosphere")
		if atmosphere then
			-- Your hand-tuned values are the "calm" weather; the blizzard tweens
			-- away from them and back, instead of overwriting them at startup.
			CALM = {
				Density = atmosphere.Density,
				Haze = atmosphere.Haze,
				Glare = atmosphere.Glare,
				Offset = atmosphere.Offset,
			}
		end
		return
	end
	clearLighting()

	-- Magical night: moon up, cool blue shadows, warm decorations pop.
	Lighting.ClockTime = 21.2
	Lighting.GeographicLatitude = 35
	Lighting.Brightness = 1.6
	Lighting.Ambient = Color3.fromRGB(46, 52, 96)
	Lighting.OutdoorAmbient = Color3.fromRGB(82, 92, 150)
	Lighting.ColorShift_Top = Color3.fromRGB(120, 140, 220)
	Lighting.ColorShift_Bottom = Color3.fromRGB(40, 30, 70)
	Lighting.EnvironmentDiffuseScale = 0.6
	Lighting.EnvironmentSpecularScale = 0.8
	Lighting.GlobalShadows = true
	Lighting.ShadowSoftness = 0.4
	Lighting.ExposureCompensation = 0.25

	local sky = Instance.new("Sky")
	sky.Name = "WinterNightSky"
	local textures = Config.Textures.Sky
	if textures.Bk ~= "" then
		sky.SkyboxBk = textures.Bk
		sky.SkyboxDn = textures.Dn
		sky.SkyboxFt = textures.Ft
		sky.SkyboxLf = textures.Lf
		sky.SkyboxRt = textures.Rt
		sky.SkyboxUp = textures.Up
	end
	sky.MoonTextureId = textures.Moon
	sky.MoonAngularSize = 24 -- a HUGE glowing moon
	sky.StarCount = 5000
	sky.CelestialBodiesShown = true
	sky.SunAngularSize = 8
	sky.Parent = Lighting

	local atmo = Instance.new("Atmosphere")
	atmo.Name = "SnowMist"
	atmo.Density = CALM.Density
	atmo.Offset = CALM.Offset
	atmo.Color = Color3.fromRGB(150, 160, 230)
	atmo.Decay = Color3.fromRGB(90, 60, 140)
	atmo.Glare = CALM.Glare
	atmo.Haze = CALM.Haze
	atmo.Parent = Lighting
	atmosphere = atmo

	local bloom = Instance.new("BloomEffect")
	bloom.Name = "FestiveBloom"
	bloom.Intensity = 0.9
	bloom.Size = 30
	bloom.Threshold = 1.6
	bloom.Parent = Lighting

	local color = Instance.new("ColorCorrectionEffect")
	color.Name = "WinterGrade"
	color.Brightness = 0.03
	color.Contrast = 0.12
	color.Saturation = 0.18
	color.TintColor = Color3.fromRGB(236, 238, 255)
	color.Parent = Lighting

	local rays = Instance.new("SunRaysEffect")
	rays.Name = "MoonRays"
	rays.Intensity = 0.06
	rays.Spread = 0.6
	rays.Parent = Lighting
end

-- Thick fog + heavy snow (clients read the GameState "Blizzard" flag).
function AtmosphereManager:SetBlizzard(on: boolean)
	Remotes.GameState():SetAttribute("Blizzard", on)
	if atmosphere then
		local target = CALM
		if on then
			target = STORM
		end
		TweenService:Create(atmosphere, TweenInfo.new(6, Enum.EasingStyle.Sine), {
			Density = target.Density,
			Haze = target.Haze,
			Glare = target.Glare,
			Offset = target.Offset,
		}):Play()
	end
end

-- Adds a looping crackle to every part tagged "FireplaceSound".
local function addFireplace(part: Instance)
	if not part:IsA("BasePart") or part:FindFirstChild("Fireplace") then
		return
	end
	local sound = Util.MakeSound("Fireplace", part, {
		Looped = true,
		RollOffMode = Enum.RollOffMode.InverseTapered,
		RollOffMinDistance = 8,
		RollOffMaxDistance = 45,
	})
	if sound then
		sound:Play()
	end
end

function AtmosphereManager:Init(services)
	S = services
	setupLighting()
end

function AtmosphereManager:Start()
	for _, part in ipairs(CollectionService:GetTagged("FireplaceSound")) do
		addFireplace(part)
	end
	CollectionService:GetInstanceAddedSignal("FireplaceSound"):Connect(addFireplace)
	self:SetBlizzard(false)
end

return AtmosphereManager
