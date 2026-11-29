--[[
	Tutorial  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > Tutorial

	A hint bar for brand-new players: one short sentence at a time, each
	finished by DOING the thing (no reading walls of text). The first 30
	seconds of the game:
	  1. Buy a creature off the belt.
	  2. Watch it earn Candy Cash.
	  3. Buy an egg and plant it.
	  4. Lock your base, then go steal one!
	Skipped for returning players (TutorialDone is saved on the server).
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Tutorial = {}

local Client
local UI
local bar: Frame? = nil
local label: TextLabel? = nil
local step = 0
local startCash = 0

local STEPS = {
	{ Text = "👉 Walk to the conveyor belt and BUY a creature!", Done = function(profile)
		return #profile.Creatures >= 1
	end },
	{ Text = "🍬 It earns Candy Cash every second. Even while you're offline! Buy another one.", Done = function(profile)
		return #profile.Creatures >= 2 or profile.Cash > startCash + 40
	end },
	{ Text = "🥚 Tap EGGS, buy a Snow Egg and plant it in your nest.", Done = function(profile)
		return #profile.Nests >= 1 or (profile.Stats.Hatched or 0) > 0
	end },
	{ Text = "🔒 Lock your base on the gold pad... then go STEAL from another base!", Done = function(profile)
		return profile.LockedFor > 0 or (profile.Stats.Steals or 0) > 0
	end },
}

local function show()
	local current = STEPS[step]
	if not bar or not label then
		return
	end
	if not current then
		bar.Visible = false
		return
	end
	bar.Visible = true
	label.Text = string.format("%s   (%d/%d)", current.Text, step, #STEPS)
end

local function advance(profile: any)
	if step == 0 or step > #STEPS then
		return
	end
	while STEPS[step] and STEPS[step].Done(profile) do
		step += 1
		Client.SoundController:Play("PurchaseDing")
	end
	show()
	if step > #STEPS then
		Remotes.Event("TutorialDone"):FireServer()
		UI:Toast({ Title = "🎓 You've got it!", Text = Config.Tips[math.random(1, #Config.Tips)], Kind = "success" })
	end
end

function Tutorial:Init(client)
	Client = client
	UI = client.UIController
	local gui = UI:Gui("SAS_Tutorial", 15)
	bar = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 1),
		Position = UDim2.new(0.5, 0, 1, -12),
		Size = UDim2.fromOffset(560, 54),
		BackgroundColor3 = UI.Colors.Panel,
		Visible = false,
		Parent = gui,
	}, { UI.Corner(16), UI.Stroke(UI.Colors.Gold, 3) })
	label = UI:Label(bar, "", { Size = UDim2.new(1, -70, 1, -8), Position = UDim2.fromOffset(10, 4), MaxTextSize = 22 })
	UI:Button(bar, "Skip", UI.Colors.Grey, function()
		step = #STEPS + 1
		show()
		Remotes.Event("TutorialDone"):FireServer()
	end, { Size = UDim2.fromOffset(54, 38), Position = UDim2.new(1, -60, 0, 8), MaxTextSize = 16 })
end

function Tutorial:Start()
	UI.ProfileChanged:Connect(function(profile)
		if step == 0 then
			if profile.TutorialDone then
				step = #STEPS + 1
				return
			end
			step = 1
			startCash = profile.Cash
			show()
		end
		advance(profile)
	end)
	-- Progress also shows up without a new snapshot (cash ticking up).
	task.spawn(function()
		while step <= #STEPS do
			task.wait(4)
			if step >= 1 and step <= #STEPS then
				UI:RefreshProfile()
			end
		end
	end)
end

return Tutorial
