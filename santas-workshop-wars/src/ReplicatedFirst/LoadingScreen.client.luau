--[[
	LoadingScreen  (LocalScript)
	Location: ReplicatedFirst > LoadingScreen

	Runs before anything else loads: a snowy night-sky loading screen with
	falling snowflakes, a candy-cane progress bar with a percentage, a
	welcome message from Santa and gameplay tips that change every few
	seconds. Self-contained (ReplicatedStorage is not loaded yet, so the tips
	are a copy of the first few in Config.Tips). The main menu (MainMenu)
	opens when this fades out.
]]

local Players = game:GetService("Players")
local ReplicatedFirst = game:GetService("ReplicatedFirst")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui", 20)

ReplicatedFirst:RemoveDefaultLoadingScreen()

local gui = Instance.new("ScreenGui")
gui.Name = "SWW_Loading"
gui.IgnoreGuiInset = true
gui.ResetOnSpawn = false
gui.DisplayOrder = 100
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = playerGui

local background = Instance.new("Frame")
background.Size = UDim2.fromScale(1, 1)
background.BackgroundColor3 = Color3.new(1, 1, 1)
background.BorderSizePixel = 0
background.Parent = gui
local gradient = Instance.new("UIGradient")
gradient.Color = ColorSequence.new({
	ColorSequenceKeypoint.new(0, Color3.fromRGB(12, 16, 48)),
	ColorSequenceKeypoint.new(0.6, Color3.fromRGB(46, 28, 92)),
	ColorSequenceKeypoint.new(1, Color3.fromRGB(90, 40, 110)),
})
gradient.Rotation = 90
gradient.Parent = background

-- Falling snowflakes.
local flakes = {}
for i = 1, 45 do
	local flake = Instance.new("TextLabel")
	flake.BackgroundTransparency = 1
	flake.Text = "❄"
	flake.TextColor3 = Color3.new(1, 1, 1)
	flake.TextTransparency = math.random() * 0.5
	flake.TextScaled = true
	local size = math.random(12, 34)
	flake.Size = UDim2.fromOffset(size, size)
	flake.Position = UDim2.fromScale(math.random(), math.random())
	flake.Parent = background
	flakes[i] = { Label = flake, Speed = 0.03 + math.random() * 0.08, Drift = math.random() * math.pi * 2 }
end

-- Snowy ground strip.
local ground = Instance.new("Frame")
ground.AnchorPoint = Vector2.new(0, 1)
ground.Position = UDim2.fromScale(0, 1)
ground.Size = UDim2.fromScale(1, 0.12)
ground.BackgroundColor3 = Color3.fromRGB(236, 242, 255)
ground.BorderSizePixel = 0
ground.Parent = background
local groundCorner = Instance.new("UICorner")
groundCorner.CornerRadius = UDim.new(0.4, 0)
groundCorner.Parent = ground

local content = Instance.new("Frame")
content.AnchorPoint = Vector2.new(0.5, 0.5)
content.Position = UDim2.fromScale(0.5, 0.45)
content.Size = UDim2.fromScale(0.8, 0.6)
content.BackgroundTransparency = 1
content.Parent = background
local aspect = Instance.new("UIAspectRatioConstraint")
aspect.AspectRatio = 2
aspect.Parent = content

local function label(text: string, y: number, height: number, font: Enum.Font, color: Color3)
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Position = UDim2.fromScale(0, y)
	l.Size = UDim2.fromScale(1, height)
	l.Text = text
	l.Font = font
	l.TextScaled = true
	l.TextColor3 = color
	l.Parent = content
	local stroke = Instance.new("UIStroke")
	stroke.Thickness = 3
	stroke.Color = Color3.fromRGB(110, 10, 25)
	stroke.Parent = l
	return l
end

local tree = label("🎄", 0, 0.24, Enum.Font.FredokaOne, Color3.new(1, 1, 1))
label("Santa's Workshop Wars", 0.24, 0.2, Enum.Font.LuckiestGuy, Color3.fromRGB(255, 205, 80))
local message = label(
	"🎅 \"Ho Ho Ho! Welcome to my workshop, little helper! Build toys, raise an army of naughty elves and capture the Frozen Star Plaza!\"",
	0.47,
	0.2,
	Enum.Font.FredokaOne,
	Color3.new(1, 1, 1)
)
message.TextWrapped = true
local status = label("Wrapping presents…", 0.86, 0.08, Enum.Font.FredokaOne, Color3.fromRGB(190, 225, 255))

