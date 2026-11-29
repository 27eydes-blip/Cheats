--[[
	UIController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > UIController

	The always-on Christmas HUD (built entirely in code):
	  * Round timer pill (top center)
	  * Big capture bar for the Frozen Star Plaza (who is inside, who controls it)
	  * Candy Cash counter, army size, level + XP (top left)
	  * "Nice List" leaderboard with points and the current controller (top right)
	  * Big menu buttons (bottom center, thumb-friendly on phones)
	  * Toast popups ("Ho Ho Ho!", "Jingle Cash!", "Merry Capture!")
	  * Round start / winner banners

	Layout is designed at 1280x720 and scaled with UIScale, so it fits phones,
	tablets and monitors.
]]

local GuiService = game:GetService("GuiService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local StarterGui = game:GetService("StarterGui")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Theme = require(Shared:WaitForChild("Theme"))
local Util = require(Shared:WaitForChild("Util"))

local UIController = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors

local refs: { [string]: any } = {}
local scaledRoots: { { Root: Frame, Scale: UIScale } } = {}
local lastZoneState = nil
local toastCounter = 0

local KIND_COLORS = {
	success = Colors.Green,
	error = Colors.Red,
	info = Colors.NightLight,
	cash = Colors.DarkGold,
	capture = Colors.Gold,
	event = Colors.Purple,
	round = Colors.DarkRed,
}

--------------------------------------------------------------------------
-- Scaling
--------------------------------------------------------------------------
local function computeScale(): number
	local camera = Workspace.CurrentCamera
	if not camera then
		return 1
	end
	local viewport = camera.ViewportSize
	local scale = math.min(viewport.X / 1280, viewport.Y / 720) * 1.05
	return math.clamp(scale, 0.55, 1.3)
end

-- Design-unit Y below the Roblox top bar (menu / chat buttons), so the
-- top-left and top-right panels are never covered on phones.
local function belowTopbar(scale: number): number
	local inset = 58
	pcall(function()
		inset = GuiService.TopbarInset.Height
	end)
	return math.max(64, inset / scale + 8)
end

-- Fires after every layout pass with { PanelTop, CashBottom, Portrait } (design units) so other
-- modules (SocialClient's buttons) can stay below the Cash panel.
local layoutChanged = Instance.new("BindableEvent")
UIController.LayoutChanged = layoutChanged.Event
UIController.Layout = { PanelTop = 64, CashBottom = 188, Portrait = false }

local function applyScale()
	local scale = computeScale()
	for _, entry in ipairs(scaledRoots) do
		entry.Scale.Scale = scale
		-- Grow the root so after scaling it still covers the whole screen.
		entry.Root.Size = UDim2.fromScale(1 / scale, 1 / scale)
	end
	local top = belowTopbar(scale)

	-- Landscape / desktop (unchanged): timer at 10, capture bar at 60, Cash + Nice List in the corners
	-- below the top bar. On a portrait phone the design area is only ~650-710 units wide, so the
	-- 260-wide corner panels overlapped both ends of the 580-wide capture bar, and the timer and capture bar
	-- sat under the Roblox top-bar icons. In portrait everything is stacked instead:
	-- top bar | timer | capture bar | Cash (left) + Nice List (right).
	local camera = Workspace.CurrentCamera
	local designW, designH = 1280, 720
	if camera then
		designW = camera.ViewportSize.X / scale
		designH = camera.ViewportSize.Y / scale
	end
	local portrait = designH > designW
	local timerY, captureY, panelTop = 10, 60, top
	if portrait then
		timerY = top
		captureY = timerY + 50
		panelTop = captureY + 76 + 8
	end
	if refs.Timer then
		refs.Timer.Position = UDim2.new(0.5, 0, 0, timerY)
	end
	if refs.Capture then
		refs.Capture.Position = UDim2.new(0.5, 0, 0, captureY)
	end
	if refs.Toasts then
		refs.Toasts.Position = UDim2.new(0.5, 0, 0, captureY + 86) -- just under the capture bar (146 in landscape)
	end
	if refs.Banner then
		-- 760 wide did not fit a ~654-unit portrait screen
		refs.Banner.Size = UDim2.fromOffset(math.min(760, designW - 24), 180)
	end
	if refs.Cash then
		refs.Cash.Position = UDim2.fromOffset(12, panelTop)
	end
	if refs.Leaderboard then
		refs.Leaderboard.Position = UDim2.new(1, -12, 0, panelTop)
	end
	UIController.Layout = { PanelTop = panelTop, CashBottom = panelTop + 124, Portrait = portrait }
	layoutChanged:Fire(UIController.Layout)
end

-- Creates a ScreenGui with a full-screen root Frame that auto-scales.
-- Other UI modules use this so everything shares one scale.
function UIController:CreateScaledGui(name: string, displayOrder: number): (ScreenGui, Frame)
	local gui = Theme.Make("ScreenGui", {
		Name = name,
		ResetOnSpawn = false,
		IgnoreGuiInset = true,
		ZIndexBehavior = Enum.ZIndexBehavior.Sibling,
		DisplayOrder = displayOrder,
		Parent = player:WaitForChild("PlayerGui"),
	})
	local root = Theme.Make("Frame", {
		Name = "Root",
		BackgroundTransparency = 1,
		Size = UDim2.fromScale(1, 1),
		Parent = gui,
	})
	local scale = Theme.Make("UIScale", { Parent = root })
	table.insert(scaledRoots, { Root = root, Scale = scale })
	applyScale()
	return gui, root
end

--------------------------------------------------------------------------
-- Toast popups
--------------------------------------------------------------------------
function UIController:Notify(data)
	if type(data) ~= "table" then
		return
	end
	local container = refs.Toasts
	if not container then
		return
	end
	-- Keep at most 4 on screen.
	local toasts = {}
	for _, child in ipairs(container:GetChildren()) do
		if child:IsA("Frame") then
			table.insert(toasts, child)
		end
	end
	if #toasts >= 4 then
		toasts[1]:Destroy()
	end

	local color = data.Color or KIND_COLORS[data.Kind] or Colors.NightLight
	toastCounter += 1
	local toast = Theme.Make("Frame", {
		Name = "Toast",
		Size = UDim2.new(1, 0, 0, 64),
		BackgroundColor3 = color,
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		LayoutOrder = toastCounter,
		Parent = container,
	})
	Theme.Corner(toast, 12)
	local stroke = Theme.Stroke(toast, Colors.Gold, 2)
	Theme.Gradient(toast, Util.Brighten(color, 0.2), Util.Darken(color, 0.25), 90)
	local title = Theme.Label(toast, "❄ " .. tostring(data.Title or "") .. " ❄", {
		Size = UDim2.new(1, -16, 0, 28),
		Position = UDim2.fromOffset(8, 4),
		TextColor3 = Colors.Snow,
		TextTransparency = 1,
	})
	local text = Theme.Label(toast, tostring(data.Text or ""), {
		Size = UDim2.new(1, -16, 0, 24),
		Position = UDim2.fromOffset(8, 34),
		Font = Theme.BodyFont,
		TextColor3 = Colors.Snow,
		TextTransparency = 1,
	})

	local inInfo = TweenInfo.new(0.25, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
	TweenService:Create(toast, inInfo, { BackgroundTransparency = 0.1 }):Play()
	TweenService:Create(title, inInfo, { TextTransparency = 0 }):Play()
	TweenService:Create(text, inInfo, { TextTransparency = 0 }):Play()
	stroke.Transparency = 0

	task.delay(3.6, function()
		if not toast.Parent then
			return
		end
		local outInfo = TweenInfo.new(0.4)
		TweenService:Create(toast, outInfo, { BackgroundTransparency = 1 }):Play()
		TweenService:Create(title, outInfo, { TextTransparency = 1 }):Play()
		TweenService:Create(text, outInfo, { TextTransparency = 1 }):Play()
		TweenService:Create(stroke, outInfo, { Transparency = 1 }):Play()
		task.wait(0.45)
		toast:Destroy()
	end)
end

--------------------------------------------------------------------------
-- Big center banner
--------------------------------------------------------------------------
local bannerToken = 0

function UIController:ShowBanner(titleText: string, subtitle: string, color: Color3?, duration: number?)
	local banner = refs.Banner
	if not banner then
		return
	end
	bannerToken += 1
	local token = bannerToken
	refs.BannerTitle.Text = titleText
	refs.BannerSubtitle.Text = subtitle
	refs.BannerStroke.Color = color or Colors.Gold
	banner.Visible = true
	local scale = refs.BannerScale
	scale.Scale = 0.4
	TweenService:Create(scale, TweenInfo.new(0.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
	task.delay(duration or 3.5, function()
		if token ~= bannerToken then
			return
		end
		TweenService:Create(scale, TweenInfo.new(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.In), { Scale = 0 }):Play()
		task.wait(0.32)
		if token == bannerToken then
			banner.Visible = false
		end
	end)
end

--------------------------------------------------------------------------
-- HUD construction
--------------------------------------------------------------------------
local function buildTimer(root: Frame)
	local pill = Theme.Panel(root, {
		Name = "Timer",
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 10),
		Size = UDim2.fromOffset(300, 44),
	})
	Theme.CandyStripes(Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 6),
		Position = UDim2.new(0, 0, 1, -6),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BorderSizePixel = 0,
		Parent = pill,
	}), 9, 0)
	refs.TimerLabel = Theme.Label(pill, "❄ Loading… ❄", {
		Size = UDim2.new(1, -16, 1, -12),
		Position = UDim2.fromOffset(8, 3),
	})
	refs.Timer = pill
end

local function buildCaptureBar(root: Frame)
	local panel = Theme.Panel(root, {
		Name = "Capture",
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 60),
		Size = UDim2.fromOffset(580, 76),
	})
	refs.Capture = panel
	refs.CaptureStroke = panel:FindFirstChildOfClass("UIStroke")
	refs.CaptureTitle = Theme.Label(panel, "⭐ FROZEN STAR PLAZA ⭐  Unclaimed", {
		Size = UDim2.new(1, -20, 0, 28),
		Position = UDim2.fromOffset(10, 4),
		TextColor3 = Colors.Gold,
	})

	local bar = Theme.Make("Frame", {
		Name = "Bar",
		Size = UDim2.new(1, -24, 0, 30),
		Position = UDim2.fromOffset(12, 36),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BorderSizePixel = 0,
		ClipsDescendants = true,
		Parent = panel,
	})
	Theme.Corner(bar, 10)
	Theme.Stroke(bar, Colors.Snow, 2)
	Theme.CandyStripes(bar, 9, 30, Color3.fromRGB(60, 66, 110), Color3.fromRGB(44, 48, 86))

	local segments = Theme.Make("Frame", {
		Name = "Segments",
		BackgroundTransparency = 1,
		Size = UDim2.fromScale(1, 1),
		Parent = bar,
	})
	Theme.Make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = segments,
	})
	refs.CaptureSegments = segments
	refs.CaptureEmpty = Theme.Label(bar, "No armies in the plaza yet", {
		Font = Theme.BodyFont,
		TextColor3 = Colors.Ice,
		Size = UDim2.new(1, 0, 1, -6),
		Position = UDim2.fromOffset(0, 3),
		ZIndex = 3,
	})
