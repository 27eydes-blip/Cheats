--[[
	BeltManager  (ModuleScript)
	Location: ServerScriptService > Server > BeltManager

	The conveyor belt through the middle of the map. A random creature
	(GameMath.RollBeltCreature) rolls out of Santa's hut every few seconds,
	sometimes mutated, and rides to the chimney at the other end.

	Buying: the "Buy" ProximityPrompt on each creature. The server checks the
	creature is still on the belt, the player is really next to it (position
	computed from the spawn time, not from the client), has a free slot and
	enough Candy Cash, then moves it into their base. First come, first served.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
local CreatureFactory = require(script.Parent:WaitForChild("CreatureFactory", 20))

local BeltManager = {}

local S
local rng = Random.new()
local items: { [number]: any } = {} -- [id] = { Id, Type, Mut, SpawnedAt, Model }
local nextId = 0
local spawnCount = 0
local nextSpawnAt = 0
local beltFolder: Instance? = nil

local function beltStart(): Vector3
	return Vector3.new(-Config.Belt.Length / 2, Config.Belt.Y, 0)
end

-- Where a belt creature is right now (nil once it has left the belt).
function BeltManager:PositionOf(item: any): Vector3?
	local distance = GameMath.BeltDistance(item.SpawnedAt, os.clock())
	if not distance then
		return nil
	end
	return beltStart() + Vector3.new(distance, 0, 0)
end

function BeltManager:GetItem(id: number): any
	return items[id]
end

function BeltManager:Count(): number
	local n = 0
	for _ in pairs(items) do
		n += 1
	end
	return n
end

local function removeItem(item: any)
	items[item.Id] = nil
	if item.Model then
		item.Model:Destroy()
	end
end

function BeltManager:TryBuy(player: Player, id: number): boolean
	local item = items[id]
	if not item then
		S.Notify(player, "Too slow!", "Someone else grabbed that one.", "error", "Error")
		return false
	end
	local position = self:PositionOf(item)
	if not position then
		removeItem(item)
		return false
	end
	local base = S.BaseManager:GetBase(player)
	if not base then
		return false
	end
	local playerPosition = S.GetPosition(player)
	if not playerPosition or (playerPosition - position).Magnitude > Config.Belt.BuyRange then
		S.Notify(player, "Too far", "Walk up to the belt to buy.", "error", "Error")
		return false
	end
	if not S.BaseManager:FreeSlot(base) then
		S.Notify(player, "Base full!", "Sell a creature or buy more slots.", "error", "Error")
		S.OpenPanel(player, "Base")
		return false
	end
	local price = GameMath.CreaturePrice(item.Type, item.Mut)
	if not S.BaseManager:TrySpend(player, price) then
		S.Notify(player, "Not enough Candy Cash", string.format("%s costs 🍬 %s", Util.CreatureName(item.Type, item.Mut), Util.Short(price)), "error", "Error")
		return false
	end
	-- Paid: take it off the belt first so nobody else can buy the same one.
	removeItem(item)
	local record = S.BaseManager:AddCreature(player, item.Type, item.Mut)
	if not record then
		S.BaseManager:AddCash(player, price) -- should never happen: refund
		return false
	end
	base.Data.Stats.Bought += 1
	local name = Util.CreatureName(item.Type, item.Mut)
	S.Notify(player, "Bought " .. name .. "!", string.format("+🍬 %s every second", Util.Short(GameMath.CreatureIncome(item.Type, item.Mut))), "success", "PurchaseDing")
	S.Effect("Bought", { BaseIndex = base.Index, Slot = record.Slot, Type = item.Type, Mut = item.Mut }, player)
	if S.MutationCallout then
		S.MutationCallout(player, item.Type, item.Mut, "bought")
	end
	S.PushProfile(player)
	return true
end

local function onBuyPrompt(player: Player, prompt: ProximityPrompt)
	local id = prompt:GetAttribute("BeltId") -- written by the server
	if type(id) ~= "number" then
		return
	end
	BeltManager:TryBuy(player, id)
end

-- Puts a creature on the belt (type / mutation are rolled when nil).
function BeltManager:Spawn(typeId: string?, mutationId: string?): any
	spawnCount += 1
	nextId += 1
	local isNight = S.NightManager and S.NightManager:IsNight() == true
	local creatureType = typeId or GameMath.RollBeltCreature(spawnCount, rng:NextNumber())
	local mutation = mutationId
	if not typeId then
		local rolled = GameMath.RollMutation(rng:NextNumber(), isNight and Config.Night.MutationLuck or 1)
		mutation = rolled ~= "None" and rolled or nil
	end
	local creature = Config.GetCreature(creatureType)
	if not creature then
		return nil
	end
	local item = { Id = nextId, Type = creatureType, Mut = mutation, SpawnedAt = os.clock(), Model = nil :: Model? }

	local model = CreatureFactory.Build(creatureType, mutation)
	model:ScaleTo(S.BaseManager.CreatureScale or 0.75)
	local start = beltStart()
	local facing = CFrame.new(start) * CFrame.Angles(0, math.rad(-90), 0) -- look along the belt
	model:PivotTo(facing)
	model:SetAttribute("BeltId", item.Id)
	model:SetAttribute("SpawnedAt", Workspace:GetServerTimeNow())
	local root = model.PrimaryPart :: BasePart
	local price = GameMath.CreaturePrice(creatureType, mutation)
	local rarity = Config.Rarities[creature.Rarity]
	local label = S.MapBuilder.Billboard(root, "PriceGui", "", UDim2.fromOffset(160, 50), 8, 90)
	label.Text = string.format("%s\n🍬 %s", Util.CreatureName(creatureType, mutation), Util.Short(price))
	label.TextColor3 = rarity.Color
	local prompt = S.MapBuilder.Prompt(root, "BuyPrompt", "Buy 🍬 " .. Util.Short(price), Util.CreatureName(creatureType, mutation), 0, 14)
	prompt:SetAttribute("BeltId", item.Id)
	RemoteGuard.Prompt("PromptBuyBelt", prompt, onBuyPrompt)
	model.Parent = beltFolder or Workspace
	item.Model = model
	items[item.Id] = item

	-- The server slides the anchored Root; welded parts follow.
	local travel = GameMath.BeltTravelSeconds()
	local tween = TweenService:Create(root, TweenInfo.new(travel, Enum.EasingStyle.Linear), { CFrame = root.CFrame + Vector3.new(Config.Belt.Length, 0, 0) })
	tween:Play()

	if rarity.Order >= Config.AnnounceRarityOrder then
		S.Callout({
			Text = string.format("%s %s ON THE BELT!", creature.Icon, string.upper(Util.CreatureName(creatureType, mutation))),
			Sub = string.format("%s • 🍬 %s • first to buy it gets it", rarity.Name, Util.Short(price)),
			Color = rarity.Color,
			Sound = "LegendaryBelt",
			Kind = "Belt",
		})
	end
	return item
end

-- Spawns on schedule and removes creatures that reached the end.
function BeltManager:Tick()
	local now = os.clock()
	for _, item in pairs(items) do
		if not GameMath.BeltDistance(item.SpawnedAt, now) then
			removeItem(item)
		end
	end
	if now >= nextSpawnAt then
		nextSpawnAt = now + Config.Belt.SpawnInterval
		self:Spawn()
	end
end

function BeltManager:Init(services)
	S = services
	local map = S.MapBuilder:GetMap()
	local folder = Instance.new("Folder")
	folder.Name = "BeltCreatures"
	folder.Parent = map or Workspace
	beltFolder = folder
end

function BeltManager:Start()
	task.spawn(function()
		while true do
			task.wait(0.25)
			local ok, err = pcall(self.Tick, self)
			if not ok then
				warn("[SAS] BeltManager (Server/BeltManager.luau): Tick failed: " .. tostring(err))
			end
		end
	end)
end

return BeltManager
