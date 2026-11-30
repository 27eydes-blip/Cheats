--[[
	TycoonManager  (ModuleScript)
	Location: ServerScriptService > Server > TycoonManager

	The toy factory side of the game. Server-authoritative:
	  * Candy Cash only ever changes here (AddCash / SpendCash).
	  * 20 items per plot (Config.Tycoon.Items), each with levels 1..3.
	    Level 1 is bought on the item's button; the same button (or the
	    🔧 Workshop panel, BuyUpgrade remote) buys levels 2 and 3.
	  * Every purchase is validated here: round running, plot owned, unlock
	    order (GameMath.NextLevel), cash, and a per-player cooldown.
	  * Item models are built on demand by ItemBuilder (bigger and more
	    decorated per level) and swapped when upgraded.
	  * Income items fill the plot's Collector pad on a timer; stepping on
	    the Collector moves that cash into your wallet.
	  * The plot's Workshop Level (from the total of item levels) unlocks
	    extra decorations on the house.

	Hand-built maps: buttons / items found in a plot at startup are moved to
	ServerStorage and used instead of the generated ones.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Safe = require(Shared:WaitForChild("Safe", 20))
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter", 20))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard", 20))
local ItemBuilder = require(script.Parent:WaitForChild("ItemBuilder", 20))

local TycoonManager = {}

local S
local states: { [Player]: any } = {}
local storageFolder: Folder
local upgradeLimiter = RateLimiter.new(Config.RateLimits.BuyUpgrade[1], Config.RateLimits.BuyUpgrade[2])
local rebirthLimiter = RateLimiter.new(Config.RateLimits.Rebirth[1], Config.RateLimits.Rebirth[2])

--------------------------------------------------------------------------
-- Cash (the ONLY place cash changes)
--------------------------------------------------------------------------
local function syncCash(player: Player, state)
	player:SetAttribute("Cash", state.Cash)
	S.DataManager:SetStat(player, "Candy", state.Cash)
end

function TycoonManager:GetCash(player: Player): number
	local state = states[player]
	if state then
		return state.Cash
	end
	return 0
end

function TycoonManager:AddCash(player: Player, amount: number)
	local state = states[player]
	if not state or type(amount) ~= "number" or amount ~= amount or amount <= 0 or amount == math.huge then
		return
	end
	state.Cash += math.floor(amount)
	syncCash(player, state)
end

-- Returns true and removes the cash if the player can afford it.
function TycoonManager:SpendCash(player: Player, amount: number): boolean
	local state = states[player]
	if not state then
		return false
	end
	local ok, newCash = GameMath.Spend(state.Cash, amount)
	if not ok then
		return false
	end
	state.Cash = newCash
	syncCash(player, state)
	return true
end

--------------------------------------------------------------------------
-- Queries (used by UnitManager, RoundManager, the UI attributes)
--------------------------------------------------------------------------
function TycoonManager:GetLevel(player: Player, itemId: string): number
	local state = states[player]
	return (state and state.Levels[itemId]) or 0
end

function TycoonManager:HasItem(player: Player, itemId: string): boolean
	return self:GetLevel(player, itemId) >= 1
end

function TycoonManager:GetLevels(player: Player): { [string]: number }
	local state = states[player]
	return (state and state.Levels) or {}
end

-- Capped item buffs (GameMath.ItemBuffs) for this player.
function TycoonManager:GetBuffs(player: Player)
	return GameMath.ItemBuffs(self:GetLevels(player))
end

function TycoonManager:GetUnitCap(player: Player): number
	return GameMath.UnitCap(self:GetLevels(player))
end

--------------------------------------------------------------------------
-- Plot visuals
--------------------------------------------------------------------------
local function plotStorage(plot): Folder?
	return storageFolder and storageFolder:FindFirstChild("Plot" .. plot.Index) :: Folder?
end

-- Ground-level centre of the plot (items and buttons are placed from it).
local function plotCFrame(plot): CFrame
	return plot.BaseCFrame * CFrame.new(0, 0.4, 0)
end

local function updateCollectorGui(plot, stored: number)
	local collector = plot.Model:FindFirstChild("Collector", true)
	local label = collector and collector:FindFirstChild("Amount", true)
	if label and label:IsA("TextLabel") then
		label.Text = "🎁 " .. Util.FormatNumber(stored)
	end
end