end

local function buildCashPanel(root: Frame)
	local panel = Theme.Panel(root, {
		Name = "Cash",
		Position = UDim2.fromOffset(12, 64),
		Size = UDim2.fromOffset(260, 124),
	})
	refs.Cash = panel
	local stripe = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 8),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BorderSizePixel = 0,
		Parent = panel,
	})
	Theme.Corner(stripe, 6)
	Theme.CandyStripes(stripe, 9, 0)

	refs.CashLabel = Theme.Label(panel, "🍬 0", {
		Size = UDim2.new(1, -20, 0, 46),
		Position = UDim2.fromOffset(10, 12),
		TextColor3 = Colors.Gold,
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	refs.CashScale = Theme.Make("UIScale", { Parent = refs.CashLabel })
	refs.ArmyLabel = Theme.Label(panel, "⚔ Army 0/8", {
		Size = UDim2.new(1, -20, 0, 24),
		Position = UDim2.fromOffset(10, 60),
		Font = Theme.BodyFont,
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	refs.LevelLabel = Theme.Label(panel, "⭐ Level 1", {
		Size = UDim2.new(0.45, 0, 0, 22),
		Position = UDim2.fromOffset(10, 90),
		Font = Theme.BodyFont,
		TextColor3 = Colors.Ice,
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local xpBack = Theme.Make("Frame", {
		Size = UDim2.new(0.5, -10, 0, 12),
		Position = UDim2.new(0.5, 0, 0, 96),
		BackgroundColor3 = Colors.Black,
		BorderSizePixel = 0,
		Parent = panel,
	})
	Theme.Corner(xpBack, 6)
	refs.XPFill = Theme.Make("Frame", {
		Size = UDim2.fromScale(0, 1),
		BackgroundColor3 = Colors.Green,
		BorderSizePixel = 0,
		Parent = xpBack,
	})
	Theme.Corner(refs.XPFill, 6)
end

local function buildLeaderboard(root: Frame)
	local panel = Theme.Panel(root, {
		Name = "Leaderboard",
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, -12, 0, 64),
		Size = UDim2.fromOffset(260, 60),
		AutomaticSize = Enum.AutomaticSize.Y,
	})
	Theme.Make("UIPadding", {
		PaddingTop = UDim.new(0, 6),
		PaddingBottom = UDim.new(0, 8),
		PaddingLeft = UDim.new(0, 8),
		PaddingRight = UDim.new(0, 8),
		Parent = panel,
	})
	Theme.Make("UIListLayout", {
		Padding = UDim.new(0, 4),
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = panel,
	})
	Theme.Label(panel, "🏆 NICE LIST 🏆", {
		Size = UDim2.new(1, 0, 0, 28),
		TextColor3 = Colors.Gold,
		LayoutOrder = 0,
	})
	refs.Leaderboard = panel
end

local lastLeaderboardKey = ""

local function setLeaderboard(list, controllerId: number)
	local parts = { tostring(controllerId) }
	for _, entry in ipairs(list or {}) do
		table.insert(parts, tostring(entry.UserId) .. ":" .. tostring(entry.Points) .. ":" .. tostring(entry.Name))
	end
	local key = table.concat(parts, "|")
	if key == lastLeaderboardKey then
		return -- nothing changed, don't rebuild the rows
	end
	lastLeaderboardKey = key
	local panel = refs.Leaderboard
	for _, child in ipairs(panel:GetChildren()) do
		if child.Name == "Row" then
			child:Destroy()
		end
	end
	for i, entry in ipairs(list or {}) do
		if i > 8 then
			break
		end
		local isMe = entry.UserId == player.UserId
		local row = Theme.Make("Frame", {
			Name = "Row",
			Size = UDim2.new(1, 0, 0, 28),
			BackgroundColor3 = Colors.Night,
			BackgroundTransparency = 0.4,
			LayoutOrder = i,
			Parent = panel,
		})
		Theme.Corner(row, 8)
		if isMe then
			Theme.Stroke(row, Colors.Gold, 1.5)
		end
		local dot = Theme.Make("Frame", {
			Size = UDim2.fromOffset(16, 16),
			Position = UDim2.new(0, 6, 0.5, -8),
			BackgroundColor3 = entry.Color or Colors.Snow,
			Parent = row,
		})
		Theme.Corner(dot, 8)
		local star = ""
		if entry.UserId == controllerId then
			star = "⭐ "
		end
		if entry.VIP then
			star ..= "👑 "
		end
		Theme.Label(row, star .. tostring(entry.Name), {
			Size = UDim2.new(1, -96, 1, -6),
			Position = UDim2.fromOffset(28, 3),
			Font = Theme.BodyFont,
			TextXAlignment = Enum.TextXAlignment.Left,
			TextColor3 = entry.Color or Colors.Snow,
		})
		Theme.Label(row, Util.FormatNumber(entry.Points or 0), {
			Size = UDim2.new(0, 60, 1, -6),
			Position = UDim2.new(1, -66, 0, 3),
			TextXAlignment = Enum.TextXAlignment.Right,
			TextColor3 = Colors.Gold,
		})
	end
end

local function buildMenuButtons(root: Frame)
	local bar = Theme.Make("Frame", {
		Name = "Menu",
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -14),
		Size = UDim2.fromOffset(7 * 94, 92),
		BackgroundTransparency = 1,
		Parent = root,
	})
	Theme.Make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Padding = UDim.new(0, 10),
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = bar,
	})
	local buttons = {
		{ "Barracks", "⚔️", "Army", Colors.Red },
		{ "Upgrades", "🔧", "Upgrades", Colors.Green },
		{ "Daily", "🎁", "Gift", Colors.DarkGold },
		{ "Quests", "📜", "Quests", Colors.DarkGreen },
		{ "Shop", "🎅", "Shop", Colors.Purple },
		{ "Event", "❄️", "Festival", Color3.fromRGB(60, 130, 200) },
		{ "Settings", "⚙️", "Settings", Colors.NightLight },
	}
	for i, info in ipairs(buttons) do
		local panelName, icon, label, color = info[1], info[2], info[3], info[4]
		local button = Theme.Button(bar, "", color, function()
			Client.ShopUI:Toggle(panelName)
		end, {
			Name = panelName .. "Button",
			Size = UDim2.fromOffset(84, 84),
			LayoutOrder = i,
		})
		refs.MenuButtons = refs.MenuButtons or {}
		refs.MenuButtons[panelName] = button
		Theme.Label(button, icon, {
			Size = UDim2.new(1, 0, 0.62, 0),
			Font = Theme.BodyFont,
		})
		Theme.Label(button, label, {
			Size = UDim2.new(1, 0, 0.34, 0),
			Position = UDim2.fromScale(0, 0.64),
		})
		if panelName == "Daily" or panelName == "Quests" then
			local badge = Theme.Make("Frame", {
				Name = "Badge",
				Size = UDim2.fromOffset(26, 26),
				Position = UDim2.new(1, -16, 0, -10),
				BackgroundColor3 = Colors.Red,
				Visible = false,
				ZIndex = 5,
				Parent = button,
			})
			Theme.Corner(badge, 13)
			Theme.Stroke(badge, Colors.Snow, 2)
			Theme.Label(badge, "!", { ZIndex = 6 })
			refs[panelName .. "Badge"] = badge
		end
	end
end

local function buildBanner(root: Frame)
	local banner = Theme.Panel(root, {
		Name = "Banner",
		AnchorPoint = Vector2.new(0.5, 0.5),
		Position = UDim2.fromScale(0.5, 0.4),
		Size = UDim2.fromOffset(760, 180),
		Visible = false,
		ZIndex = 20,
	})
	refs.BannerStroke = banner:FindFirstChildOfClass("UIStroke")
	if refs.BannerStroke then
		refs.BannerStroke.Thickness = 5
	end
	refs.BannerScale = Theme.Make("UIScale", { Parent = banner })
	local stripe = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 14),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BorderSizePixel = 0,
		ZIndex = 21,
		Parent = banner,
	})
	Theme.Corner(stripe, 8)
	Theme.CandyStripes(stripe, 9, 0)
	refs.BannerTitle = Theme.Label(banner, "", {
		Size = UDim2.new(1, -30, 0, 84),
		Position = UDim2.fromOffset(15, 22),
		TextColor3 = Colors.Gold,
		ZIndex = 21,
	})
	refs.BannerSubtitle = Theme.Label(banner, "", {
		Size = UDim2.new(1, -40, 0, 54),
		Position = UDim2.fromOffset(20, 110),
		Font = Theme.BodyFont,
		ZIndex = 21,
	})
	refs.Banner = banner
