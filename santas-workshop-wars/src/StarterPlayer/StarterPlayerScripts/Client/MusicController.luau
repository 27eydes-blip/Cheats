--[[
	MusicController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > MusicController

	Music + sound effects for the local player.
	  * Cozy magical loop normally, crossfades to an intense loop while the
	    Frozen Star Plaza is contested (2+ armies inside it).
	  * Soft winter wind ambience that howls louder during the blizzard.
	  * MusicController:Play("PurchaseDing") plays any Config.Sounds key.

	All sound IDs live in Config.Sounds (placeholders until you add yours).
]]

local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))

local MusicController = {}

local Client
local folder: Folder
local calm: Sound? = nil
local battle: Sound? = nil
local wind: Sound? = nil
local sfxCache: { [string]: Sound } = {}
local contested = false

local FADE = TweenInfo.new(2.5, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut)

local function baseVolume(key: string): number
	local info = Config.Sounds[key]
	return (info and info.Volume) or 0.5
end

local function fade(sound: Sound?, volume: number)
	if sound then
		TweenService:Create(sound, FADE, { Volume = volume }):Play()
	end
end

-- The workshop fireplace crackles are server Sounds (AtmosphereManager), so
-- the Sounds toggle has to mute them locally too.
local function applyFireplace(sound: Instance?)
	if sound and sound:IsA("Sound") then
		if Client.GraphicsSettings.Sfx then
			sound.Volume = baseVolume("Fireplace")
		else
			sound.Volume = 0
		end
	end
end

local function applyFireplaces()
	for _, part in ipairs(CollectionService:GetTagged("FireplaceSound")) do
		applyFireplace(part:FindFirstChild("Fireplace"))
	end
end

function MusicController:Refresh()
	local settings = Client.GraphicsSettings
	local gameState = Remotes.GameState()
	local playing = gameState:GetAttribute("State") == "Playing"
	local intense = settings.Music and playing and contested

	if settings.Music then
		if intense then
			fade(calm, baseVolume("MusicCalm") * 0.15)
		else
			fade(calm, baseVolume("MusicCalm"))
		end
	else
		fade(calm, 0)
	end
	if intense then
		fade(battle, baseVolume("MusicBattle"))
	else
		fade(battle, 0)
	end

	local windVolume = baseVolume("Wind")
	if gameState:GetAttribute("Blizzard") then
		windVolume *= 4
	end
	if not settings.Sfx then
		windVolume = 0
	end
	fade(wind, windVolume)
	applyFireplaces()
end

-- Plays a one-shot sound effect (2D) by Config.Sounds key.
function MusicController:Play(key: string?)
	if not key or not Client.GraphicsSettings.Sfx then
		return
	end
	local sound = sfxCache[key]
	if not sound then
		sound = Util.MakeSound(key, folder)
		if not sound then
			return
		end
		sfxCache[key] = sound
	end
	SoundService:PlayLocalSound(sound)
end

-- Briefly louder wind (used by snow gusts).
function MusicController:Gust()
	if wind and Client.GraphicsSettings.Sfx then
		local normal = wind.Volume
		TweenService:Create(wind, TweenInfo.new(1.5), { Volume = normal * 2.5 + 0.1 }):Play()
		task.delay(3, function()
			self:Refresh()
		end)
	end
end

function MusicController:Init(client)
	Client = client
	folder = Instance.new("Folder")
	folder.Name = "SWW_Sounds"
	folder.Parent = SoundService

	calm = Util.MakeSound("MusicCalm", folder, { Looped = true, Volume = 0 })
	battle = Util.MakeSound("MusicBattle", folder, { Looped = true, Volume = 0 })
	wind = Util.MakeSound("Wind", folder, { Looped = true, Volume = 0 })
end

function MusicController:Start()
	-- Every Theme.Button plays these.
	local Theme = require(Shared:WaitForChild("Theme"))
	local lastHover = 0
	Theme.OnClick = function()
		self:Play("Click")
	end
	Theme.OnHover = function()
		if os.clock() - lastHover > 0.08 then
			lastHover = os.clock()
			self:Play("Hover")
		end
	end
	-- (Started one by one: a nil placeholder must not stop the others.)
	if calm then
		calm:Play()
	end
	if battle then
		battle:Play()
	end
	if wind then
		wind:Play()
	end

	Remotes.Event("ZoneUpdate").OnClientEvent:Connect(function(state)
		local now = state and state.Contested == true
		if now ~= contested then
			contested = now
			self:Refresh()
		end
	end)

	local gameState = Remotes.GameState()
	gameState:GetAttributeChangedSignal("State"):Connect(function()
		self:Refresh()
	end)
	gameState:GetAttributeChangedSignal("Blizzard"):Connect(function()
		self:Refresh()
	end)
	Client.GraphicsSettings.Changed:Connect(function()
		self:Refresh()
	end)
	CollectionService:GetInstanceAddedSignal("FireplaceSound"):Connect(function(part)
		task.spawn(function()
			applyFireplace(part:WaitForChild("Fireplace", 10))
		end)
	end)
	Remotes.Event("Notify").OnClientEvent:Connect(function(data)
		if type(data) == "table" and type(data.Sound) == "string" then
			self:Play(data.Sound)
		end
	end)
	self:Refresh()
end

return MusicController
