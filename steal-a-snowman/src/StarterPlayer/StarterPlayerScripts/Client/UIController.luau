--[[
	UIController  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > UIController

	The phone-first HUD and the tools every other UI module uses:

	  * HUD: big cash counter, income per second, the Blizzard Night /
	    restock countdown banner, the lock timer, and big round buttons.
	  * UI.Make(class, props, children) - builds instances.
	  * UI:Button(...) - chunky button with a press bounce + click sound.
	  * UI:Panel(name, title) / UI:Open(name) / UI:Close() - pop-up windows
	    (the windows themselves are filled in by Client/Panels).
	  * Toasts for S.Notify messages.
	  * UI.Profile - the newest inventory snapshot from the server.

	Everything is scaled from the screen height (UIScale), so the same
	layout fits phones, tablets and monitors.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local UI = {}

local Client
local player = Players.LocalPlayer

UI.Colors = {
	Panel = Color3.fromRGB(28, 34, 66),
	PanelLight = Color3.fromRGB(44, 54, 100),
	Text = Color3.fromRGB(255, 255, 255),
	Dim = Color3.fromRGB(190, 200, 230),
	Red = Color3.fromRGB(214, 48, 49),
	Green = Color3.fromRGB(46, 178, 96),
	Gold = Color3.fromRGB(255, 196, 50),
	Blue = Color3.fromRGB(70, 130, 240),
	Purple = Color3.fromRGB(150, 100, 240),
	Grey = Color3.fromRGB(96, 104, 130),
	Ice = Color3.fromRGB(140, 200, 255),
}
UI.Font = Enum.Font.FredokaOne

UI.Profile = nil :: any
local profileEvent = Instance.new("BindableEvent")
UI.ProfileChanged = profileEvent.Event

local panels: { [string]: any } = {}
local openPanel: string? = nil
local panelEvent = Instance.new("BindableEvent")
UI.PanelOpened = panelEvent.Event -- (name, data)

local hud: any = {}
local toastHolder: Frame? = nil
local shownCash = 0

--------------------------------------------------------------------------
-- Builders
--------------------------------------------------------------------------
-- UI.Make("Frame", { Size = ... , Parent = x }, { child, child })
function UI.Make(className: string, props: { [string]: any }?, children: { Instance }?): any
	local instance = Instance.new(className)
	local writable: any = instance
	local parent = nil
	if props then
		for key, value in pairs(props) do
			if key == "Parent" then
				parent = value
			else
				writable[key] = value
			end
		end
	end
	if children then
		for _, child in ipairs(children) do
			child.Parent = instance
		end
	end
	if parent then
		instance.Parent = parent
	end
	return instance
end

function UI.Corner(radius: number): UICorner
	return UI.Make("UICorner", { CornerRadius = UDim.new(0, radius) })
end

function UI.Stroke(color: Color3, thickness: number): UIStroke
	return UI.Make("UIStroke", { Color = color, Thickness = thickness, ApplyStrokeMode = Enum.ApplyStrokeMode.Border })
end

-- A ScreenGui that survives respawns and scales with the screen height.
function UI:Gui(name: string, order: number): ScreenGui
	local gui = UI.Make("ScreenGui", {
		Name = name,
		ResetOnSpawn = false,
		IgnoreGuiInset = true,
		DisplayOrder = order,
		ZIndexBehavior = Enum.ZIndexBehavior.Sibling,
	})
	local scale = UI.Make("UIScale", { Parent = gui })
	local function rescale()
		local camera = workspace.CurrentCamera
		local height = camera and camera.ViewportSize.Y or 720
		scale.Scale = math.clamp(height / 620, 0.6, 1.5)
	end
	rescale()
	local camera = workspace.CurrentCamera
	if camera then
		camera:GetPropertyChangedSignal("ViewportSize"):Connect(rescale)
	end
	gui.Parent = player:WaitForChild("PlayerGui")
	return gui
end

function UI:Label(parent: Instance?, text: string, props: { [string]: any }?): TextLabel
	local label = UI.Make("TextLabel", {
		BackgroundTransparency = 1,
		Font = UI.Font,
		Text = text,
		TextColor3 = UI.Colors.Text,
		TextScaled = true,
		RichText = true,
		Size = UDim2.fromScale(1, 1),
	})
	UI.Make("UITextSizeConstraint", { MaxTextSize = 30, Parent = label })
	if props then
		local writable: any = label
		for key, value in pairs(props) do
			if key == "MaxTextSize" then
				label.UITextSizeConstraint.MaxTextSize = value
			else
				writable[key] = value
			end
		end
	end
	label.Parent = parent
	return label
end

-- A chunky button: rounded, dark outline, press bounce, click sound.
function UI:Button(parent: Instance?, text: string, color: Color3, onClick: (() -> ())?, props: { [string]: any }?): TextButton
	local button = UI.Make("TextButton", {
		AutoButtonColor = false,
		BackgroundColor3 = color,
		Font = UI.Font,
		Text = text,
		TextColor3 = UI.Colors.Text,
		TextScaled = true,
		RichText = true,
		Size = UDim2.fromOffset(140, 48),
	}, {
		UI.Corner(14),
		UI.Stroke(Util.Darken(color, 0.45), 3),
		UI.Make("UITextSizeConstraint", { MaxTextSize = 24 }),
		UI.Make("UIPadding", { PaddingLeft = UDim.new(0, 8), PaddingRight = UDim.new(0, 8), PaddingTop = UDim.new(0, 4), PaddingBottom = UDim.new(0, 4) }),
	})
	if props then
		local writable: any = button
		for key, value in pairs(props) do
			if key == "MaxTextSize" then
				button.UITextSizeConstraint.MaxTextSize = value
			else
				writable[key] = value
			end
		end
	end
	local pressScale = UI.Make("UIScale", { Parent = button })
	button.MouseButton1Down:Connect(function()
		TweenService:Create(pressScale, TweenInfo.new(0.06), { Scale = 0.92 }):Play()
	end)
	local function release()
		TweenService:Create(pressScale, TweenInfo.new(0.18, Enum.EasingStyle.Back), { Scale = 1 }):Play()
	end
	button.MouseButton1Up:Connect(release)
	button.MouseLeave:Connect(release)
	button.Activated:Connect(function()
		Client.SoundController:Play("Click")
		if onClick then
			local ok, err = pcall(onClick)
			if not ok then
				warn("[SAS] UIController (Client/UIController.luau): button '" .. text .. "' failed: " .. tostring(err))
			end
		end
	end)
	button.Parent = parent
	return button
end

--------------------------------------------------------------------------
-- Panels (pop-up windows)
--------------------------------------------------------------------------
-- Creates a hidden window. Returns its content frame (a ScrollingFrame with
-- a vertical list layout). Client/Panels fills it in.
function UI:Panel(name: string, title: string): ScrollingFrame
	local frame = UI.Make("Frame", {
		Name = name,
		AnchorPoint = Vector2.new(0.5, 0.5),
		Position = UDim2.fromScale(0.5, 0.52),
		Size = UDim2.fromOffset(520, 440),
		BackgroundColor3 = UI.Colors.Panel,
		Visible = false,
		Parent = hud.PanelGui,
	}, { UI.Corner(22), UI.Stroke(Color3.fromRGB(255, 255, 255), 4) })
	local titleLabel = UI:Label(frame, title, { Size = UDim2.new(1, -80, 0, 50), Position = UDim2.fromOffset(20, 8), TextXAlignment = Enum.TextXAlignment.Left, MaxTextSize = 34 })
	UI:Button(frame, "✕", UI.Colors.Red, function()
		UI:Close()
	end, { Size = UDim2.fromOffset(52, 48), Position = UDim2.new(1, -62, 0, 8) })
	local content = UI.Make("ScrollingFrame", {
		Name = "Content",
		Position = UDim2.fromOffset(14, 64),
		Size = UDim2.new(1, -28, 1, -78),
		BackgroundTransparency = 1,
		BorderSizePixel = 0,
		ScrollBarThickness = 8,
		CanvasSize = UDim2.new(),
		Parent = frame,
	})
	-- The canvas is sized by hand: AutomaticCanvasSize is unreliable under a
	-- UIScale. AbsoluteContentSize is in screen pixels, the canvas in unscaled ones.
	local layout = UI.Make("UIListLayout", { Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder, Parent = content })
	local function resize()
		local guiScale = hud.PanelGui:FindFirstChildOfClass("UIScale")
		local factor = guiScale and math.min(1, guiScale.Scale) or 1
		content.CanvasSize = UDim2.fromOffset(0, layout.AbsoluteContentSize.Y / math.max(0.1, factor) + 12)
	end
	layout:GetPropertyChangedSignal("AbsoluteContentSize"):Connect(resize)
	resize()
	panels[name] = { Frame = frame, Content = content, Title = titleLabel }
	return content
end

function UI:GetPanel(name: string): any
	return panels[name]
end

function UI:IsOpen(name: string): boolean
	return openPanel == name
end

function UI:Close()
	if openPanel and panels[openPanel] then
		panels[openPanel].Frame.Visible = false
	end
	openPanel = nil
	panelEvent:Fire(nil, nil)
end

function UI:Open(name: string, data: any)
	local panel = panels[name]
	if not panel then
		return
	end
	if openPanel and openPanel ~= name and panels[openPanel] then
		panels[openPanel].Frame.Visible = false
	end
	openPanel = name
	panel.Frame.Visible = true
	local frame: Frame = panel.Frame
	local pop = frame:FindFirstChild("Pop") or UI.Make("UIScale", { Name = "Pop", Parent = frame })
	pop.Scale = 0.85
	TweenService:Create(pop, TweenInfo.new(0.2, Enum.EasingStyle.Back), { Scale = 1 }):Play()
	Client.SoundController:Play("PanelOpen")
	panelEvent:Fire(name, data)
end

function UI:Toggle(name: string)
	if openPanel == name then
		self:Close()
	else
		self:Open(name)
	end
end

--------------------------------------------------------------------------
-- Toasts
--------------------------------------------------------------------------
local KIND_COLORS = {
	error = UI.Colors.Red,
	success = UI.Colors.Green,
	cash = UI.Colors.Gold,
	steal = Color3.fromRGB(255, 90, 90),
	night = UI.Colors.Ice,
	secret = Color3.fromRGB(120, 230, 215),
	info = UI.Colors.Blue,
}

-- data = { Title, Text, Kind, Sound }
function UI:Toast(data: any)
	local holder = toastHolder
	if not holder or type(data) ~= "table" then
		return
	end
	Client.SoundController:Play(data.Sound)
	-- Keep at most 3 on screen.
	local existing = {}
	for _, child in ipairs(holder:GetChildren()) do
		if child:IsA("Frame") then
			table.insert(existing, child)
		end
	end
	if #existing >= 3 then
		existing[1]:Destroy()
	end
	local color = KIND_COLORS[data.Kind or "info"] or UI.Colors.Blue
	local toast = UI.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 58),
		BackgroundColor3 = UI.Colors.Panel,
		LayoutOrder = math.floor(os.clock() * 100) % 1000000,
		Parent = holder,
	}, { UI.Corner(14), UI.Stroke(color, 3) })
	UI:Label(toast, tostring(data.Title or ""), { Size = UDim2.new(1, -16, 0, 26), Position = UDim2.fromOffset(8, 3), TextColor3 = color, MaxTextSize = 22 })
	UI:Label(toast, tostring(data.Text or ""), { Size = UDim2.new(1, -16, 0, 24), Position = UDim2.fromOffset(8, 30), TextColor3 = UI.Colors.Dim, MaxTextSize = 18 })
	task.delay(3.6, function()
		if toast.Parent then
			local tween = TweenService:Create(toast, TweenInfo.new(0.3), { BackgroundTransparency = 1 })
			tween:Play()
			task.wait(0.3)
			toast:Destroy()
		end
	end)
