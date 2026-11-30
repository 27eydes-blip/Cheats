--[[
	Util  (ModuleScript)
	Location: ReplicatedStorage > Shared > Util

	Small helpers shared by server and client.
]]

local Config = require(script.Parent:WaitForChild("Config", 20))

local Util = {}

-- 1234567 -> "1,234,567"
function Util.FormatNumber(n: number): string
	local s = tostring(math.floor(n + 0.5))
	local negative = string.sub(s, 1, 1) == "-"
	if negative then
		s = string.sub(s, 2)
	end
	local formatted = s
	while true do
		local replaced, count = string.gsub(formatted, "^(%d+)(%d%d%d)", "%1,%2")
		formatted = replaced
		if count == 0 then
			break
		end
	end
	if negative then
		return "-" .. formatted
	end
	return formatted
end

-- 1530 -> "1.53K", 2500000 -> "2.5M" (short cash for big phone labels)
local SUFFIXES = { "", "K", "M", "B", "T", "Qa" }
function Util.FormatCash(n: number): string
	if n ~= n then
		return "0"
	end
	local negative = n < 0
	n = math.abs(n)
	local i = 1
	while n >= 1000 and i < #SUFFIXES do
		n /= 1000
		i += 1
	end
	local text
	if i == 1 then
		text = tostring(math.floor(n))
	elseif n >= 100 then
		text = string.format("%d%s", math.floor(n), SUFFIXES[i])
	elseif n >= 10 then
		text = string.gsub(string.format("%.1f", math.floor(n * 10) / 10), "%.0$", "") .. SUFFIXES[i]
	else
		text = string.gsub(string.gsub(string.format("%.2f", math.floor(n * 100) / 100), "0$", ""), "%.$", "") .. SUFFIXES[i]
	end
	return (negative and "-" or "") .. text
end

-- 125 -> "2:05"
function Util.FormatTime(seconds: number): string
	seconds = math.max(0, math.floor(seconds))
	return string.format("%d:%02d", seconds // 60, seconds % 60)
end

-- 7384 -> "2h 3m"
function Util.FormatLongTime(seconds: number): string
	seconds = math.max(0, math.floor(seconds))
	local hours = seconds // 3600
	local minutes = (seconds % 3600) // 60
	if hours > 0 then
		return string.format("%dh %dm", hours, minutes)
	end
	return string.format("%dm %ds", minutes, seconds % 60)
end

-- Distance between two points ignoring height.
function Util.FlatDistance(a: Vector3, b: Vector3): number
	local dx = a.X - b.X
	local dz = a.Z - b.Z
	return math.sqrt(dx * dx + dz * dz)
end

function Util.DeepCopy(value)
	if type(value) ~= "table" then
		return value
	end
	local copy = {}
	for k, v in pairs(value) do
		copy[k] = Util.DeepCopy(v)
	end
	return copy
end

-- Adds any keys from `template` that are missing in `target` (recursively).
-- Used to upgrade old save files when new fields are added.
function Util.Reconcile(target, template)
	for k, v in pairs(template) do
		if target[k] == nil then
			target[k] = Util.DeepCopy(v)
		elseif type(v) == "table" and type(target[k]) == "table" then
			Util.Reconcile(target[k], v)
		end
	end
	return target
end

function Util.RandomRange(min: number, max: number): number
	return min + math.random() * (max - min)
end

-- The SoundId to use for a Config.Sounds key, or nil while the slot is still
-- a placeholder. An ID pasted as a bare number (1837849285 or "1837849285",
-- the way the Creator Store shows it) gets the "rbxassetid://" prefix here,
-- because Roblox will not load a SoundId without it.
function Util.SoundId(key: string): string?
	local info = Config.Sounds[key]
	if not info then
		return nil
	end
	local id: any = info.Id
	if type(id) == "number" then
		id = string.format("%d", id)
	end
	if type(id) ~= "string" then
		return nil
	end
	if string.match(id, "^%d+$") then
		id = "rbxassetid://" .. id
	end
	if id == "" or id == "rbxassetid://0" then
		return nil
	end
	return id
end

-- True when a sound ID has been filled in (not the "rbxassetid://0" placeholder).
function Util.IsSoundSet(key: string): boolean
	return Util.SoundId(key) ~= nil
end

-- Creates a Sound for a Config.Sounds key, or returns nil if the ID is a
-- placeholder. `props` can override Sound properties.
-- Pitch spread of a sound slot (Config.Sounds[key].Pitch or the category default).
function Util.PitchSpread(key: string): number
	local info = Config.Sounds[key]
	if not info then
		return 0
	end
	return info.Pitch or Config.SoundPitch[info.Category or "SFX"] or 0
end

-- PlaybackSpeed for one play: 1 ± spread. `roll` is 0..1 (random if nil).
function Util.RandomPitch(key: string, roll: number?): number
	local spread = Util.PitchSpread(key)
	return 1 + ((roll or math.random()) * 2 - 1) * spread
end

function Util.MakeSound(key: string, parent: Instance?, props: { [string]: any }?): Sound?
	local soundId = Util.SoundId(key)
	if not soundId then
		return nil
	end
	local info = Config.Sounds[key]
	local sound = Instance.new("Sound")
	sound.Name = key
	sound.SoundId = soundId
	sound.Volume = info.Volume or 0.5
	sound.PlaybackSpeed = Util.RandomPitch(key) -- one-shot 3D sounds get a fresh pitch
	if props then
		local writable: any = sound
		for prop, value in pairs(props) do
			writable[prop] = value
		end
	end
	sound.Parent = parent
	return sound
end

-- Color helpers
function Util.Brighten(color: Color3, amount: number): Color3
	return color:Lerp(Color3.new(1, 1, 1), amount)
end

function Util.Darken(color: Color3, amount: number): Color3
	return color:Lerp(Color3.new(0, 0, 0), amount)
end

return Util
