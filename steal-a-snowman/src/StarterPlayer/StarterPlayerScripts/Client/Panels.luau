--[[
	Panels  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > Panels

	The pop-up windows behind the HUD buttons. Each one is rebuilt from the
	newest server snapshot (UI.Profile) whenever it opens or the profile
	changes. Buttons only send REQUESTS; the server decides.

		Base     your creatures (sell), upgrades, lock price, base skins
		Eggs     rotating egg shop + restock timer, your eggs, your nests,
		         the limited-time event shop
		Revenge  who robbed you; Track points an arrow at their base
		Top      global leaderboard of the richest bases
		Store    game passes and Robux items (TODO(ID) = "coming soon")
		Settings graphics quality, music, sounds, screen shake, chase camera
		Offline  "while you were away" payout
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SocialService = game:GetService("SocialService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Config = require(Shared:WaitForChild("Config", 20))
local GameMath = require(Shared:WaitForChild("GameMath", 20))
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local Panels = {}

local Client
local UI
local player = Players.LocalPlayer
local shopData: any = nil
local eggTimers: { any } = {} -- labels in the Eggs window that count down
local shopFetchedAt = 0
local topData: any = nil

local function send(name: string, ...: any)
	Remotes.Event(name):FireServer(...)
end

local function clear(content: Instance)
	for _, child in ipairs(content:GetChildren()) do
		if not child:IsA("UIListLayout") then
			child:Destroy()
		end
	end
end

-- A row: text on the left, optional button on the right.
local function row(content: Instance, order: number, title: string, sub: string, color: Color3?): Frame
	local frame = UI.Make("Frame", {
		Size = UDim2.new(1, -10, 0, 58),
		BackgroundColor3 = UI.Colors.PanelLight,
		LayoutOrder = order,
		Parent = content,
	}, { UI.Corner(12) })
	UI:Label(frame, title, { Name = "Title", Size = UDim2.new(1, -170, 0, 30), Position = UDim2.fromOffset(12, 3), TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = color or UI.Colors.Text, MaxTextSize = 22 })
	UI:Label(frame, sub, { Name = "Sub", Size = UDim2.new(1, -170, 0, 22), Position = UDim2.fromOffset(12, 32), TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = UI.Colors.Dim, MaxTextSize = 16 })
	return frame
end

local function rowButton(frame: Frame, text: string, color: Color3, onClick: () -> ()): TextButton
	return UI:Button(frame, text, color, onClick, { Size = UDim2.fromOffset(146, 44), Position = UDim2.new(1, -154, 0, 7), MaxTextSize = 20 })
end

local function header(content: Instance, order: number, text: string): TextLabel
	return UI:Label(content, text, { Size = UDim2.new(1, -10, 0, 28), LayoutOrder = order, TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = UI.Colors.Gold, MaxTextSize = 22 })
end

local function creatureLabel(typeId: string, mutation: string?): (string, Color3)
	local creature = Config.GetCreature(typeId)
	local rarity = creature and Config.Rarities[creature.Rarity]
	local mutationInfo = Config.GetMutation(mutation)
	local icon = (mutationInfo and mutationInfo.Icon or "") .. (creature and creature.Icon or "")
	return icon .. " " .. Util.CreatureName(typeId, mutation), rarity and rarity.Color or UI.Colors.Text
end

--------------------------------------------------------------------------
-- Base
--------------------------------------------------------------------------
local function buildBase()
	local panel = UI:GetPanel("Base")
	local profile = UI.Profile
	if not panel or not profile then
		return
	end
	local content = panel.Content
	clear(content)
	panel.Title.Text = string.format("🏠 My Base  📦 %d/%d", #profile.Creatures, profile.Slots)

	header(content, 1, "Upgrades")
	for index, kind in ipairs(Config.UpgradeOrder) do
		local upgrade = Config.Upgrades[kind]
		local level = profile.Upgrades[kind] or 0
		local cost = profile.UpgradeCosts[kind] or 0
		local maxed = level >= GameMath.MaxLevel(kind)
		local frame = row(content, 1 + index, string.format("%s %s  Lv %d/%d", upgrade.Icon, upgrade.Name, level, GameMath.MaxLevel(kind)), upgrade.Text)
		if maxed then
			rowButton(frame, "MAX", UI.Colors.Grey, function() end)
		else
			rowButton(frame, "🍬 " .. Util.Short(cost), profile.Cash >= cost and UI.Colors.Green or UI.Colors.Grey, function()
				send("BuyUpgrade", kind)
			end)
		end
	end
	local lockText = profile.LockedFor > 0 and ("Locked for " .. Util.FormatTime(profile.LockedFor))
		or (profile.LockReadyIn > 0 and ("Recharging " .. Util.FormatTime(profile.LockReadyIn)) or "Stand on the gold pad in your base")
	row(content, 8, "🔒 Base lock  🍬 " .. Util.Short(profile.LockCost), lockText .. ". Costs more as you earn more.")

	header(content, 10, "Creatures (sell for half price)")
	local list = table.clone(profile.Creatures)
	table.sort(list, function(a, b)
		return a.Income > b.Income
	end)
	for index, creature in ipairs(list) do
		local name, color = creatureLabel(creature.Type, creature.Mut)
		local frame = row(content, 10 + index, name, string.format("+🍬 %s/s", Util.Short(creature.Income)), color)
		rowButton(frame, "Sell 🍬 " .. Util.Short(creature.Sell), UI.Colors.Red, function()
			send("SellCreature", creature.Uid)
		end)
	end
	if #list == 0 then
		row(content, 11, "No creatures yet", "Buy one off the conveyor belt in the middle of the map!")
	end

	header(content, 100, "Base skins (looks only)")
	for index, skinId in ipairs(Config.SkinOrder) do
		local skin = Config.Skins[skinId]
		local owned = profile.Skins and profile.Skins[skinId]
		local frame = row(content, 100 + index, skin.Icon .. " " .. skin.Name, profile.Skin == skinId and "Equipped" or (owned and "Owned" or "In the Store"))
		if profile.Skin == skinId then
			rowButton(frame, "✔", UI.Colors.Grey, function() end)
		elseif owned then
			rowButton(frame, "Equip", UI.Colors.Blue, function()
				send("EquipSkin", skinId)
			end)
		else
			rowButton(frame, "Store", UI.Colors.Gold, function()
				UI:Open("Store")
			end)
		end
	end
end

--------------------------------------------------------------------------
-- Eggs (shop + nursery)
--------------------------------------------------------------------------
local function fetchShop(force: boolean?)
	if not force and os.clock() - shopFetchedAt < 2 then
		return
	end
	shopFetchedAt = os.clock()
	task.spawn(function()
		local ok, data = pcall(function()
			return Remotes.Function("GetShop"):InvokeServer()
		end)
		if ok and type(data) == "table" then
			data.FetchedAt = os.clock()
			shopData = data
			if UI:IsOpen("Eggs") then
				Panels:BuildEggs()
			end
		end
	end)
end

function Panels:BuildEggs()
	local panel = UI:GetPanel("Eggs")
	local profile = UI.Profile
	if not panel or not profile then
		return
	end
	local content = panel.Content
	clear(content)
	eggTimers = {}
	local now = profile.Now + (os.clock() - (profile.ReceivedAt or os.clock()))

	header(content, 1, "🪺 My nests (eggs hatch even while you're offline)")
	for slot = 1, profile.NestCount do
		local nest = nil
		for _, entry in ipairs(profile.Nests) do
			if entry.Slot == slot then
				nest = entry
			end
		end
		if nest then
			local egg = Config.Eggs[nest.Egg]
			local left = nest.ReadyAt - now
			local frame = row(content, 1 + slot, string.format("Nest %d: %s %s", slot, egg.Icon, egg.Name), left > 0 and ("Hatches in " .. Util.FormatLongTime(left)) or "READY TO HATCH!")
			if left <= 0 then
				rowButton(frame, "🐣 Hatch!", UI.Colors.Green, function()
					send("HatchEgg", slot)
				end)
			else
				local wait = rowButton(frame, Util.FormatTime(left), UI.Colors.Grey, function()
					send("HatchEgg", slot)
				end)
				table.insert(eggTimers, { Kind = "Nest", EndsAt = os.clock() + left, Sub = frame:FindFirstChild("Sub"), Button = wait })
			end
		else
			-- Plant the best egg you own with one tap.
			local best = nil
			for _, eggId in ipairs(Config.EggOrder) do
				if (profile.Eggs[eggId] or 0) > 0 then
					best = eggId
				end
			end
			local frame = row(content, 1 + slot, "Nest " .. slot .. ": empty", best and "Tap to plant an egg" or "Buy an egg below")
			if best then
				rowButton(frame, "Plant " .. Config.Eggs[best].Icon, UI.Colors.Green, function()
					send("PlantEgg", slot, best)
				end)
			end
		end
	end
	local owned = {}
	for _, eggId in ipairs(Config.EggOrder) do
		local count = profile.Eggs[eggId] or 0
		if count > 0 then
			table.insert(owned, string.format("%s x%d", Config.Eggs[eggId].Icon, count))
		end
	end
	row(content, 9, "My eggs: " .. (#owned > 0 and table.concat(owned, "   ") or "none"), "Each nest plants the best egg you own. More nests: Base > Upgrades.")

	local restockIn = shopData and math.max(0, shopData.RestockIn - (os.clock() - shopData.FetchedAt)) or 0
	local shopHeader = header(content, 20, "🥚 Egg shop   (restocks in " .. Util.FormatTime(restockIn) .. ")")
	table.insert(eggTimers, { Kind = "Restock", EndsAt = os.clock() + restockIn, Label = shopHeader })
	if shopData then
		for index, entry in ipairs(shopData.Stock) do
			local egg = Config.Eggs[entry.Id]
			local frame = row(content, 20 + index, string.format("%s %s   x%d left", egg.Icon, egg.Name, entry.Left), string.format("Hatches in %s • mutation luck x%s", Util.FormatLongTime(egg.HatchSeconds), tostring(egg.Luck)))
			if entry.Left > 0 then
				rowButton(frame, "🍬 " .. Util.Short(entry.Price), profile.Cash >= entry.Price and UI.Colors.Green or UI.Colors.Grey, function()
					send("BuyEgg", entry.Id)
					task.delay(0.4, fetchShop, true)
				end)
			else
				rowButton(frame, "SOLD OUT", UI.Colors.Grey, function() end)
			end
		end
		local restock = row(content, 30, "🔄 Restock now", "New eggs just for you, right away.")
		rowButton(restock, profile.OnSale and profile.OnSale.Restock and "R$ " .. Config.Monetization.ProductInfo.Restock.Price or "Coming soon", UI.Colors.Gold, function()
			send("BuyProduct", "Restock")
		end)
		if shopData.Event and shopData.Event.Open then
			header(content, 40, "🎁 " .. shopData.Event.Name .. " (limited time!)")
			for index, item in ipairs(shopData.Event.Items) do
				if item.Kind == "Egg" then
					local egg = Config.Eggs[item.Id]
					local frame = row(content, 40 + index, string.format("%s %s   %d left for you", egg.Icon, egg.Name, math.max(0, item.Left)), "Only during the event. Can hatch a Sugar Plum Fairy!")
					rowButton(frame, "🍬 " .. Util.Short(item.Price), UI.Colors.Green, function()
						send("BuyEventItem", item.Id)
						task.delay(0.4, fetchShop, true)
					end)
				else
					local skin = Config.Skins[item.Id]
					local frame = row(content, 40 + index, skin.Icon .. " " .. skin.Name, item.Owned and "Owned" or "Event-only base skin")
					if not item.Owned then
						rowButton(frame, "Get", UI.Colors.Gold, function()
							send("BuyEventItem", item.Id)
						end)
					end
				end
			end
		end
	else
		row(content, 21, "Loading the shop...", "")
	end
end

-- Updates the countdown texts once a second (the window is only rebuilt
-- when an egg becomes ready, so buttons are never replaced mid-tap).
function Panels:TickEggs()
	local rebuild = false
	for _, timer in ipairs(eggTimers) do
		local left = timer.EndsAt - os.clock()
		if timer.Kind == "Nest" then
			if left <= 0 then
				rebuild = true
			else
				if timer.Sub then
					timer.Sub.Text = "Hatches in " .. Util.FormatLongTime(left)
				end
				if timer.Button then
					timer.Button.Text = Util.FormatTime(left)
				end
			end
		elseif timer.Label then
			timer.Label.Text = "🥚 Egg shop   (restocks in " .. Util.FormatTime(math.max(0, left)) .. ")"
		end
	end
	if rebuild then
		self:BuildEggs()
	end
end

--------------------------------------------------------------------------
-- Revenge
--------------------------------------------------------------------------
local function buildRevenge()
	local panel = UI:GetPanel("Revenge")
	local profile = UI.Profile
	if not panel or not profile then
		return
	end
	local content = panel.Content
	clear(content)
	local list = profile.Revenge or {}
	if #list == 0 then
		row(content, 1, "Nobody has robbed you... yet", "When someone steals from you, they show up here.")
	end
	for index, entry in ipairs(list) do
		local when = entry.Ago < 90 and "just now" or (Util.FormatLongTime(entry.Ago) .. " ago")
		local status = entry.Online and (entry.Active and "In this server. Steal back 2x faster + bonus!" or "In this server.") or "Not in this server"
		local frame = row(content, index, string.format("😈 %s took your %s", entry.Name, entry.Creature), when .. " • " .. status, entry.Online and UI.Colors.Text or UI.Colors.Dim)
		if entry.Online then
			if profile.RevengeTarget == entry.UserId then
				rowButton(frame, "Tracking ✔", UI.Colors.Grey, function()
					send("SetRevengeTarget", 0)
					task.delay(0.3, function()
						UI:RefreshProfile()
					end)
				end)
			else
				rowButton(frame, "🎯 Track", UI.Colors.Red, function()
					send("SetRevengeTarget", entry.UserId)
					UI:Close()
					task.delay(0.3, function()
						UI:RefreshProfile()
					end)
				end)
			end
		end
	end
	row(content, 50, string.format("Steals: %d   Robbed: %d   Tags: %d", profile.Stats.Steals or 0, profile.Stats.Robbed or 0, profile.Stats.Tags or 0), "Run into a thief to tag them. Your creature comes straight back.")
end

--------------------------------------------------------------------------
-- Top (global leaderboard)
--------------------------------------------------------------------------
local function buildTop()
	local panel = UI:GetPanel("Top")
	if not panel then
		return
	end
	local content = panel.Content
	clear(content)
	if not topData or #topData == 0 then
		row(content, 1, "Loading the richest bases...", "Updated every minute or two.")
		return
	end
	for rank, entry in ipairs(topData) do
		local medal = rank == 1 and "🥇" or (rank == 2 and "🥈" or (rank == 3 and "🥉" or (rank .. ".")))
		row(content, rank, string.format("%s %s", medal, tostring(entry.Name)), "🍬 " .. Util.Short(entry.Value) .. " base value", entry.UserId == player.UserId and UI.Colors.Gold or UI.Colors.Text)
	end
end

local function fetchTop()
	task.spawn(function()
		local ok, data = pcall(function()
			return Remotes.Function("GetLeaderboard"):InvokeServer()
		end)
		if ok and type(data) == "table" then
			topData = data
			if UI:IsOpen("Top") then
				buildTop()
			end
		end
	end)
end

--------------------------------------------------------------------------
-- Store (Robux)
--------------------------------------------------------------------------
local function buildStore()
	local panel = UI:GetPanel("Store")
	local profile = UI.Profile
	if not panel or not profile then
		return
	end
	local content = panel.Content
	clear(content)
	local passes = profile.Passes or {}
	local onSale = profile.OnSale or {}
	header(content, 1, "Game passes (keep forever)")
	local order = 1
	for _, key in ipairs({ "DoubleCash", "VIP", "SkinGingerbread", "SkinIcePalace" }) do
		local info = Config.Monetization.PassInfo[key]
		order += 1
		local frame = row(content, order, info.Icon .. " " .. info.Name, info.Text)
		if passes[key] then
			rowButton(frame, "Owned ✔", UI.Colors.Grey, function() end)
		elseif onSale[key] then
			rowButton(frame, "R$ " .. info.Price, UI.Colors.Gold, function()
				send("BuyPass", key)
			end)
		else
			rowButton(frame, "Coming soon", UI.Colors.Grey, function() end)
		end
	end
	header(content, 20, "Boosts")
	for index, key in ipairs({ "Restock", "BaseLock5" }) do
		local info = Config.Monetization.ProductInfo[key]
		local sub = info.Text
		if key == "BaseLock5" and (profile.RobuxLockWait or 0) > 0 then
			sub = "Ready again in " .. Util.FormatLongTime(profile.RobuxLockWait)
		end
		local frame = row(content, 20 + index, info.Icon .. " " .. info.Name, sub)
		if onSale[key] then
			rowButton(frame, "R$ " .. info.Price, UI.Colors.Gold, function()
				send("BuyProduct", key)
			end)
		else
			rowButton(frame, "Coming soon", UI.Colors.Grey, function() end)
		end
	end
	row(content, 40, "Fair play", "Nothing here makes you steal faster or makes creatures un-stealable.")
end

--------------------------------------------------------------------------
-- Settings
--------------------------------------------------------------------------
local QUALITIES = { "Auto", "Low", "Medium", "High" }

local function buildSettings()
	local panel = UI:GetPanel("Settings")
	if not panel then
		return
	end
	local content = panel.Content
	clear(content)
	local settings = Client.GraphicsSettings
	local quality = row(content, 1, "🖥️ Graphics: " .. settings.Choice, "Now using " .. settings.Quality .. ". Auto picks Low on phones.")
	rowButton(quality, "Change", UI.Colors.Blue, function()
		local index = table.find(QUALITIES, settings.Choice) or 1
		settings:SetQuality(QUALITIES[index % #QUALITIES + 1])
		buildSettings()
	end)
	local toggles = {
		{ "Music", "🎵 Music", "Background music" },
		{ "Sfx", "🔊 Sounds", "Sound effects and the siren" },
		{ "ScreenShake", "📳 Screen shake", "Shakes on steals and big moments" },
		{ "ChaseCam", "🎥 Chase camera", "Slow-motion look at the thief when you get robbed" },
	}
	for index, toggle in ipairs(toggles) do
		local on = (settings :: any)[toggle[1]] == true
		local frame = row(content, 1 + index, toggle[2], toggle[3])
		rowButton(frame, on and "ON" or "OFF", on and UI.Colors.Green or UI.Colors.Grey, function()
			settings:SetToggle(toggle[1], not on)
			buildSettings()
		end)
	end
	row(content, 20, Config.GameName, Config.Pitch)
end

--------------------------------------------------------------------------
-- Offline payout
--------------------------------------------------------------------------
local function buildOffline(data: any)
	local panel = UI:GetPanel("Offline")
	if not panel or type(data) ~= "table" then
		return
	end
	local content = panel.Content
	clear(content)
	UI:Label(content, "🍬 +" .. Util.Short(data.Cash or 0), { Size = UDim2.new(1, -10, 0, 90), LayoutOrder = 1, TextColor3 = UI.Colors.Gold, MaxTextSize = 70 })
	UI:Label(content, string.format("Your creatures kept working for %s%s", Util.FormatLongTime(data.Seconds or 0), data.Capped and " (the most they can save up)" or ""), { Size = UDim2.new(1, -10, 0, 50), LayoutOrder = 2, TextColor3 = UI.Colors.Dim, MaxTextSize = 22 })
	UI:Button(content, "Awesome!", UI.Colors.Green, function()
		UI:Close()
	end, { Size = UDim2.new(1, -10, 0, 60), LayoutOrder = 3, MaxTextSize = 30 })
	UI:PulseCash()
end

--------------------------------------------------------------------------
-- Invite
--------------------------------------------------------------------------
function Panels:Invite()
	local ok, canSend = pcall(function()
		return SocialService:CanSendGameInviteAsync(player)
	end)
	if ok and canSend then
		pcall(function()
			SocialService:PromptGameInvite(player)
		end)
	else
		UI:Toast({ Title = "👥 Invite friends", Text = string.format("+%d%% Candy Cash for every friend in your server!", Config.Social.FriendBonus * 100), Kind = "info" })
	end
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
local BUILDERS: { [string]: (any) -> () } = {
	Base = buildBase,
	Eggs = function()
		Panels:BuildEggs()
	end,
	Revenge = buildRevenge,
	Top = buildTop,
	Store = buildStore,
	Settings = buildSettings,
	Offline = buildOffline,
}

function Panels:Init(client)
	Client = client
	UI = client.UIController
	UI:Panel("Base", "🏠 My Base")
	UI:Panel("Eggs", "🥚 Eggs & Nursery")
	UI:Panel("Revenge", "😈 Revenge")
	UI:Panel("Top", "🏆 Richest Bases")
	UI:Panel("Store", "🛒 Store")
	UI:Panel("Settings", "⚙️ Settings")
	UI:Panel("Offline", "💤 While you were away...")
end

function Panels:Start()
	UI.PanelOpened:Connect(function(name, data)
		if not name then
			return
		end
		if name == "Eggs" then
			fetchShop(true)
		elseif name == "Top" then
			fetchTop()
		elseif name ~= "Offline" and name ~= "Settings" then
			UI:RefreshProfile()
		end
		local build = BUILDERS[name]
		if build then
			build(data)
		end
	end)
	UI.ProfileChanged:Connect(function(profile)
		profile.ReceivedAt = os.clock()
		for name, build in pairs(BUILDERS) do
			if name ~= "Offline" and UI:IsOpen(name) then
				build(nil)
			end
		end
	end)
	-- Refresh the shop window when the server restocks, and its countdown.
	Remotes.GameState():GetAttributeChangedSignal("RestockId"):Connect(function()
		shopData = nil
		if UI:IsOpen("Eggs") then
			fetchShop(true)
		end
	end)
	task.spawn(function()
		while true do
			task.wait(1)
			if UI:IsOpen("Eggs") and UI.Profile then
				pcall(Panels.TickEggs, Panels)
			end
		end
	end)
end

return Panels
