--[[
	LoadingScreen  (LocalScript)
	Location: ReplicatedFirst > LoadingScreen

	A snowy title card while the game loads (big text, phone friendly),
	with the one-sentence pitch and a rotating tip. Fades out when the
	game has loaded and the HUD exists (or after 12 s at most).
]]

local Players = game:GetService("Players")
local ReplicatedFirst = game:GetService("ReplicatedFirst")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
pcall(function()
	ReplicatedFirst:RemoveDefaultLoadingScreen()
end)

local gui = Instance.new("ScreenGui")
gui.Name = "SAS_Loading"
gui.IgnoreGuiInset = true
gui.DisplayOrder = 100
gui.ResetOnSpawn = false

local bg = Instance.new("Frame")
bg.Size = UDim2.fromScale(1, 1)
bg.BackgroundColor3 = Color3.fromRGB(60, 110, 200)
bg.Parent = gui
local gradient = Instance.new("UIGradient")
gradient.Color = ColorSequence.new(Color3.fromRGB(110, 170, 255), Color3.fromRGB(30, 50, 130))
gradient.Rotation = 90
gradient.Parent = bg

local function label(text: string, y: number, h: number, color: Color3): TextLabel
	local l = Instance.new("TextLabel")
	l.Size = UDim2.fromScale(0.9, h)
	l.Position = UDim2.fromScale(0.05, y)
	l.BackgroundTransparency = 1
	l.Text = text
	l.TextScaled = true
	l.Font = Enum.Font.FredokaOne
	l.TextColor3 = color
	local stroke = Instance.new("UIStroke")
	stroke.Thickness = 3
	stroke.Color = Color3.fromRGB(20, 30, 80)
	stroke.Parent = l
	l.Parent = bg
	return l
end

label("STEAL A SNOWMAN", 0.22, 0.18, Color3.fromRGB(255, 255, 255))
label("Collect Christmas creatures, earn cash while you're away,\nand steal your friends' best ones before they steal yours.", 0.44, 0.1, Color3.fromRGB(255, 230, 140))
local TIPS = {
	"Tip: lock your base right after a big purchase!",
	"Tip: tag a thief before they reach home and your creature comes back.",
	"Tip: Blizzard Nights pay 2x... but Krampus hunts thieves.",
	"Tip: something glitters on the tallest tree...",
	"Tip: eggs keep growing while you're offline.",
}
local tip = label(TIPS[math.random(1, #TIPS)], 0.7, 0.06, Color3.fromRGB(220, 235, 255))
gui.Parent = player:WaitForChild("PlayerGui")

task.spawn(function()
	local start = os.clock()
	while os.clock() - start < 12 do
		if game:IsLoaded() and player.PlayerGui:FindFirstChild("SAS_HUD") then
			break
		end
		task.wait(0.25)
		if math.floor((os.clock() - start) * 4) % 12 == 0 then
			tip.Text = TIPS[math.random(1, #TIPS)]
		end
	end
	for _, d in ipairs(bg:GetDescendants()) do
		if d:IsA("TextLabel") then
			TweenService:Create(d, TweenInfo.new(0.6), { TextTransparency = 1 }):Play()
		elseif d:IsA("UIStroke") then
			TweenService:Create(d, TweenInfo.new(0.6), { Transparency = 1 }):Play()
		end
	end
	TweenService:Create(bg, TweenInfo.new(0.6), { BackgroundTransparency = 1 }):Play()
	task.wait(0.7)
	gui:Destroy()
end)
