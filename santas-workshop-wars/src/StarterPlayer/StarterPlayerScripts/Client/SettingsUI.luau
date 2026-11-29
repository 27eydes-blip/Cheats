--[[
	SettingsUI  (ModuleScript)
	Location: StarterPlayer > StarterPlayerScripts > Client > SettingsUI

	Settings panel (opened from the ⚙ button): graphics quality, music and
	sound effects, plus a short "How to play" guide.
	Low quality = fewer snowflakes, no aurora/lantern animation, no unit
	sparkles and fewer twinkling lights. Best for phones.
]]

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local Theme = require(Shared:WaitForChild("Theme"))

local SettingsUI = {}

local Client
local Colors = Theme.Colors

local QUALITY_OPTIONS = { "Auto", "Low", "Medium", "High" }

local function row(parent: Instance, title: string, order: number): Frame
	local frame = Theme.Panel(parent, {
		Size = UDim2.new(1, -8, 0, 86),
		LayoutOrder = order,
	})
	Theme.Label(frame, title, {
		Size = UDim2.new(0, 200, 0, 34),
		Position = UDim2.fromOffset(14, 26),
		TextXAlignment = Enum.TextXAlignment.Left,
		TextColor3 = Colors.Gold,
	})
	local buttons = Theme.Make("Frame", {
		Name = "Buttons",
		Size = UDim2.new(1, -230, 0, 60),
		Position = UDim2.fromOffset(220, 13),
		BackgroundTransparency = 1,
		Parent = frame,
	})
	Theme.Make("UIListLayout", {
		FillDirection = Enum.FillDirection.Horizontal,
		Padding = UDim.new(0, 8),
		VerticalAlignment = Enum.VerticalAlignment.Center,
		Parent = buttons,
	})
	return buttons
end

local function build(content: ScrollingFrame, ui)
	local settings = Client.GraphicsSettings
	-- Every button's refresh, re-run when the settings change elsewhere (for example the saved settings
	-- arriving from the server after the panel was opened, or Auto quality stepping down).
	local refreshers = {}

	-- Graphics quality
	local qualityButtons = row(content, "❄ Graphics", 1)
	local qualityRefs = {}
	local function refreshQuality()
		for name, button in pairs(qualityRefs) do
			if settings.Choice == name then
				Theme.SetButtonColor(button, Colors.DarkGold)
			else
				Theme.SetButtonColor(button, Colors.NightLight)
			end
		end
	end
	-- The buttons share the row's width (4 x 110 + gaps = 464 did not fit the (1, -230) button area: ~462 on
	-- a 740 window and ~350 on a phone, so "High" was clipped off the panel).
	for _, name in ipairs(QUALITY_OPTIONS) do
		qualityRefs[name] = Theme.Button(qualityButtons, name, Colors.NightLight, function()
			settings:SetQuality(name)
			refreshQuality()
		end, { Size = UDim2.new(1 / #QUALITY_OPTIONS, -8 * (#QUALITY_OPTIONS - 1) / #QUALITY_OPTIONS, 0, 54) })
	end
	refreshQuality()
	table.insert(refreshers, refreshQuality)

	-- Music / SFX toggles
	local function toggleRow(title: string, order: number, get: () -> boolean, set: (boolean) -> ())
		local buttons = row(content, title, order)
		local button
		local function refresh()
			if get() then
				button.Text = "ON 🔔"
				Theme.SetButtonColor(button, Colors.Green)
			else
				button.Text = "OFF 🔕"
				Theme.SetButtonColor(button, Colors.Red)
			end
		end
		button = Theme.Button(buttons, "", Colors.Green, function()
			set(not get())
			refresh()
		end, { Size = UDim2.fromOffset(180, 54) })
		refresh()
		table.insert(refreshers, refresh)
	end
	toggleRow("🎵 Music", 2, function()
		return settings.Music
	end, function(on)
		settings:SetMusic(on)
	end)
	toggleRow("🔔 Sounds", 3, function()
		return settings.Sfx
	end, function(on)
		settings:SetSfx(on)
	end)
	toggleRow("📳 Screen shake", 4, function()
		return settings.ScreenShake
	end, function(on)
		settings:SetToggle("ScreenShake", on)
	end)
	toggleRow("🎬 Cutscenes", 5, function()
		return settings.Cutscenes
	end, function(on)
		settings:SetToggle("Cutscenes", on)
	end)

	-- How to play
	local guide = Theme.Panel(content, {
		Size = UDim2.new(1, -8, 0, 210),
		LayoutOrder = 9,
	})
	Theme.Label(guide, "🎅 How to play", {
		Size = UDim2.new(1, -20, 0, 34),
		Position = UDim2.fromOffset(10, 8),
		TextColor3 = Colors.Gold,
	})
	Theme.Label(guide, table.concat({
		"1. Step on the green gift buttons in your workshop to build machines.",
		"2. Machines fill your golden Collector pad. Step on it for Jingle Cash!",
		"3. Open ⚔ Army to recruit units. They march to the Frozen Star Plaza.",
		"4. Have the MOST units in the plaza to earn 1 point every second.",
		"5. Most points after 10 minutes wins a crown and bonus Candy Cash!",
	}, "\n"), {
		Size = UDim2.new(1, -24, 1, -52),
		Position = UDim2.fromOffset(12, 46),
		Font = Theme.BodyFont,
		TextXAlignment = Enum.TextXAlignment.Left,
		TextYAlignment = Enum.TextYAlignment.Top,
		TextWrapped = true,
	})
	local connection = settings.Changed:Connect(function()
		for _, refresh in ipairs(refreshers) do
			refresh()
		end
	end)
	return function()
		connection:Disconnect()
	end
end

function SettingsUI:Init(client)
	Client = client
end

function SettingsUI:Start()
	Client.ShopUI:RegisterPanel("Settings", "Settings", build)
end

return SettingsUI
