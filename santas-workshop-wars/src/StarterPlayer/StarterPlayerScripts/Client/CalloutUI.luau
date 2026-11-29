--[[
	CalloutUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > CalloutUI

	Big centre-screen callouts: "MERRY CAPTURE!", "STAR STOLEN!",
	"DOUBLE ELF RUSH!", "FINAL MINUTE!", "FROST GIANT!", "GIANT SLAYER!".

	  * Text pops in (scale overshoot + a little tilt), holds, then floats up
	    and fades. A coloured stroke matches the player / event colour.
	  * A sound from Config.Sounds (pitch-varied by MusicController).
	  * Confetti: on your own character for your callouts (+ a small camera
	    shake), or at the event position if it's near the camera.
	  * At most 3 callouts wait in the queue; older ones are dropped so the
	    screen never lags behind the fight. Low graphics: no tilt, less confetti.

	Also shows a pulsing "FINAL MINUTE x2" badge under the timer, capture
	effect cosmetics (data.FX -> EffectsClient:ZoneBurst) and achievement
	toasts that slide in on the right ("🏅 Achievement unlocked!").
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local CalloutUI = {}

local Client
local player = Players.LocalPlayer
local root: Frame
local title: TextLabel
local sub: TextLabel
local holder: Frame
local scale: UIScale
local stroke: UIStroke
local subStroke: UIStroke?
local finalBadge: TextLabel
local queue = {}
local showing = false

local MAX_QUEUE = 3
local HOLD = 1.6

local function low(): boolean
	return Client.GraphicsSettings.Quality == "Low"
end

-- True while the main menu or the intro flyover owns the screen.
local function menuBusy(): boolean
	local menu = Client.MainMenu
	return menu ~= nil and menu.IsBusy ~= nil and menu:IsBusy() == true
end

local function showNext()
	local data = table.remove(queue, 1)
	if not data then
		showing = false
		return
	end
	showing = true
	local color = typeof(data.Color) == "Color3" and data.Color or Color3.fromRGB(255, 205, 70)
	title.Text = tostring(data.Text or "")
	title.TextColor3 = Util.Brighten(color, 0.55)
	stroke.Color = Util.Darken(color, 0.55)
	sub.Text = tostring(data.Sub or "")
	holder.Position = UDim2.new(0.5, 0, 0.24, 0)
	holder.Rotation = low() and 0 or -7
	title.TextTransparency = 0
	sub.TextTransparency = 0
	stroke.Transparency = 0
	if subStroke then
		subStroke.Transparency = 0
	end
	scale.Scale = 0.25
	holder.Visible = true

	TweenService:Create(scale, TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1.12 }):Play()
	TweenService:Create(holder, TweenInfo.new(0.3, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Rotation = 0 }):Play()
	task.delay(0.22, function()
		TweenService:Create(scale, TweenInfo.new(0.15, Enum.EasingStyle.Quad), { Scale = 1 }):Play()
	end)

	Client.MusicController:Play(type(data.Sound) == "string" and data.Sound or "Callout")
	local mine = data.OwnerId == player.UserId
	if type(data.FX) == "string" and typeof(data.Position) == "Vector3" then
		Client.EffectsClient:ZoneBurst(data.Position, data.FX)
	end
	if mine then
		Client.EffectsClient:LocalConfetti()
		Client.CameraFX:Shake(0.35, 0.3)
	elseif typeof(data.Position) == "Vector3" then
		local count = low() and 8 or 24
		Client.EffectsClient:Burst("Confetti", data.Position + Vector3.new(0, 4, 0), count, color)
	end

	-- Shorter hold when more callouts are waiting.
	local hold = (#queue > 0) and HOLD * 0.6 or HOLD
	task.delay(hold, function()
		local info = TweenInfo.new(0.35, Enum.EasingStyle.Quad, Enum.EasingDirection.In)
		TweenService:Create(holder, info, { Position = UDim2.new(0.5, 0, 0.2, 0) }):Play()
		TweenService:Create(title, info, { TextTransparency = 1 }):Play()
		TweenService:Create(sub, info, { TextTransparency = 1 }):Play()
		TweenService:Create(stroke, info, { Transparency = 1 }):Play()
		-- A UIStroke keeps drawing when the text is invisible, so fade it too.
		if subStroke then
			TweenService:Create(subStroke, info, { Transparency = 1 }):Play()
		end
		task.delay(0.36, function()
			holder.Visible = false
			showNext()
		end)
	end)
end

-- Queues a callout (also used locally, e.g. by achievements).
function CalloutUI:Show(data)
	if type(data) ~= "table" then
		return
	end
	-- This gui draws above the main menu; a callout would cover the game
	-- title and be stale by the time the menu closes, so drop it.
	if menuBusy() then
		return
	end
	table.insert(queue, data)
	while #queue > MAX_QUEUE do
		table.remove(queue, 1)
	end
	if not showing then
		showNext()
	end
end

--------------------------------------------------------------------------
-- Achievement toasts (slide in from the right, stack, slide out)
--------------------------------------------------------------------------
local toastColumn: Frame

-- Toasts that arrived while the main menu was up (e.g. the catch-up batch
-- on join); shown once the menu closes.
local pendingToasts = {}

local function showAchievement(data)
	if type(data) ~= "table" then
		return
	end
	-- This gui draws above the main menu, so hold the toast until it closes.
	if menuBusy() then
		table.insert(pendingToasts, data)
		return
	end
	local card = Theme.Panel(toastColumn, { Size = UDim2.fromOffset(340, 84) })
	local cardStroke = card:FindFirstChildOfClass("UIStroke")
	if cardStroke then
		cardStroke.Color = Color3.fromRGB(255, 205, 80)
		cardStroke.Thickness = 3
	end
	Theme.Label(card, tostring(data.Icon or "🏅"), { Position = UDim2.fromOffset(8, 10), Size = UDim2.fromOffset(62, 62) })
	Theme.Label(card, "🏅 Achievement unlocked!", {
		Position = UDim2.fromOffset(76, 6),
		Size = UDim2.new(1, -84, 0, 22),
		Font = Theme.BodyFont,
		TextColor3 = Color3.fromRGB(255, 205, 80),
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	Theme.Label(card, tostring(data.Name or ""), {
		Position = UDim2.fromOffset(76, 28),
		Size = UDim2.new(1, -84, 0, 28),
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local reward = {}
	if (tonumber(data.XP) or 0) > 0 then
		table.insert(reward, "+" .. data.XP .. " XP")
	end
	if (tonumber(data.Snowflakes) or 0) > 0 then
		table.insert(reward, "+" .. data.Snowflakes .. " ❄")
	end
	Theme.Label(card, string.format("%s  •  %d/%d", table.concat(reward, "  "), tonumber(data.Count) or 0, tonumber(data.Total) or 25), {
		Position = UDim2.fromOffset(76, 56),
		Size = UDim2.new(1, -84, 0, 20),
		Font = Theme.BodyFont,
		TextColor3 = Color3.fromRGB(180, 225, 255),
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local slide = Theme.Make("UIScale", { Scale = 0.2, Parent = card })
	TweenService:Create(slide, TweenInfo.new(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
	Client.MusicController:Play("Achievement")
	Client.EffectsClient:LocalConfetti()
	task.delay(4.5, function()
		TweenService:Create(slide, TweenInfo.new(0.3, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Scale = 0 }):Play()
		task.delay(0.32, function()
			card:Destroy()
		end)
	end)
end

local function updateFinalBadge()
	local gameState = Remotes.GameState()
	local on = gameState:GetAttribute("FinalMinute") == true and gameState:GetAttribute("State") == "Playing"
	finalBadge.Visible = on and not menuBusy()
end

function CalloutUI:Init(client)
	Client = client
end

function CalloutUI:Start()
	local _, scaledRoot = Client.UIController:CreateScaledGui("SWW_Callouts", 15)
	root = scaledRoot
	holder = Theme.Make("Frame", {
		Name = "Callout",
		AnchorPoint = Vector2.new(0.5, 0.5),
		Size = UDim2.fromOffset(820, 150),
		BackgroundTransparency = 1,
		Visible = false,
		Parent = root,
	})
	scale = Theme.Make("UIScale", { Parent = holder })
	title = Theme.Label(holder, "", {
		Size = UDim2.new(1, 0, 0, 96),
		Font = Enum.Font.LuckiestGuy,
		TextScaled = true,
	})
	-- Theme.Label already gives every label a UIStroke; reuse it (two strokes
	-- on one label would leave a black outline behind when the text fades).
	stroke = title:FindFirstChildOfClass("UIStroke") or Theme.Make("UIStroke", { Parent = title })
	stroke.Thickness = 5
	sub = Theme.Label(holder, "", {
		Position = UDim2.fromOffset(0, 98),
		Size = UDim2.new(1, 0, 0, 40),
		Font = Theme.BodyFont,
		TextScaled = true,
		TextColor3 = Color3.new(1, 1, 1),
	})
	subStroke = sub:FindFirstChildOfClass("UIStroke")

	-- On the timer row, right of the timer pill: the row below it belongs to
	-- the HUD capture panel and the toasts.
	finalBadge = Theme.Label(root, "⏰ FINAL MINUTE  •  POINTS x" .. Config.FinalMinute.PointsMultiplier, {
		Name = "FinalBadge",
		AnchorPoint = Vector2.new(0, 0.5),
		Position = UDim2.new(0.5, 158, 0, 32),
		Size = UDim2.fromOffset(240, 28),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextColor3 = Color3.fromRGB(255, 200, 90),
		Visible = false,
	})
	local badgeStroke = finalBadge:FindFirstChildOfClass("UIStroke") or Theme.Make("UIStroke", { Parent = finalBadge })
	badgeStroke.Thickness = 2
	badgeStroke.Color = Color3.fromRGB(120, 20, 20)
	local badgeScale = Theme.Make("UIScale", { Parent = finalBadge })
	TweenService:Create(badgeScale, TweenInfo.new(0.5, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Scale = 1.1 }):Play()

	Remotes.Event("Callout").OnClientEvent:Connect(function(data)
		self:Show(data)
	end)

	toastColumn = Theme.Make("Frame", {
		Name = "AchievementToasts",
		AnchorPoint = Vector2.new(1, 0),
		Position = UDim2.new(1, -16, 0, 120),
		Size = UDim2.fromOffset(340, 400),
		BackgroundTransparency = 1,
		Parent = root,
	})
	Theme.Make("UIListLayout", { Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder, Parent = toastColumn })
	Remotes.Event("Achievement").OnClientEvent:Connect(showAchievement)
	local gameState = Remotes.GameState()
	gameState:GetAttributeChangedSignal("FinalMinute"):Connect(updateFinalBadge)
	gameState:GetAttributeChangedSignal("State"):Connect(updateFinalBadge)
	updateFinalBadge()
	-- Nothing signals the menu opening or closing (MainMenu starts after this
	-- module, and can be reopened later), so poll it: hide the badge while the
	-- menu is up, and when it closes show the badge if due and play any held
	-- achievement toasts one after another.
	task.spawn(function()
		local wasBusy = false
		while true do
			local isBusy = menuBusy()
			if isBusy ~= wasBusy then
				wasBusy = isBusy
				updateFinalBadge()
				if not isBusy then
					for i, d in ipairs(pendingToasts) do
						task.delay((i - 1) * 1.4, showAchievement, d)
					end
					table.clear(pendingToasts)
				end
			end
			task.wait(0.3)
		end
	end)
end

return CalloutUI
