--[[
	MusicController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > MusicController

	Music + sound effects for the local player.

	DYNAMIC MUSIC LAYERS (Config.Sounds Music*): every layer loops from the
	start of the session in sync, and only the volumes move, so stems
	written at the same tempo blend into one piece:
	    Intermission / waiting   MusicLobby
	    Round, plaza quiet       MusicCalm
	    + plaza contested        + MusicBattle
	    + Frost Giant alive      + MusicBoss   (Calm dips)
	    + final minute           + MusicFinal  (Calm dips, every layer x1.12 speed)
	    Round ending             everything fades low for the fanfare
	Missing layers (no audio ID yet) are simply skipped.

	SOUND EFFECTS: MusicController:Play(key) plays any Config.Sounds key
	(2D). Each play gets a small random pitch (Util.RandomPitch) and
	overlapping plays use a 3-voice pool, so repeats don't sound robotic.

	Plus a soft winter wind ambience that howls louder in the blizzard.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local MusicController = {}

local Client
local folder: Folder
local layers: { [string]: Sound } = {}
local wind: Sound? = nil
local voices: { [string]: { Sounds: { Sound }, Next: number } } = {}
local contested = false

local LAYERS = { "MusicLobby", "MusicCalm", "MusicBattle", "MusicFinal", "MusicBoss" }
local FADE = TweenInfo.new(2.5, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut)
local VOICES = 3

local function baseVolume(key: string): number
	local info = Config.Sounds[key]
	return (info and info.Volume) or 0.5
end

local function fade(sound: Sound?, volume: number)
	if sound then
		TweenService:Create(sound, FADE, { Volume = volume }):Play()
	end
end

function MusicController:Refresh()
	local settings = Client.GraphicsSettings
	local gameState = Remotes.GameState()
	local mix = GameMath.MusicLayerMix(
		gameState:GetAttribute("State"),
		contested,
		gameState:GetAttribute("FinalMinute") == true,
		gameState:GetAttribute("BossAlive") == true
	)
	for key, sound in pairs(layers) do
		fade(sound, settings.Music and baseVolume(key) * (mix[key] or 0) or 0)
	end

	local windVolume = baseVolume("Wind")
	if gameState:GetAttribute("Blizzard") then
		windVolume *= 4
	end
	if not settings.Sfx then
		windVolume = 0
	end
	fade(wind, windVolume)
end

-- Plays a one-shot sound effect (2D) by Config.Sounds key, with pitch variation.
function MusicController:Play(key: string?)
	if not key or not Client.GraphicsSettings.Sfx then
		return
	end
	local pool = voices[key]
	if not pool then
		local list = {}
		for _ = 1, VOICES do
			local sound = Util.MakeSound(key, folder)
			if not sound then
				return
			end
			table.insert(list, sound)
		end
		pool = { Sounds = list, Next = 1 }
		voices[key] = pool
	end
	local sound = pool.Sounds[pool.Next]
	pool.Next = pool.Next % #pool.Sounds + 1
	sound.PlaybackSpeed = Util.RandomPitch(key)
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
	for _, key in ipairs(LAYERS) do
		local sound = Util.MakeSound(key, folder, { Looped = true, Volume = 0, PlaybackSpeed = 1 })
		if sound then
			layers[key] = sound
		end
	end
	wind = Util.MakeSound("Wind", folder, { Looped = true, Volume = 0, PlaybackSpeed = 1 })
end

function MusicController:Start()
	-- Every Theme.Button plays these.
	local Theme = require(Shared:WaitForChild("Theme", 20))
	local lastHover = 0
	Theme.OnClick = function()
		self:Play("Click")
	end
	Theme.OnPress = function()
		self:Play("ButtonDown")
	end
	Theme.OnHover = function()
		if os.clock() - lastHover > 0.08 then
			lastHover = os.clock()
			self:Play("Hover")
		end
	end
	-- All layers start together so they stay in sync (only volumes change).
	-- A Sound that is still downloading starts whenever its own asset
	-- arrives, so wait (up to 15 s) until every layer is loaded first.
	task.spawn(function()
		local deadline = os.clock() + 15
		for _, sound in pairs(layers) do
			while not sound.IsLoaded and os.clock() < deadline do
				task.wait(0.1)
			end
		end
		for _, sound in pairs(layers) do
			sound.TimePosition = 0
			sound:Play()
		end
	end)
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
	for _, attribute in ipairs({ "State", "Blizzard", "BossAlive" }) do
		gameState:GetAttributeChangedSignal(attribute):Connect(function()
			self:Refresh()
		end)
	end
	-- Final minute: every layer speeds up a little, and the final layer comes in.
	local function applyFinalMinute()
		local speed = gameState:GetAttribute("FinalMinute") and Config.FinalMinute.MusicSpeed or 1
		for _, sound in pairs(layers) do
			TweenService:Create(sound, TweenInfo.new(2, Enum.EasingStyle.Sine), { PlaybackSpeed = speed }):Play()
		end
		self:Refresh()
	end
	gameState:GetAttributeChangedSignal("FinalMinute"):Connect(applyFinalMinute)
	Client.GraphicsSettings.Changed:Connect(function()
		self:Refresh()
	end)
	Remotes.Event("Notify").OnClientEvent:Connect(function(data)
		if type(data) == "table" and type(data.Sound) == "string" then
			self:Play(data.Sound)
		end
	end)
	-- Also covers joining while the final minute is already running.
	applyFinalMinute()
end

return MusicController