end

--------------------------------------------------------------------------
-- Live updates
--------------------------------------------------------------------------
local displayedCash = 0
local cashValue = Instance.new("NumberValue")

local lastCashTarget = 0

local function updateCash()
	local target = player:GetAttribute("Cash") or 0
	TweenService:Create(cashValue, TweenInfo.new(0.5, Enum.EasingStyle.Quad), { Value = target }):Play()
	-- Pop + color flash: green when earning, red when spending.
	local label = refs.CashLabel
	local scale = refs.CashScale
	if label and scale and target ~= lastCashTarget then
		local flash = Color3.fromRGB(120, 255, 140)
		if target < lastCashTarget then
			flash = Color3.fromRGB(255, 110, 110)
		end
		label.TextColor3 = flash
		scale.Scale = 1.15
		TweenService:Create(scale, TweenInfo.new(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
		TweenService:Create(label, TweenInfo.new(0.45), { TextColor3 = Colors.Gold }):Play()
	end
	lastCashTarget = target
end

local function updateArmy()
	local used = player:GetAttribute("UnitSlots") or 0
	local cap = player:GetAttribute("UnitCap") or Config.Units.BaseCap
	local queued = player:GetAttribute("QueueCount") or 0
	local text = "⚔ Army " .. used .. "/" .. cap
	if queued > 0 then
		text ..= "   ⏳ " .. queued .. " queued"
	end
	refs.ArmyLabel.Text = text
end

local function updateLevel()
	local level = player:GetAttribute("Level") or 1
	local xp = player:GetAttribute("XP") or 0
	local nextXp = player:GetAttribute("XPNext") or Config.XPForLevel(level)
	refs.LevelLabel.Text = "⭐ Level " .. level
	TweenService:Create(refs.XPFill, TweenInfo.new(0.4), { Size = UDim2.fromScale(math.clamp(xp / math.max(1, nextXp), 0, 1), 1) }):Play()
end

local function updateTimer()
	local gameState = Remotes.GameState()
	local state = gameState:GetAttribute("State")
	local timeLeft = gameState:GetAttribute("TimeLeft") or 0
	local round = gameState:GetAttribute("Round") or 0
	local label = refs.TimerLabel
	label.TextColor3 = Colors.Snow
	if state == "Waiting" then
		label.Text = "❄ Waiting for elves… ❄"
	elseif state == "Intermission" then
		label.Text = "🎄 Next round in " .. Util.FormatTime(timeLeft)
		if timeLeft <= 5 and timeLeft > 0 then
			Client.MusicController:Play("Tick")
		end
	elseif state == "Playing" then
		label.Text = "🎄 Round " .. round .. " • " .. Util.FormatTime(timeLeft)
		if timeLeft <= 60 then
			label.TextColor3 = Colors.Gold
		end
		if timeLeft <= 10 and timeLeft > 0 then
			Client.MusicController:Play("Tick")
		end
	elseif state == "Ending" then
		label.Text = "🏆 Merry Victory! 🏆"
	end
end

local function onZoneUpdate(state)
	if type(state) ~= "table" then
		return
	end
	lastZoneState = state
	local title = refs.CaptureTitle
	local stroke = refs.CaptureStroke
	if state.ControllerId and state.ControllerId ~= 0 then
		local ccolor = typeof(state.ControllerColor) == "Color3" and state.ControllerColor or Colors.Gold
		title.Text = "⭐ " .. tostring(state.ControllerName or "Someone") .. " controls the plaza! ⭐"
		title.TextColor3 = ccolor
		stroke.Color = ccolor
	elseif state.Contested then
		title.Text = "❄ CONTESTED! Snowball fight! ❄"
		title.TextColor3 = Colors.Snow
		stroke.Color = Colors.Snow
	else
		title.Text = "⭐ FROZEN STAR PLAZA ⭐  Unclaimed"
		title.TextColor3 = Colors.Gold
		stroke.Color = Colors.Gold
	end

	-- Segments sized by each army's share of the plaza: one segment per army, created once and then updated in
	-- place (size, colour, label, order). Nothing is touched unless a unit count actually changed.
	local segments = refs.CaptureSegments
	local counts = {}
	local segmentParts = {}
	for _, entry in ipairs(state.Counts or {}) do
		if type(entry) == "table" and type(entry.UserId) == "number" and type(entry.Count) == "number" and entry.Count > 0 then
			table.insert(counts, entry)
		end
	end
	-- Stable order: the server sorts by count only, so two armies with the same count could swap places
	-- from one update to the next (changing the key and making the segments jump). Tie-break by UserId.
	table.sort(counts, function(a, b)
		if a.Count ~= b.Count then
			return a.Count > b.Count
		end
		return a.UserId < b.UserId
	end)
	for i, entry in ipairs(counts) do
		segmentParts[i] = tostring(entry.UserId) .. ":" .. tostring(entry.Count)
	end
	local segmentKey = table.concat(segmentParts, "|")
	if segmentKey ~= refs.LastSegmentKey then
		refs.LastSegmentKey = segmentKey
		refs.SegmentPool = refs.SegmentPool or {}
		local pool = refs.SegmentPool
		local total = 0
		for _, entry in ipairs(counts) do
			total += entry.Count
		end
		refs.CaptureEmpty.Visible = total == 0
		local seen = {}
		for i, entry in ipairs(counts) do
			local color = typeof(entry.Color) == "Color3" and entry.Color or Colors.Snow
			local seg = pool[entry.UserId]
			if not seg then
				local frame = Theme.Make("Frame", { BorderSizePixel = 0, Parent = segments })
				local gradient = Theme.Gradient(frame, Util.Brighten(color, 0.3), Util.Darken(color, 0.2), 90)
				local label = Theme.Label(frame, "", { Font = Theme.BodyFont, Size = UDim2.new(1, -6, 1, -6), Position = UDim2.fromOffset(3, 3) })
				seg = { Frame = frame, Gradient = gradient, Label = label }
				pool[entry.UserId] = seg
			end
			seen[entry.UserId] = true
			seg.Frame.Visible = true
			seg.Frame.LayoutOrder = i
			seg.Frame.Size = UDim2.fromScale(entry.Count / total, 1)
			if seg.Color ~= color then
				seg.Color = color
				seg.Frame.BackgroundColor3 = color
				if seg.Gradient and seg.Gradient:IsA("UIGradient") then
					seg.Gradient.Color = ColorSequence.new(Util.Brighten(color, 0.3), Util.Darken(color, 0.2))
				end
			end
			seg.Label.Visible = entry.Count / total > 0.12
			seg.Label.Text = tostring(entry.Name or "?") .. " " .. entry.Count
		end
		-- armies no longer in the plaza: hide (kept for when they come back); gone players' segments are freed
		for userId, seg in pairs(pool) do
			if not seen[userId] then
				if Players:GetPlayerByUserId(userId) then
					seg.Frame.Visible = false
				else
					seg.Frame:Destroy()
					pool[userId] = nil
				end
			end
		end
	end

	setLeaderboard(state.Leaderboard, state.ControllerId or 0)
end

local function onRoundEnded(results)
	if type(results) ~= "table" then
		return
	end
	local names = results.WinnerNames or {}
	local title, subtitle
	if #names == 0 then
		title = "❄ No winner this round! ❄"
		subtitle = "Nobody held the Frozen Star Plaza. Merry Christmas anyway!"
	else
		title = "🏆 " .. table.concat(names, " & ") .. " WINS! 🏆"
		subtitle = "Merry Christmas! " .. Util.FormatNumber(results.Points or 0) .. " points • Bonus Candy Cash in the stocking 🧦"
	end
	UIController:ShowBanner(title, subtitle, results.WinnerColor, Config.Round.EndCelebration - 2)
	Client.MusicController:Play("Victory")
	if results.Leaderboard then
		setLeaderboard(results.Leaderboard, 0)
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function UIController:Init(client)
	Client = client
	pcall(function()
		StarterGui:SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, false) -- we have our own Nice List
	end)

	local _, root = self:CreateScaledGui("SWW_HUD", 5)
	buildTimer(root)
	buildCaptureBar(root)
	buildCashPanel(root)
	buildLeaderboard(root)

	-- Menu buttons, toasts and banners sit ABOVE the pop-up windows
	-- (DisplayOrder 10) so feedback stays visible and menus can switch directly.
	local _, overlay = self:CreateScaledGui("SWW_Overlay", 20)
	refs.Overlay = overlay
	buildMenuButtons(overlay)
	buildBanner(overlay)

	refs.Toasts = Theme.Make("Frame", {
		Name = "Toasts",
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 146),
		Size = UDim2.fromOffset(520, 300),
		BackgroundTransparency = 1,
		Parent = overlay,
	})
	Theme.Make("UIListLayout", {
		Padding = UDim.new(0, 6),
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = refs.Toasts,
	})

	applyScale()

	cashValue.Changed:Connect(function(value)
		displayedCash = value
		refs.CashLabel.Text = "🍬 " .. Util.FormatNumber(displayedCash)
	end)
