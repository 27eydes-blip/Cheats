--[[
	Theme  (ModuleScript)
	Location: ReplicatedStorage > Shared > Theme

	Christmas UI kit used by every client UI script: colors, fonts and
	builders for panels, buttons, candy-cane stripes and gold borders.
	Everything is built in code so you do not need to hand-make any GUI.
]]

local TweenService = game:GetService("TweenService")

local Theme = {}

-- Looping pulse per button (Theme.Pulse). Weak keys: a destroyed button
-- drops its entry.
local idlePulse: { [TextButton]: Tween } = setmetatable({}, { __mode = "k" }) :: any

-- Optional sound hooks, set by the client's MusicController.
Theme.OnClick = nil :: (() -> ())?
Theme.OnHover = nil :: (() -> ())?
Theme.OnPress = nil :: (() -> ())? -- finger / mouse goes down on a button

Theme.Colors = {
	Red = Color3.fromRGB(200, 32, 52),
	DarkRed = Color3.fromRGB(120, 14, 30),
	Green = Color3.fromRGB(28, 140, 70),
	DarkGreen = Color3.fromRGB(12, 70, 38),
	Gold = Color3.fromRGB(255, 205, 80),
	DarkGold = Color3.fromRGB(170, 120, 30),
	Snow = Color3.fromRGB(246, 250, 255),
	Ice = Color3.fromRGB(180, 225, 255),
	Night = Color3.fromRGB(14, 20, 46),
	NightLight = Color3.fromRGB(36, 44, 92),
	Purple = Color3.fromRGB(70, 40, 120),
	Gray = Color3.fromRGB(110, 110, 125),
	Black = Color3.fromRGB(10, 10, 16),
}

Theme.Font = Enum.Font.LuckiestGuy -- festive titles and buttons
Theme.BodyFont = Enum.Font.FredokaOne -- readable body text

-- Generic instance builder: Theme.Make("Frame", {Size = ..., Parent = gui}, {children})
function Theme.Make(className: string, props: { [string]: any }?, children: { Instance }?): any
	local inst: any = Instance.new(className)
	local parent = nil
	if props then
		for key, value in pairs(props) do
			if key == "Parent" then
				parent = value
			else
				inst[key] = value
			end
		end
	end
	if children then
		for _, child in ipairs(children) do
			child.Parent = inst
		end
	end
	if parent then
		inst.Parent = parent
	end
	return inst
end

function Theme.Corner(parent: Instance, radius: number?): UICorner
	return Theme.Make("UICorner", { CornerRadius = UDim.new(0, radius or 12), Parent = parent })
end

-- Gold border (UIStroke) around a frame or button.
function Theme.Stroke(parent: Instance, color: Color3?, thickness: number?): UIStroke
	return Theme.Make("UIStroke", {
		Color = color or Theme.Colors.Gold,
		Thickness = thickness or 3,
		ApplyStrokeMode = Enum.ApplyStrokeMode.Border,
		Parent = parent,
	})
end

-- Outline for text so it stays readable over snow.
function Theme.TextStroke(parent: Instance, color: Color3?, thickness: number?): UIStroke
	return Theme.Make("UIStroke", {
		Color = color or Theme.Colors.Black,
		Thickness = thickness or 2,
		ApplyStrokeMode = Enum.ApplyStrokeMode.Contextual,
		Parent = parent,
	})
end

function Theme.Gradient(parent: Instance, top: Color3, bottom: Color3, rotation: number?): UIGradient
	return Theme.Make("UIGradient", {
		Color = ColorSequence.new(top, bottom),
		Rotation = rotation or 90,
		Parent = parent,
	})
end

