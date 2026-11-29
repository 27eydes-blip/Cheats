--[[
	CalloutUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > CalloutUI

	The big moments (the ones players clip and post):

	  * CALLOUTS: huge centre-screen text for everyone ("🚨 BOB STOLE ALICE'S
	    GOLDEN SANTA!", "✨ GLITTER REINDEER!", "❄️ BLIZZARD NIGHT!"). They
	    queue up so none is lost, and name the players so a clip explains
	    itself.
	  * THE STEAL ALERT for the victim: a siren, a flashing red frame and
	    "SOMEONE IS STEALING YOUR SNOWMAN!" -> "YOUR SNOWMAN WAS STOLEN!" with
	    a Revenge button, or a green "SAVED!" when the thief is tagged.
	  * A small feed line for steals between other players.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local Shared = ReplicatedStorage:WaitForChild("Shared", 20)
local Remotes = require(Shared:WaitForChild("Remotes", 20))

local CalloutUI = {}

local Client
local UI
local player = Players.LocalPlayer
local gui: ScreenGui
local queue: { any } = {}
local showing = false
local alertFrame: Frame? = nil
local alertToken = 0

local RED = Color3.fromRGB(255, 60, 60)
local GREEN = Color3.fromRGB(90, 230, 130)

-- Confetti: a burst of little squares falling from the top (count from the
-- graphics preset).
function CalloutUI:Confetti(color: Color3?)
	local count = Client.GraphicsSettings:Get().ConfettiCount
	local colors = { color or RED, Color3.fromRGB(255, 205, 60), Color3.fromRGB(255, 255, 255), Color3.fromRGB(90, 200, 120) }
	for i = 1, count do
		local piece = UI.Make("Frame", {
			Size = UDim2.fromOffset(10, 14),
			Position = UDim2.new(math.random(), 0, -0.05, 0),
			BackgroundColor3 = colors[i % #colors + 1],
			BorderSizePixel = 0,
			Rotation = math.random(0, 360),
			Parent = gui,
		})
		local tween = TweenService:Create(piece, TweenInfo.new(1.4 + math.random(), Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
			Position = UDim2.new(piece.Position.X.Scale + (math.random() - 0.5) * 0.2, 0, 1.1, 0),
			Rotation = piece.Rotation + math.random(-360, 360),
		})
		tween:Play()
		tween.Completed:Connect(function()
			piece:Destroy()
		end)
	end
end

local function showNext()
	if showing then
		return
	end
	local data = table.remove(queue, 1)
	if not data then
		return
	end
	showing = true
	Client.SoundController:Play(data.Sound)
	local color = typeof(data.Color) == "Color3" and data.Color or Color3.fromRGB(255, 255, 255)
	local frame = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 0.5),
		Position = UDim2.fromScale(0.5, 0.27),
		Size = UDim2.fromOffset(700, 120),
		BackgroundTransparency = 1,
		Parent = gui,
	})
	local title = UI:Label(frame, tostring(data.Text or ""), { Size = UDim2.new(1, 0, 0, 78), TextColor3 = color, MaxTextSize = 58, TextStrokeTransparency = 0, TextStrokeColor3 = Color3.fromRGB(20, 20, 40) })
	local sub = UI:Label(frame, tostring(data.Sub or ""), { Size = UDim2.new(1, 0, 0, 34), Position = UDim2.fromOffset(0, 80), MaxTextSize = 26, TextStrokeTransparency = 0.2 })
	local scale = UI.Make("UIScale", { Scale = 0.3, Parent = frame })
	TweenService:Create(scale, TweenInfo.new(0.35, Enum.EasingStyle.Back), { Scale = 1 }):Play()

	local mine = data.OwnerId == player.UserId
	if data.Kind == "Steal" then
		Client.CameraFX:Shake(mine and 0.9 or 0.4, 0.5)
		if mine then
			CalloutUI:Confetti(color)
		end
	elseif data.Kind == "Mutation" or data.Kind == "Secret" then
		if mine then
			CalloutUI:Confetti(color)
			Client.CameraFX:Punch(8)
		end
	elseif data.Kind == "Night" then
		Client.CameraFX:Shake(0.5, 0.8)
	elseif data.Kind == "Tag" and mine then
		CalloutUI:Confetti(GREEN)
	end

	local hold = (data.Kind == "NightWarn" or data.Kind == "Day" or data.Kind == "Restock") and 2 or 3.2
	task.delay(hold, function()
		local out = TweenService:Create(scale, TweenInfo.new(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Scale = 0 })
		out:Play()
		TweenService:Create(title, TweenInfo.new(0.25), { TextTransparency = 1, TextStrokeTransparency = 1 }):Play()
		TweenService:Create(sub, TweenInfo.new(0.25), { TextTransparency = 1, TextStrokeTransparency = 1 }):Play()
		task.wait(0.28)
		frame:Destroy()
		showing = false
		showNext()
	end)
end

-- data = { Text, Sub, Color, Sound, Kind, OwnerId }
function CalloutUI:Show(data: any)
	if type(data) ~= "table" then
		return
	end
	-- Never let the queue run minutes behind: keep the newest few.
	while #queue >= 4 do
		table.remove(queue, 1)
	end
	table.insert(queue, data)
	showNext()
end

--------------------------------------------------------------------------
-- The victim's alert
--------------------------------------------------------------------------
local function clearAlert()
	alertToken += 1
	if alertFrame then
		alertFrame:Destroy()
		alertFrame = nil
	end
end

-- A flashing frame around the whole screen + a big banner.
local function showAlert(title: string, sub: string, color: Color3, seconds: number, flash: boolean, revenge: boolean)
	clearAlert()
	local token = alertToken
	local frame = UI.Make("Frame", { Size = UDim2.fromScale(1, 1), BackgroundTransparency = 1, Parent = gui })
	local border = UI.Make("Frame", { Position = UDim2.fromOffset(14, 14), Size = UDim2.new(1, -28, 1, -28), BackgroundTransparency = 1, Parent = frame }, {
		UI.Make("UIStroke", { Color = color, Thickness = 14, ApplyStrokeMode = Enum.ApplyStrokeMode.Border, Transparency = 0.1 }),
	})
	local banner = UI.Make("Frame", {
		AnchorPoint = Vector2.new(0.5, 0),
		Position = UDim2.new(0.5, 0, 0.5, 40),
		Size = UDim2.fromOffset(620, 110),
		BackgroundColor3 = Color3.fromRGB(30, 10, 14),
		BackgroundTransparency = 0.15,
		Parent = frame,
	}, { UI.Corner(20), UI.Stroke(color, 5) })
	UI:Label(banner, title, { Size = UDim2.new(1, -20, 0, 64), Position = UDim2.fromOffset(10, 4), TextColor3 = color, MaxTextSize = 46, TextStrokeTransparency = 0 })
	UI:Label(banner, sub, { Size = UDim2.new(1, -20, 0, 34), Position = UDim2.fromOffset(10, 70), MaxTextSize = 24 })
	if revenge then
		UI:Button(frame, "😈 REVENGE", RED, function()
			clearAlert()
			UI:Open("Revenge")
		end, { AnchorPoint = Vector2.new(0.5, 0), Position = UDim2.new(0.5, 0, 0.5, 160), Size = UDim2.fromOffset(240, 62), MaxTextSize = 32 })
	end
	alertFrame = frame
	if flash then
		local stroke = border:FindFirstChildOfClass("UIStroke")
		if stroke then
			TweenService:Create(stroke, TweenInfo.new(0.28, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Transparency = 0.85 }):Play()
		end
	end
	task.delay(seconds, function()
		if alertToken == token then
			clearAlert()
		end
	end)
end

local function creatureName(data: any): string
	return string.upper(tostring(data.Name or "creature"))
end

local function onStealAlert(data: any)
	if type(data) ~= "table" then
		return
	end
	local thief = tostring(data.ThiefName or "Someone")
	if data.OwnerId == player.UserId then
		if data.Stage == "Grab" then
			Client.SoundController:Play("Siren")
			Client.SoundController:Chase(8)
			showAlert("🚨 SOMEONE IS STEALING YOUR " .. creatureName(data) .. "!", thief .. " is in your base. RUN BACK AND TAG THEM!", RED, (data.Seconds or 2) + 1, true, false)
			Client.CameraFX:Shake(0.6, 0.4)
		elseif data.Stage == "Stolen" then
			Client.SoundController:Play("Siren")
			Client.SoundController:Chase(45)
			showAlert("🚨 " .. string.upper(thief) .. " HAS YOUR " .. creatureName(data) .. "!", "You're faster than them. Run into them to tag!", RED, 8, true, false)
			Client.CameraFX:ChaseCam(data.ThiefId)
		elseif data.Stage == "Lost" then
			Client.SoundController:Chase(0)
			showAlert("💔 YOUR " .. creatureName(data) .. " WAS STOLEN!", thief .. " got away with it. Get it back: stealing back is 2x faster.", RED, 9, false, true)
			Client.CameraFX:Shake(1, 0.7)
			UI:RefreshProfile()
		elseif data.Stage == "Saved" then
			Client.SoundController:Chase(0)
			if data.WasCarrying then
				showAlert("🛡️ SAVED! YOUR " .. creatureName(data) .. " IS HOME", thief .. " didn't make it.", GREEN, 4, false, false)
			else
				clearAlert()
			end
		end
	elseif data.ThiefId ~= player.UserId and data.Stage == "Stolen" then
		UI:Toast({ Title = "🚨 Steal in progress!", Text = thief .. " is running off with a " .. tostring(data.Name), Kind = "steal" })
	end
end

function CalloutUI:Init(client)
	Client = client
	UI = client.UIController
	gui = UI:Gui("SAS_Callouts", 50)
end

function CalloutUI:Start()
	Remotes.Event("Callout").OnClientEvent:Connect(function(data)
		CalloutUI:Show(data)
	end)
	Remotes.Event("StealAlert").OnClientEvent:Connect(function(data)
		local ok, err = pcall(onStealAlert, data)
		if not ok then
			warn("[SAS] CalloutUI (Client/CalloutUI.luau): steal alert failed: " .. tostring(err))
		end
	end)
end

return CalloutUI