end

--------------------------------------------------------------------------
-- HUD
--------------------------------------------------------------------------
local function sideButton(parent: Instance, icon: string, text: string, color: Color3, order: number, onClick: () -> ()): TextButton
	local button = UI:Button(parent, icon, color, onClick, { Size = UDim2.fromOffset(64, 64), LayoutOrder = order, MaxTextSize = 34 })
	UI:Label(button, text, { Size = UDim2.new(1, 8, 0, 16), Position = UDim2.new(0, -4, 1, -6), MaxTextSize = 14, TextStrokeTransparency = 0.3 })
	return button
end

local function buildHud()
	hud.Gui = UI:Gui("SAS_HUD", 10)
	hud.PanelGui = UI:Gui("SAS_Panels", 30)

	-- Cash pill (top centre).
	local cash = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 8),
		Size = UDim2.fromOffset(250, 60),
		BackgroundColor3 = UI.Colors.Panel,
		Parent = hud.Gui,
	}, { UI.Corner(20), UI.Stroke(UI.Colors.Gold, 4) })
	hud.Cash = UI:Label(cash, "🍬 0", { Size = UDim2.new(1, -12, 0, 36), Position = UDim2.fromOffset(6, 2), MaxTextSize = 34 })
	hud.Income = UI:Label(cash, "+0/s", { Size = UDim2.new(1, -12, 0, 20), Position = UDim2.fromOffset(6, 37), TextColor3 = UI.Colors.Gold, MaxTextSize = 18 })
	hud.CashScale = UI.Make("UIScale", { Parent = cash })

	-- Banner under the cash: night countdown, restock countdown, lock timer.
	local banner = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 74),
		Size = UDim2.fromOffset(420, 30),
		BackgroundTransparency = 1,
		Parent = hud.Gui,
	}, { UI.Make("UIListLayout", { FillDirection = Enum.FillDirection.Horizontal, HorizontalAlignment = Enum.HorizontalAlignment.Center, Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }) })
	local function chip(order: number, width: number): TextLabel
		local frame = UI.Make("Frame", { Size = UDim2.fromOffset(width, 30), BackgroundColor3 = UI.Colors.Panel, LayoutOrder = order, Parent = banner }, { UI.Corner(12), UI.Stroke(UI.Colors.PanelLight, 2) })
		return UI:Label(frame, "", { MaxTextSize = 17 })
	end
	hud.Night = chip(1, 190)
	hud.Restock = chip(2, 120)
	hud.Lock = chip(3, 96)

	-- Big buttons: left column (things you do) and right column (social).
	local left = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0, 0.5),
		Position = UDim2.new(0, 10, 0.45, 0),
		Size = UDim2.fromOffset(64, 240),
		BackgroundTransparency = 1,
		Parent = hud.Gui,
	}, { UI.Make("UIListLayout", { Padding = UDim.new(0, 18), SortOrder = Enum.SortOrder.LayoutOrder }) })
	sideButton(left, "🏠", "BASE", UI.Colors.Blue, 1, function()
		UI:Toggle("Base")
	end)
	sideButton(left, "🥚", "EGGS", UI.Colors.Green, 2, function()
		UI:Toggle("Eggs")
	end)
	sideButton(left, "🛒", "STORE", UI.Colors.Gold, 3, function()
		UI:Toggle("Store")
	end)

	local right = UI.Make("Frame", {
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, -10, 0, 70),
		Size = UDim2.fromOffset(64, 330),
		BackgroundTransparency = 1,
		Parent = hud.Gui,
	}, { UI.Make("UIListLayout", { Padding = UDim.new(0, 18), SortOrder = Enum.SortOrder.LayoutOrder }) })
	hud.RevengeButton = sideButton(right, "😈", "REVENGE", UI.Colors.Red, 1, function()
		UI:Toggle("Revenge")
	end)
	sideButton(right, "🏆", "TOP", UI.Colors.Purple, 2, function()
		UI:Toggle("Top")
	end)
	sideButton(right, "👥", "INVITE", UI.Colors.Green, 3, function()
		Client.Panels:Invite()
	end)
	sideButton(right, "⚙️", "SETTINGS", UI.Colors.Grey, 4, function()
		UI:Toggle("Settings")
	end)
	hud.RevengeBadge = UI.Make("TextLabel", {
		Size = UDim2.fromOffset(24, 24),
		Position = UDim2.new(1, -14, 0, -8),
		BackgroundColor3 = UI.Colors.Gold,
		Font = UI.Font,
		TextSize = 16,
		TextColor3 = Color3.fromRGB(40, 30, 0),
		Text = "0",
		Visible = false,
		Parent = hud.RevengeButton,
	}, { UI.Corner(12) })

	-- Toasts (top, under the banner).
	toastHolder = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 112),
		Size = UDim2.fromOffset(360, 200),
		BackgroundTransparency = 1,
		Parent = hud.Gui,
	}, { UI.Make("UIListLayout", { Padding = UDim.new(0, 6), SortOrder = Enum.SortOrder.LayoutOrder }) })
