--[[
	Panels  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > Panels

	One modal panel at a time (phone-friendly, big rows + buttons):
		Shop      egg stock + restock countdown, Robux restock, event shop
		Nursery   pots: plant / countdown / HATCH
		Base      slots, vault door, laser fence (+FIRE), Candy Lock, Robux lock, sell
		Revenge   who stole from you + REVENGE buttons
		Board     richest bases (global)
		Store     passes, base skins
		Settings  graphics Auto/Low/Medium/High, music, SFX, chase cam
	Panels rebuild from State.Profile whenever it changes.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Util = require(Shared:WaitForChild("Util", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local Widgets = require(script.Parent:WaitForChild("Widgets", 20))

local Panels = {}

local client: any = nil
local root: Frame = nil :: any
local title: TextLabel = nil :: any
local list: ScrollingFrame = nil :: any
local current: string? = nil

local GREEN = Color3.fromRGB(70, 200, 110)
local BLUE = Color3.fromRGB(90, 150, 255)
local RED = Color3.fromRGB(230, 60, 80)
local GOLD = Color3.fromRGB(230, 170, 40)
local GREY = Color3.fromRGB(100, 110, 140)
local PURPLE = Color3.fromRGB(170, 100, 240)

local function fire(name: string, ...)
	client.Audio.Play("Click")
	Remotes.Event(name):FireServer(...)
end

local function header(text: string)
	local label = Widgets.Label(list, text, { Size = UDim2.new(1, 0, 0, 34), TextColor3 = Color3.fromRGB(255, 230, 140), TextXAlignment = Enum.TextXAlignment.Left })
	Widgets.new("UITextSizeConstraint", { MaxTextSize = 24, Parent = label })
end

local function clear()
	for _, c in ipairs(list:GetChildren()) do
		if not c:IsA("UIListLayout") and not c:IsA("UIPadding") then
			c:Destroy()
		end
	end
end

local BUILDERS: { [string]: (any) -> () } = {}

BUILDERS.Shop = function(p)
	local shop = p.Shop or {}
	local left = Remotes.GameState():GetAttribute("ShopLeft") or shop.Left or 0
	header("EGG SHOP  -  restocks in " .. Util.FormatTime(left))
	for _, egg in ipairs(Config.Eggs) do
		local item = shop.Items and shop.Items[egg.Id]
		if egg.InShop then
			local qty = item and item.Left or 0
			local text = string.format("%s  $%s  (%d left)  hatch %s", egg.Name, Util.FormatCash(egg.Price), qty, Util.FormatLongTime(GameMath.HatchSeconds(egg.Id)))
			Widgets.Row(list, text, qty > 0 and "BUY" or "SOLD OUT", qty > 0 and GREEN or GREY, function()
				fire("BuyEgg", egg.Id)
			end)
		end
	end
	Widgets.Row(list, "Personal restock (new stock just for you)", "R$" .. Config.Monetization.Products.Restock.Price, PURPLE, function()
		fire("BuyProduct", "Restock")
	end)
	header("YOUR EGGS")
	local any = false
	for eggId, count in pairs(p.Eggs or {}) do
		local egg = GameMath.Egg(eggId)
		if egg and count > 0 then
			any = true
			Widgets.Row(list, egg.Name .. "  x" .. count, "PLANT", Color3.fromRGB(255, 170, 80), function()
				Panels.Open("Nursery")
			end)
		end
	end
	if not any then
		Widgets.Row(list, "No eggs yet. Buy one above or find a SECRET...")
	end
	header(string.upper(Config.Event.Name) .. "  -  " .. math.floor(p.Snowflakes or 0) .. " Snowflakes")
	for _, item in ipairs(Config.Event.Items) do
		local owned = item.Kind == "Skin" and p.Owned and p.Owned[item.Skin]
		Widgets.Row(list, item.Name .. "  (" .. item.Snowflakes .. " Snowflakes)", owned and "OWNED" or "GET", owned and GREY or BLUE, function()
			fire("BuyEventItem", item.Id)
		end)
	end
end

BUILDERS.Nursery = function(p)
	header("NURSERY  -  eggs keep growing while you're offline")
	local now = client.State.Now()
	for pot = 1, p.Pots or Config.Map.PotCount do
		local entry = p.Nursery and p.Nursery[tostring(pot)]
		local state = GameMath.PotState(entry, now)
		if state == "Empty" then
			local planted = false
			for _, egg in ipairs(Config.Eggs) do
				local count = p.Eggs and p.Eggs[egg.Id] or 0
				if count > 0 and not planted then
					planted = true
					Widgets.Row(list, "Pot " .. pot .. ": empty", "PLANT " .. string.upper(egg.Name) .. " (" .. count .. ")", Color3.fromRGB(255, 170, 80), function()
						fire("PlantEgg", pot, egg.Id)
					end)
				end
			end
			if not planted then
				Widgets.Row(list, "Pot " .. pot .. ": empty", "BUY EGGS", GREEN, function()
					Panels.Open("Shop")
				end)
			end
		elseif state == "Growing" then
			local egg = GameMath.Egg(entry.Egg)
			Widgets.Row(list, string.format("Pot %d: %s  -  %s", pot, egg and egg.Name or "?", Util.FormatLongTime(entry.HatchAt - now)), "GROWING", GREY)
		else
			local egg = GameMath.Egg(entry.Egg)
			Widgets.Row(list, "Pot " .. pot .. ": " .. (egg and egg.Name or "?") .. " is READY!", "HATCH!", GOLD, function()
				fire("HatchEgg", pot)
			end)
		end
	end
	if (p.Pots or 0) <= Config.Map.PotCount then
		Widgets.Row(list, "VIP gets an extra pot", "VIP", PURPLE, function()
			fire("BuyPass", "VIP")
		end)
	end
end

BUILDERS.Base = function(p)
	local costs = p.Costs or {}
	local up = p.Upgrades or {}
	header("YOUR BASE  -  $" .. Util.FormatCash(p.Income or 0) .. "/s")
	Widgets.Row(list, "Slots: " .. (p.Slots or 0) .. " / " .. Config.Base.MaxSlots, costs.Slot and ("+1  $" .. Util.FormatCash(costs.Slot)) or "MAX", costs.Slot and GREEN or GREY, function()
		fire("BuyUpgrade", "Slot")
	end)
	Widgets.Row(list, string.format("Vault Door Lv%d: thieves grab in %.1fs", up.Vault or 0, GameMath.GrabSeconds(up.Vault or 0)), costs.Vault and ("$" .. Util.FormatCash(costs.Vault)) or "MAX", costs.Vault and GREEN or GREY, function()
		fire("BuyUpgrade", "Vault")
	end)
	Widgets.Row(list, string.format("Laser Fence Lv%d (%ds zap)", up.Lasers or 0, GameMath.LaserDuration(up.Lasers or 0)), costs.Lasers and ("$" .. Util.FormatCash(costs.Lasers)) or "MAX", costs.Lasers and GREEN or GREY, function()
		fire("BuyUpgrade", "Lasers")
	end)
	if (up.Lasers or 0) > 0 then
		local ready = (p.LaserReadyIn or 0) <= 0
		Widgets.Row(list, "Fire the laser fence", ready and "FIRE!" or "RECHARGING", ready and RED or GREY, function()
			fire("FireLasers")
		end)
	end
	local now = client.State.Now()
	local locked = (p.LockedUntil or 0) > now
	local cooling = (p.LockCooldownUntil or 0) > now
	local lockText = locked and ("Locked: " .. Util.FormatTime(p.LockedUntil - now)) or cooling and ("Lock recharging " .. Util.FormatTime(p.LockCooldownUntil - now)) or "Candy Lock: 60 s of protection"
	Widgets.Row(list, lockText, (locked or cooling) and "WAIT" or ("LOCK $" .. Util.FormatCash(costs.Lock or 0)), (locked or cooling) and GREY or BLUE, function()
		fire("LockBase")
	end)
	local robuxReady = (p.RobuxLockReadyAt or 0) <= now
	Widgets.Row(list, robuxReady and "5-minute lock (once per 30 min)" or ("Robux lock recharging " .. Util.FormatLongTime(p.RobuxLockReadyAt - now)), "R$" .. Config.Monetization.Products.BaseLock5.Price, robuxReady and PURPLE or GREY, function()
		fire("BuyProduct", "BaseLock5")
	end)
	header("CREATURES (tap SELL for half price)")
	for slot = 1, p.Slots or 0 do
		local rec = p.Base and p.Base[tostring(slot)]
		if rec then
			local text = string.format("%d. %s  +$%s/s", slot, GameMath.DisplayName(rec.Id, rec.Mut), Util.FormatCash(GameMath.CreatureIncome(rec)))
			Widgets.Row(list, text, "SELL $" .. Util.FormatCash(GameMath.SellValue(rec)), RED, function()
				fire("SellCreature", slot)
			end)
		end
	end
end

BUILDERS.Revenge = function(p)
	header("WHO STOLE FROM YOU")
	local target = p.Revenge
	if target then
		Widgets.Row(list, "REVENGE ON " .. target.Name .. " - follow the red beam! Steals 2x faster")
	end
	local now = client.State.Now()
	local any = false
	for _, entry in ipairs(p.StolenBy or {}) do
		any = true
		local text = string.format("%s took your %s  (%s ago)", entry.Name, GameMath.DisplayName(entry.Creature, entry.Mut), Util.FormatLongTime(now - (entry.At or now)))
		Widgets.Row(list, text, "REVENGE", RED, function()
			fire("Revenge", entry.UserId)
		end)
	end
	if not any then
		Widgets.Row(list, "Nobody has robbed you... yet. Lock your base after big buys!")
	end
	header("STATS")
	local s = p.Stats or {}
	Widgets.Row(list, string.format("Steals %d  |  Robbed %d  |  Saves %d  |  Hatched %d  |  Nights %d", s.Steals or 0, s.TimesStolen or 0, s.Saves or 0, s.Hatched or 0, s.NightsSurvived or 0))
end

BUILDERS.Board = function(_p)
	header("RICHEST BASES (all servers)")
	for i, e in ipairs(client.State.Leaderboard or {}) do
		Widgets.Row(list, string.format("%d. %s  $%s/s", i, e.Name, Util.FormatCash(e.Income)))
	end
	if #(client.State.Leaderboard or {}) == 0 then
		Widgets.Row(list, "Loading the leaderboard...")
	end
end

BUILDERS.Store = function(p)
	header("PASSES (no pay-to-win stealing)")
	for key, info in pairs(Config.Monetization.Passes) do
		local owned = (key == "VIP" and client.Player:GetAttribute("VIP")) or (key == "Cash2x" and client.Player:GetAttribute("Pass_Cash2x"))
		Widgets.Row(list, info.Name, owned and "OWNED" or ("R$" .. info.Price), owned and GREY or PURPLE, function()
			fire("BuyPass", key)
		end)
	end
	Widgets.Row(list, "50 Snowflakes", "R$" .. Config.Monetization.Products.EventBundle.Price, PURPLE, function()
		fire("BuyProduct", "EventBundle")
	end)
	header("BASE SKINS (cosmetic)")
	for _, skin in ipairs(Config.Monetization.Skins) do
		local owned = skin.Id == "Classic" or (p.Owned and p.Owned[skin.Id])
		local equipped = p.Skin == skin.Id
		local text = skin.Name .. (equipped and "  (equipped)" or "")
		if owned then
			Widgets.Row(list, text, equipped and "ON" or "EQUIP", equipped and GREY or GREEN, function()
				fire("EquipSkin", skin.Id)
			end)
		elseif skin.Robux then
			Widgets.Row(list, text, "R$" .. skin.Robux, PURPLE, function()
				fire("BuyPass", "Skin_" .. skin.Id)
			end)
		else
			Widgets.Row(list, text, skin.Snowflakes .. " FLAKES", BLUE, function()
				Panels.Open("Shop")
			end)
		end
	end
end

BUILDERS.Settings = function(_p)
	local gs = client.GraphicsSettings
	header("GRAPHICS  (now: " .. gs.Quality .. ")")
	for _, choice in ipairs({ "Auto", "Low", "Medium", "High" }) do
		Widgets.Row(list, choice .. (choice == "Auto" and " (Low on phones)" or ""), gs.Choice == choice and "ON" or "USE", gs.Choice == choice and GREEN or GREY, function()
			gs:SetQuality(choice)
			Panels.Refresh()
		end)
	end
	header("SOUND + CAMERA")
	for _, key in ipairs({ "Music", "Sfx", "ChaseCam" }) do
		local on = gs[key]
		local name = key == "ChaseCam" and "Slow-mo chase camera when robbed" or key == "Sfx" and "Sound effects" or "Music"
		Widgets.Row(list, name, on and "ON" or "OFF", on and GREEN or GREY, function()
			gs:SetToggle(key, not gs[key])
			Panels.Refresh()
		end)
	end
	if client.State.Profile and client.State.Profile.Persistence ~= "Saved" then
		Widgets.Row(list, "Saving is OFF this session (" .. tostring(client.State.Profile.Persistence) .. ")")
	end
end

function Panels.Refresh()
	if not current or not root.Visible then
		return
	end
	local profile = client.State.Profile
	if not profile then
		return
	end
	local pos = list.CanvasPosition
	clear()
	local ok, err = pcall(BUILDERS[current], profile)
	if not ok then
		warn("[SAS] Panels (Client/Panels.luau): " .. tostring(err))
	end
	list.CanvasPosition = pos
end

function Panels.Open(name: string)
	if current == name and root.Visible then
		Panels.Close()
		return
	end
	current = name
	title.Text = string.upper(name)
	root.Visible = true
	list.CanvasPosition = Vector2.zero
	Panels.Refresh()
end

function Panels.Close()
	root.Visible = false
	current = nil
end

function Panels:Start(c)
	client = c
	local gui = c.HUD.Gui
	root = Widgets.new("Frame", {
		Name = "Panel",
		Size = UDim2.new(0.62, 0, 0.74, 0),
		Position = UDim2.new(0.19, 0, 0.13, 0),
		BackgroundColor3 = Config.UI.Colors.Panel,
		Visible = false,
		ZIndex = 5,
		Parent = gui,
	})
	Widgets.Corner(root, 20)
	Widgets.Stroke(root, 4, Color3.fromRGB(255, 255, 255))
	Widgets.new("UISizeConstraint", { MaxSize = Vector2.new(640, 560), MinSize = Vector2.new(300, 240), Parent = root })
	title = Widgets.Label(root, "", { Size = UDim2.new(0.7, 0, 0, 44), Position = UDim2.new(0.04, 0, 0, 8), TextXAlignment = Enum.TextXAlignment.Left })
	Widgets.Button(root, "X", RED, Panels.Close, { Size = UDim2.new(0, 56, 0, 56), Position = UDim2.new(1, -64, 0, 6) })
	list = Widgets.new("ScrollingFrame", {
		Size = UDim2.new(1, -20, 1, -74),
		Position = UDim2.new(0, 10, 0, 66),
		BackgroundTransparency = 1,
		ScrollBarThickness = 10,
		AutomaticCanvasSize = Enum.AutomaticSize.Y,
		CanvasSize = UDim2.new(),
		Parent = root,
	})
	Widgets.new("UIListLayout", { Padding = UDim.new(0, 8), SortOrder = Enum.SortOrder.LayoutOrder, Parent = list })
	c.State.Changed:Connect(Panels.Refresh)
	-- Countdowns tick while a timed panel is open.
	task.spawn(function()
		while root.Parent do
			task.wait(1)
			if current == "Nursery" or current == "Shop" or current == "Base" then
				Panels.Refresh()
			end
		end
	end)
end

return Panels