end

function UIController:Start()
	-- One ViewportSize connection, moved to the new camera when CurrentCamera is replaced.
	local viewportConnection: RBXScriptConnection? = nil
	local function watchCamera()
		if viewportConnection then
			viewportConnection:Disconnect()
			viewportConnection = nil
		end
		local camera = Workspace.CurrentCamera
		if camera then
			viewportConnection = camera:GetPropertyChangedSignal("ViewportSize"):Connect(applyScale)
		end
		applyScale()
	end
	watchCamera()
	Workspace:GetPropertyChangedSignal("CurrentCamera"):Connect(watchCamera)
	-- The top bar inset is often still 0 when the HUD is built (and changes when the Roblox top bar
	-- changes), so re-place the top-left / top-right panels when it updates.
	pcall(function()
		GuiService:GetPropertyChangedSignal("TopbarInset"):Connect(applyScale)
	end)

	for _, attribute in ipairs({ "Cash" }) do
		player:GetAttributeChangedSignal(attribute):Connect(updateCash)
	end
	for _, attribute in ipairs({ "UnitSlots", "UnitCap", "QueueCount" }) do
		player:GetAttributeChangedSignal(attribute):Connect(updateArmy)
	end
	for _, attribute in ipairs({ "Level", "XP", "XPNext" }) do
		player:GetAttributeChangedSignal(attribute):Connect(updateLevel)
	end
	player:GetAttributeChangedSignal("DailyReady"):Connect(function()
		refs.DailyBadge.Visible = player:GetAttribute("DailyReady") == true
	end)
	refs.DailyBadge.Visible = player:GetAttribute("DailyReady") == true
	local function updateQuestBadge()
		refs.QuestsBadge.Visible = (player:GetAttribute("QuestsReady") or 0) > 0
	end
	player:GetAttributeChangedSignal("QuestsReady"):Connect(updateQuestBadge)
	updateQuestBadge()
	updateCash()
	updateArmy()
	updateLevel()

	local gameState = Remotes.GameState()
	for _, attribute in ipairs({ "State", "TimeLeft", "Round" }) do
		gameState:GetAttributeChangedSignal(attribute):Connect(updateTimer)
	end
	gameState:GetAttributeChangedSignal("State"):Connect(function()
		if gameState:GetAttribute("State") == "Playing" then
			self:ShowBanner(
				"🎄 ROUND " .. tostring(gameState:GetAttribute("Round")) .. " 🎄",
				"Ho Ho Ho! Build your workshop, raise an army, capture the Frozen Star Plaza!",
				Colors.Gold,
				4
			)
		end
	end)
	updateTimer()

	Remotes.Event("Notify").OnClientEvent:Connect(function(data)
		self:Notify(data)
	end)

	-- [VIP] chat tag (TextChatService). Purely visual; VIP is set by the server.
	pcall(function()
		local TextChatService = game:GetService("TextChatService")
		TextChatService.OnIncomingMessage = function(message: TextChatMessage)
			local properties = Instance.new("TextChatMessageProperties")
			local source = message.TextSource
			local sender = source and Players:GetPlayerByUserId(source.UserId)
			if sender and sender:GetAttribute("VIP") then
				properties.PrefixText = "<font color='#FFD24A'>[👑 VIP]</font> " .. message.PrefixText
			end
			return properties
		end
	end)
	Remotes.Event("ZoneUpdate").OnClientEvent:Connect(onZoneUpdate)
	Remotes.Event("RoundEnded").OnClientEvent:Connect(onRoundEnded)
end

-- The bottom menu button for a panel (the tutorial makes it pulse).
function UIController:GetMenuButton(panelName: string): TextButton?
	return refs.MenuButtons and refs.MenuButtons[panelName]
end

-- The overlay root (above pop-up windows) for other modules' widgets.
function UIController:GetOverlay(): Frame?
	return refs.Overlay
end

-- Latest capture state (other modules may read it).
function UIController:GetZoneState()
	return lastZoneState
end

return UIController
