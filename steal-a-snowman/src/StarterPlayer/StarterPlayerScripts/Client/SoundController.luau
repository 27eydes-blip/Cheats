--[[
	SoundController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > SoundController

	Plays the named slots in Config.Sounds:
		Client.SoundController:Play("PurchaseDing")
	Slots whose ID is still the placeholder are silent (no errors), so the
	game works before any audio is added.

	Music: three looped layers that crossfade with what is happening:
	MusicDay, MusicNight (Blizzard Night) and MusicChase (you are carrying a
	stolen creature, or one of yours is on the run).
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local SoundController = {}

local Client
local cache: { [string]: Sound } = {}
local music: { [string]: Sound } = {}
local ambient: { [string]: Sound } = {}
local chaseUntil = 0

-- Plays a one-shot sound slot (does nothing for empty slots or when muted).
function SoundController:Play(key: string?)
	if not key or not Util.IsSoundSet(key) then
		return
	end
	local info = Config.Sounds[key]
	local isMusic = info.Category == "Music"
	if (isMusic and not Client.GraphicsSettings.Music) or (not isMusic and not Client.GraphicsSettings.Sfx) then
		return
	end
	local sound = cache[key]
	if not sound then
		local made = Util.MakeSound(key, SoundService)
		if not made then
			return
		end
		sound = made
		cache[key] = sound
	end
	sound.PlaybackSpeed = Util.RandomPitch(key)
	sound:Play()
end

-- The chase music plays for a few seconds after a steal alert.
function SoundController:Chase(seconds: number)
	chaseUntil = math.max(chaseUntil, os.clock() + seconds)
end

local function loop(key: string, into: { [string]: Sound })
	local sound = Util.MakeSound(key, SoundService, { Looped = true, Volume = 0, PlaybackSpeed = 1 })
	if sound then
		into[key] = sound
		sound:Play()
	end
end

local function fade(sound: Sound?, volume: number)
	if sound and math.abs(sound.Volume - volume) > 0.01 then
		TweenService:Create(sound, TweenInfo.new(1.5), { Volume = volume }):Play()
	end
end

local function updateLayers()
	local settings = Client.GraphicsSettings
	local state = Remotes.GameState()
	local night = state:GetAttribute("Night") == true
	local carrying = (Players.LocalPlayer:GetAttribute("Carrying") or "") ~= ""
	local chase = carrying or os.clock() < chaseUntil
	local active = chase and "MusicChase" or (night and "MusicNight" or "MusicDay")
	-- Fall back to the day track when a layer has no audio yet.
	if not music[active] then
		active = "MusicDay"
	end
	for key, sound in pairs(music) do
		fade(sound, (settings.Music and key == active) and (Config.Sounds[key].Volume or 0.3) or 0)
	end
	fade(ambient.Wind, (settings.Sfx and not night) and Config.Sounds.Wind.Volume or 0)
	fade(ambient.Blizzard, (settings.Sfx and night) and Config.Sounds.Blizzard.Volume or 0)
end

function SoundController:Init(client)
	Client = client
end

function SoundController:Start()
	for _, key in ipairs({ "MusicDay", "MusicNight", "MusicChase" }) do
		loop(key, music)
	end
	loop("Wind", ambient)
	loop("Blizzard", ambient)
	-- The conveyor hum is a 3D loop on the belt.
	local map = workspace:FindFirstChild("Map")
	local belt = map and map:FindFirstChild("Belt")
	local track = belt and belt:FindFirstChild("Track")
	if track then
		local hum = Util.MakeSound("BeltHum", track, { Looped = true, RollOffMaxDistance = 90, PlaybackSpeed = 1 })
		if hum then
			hum:Play()
		end
	end
	task.spawn(function()
		while true do
			pcall(updateLayers)
			task.wait(0.5)
		end
	end)
end

return SoundController