-- Red / white candy-cane stripes as a UIGradient with hard color stops.
-- (A ColorSequence can hold at most 20 keypoints, so up to 9 stripes.)
function Theme.CandyStripes(parent: Instance, stripes: number?, rotation: number?, colorA: Color3?, colorB: Color3?)
	local count = math.clamp(stripes or 8, 2, 9)
	local a = colorA or Theme.Colors.Red
	local b = colorB or Theme.Colors.Snow
	local keypoints = {}
	for i = 0, count - 1 do
		local startT = i / count
		local endT = (i + 1) / count - 0.001
		local color = a
		if i % 2 == 1 then
			color = b
		end
		table.insert(keypoints, ColorSequenceKeypoint.new(startT, color))
		table.insert(keypoints, ColorSequenceKeypoint.new(math.max(startT, endT), color))
	end
	keypoints[#keypoints] = ColorSequenceKeypoint.new(1, keypoints[#keypoints].Value)
	return Theme.Make("UIGradient", {
		Color = ColorSequence.new(keypoints),
		Rotation = rotation or 45,
		Parent = parent,
	})
end

-- Text label with the festive font and an outline.
function Theme.Label(parent: Instance, text: string, props: { [string]: any }?): TextLabel
	local label = Theme.Make("TextLabel", {
		BackgroundTransparency = 1,
		Text = text,
		Font = Theme.Font,
		TextColor3 = Theme.Colors.Snow,
		TextScaled = true,
		Size = UDim2.fromScale(1, 1),
		Parent = parent,
	})
	Theme.TextStroke(label)
	if props then
		for key, value in pairs(props) do
			(label :: any)[key] = value
		end
	end
	return label
end

-- Dark night-blue panel with a gold border and a soft gradient.
function Theme.Panel(parent: Instance, props: { [string]: any }?): Frame
	local frame = Theme.Make("Frame", {
		BackgroundColor3 = Theme.Colors.Night,
		BackgroundTransparency = 0.08,
		BorderSizePixel = 0,
		Parent = parent,
	})
	Theme.Corner(frame, 14)
	Theme.Stroke(frame, Theme.Colors.Gold, 3)
	Theme.Gradient(frame, Theme.Colors.NightLight, Theme.Colors.Night, 90)
	if props then
		for key, value in pairs(props) do
			(frame :: any)[key] = value
		end
	end
	return frame
end

-- Big chunky Christmas button. `color` is the fill color.
-- onClick runs when pressed (works for mouse, touch and gamepad).
function Theme.Button(parent: Instance, text: string, color: Color3?, onClick: (() -> ())?, props: { [string]: any }?): TextButton
	local fill = color or Theme.Colors.Red
	local button = Theme.Make("TextButton", {
		AutoButtonColor = false,
		BackgroundColor3 = fill,
		BorderSizePixel = 0,
		Text = text,
		Font = Theme.Font,
		TextColor3 = Theme.Colors.Snow,
		TextScaled = true,
		Parent = parent,
	})
	Theme.Corner(button, 10)
	Theme.Stroke(button, Theme.Colors.Gold, 2)
	Theme.Gradient(button, fill:Lerp(Color3.new(1, 1, 1), 0.25), fill:Lerp(Color3.new(0, 0, 0), 0.2), 90)
	Theme.Make("UIPadding", {
		PaddingLeft = UDim.new(0, 6),
		PaddingRight = UDim.new(0, 6),
		PaddingTop = UDim.new(0, 4),
		PaddingBottom = UDim.new(0, 4),
		Parent = button,
	})
	local textStroke = Theme.TextStroke(button)
	textStroke.Thickness = 1.5

	-- Crunchy press: squash in fast with a tiny tilt, spring back past 1 with
	-- a Back ease, and a quick outline pulse.
	local scale = Theme.Make("UIScale", { Scale = 1, Parent = button })
	local tweenInfo = TweenInfo.new(0.08, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	local pressInfo = TweenInfo.new(0.05, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)
	local releaseInfo = TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out)
	button.MouseButton1Down:Connect(function()
		TweenService:Create(scale, pressInfo, { Scale = 0.88 }):Play()
		-- No tilt inside scrolling lists: a rotated button is not clipped by
		-- the list and would draw over the window edge.
		if not button:FindFirstAncestorWhichIsA("ScrollingFrame") then
			TweenService:Create(button, pressInfo, { Rotation = (math.random() < 0.5) and -2 or 2 }):Play()
		end
		if Theme.OnPress then
			Theme.OnPress()
		end
	end)
	-- A settle tween cancels any Theme.Pulse on this UIScale: resume the
	-- pulse once the button is back at rest (not when another tween cut in).
	local function settle(info: TweenInfo)
		local tween = TweenService:Create(scale, info, { Scale = 1 })
		tween.Completed:Connect(function(state)
			local pulse = idlePulse[button]
			if pulse and state == Enum.PlaybackState.Completed then
				pulse:Play()
			end
		end)
		tween:Play()
	end
	button.MouseButton1Up:Connect(function()
		scale.Scale = 0.88
		settle(releaseInfo)
		TweenService:Create(button, releaseInfo, { Rotation = 0 }):Play()
		-- Outline pulse (not the fill: SetButtonColor may change it right now).
		local outline = button:FindFirstChildOfClass("UIStroke")
		if outline then
			outline.Thickness = 4
			TweenService:Create(outline, TweenInfo.new(0.2), { Thickness = 2 }):Play()
		end
	end)
	button.MouseLeave:Connect(function()
		settle(tweenInfo)
		TweenService:Create(button, tweenInfo, { Rotation = 0 }):Play()
	end)
	-- Every Theme button plays the UI click (MusicController sets the hook).
	button.Activated:Connect(function()
		if Theme.OnClick then
			Theme.OnClick()
		end
	end)
	button.MouseEnter:Connect(function()
		TweenService:Create(scale, tweenInfo, { Scale = 1.05 }):Play()
		if Theme.OnHover then
			Theme.OnHover()
		end
	end)
	if onClick then
		button.Activated:Connect(onClick)
	end
	if props then
		for key, value in pairs(props) do
			(button :: any)[key] = value
		end
	end
	return button
end

-- Endless gentle pulse on a Theme.Button's own UIScale. Hover and press
-- tweens interrupt it; Theme.Button restarts it when they settle.
function Theme.Pulse(button: TextButton, to: number?, period: number?): Tween
	local scale = button:FindFirstChildOfClass("UIScale") or Theme.Make("UIScale", { Parent = button })
	local old = idlePulse[button]
	if old then
		old:Cancel()
	end
	local tween = TweenService:Create(
		scale,
		TweenInfo.new(period or 0.7, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true),
		{ Scale = to or 1.06 }
	)
	idlePulse[button] = tween
	tween:Play()
	return tween
end

-- Recolors a button made with Theme.Button (fill + gradient).
function Theme.SetButtonColor(button: TextButton, color: Color3)
	button.BackgroundColor3 = color
	local gradient = button:FindFirstChildOfClass("UIGradient")
	if gradient then
		gradient.Color =
			ColorSequence.new(color:Lerp(Color3.new(1, 1, 1), 0.25), color:Lerp(Color3.new(0, 0, 0), 0.2))
	end
end

-- Candy-cane striped title bar with a snowflake on each side.
function Theme.TitleBar(parent: Instance, text: string, height: number?): Frame
	local bar = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, height or 54),
		BackgroundColor3 = Color3.new(1, 1, 1),
		BorderSizePixel = 0,
		Parent = parent,
	})
	Theme.Corner(bar, 12)
	Theme.Stroke(bar, Theme.Colors.Gold, 3)
	Theme.CandyStripes(bar, 9, 20)
	local label = Theme.Label(bar, "❄ " .. text .. " ❄", {
		Size = UDim2.new(1, -20, 1, -10),
		Position = UDim2.fromOffset(10, 5),
		TextColor3 = Theme.Colors.Snow,
	})
	local stroke = label:FindFirstChildOfClass("UIStroke")
	if stroke then
		stroke.Color = Theme.Colors.DarkRed
		stroke.Thickness = 3
	end
	return bar
end

return Theme