-- Shows the house decorations up to `level` (wreaths, windows, chimney, roof, star).
local function updateWorkshopLook(plot, level: number)
	local workshop = plot.Model:FindFirstChild("Workshop")
	if workshop then
		for _, group in ipairs(workshop:GetChildren()) do
			local needed = group:GetAttribute("WorkshopLevel")
			if needed then
				local show = level >= needed
				for _, d in ipairs(group:GetDescendants()) do
					if d:IsA("BasePart") then
						d.Transparency = show and (d:GetAttribute("ShowTransparency") or 0) or 1
					elseif d:IsA("ParticleEmitter") or d:IsA("Light") then
						d.Enabled = show
					end
				end
			end
		end
	end
	local sign = plot.Model:FindFirstChild("Sign", true)
	local label = sign and sign:FindFirstChild("WorkshopLevelLabel", true)
	if label and label:IsA("TextLabel") then
		label.Text = plot.Owner and ("⭐ Workshop Lv " .. level .. " ⭐") or ""
	end
end

-- Builds (or swaps) the model for an item at its current level.
local function placeItem(plot, itemId: string, level: number)
	local itemsFolder = plot.Model:FindFirstChild("Items")
	if not itemsFolder then
		return nil
	end
	local old = itemsFolder:FindFirstChild(itemId)
	if old then
		old:Destroy()
	end
	if level <= 0 then
		return nil
	end
	local store = plotStorage(plot)
	local handBuilt = store and store:FindFirstChild("Items") and (store :: any).Items:FindFirstChild(itemId)
	local model
	if handBuilt then
		model = handBuilt:Clone()
		model:SetAttribute("Level", level)
	else
		local ok, built = pcall(ItemBuilder.Build, itemId, level, plotCFrame(plot), plot.Color)
		if not ok then
			Safe.Log("TycoonManager", "Server/TycoonManager.luau", "could not build " .. itemId .. ": " .. tostring(built))
			return nil
		end
		model = built
	end
	model.Parent = itemsFolder
	return model
end

-- Shows a button for every item whose next level can be bought (the next
-- item in the unlock order, and upgrades for built items); hides the rest.
function TycoonManager:RefreshButtons(plot)
	local buttonsFolder = plot.Model:FindFirstChild("Buttons")
	if not buttonsFolder then
		return
	end
	local owner = plot.Owner
	local state = owner and states[owner]
	local playing = S.RoundManager:IsPlaying()
	local store = plotStorage(plot)

	for _, item in ipairs(Config.Tycoon.Items) do
		local name = "Button_" .. item.Id
		local ok, nextLevel = false, 1
		if state and playing then
			ok, nextLevel = GameMath.NextLevel(state.Levels, item.Id)
		end
		local existing = buttonsFolder:FindFirstChild(name)
		if ok and not existing then
			local template = store and store:FindFirstChild("Buttons") and (store :: any).Buttons:FindFirstChild(name)
			local button = (template and template:Clone()) or ItemBuilder.BuildButton(item.Id, plotCFrame(plot))
			local pad = button:FindFirstChild("Pad", true)
			if pad and pad:IsA("BasePart") then
				pad:SetAttribute("ItemId", item.Id)
				local debounce = {}
				pad.Touched:Connect(function(hit)
					local player = Players:GetPlayerFromCharacter(hit.Parent)
					if not player or player ~= plot.Owner then
						return
					end
					local humanoid = hit.Parent:FindFirstChildOfClass("Humanoid")
					if not humanoid or humanoid.Health <= 0 then
						return
					end
					local root = hit.Parent:FindFirstChild("HumanoidRootPart")
					if not root or (root.Position - pad.Position).Magnitude > 10 then
						return -- faked touch from far away
					end
					local now = os.clock()
					if debounce[player] and now - debounce[player] < 1 then
						return
					end
					debounce[player] = now
					self:TryBuyLevel(player, item.Id)
				end)
			end
			button.Parent = buttonsFolder
			existing = button
		elseif not ok and existing then
			existing:Destroy()
			existing = nil
		end
		-- Price + label for the level this button buys.
		if existing then
			local pad = existing:FindFirstChild("Pad", true)
			if pad and pad:IsA("BasePart") then
				local cost = GameMath.ItemCost(item, nextLevel)
				pad:SetAttribute("Cost", cost)
				pad:SetAttribute("Level", nextLevel)
				local costLabel = pad:FindFirstChild("CostLabel", true)
				if costLabel and costLabel:IsA("TextLabel") then
					if nextLevel == 1 then
						costLabel.Text = "🍬 " .. Util.FormatNumber(cost)
					else
						costLabel.Text = "⬆ Lv" .. nextLevel .. "  🍬 " .. Util.FormatNumber(cost)
					end
				end
			end
		end
	end
