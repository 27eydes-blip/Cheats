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

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))
local Util = require(Shared:WaitForChild("Util", 20))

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

local function applyScale()
	local scale = computeScale()
	for _, entry in ipairs(scaledRoots) do
		entry.Scale.Scale = scale
		-- Grow the root so after scaling it still covers the whole screen.
		entry.Root.Size = UDim2.fromScale(1 / scale, 1 / scale)
	end
	local top = belowTopbar(scale)
	if refs.Cash then
		refs.Cash.Position = UDim2.fromOffset(12, top)
	end
	-- Social buttons sit to the RIGHT of the cash panel: top of the screen,
	-- clear of the phone thumbstick zone (bottom-left two-thirds).
	-- When the centred 580-wide capture bar reaches over that spot (every
	-- 16:9 / 4:3 screen below the scale clamp), drop the block under the bar.
	if refs.SocialAnchor then
		local socialY = top
		local camera = Workspace.CurrentCamera
		if camera and camera.ViewportSize.X / scale / 2 - 290 < 282 + 136 + 8 then
			socialY = math.max(top, 60 + 76 + 8)
		end
		refs.SocialAnchor.Position = UDim2.fromOffset(12 + 260 + 10, socialY)
	end
	if refs.Leaderboard then
		refs.Leaderboard.Position = UDim2.new(1, -12, 0, top)
	end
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
		Parent = player:WaitForChild("PlayerGui", 20),
	})
	-- Keep clear of phone notches / rounded corners (top bar handled by belowTopbar).
	pcall(function()
		gui.ScreenInsets = Enum.ScreenInsets.DeviceSafeInsets
	end)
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

-- True while the main menu or the intro flyover owns the screen: the HUD is
-- hidden and toasts / banners / cash fly-ups must not draw over the menu.
local function menuBusy(): boolean
	return Client ~= nil and Client.MainMenu ~= nil and Client.MainMenu:IsBusy()
end

-- Toasts that arrived while the menu was busy, replayed when it closes.
local pendingToasts = {}

function UIController:Notify(data)
	if type(data) ~= "table" then
		return
	end
	-- While the main menu / intro owns the screen, hold toasts back (they
	-- would cover the game title) and show them once the menu is gone.
	if menuBusy() then
		table.insert(pendingToasts, data)
		if #pendingToasts > 4 then
			table.remove(pendingToasts, 1)
		end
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
	if not banner or menuBusy() then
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
	-- Phones/tablets: smaller buttons, shifted right so the bar sits between
	-- the dynamic thumbstick (left ~40%) and the jump button (bottom right).
	local touch = Client.GraphicsSettings:IsMobile()
	local buttonSize, gap, centerX = 84, 10, 0.5
	if touch then
		buttonSize, gap, centerX = 72, 6, 0.6
	end
	local bar = Theme.Make("Frame", {
		Name = "Menu",
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(centerX, 0, 1, -14),
		Size = UDim2.fromOffset(7 * (buttonSize + gap), buttonSize + 8),
		BackgroundTransparency = 1,
		Parent = root,
	})
	refs.Menu = bar
	Theme.Make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Padding = UDim.new(0, gap),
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
			Size = UDim2.fromOffset(buttonSize, buttonSize),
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

-- CASH POPUPS: earned Candy Cash flies from your character to the cash
-- counter as little candies (with a "+🍬 N" pop), then the counter bumps.
-- Low graphics: one candy. Own unscaled ScreenGui so pixel maths is simple.
local flyGui: ScreenGui? = nil
local lastFly = 0

