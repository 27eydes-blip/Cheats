--[[
	TycoonManager  (ModuleScript)
	Location: ServerScriptService > Server > TycoonManager

	The toy factory side of the game. Server-authoritative:
	  * Candy Cash only ever changes here (AddCash / SpendCash).
	  * Machines produce cash into the plot's Collector pad on a timer.
	  * Stepping on the Collector moves that cash into your wallet.
	  * Buy buttons appear in order (Config.Tycoon.Items) and are touched to buy.
	  * Upgrades (Speed / Value / Capacity) are bought via the BuyUpgrade remote.

	Every machine model and button is moved into ServerStorage at startup.
	Buying clones the machine back into the plot; a new round deletes them.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Util = require(Shared:WaitForChild("Util"))
local GameMath = require(Shared:WaitForChild("GameMath"))

local RateLimiter = require(script.Parent:WaitForChild("RateLimiter"))
local RemoteGuard = require(script.Parent:WaitForChild("RemoteGuard"))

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
-- Ownership / upgrades queries
--------------------------------------------------------------------------
function TycoonManager:HasItem(player: Player, itemId: string): boolean
	local state = states[player]
	return state ~= nil and state.Owned[itemId] == true
end

function TycoonManager:GetUpgradeLevel(player: Player, upgradeId: string): number
	local state = states[player]
	if state then
		return state.Upgrades[upgradeId] or 0
	end
	return 0
end

function TycoonManager:GetUnitCap(player: Player): number
	local cap = GameMath.UnitCap(self:GetUpgradeLevel(player, "Capacity"))
	return math.min(cap, Config.Units.PerPlayerHardCap)
end

local function requirementsMet(state, item): boolean
	return GameMath.RequirementsMet(state.Owned, item)
end

--------------------------------------------------------------------------
-- Plot visuals
--------------------------------------------------------------------------
local function plotStorage(plot): Folder
	return storageFolder:FindFirstChild("Plot" .. plot.Index) :: Folder
end

local function updateCollectorGui(plot, stored: number)
	local collector = plot.Model:FindFirstChild("Collector", true)
	local label = collector and collector:FindFirstChild("Amount", true)
	if label and label:IsA("TextLabel") then
		label.Text = "🎁 " .. Util.FormatNumber(stored)
	end
end

-- Shows the buttons the owner can buy next and hides the rest.
function TycoonManager:RefreshButtons(plot)
	local buttonsFolder = plot.Model:FindFirstChild("Buttons")
	local store = plotStorage(plot)
	if not buttonsFolder or not store then
		return
	end
	local owner = plot.Owner
	local state = owner and states[owner]
	local playing = S.RoundManager:IsPlaying()

	for _, item in ipairs(Config.Tycoon.Items) do
		local name = "Button_" .. item.Id
		local show = state ~= nil and playing and not state.Owned[item.Id] and requirementsMet(state, item)
		local existing = buttonsFolder:FindFirstChild(name)
		if show and not existing then
			local template = store.Buttons:FindFirstChild(name)
			if template then
				local button = template:Clone()
				local pad = button:FindFirstChild("Pad", true)
				if pad and pad:IsA("BasePart") then
					pad:SetAttribute("ItemId", item.Id)
					pad:SetAttribute("Cost", item.Cost)
					local costLabel = pad:FindFirstChild("CostLabel", true)
					if costLabel and costLabel:IsA("TextLabel") then
						costLabel.Text = "🍬 " .. Util.FormatNumber(item.Cost)
					end
					local debounce = {}
					pad.Touched:Connect(function(hit)
						local character = hit.Parent
						if not character then
							return -- part being destroyed
						end
						local player = Players:GetPlayerFromCharacter(character)
						if not player or player ~= plot.Owner then
							return
						end
						local humanoid = character:FindFirstChildOfClass("Humanoid")
						if not humanoid or humanoid.Health <= 0 then
							return
						end
						local root = character:FindFirstChild("HumanoidRootPart")
						if not root or not root:IsA("BasePart") or (root.Position - pad.Position).Magnitude > 10 then
							return -- faked touch from far away
						end
						local now = os.clock()
						if debounce[player] and now - debounce[player] < 1 then
							return
						end
						debounce[player] = now
						self:TryBuyItem(player, item.Id)
					end)
				end
				button.Parent = buttonsFolder
			end
		elseif not show and existing then
			existing:Destroy()
		end
	end
end

-- Removes every bought machine and resets the collector (new round / owner left).
function TycoonManager:ResetPlot(plot)
	local itemsFolder = plot.Model:FindFirstChild("Items")
	if itemsFolder then
		itemsFolder:ClearAllChildren()
	end
	local buttonsFolder = plot.Model:FindFirstChild("Buttons")
	if buttonsFolder then
		buttonsFolder:ClearAllChildren()
	end
	updateCollectorGui(plot, 0)
end

--------------------------------------------------------------------------
-- Buying machines
--------------------------------------------------------------------------
function TycoonManager:TryBuyItem(player: Player, itemId: string): boolean
	local state = states[player]
	local plot = S.PlotManager:GetPlot(player)
	local item = Config.GetItem(itemId)
	if not state or not plot or not item then
		return false
	end
	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "Wait for the round to start. ❄", "error", "Error")
		return false
	end
	if state.Owned[itemId] or not requirementsMet(state, item) then
		return false
	end
	if not self:SpendCash(player, item.Cost) then
		S.Notify(player, "Not enough Candy Cash!", "You need 🍬 " .. Util.FormatNumber(item.Cost) .. ". Collect from your pad!", "error", "Error")
		return false
	end

	state.Owned[itemId] = true
	player:SetAttribute("Item_" .. itemId, true)

	local store = plotStorage(plot)
	local template = store and store.Items:FindFirstChild(itemId)
	local position = plot.PlayerSpawnCFrame.Position
	if template then
		local clone = template:Clone()
		clone.Parent = plot.Model:FindFirstChild("Items")
		position = clone:GetPivot().Position
		local ok, cf = pcall(function()
			return clone:GetBoundingBox()
		end)
		if ok then
			position = cf.Position
		end
	end

	self:RefreshButtons(plot)
	S.Effect("Confetti", { Position = position, Color = plot.Color })
	S.Notify(player, "Ho Ho Ho!", item.Name .. " built! 🎁", "success", "PurchaseDing")
	if S.QuestManager then
		S.QuestManager:Progress(player, "BuildMachines", 1)
	end
	return true
end

--------------------------------------------------------------------------
-- Upgrades
--------------------------------------------------------------------------
local function onBuyUpgrade(player: Player, upgradeId: any)
	if not upgradeLimiter:Allow(player) then
		return
	end
	if not RemoteGuard.String(upgradeId, 32) then
		return
	end
	local upgrade = Config.GetUpgrade(upgradeId)
	local state = states[player]
	if not upgrade or not state or not S.PlotManager:GetPlot(player) then
		return -- unknown id, or no workshop (spectators can't upgrade)
	end
	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "Upgrades open when the round starts.", "error", "Error")
		return
	end
	if not state.Owned.UpgradeStation then
		S.Notify(player, "Locked!", "Build the Upgrade Station first. 🔧", "error", "Error")
		return
	end
	local level = state.Upgrades[upgradeId] or 0
	if level >= upgrade.MaxLevel then
		S.Notify(player, "Maxed out!", upgrade.Name .. " is already max level. ⭐", "info")
		return
	end
	local cost = GameMath.UpgradeCost(upgrade, level)
	if not TycoonManager:SpendCash(player, cost) then
		S.Notify(player, "Not enough Candy Cash!", "You need 🍬 " .. Util.FormatNumber(cost) .. ".", "error", "Error")
		return
	end
	state.Upgrades[upgradeId] = level + 1
	player:SetAttribute("Upg_" .. upgradeId, level + 1)
	if upgradeId == "Capacity" then
		player:SetAttribute("UnitCap", TycoonManager:GetUnitCap(player))
	end
	local plot = S.PlotManager:GetPlot(player)
	if plot then
		local station = plot.Model.Items:FindFirstChild("UpgradeStation")
		local pos = (station and station:GetPivot().Position) or plot.PlayerSpawnCFrame.Position
		S.Effect("Confetti", { Position = pos + Vector3.new(0, 4, 0), Color = plot.Color })
	end
	S.Notify(player, "Ho Ho Ho!", upgrade.Name .. " is now level " .. (level + 1) .. "! ✨", "success", "PurchaseDing")
	if S.QuestManager then
		S.QuestManager:Progress(player, "BuyUpgrades", 1)
	end
end

--------------------------------------------------------------------------
-- Rounds and players
--------------------------------------------------------------------------
local function freshState()
	return {
		Cash = 0,
		Owned = {},
		Upgrades = { Speed = 0, Value = 0, Capacity = 0 },
		Stored = 0,
		Accumulator = 0,
		LastCollect = 0,
	}
end

local function syncAll(player: Player, state)
	syncCash(player, state)
	for _, item in ipairs(Config.Tycoon.Items) do
		player:SetAttribute("Item_" .. item.Id, state.Owned[item.Id] == true)
	end
	for _, upgrade in ipairs(Config.Upgrades) do
		player:SetAttribute("Upg_" .. upgrade.Id, state.Upgrades[upgrade.Id] or 0)
	end
	player:SetAttribute("UnitCap", TycoonManager:GetUnitCap(player))
	local data = S.DataManager:Get(player)
	local rebirths = (data and data.Rebirths) or 0
	player:SetAttribute("RebirthCost", GameMath.RebirthCost(rebirths))
	player:SetAttribute("IncomeMultiplier", GameMath.RebirthMultiplier(rebirths))
end

--------------------------------------------------------------------------
-- Rebirth: reset this tycoon for a permanent income multiplier
--------------------------------------------------------------------------
local function onRebirth(player: Player)
	if not rebirthLimiter:Allow(player) then
		return
	end
	local state = states[player]
	local plot = S.PlotManager:GetPlot(player)
	local data = S.DataManager:Get(player)
	if not state or not plot or not data then
		return
	end
	if not S.RoundManager:IsPlaying() then
		S.Notify(player, "Not yet!", "You can rebirth during a round. 🌟", "error", "Error")
		return
	end
	local rules = Config.Rebirth
	if not state.Owned[rules.RequiresItem] then
		local item = Config.GetItem(rules.RequiresItem)
		S.Notify(player, "Locked!", "Build the " .. ((item and item.Name) or rules.RequiresItem) .. " first. 🔒", "error", "Error")
		return
	end
	local rebirths = data.Rebirths or 0
	if rebirths >= rules.MaxRebirths then
		S.Notify(player, "Max rebirth!", "You've reached the highest rebirth. ⭐", "info")
		return
	end
	local cost = GameMath.RebirthCost(rebirths)
	if state.Cash < cost then
		S.Notify(player, "Not enough Candy Cash!", "Rebirth needs 🍬 " .. Util.FormatNumber(cost) .. ".", "error", "Error")
		return
	end

	-- Reset this round's tycoon (machines, upgrades, cash). Units on the field stay.
	data.Rebirths = rebirths + 1
	local fresh = freshState()
	fresh.Cash = Config.Tycoon.StartingCash
	fresh.Stored = Config.Tycoon.CollectorStartAmount
	fresh.StartedRound = state.StartedRound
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
end

-- Fresh tycoon + starting cash (+ the player's Stocking) for a new round.
function TycoonManager:StartRoundFor(player: Player)
	local plot = S.PlotManager:GetPlot(player)
	if not plot then
		return
	end
	-- Once per round: BeginRound calls this right after AssignPlot (whose
	-- OnPlotAssigned already started the round for a player who just got a
	-- plot). A 2nd call would wipe the stocking + Gift Bank cash just paid out.
	local round = Remotes.GameState():GetAttribute("Round")
	local current = states[player]
	if current and round ~= nil and current.StartedRound == round then
		return
	end
	local state = freshState()
	state.StartedRound = round
	states[player] = state
	self:ResetPlot(plot)

	local stocking = S.DataManager:TakeStocking(player)
	-- Bought Candy Cash drips in (capped per round: no pay-to-win armies).
	local bank = 0
	if S.MonetizationManager then
		bank = S.MonetizationManager:TakeBankForRound(player)
	end
	if GameMath.IsFinite(bank) and bank > 0 then
		stocking += math.floor(bank)
	end
	state.Cash = Config.Tycoon.StartingCash + stocking
	-- Debug mode: free Candy Cash for fast testing.
	local debugCash = 0
	if Config.Debug and GameMath.IsFinite(Config.DebugCash) and Config.DebugCash > 0 then
		debugCash = math.floor(Config.DebugCash)
		state.Cash += debugCash
	end
	-- Instant cash: the collector starts pre-filled so the first step pays out.
	state.Stored = Config.Tycoon.CollectorStartAmount
	updateCollectorGui(plot, state.Stored)
	syncAll(player, state)
	self:RefreshButtons(plot)

	if stocking > 0 then
		S.Notify(player, "Jingle Cash!", "🧦 Your stocking had 🍬 " .. Util.FormatNumber(stocking) .. " in it!", "success", "CashCollect")
	end
	if debugCash > 0 then
		S.Notify(player, "Debug mode", "🛠 +🍬 " .. Util.FormatNumber(debugCash) .. " test cash (Config.Debug is on).", "info")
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
	player:SetAttribute("CollectCount", (player:GetAttribute("CollectCount") or 0) + 1)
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
	local humanoid = character:FindFirstChildOfClass("Humanoid")
	if not humanoid or humanoid.Health <= 0 then
		return false -- only the owner's LIVING character collects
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
			local character = hit.Parent
			if not character then
				return -- part being destroyed
			end
			local player = Players:GetPlayerFromCharacter(character)
			if not player or player ~= plot.Owner then
				return
			end
			local humanoid = character:FindFirstChildOfClass("Humanoid")
			if not humanoid or humanoid.Health <= 0 then
				return
			end
			-- Exploiters can fire Touched for their own parts from anywhere
			-- (firetouchinterest): the root must really be near the pad.
			local root = character:FindFirstChild("HumanoidRootPart")
			local reach = math.max(collector.Size.X, collector.Size.Z) / 2 + 6
			if not root or not root:IsA("BasePart") or (root.Position - collector.Position).Magnitude > reach then
				return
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
			local interval = GameMath.TickInterval(state.Upgrades.Speed or 0)
			local data = S.DataManager:Get(player)
			local rebirths = (data and data.Rebirths) or 0
			local doubleCash = player:GetAttribute("Pass_DoubleCash") == true
			state.Accumulator = math.min(state.Accumulator + dt, interval * 4) -- no huge catch-up after a lag spike
			local produced = false
			while state.Accumulator >= interval do
				state.Accumulator -= interval
				state.Stored += GameMath.IncomePerTick(state.Owned, state.Upgrades.Value or 0, rebirths, doubleCash)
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
	RemoteGuard.On("BuyUpgrade", onBuyUpgrade)
	RemoteGuard.On("Rebirth", onRebirth)

	task.spawn(function()
		local last = os.clock()
		while true do
			task.wait(0.25)
			local now = os.clock()
			productionStep(now - last)
			last = now
		end
	end)

	-- Profiles load after PlayerAdded: refresh RebirthCost / IncomeMultiplier
	-- (they were synced with 0 rebirths before the save arrived).
	S.DataManager.ProfileLoaded:Connect(function(player)
		local state = states[player]
		if state and player.Parent then
			syncAll(player, state)
		end
	end)

	-- Upgrade Station prompts open the Upgrades menu on the client.
	-- (Prompts are inside cloned machines, so listen for any prompt.)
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
