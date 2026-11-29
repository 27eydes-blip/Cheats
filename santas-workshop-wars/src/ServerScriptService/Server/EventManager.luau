--[[
	EventManager  (ModuleScript)
	Location: ServerScriptService > Server > EventManager

	The limited-time Christmas event ("Frosty Festival", dates in
	Config.Event). While it's live, players earn Snowflakes ❄ by playing
	(rounds, wins, kills, capture points, Santa's gifts) and spend them in the
	event shop on cosmetics whose Unlock.Type is "Event".

	Snowflakes from quests and the daily login count all year
	(`always = true`), so the event shop is reachable even early.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))

local EventManager = {}

local S
local limiter = RateLimiter.new(Config.RateLimits.BuyEventItem[1], Config.RateLimits.BuyEventItem[2])

function EventManager:IsActive(now: number?): boolean
	local t = now or os.time()
	return t >= Config.Event.Start and t < Config.Event.End
end

function EventManager:SecondsLeft(): number
	return math.max(0, Config.Event.End - os.time())
end

-- Adds Snowflakes (fractions allowed; the UI shows whole ones).
-- always = true: counts even when the event isn't running.
function EventManager:AddSnowflakes(player: Player, amount: number, always: boolean?)
	if type(amount) ~= "number" or amount ~= amount or amount <= 0 or amount == math.huge then
		return
	end
	if not always and not self:IsActive() then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	data.Snowflakes = (data.Snowflakes or 0) + amount
	player:SetAttribute("Snowflakes", math.floor(data.Snowflakes))
end

-- Buys an "Event" cosmetic with Snowflakes.
local function onBuyEventItem(player: Player, cosmeticId: any)
	if not limiter:Allow(player) or not RemoteGuard.String(cosmeticId, 64) then
		return
	end
	local cosmetic = Config.GetCosmetic(cosmeticId)
	if not cosmetic or cosmetic.Unlock.Type ~= "Event" then
		return
	end
	local data = S.DataManager:Get(player)
	if not data then
		return
	end
	if data.Owned[cosmetic.Id] then
		S.Notify(player, "Already yours!", cosmetic.Name .. " is in your wardrobe. 🎁", "info")
		return
	end
	if not EventManager:IsActive() then
		S.Notify(player, "Event over", "The " .. Config.Event.Name .. " shop is closed. ❄", "error", "Error")
		return
	end
	local price = math.max(0, cosmetic.Unlock.Price or 0)
	local flakes = data.Snowflakes
	if type(flakes) ~= "number" or flakes ~= flakes then
		flakes = 0 -- corrupted save: NaN < price is false and would buy for free
		data.Snowflakes = 0
	end
	if flakes < price then
		S.Notify(player, "Not enough Snowflakes!", "You need ❄ " .. price .. ". Play rounds and finish quests!", "error", "Error")
		return
	end
	data.Snowflakes -= price
	data.Owned[cosmetic.Id] = true
	player:SetAttribute("Snowflakes", math.floor(data.Snowflakes))
	S.Notify(player, "Ho Ho Ho!", cosmetic.Icon .. " " .. cosmetic.Name .. " unlocked! Equip it in the Shop.", "success", "GiftPop")
	local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		S.Effect("Confetti", { Position = root.Position + Vector3.new(0, 3, 0), Color = Color3.fromRGB(150, 220, 255) })
	end
end

function EventManager:Init(services)
	S = services
	Remotes.GameState():SetAttribute("EventName", Config.Event.Name)
	Remotes.GameState():SetAttribute("EventEnd", Config.Event.End)
	Remotes.GameState():SetAttribute("EventStart", Config.Event.Start)
end

function EventManager:Start()
	RemoteGuard.On("BuyEventItem", onBuyEventItem)
end

return EventManager