end

-- Removes every built item and button, resets the house and the collector
-- (new round, owner left, rebirth).
function TycoonManager:ResetPlot(plot)
	local itemsFolder = plot.Model:FindFirstChild("Items")
	if itemsFolder then
		itemsFolder:ClearAllChildren()
	end
	local buttonsFolder = plot.Model:FindFirstChild("Buttons")
	if buttonsFolder then
		buttonsFolder:ClearAllChildren()
	end
	updateWorkshopLook(plot, 1)
	updateCollectorGui(plot, 0)
end

--------------------------------------------------------------------------
-- Buying and upgrading items
--------------------------------------------------------------------------
local function syncItem(player: Player, state, itemId: string)
	local level = state.Levels[itemId] or 0
	player:SetAttribute("Item_" .. itemId, level >= 1)
	player:SetAttribute("ItemLv_" .. itemId, level)
end

-- Derived numbers the UI shows (unit cap, workshop level, income, buffs).
local function syncDerived(player: Player, state)
	local levels = state.Levels
	player:SetAttribute("UnitCap", GameMath.UnitCap(levels))
	local workshopLevel = GameMath.WorkshopLevel(levels)
	player:SetAttribute("WorkshopLevel", workshopLevel)
	local saved = S.DataManager:Get(player)
	if saved then
		saved.BestWorkshopLevel = math.max(saved.BestWorkshopLevel or 1, workshopLevel)
	end
	player:SetAttribute("TotalItemLevels", GameMath.TotalLevels(levels))
	local data = S.DataManager:Get(player)
	local rebirths = (data and data.Rebirths) or 0
	player:SetAttribute("IncomePerTick", GameMath.IncomePerTick(levels, rebirths, player:GetAttribute("Pass_DoubleCash") == true))
	for key, value in pairs(GameMath.ItemBuffs(levels)) do
		player:SetAttribute("Buff_" .. key, value)
	end
end

-- Buys the next level of an item. Returns true on success.
function TycoonManager:TryBuyLevel(player: Player, itemId: string): boolean
	local state = states[player]
	local plot = S.PlotManager:GetPlot(player)
	local item = Config.GetItem(itemId)
	if not state or not plot or not item or plot.Owner ~= player then
		return false
	end
	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "Wait for the round to start. ❄", "error", "Error")
		return false
	end
	local now = os.clock()
	if now - (state.LastPurchase or 0) < Config.Tycoon.PurchaseCooldown then
		return false -- cooldown (double taps, button spam)
	end
	local ok, nextLevel, reason = GameMath.NextLevel(state.Levels, itemId)
	if not ok then
		if reason == "maxed" then
			S.Notify(player, "Maxed out!", item.Name .. " is already level " .. Config.Tycoon.MaxLevel .. ". ⭐", "info")
		elseif reason == "locked" then
			local previous = Config.GetItem(item.Requires[1])
			S.Notify(player, "Locked!", "Build the " .. ((previous and previous.Name) or "previous item") .. " first. 🔒", "error", "Error")
		end
		return false
	end
	local cost = GameMath.ItemCost(item, nextLevel)
	if not self:SpendCash(player, cost) then
		S.Notify(player, "Not enough Candy Cash!", "You need 🍬 " .. Util.FormatNumber(cost) .. ". Collect from your pad!", "error", "Error")
		return false
	end

	state.LastPurchase = now
	state.Levels[itemId] = nextLevel
	syncItem(player, state, itemId)
	syncDerived(player, state)

	local model = placeItem(plot, itemId, nextLevel)
	local position = ItemBuilder.SlotCFrame(plotCFrame(plot), itemId).Position
	if model then
		local okBox, cf = pcall(function()
			return model:GetBoundingBox()
		end)
		if okBox then
			position = cf.Position
		end
	end
	updateWorkshopLook(plot, GameMath.WorkshopLevel(state.Levels))
	self:RefreshButtons(plot)
	S.Effect("Confetti", { Position = position, Color = plot.Color })

	if nextLevel == 1 then
		S.Notify(player, "Ho Ho Ho!", item.Name .. " built! " .. item.Icon, "success", "PurchaseDing")
		if S.QuestManager then
			S.QuestManager:Progress(player, "BuildMachines", 1)
		end
		-- Unit unlock flow: tell the player which new units they can recruit.
		for _, entry in ipairs(Config.GetUnitList()) do
			if entry.Data.Requires == itemId then
				task.delay(1.2, function()
					if player.Parent then
						S.Notify(player, "🔓 New unit unlocked!", entry.Data.Icon .. " " .. entry.Data.DisplayName .. ": open ⚔ Army to recruit.", "event", "QuestComplete")
					end
				end)
			end
		end
	else
		S.Notify(player, "Upgraded!", item.Name .. " is now level " .. nextLevel .. "! " .. GameMath.ItemBenefit(item, nextLevel), "success", "PurchaseDing")
		if S.QuestManager then
			S.QuestManager:Progress(player, "BuyUpgrades", 1)
		end
	end
	return true
