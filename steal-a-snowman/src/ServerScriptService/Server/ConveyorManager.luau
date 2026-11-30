--[[
	ConveyorManager  (ModuleScript)
	Location: ServerScriptService > Server > ConveyorManager

	The conveyor belt through the middle of the map. Every
	Config.Belt.SpawnInterval seconds a random creature (GameMath.RollBelt,
	rarer = rarer + pricier, night = luckier) rides from the Present Factory
	to the Snow Chute. Players buy one with the prompt on it (or the big
	"BUY" phone button = BuyBelt remote). The server checks everything:
	the item still exists, distance, buy cooldown, free slot, cash.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local Server = script.Parent
local RemoteGuard = require(Server:WaitForChild("RemoteGuard", 20))
local CreatureBuilder = require(Server:WaitForChild("CreatureBuilder", 20))

local ConveyorManager = {}

local S
local beltFolder: Folder? = nil
local items: { [number]: any } = {} -- [uid] = { Uid, Id, Mut, Price, SpawnedAt, Model, Sold }
local nextUid = 1
local nextBuy: { [Player]: number } = {}
local rng = Random.new()

ConveyorManager.Clock = function(): number
	return os.clock()
end
ConveyorManager.Items = items

local BELT_Y = 1.25

local function itemCFrame(item): CFrame
	local x = GameMath.BeltX(ConveyorManager.Clock() - item.SpawnedAt)
	return CFrame.new(x, BELT_Y, 0) * CFrame.Angles(0, math.rad(-90), 0) -- face the way it travels (+X)
end

function ConveyorManager:ItemPosition(item): Vector3
	return itemCFrame(item).Position
end

local function priceTag(model: Model, item)
	local root = model.PrimaryPart
	if not root then
		return
	end
	local gui = Instance.new("BillboardGui")
	gui.Name = "PriceTag"
	gui.Size = UDim2.fromScale(7, 2.6)
	gui.StudsOffset = Vector3.new(0, 5.5, 0)
	gui.MaxDistance = 90
	gui.LightInfluence = 0
	local label = Instance.new("TextLabel")
	label.Size = UDim2.fromScale(1, 1)
	label.BackgroundTransparency = 1
	label.TextScaled = true
	label.Font = Config.UI.Font
	local def = GameMath.Creature(item.Id)
	local rarity = def and GameMath.Rarity(def.Rarity)
	label.TextColor3 = rarity and rarity.Color or Color3.new(1, 1, 1)
	label.TextStrokeTransparency = 0.1
	label.Text = string.format("%s\n%s  $%s  (+$%s/s)", GameMath.DisplayName(item.Id, item.Mut), def and def.Rarity or "", Util.FormatCash(item.Price), Util.FormatCash(GameMath.CreatureIncome(item)))
	label.Parent = gui
	gui.Parent = root
end

-- Spawns one creature at the start of the belt. Returns the item.
function ConveyorManager:Spawn(creatureId: string?, mutId: string?)
	local night = S.Night ~= nil and S.Night:IsNight()
	local id, mut = creatureId, mutId
	if not id then
		id, mut = GameMath.RollBelt(rng, night)
	end
	local item = {
		Uid = nextUid,
		Id = id,
		Mut = mut,
		Price = GameMath.BeltPrice(id :: string, mut),
		SpawnedAt = self.Clock(),
		Sold = false,
	}
	nextUid += 1
	local m = CreatureBuilder.Build(id :: string, mut)
	m.Name = "Belt" .. item.Uid
	m:SetAttribute("BeltUid", item.Uid)
	m:SetAttribute("Price", item.Price)
	m:PivotTo(itemCFrame(item))
	priceTag(m, item)
	local root = m.PrimaryPart
	if root then
		local prompt = Instance.new("ProximityPrompt")
		prompt.Name = "BuyPrompt"
		prompt.ActionText = "Buy $" .. Util.FormatCash(item.Price)
		prompt.ObjectText = GameMath.DisplayName(id :: string, mut)
		prompt.HoldDuration = 0
		prompt.MaxActivationDistance = Config.Belt.BuyRange - 2
		prompt.RequiresLineOfSight = false
		prompt.KeyboardKeyCode = Enum.KeyCode.E
		prompt.Parent = root
		RemoteGuard.Prompt(prompt, "PromptBuy", function(player)
			self:TryBuy(player, item.Uid)
		end)
	end
	m.Parent = beltFolder
	item.Model = m
	items[item.Uid] = item
	-- Rare spawn hype.
	local def = GameMath.Creature(id)
	if def and (GameMath.Rarity(def.Rarity).Order >= 5 or GameMath.MutationMult(mut) >= Config.MutationAnnounceMult) then
		S.NotifyAll("A " .. GameMath.DisplayName(id :: string, mut) .. " is on the belt!", "event", "MutationFanfare")
	end
	return item
end

local function removeItem(item)
	items[item.Uid] = nil
	if item.Model then
		item.Model:Destroy()
		item.Model = nil
	end
end

-- Returns ok, reason.
function ConveyorManager:TryBuy(player: Player, uid: number): (boolean, string?)
	local item = items[uid]
	if not item or item.Sold then
		return false, "Already gone"
	end
	local data = S.DataManager:Get(player)
	if not data or not S.BaseManager:GetBaseIndex(player) then
		return false, "Loading"
	end
	local now = self.Clock()
	if (nextBuy[player] or 0) > now then
		return false, "Too fast"
	end
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
	if not root then
		return false, "No character"
	end
	local dist = Util.FlatDistance(root.Position, self:ItemPosition(item))
	if dist > Config.Belt.BuyRange then
		S.Notify(player, "Get closer to the belt!", "error", "Error")
		return false, "Too far"
	end
	if S.BaseManager:FreeSlots(player) < 1 then
		S.Notify(player, "Base full! Sell one or buy a slot", "error", "Error")
		return false, "Full"
	end
	if not S.BaseManager:SpendCash(player, item.Price) then
		S.Notify(player, "Need $" .. Util.FormatCash(item.Price), "error", "Error")
		return false, "Cash"
	end
	item.Sold = true
	nextBuy[player] = now + Config.Belt.BuyCooldown
	removeItem(item)
	local slot = S.BaseManager:AddCreature(player, { Id = item.Id, Mut = item.Mut })
	if not slot then
		-- Should never happen (free slot checked above): refund.
		S.BaseManager:AddCash(player, item.Price)
		return false, "No slot"
	end
	S.Notify(player, "Bought " .. GameMath.DisplayName(item.Id, item.Mut) .. "! +$" .. Util.FormatCash(GameMath.CreatureIncome(item)) .. "/s", "success", "Purchase")
	if GameMath.MutationMult(item.Mut) >= Config.MutationAnnounceMult then
		S.Callout(nil, "Mutation", { string.upper(item.Mut or ""), string.upper(GameMath.Creature(item.Id).Name) }, { By = player.DisplayName })
	end
	S.BaseManager:PushProfile(player)
	return true, nil
end

local function onBuyBelt(player: Player, uid: any)
	if not RemoteGuard.Int(uid, 1, 2 ^ 31) then
		return
	end
	ConveyorManager:TryBuy(player, uid)
end

function ConveyorManager:Step()
	local now = self.Clock()
	for _, item in pairs(items) do
		if now - item.SpawnedAt >= Config.Belt.TravelSeconds then
			removeItem(item)
		elseif item.Model then
			item.Model:PivotTo(itemCFrame(item))
		end
	end
end

function ConveyorManager:Count(): number
	local n = 0
	for _ in pairs(items) do
		n += 1
	end
	return n
end

function ConveyorManager:Init(services, map: Model)
	S = services
	local f = Instance.new("Folder")
	f.Name = "BeltCreatures"
	f.Parent = map
	beltFolder = f
	RemoteGuard.On("BuyBelt", onBuyBelt)
end

function ConveyorManager:Start()
	S.Safe.Loop("ConveyorManager", "Server/ConveyorManager.luau", Config.Belt.SpawnInterval, function()
		if self:Count() < Config.Belt.MaxOnBelt then
			self:Spawn()
		end
	end)
	S.Safe.Loop("ConveyorManager", "Server/ConveyorManager.luau", Config.Belt.MoveStep, function()
		self:Step()
	end)
end

function ConveyorManager:PlayerRemoving(player: Player)
	nextBuy[player] = nil
end

return ConveyorManager
