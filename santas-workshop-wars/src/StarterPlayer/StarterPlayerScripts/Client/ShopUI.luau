--[[
	ShopUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > ShopUI

	One festive pop-up window that shows different panels:
		Barracks  - buy Naughty Elves, Snowman Brutes, Archers, Riders, Krampus
		Upgrades  - Elf Overtime / Shinier Toys / Bigger Barracks
		Shop      - cosmetics (Santa hats, scarves, elf shoes, trails) + Robux hooks
		Daily     - daily gift box
		Settings  - registered by SettingsUI

	The UI only SENDS REQUESTS. Prices and unlocks shown here are for display;
	the server checks everything again before anything is bought.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Theme = require(Shared:WaitForChild("Theme"))
local Util = require(Shared:WaitForChild("Util"))

local ShopUI = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors

local backdrop: TextButton
local window: Frame
local windowScale: UIScale
local titleLabel: TextLabel
local content: ScrollingFrame
local current: string? = nil
local cleanup: (() -> ())? = nil
local panels: { [string]: { Title: string, Build: (ScrollingFrame, any) -> (() -> ())? } } = {}
local openToken = 0

--------------------------------------------------------------------------
-- Window
--------------------------------------------------------------------------
function ShopUI:RegisterPanel(name: string, title: string, build)
	panels[name] = { Title = title, Build = build }
end

function ShopUI:IsOpen(name: string?): boolean
	if name then
		return window.Visible and current == name
	end
	return window.Visible
end

function ShopUI:Close()
	if cleanup then
		cleanup()
		cleanup = nil
	end
	current = nil
	openToken += 1
	local token = openToken
	Client.MusicController:Play("Whoosh")
	TweenService:Create(windowScale, TweenInfo.new(0.15, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Scale = 0.6 }):Play()
	task.delay(0.15, function()
		if token == openToken then
			window.Visible = false
			backdrop.Visible = false
		end
	end)
end

function ShopUI:Open(name: string)
	local panel = panels[name]
	if not panel then
		return
	end
	if cleanup then
		cleanup()
		cleanup = nil
	end
	openToken += 1
	for _, child in ipairs(content:GetChildren()) do
		if not child:IsA("UIListLayout") and not child:IsA("UIPadding") then
			child:Destroy()
		end
	end
	content.CanvasPosition = Vector2.zero
	if not window.Visible then
		Client.MusicController:Play("Whoosh")
	end
	titleLabel.Text = "❄ " .. panel.Title .. " ❄"
	current = name
	window.Visible = true
	backdrop.Visible = true
	windowScale.Scale = 0.6
	TweenService:Create(windowScale, TweenInfo.new(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
	cleanup = panel.Build(content, self)
end

function ShopUI:Toggle(name: string)
	if self:IsOpen(name) then
		self:Close()
	else
		self:Open(name)
	end
end

-- Re-opens the current panel (used after a purchase to refresh data).
-- Several taps in a row (Equip, Equip, Equip…) are coalesced into ONE re-open, so they don't each
-- InvokeServer GetShopData (rate-limited server side: 10 per 5 s, then "The elves are busy").
-- (Debounce: only the latest call's delay runs.)
local reloadToken: { [string]: number } = {}
function ShopUI:Reload(name: string, delaySeconds: number?)
	local token = (reloadToken[name] or 0) + 1
	reloadToken[name] = token
	task.delay(delaySeconds or 0.6, function()
		if reloadToken[name] ~= token then
			return -- a newer Reload replaced this one
		end
		if current == name and window.Visible then
			self:Open(name)
		end
	end)
end

--------------------------------------------------------------------------
-- Small builders used by the panels
--------------------------------------------------------------------------
local function section(parent: Instance, text: string, order: number)
	return Theme.Label(parent, text, {
		Size = UDim2.new(1, 0, 0, 32),
		TextColor3 = Colors.Gold,
		TextXAlignment = Enum.TextXAlignment.Left,
		LayoutOrder = order,
	})
end

local function grid(parent: Instance, cellSize: Vector2, order: number)
	local frame = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 0),
		AutomaticSize = Enum.AutomaticSize.Y,
		BackgroundTransparency = 1,
		LayoutOrder = order,
		Parent = parent,
	})
	Theme.Make("UIGridLayout", {
		CellSize = UDim2.fromOffset(cellSize.X, cellSize.Y),
		CellPadding = UDim2.fromOffset(10, 10),
		SortOrder = Enum.SortOrder.LayoutOrder,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Parent = frame,
	})
	return frame
end

local function bodyLabel(parent: Instance, text: string, props)
	local label = Theme.Label(parent, text, {
		Font = Theme.BodyFont,
		TextColor3 = Colors.Snow,
	})
	for key, value in pairs(props or {}) do
		(label :: any)[key] = value
	end
	return label
end

local function connectAttributes(names: { string }, callback: () -> ()): { RBXScriptConnection }
	local connections = {}
	for _, name in ipairs(names) do
		table.insert(connections, player:GetAttributeChangedSignal(name):Connect(callback))
	end
	return connections
end

local function disconnectAll(connections: { RBXScriptConnection })
	for _, connection in ipairs(connections) do
		connection:Disconnect()
	end
end

--------------------------------------------------------------------------
-- BARRACKS
--------------------------------------------------------------------------
local function buildBarracks(frame: ScrollingFrame)
	local header = bodyLabel(frame, "", {
		Size = UDim2.new(1, 0, 0, 30),
		TextColor3 = Colors.Gold,
		LayoutOrder = 0,
	})
	local cardsFrame = grid(frame, Vector2.new(216, 262), 1)
	local cards = {}

	for i, entry in ipairs(Config.GetUnitList()) do
		local id, stats = entry.Id, entry.Data
		local card = Theme.Panel(cardsFrame, { LayoutOrder = i })
		bodyLabel(card, stats.Icon, { Size = UDim2.new(1, 0, 0, 54), Position = UDim2.fromOffset(0, 6) })
		Theme.Label(card, stats.DisplayName, {
			Size = UDim2.new(1, -12, 0, 28),
			Position = UDim2.fromOffset(6, 60),
			TextColor3 = Colors.Gold,
		})
		bodyLabel(card, string.format("❤ %d   ⚔ %d   👟 %d", stats.Health, stats.Damage, stats.WalkSpeed), {
			Size = UDim2.new(1, -12, 0, 22),
			Position = UDim2.fromOffset(6, 90),
		})
		bodyLabel(card, stats.Description, {
			Size = UDim2.new(1, -16, 0, 56),
			Position = UDim2.fromOffset(8, 114),
			TextScaled = true,
			TextWrapped = true,
			TextColor3 = Colors.Ice,
		})
		-- Counter info: who this unit beats and who beats it.
		local strong, weak = Config.GetCounterInfo(id)
		local function icons(list)
			local out = {}
			for _, unitId in ipairs(list) do
				local other = Config.Units.Types[unitId]
				table.insert(out, (other and other.Icon) or unitId)
			end
			if #out == 0 then
				return "–"
			end
			return table.concat(out, "")
		end
		bodyLabel(card, "Slots " .. tostring(stats.Slots or 1) .. "  💪 " .. icons(strong) .. "  😰 " .. icons(weak), {
			Size = UDim2.new(1, -12, 0, 18),
			Position = UDim2.fromOffset(6, 172),
			TextColor3 = Colors.Ice,
		})
		local buyOne = Theme.Button(card, "🍬 " .. Util.FormatNumber(stats.Cost), Colors.Green, function()
			Remotes.Event("BuyUnit"):FireServer(id, 1)
		end, {
			Size = UDim2.new(0.58, -9, 0, 50),
			Position = UDim2.new(0, 8, 1, -60),
		})
		local buyFive = Theme.Button(card, "x5", Colors.Red, function()
			Remotes.Event("BuyUnit"):FireServer(id, 5)
		end, {
			Size = UDim2.new(0.42, -9, 0, 50),
			Position = UDim2.new(0.58, 1, 1, -60),
		})

		-- Lock overlay
		local lock = Theme.Make("Frame", {
			Size = UDim2.fromScale(1, 1),
			BackgroundColor3 = Colors.Black,
			BackgroundTransparency = 0.25,
			Active = true, -- swallow taps so locked cards can't be bought
			ZIndex = 5,
			Visible = false,
			Parent = card,
		})
		Theme.Corner(lock, 14)
		local lockText = bodyLabel(lock, "", {
			Size = UDim2.new(1, -20, 0, 70),
			Position = UDim2.new(0, 10, 0.5, -35),
			TextWrapped = true,
			ZIndex = 6,
		})

		cards[id] = { Stats = stats, BuyOne = buyOne, BuyFive = buyFive, Lock = lock, LockText = lockText }
	end

	local function refresh()
		local cash = player:GetAttribute("Cash") or 0
		local used = player:GetAttribute("UnitSlots") or 0
		local cap = player:GetAttribute("UnitCap") or Config.Units.BaseCap
		local queued = player:GetAttribute("QueueCount") or 0
		-- Buying only works during a round with room in the queue (the server says "Not yet!" /
		-- "Barracks full!" otherwise), so the buttons go grey instead of staying green.
		local playing = Remotes.GameState():GetAttribute("State") == "Playing"
		local queueFull = queued >= Config.Units.MaxQueue
		header.Text = string.format(
			"⚔ Army %d/%d    ⏳ Queue %d/%d    🍬 %s",
			used,
			cap,
			queued,
			Config.Units.MaxQueue,
			Util.FormatNumber(cash)
		)
		if not playing then
			header.Text = "❄ Recruiting opens when the round starts!    🍬 " .. Util.FormatNumber(cash)
		end
		for _, card in pairs(cards) do
			local requires = card.Stats.Requires
			local locked = requires ~= nil and player:GetAttribute("Item_" .. requires) ~= true
			card.Lock.Visible = locked
			if locked then
				local item = Config.GetItem(requires)
				card.LockText.Text = "🔒 Build the " .. ((item and item.Name) or requires) .. " to unlock"
			end
			local canBuy = playing and not queueFull
			local color = Colors.Gray
			if canBuy and cash >= card.Stats.Cost then
				color = Colors.Green
			end
			Theme.SetButtonColor(card.BuyOne, color)
			local fiveColor = Colors.Gray
			if canBuy and cash >= card.Stats.Cost * 5 then
				fiveColor = Colors.Red
			end
			Theme.SetButtonColor(card.BuyFive, fiveColor)
		end
	end

	local names = { "Cash", "UnitSlots", "UnitCap", "QueueCount" }
	for _, item in ipairs(Config.Tycoon.Items) do
		table.insert(names, "Item_" .. item.Id)
	end
	local connections = connectAttributes(names, refresh)
	table.insert(connections, Remotes.GameState():GetAttributeChangedSignal("State"):Connect(refresh))
	refresh()

	bodyLabel(frame, "Units march from your gate to the Frozen Star Plaza automatically. Most units in the plaza = you score! ⭐", {
		Size = UDim2.new(1, -10, 0, 44),
		TextWrapped = true,
		TextColor3 = Colors.Ice,
		LayoutOrder = 2,
	})

	return function()
		disconnectAll(connections)
	end
end

--------------------------------------------------------------------------
-- UPGRADES
--------------------------------------------------------------------------
local function buildUpgrades(frame: ScrollingFrame)
	local notice = bodyLabel(frame, "", {
		Size = UDim2.new(1, 0, 0, 30),
		TextColor3 = Colors.Gold,
		LayoutOrder = 0,
	})
	local rows = {}
	for i, upgrade in ipairs(Config.Upgrades) do
		local row = Theme.Panel(frame, {
			Size = UDim2.new(1, -8, 0, 100),
			LayoutOrder = i,
		})
		bodyLabel(row, upgrade.Icon, { Size = UDim2.fromOffset(70, 70), Position = UDim2.fromOffset(10, 15) })
		Theme.Label(row, upgrade.Name, {
			Size = UDim2.new(1, -300, 0, 32),
			Position = UDim2.fromOffset(90, 8),
			TextXAlignment = Enum.TextXAlignment.Left,
			TextColor3 = Colors.Gold,
		})
		bodyLabel(row, upgrade.Description, {
			Size = UDim2.new(1, -300, 0, 24),
			Position = UDim2.fromOffset(90, 42),
			TextXAlignment = Enum.TextXAlignment.Left,
			TextColor3 = Colors.Ice,
		})
		local pips = bodyLabel(row, "", {
			Size = UDim2.new(1, -300, 0, 24),
			Position = UDim2.fromOffset(90, 68),
			TextXAlignment = Enum.TextXAlignment.Left,
			TextColor3 = Colors.Gold,
		})
		local button = Theme.Button(row, "", Colors.Green, function()
			Remotes.Event("BuyUpgrade"):FireServer(upgrade.Id)
		end, {
			Size = UDim2.fromOffset(190, 64),
			Position = UDim2.new(1, -204, 0.5, -32),
		})
		rows[upgrade.Id] = { Upgrade = upgrade, Pips = pips, Button = button }
	end

	local function refresh()
		local hasStation = player:GetAttribute("Item_UpgradeStation") == true
		local cash = player:GetAttribute("Cash") or 0
		local playing = Remotes.GameState():GetAttribute("State") == "Playing"
		if not playing then
			notice.Text = "❄ Upgrades open when the round starts. 🍬 " .. Util.FormatNumber(cash)
		elseif hasStation then
			notice.Text = "🔧 Upgrades last until the end of the round. 🍬 " .. Util.FormatNumber(cash)
		else
			notice.Text = "🔒 Build the Upgrade Station in your workshop to unlock upgrades!"
		end
		for _, row in pairs(rows) do
			local upgrade = row.Upgrade
			local level = player:GetAttribute("Upg_" .. upgrade.Id) or 0
			local pips = ""
			for n = 1, upgrade.MaxLevel do
				if n <= level then
					pips ..= "● "
				else
					pips ..= "○ "
				end
			end
			row.Pips.Text = pips .. " Level " .. level .. "/" .. upgrade.MaxLevel
			if level >= upgrade.MaxLevel then
				row.Button.Text = "⭐ MAX"
				Theme.SetButtonColor(row.Button, Colors.DarkGold)
			else
				local cost = Config.UpgradeCost(upgrade, level)
				row.Button.Text = "🍬 " .. Util.FormatNumber(cost)
				local color = Colors.Gray
				if playing and hasStation and cash >= cost then
					color = Colors.Green
				end
				Theme.SetButtonColor(row.Button, color)
			end
		end
	end

	-- Rebirth card.
	local rebirthRow = Theme.Panel(frame, {
		Size = UDim2.new(1, -8, 0, 110),
		LayoutOrder = 50,
	})
	local rebirthStroke = rebirthRow:FindFirstChildOfClass("UIStroke")
	if rebirthStroke then
		rebirthStroke.Color = Color3.fromRGB(180, 140, 255)
	end
	bodyLabel(rebirthRow, "🌟", { Size = UDim2.fromOffset(70, 70), Position = UDim2.fromOffset(10, 20) })
	Theme.Label(rebirthRow, "Rebirth", {
		Size = UDim2.new(1, -300, 0, 32),
		Position = UDim2.fromOffset(90, 8),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextColor3 = Color3.fromRGB(200, 170, 255),
	})
	local rebirthInfo = bodyLabel(rebirthRow, "", {
		Size = UDim2.new(1, -300, 0, 60),
		Position = UDim2.fromOffset(90, 42),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Top,
		TextWrapped = true,
		TextColor3 = Colors.Ice,
	})
	local rebirthButton = Theme.Button(rebirthRow, "", Colors.Purple, function()
		Remotes.Event("Rebirth"):FireServer()
	end, {
		Size = UDim2.fromOffset(190, 64),
		Position = UDim2.new(1, -204, 0.5, -32),
	})
	local function refreshRebirth()
		local rebirths = player:GetAttribute("Rebirths") or 0
		local cost = player:GetAttribute("RebirthCost") or Config.Rebirth.BaseCost
		local multiplier = 1 + rebirths * Config.Rebirth.MultiplierPerRebirth
		local nextMultiplier = 1 + math.min(rebirths + 1, Config.Rebirth.MaxRebirths) * Config.Rebirth.MultiplierPerRebirth
		local hasVault = player:GetAttribute("Item_" .. Config.Rebirth.RequiresItem) == true
		local cash = player:GetAttribute("Cash") or 0
		local playing = Remotes.GameState():GetAttribute("State") == "Playing"
		rebirthInfo.Text = string.format(
			"Reset this round's workshop for PERMANENT income. Rebirths: %d  •  Income x%.1f → x%.1f",
			rebirths,
			multiplier,
			nextMultiplier
		)
		if rebirths >= Config.Rebirth.MaxRebirths then
			rebirthButton.Text = "⭐ MAX"
			Theme.SetButtonColor(rebirthButton, Colors.DarkGold)
		elseif not hasVault then
			rebirthButton.Text = "🔒 Build the Vault"
			Theme.SetButtonColor(rebirthButton, Colors.Gray)
		else
			rebirthButton.Text = "🍬 " .. Util.FormatNumber(cost)
			local color = Colors.Gray
			if playing and cash >= cost then
				color = Colors.Purple
			end
			Theme.SetButtonColor(rebirthButton, color)
		end
	end

	local names = { "Cash", "Item_UpgradeStation", "Rebirths", "RebirthCost", "Item_" .. Config.Rebirth.RequiresItem }
	for _, upgrade in ipairs(Config.Upgrades) do
		table.insert(names, "Upg_" .. upgrade.Id)
	end
	local function refreshAll()
		refresh()
		refreshRebirth()
	end
	local connections = connectAttributes(names, refreshAll)
	table.insert(connections, Remotes.GameState():GetAttributeChangedSignal("State"):Connect(refreshAll))
	refresh()
	refreshRebirth()
	return function()
		disconnectAll(connections)
	end
end

--------------------------------------------------------------------------
-- QUESTS
--------------------------------------------------------------------------
local HttpService = game:GetService("HttpService")

local function buildQuests(frame: ScrollingFrame)
	bodyLabel(frame, "📜 New quests every day at midnight (UTC). Rewards go to your stocking 🧦", {
		Size = UDim2.new(1, 0, 0, 30),
		TextColor3 = Colors.Gold,
		LayoutOrder = 0,
	})
	local holder = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 0),
		AutomaticSize = Enum.AutomaticSize.Y,
		BackgroundTransparency = 1,
		LayoutOrder = 1,
		Parent = frame,
	})
	Theme.Make("UIListLayout", { Padding = UDim.new(0, 10), SortOrder = Enum.SortOrder.LayoutOrder, Parent = holder })

	local function render()
		for _, child in ipairs(holder:GetChildren()) do
			if child:IsA("Frame") then
				child:Destroy()
			end
		end
		local ok, list = pcall(function()
			return HttpService:JSONDecode(player:GetAttribute("QuestState") or "[]")
		end)
		if not ok or type(list) ~= "table" or #list == 0 then
			bodyLabel(Theme.Make("Frame", { Size = UDim2.new(1, 0, 0, 40), BackgroundTransparency = 1, Parent = holder }), "❄ Loading quests… ❄", {})
			return
		end
		for i, quest in ipairs(list) do
			local row = Theme.Panel(holder, { Size = UDim2.new(1, -8, 0, 96), LayoutOrder = i })
			Theme.Label(row, quest.Text, {
				Size = UDim2.new(1, -230, 0, 30),
				Position = UDim2.fromOffset(14, 8),
				TextXAlignment = Enum.TextXAlignment.Left,
				TextColor3 = Colors.Gold,
			})
			bodyLabel(row, string.format("+%d XP   +🍬 %s   +❄ %d", quest.XP, Util.FormatNumber(quest.Cash), quest.Snowflakes), {
				Size = UDim2.new(1, -230, 0, 22),
				Position = UDim2.fromOffset(14, 40),
				TextXAlignment = Enum.TextXAlignment.Left,
				TextColor3 = Colors.Ice,
			})
			local barBack = Theme.Make("Frame", {
				Size = UDim2.new(1, -240, 0, 14),
				Position = UDim2.fromOffset(14, 70),
				BackgroundColor3 = Colors.Black,
				BorderSizePixel = 0,
				Parent = row,
			})
			Theme.Corner(barBack, 7)
			local fill = Theme.Make("Frame", {
				Size = UDim2.fromScale(math.clamp(quest.Progress / math.max(1, quest.Goal), 0, 1), 1),
				BackgroundColor3 = Colors.Green,
				BorderSizePixel = 0,
				Parent = barBack,
			})
			Theme.Corner(fill, 7)
			local text, color = Util.FormatNumber(quest.Progress) .. " / " .. Util.FormatNumber(quest.Goal), Colors.Gray
			local done = quest.Progress >= quest.Goal
			if quest.Claimed then
				text, color = "✅ Claimed", Colors.DarkGold
			elseif done then
				text, color = "🎁 Claim!", Colors.Green
			end
			Theme.Button(row, text, color, function()
				if done and not quest.Claimed then
					Remotes.Event("ClaimQuest"):FireServer(i)
				end
			end, {
				Size = UDim2.fromOffset(190, 60),
				Position = UDim2.new(1, -204, 0.5, -30),
			})
		end
	end
	local connections = connectAttributes({ "QuestState" }, render)
	render()
	return function()
		disconnectAll(connections)
	end
