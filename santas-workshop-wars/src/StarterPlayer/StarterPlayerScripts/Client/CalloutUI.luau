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
local finalBadge: TextLabel
local queue = {}
local showing = false

local MAX_QUEUE = 3
local HOLD = 1.6

local function low(): boolean
	return Client.GraphicsSettings.Quality == "Low"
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

local function showAchievement(data)
	if type(data) ~= "table" then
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
	Client.MusicController:Play("QuestComplete")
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
	finalBadge.Visible = on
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
	stroke = Theme.Make("UIStroke", { Thickness = 5, Parent = title })
	sub = Theme.Label(holder, "", {
		Position = UDim2.fromOffset(0, 98),
		Size = UDim2.new(1, 0, 0, 40),
		Font = Theme.BodyFont,
		TextScaled = true,
		TextColor3 = Color3.new(1, 1, 1),
	})

	finalBadge = Theme.Label(root, "⏰ FINAL MINUTE  •  POINTS x" .. Config.FinalMinute.PointsMultiplier, {
		Name = "FinalBadge",
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 60),
		Size = UDim2.fromOffset(360, 30),
		TextColor3 = Color3.fromRGB(255, 200, 90),
		Visible = false,
	})
	Theme.Make("UIStroke", { Thickness = 2, Color = Color3.fromRGB(120, 20, 20), Parent = finalBadge })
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
end

return CalloutUI
