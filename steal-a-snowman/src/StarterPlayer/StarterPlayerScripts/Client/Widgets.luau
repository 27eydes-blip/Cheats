--[[
	Widgets  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > Widgets

	Tiny UI kit for the phone-first interface: chunky rounded buttons with a
	stroke, labels that scale, panels and lists.
		Widgets.new("Frame", { Size = ..., Parent = gui })
		Widgets.Button(parent, "SHOP", color, onClick) -> TextButton
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))

local Widgets = {}

Widgets.Font = Config.UI.Font

function Widgets.new(className: string, props: { [string]: any }?, children: { Instance }?): any
	local inst: any = Instance.new(className)
	local parent = nil
	for k, v in pairs(props or {}) do
		if k == "Parent" then
			parent = v
		else
			inst[k] = v
		end
	end
	for _, child in ipairs(children or {}) do
		child.Parent = inst
	end
	inst.Parent = parent
	return inst
end

function Widgets.Corner(parent: Instance, radius: number?)
	return Widgets.new("UICorner", { CornerRadius = UDim.new(0, radius or 14), Parent = parent })
end

function Widgets.Stroke(parent: Instance, thickness: number?, color: Color3?)
	return Widgets.new("UIStroke", { Thickness = thickness or 3, Color = color or Color3.fromRGB(20, 24, 50), ApplyStrokeMode = Enum.ApplyStrokeMode.Border, Parent = parent })
end

function Widgets.Label(parent: Instance, text: string, props: { [string]: any }?): TextLabel
	local p = {
		BackgroundTransparency = 1,
		Text = text,
		TextScaled = true,
		Font = Widgets.Font,
		TextColor3 = Color3.new(1, 1, 1),
		Size = UDim2.fromScale(1, 1),
		Parent = parent,
	}
	for k, v in pairs(props or {}) do
		p[k] = v
	end
	local label = Widgets.new("TextLabel", p)
	Widgets.new("UIStroke", { Thickness = 2, Color = Color3.fromRGB(10, 14, 40), Parent = label })
	return label
end

function Widgets.Button(parent: Instance, text: string, color: Color3, onClick: () -> (), props: { [string]: any }?): TextButton
	local p = {
		BackgroundColor3 = color,
		Text = text,
		TextScaled = true,
		Font = Widgets.Font,
		TextColor3 = Color3.new(1, 1, 1),
		AutoButtonColor = true,
		Size = UDim2.new(1, 0, 0, Config.UI.ButtonHeight),
		Parent = parent,
	}
	for k, v in pairs(props or {}) do
		p[k] = v
	end
	local button = Widgets.new("TextButton", p)
	Widgets.Corner(button)
	Widgets.Stroke(button)
	Widgets.new("UITextSizeConstraint", { MaxTextSize = 34, Parent = button })
	Widgets.new("UIPadding", { PaddingLeft = UDim.new(0, 8), PaddingRight = UDim.new(0, 8), PaddingTop = UDim.new(0, 6), PaddingBottom = UDim.new(0, 6), Parent = button })
	local textStroke = Widgets.new("UIStroke", { Thickness = 2, Color = Color3.fromRGB(10, 14, 40), ApplyStrokeMode = Enum.ApplyStrokeMode.Contextual, Parent = button })
	textStroke.Name = "TextStroke"
	button.Activated:Connect(onClick)
	return button
end

-- A list row: big label on the left, a button on the right.
function Widgets.Row(parent: Instance, text: string, buttonText: string?, color: Color3?, onClick: (() -> ())?): (Frame, TextLabel, TextButton?)
	local row = Widgets.new("Frame", { Size = UDim2.new(1, 0, 0, 62), BackgroundColor3 = Color3.fromRGB(40, 56, 110), Parent = parent })
	Widgets.Corner(row, 12)
	local label = Widgets.Label(row, text, { Size = UDim2.new(buttonText and 0.62 or 0.96, 0, 0.8, 0), Position = UDim2.fromScale(0.02, 0.1), TextXAlignment = Enum.TextXAlignment.Left })
	Widgets.new("UITextSizeConstraint", { MaxTextSize = 22, Parent = label })
	local button = nil
	if buttonText then
		button = Widgets.Button(row, buttonText, color or Color3.fromRGB(70, 200, 110), onClick or function() end, {
			Size = UDim2.new(0.34, 0, 0.82, 0),
			Position = UDim2.fromScale(0.64, 0.09),
		})
	end
	return row, label, button
end

return Widgets