end

--------------------------------------------------------------------------
-- SHOP (cosmetics)
--------------------------------------------------------------------------
local SLOT_TITLES = {
	Hat = "🎩 Festive Hats",
	Ears = "👂 Ears",
	Neck = "🧣 Scarves",
	Feet = "👞 Shoes",
	Trail = "✨ Trails",
}

local function fetchShopData()
	local ok, data = pcall(function()
		return Remotes.Function("GetShopData"):InvokeServer()
	end)
	if ok and type(data) == "table" then
		return data
	end
	return nil
end

local function buildShop(frame: ScrollingFrame, ui)
	local loading = bodyLabel(frame, "❄ Asking Santa's elves… ❄", { Size = UDim2.new(1, 0, 0, 40), LayoutOrder = 0 })
	local alive = true

	task.spawn(function()
		local data = fetchShopData()
		if not alive then
			return
		end
		if not data then
			loading.Text = "The elves are busy. Try again in a moment! 🎄"
			return
		end
		loading:Destroy()

		bodyLabel(frame, string.format(
			"⭐ Level %d   🏆 Wins %d   🎮 Rounds %d   ⚔ Defeated %d   🧦 Stocking 🍬 %s",
			data.Level,
			data.Wins,
			data.RoundsPlayed,
			data.EnemiesDefeated,
			Util.FormatNumber(data.Stocking)
		), {
			-- Wraps onto two lines on narrow (phone) windows instead of shrinking to an unreadable size.
			Size = UDim2.new(1, 0, 0, 44),
			TextWrapped = true,
			TextColor3 = Colors.Gold,
			LayoutOrder = 0,
		})

		local order = 1
		for _, slot in ipairs(Config.CosmeticSlots) do
			section(frame, SLOT_TITLES[slot] or slot, order)
			order += 1
			local slotGrid = grid(frame, Vector2.new(156, 156), order)
			order += 1
			for i, cosmetic in ipairs(data.Cosmetics) do
				if cosmetic.Slot == slot then
					local card = Theme.Panel(slotGrid, { LayoutOrder = i })
					bodyLabel(card, cosmetic.Icon, { Size = UDim2.new(1, 0, 0, 48), Position = UDim2.fromOffset(0, 6) })
					bodyLabel(card, cosmetic.Name, {
						Size = UDim2.new(1, -10, 0, 38),
						Position = UDim2.fromOffset(5, 56),
						TextWrapped = true,
					})
					local text, color, action
					if cosmetic.Equipped then
						text, color = "Equipped ✓", Colors.DarkGold
						action = function()
							Remotes.Event("EquipCosmetic"):FireServer(slot, "None")
							ui:Reload("Shop")
						end
					elseif cosmetic.Unlocked then
						text, color = "Equip", Colors.Green
						action = function()
							Remotes.Event("EquipCosmetic"):FireServer(slot, cosmetic.Id)
							ui:Reload("Shop")
						end
					elseif cosmetic.IsRobux then
						text, color = "💎 " .. cosmetic.UnlockText, Colors.Purple
						action = function()
							Remotes.Event("BuyCosmetic"):FireServer(cosmetic.Id)
							ui:Reload("Shop", 3)
						end
					elseif cosmetic.UnlockType == "Event" then
						text, color = cosmetic.UnlockText, Color3.fromRGB(60, 130, 200)
						action = function()
							ui:Open("Event")
						end
					elseif cosmetic.UnlockType == "VIP" then
						text, color = "👑 VIP only", Colors.DarkGold
						action = function()
							Remotes.Event("BuyPass"):FireServer("VIP")
						end
					else
						text, color = "🔒 " .. cosmetic.UnlockText, Colors.Gray
						action = nil
					end
					Theme.Button(card, text, color, function()
						if action then
							action()
						end
					end, {
						Size = UDim2.new(1, -16, 0, 46),
						Position = UDim2.new(0, 8, 1, -54),
					})
				end
			end
		end

		local money = data.Monetization
		if money then
			-- Game passes.
			section(frame, "👑 Game Passes", order)
			order += 1
			local passGrid = grid(frame, Vector2.new(216, 190), order)
			order += 1
			local passOrder = { "DoubleCash", "DoublePoints", "VIP", "FrostKrampus" }
			for i, key in ipairs(passOrder) do
				local pass = money.Passes[key]
				if pass then
					local card = Theme.Panel(passGrid, { LayoutOrder = i })
					bodyLabel(card, pass.Icon, { Size = UDim2.new(1, 0, 0, 44), Position = UDim2.fromOffset(0, 6) })
					Theme.Label(card, pass.Name, {
						Size = UDim2.new(1, -10, 0, 26),
						Position = UDim2.fromOffset(5, 52),
						TextColor3 = Colors.Gold,
					})
					bodyLabel(card, pass.Text, {
						Size = UDim2.new(1, -14, 0, 44),
						Position = UDim2.fromOffset(7, 80),
						TextWrapped = true,
						TextColor3 = Colors.Ice,
					})
					local text, color = "💎 R$ " .. tostring(pass.Price), Colors.Purple
					if pass.Owned then
						text, color = "Owned ✓", Colors.DarkGold
					elseif not pass.Enabled then
						text, color = "Coming soon", Colors.Gray
					end
					Theme.Button(card, text, color, function()
						if not pass.Owned then
							Remotes.Event("BuyPass"):FireServer(key)
							ui:Reload("Shop", 4)
						end
					end, {
						Size = UDim2.new(1, -16, 0, 46),
						Position = UDim2.new(0, 8, 1, -54),
					})
				end
			end

			-- Candy Cash packs (Gift Bank).
			section(frame, "🍬 Candy Cash Packs", order)
			order += 1
			bodyLabel(frame, string.format(
				"Bought cash goes to your Gift Bank (🏦 %s) and joins rounds %s at a time, so every fight stays fair.",
				Util.FormatNumber(money.GiftBank),
				Util.FormatNumber(money.MaxBankPerRound)
			), {
				Size = UDim2.new(1, -10, 0, 40),
				TextWrapped = true,
				TextColor3 = Colors.Ice,
				LayoutOrder = order,
			})
			order += 1
			local packGrid = grid(frame, Vector2.new(216, 150), order)
			order += 1
			for i, pack in ipairs(money.CashPacks) do
				local card = Theme.Panel(packGrid, { LayoutOrder = i })
				bodyLabel(card, string.rep("🍬", i), { Size = UDim2.new(1, 0, 0, 44), Position = UDim2.fromOffset(0, 6) })
				bodyLabel(card, Util.FormatNumber(pack.Amount) .. " Candy Cash", {
					Size = UDim2.new(1, -10, 0, 28),
					Position = UDim2.fromOffset(5, 52),
				})
				local text, color = "💎 R$ " .. tostring(pack.Price), Colors.Purple
				if not pack.Enabled then
					text, color = "Coming soon", Colors.Gray
				end
				Theme.Button(card, text, color, function()
					Remotes.Event("BuyCashPack"):FireServer(pack.Key)
				end, {
					Size = UDim2.new(1, -16, 0, 46),
					Position = UDim2.new(0, 8, 1, -54),
				})
			end
		end
	end)

	return function()
		alive = false
	end
