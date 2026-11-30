--[[
	SecretManager  (ModuleScript)
	Location: ServerScriptService > Server > SecretManager

	Hidden secrets that give rare eggs (Config.Secrets):
	  * GoldenPresent: on top of the Giant Tree, reached by nearly invisible
	    ice steps spiralling around it -> Golden Present Egg (4 h cooldown).
	  * HiddenCave: walk THROUGH the frozen waterfall past the end of the
	    belt -> Glacier Cave Egg (1 h cooldown).
	Finding one tells the whole server "X found a secret!" (not where), and
	a rumour with a hint is posted every few minutes to keep players curious.
	Cooldowns are unix times in the save, so rejoining doesn't reset them.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))

local SecretManager = {}

local S
local parts: { [string]: BasePart } = {}
local CLAIM_RANGE = 12
local RUMOR_EVERY = 240

local function secretDef(id: string)
	for _, s in ipairs(Config.Secrets) do
		if s.Id == id then
			return s
		end
	end
	return nil
end

-- Returns ok, reason.
function SecretManager:TryClaim(player: Player, secretId: string): (boolean, string?)
	local def = secretDef(secretId)
	local part = parts[secretId]
	local data = S.DataManager:Get(player)
	if not def or not part or not data then
		return false, "Nothing here"
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not root or (root.Position - part.Position).Magnitude > CLAIM_RANGE then
		return false, "Too far"
	end
	local now = S.BaseManager.Now()
	local readyAt = (data.Secrets[secretId] or 0) + Config.T(def.Cooldown)
	if readyAt > now then
		S.Notify(player, "The secret is recharging: back in " .. Util.FormatLongTime(readyAt - now), "info", "Click")
		return false, "Cooldown"
	end
	data.Secrets[secretId] = now
	S.Nursery:GiveEgg(player, def.Egg, 1)
	local egg = GameMath.Egg(def.Egg)
	S.Callout(player, "Secret", { string.upper(def.Name) }, { Sub = "+1 " .. (egg and egg.Name or def.Egg) })
	S.NotifyAll(player.DisplayName .. " found a SECRET! Where could it be...?", "event", "SecretFound")
	S.BaseManager:PushProfile(player)
	return true, nil
end

function SecretManager:Init(services, map: Model)
	S = services
	local folder = map:FindFirstChild("Secrets")
	for _, def in ipairs(Config.Secrets) do
		local part = folder and folder:FindFirstChild(def.Id) :: BasePart?
		if part then
			parts[def.Id] = part
			local prompt = Instance.new("ProximityPrompt")
			prompt.Name = "SecretPrompt"
			prompt.ActionText = "Open"
			prompt.ObjectText = "???"
			prompt.MaxActivationDistance = 10
			prompt.RequiresLineOfSight = false
			prompt.Parent = part
			RemoteGuard.Prompt(prompt, "PromptSecret", function(player)
				SecretManager:TryClaim(player, def.Id)
			end)
		end
	end
end

function SecretManager:Start()
	local i = 0
	S.Safe.Loop("SecretManager", "Server/SecretManager.luau", Config.T(RUMOR_EVERY), function()
		i = i % #Config.Secrets + 1
		S.NotifyAll("Rumour: " .. Config.Secrets[i].Hint, "event", "Click")
	end)
end

return SecretManager
