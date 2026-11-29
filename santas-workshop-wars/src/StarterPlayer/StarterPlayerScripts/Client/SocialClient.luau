--[[
	SocialClient  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > SocialClient

	Social buttons on the right edge of the screen:
		😀 Emote   - festive emote wheel (Roblox default emotes + a burst
		             of confetti everyone sees). Winners cheer automatically.
		👀 Watch   - spectate mode (SpectateController)
		💌 Invite  - Roblox friend invite prompt (friends who join = bonus)
		🏆 Top     - global all-time leaderboard panel
	Plus a "Join your friend" prompt when a Roblox friend is playing Santa's
	Workshop Wars in another server.
]]

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SocialService = game:GetService("SocialService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local Remotes = require(Shared:WaitForChild("Remotes"))
local Theme = require(Shared:WaitForChild("Theme"))
local Util = require(Shared:WaitForChild("Util"))

local SocialClient = {}

local Client
local player = Players.LocalPlayer
local Colors = Theme.Colors
local wheel: Frame

--------------------------------------------------------------------------
-- Emotes
--------------------------------------------------------------------------
local function playEmote(emoteId: string)
	local humanoid = player.Character and player.Character:FindFirstChildOfClass("Humanoid")
	if humanoid then
		pcall(function()
			humanoid:PlayEmote(emoteId) -- default R15 emotes: wave, cheer, dance, laugh…
		end)
	end
	Remotes.Event("Emote"):FireServer(emoteId)
	wheel.Visible = false
end

-- Burst over whoever emoted (sent to everyone by the server).
local function emoteBurst(data)
	if type(data) ~= "table" or type(data.UserId) ~= "number" then
		return
	end
	local who = Players:GetPlayerByUserId(data.UserId)
	local root = who and who.Character and who.Character:FindFirstChild("HumanoidRootPart")
	if not root or not root:IsA("BasePart") then
		return
	end
	local camera = Workspace.CurrentCamera
	if camera and (camera.CFrame.Position - root.Position).Magnitude > 120 then
		return
	end
	local gui = Instance.new("BillboardGui")
	gui.Size = UDim2.fromOffset(70, 70)
	gui.StudsOffset = Vector3.new(0, 4, 0)
	gui.AlwaysOnTop = true
	gui.LightInfluence = 0
	gui.Parent = root
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.Text = tostring(data.Icon or "🎄")
	label.TextScaled = true
	label.Parent = gui
	TweenService:Create(gui, TweenInfo.new(1.5, Enum.EasingStyle.Quad), { StudsOffset = Vector3.new(0, 8, 0) }):Play()
	TweenService:Create(label, TweenInfo.new(1.5, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { TextTransparency = 1 }):Play()
	task.delay(1.6, function()
		gui:Destroy()
	end)
	Client.EffectsClient:Burst("Confetti", root.Position + Vector3.new(0, 3, 0), 16)
	Client.MusicController:Play("GiftPop")
end

--------------------------------------------------------------------------
-- Invite + join friend
--------------------------------------------------------------------------
local function invite()
	local ok, canInvite = pcall(function()
		return SocialService:CanSendGameInviteAsync(player)
	end)
	if ok and canInvite then
		pcall(function()
			SocialService:PromptGameInvite(player)
		end)
	else
		Client.UIController:Notify({ Title = "Invites unavailable", Text = "Roblox invites aren't available on this device.", Kind = "info" })
	end
end

local function joinPrompt(friend)
	local overlay = Client.UIController:GetOverlay()
	if not overlay then
		return
	end
	local panel = Theme.Panel(overlay, {
		Name = "JoinFriend",
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0, 150),
		Size = UDim2.fromOffset(520, 120),
		ZIndex = 5,
	})
	Theme.Label(panel, "🎄 " .. friend.DisplayName .. " is playing in another server!", {
		Size = UDim2.new(1, -20, 0, 40),
		Position = UDim2.fromOffset(10, 8),
		Font = Theme.BodyFont,
	})
	Theme.Button(panel, "🛷 Join them", Colors.Green, function()
		Remotes.Event("JoinFriend"):FireServer(friend.VisitorId, friend.GameId)
		panel:Destroy()
	end, { Size = UDim2.fromOffset(230, 56), Position = UDim2.fromOffset(14, 54) })
	Theme.Button(panel, "Stay here", Colors.NightLight, function()
		panel:Destroy()
	end, { Size = UDim2.fromOffset(230, 56), Position = UDim2.new(1, -244, 0, 54) })
	task.delay(25, function()
		if panel.Parent then
			panel:Destroy()
		end
	end)
end

local function checkFriendsOnline()
	local ok, friends = pcall(function()
		return player:GetFriendsOnline(50)
	end)
	if not ok or type(friends) ~= "table" then
		return
	end
	for _, friend in ipairs(friends) do
		-- LocationType 4 = in a game. Same game, different server.
		if friend.LocationType == 4 and friend.PlaceId == game.PlaceId and type(friend.GameId) == "string" and friend.GameId ~= game.JobId then
			joinPrompt(friend)
			return -- one prompt is enough
		end
	end
end

--------------------------------------------------------------------------
-- Global leaderboard panel
--------------------------------------------------------------------------
local function buildTop(frame: ScrollingFrame)
	local ok, top = pcall(function()
		return HttpService:JSONDecode(Remotes.GameState():GetAttribute("GlobalBoard") or "{}")
	end)
	if not ok or type(top) ~= "table" then
		top = {}
	end
	for order, section in ipairs({ { "Wins", "🏆 Most Wins" }, { "Points", "⭐ Most Plaza Points" } }) do
		Theme.Label(frame, section[2], {
			Size = UDim2.new(1, 0, 0, 34),
			TextColor3 = Colors.Gold,
			LayoutOrder = order * 10,
		})
		local list = top[section[1]] or {}
		if #list == 0 then
			Theme.Label(frame, "No champions yet. Be the first! 🎄", {
				Size = UDim2.new(1, 0, 0, 28),
				Font = Theme.BodyFont,
				LayoutOrder = order * 10 + 1,
			})
		end
		for i, entry in ipairs(list) do
			local row = Theme.Panel(frame, { Size = UDim2.new(1, -8, 0, 36), LayoutOrder = order * 10 + i })
			local color = Colors.Snow
			if i == 1 then
				color = Colors.Gold
			end
			Theme.Label(row, "#" .. i .. "  " .. tostring(entry.Name), {
				Size = UDim2.new(0.7, -10, 1, -8),
				Position = UDim2.fromOffset(10, 4),
				Font = Theme.BodyFont,
				TextXAlignment = Enum.TextXAlignment.Left,
				TextColor3 = color,
			})
			Theme.Label(row, Util.FormatNumber(tonumber(entry.Value) or 0), {
				Size = UDim2.new(0.3, -10, 1, -8),
				Position = UDim2.new(0.7, 0, 0, 4),
				TextXAlignment = Enum.TextXAlignment.Right,
				TextColor3 = Colors.Gold,
			})
		end
	end
	return nil
end

--------------------------------------------------------------------------
-- Lifecycle
--------------------------------------------------------------------------
function SocialClient:Init(client)
	Client = client
end

function SocialClient:Start()
	local overlay = Client.UIController:GetOverlay()
	if not overlay then
		return
	end

	-- 2x2 button grid under the cash panel: clear of the Nice List (top right),
	-- the thumbstick (bottom left) and the jump button (bottom right) on phones.
	local column = Theme.Make("Frame", {
		Name = "SocialButtons",
		Position = UDim2.fromOffset(12, 250),
		Size = UDim2.fromOffset(2 * 66 + 8, 2 * 66 + 8),
		BackgroundTransparency = 1,
		Parent = overlay,
	})
	Theme.Make("UIGridLayout", {
		CellSize = UDim2.fromOffset(64, 64),
		CellPadding = UDim2.fromOffset(8, 8),
		SortOrder = Enum.SortOrder.LayoutOrder,
		Parent = column,
	})
	local buttons = {
		{ "😀", "Emote", function()
			wheel.Visible = not wheel.Visible
		end },
		{ "👀", "Watch", function()
			Client.SpectateController:Toggle()
		end },
		{ "💌", "Invite", invite },
		{ "🏆", "Top", function()
			Client.ShopUI:Toggle("Top")
		end },
	}
	for i, info in ipairs(buttons) do
		local button = Theme.Button(column, "", Colors.NightLight, info[3], {
			LayoutOrder = i,
		})
		Theme.Label(button, info[1], { Size = UDim2.new(1, 0, 0.6, 0), Font = Theme.BodyFont })
		Theme.Label(button, info[2], { Size = UDim2.new(1, 0, 0.34, 0), Position = UDim2.fromScale(0, 0.64) })
	end

	-- Emote wheel.
	wheel = Theme.Panel(overlay, {
		Name = "EmoteWheel",
		Position = UDim2.fromOffset(164, 230),
		Size = UDim2.fromOffset(2 * 96 + 24, 2 * 96 + 24),
		Visible = false,
	})
	Theme.Make("UIGridLayout", {
		CellSize = UDim2.fromOffset(92, 92),
		CellPadding = UDim2.fromOffset(8, 8),
		HorizontalAlignment = Enum.HorizontalAlignment.Center,
		VerticalAlignment = Enum.VerticalAlignment.Center,
		Parent = wheel,
	})
	for _, emote in ipairs(Config.Social.Emotes) do
		local button = Theme.Button(wheel, "", Colors.Green, function()
			playEmote(emote.Id)
		end, {})
		Theme.Label(button, emote.Icon, { Size = UDim2.new(1, 0, 0.62, 0), Font = Theme.BodyFont })
		Theme.Label(button, emote.Name, { Size = UDim2.new(1, 0, 0.32, 0), Position = UDim2.fromScale(0, 0.66) })
	end

	-- Stay under the Cash panel: it moves down on portrait phones (UIController stacks the HUD there).
	-- In landscape it ends at y <= ~238, so the buttons keep their old y = 250 / wheel y = 230.
	local function place(layout)
		local y = math.max(250, ((layout and layout.CashBottom) or 0) + 12)
		column.Position = UDim2.fromOffset(12, y)
		wheel.Position = UDim2.fromOffset(164, y - 20)
	end
	place(Client.UIController.Layout)
	Client.UIController.LayoutChanged:Connect(place)

	Client.ShopUI:RegisterPanel("Top", "Global Nice List", buildTop)

	Remotes.Event("Effect").OnClientEvent:Connect(function(kind, data)
		if kind == "Emote" then
			emoteBurst(data)
		end
	end)
	-- Winners celebrate automatically.
	Remotes.Event("RoundEnded").OnClientEvent:Connect(function(results)
		if type(results) == "table" and type(results.WinnerIds) == "table" and table.find(results.WinnerIds, player.UserId) then
			task.delay(1, playEmote, "cheer")
		end
	end)

	task.delay(8, checkFriendsOnline)
end

return SocialClient