-- Tip line just above the snowy ground.
local TIPS = {
	"💡 Step on the golden pad to collect Candy Cash from your machines.",
	"💡 Every machine can be upgraded twice: walk onto its button again!",
	"💡 Most units in the Frozen Star Plaza = you score every second.",
	"💡 In the FINAL MINUTE every point counts double!",
	"💡 Elves are cheap and fast. Archers melt Brutes. Krampus smashes swarms.",
	"💡 The Frost Giant attacks everyone. Deal the most damage to win big!",
}
local tip = Instance.new("TextLabel")
tip.AnchorPoint = Vector2.new(0.5, 1)
tip.Position = UDim2.fromScale(0.5, 0.86)
tip.Size = UDim2.fromScale(0.8, 0.05)
tip.BackgroundTransparency = 1
tip.Font = Enum.Font.FredokaOne
tip.TextScaled = true
tip.TextColor3 = Color3.fromRGB(255, 225, 150)
tip.Text = TIPS[math.random(1, #TIPS)]
tip.Parent = background
local tipStroke = Instance.new("UIStroke")
tipStroke.Thickness = 2
tipStroke.Color = Color3.fromRGB(40, 20, 60)
tipStroke.Parent = tip
local tipIndex = 1

-- Candy-cane progress bar.
local barBack = Instance.new("Frame")
barBack.Position = UDim2.fromScale(0.15, 0.73)
barBack.Size = UDim2.fromScale(0.7, 0.08)
barBack.BackgroundColor3 = Color3.fromRGB(20, 20, 40)
barBack.BorderSizePixel = 0
barBack.Parent = content
local backCorner = Instance.new("UICorner")
backCorner.CornerRadius = UDim.new(0.5, 0)
backCorner.Parent = barBack
local backStroke = Instance.new("UIStroke")
backStroke.Color = Color3.fromRGB(255, 205, 80)
backStroke.Thickness = 3
backStroke.Parent = barBack

local fill = Instance.new("Frame")
fill.Size = UDim2.fromScale(0, 1)
fill.BackgroundColor3 = Color3.new(1, 1, 1)
fill.BorderSizePixel = 0
fill.Parent = barBack
local fillCorner = Instance.new("UICorner")
fillCorner.CornerRadius = UDim.new(0.5, 0)
fillCorner.Parent = fill
local stripes = Instance.new("UIGradient")
local keys = {}
for i = 0, 8 do
	local color = Color3.fromRGB(210, 30, 50)
	if i % 2 == 1 then
		color = Color3.new(1, 1, 1)
	end
	table.insert(keys, ColorSequenceKeypoint.new(i / 9, color))
	table.insert(keys, ColorSequenceKeypoint.new(math.min(1, (i + 1) / 9 - 0.001), color))
end
keys[#keys] = ColorSequenceKeypoint.new(1, keys[#keys].Value)
stripes.Color = ColorSequence.new(keys)
stripes.Rotation = 30
stripes.Parent = fill

-- Animate snow + tree wobble.
local connection = RunService.RenderStepped:Connect(function(dt)
	local t = os.clock()
	for _, f in ipairs(flakes) do
		local pos = f.Label.Position
		local y = pos.Y.Scale + f.Speed * dt
		local x = pos.X.Scale + math.sin(t + f.Drift) * 0.0006
		if y > 1.05 then
			y = -0.05
			x = math.random()
		end
		f.Label.Position = UDim2.fromScale(x, y)
		f.Label.Rotation += 30 * dt
	end
	tree.Rotation = math.sin(t * 2) * 6
	stripes.Offset = Vector2.new((t * 0.3) % 0.2, 0)
end)

-- Wait for the game, with a minimum time so the message can be read.
local messages = {
	"Wrapping presents…",
	"Feeding the reindeer…",
	"Untangling string lights…",
	"Waking up the naughty elves…",
	"Polishing the Frozen Star…",
}
local began = os.clock()
local minimum = 4
local step = 0
while not game:IsLoaded() or os.clock() - began < minimum do
	step += 1
	local progress = math.clamp((os.clock() - began) / minimum, 0, 0.9)
	if game:IsLoaded() then
		progress = math.max(progress, 0.6)
	end
	status.Text = string.format("%s  %d%%", messages[(step // 12) % #messages + 1], math.floor(progress * 100))
	if step % 60 == 0 then
		tipIndex = tipIndex % #TIPS + 1
		tip.Text = TIPS[tipIndex]
	end
	fill.Size = UDim2.fromScale(progress, 1)
	task.wait(0.05)
end
ReplicatedStorage:WaitForChild("Remotes", 20)
fill.Size = UDim2.fromScale(1, 1)
status.Text = "Ho Ho Ho! Let's go! 🎁  100%"
task.wait(0.6)

-- Fade out.
local fade = TweenInfo.new(0.8, Enum.EasingStyle.Quad)
TweenService:Create(background, fade, { BackgroundTransparency = 1 }):Play()
for _, d in ipairs(gui:GetDescendants()) do
	if d:IsA("TextLabel") then
		TweenService:Create(d, fade, { TextTransparency = 1 }):Play()
	elseif d:IsA("Frame") and d ~= background then
		TweenService:Create(d, fade, { BackgroundTransparency = 1 }):Play()
	elseif d:IsA("UIStroke") then
		TweenService:Create(d, fade, { Transparency = 1 }):Play()
	end
end
task.wait(0.9)
connection:Disconnect()
gui:Destroy()
