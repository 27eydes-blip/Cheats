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

-- 950 -> "950", 12400 -> "12.4K", 3500000 -> "3.5M" (big phone-friendly numbers)
local SUFFIXES = { "K", "M", "B", "T", "Qa" }
function Util.Short(n: number): string
	n = math.floor(n + 0.5)
	if math.abs(n) < 1000 then
		return tostring(n)
	end
	local value = math.abs(n)
	local index = 0
	while value >= 1000 and index < #SUFFIXES do
		value /= 1000
		index += 1
	end
	local text
	if value >= 100 then
		text = string.format("%d", math.floor(value))
	else
		text = string.format("%.1f", math.floor(value * 10) / 10)
		text = string.gsub(text, "%.0$", "")
	end
	return (n < 0 and "-" or "") .. text .. SUFFIXES[index]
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

-- "Golden Reindeer" / "Snowman"
function Util.CreatureName(typeId: string, mutationId: string?): string
	local creature = Config.GetCreature(typeId)
	local name = creature and creature.Name or typeId
	local mutation = Config.GetMutation(mutationId)
	if mutation then
		return mutation.Name .. " " .. name
	end
	return name
end

function Util.DeepCopy(value: any): any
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
function Util.Reconcile(target: any, template: any): any
	for k, v in pairs(template) do
		if target[k] == nil then
			target[k] = Util.DeepCopy(v)
		elseif type(v) == "table" and type(target[k]) == "table" then
			Util.Reconcile(target[k], v)
		end
	end
	return target
end

-- True when a sound ID has been filled in (not the "rbxassetid://0" placeholder).
function Util.IsSoundSet(key: string): boolean
	local info = Config.Sounds[key]
	if not info then
		return false
	end
	local id = info.Id
	return type(id) == "string" and id ~= "" and id ~= "rbxassetid://0"
end

-- Pitch spread of a sound slot (Config.Sounds[key].Pitch or the category default).
function Util.PitchSpread(key: string): number
	local info = Config.Sounds[key]
	if not info then
		return 0
	end
	return info.Pitch or Config.SoundPitch[info.Category or "SFX"] or 0
end

-- PlaybackSpeed for one play: 1 +- spread. `roll` is 0..1 (random if nil).
function Util.RandomPitch(key: string, roll: number?): number
	local spread = Util.PitchSpread(key)
	return 1 + ((roll or math.random()) * 2 - 1) * spread
end

-- Creates a Sound for a Config.Sounds key, or returns nil if the ID is a
-- placeholder. `props` can override Sound properties.
function Util.MakeSound(key: string, parent: Instance?, props: { [string]: any }?): Sound?
	if not Util.IsSoundSet(key) then
		return nil
	end
	local info = Config.Sounds[key]
	local sound = Instance.new("Sound")
	sound.Name = key
	sound.SoundId = info.Id
	sound.Volume = info.Volume or 0.5
	sound.PlaybackSpeed = Util.RandomPitch(key)
	if props then
		local writable: any = sound
		for prop, value in pairs(props) do
			writable[prop] = value
		end
	end
	sound.Parent = parent
	return sound
end

function Util.Brighten(color: Color3, amount: number): Color3
	return color:Lerp(Color3.new(1, 1, 1), amount)
end

function Util.Darken(color: Color3, amount: number): Color3
	return color:Lerp(Color3.new(0, 0, 0), amount)
end

return Util