end

local function serverNow(): number
	return workspace:GetServerTimeNow()
end

local function updateHud()
	local cash = player:GetAttribute("Cash") or 0
	-- The counter rolls up to the real value.
	if cash > shownCash then
		shownCash += math.max(1, math.ceil((cash - shownCash) * 0.35))
		shownCash = math.min(shownCash, cash)
	else
		shownCash = cash
	end
	hud.Cash.Text = "🍬 " .. Util.Short(shownCash)
	local multiplier = player:GetAttribute("Multiplier") or 1
	hud.Income.Text = string.format("+%s/s%s   📦 %d/%d", Util.Short(player:GetAttribute("Income") or 0), multiplier > 1.001 and string.format("  (x%.1f)", multiplier) or "", player:GetAttribute("SlotsUsed") or 0, player:GetAttribute("Slots") or 0)

	local state = Remotes.GameState()
	local left = math.max(0, (state:GetAttribute("NightPhaseEnds") or 0) - serverNow())
	if state:GetAttribute("Night") then
		hud.Night.Text = "❄️ BLIZZARD NIGHT " .. Util.FormatTime(left) .. "  2x 🍬"
		hud.Night.TextColor3 = UI.Colors.Ice
	else
		hud.Night.Text = "❄️ Blizzard Night in " .. Util.FormatTime(left)
		hud.Night.TextColor3 = left <= Config.Night.WarnSeconds and UI.Colors.Red or UI.Colors.Text
	end
	hud.Restock.Text = "🥚 " .. Util.FormatTime(math.max(0, (state:GetAttribute("RestockAt") or 0) - serverNow()))
	local locked = math.max(0, (player:GetAttribute("LockedUntil") or 0) - serverNow())
	hud.Lock.Text = locked > 0 and ("🔒 " .. Util.FormatTime(locked)) or "🔓 open"
	hud.Lock.TextColor3 = locked > 0 and UI.Colors.Green or UI.Colors.Dim
