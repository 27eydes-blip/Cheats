--[[
	Audio  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > Audio

	Plays the Config.Sounds slots (empty rbxassetid://0 slots stay silent):
		Audio.Play("Siren")          one-shot UI / SFX
		Audio.SetMood("Chase")       music: "Day" | "Night" | "Chase"
	Music crossfades between MusicDay / MusicNight / MusicChase.
	Respects the Music and SFX toggles in GraphicsSettings.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local Audio = {}

local settings: any = nil
local music: { [string]: Sound } = {}
local mood = "Day"
local chaseUntil = 0

function Audio.Play(key: string)
	if settings and not settings.Sfx then
		return
	end
	local sound = Util.MakeSound(key, SoundService)
	if sound then
		sound:Play()
		sound.Ended:Once(function()
			sound:Destroy()
		end)
	end
end

local function targetVolume(key: string): number
	local info = Config.Sounds[key]
	return info and info.Volume or 0.3
end

local function refresh()
	local active = mood
	if os.clock() < chaseUntil then
		active = "Chase"
	end
	local on = settings == nil or settings.Music
	for name, sound in pairs(music) do
		local want = (on and name == "Music" .. active) and targetVolume(name) or 0
		TweenService:Create(sound, TweenInfo.new(1.5), { Volume = want }):Play()
	end
end

function Audio.SetMood(newMood: string)
	if newMood ~= mood then
		mood = newMood
		refresh()
	end
end

-- Chase music for a few seconds (thief carrying / being robbed).
function Audio.Chase(seconds: number)
	chaseUntil = math.max(chaseUntil, os.clock() + seconds)
	refresh()
	task.delay(seconds + 0.1, refresh)
end

function Audio:Start(client)
	settings = client.GraphicsSettings
	for _, key in ipairs(Config.MusicSlots) do
		local sound = Util.MakeSound(key, SoundService, { Looped = true, Volume = 0 })
		if sound then
			music[key] = sound
			sound:Play()
		end
	end
	local wind = Util.MakeSound("Wind", SoundService, { Looped = true })
	if wind then
		wind:Play()
	end
	settings.Changed:Connect(function(key)
		if key == "Music" then
			refresh()
		end
	end)
	refresh()
end

return Audio