end

-- Old name, kept for anything that still calls it.
function TycoonManager:TryBuyItem(player: Player, itemId: string): boolean
	return self:TryBuyLevel(player, itemId)
end

-- Workshop panel: buy or upgrade an item without walking to its button.
local function onBuyUpgrade(player: Player, itemId: any)
	if not upgradeLimiter:Allow(player) then
		return
	end
	if type(itemId) ~= "string" or #itemId > 40 or not Config.GetItem(itemId) then
		return
	end
	TycoonManager:TryBuyLevel(player, itemId)
end

--------------------------------------------------------------------------
-- Rounds and players
--------------------------------------------------------------------------
local function freshState()
	return GameMath.NewTycoonState()
end

local function syncAll(player: Player, state)
	syncCash(player, state)
	for _, item in ipairs(Config.Tycoon.Items) do
		syncItem(player, state, item.Id)
	end
	syncDerived(player, state)
	local data = S.DataManager:Get(player)
	local rebirths = (data and data.Rebirths) or 0
	player:SetAttribute("RebirthCost", GameMath.RebirthCost(rebirths))
	player:SetAttribute("IncomeMultiplier", GameMath.RebirthMultiplier(rebirths))
end

--------------------------------------------------------------------------
-- Rebirth: reset this tycoon for a permanent income multiplier
--------------------------------------------------------------------------
function TycoonManager:TryRebirth(player: Player): boolean
	local state = states[player]
	local plot = S.PlotManager:GetPlot(player)
	local data = S.DataManager:Get(player)
	if not state or not plot or not data then
		return false
	end
	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "You can rebirth during a round. 🌟", "error", "Error")
		return false
	end
	local rules = Config.Rebirth
	if (state.Levels[rules.RequiresItem] or 0) < 1 then
		local item = Config.GetItem(rules.RequiresItem)
		S.Notify(player, "Locked!", "Build the " .. ((item and item.Name) or rules.RequiresItem) .. " first. 🔒", "error", "Error")
		return false
	end
	local rebirths = data.Rebirths or 0
	if rebirths >= rules.MaxRebirths then
		S.Notify(player, "Max rebirth!", "You've reached the highest rebirth. ⭐", "info")
		return false
	end
	local cost = GameMath.RebirthCost(rebirths)
	if state.Cash < cost then
		S.Notify(player, "Not enough Candy Cash!", "Rebirth needs 🍬 " .. Util.FormatNumber(cost) .. ".", "error", "Error")
		return false
	end

	-- Reset this round's tycoon: all 20 items + levels, the house, cash.
	-- Units on the field stay (their buffs were set when they spawned).
	data.Rebirths = rebirths + 1
	local fresh = freshState()
	fresh.Cash = Config.Tycoon.StartingCash
	fresh.Stored = Config.Tycoon.CollectorStartAmount
	states[player] = fresh
	TycoonManager:ResetPlot(plot)
	updateCollectorGui(plot, fresh.Stored)
	syncAll(player, fresh)
	TycoonManager:RefreshButtons(plot)
	S.DataManager:Sync(player)
	S.DataManager:AddXP(player, rules.XPReward)
	S.Effect("Rebirth", { Position = plot.PlayerSpawnCFrame.Position, Color = plot.Color })
	S.NotifyAll(
		"🌟 REBIRTH! 🌟",
		player.DisplayName .. " was reborn! Income x" .. string.format("%.1f", GameMath.RebirthMultiplier(data.Rebirths)) .. " forever!",
		"event",
		"Rebirth"
	)
	task.spawn(function()
		S.DataManager:Save(player)
	end)
	return true
end

local function onRebirth(player: Player)
	if rebirthLimiter:Allow(player) then
		TycoonManager:TryRebirth(player)
	end
end

