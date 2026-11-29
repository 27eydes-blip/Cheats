--[[
	SecretManager  (ModuleScript)
	Location: ServerScriptService > Server > SecretManager

	Hidden things that make players explore (and come back):

	  * THE GOLDEN PRESENT hides at a random secret spot every few minutes.
	    Everyone gets a teaser ("...is hidden somewhere"), nobody gets the
	    location. First player to find and open it wins a rare egg.
	  * THE HIDDEN CAVE in the mountains is sealed by an ice wall that only
	    melts during a Blizzard Night. The Ancient Nest inside gives each
	    player one rare egg every few hours.

	Both rewards are checked on the server: the thing must be active, the
	player must really be standing next to it, and the cave cooldown is an
	os.time() stamp in the save.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))

local SecretManager = {}

local S
local rng = Random.new()
local present: Model? = nil
local presentSpot = 0
local presentExpiresAt = 0
local nextPresentAt = 0
local caveOpen = false
local caveAnnounced: { [number]: boolean } = {}

local function scaled(seconds: number): number
	return seconds / Config.TimeScale()
end

-- Gives the rolled egg (or cash if the player's egg bag is full).
local function reward(player: Player, rewards: { any }): string
	local eggId = GameMath.RollWeighted(rewards, rng:NextNumber())
	local egg = Config.Eggs[eggId]
	local added = S.NurseryManager and S.NurseryManager.GiveEgg and S.NurseryManager:GiveEgg(player, eggId, 1) or 0
	if added ~= 1 then
		local cash = math.max(500, Config.Eggs.FrostEgg.Price)
		S.BaseManager:AddCash(player, cash)
		return "🍬 " .. Util.Short(cash)
	end
	return egg.Icon .. " " .. egg.Name
end

--------------------------------------------------------------------------
-- Golden present
--------------------------------------------------------------------------
function SecretManager:PresentActive(): boolean
	return present ~= nil
end

function SecretManager:PresentPosition(): Vector3?
	local root = present and present.PrimaryPart
	return root and root.Position or nil
end

local function removePresent()
	if present then
		present:Destroy()
	end
	present = nil
	Remotes.GameState():SetAttribute("PresentActive", false)
end

local function onPresentPrompt(player: Player, prompt: ProximityPrompt)
	local model = present
	if not model or not prompt:IsDescendantOf(model) then
		return
	end
	SecretManager:TryClaimPresent(player)
end

function SecretManager:TryClaimPresent(player: Player): boolean
	local position = self:PresentPosition()
	local playerPosition = S.GetPosition(player)
	local base = S.BaseManager:GetBase(player)
	if not position or not playerPosition or not base then
		return false
	end
	if (playerPosition - position).Magnitude > Config.Secrets.Present.ClaimRange then
		return false -- fired from far away
	end
	removePresent() -- first: nobody else can claim the same present
	local prize = reward(player, Config.Secrets.Present.Rewards)
	base.Data.Stats.Secrets += 1
	S.Notify(player, "🎁 You found the golden present!", "Inside: " .. prize, "secret", "SecretChime")
	S.Callout({
		Text = "🎁 " .. string.upper(player.DisplayName) .. " FOUND THE GOLDEN PRESENT!",
		Sub = "Inside: " .. prize .. ". Another one will hide soon...",
		Color = Color3.fromRGB(255, 205, 60),
		Sound = "SecretChime",
		Kind = "Secret",
		OwnerId = player.UserId,
	})
	return true
end

-- Hides a present at a random secret spot (or `spotIndex`).
function SecretManager:SpawnPresent(spotIndex: number?): boolean
	local spots = S.MapBuilder:GetSecretSpots()
	if #spots == 0 then
		return false
	end
	removePresent()
	local index = spotIndex or rng:NextInteger(1, #spots)
	if #spots > 1 and not spotIndex then
		while index == presentSpot do
			index = rng:NextInteger(1, #spots)
		end
	end
	presentSpot = index
	local spot = spots[index]
	local model = Instance.new("Model")
	model.Name = "GoldenPresent"
	local box = Instance.new("Part")
	box.Name = "Box"
	box.Size = Vector3.new(4, 4, 4)
	box.CFrame = CFrame.new(spot.Position.X, 2.2, spot.Position.Z) * CFrame.Angles(0, math.rad(20), 0)
	box.Color = Color3.fromRGB(255, 205, 60)
	box.Material = Enum.Material.Neon
	box.Anchored = true
	box.Parent = model
	for i, size in ipairs({ Vector3.new(4.2, 4.2, 0.8), Vector3.new(0.8, 4.2, 4.2) }) do
		local ribbon = Instance.new("Part")
		ribbon.Name = "Ribbon" .. i
		ribbon.Size = size
		ribbon.CFrame = box.CFrame
		ribbon.Color = Color3.fromRGB(214, 48, 49)
		ribbon.Material = Enum.Material.SmoothPlastic
		ribbon.Anchored = true
		ribbon.CanCollide = false
		ribbon.Parent = model
	end
	local light = Instance.new("PointLight")
	light.Color = box.Color
	light.Range = 18
	light.Brightness = 2
	light.Parent = box
	model.PrimaryPart = box
	local prompt = S.MapBuilder.Prompt(box, "PresentPrompt", "Open", "🎁 Golden Present", 0.5, 10)
	RemoteGuard.Prompt("PromptPresent", prompt, onPresentPrompt)
	model.Parent = S.MapBuilder:GetMap() or Workspace
	present = model
	presentExpiresAt = os.clock() + scaled(Config.Secrets.Present.Lifetime)
	Remotes.GameState():SetAttribute("PresentActive", true)
	S.Callout({
		Text = "🎁 A GOLDEN PRESENT IS HIDDEN SOMEWHERE...",
		Sub = "First to find it gets a rare egg. Look behind things.",
		Color = Color3.fromRGB(255, 205, 60),
		Sound = "SecretChime",
		Kind = "SecretHint",
	})
	return true
end

--------------------------------------------------------------------------
-- Hidden cave
--------------------------------------------------------------------------
local function caveModel(): Instance?
	local map = S.MapBuilder:GetMap()
	local secrets = map and map:FindFirstChild("Secrets")
	return secrets and secrets:FindFirstChild("Cave")
end

function SecretManager:IsCaveOpen(): boolean
	return caveOpen
end

function SecretManager:SetCaveOpen(open: boolean)
	caveOpen = open
	local cave = caveModel()
	local wall = cave and cave:FindFirstChild("IceWall")
	if wall and wall:IsA("BasePart") then
		wall.Transparency = open and 1 or 0.15
		wall.CanCollide = not open
		wall:SetAttribute("Open", open)
	end
	Remotes.GameState():SetAttribute("CaveOpen", open)
end

function SecretManager:TryClaimCave(player: Player): boolean
	local cave = caveModel()
	local nest = cave and cave:FindFirstChild("AncientNest")
	local base = S.BaseManager:GetBase(player)
	local position = S.GetPosition(player)
	if not nest or not nest:IsA("BasePart") or not base or not position then
		return false
	end
	if (position - nest.Position).Magnitude > Config.Secrets.Cave.ClaimRange then
		return false -- fired from far away
	end
	if Config.Secrets.Cave.NightOnly and not caveOpen then
		S.Notify(player, "🧊 Frozen solid", "The nest only wakes during a Blizzard Night.", "error", "Error")
		return false
	end
	local now = os.time()
	local readyAt = (base.Data.CaveClaimAt or 0) + scaled(Config.Secrets.Cave.CooldownSeconds)
	if now < readyAt then
		S.Notify(player, "🌌 The nest is resting", "Come back in " .. Util.FormatLongTime(readyAt - now), "info")
		return false
	end
	base.Data.CaveClaimAt = now
	local prize = reward(player, Config.Secrets.Cave.Rewards)
	base.Data.Stats.Secrets += 1
	S.Notify(player, "🌌 The Ancient Nest glows...", "You found: " .. prize, "secret", "SecretChime")
	if not caveAnnounced[player.UserId] then
		caveAnnounced[player.UserId] = true
		S.Callout({
			Text = "🌌 " .. string.upper(player.DisplayName) .. " FOUND A SECRET IN THE MOUNTAINS",
			Sub = "It only opens when the blizzard comes...",
			Color = Color3.fromRGB(120, 255, 240),
			Sound = "SecretChime",
			Kind = "Secret",
			OwnerId = player.UserId,
		})
	end
	return true
end

local function onCavePrompt(player: Player, _prompt: ProximityPrompt)
	SecretManager:TryClaimCave(player)
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
local function schedulePresent()
	local settings = Config.Secrets.Present
	nextPresentAt = os.clock() + scaled(settings.MinInterval + rng:NextNumber() * (settings.MaxInterval - settings.MinInterval))
end

function SecretManager:Tick()
	local now = os.clock()
	if present and now >= presentExpiresAt then
		removePresent()
		S.NotifyAll("🎁 Too late...", "Nobody found the golden present. It will hide again soon.", "info")
		schedulePresent()
	elseif not present and now >= nextPresentAt then
		self:SpawnPresent()
		schedulePresent()
		nextPresentAt = math.max(nextPresentAt, presentExpiresAt)
	end
end

function SecretManager:Init(services)
	S = services
	self:SetCaveOpen(false)
	local cave = caveModel()
	local nest = cave and cave:FindFirstChild("AncientNest")
	local prompt = nest and nest:FindFirstChild("CavePrompt")
	if prompt then
		RemoteGuard.Prompt("PromptCave", prompt, onCavePrompt)
	end
	schedulePresent()
end

function SecretManager:Start()
	task.spawn(function()
		while true do
			task.wait(1)
			local ok, err = pcall(self.Tick, self)
			if not ok then
				warn("[SAS] SecretManager (Server/SecretManager.luau): Tick failed: " .. tostring(err))
			end
		end
	end)
end

return SecretManager