end

--------------------------------------------------------------------------
-- LIMITED-TIME EVENT SHOP
--------------------------------------------------------------------------
local function buildEvent(frame: ScrollingFrame, ui)
	local alive = true
	local loading = bodyLabel(frame, "❄ Opening the Frosty Festival… ❄", { Size = UDim2.new(1, 0, 0, 40), LayoutOrder = 0 })
	task.spawn(function()
		local data = fetchShopData()
		if not alive then
			return
		end
		if not data or not data.Event then
			loading.Text = "The elves are busy. Try again in a moment! 🎄"
			return
		end
		loading:Destroy()
		local event = data.Event

		local header = Theme.Label(frame, "❄ " .. event.Name .. " ❄", {
			Size = UDim2.new(1, 0, 0, 42),
			TextColor3 = Color3.fromRGB(170, 225, 255),
			LayoutOrder = 1,
		})
		local timer = bodyLabel(frame, "", { Size = UDim2.new(1, 0, 0, 28), LayoutOrder = 2 })
		local secondsLeft = event.SecondsLeft
		local startsIn = event.StartsIn
		task.spawn(function()
			while alive and timer.Parent do
				if startsIn > 0 then
					timer.Text = "⏰ Starts in " .. Util.FormatLongTime(startsIn)
					startsIn -= 1
					if startsIn <= 0 then
						ui:Reload("Event", 2) -- the festival just began: re-fetch so the items can be bought
					end
				elseif secondsLeft > 0 then
					timer.Text = "⏰ Ends in " .. Util.FormatLongTime(secondsLeft) .. " - limited-time items!"
					secondsLeft -= 1
					if secondsLeft <= 0 then
						ui:Reload("Event", 2) -- just ended: the buy buttons switch to "Not available"
					end
				else
					timer.Text = "The festival is over. See you next year! 🎄"
				end
				task.wait(1)
			end
		end)
		local balance = Theme.Label(frame, "", {
			Size = UDim2.new(1, 0, 0, 34),
			TextColor3 = Colors.Snow,
			LayoutOrder = 3,
		})
		local function refreshBalance()
			balance.Text = "Your Snowflakes: ❄ " .. Util.FormatNumber(player:GetAttribute("Snowflakes") or 0)
		end
		local connection = player:GetAttributeChangedSignal("Snowflakes"):Connect(refreshBalance)
		refreshBalance()

		local itemGrid = grid(frame, Vector2.new(170, 176), 4)
		local count = 0
		for _, cosmetic in ipairs(data.Cosmetics) do
			if cosmetic.UnlockType == "Event" then
				count += 1
				local card = Theme.Panel(itemGrid, { LayoutOrder = count })
				bodyLabel(card, cosmetic.Icon, { Size = UDim2.new(1, 0, 0, 50), Position = UDim2.fromOffset(0, 6) })
				bodyLabel(card, cosmetic.Name, {
					Size = UDim2.new(1, -10, 0, 40),
					Position = UDim2.fromOffset(5, 58),
					TextWrapped = true,
				})
				local text, color = "❄ " .. tostring(cosmetic.Price or 0), Color3.fromRGB(60, 130, 200)
				if cosmetic.Unlocked then
					text, color = "Owned ✓", Colors.DarkGold
				elseif not event.Active then
					text, color = "Not available", Colors.Gray
				end
				Theme.Button(card, text, color, function()
					if not cosmetic.Unlocked and event.Active then
						Remotes.Event("BuyEventItem"):FireServer(cosmetic.Id)
						ui:Reload("Event", 1)
					end
				end, {
					Size = UDim2.new(1, -16, 0, 46),
					Position = UDim2.new(0, 8, 1, -54),
				})
			end
		end
		bodyLabel(frame, "Earn ❄ by playing rounds, winning, defeating enemies, holding the plaza, catching Santa's gifts, daily quests and login gifts.", {
			Size = UDim2.new(1, -10, 0, 48),
			TextWrapped = true,
			TextColor3 = Colors.Ice,
			LayoutOrder = 5,
		})
		ui._eventConnection = connection
	end)
	return function()
		alive = false
		if ui._eventConnection then
			ui._eventConnection:Disconnect()
			ui._eventConnection = nil
		end
	end
