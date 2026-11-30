--[[
	HUD  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > HUD

	Phone-first, big buttons, one glance:
	  * top: Candy Cash + income/s, the night / restock countdown banner,
	  * left thumb column: SHOP, NURSERY, BASE, REVENGE,
	  * right thumb column: BOARD, INVITE, STORE, SETTINGS,
	  * bottom centre: ONE big context button (BUY / STEAL / TAG / LOCK)
	    that matches what you're standing next to,
	  * toasts (Notify) and a 3-step tutorial banner for new players.
	Panels are built by Panels.luau. Every button only sends a request; the
	server decides.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SocialService = game:GetService("SocialService")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Widgets = require(script.Parent:WaitForChild("Widgets", 20))

local HUD = {}

local player = Players.LocalPlayer
local client: any = nil
local gui: ScreenGui = nil :: any
local cashLabel: TextLabel = nil :: any
local incomeLabel: TextLabel = nil :: any
local banner: TextLabel = nil :: any
local bannerFrame: Frame = nil :: any
local contextButton: TextButton = nil :: any
local toastList: Frame = nil :: any
local revengeBadge: TextLabel = nil :: any
local shopButton: TextButton = nil :: any
local tutorial: Frame = nil :: any
local tutorialLabel: TextLabel = nil :: any
local context: any = nil -- { Kind, ... } what the big button does now

local COLORS = {
	Shop = Color3.fromRGB(80, 200, 120),
	Nursery = Color3.fromRGB(255, 170, 80),
	Base = Color3.fromRGB(90, 150, 255),
	Revenge = Color3.fromRGB(240, 70, 80),
	Board = Color3.fromRGB(255, 200, 60),
	Invite = Color3.fromRGB(80, 210, 230),
	Store = Color3.fromRGB(200, 110, 255),
	Settings = Color3.fromRGB(120, 130, 160),
}

function HUD.Toast(text: string, kind: string?)
	if not toastList then
		return
	end
	local color = ({
		error = Color3.fromRGB(200, 60, 70),
		success = Color3.fromRGB(50, 160, 90),
		cash = Color3.fromRGB(50, 160, 90),
		event = Color3.fromRGB(90, 90, 200),
		steal = Color3.fromRGB(220, 60, 120),
	})[kind or "info"] or Color3.fromRGB(40, 56, 110)
	local toast = Widgets.new("Frame", { Size = UDim2.new(1, 0, 0, 44), BackgroundColor3 = color, BackgroundTransparency = 0.1, Parent = toastList })
	Widgets.Corner(toast, 10)
	local label = Widgets.Label(toast, text, { Size = UDim2.new(0.94, 0, 0.8, 0), Position = UDim2.fromScale(0.03, 0.1) })
	Widgets.new("UITextSizeConstraint", { MaxTextSize = 20, Parent = label })
	task.delay(4, function()
		local tween = TweenService:Create(toast, TweenInfo.new(0.4), { BackgroundTransparency = 1 })
		tween:Play()
		TweenService:Create(label, TweenInfo.new(0.4), { TextTransparency = 1 }):Play()
		tween.Completed:Wait()
		toast:Destroy()
	end)
	local items = toastList:GetChildren()
	local frames = {}
	for _, c in ipairs(items) do
		if c:IsA("Frame") then
			table.insert(frames, c)
		end
	end
	if #frames > 4 then
		frames[1]:Destroy()
	end
end

local function sideColumn(anchorRight: boolean)
	local column = Widgets.new("Frame", {
		Size = UDim2.new(0, 150, 0.6, 0),
		Position = anchorRight and UDim2.new(1, -160, 0.22, 0) or UDim2.new(0, 10, 0.22, 0),
		BackgroundTransparency = 1,
		Parent = gui,
	})
	Widgets.new("UIListLayout", { Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder, Parent = column })
	return column
end

local function updateTop(profile)
	local cash = player:GetAttribute("Cash") or (profile and profile.Cash) or 0
	cashLabel.Text = "$" .. Util.FormatCash(cash)
	local income = player:GetAttribute("Income") or (profile and profile.Income) or 0
	incomeLabel.Text = "+$" .. Util.FormatCash(income) .. "/s"
end

local function updateBanner()
	local state = Remotes.GameState()
	local phase = state:GetAttribute("Phase")
	local left = state:GetAttribute("PhaseLeft") or 0
	if phase == "Night" then
		bannerFrame.Visible = true
		bannerFrame.BackgroundColor3 = Color3.fromRGB(40, 40, 110)
		banner.Text = string.format("BLIZZARD NIGHT  %s  |  2x CASH  |  KRAMPUS HUNTS THIEVES", Util.FormatTime(left))
	elseif phase == "Warning" then
		bannerFrame.Visible = true
		bannerFrame.BackgroundColor3 = Color3.fromRGB(110, 60, 140)
		banner.Text = "Blizzard Night in " .. Util.FormatTime(left) .. "!"
	else
		bannerFrame.Visible = false
	end
	local shopLeft = state:GetAttribute("ShopLeft") or 0
	if shopButton then
		shopButton.Text = "SHOP " .. Util.FormatTime(shopLeft)
	end
end

local function updateRevenge(profile)
	local n = profile and profile.StolenBy and #profile.StolenBy or 0
	revengeBadge.Visible = n > 0
	revengeBadge.Text = tostring(n)
end

-- Tutorial: 3 steps for the first 30 seconds.
local function updateTutorial(profile)
	if not profile or profile.TutorialDone then
		tutorial.Visible = false
		return
	end
	tutorial.Visible = true
	local count = 0
	for _ in pairs(profile.Base or {}) do
		count += 1
	end
	if count == 0 then
		tutorialLabel.Text = "1/3  Walk to the BELT and tap BUY on a creature"
	elseif count < 3 then
		tutorialLabel.Text = "2/3  It earns Candy Cash every second (even offline!). Buy more!"
	else
		tutorialLabel.Text = "3/3  STEAL from other bases and run home. Tag thieves to save yours!"
	end
end

--------------------------------------------------------------------------
-- Context button: what is the player standing next to?
--------------------------------------------------------------------------
local function myRoot(): BasePart?
	local character = player.Character
	return character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
end

local function findContext()
	local root = myRoot()
	local map = workspace:FindFirstChild("Map")
	if not root or not map then
		return nil
	end
	local pos = root.Position
	-- 1) a thief carrying near me -> TAG
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= player and other:GetAttribute("Carrying") then
			local oroot = other.Character and other.Character:FindFirstChild("HumanoidRootPart") :: BasePart?
			if oroot and Util.FlatDistance(oroot.Position, pos) <= Config.Steal.TagRange then
				return { Kind = "Tag", UserId = other.UserId, Text = "TAG " .. string.upper(other.DisplayName) .. "!" }
			end
		end
	end
	if player:GetAttribute("Carrying") then
		return { Kind = "Carry", Text = "RUN HOME!" }
	end
	-- 2) a creature on the belt -> BUY
	local belt = map:FindFirstChild("BeltCreatures")
	local best, bestD = nil, Config.Belt.BuyRange - 2
	if belt then
		for _, m in ipairs(belt:GetChildren()) do
			local model = m :: Model
			local p = model.PrimaryPart
			if p then
				local d = Util.FlatDistance(p.Position, pos)
				if d < bestD then
					best, bestD = model, d
				end
			end
		end
	end
	if best then
		local price = best:GetAttribute("Price") or 0
		return { Kind = "Buy", Uid = best:GetAttribute("BeltUid"), Text = "BUY $" .. Util.FormatCash(price) }
	end
	-- 3) someone else's creature -> STEAL
	local bases = map:FindFirstChild("Bases")
	local myIndex = player:GetAttribute("BaseIndex")
	local here = GameMath.BaseAt(pos.X, pos.Z)
	if bases and here and here ~= myIndex then
		local base = bases:FindFirstChild("Base" .. here)
		local owner = base and base:GetAttribute("OwnerId")
		local creatures = base and base:FindFirstChild("Creatures")
		if creatures and owner and owner ~= 0 then
			local near, nearD = nil, Config.Steal.GrabRange - 1
			for _, m in ipairs(creatures:GetChildren()) do
				local model = m :: Model
				local p = model.PrimaryPart
				if p then
					local d = Util.FlatDistance(p.Position, pos)
					if d < nearD then
						near, nearD = model, d
					end
				end
			end
			if near then
				return { Kind = "Steal", OwnerId = owner, Slot = near:GetAttribute("Slot"), Text = "STEAL!" }
			end
		end
	end
	-- 4) at home -> LOCK
	if here and here == myIndex then
		local profile = client.State.Profile
		local cost = profile and profile.Costs and profile.Costs.Lock or 0
		local locked = profile and (profile.LockedUntil or 0) > client.State.Now()
		if locked then
			return { Kind = "None", Text = "LOCKED " .. Util.FormatTime(profile.LockedUntil - client.State.Now()) }
		end
		return { Kind = "Lock", Text = "LOCK BASE $" .. Util.FormatCash(cost) }
	end
	return nil
