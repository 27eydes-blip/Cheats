--[[
	ResultsUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > ResultsUI

	The "play again" flow after every round:
		round ends -> victory cutscene -> personal results screen
		(rank, points, XP + level bar, Candy Cash into the stocking, Snowflakes)
		-> big "🎄 Play Again" button.
	Play Again marks you ready. When EVERY player is ready the server cuts
	the intermission short (Config.Round.ReadySkipTo), so groups jump
	straight into the next round.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))
local Theme = require(Shared:WaitForChild("Theme", 20))
local Util = require(Shared:WaitForChild("Util", 20))

local ResultsUI = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors
local latest = nil -- last RoundResults payload
local readyPressed = false

-- How long after the round ends the results appear (lets the cutscene play).
ResultsUI.Delay = 6.5

local function ordinal(n: number): string
	local suffix = "th"
	local lastTwo = n % 100
	if lastTwo < 11 or lastTwo > 13 then
		local last = n % 10
		if last == 1 then
			suffix = "st"
		elseif last == 2 then
			suffix = "nd"
		elseif last == 3 then
			suffix = "rd"
		end
	end
	return tostring(n) .. suffix
end

local function statRow(parent: Instance, icon: string, label: string, value: string, order: number)
	local row = Theme.Panel(parent, { Size = UDim2.new(1, -8, 0, 46), LayoutOrder = order })
	Theme.Label(row, icon .. "  " .. label, {
		Size = UDim2.new(0.6, -10, 1, -12),
		Position = UDim2.fromOffset(14, 6),
		Font = Theme.BodyFont,
		TextXAlignment = Enum.TextXAlignment.Left,
	})
	local valueLabel = Theme.Label(row, value, {
		Size = UDim2.new(0.4, -14, 1, -12),
		Position = UDim2.new(0.6, 0, 0, 6),
		TextXAlignment = Enum.TextXAlignment.Right,
		TextColor3 = Colors.Gold,
	})
	-- Count-up pop.
	local scale = Theme.Make("UIScale", { Scale = 0.3, Parent = row })
	task.delay(order * 0.12, function()
		TweenService:Create(scale, TweenInfo.new(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
		Client.MusicController:Play("Click")
	end)
	return valueLabel
end

local function build(content: ScrollingFrame, ui)
	local r = latest
	if not r then
		Theme.Label(content, "No results yet!", { Size = UDim2.new(1, 0, 0, 40) })
		return nil
	end

	local title = "🎄 You placed " .. ordinal(r.Rank) .. " of " .. r.PlayerCount .. " 🎄"
	local color = Colors.Snow
	if r.Won then
		title = "🏆 YOU WON! MERRY VICTORY! 🏆"
		color = Colors.Gold
	elseif (r.Points or 0) == 0 or (r.Rank or 0) < 1 then
		-- Zero points: the place among tied players is only alphabetical (and
		-- "1st" would contradict a "No winner" banner), so do not show one.
		title = "❄ No plaza points this round - grab the plaza next time! ❄"
	end
	Theme.Label(content, title, { Size = UDim2.new(1, 0, 0, 50), TextColor3 = color, LayoutOrder = -1 })

	-- Round awards: MVP, most kills, most plaza time (cards with the winner).
	local AWARD_INFO = {
		MVP = { "🏅", "MVP", "pts" },
		MostKills = { "⚔", "Most Kills", "kills" },
		MostPlazaTime = { "⭐", "Most Plaza Time", "s held" },
	}
	if type(r.Awards) == "table" and #r.Awards > 0 then
		local row = Theme.Make("Frame", {
			Size = UDim2.new(1, 0, 0, 118),
			BackgroundTransparency = 1,
			LayoutOrder = 1,
			Parent = content,
		})
		Theme.Make("UIListLayout", {
			FillDirection = Enum.FillDirection.Horizontal,
			HorizontalAlignment = Enum.HorizontalAlignment.Center,
			Padding = UDim.new(0, 10),
			Parent = row,
		})
		for i, award in ipairs(r.Awards) do
			local info = AWARD_INFO[award.Key]
			if info then
				local mine = award.UserId == player.UserId
				local card = Theme.Panel(row, { Size = UDim2.fromOffset(220, 112), LayoutOrder = i })
				local stroke = card:FindFirstChildOfClass("UIStroke")
				if stroke and typeof(award.Color) == "Color3" then
					stroke.Color = award.Color
					stroke.Thickness = mine and 4 or 2
				end
				Theme.Label(card, info[1] .. " " .. info[2], { Size = UDim2.new(1, -10, 0, 34), Position = UDim2.fromOffset(5, 6), TextColor3 = Colors.Gold })
				Theme.Label(card, (mine and "⭐ YOU" or tostring(award.Name)), {
					Size = UDim2.new(1, -10, 0, 34),
					Position = UDim2.fromOffset(5, 40),
					Font = Theme.BodyFont,
					TextColor3 = (typeof(award.Color) == "Color3" and award.Color) or Colors.Snow,
				})
				Theme.Label(card, Util.FormatNumber(math.floor(tonumber(award.Value) or 0)) .. " " .. info[3], {
					Size = UDim2.new(1, -10, 0, 26),
					Position = UDim2.fromOffset(5, 78),
					Font = Theme.BodyFont,
					TextColor3 = Colors.Ice,
				})
				local scale = Theme.Make("UIScale", { Scale = 0.2, Parent = card })
				task.delay(0.15 + i * 0.18, function()
					TweenService:Create(scale, TweenInfo.new(0.4, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale = 1 }):Play()
					Client.MusicController:Play(mine and "QuestComplete" or "Click")
				end)
			end
		end
	end

	statRow(content, "⭐", "Plaza points", Util.FormatNumber(r.Points) .. "  (best " .. Util.FormatNumber(r.Best) .. ")", 2)
	statRow(content, "⚔", "Kills  •  best streak", Util.FormatNumber(r.Kills or 0) .. "  •  " .. tostring(r.BestStreak or 0), 3)
	statRow(content, "⏱", "Time holding the plaza", Util.FormatTime(r.PlazaSeconds or 0), 4)
	statRow(content, "✨", "XP earned", "+" .. Util.FormatNumber(r.XP), 5)
	statRow(content, "🧦", "Candy Cash for next round", "+🍬 " .. Util.FormatNumber(r.Cash), 6)
	if r.Snowflakes > 0 then
		statRow(content, "❄", "Festival Snowflakes", "+" .. r.Snowflakes, 7)
	end

	-- Level bar.
	local levelText = "Level " .. r.Level
	if r.Level > r.LevelBefore then
		levelText = "LEVEL UP! " .. r.LevelBefore .. " → " .. r.Level .. " 🎉"
	end
	Theme.Label(content, levelText, { Size = UDim2.new(1, 0, 0, 32), TextColor3 = Colors.Ice, LayoutOrder = 8 })
	local barBack = Theme.Make("Frame", {
		Size = UDim2.new(0.8, 0, 0, 18),
		BackgroundColor3 = Colors.Black,
		BorderSizePixel = 0,
		LayoutOrder = 9,
		Parent = content,
	})
	Theme.Corner(barBack, 9)
	local fill = Theme.Make("Frame", {
		Size = UDim2.fromScale(0, 1),
		BackgroundColor3 = Colors.Green,
		BorderSizePixel = 0,
		Parent = barBack,
	})
	Theme.Corner(fill, 9)
	task.delay(0.6, function()
		TweenService:Create(fill, TweenInfo.new(0.8, Enum.EasingStyle.Quad), {
			Size = UDim2.fromScale(math.clamp(r.XPNow / math.max(1, r.XPNext), 0, 1), 1),
		}):Play()
	end)

	if (player:GetAttribute("QuestsReady") or 0) > 0 then
		Theme.Label(content, "📜 You have quest rewards to claim!", {
			Size = UDim2.new(1, 0, 0, 28),
			Font = Theme.BodyFont,
			TextColor3 = Colors.Gold,
			LayoutOrder = 10,
		})
	end

	-- Buttons: right under the title, so Play Again is visible without
	-- scrolling past the award cards and stat rows on any screen.
	local buttons = Theme.Make("Frame", {
		Size = UDim2.new(1, 0, 0, 76),
		BackgroundTransparency = 1,
		LayoutOrder = 0,
		Parent = content,
	})
	Theme.Make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		Padding = UDim.new(0, 12),
		Parent = buttons,
	})
	local playAgain
	local function refreshReady()
		local gameState = Remotes.GameState()
		local readyCount = gameState:GetAttribute("ReadyCount") or 0
		local total = #Players:GetPlayers()
		if readyPressed then
			playAgain.Text = "✅ Ready! (" .. readyCount .. "/" .. total .. ")"
			Theme.SetButtonColor(playAgain, Colors.DarkGreen)
		else
			playAgain.Text = "🎄 Play Again"
		end
	end
	playAgain = Theme.Button(buttons, "🎄 Play Again", Colors.Green, function()
		if not readyPressed then
			readyPressed = true
			Remotes.Event("ReadyUp"):FireServer()
			refreshReady()
			task.delay(1.2, function()
				if ui:IsOpen("Results") then
					ui:Close()
				end
			end)
		end
	end, { Size = UDim2.fromOffset(260, 70) })
	Theme.Button(buttons, "📜 Quests", Colors.DarkGreen, function()
		ui:Open("Quests")
	end, { Size = UDim2.fromOffset(170, 70) })
	Theme.Button(buttons, "🎅 Shop", Colors.Purple, function()
		ui:Open("Shop")
	end, { Size = UDim2.fromOffset(170, 70) })

	local connection = Remotes.GameState():GetAttributeChangedSignal("ReadyCount"):Connect(refreshReady)
	refreshReady()
	return function()
		connection:Disconnect()
	end
end

function ResultsUI:Init(client)
	Client = client
end

function ResultsUI:Start()
	Client.ShopUI:RegisterPanel("Results", "Round Results", build)
	Remotes.Event("RoundResults").OnClientEvent:Connect(function(results)
		if type(results) ~= "table" then
			return
		end
		latest = results
		readyPressed = false
		task.delay(ResultsUI.Delay, function()
			-- Not over the main menu / intro flyover (a player idling there).
			if latest == results and not (Client.MainMenu and Client.MainMenu:IsBusy()) then
				Client.UIController:HideBanner() -- the winner banner would cover the results
				Client.ShopUI:Open("Results")
			end
		end)
	end)
	-- New round: close the results if still open.
	Remotes.GameState():GetAttributeChangedSignal("State"):Connect(function()
		if Remotes.GameState():GetAttribute("State") == "Playing" then
			readyPressed = false
			if Client.ShopUI:IsOpen("Results") then
				Client.ShopUI:Close()
			end
		end
	end)
end

return ResultsUI