end

--------------------------------------------------------------------------
-- DAILY GIFT
--------------------------------------------------------------------------
local function buildDaily(frame: ScrollingFrame, ui)
	local alive = true
	local pulse: Tween? = nil -- today's tile bounces forever: cancelled on close so the tween isn't leaked
	local loading = bodyLabel(frame, "❄ Checking under the tree… ❄", { Size = UDim2.new(1, 0, 0, 40), LayoutOrder = 0 })

	task.spawn(function()
		local data = fetchShopData()
		if not alive then
			return
		end
		if not data then
			loading.Text = "The elves are busy. Try again in a moment! 🎄"
			return
		end
		loading:Destroy()
		local daily = data.Daily

		bodyLabel(frame, "🔥 Login streak: " .. daily.Streak .. " day(s). Miss 2 days and it resets!", {
			Size = UDim2.new(1, 0, 0, 30),
			TextColor3 = Colors.Ice,
			LayoutOrder = 1,
		})

		-- 7-day calendar.
		local calendar = grid(frame, Vector2.new(92, 128), 2)
		for day, reward in ipairs(Config.Daily.Rewards) do
			local claimed = day < daily.NextDay
			local today = day == daily.NextDay
			local tile = Theme.Panel(calendar, { LayoutOrder = day })
			local stroke = tile:FindFirstChildOfClass("UIStroke")
			if today and stroke then
				stroke.Color = Colors.Snow
				stroke.Thickness = 4
				local scale = Theme.Make("UIScale", { Parent = tile })
				pulse = TweenService:Create(scale, TweenInfo.new(0.7, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Scale = 1.06 })
				pulse:Play()
			end
			Theme.Label(tile, "Day " .. day, {
				Size = UDim2.new(1, -8, 0, 24),
				Position = UDim2.fromOffset(4, 4),
				TextColor3 = Colors.Gold,
			})
			local icon = "🎁"
			if reward.Cosmetic then
				icon = "🌟"
			end
			if claimed then
				icon = "✅"
			end
			bodyLabel(tile, icon, { Size = UDim2.new(1, 0, 0, 40), Position = UDim2.fromOffset(0, 30) })
			bodyLabel(tile, "🍬 " .. Util.FormatNumber(reward.Cash), {
				Size = UDim2.new(1, -6, 0, 20),
				Position = UDim2.fromOffset(3, 74),
			})
			local extra = "❄ " .. tostring(reward.Snowflakes or 0)
			if reward.Cosmetic then
				local cosmetic = Config.GetCosmetic(reward.Cosmetic)
				extra = (cosmetic and cosmetic.Icon or "") .. " Trail!"
			end
			bodyLabel(tile, extra, {
				Size = UDim2.new(1, -6, 0, 20),
				Position = UDim2.fromOffset(3, 98),
				TextColor3 = Colors.Ice,
			})
		end

		local holder = Theme.Make("Frame", {
			Size = UDim2.new(1, 0, 0, 80),
			BackgroundTransparency = 1,
			LayoutOrder = 4,
			Parent = frame,
		})
		if daily.Ready then
			local claimSent = false -- one claim per panel build (rapid taps sent several + confetti each)
			Theme.Button(holder, "🎁 Open Day " .. daily.NextDay .. " Gift!", Colors.Red, function()
				if claimSent then
					return
				end
				claimSent = true
				Remotes.Event("ClaimDaily"):FireServer()
				Client.EffectsClient:LocalConfetti()
				ui:Reload("Daily", 1)
			end, {
				AnchorPoint = Vector2.new(0.5, 0),
				Position = UDim2.fromScale(0.5, 0),
				Size = UDim2.fromOffset(380, 70),
			})
		else
			local countdown = Theme.Label(holder, "", {
				AnchorPoint = Vector2.new(0.5, 0),
				Position = UDim2.fromScale(0.5, 0),
				Size = UDim2.fromOffset(460, 50),
				Font = Theme.BodyFont,
			})
			local secondsLeft = daily.SecondsLeft
			task.spawn(function()
				while alive and countdown.Parent and secondsLeft > 0 do
					countdown.Text = "⏰ Next gift in " .. Util.FormatLongTime(secondsLeft)
					task.wait(1)
					secondsLeft -= 1
				end
				if alive and countdown.Parent then
					ui:Reload("Daily", 0)
				end
			end)
		end
		bodyLabel(frame, "Gifts go straight to your wallet during a round, or into your stocking 🧦 for the next one.", {
			Size = UDim2.new(1, -10, 0, 44),
			TextWrapped = true,
			TextColor3 = Colors.Ice,
			LayoutOrder = 5,
		})
	end)

	return function()
		alive = false
		if pulse then
			pulse:Cancel()
			pulse = nil
		end
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function ShopUI:Init(client)
	Client = client
	local _, root = Client.UIController:CreateScaledGui("SWW_Panels", 10)

	backdrop = Theme.Make("TextButton", {
		Name = "Backdrop",
		Size = UDim2.fromScale(1, 1),
		BackgroundColor3 = Color3.new(0, 0, 0),
		BackgroundTransparency = 0.55,
		Text = "",
		AutoButtonColor = false,
		Visible = false,
		Parent = root,
	})
	backdrop.Activated:Connect(function(input)
		-- Ignore taps that land on the window itself (they fall through Frames).
		if input and window and window.Visible then
			local pos = input.Position
			local topLeft = window.AbsolutePosition
			local size = window.AbsoluteSize
			if pos.X >= topLeft.X and pos.X <= topLeft.X + size.X and pos.Y >= topLeft.Y and pos.Y <= topLeft.Y + size.Y then
				return
			end
		end
		self:Close()
	end)

	window = Theme.Panel(root, {
		Name = "Window",
		AnchorPoint = Vector2.new(0.5, 0.5),
		Position = UDim2.new(0.5, 0, 0.5, -20),
		Size = UDim2.fromOffset(740, 500),
		Visible = false,
		Active = true, -- swallow taps so they don't reach the backdrop
		ZIndex = 2,
	})
	windowScale = Theme.Make("UIScale", { Parent = window })
	-- A soft snow-white glow around the window.
	local stroke = window:FindFirstChildOfClass("UIStroke")
	if stroke then
		stroke.Thickness = 4
	end

	local bar = Theme.TitleBar(window, "Barracks", 56)
	titleLabel = bar:FindFirstChildOfClass("TextLabel") :: TextLabel

	Theme.Button(window, "✖", Colors.Red, function()
		self:Close()
	end, {
		Name = "Close",
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, 10, 0, -10),
		Size = UDim2.fromOffset(56, 56),
		ZIndex = 5,
	})

	content = Theme.Make("ScrollingFrame", {
		Name = "Content",
		Position = UDim2.fromOffset(12, 68),
		Size = UDim2.new(1, -24, 1, -80),
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		ScrollBarThickness = 8,
		ScrollBarImageColor3 = Colors.Gold,
		-- The canvas grows with the content (AutomaticCanvasSize), so every panel scrolls to its last row on
		-- phones too. (The old hand-made height divided by the on-screen scale and came out short while the
		-- window was still tweening open, and on clamped phone scales.)
		CanvasSize = UDim2.new(),
		AutomaticCanvasSize = Enum.AutomaticSize.Y,
		ScrollingDirection = Enum.ScrollingDirection.Y,
		ElasticBehavior = Enum.ElasticBehavior.WhenScrollable,
		ScrollingEnabled = true,
		Parent = window,
	})
	local layout = Theme.Make("UIListLayout", {
		Padding = UDim.new(0, 10),
		SortOrder = Enum.SortOrder.LayoutOrder,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Parent = content,
	})
	-- Fit the window to the screen. The shared UI scale is clamped to 0.55 or more, so a phone in portrait
	-- (360x640) is only ~650 design units wide: a fixed 740-wide window ran off both sides. Now it is at most
	-- 740 x 560 on wide screens, 12 units in from the edges on narrow ones, and taller on tall portrait phones.
	local function fitWindow()
		local camera = workspace.CurrentCamera
		local rootScale = root:FindFirstChildOfClass("UIScale")
		if not camera or not rootScale or rootScale.Scale <= 0 then
			return
		end
		local designW = camera.ViewportSize.X / rootScale.Scale
		local designH = camera.ViewportSize.Y / rootScale.Scale
		local w = math.min(740, designW - 24)
		local h = math.clamp(designH * 0.8, 320, designH > designW and 900 or 560)
		-- Keep the window above the bottom menu bar (overlay, 14 + 92 units tall, drawn on top of the
		-- window) and below the screen top. The window is centered 20 units above the middle, so its bottom is
		-- designH / 2 - 20 + h / 2. That must be <= designH - 112, i.e. h <= designH - 184. Landscape phones
		-- (640x360 -> 654 units tall) otherwise had the last row hidden behind the menu buttons.
		h = math.max(240, math.min(h, designH - 184))
		window.Size = UDim2.fromOffset(math.max(280, w), h)
	end
	fitWindow()
	if workspace.CurrentCamera then
		workspace.CurrentCamera:GetPropertyChangedSignal("ViewportSize"):Connect(function()
			task.defer(fitWindow)
		end)
	end
	local rootScale = root:FindFirstChildOfClass("UIScale")
	if rootScale then
		rootScale:GetPropertyChangedSignal("Scale"):Connect(fitWindow)
	end
	local _ = layout
	Theme.Make("UIPadding", {
		PaddingTop = UDim.new(0, 4),
		PaddingBottom = UDim.new(0, 12),
		PaddingLeft = UDim.new(0, 4),
		PaddingRight = UDim.new(0, 12),
		Parent = content,
	})

	self:RegisterPanel("Barracks", "Barracks", buildBarracks)
	self:RegisterPanel("Upgrades", "Workshop Upgrades", buildUpgrades)
	self:RegisterPanel("Shop", "Santa's Shop", buildShop)
	self:RegisterPanel("Daily", "Daily Gift", buildDaily)
	self:RegisterPanel("Quests", "Daily Quests", buildQuests)
	self:RegisterPanel("Event", "Frosty Festival", buildEvent)
end

function ShopUI:Start()
	Remotes.Event("OpenPanel").OnClientEvent:Connect(function(name)
		if type(name) == "string" and panels[name] then
			self:Open(name)
		end
	end)
end

return ShopUI