end

local function onContext()
	if not context then
		return
	end
	client.Audio.Play("Click")
	if context.Kind == "Buy" and context.Uid then
		Remotes.Event("BuyBelt"):FireServer(context.Uid)
	elseif context.Kind == "Steal" and context.OwnerId and context.Slot then
		Remotes.Event("StartSteal"):FireServer(context.OwnerId, context.Slot)
	elseif context.Kind == "Tag" then
		Remotes.Event("Tag"):FireServer(context.UserId)
	elseif context.Kind == "Lock" then
		Remotes.Event("LockBase"):FireServer()
	end
end

local function updateContext()
	context = findContext()
	if not context then
		contextButton.Visible = false
		return
	end
	contextButton.Visible = true
	contextButton.Text = context.Text
	contextButton.BackgroundColor3 = ({
		Buy = Color3.fromRGB(70, 200, 110),
		Steal = Color3.fromRGB(230, 60, 80),
		Tag = Color3.fromRGB(255, 170, 40),
		Lock = Color3.fromRGB(90, 150, 255),
		Carry = Color3.fromRGB(230, 60, 80),
	})[context.Kind] or Color3.fromRGB(90, 100, 130)
end

--------------------------------------------------------------------------
function HUD:Start(c)
	client = c
	local playerGui = player:WaitForChild("PlayerGui")
	gui = Widgets.new("ScreenGui", { Name = "SAS_HUD", ResetOnSpawn = false, IgnoreGuiInset = false, ZIndexBehavior = Enum.ZIndexBehavior.Sibling, Parent = playerGui })
	HUD.Gui = gui

	-- Cash block.
	local top = Widgets.new("Frame", { Size = UDim2.new(0, 300, 0, 86), Position = UDim2.new(0.5, -150, 0, 6), BackgroundColor3 = Config.UI.Colors.Panel, BackgroundTransparency = 0.15, Parent = gui })
	Widgets.Corner(top, 18)
	Widgets.Stroke(top, 3)
	cashLabel = Widgets.Label(top, "$0", { Size = UDim2.new(1, -16, 0.62, 0), Position = UDim2.new(0, 8, 0, 2), TextColor3 = Config.UI.Colors.Cash })
	incomeLabel = Widgets.Label(top, "+$0/s", { Size = UDim2.new(1, -16, 0.34, 0), Position = UDim2.new(0, 8, 0.62, 0) })
	bannerFrame = Widgets.new("Frame", { Size = UDim2.new(0, 520, 0, 40), Position = UDim2.new(0.5, -260, 0, 98), BackgroundColor3 = Color3.fromRGB(40, 40, 110), Visible = false, Parent = gui })
	Widgets.Corner(bannerFrame, 12)
	Widgets.new("UISizeConstraint", { MaxSize = Vector2.new(520, 40), Parent = bannerFrame })
	banner = Widgets.Label(bannerFrame, "", { Size = UDim2.new(1, -12, 0.84, 0), Position = UDim2.new(0, 6, 0.08, 0), TextColor3 = Config.UI.Colors.Night })

	-- Thumb columns.
	local left = sideColumn(false)
	local right = sideColumn(true)
	local function open(name: string)
		return function()
			client.Audio.Play("Click")
			client.Panels.Open(name)
		end
	end
	shopButton = Widgets.Button(left, "SHOP", COLORS.Shop, open("Shop"), { LayoutOrder = 1 })
	Widgets.Button(left, "NURSERY", COLORS.Nursery, open("Nursery"), { LayoutOrder = 2 })
	Widgets.Button(left, "BASE", COLORS.Base, open("Base"), { LayoutOrder = 3 })
	local revenge = Widgets.Button(left, "REVENGE", COLORS.Revenge, open("Revenge"), { LayoutOrder = 4 })
	revengeBadge = Widgets.Label(revenge, "0", { Size = UDim2.fromOffset(30, 30), Position = UDim2.new(1, -18, 0, -14), BackgroundTransparency = 0, BackgroundColor3 = Color3.fromRGB(255, 255, 255), TextColor3 = Color3.fromRGB(220, 40, 60), Visible = false })
	Widgets.Corner(revengeBadge, 15)
	Widgets.Button(right, "BOARD", COLORS.Board, open("Board"), { LayoutOrder = 1 })
	Widgets.Button(right, "INVITE", COLORS.Invite, function()
		client.Audio.Play("Click")
		local ok = pcall(function()
			SocialService:PromptGameInvite(player)
		end)
		if not ok then
			HUD.Toast("Invites aren't available here", "error")
		else
			HUD.Toast("Friends who join from your invite give you $" .. Config.Social.InviteRewardCash .. "!", "info")
		end
	end, { LayoutOrder = 2 })
	Widgets.Button(right, "STORE", COLORS.Store, open("Store"), { LayoutOrder = 3 })
	Widgets.Button(right, "SETTINGS", COLORS.Settings, open("Settings"), { LayoutOrder = 4 })

	-- Context button (bottom centre, huge).
	contextButton = Widgets.Button(gui, "", Color3.fromRGB(70, 200, 110), onContext, {
		Size = UDim2.new(0, 300, 0, 84),
		Position = UDim2.new(0.5, -150, 1, -100),
		Visible = false,
	})

	-- Toasts (centre, under the cash block: clear of both thumb columns).
	toastList = Widgets.new("Frame", { Size = UDim2.new(0, 330, 0, 230), Position = UDim2.new(0.5, -165, 0, 146), BackgroundTransparency = 1, Parent = gui })
	Widgets.new("UIListLayout", { Padding = UDim.new(0, 6), VerticalAlignment = Enum.VerticalAlignment.Top, Parent = toastList })

	-- Tutorial banner.
	tutorial = Widgets.new("Frame", { Size = UDim2.new(0, 560, 0, 54), Position = UDim2.new(0.5, -280, 1, -170), BackgroundColor3 = Color3.fromRGB(255, 255, 255), Visible = false, Parent = gui })
	Widgets.Corner(tutorial, 14)
	Widgets.Stroke(tutorial, 3, Color3.fromRGB(230, 60, 80))
	Widgets.new("UISizeConstraint", { MaxSize = Vector2.new(560, 54), Parent = tutorial })
	tutorialLabel = Widgets.Label(tutorial, "", { Size = UDim2.new(0.84, 0, 0.8, 0), Position = UDim2.fromScale(0.02, 0.1), TextColor3 = Color3.fromRGB(30, 30, 60) })
	Widgets.Button(tutorial, "OK", Color3.fromRGB(230, 60, 80), function()
		tutorial.Visible = false
		Remotes.Event("TutorialDone"):FireServer()
	end, { Size = UDim2.new(0.12, 0, 0.8, 0), Position = UDim2.fromScale(0.87, 0.1) })

	-- Wiring.
	Remotes.Event("Notify").OnClientEvent:Connect(function(data)
		if type(data) == "table" and type(data.Text) == "string" then
			HUD.Toast(data.Text, data.Kind)
			if type(data.Sound) == "string" then
				client.Audio.Play(data.Sound)
			end
		end
	end)
	client.State.Changed:Connect(function(profile)
		updateTop(profile)
		updateRevenge(profile)
		updateTutorial(profile)
	end)
	player:GetAttributeChangedSignal("Cash"):Connect(function()
		updateTop(client.State.Profile)
	end)
	player:GetAttributeChangedSignal("Income"):Connect(function()
		updateTop(client.State.Profile)
	end)
	task.spawn(function()
		while gui.Parent do
			HUD.Tick()
			task.wait(0.2)
		end
	end)
end

-- One UI refresh (banner + context button). Also called by the client sim.
function HUD.Tick()
	updateBanner()
	updateContext()
end

function HUD.Context()
	return context
end

return HUD
