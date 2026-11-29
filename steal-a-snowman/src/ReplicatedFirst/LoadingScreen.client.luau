--[[
	LoadingScreen  (LocalScript)
	Location: ReplicatedFirst > LoadingScreen

	Shown the moment a player joins, while the map is built and their save
	loads: the title, the one-sentence pitch and a tip. It removes itself as
	soon as the player's base is assigned (or after 12 seconds, whatever
	happens, so nobody is ever stuck on it).
]]

local Players = game:GetService("Players")
local ReplicatedFirst = game:GetService("ReplicatedFirst")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
local TIPS = {
	"Buy creatures off the belt. They earn Candy Cash every second.",
	"Your creatures keep earning while you're offline.",
	"Lock your base before you go stealing!",
	"Run into a thief to tag them. Your creature comes straight back.",
	"Blizzard Night: everything earns 2x, but Krampus hunts thieves.",
	"A golden present is hidden somewhere on the map...",
}

local gui = Instance.new("ScreenGui")
gui.Name = "SAS_Loading"
gui.IgnoreGuiInset = true
gui.DisplayOrder = 1000
gui.ResetOnSpawn = false

local back = Instance.new("Frame")
back.Size = UDim2.fromScale(1, 1)
back.BackgroundColor3 = Color3.fromRGB(24, 30, 70)
back.BorderSizePixel = 0
back.Parent = gui

local function text(content: string, y: number, height: number, size: number, color: Color3): TextLabel
	local label = Instance.new("TextLabel")
	label.AnchorPoint = Vector2.new(0.5, 0.5)
	label.Position = UDim2.fromScale(0.5, y)
	label.Size = UDim2.new(0.86, 0, 0, height)
	label.BackgroundTransparency = 1
	label.Font = Enum.Font.FredokaOne
	label.Text = content
	label.TextColor3 = color
	label.TextScaled = true
	local limit = Instance.new("UITextSizeConstraint")
	limit.MaxTextSize = size
	limit.Parent = label
	label.Parent = back
	return label
end

text("⛄ STEAL A SNOWMAN", 0.36, 90, 72, Color3.fromRGB(255, 255, 255))
text("Collect Christmas creatures, earn cash while you're away,\nand steal your friends' best ones before they steal yours.", 0.5, 70, 26, Color3.fromRGB(255, 205, 60))
local tip = text("💡 " .. TIPS[math.random(1, #TIPS)], 0.68, 50, 22, Color3.fromRGB(190, 200, 230))

gui.Parent = player:WaitForChild("PlayerGui")
ReplicatedFirst:RemoveDefaultLoadingScreen()

task.spawn(function()
	while gui.Parent do
		task.wait(3)
		tip.Text = "💡 " .. TIPS[math.random(1, #TIPS)]
	end
end)

-- Done when the server gave us a base, or after 12 seconds at most.
local started = os.clock()
while os.clock() - started < 12 and (player:GetAttribute("BaseIndex") or 0) == 0 do
	task.wait(0.2)
end
task.wait(0.4)
local fade = TweenService:Create(back, TweenInfo.new(0.5), { BackgroundTransparency = 1 })
fade:Play()
for _, child in ipairs(back:GetChildren()) do
	if child:IsA("TextLabel") then
		TweenService:Create(child, TweenInfo.new(0.4), { TextTransparency = 1 }):Play()
	end
end
task.wait(0.55)
gui:Destroy()