local function flyCash(amount: number)
	local now = os.clock()
	if now - lastFly < 0.25 or not refs.CashLabel then
		return
	end
	lastFly = now
	local camera = Workspace.CurrentCamera
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not camera or not root or not root:IsA("BasePart") then
		return
	end
	local screen, onScreen = camera:WorldToViewportPoint(root.Position + Vector3.new(0, 2.5, 0))
	if not onScreen then
		return
	end
	if not flyGui then
		local made = Instance.new("ScreenGui")
		made.Name = "SWW_CashFly"
		made.IgnoreGuiInset = true
		made.ResetOnSpawn = false
		made.DisplayOrder = 18
		made.Parent = player:WaitForChild("PlayerGui")
		flyGui = made
	end
	local start = Vector2.new(screen.X, screen.Y)
	-- flyGui is unscaled, so size the pop and candies with the HUD scale
	-- (otherwise they are huge on phones).
	local s = computeScale()
	local label = refs.CashLabel
	-- AbsolutePosition is measured from below the Roblox top bar, but this
	-- gui ignores the inset (and the start point is true screen space).
	local inset = GuiService:GetGuiInset()
	local target = label.AbsolutePosition + inset + Vector2.new(40, label.AbsoluteSize.Y / 2)

	local pop = Instance.new("TextLabel")
	pop.AnchorPoint = Vector2.new(0.5, 0.5)
	pop.Position = UDim2.fromOffset(start.X, start.Y - 30 * s)
	pop.Size = UDim2.fromOffset(160 * s, 40 * s)
	pop.BackgroundTransparency = 1
	pop.Font = Theme.Font
	pop.TextScaled = true
	pop.Text = "+🍬 " .. Util.FormatNumber(amount)
	pop.TextColor3 = Color3.fromRGB(140, 255, 150)
	pop.TextStrokeTransparency = 0
	pop.Parent = flyGui
	TweenService:Create(pop, TweenInfo.new(0.8, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Position = UDim2.fromOffset(start.X, start.Y - 80 * s),
		TextTransparency = 1,
		TextStrokeTransparency = 1,
	}):Play()
	game:GetService("Debris"):AddItem(pop, 0.85)

	local low = Client.GraphicsSettings.Quality == "Low"
	local coins = low and 1 or math.clamp(2 + math.floor(amount / 150), 2, 6)
	for i = 1, coins do
		local coin = Instance.new("TextLabel")
		coin.AnchorPoint = Vector2.new(0.5, 0.5)
		coin.Size = UDim2.fromOffset(34 * s, 34 * s)
		coin.BackgroundTransparency = 1
		coin.TextScaled = true
		coin.Text = "🍬"
		local jitter = Vector2.new(math.random(-40, 40), math.random(-30, 10)) * s
		coin.Position = UDim2.fromOffset(start.X + jitter.X, start.Y + jitter.Y)
		coin.Parent = flyGui
		local delay = (i - 1) * 0.06
		task.delay(delay, function()
			local tween = TweenService:Create(coin, TweenInfo.new(0.55, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
				Position = UDim2.fromOffset(target.X, target.Y),
				Size = UDim2.fromOffset(22 * s, 22 * s),
				Rotation = math.random(-180, 180),
			})
			tween:Play()
			tween.Completed:Connect(function()
				coin:Destroy()
				if i == 1 then
					Client.MusicController:Play("CashFly")
				end
				if refs.CashScale then
					refs.CashScale.Scale = 1.12
					TweenService:Create(refs.CashScale, TweenInfo.new(0.2, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
				end
			end)
		end)
	end
end

local function updateCash()
	local target = player:GetAttribute("Cash") or 0
	local gained = target - lastCashTarget
	if gained > 0 and gained < 1e6 and Remotes.GameState():GetAttribute("State") == "Playing" and not menuBusy() then
		flyCash(gained)
	end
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
		title.Text = "⭐ " .. state.ControllerName .. " controls the plaza! ⭐"
		title.TextColor3 = state.ControllerColor
		stroke.Color = state.ControllerColor
	elseif state.Contested then
		title.Text = "❄ CONTESTED! Snowball fight! ❄"
		title.TextColor3 = Colors.Snow
		stroke.Color = Colors.Snow
	else
		title.Text = "⭐ FROZEN STAR PLAZA ⭐  Unclaimed"
		title.TextColor3 = Colors.Gold
		stroke.Color = Colors.Gold
	end

	-- Segments sized by each army's share of the plaza.
	local segments = refs.CaptureSegments
	local segmentParts = {}
	for _, entry in ipairs(state.Counts or {}) do
		table.insert(segmentParts, tostring(entry.UserId) .. ":" .. tostring(entry.Count))
	end
	local segmentKey = table.concat(segmentParts, "|")
	if segmentKey == refs.LastSegmentKey then
		setLeaderboard(state.Leaderboard, state.ControllerId or 0)
		return
	end
	refs.LastSegmentKey = segmentKey
	for _, child in ipairs(segments:GetChildren()) do
		if child:IsA("Frame") then
			child:Destroy()
		end
	end
	local total = 0
	for _, entry in ipairs(state.Counts or {}) do
		total += entry.Count
	end
	refs.CaptureEmpty.Visible = total == 0
	for i, entry in ipairs(state.Counts or {}) do
		local segment = Theme.Make("Frame", {
			Size = UDim2.fromScale(entry.Count / total, 1),
			BackgroundColor3 = entry.Color,
			BorderSizePixel = 0,
			LayoutOrder = i,
			Parent = segments,
		})
		Theme.Gradient(segment, Util.Brighten(entry.Color, 0.3), Util.Darken(entry.Color, 0.2), 90)
		if entry.Count / total > 0.12 then
			Theme.Label(segment, entry.Name .. " " .. entry.Count, {
				Font = Theme.BodyFont,
				Size = UDim2.new(1, -6, 1, -6),
				Position = UDim2.fromOffset(3, 3),
			})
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

	local hudGui, root = self:CreateScaledGui("SWW_HUD", 5)
	refs.HudGui = hudGui
	buildTimer(root)
	buildCaptureBar(root)
	buildCashPanel(root)
	buildLeaderboard(root)

	-- Menu buttons, toasts and banners sit ABOVE the pop-up windows
	-- (DisplayOrder 10) so feedback stays visible and menus can switch directly.
	local _, overlay = self:CreateScaledGui("SWW_Overlay", 20)
	refs.Overlay = overlay
	refs.SocialAnchor = Theme.Make("Frame", {
		Name = "SocialAnchor",
		Size = UDim2.fromOffset(2 * 64 + 8, 2 * 64 + 8),
		BackgroundTransparency = 1,
		Parent = overlay,
	})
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
	local camera = Workspace.CurrentCamera
	if camera then
		camera:GetPropertyChangedSignal("ViewportSize"):Connect(applyScale)
	end
	-- TopbarInset can read 0 at startup: re-layout when it changes.
	pcall(function()
		GuiService:GetPropertyChangedSignal("TopbarInset"):Connect(applyScale)
	end)
	-- 7: move the chat window to the bottom-left so it doesn't cover the HUD.
	pcall(function()
		local TextChatService = game:GetService("TextChatService")
		local window = TextChatService:FindFirstChildOfClass("ChatWindowConfiguration")
		if window then
			window.VerticalAlignment = Enum.VerticalAlignment.Bottom
		end
	end)
	Workspace:GetPropertyChangedSignal("CurrentCamera"):Connect(function()
		local newCamera = Workspace.CurrentCamera
		if newCamera then
			newCamera:GetPropertyChangedSignal("ViewportSize"):Connect(applyScale)
			applyScale()
		end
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

	-- The main menu / intro flyover owns the screen: hide the HUD, the menu
	-- bar and the social buttons until it is done (they would cover the
	-- menu's tip line and stay clickable while the camera is scripted).
	task.spawn(function()
		local hidden = false
		while true do
			local busy = menuBusy()
			if busy ~= hidden then
				hidden = busy
				refs.HudGui.Enabled = not busy
				refs.Menu.Visible = not busy
				refs.SocialAnchor.Visible = not busy
				if busy then
					self:HideBanner()
				else
					local queued = table.clone(pendingToasts)
					table.clear(pendingToasts)
					for _, d in ipairs(queued) do
						self:Notify(d)
					end
				end
			end
			task.wait(0.1)
		end
	end)
end

-- The bottom menu button for a panel (the tutorial makes it pulse).
function UIController:GetMenuButton(panelName: string): TextButton?
	return refs.MenuButtons and refs.MenuButtons[panelName]
end

-- Current UI scale and the design-space screen height (for layouts that
-- must fit between the Roblox top bar and the menu bar).
function UIController:GetScale(): number
	return computeScale()
end

function UIController:GetTopReserve(): number
	return belowTopbar(computeScale())
end

-- Frame next to the cash panel that SocialClient fills with its buttons.
function UIController:GetSocialAnchor(): Frame?
	return refs.SocialAnchor
end

-- Hides the big center banner right away (e.g. when Results opens).
function UIController:HideBanner()
	bannerToken += 1
	if refs.Banner then
		refs.Banner.Visible = false
	end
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