-- Fresh tycoon + starting cash (+ the player's Stocking) for a new round.
function TycoonManager:StartRoundFor(player: Player)
	local plot = S.PlotManager:GetPlot(player)
	if not plot then
		return
	end
	local state = freshState()
	states[player] = state
	self:ResetPlot(plot)

	local stocking = S.DataManager:TakeStocking(player)
	-- Bought Candy Cash drips in (capped per round: no pay-to-win armies).
	local bank = 0
	if S.MonetizationManager then
		bank = S.MonetizationManager:TakeBankForRound(player)
	end
	stocking += bank
	state.Cash = Config.Tycoon.StartingCash + stocking
	if Config.IsDebug() then
		state.Cash += Config.Debug.FreeCash -- debug: free cash
	end
	-- Instant cash: the collector starts pre-filled so the first step pays out.
	state.Stored = Config.Tycoon.CollectorStartAmount
	updateCollectorGui(plot, state.Stored)
	syncAll(player, state)
	self:RefreshButtons(plot)

	if stocking > 0 then
		S.Notify(player, "Jingle Cash!", "🧦 Your stocking had 🍬 " .. Util.FormatNumber(stocking) .. " in it!", "success", "CashCollect")
	end
end

-- Called when the round ends: hide every button, freeze production.
function TycoonManager:EndRound()
	for _, entry in ipairs(S.PlotManager:OwnedPlots()) do
		self:RefreshButtons(entry.Plot)
	end
end

-- Called by PlotManager when a player gets a plot.
function TycoonManager:OnPlotAssigned(player: Player, plot)
	if not states[player] then
		states[player] = freshState()
	end
	self:ResetPlot(plot)
	if S.RoundManager:IsPlaying() then
		self:StartRoundFor(player)
	else
		syncAll(player, states[player])
	end
	self:HookPlot(plot)
end

-- Moves the collector's stored cash into the owner's wallet.
local function collect(player: Player, plot, collector: BasePart)
	local state = states[player]
	if not state then
		return
	end
	local now = os.clock()
	if now - state.LastCollect < Config.Tycoon.CollectDebounce then
		return
	end
	local amount = math.floor(state.Stored)
	if amount <= 0 then
		return
	end
	state.LastCollect = now
	state.Stored -= amount
	TycoonManager:AddCash(player, amount)
	player:SetAttribute("CollectCount", ((player:GetAttribute("CollectCount") :: number?) or 0) + 1)
	if S.QuestManager then
		S.QuestManager:Progress(player, "CollectCash", amount)
	end
	updateCollectorGui(plot, state.Stored)
	-- Toast at most every 3 seconds so standing on the pad isn't spammy.
	if now - (state.LastToast or 0) > 3 then
		state.LastToast = now
		S.Notify(player, "Jingle Cash!", "+🍬 " .. Util.FormatNumber(amount), "cash", "CashCollect")
	end
	S.Effect("Coins", { Position = collector.Position + Vector3.new(0, 2, 0) }, player)
end

-- True while the owner's character is standing on the collector pad
-- (Touched only fires when you step ON, so this keeps paying out).
local function isStandingOn(player: Player, collector: BasePart): boolean
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not root or not root:IsA("BasePart") then
		return false
	end
	local offset = collector.CFrame:PointToObjectSpace(root.Position)
	local half = collector.Size / 2
	return math.abs(offset.X) <= half.X + 0.5 and math.abs(offset.Z) <= half.Z + 0.5 and offset.Y > 0 and offset.Y < 7
end

-- Connects the collector pad (once per plot).
function TycoonManager:HookPlot(plot)
	if plot.Hooked then
		return
	end
	plot.Hooked = true
	local collector = plot.Model:FindFirstChild("Collector", true)
	if collector and collector:IsA("BasePart") then
		plot.CollectorPart = collector
		collector.Touched:Connect(function(hit)
			if not S.RoundManager:IsPlaying() then
				return
			end
			local player = Players:GetPlayerFromCharacter(hit.Parent)
			if not player or player ~= plot.Owner then
				return
			end
			local humanoid = hit.Parent:FindFirstChildOfClass("Humanoid")
			if not humanoid or humanoid.Health <= 0 then
				return
			end
			if not isStandingOn(player, collector) then
				return -- faked touch from far away
			end
			collect(player, plot, collector)
		end)
	end
end

-- Production loop: every machine adds cash to the collector.
local function productionStep(dt: number)
	if not S.RoundManager:IsPlaying() then
		return
	end
	for player, state in pairs(states) do
		local plot = S.PlotManager:GetPlot(player)
		if plot then
			local interval = Config.Tycoon.TickSeconds
			local data = S.DataManager:Get(player)
			local rebirths = (data and data.Rebirths) or 0
			local doubleCash = player:GetAttribute("Pass_DoubleCash") == true
			state.Accumulator = math.min(state.Accumulator + dt, interval * 4) -- no huge catch-up after a lag spike
			local produced = false
			while state.Accumulator >= interval do
				state.Accumulator -= interval
				state.Stored += GameMath.IncomePerTick(state.Levels, rebirths, doubleCash)
				produced = true
			end
			if produced then
				updateCollectorGui(plot, state.Stored)
				local collector = plot.CollectorPart
				if collector and isStandingOn(player, collector) then
					collect(player, plot, collector)
				end
			end
		end
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function TycoonManager:Init(services)
	S = services

	-- Move every plot's machines and buttons into ServerStorage templates.
	storageFolder = Instance.new("Folder")
	storageFolder.Name = "TycoonStorage"
	storageFolder.Parent = ServerStorage
	for _, plot in ipairs(S.PlotManager.Plots) do
		local folder = Instance.new("Folder")
		folder.Name = "Plot" .. plot.Index
		local items = Instance.new("Folder")
		items.Name = "Items"
		items.Parent = folder
		local buttons = Instance.new("Folder")
		buttons.Name = "Buttons"
		buttons.Parent = folder

		local itemsFolder = plot.Model:FindFirstChild("Items")
		if itemsFolder then
			for _, child in ipairs(itemsFolder:GetChildren()) do
				child.Parent = items
			end
		else
			itemsFolder = Instance.new("Folder")
			itemsFolder.Name = "Items"
			itemsFolder.Parent = plot.Model
		end
		local buttonsFolder = plot.Model:FindFirstChild("Buttons")
		if buttonsFolder then
			for _, child in ipairs(buttonsFolder:GetChildren()) do
				child.Parent = buttons
			end
		else
			buttonsFolder = Instance.new("Folder")
			buttonsFolder.Name = "Buttons"
			buttonsFolder.Parent = plot.Model
		end
		folder.Parent = storageFolder
		updateCollectorGui(plot, 0)
	end
end

function TycoonManager:Start()
	-- Profile arrived after the tycoon started (mid-round joiners):
	-- refresh rebirth numbers and pay out the stocking / gift bank now.
	S.DataManager.ProfileLoaded:Connect(function(player)
		local state = states[player]
		if not state then
			return
		end
		syncAll(player, state)
		if S.RoundManager:IsPlaying() and S.PlotManager:GetPlot(player) then
			local late = S.DataManager:TakeStocking(player)
			if S.MonetizationManager then
				late += S.MonetizationManager:TakeBankForRound(player)
			end
			if late > 0 then
				TycoonManager:AddCash(player, late)
				S.Notify(player, "Jingle Cash!", "🧦 Your stocking had 🍬 " .. Util.FormatNumber(late) .. " in it!", "success", "CashCollect")
			end
		end
	end)
	RemoteGuard.On("BuyUpgrade", onBuyUpgrade)
	RemoteGuard.On("Rebirth", onRebirth)

	local last = os.clock()
	Safe.Loop("TycoonManager.Production", "Server/TycoonManager.luau", 0.25, function()
		local now = os.clock()
		local dt = now - last
		last = now
		productionStep(dt)
	end)

	-- Barracks door prompt (and hand-built "UpgradePrompt"s) open panels.
	game:GetService("ProximityPromptService").PromptTriggered:Connect(function(prompt, player)
		local plot = S.PlotManager:GetPlot(player)
		if not plot or not prompt:IsDescendantOf(plot.Model) then
			if prompt.Name == "BarracksPrompt" or prompt.Name == "UpgradePrompt" then
				S.Notify(player, "Not your workshop!", "Head to your own plot. 🎄", "error", "Error")
			end
			return
		end
		if prompt.Name == "UpgradePrompt" then
			Remotes.Event("OpenPanel"):FireClient(player, "Upgrades")
		elseif prompt.Name == "BarracksPrompt" then
			Remotes.Event("OpenPanel"):FireClient(player, "Barracks")
		end
	end)
end

function TycoonManager:PlayerAdded(player: Player)
	if not states[player] then
		states[player] = freshState()
	end
	syncAll(player, states[player])
end

function TycoonManager:PlayerRemoving(player: Player)
	states[player] = nil
end

return TycoonManager