end

-- A little bounce on the cash pill (purchases, payouts).
function UI:PulseCash()
	local scale: UIScale = hud.CashScale
	if scale then
		scale.Scale = 1.15
		TweenService:Create(scale, TweenInfo.new(0.3, Enum.EasingStyle.Back), { Scale = 1 }):Play()
	end
end

--------------------------------------------------------------------------
-- Profile
--------------------------------------------------------------------------
local function setProfile(snapshot: any)
	if type(snapshot) ~= "table" then
		return
	end
	snapshot.ReceivedAt = os.clock() -- for countdowns (Panels reads UI.Profile, not the event's copy)
	UI.Profile = snapshot
	local revenge = 0
	for _, entry in ipairs(snapshot.Revenge or {}) do
		if entry.Online and entry.Active then
			revenge += 1
		end
	end
	hud.RevengeBadge.Text = tostring(revenge)
	hud.RevengeBadge.Visible = revenge > 0
	profileEvent:Fire(snapshot)
end

-- Asks the server for a fresh snapshot.
function UI:RefreshProfile()
	task.spawn(function()
		local ok, snapshot = pcall(function()
			return Remotes.Function("GetProfile"):InvokeServer()
		end)
		if ok then
			setProfile(snapshot)
		end
	end)
end

function UI:Init(client)
	Client = client
	buildHud()
	-- Roblox's own player list (top right on computers and tablets) would
	-- cover the right-hand buttons. The Top panel replaces it.
	task.spawn(function()
		for _ = 1, 10 do
			local ok = pcall(function()
				game:GetService("StarterGui"):SetCoreGuiEnabled(Enum.CoreGuiType.PlayerList, false)
			end)
			if ok then
				break
			end
			task.wait(1)
		end
	end)
end

function UI:Start()
	Remotes.Event("Notify").OnClientEvent:Connect(function(data)
		UI:Toast(data)
	end)
	Remotes.Event("Profile").OnClientEvent:Connect(setProfile)
	Remotes.Event("OpenPanel").OnClientEvent:Connect(function(name, data)
		if type(name) == "string" then
			UI:Open(name, data)
		end
	end)
	-- A coin sound + bounce for real jumps in cash (not the every-second income).
	local lastCash = player:GetAttribute("Cash") or 0
	player:GetAttributeChangedSignal("Cash"):Connect(function()
		local cash = player:GetAttribute("Cash") or 0
		if cash - lastCash > (player:GetAttribute("Income") or 0) * 3 + 20 then
			Client.SoundController:Play("CashTick")
			UI:PulseCash()
		end
		lastCash = cash
	end)
	task.spawn(function()
		while true do
			local ok, err = pcall(updateHud)
			if not ok then
				warn("[SAS] UIController (Client/UIController.luau): HUD update failed: " .. tostring(err))
				task.wait(2)
			end
			task.wait(0.1)
		end
	end)
	-- The profile arrives when the base is assigned; ask until it does.
	task.spawn(function()
		for _ = 1, 30 do
			if UI.Profile then
				return
			end
			UI:RefreshProfile()
			task.wait(2)
		end
	end)
end

return UI
