--[[
	Config  (ModuleScript)
	Location: ReplicatedStorage > Shared > Config

	Every tunable number in Santa's Workshop Wars lives here: costs, unit
	stats, round timing, sound IDs, colors and graphics presets.
	Both the server and the clients read this module, but ONLY the server
	ever decides what a purchase costs or how much damage a unit deals,
	so editing this file on a hacked client changes nothing.
]]

local Config = {}

Config.GameName = "Santa's Workshop Wars"

-- Prints extra information to the output window when true.
Config.Debug = false

--------------------------------------------------------------------------
-- MAP
--------------------------------------------------------------------------
Config.Map = {
	Radius = 320, -- radius of the snowy ground disc
	PlotCount = 8, -- 4 to 8 tycoon plots arranged like a wheel
	PlotDistance = 225, -- distance from the map center to each plot center
	PlotSize = 90, -- plots are square, PlotSize x PlotSize studs
	PlazaRadius = 42, -- radius of the Frozen Star Plaza (the capture zone)
	CenterTreeHeight = 62,
	GroundY = 0, -- the Y value of the top of the ground

	-- Every Nth string-light bulb gets a real PointLight (the rest only glow).
	-- Lower = prettier but slower. 6 is a good balance for phones.
	PointLightEvery = 6,
}

-- One color per plot. Units, banners, the capture bar and the center star
-- all use the owner's plot color.
Config.PlotColors = {
	Color3.fromRGB(230, 45, 60), -- Ruby Red
	Color3.fromRGB(40, 190, 90), -- Holly Green
	Color3.fromRGB(70, 150, 255), -- Frost Blue
	Color3.fromRGB(255, 200, 40), -- Golden
	Color3.fromRGB(255, 110, 190), -- Candy Pink
	Color3.fromRGB(160, 90, 255), -- Royal Purple
	Color3.fromRGB(255, 140, 40), -- Tangerine
	Color3.fromRGB(40, 220, 210), -- Snow Teal
}
Config.PlotColorNames = {
	"Ruby Red",
	"Holly Green",
	"Frost Blue",
	"Golden",
	"Candy Pink",
	"Royal Purple",
	"Tangerine",
	"Snow Teal",
}

-- Color of the center star when nobody controls the plaza.
Config.NeutralStarColor = Color3.fromRGB(255, 236, 170)

--------------------------------------------------------------------------
-- ROUNDS
--------------------------------------------------------------------------
Config.Round = {
	Duration = 600, -- 10 minute rounds
	Intermission = 30, -- lobby time between rounds
	EndCelebration = 12, -- fireworks + winner banner time
	MinPlayers = 1, -- set to 2 for live servers so solo players wait

	WinnerBonusCash = 1000, -- added to the winner's Stocking (spent next round)
	ParticipationCash = 100, -- everyone who played gets this in their Stocking
	WinXP = 150,
	ParticipationXP = 25,
	XPPerPoint = 1,
}

-- XP needed to go from `level` to `level + 1`.
function Config.XPForLevel(level: number): number
	return math.floor(100 * level ^ 1.35)
end

--------------------------------------------------------------------------
-- TYCOON
--------------------------------------------------------------------------
Config.Tycoon = {
	StartingCash = 150, -- Candy Cash every player starts each round with
	TickSeconds = 1.5, -- how often machines produce (before Speed upgrades)
	BaseIncome = 2, -- "Santa's allowance": earned every tick even with no machines
	CollectDebounce = 0.5, -- seconds between collector pad pickups

	-- Purchasable machines, in unlock order. A button only appears once
	-- everything in `Requires` is owned. `Income` is Candy Cash per tick.
	-- `Slot` is the position (in plot-local studs) used by the generated map.
	Items = {
		{
			Id = "Conveyor",
			Name = "Candy Conveyor",
			Cost = 50,
			Income = 3,
			Requires = {},
			Description = "Carries wrapped toys to your collector pad.",
		},
		{
			Id = "ToyMaker",
			Name = "Toy Maker Machine",
			Cost = 150,
			Income = 6,
			Requires = { "Conveyor" },
			Description = "Turns candy into shiny toys.",
		},
		{
			Id = "UpgradeStation",
			Name = "Upgrade Station",
			Cost = 300,
			Income = 0,
			Requires = { "ToyMaker" },
			Description = "Unlocks workshop upgrades.",
		},
		{
			Id = "PresentWrapper",
			Name = "Present Wrapper",
			Cost = 450,
			Income = 12,
			Requires = { "ToyMaker" },
			Description = "Wraps toys in ribbons. Unlocks Snowman Brutes.",
		},
		{
			Id = "CookieOven",
			Name = "Cookie Oven",
			Cost = 1000,
			Income = 22,
			Requires = { "PresentWrapper" },
			Description = "Bakes cookies. Unlocks Gingerbread Archers.",
		},
		{
			Id = "ReindeerStable",
			Name = "Reindeer Stable",
			Cost = 2000,
			Income = 38,
			Requires = { "CookieOven" },
			Description = "Home for flying reindeer. Unlocks Reindeer Riders.",
		},
		{
			Id = "NaughtyListVault",
			Name = "Naughty List Vault",
			Cost = 3500,
			Income = 60,
			Requires = { "ReindeerStable" },
			Description = "Where the naughty list is kept. Unlocks Krampus!",
		},
	},
}

-- Upgrades bought at the Upgrade Station (or from the Upgrades menu once
-- the station is built). Cost of the next level = BaseCost * CostGrowth^level.
Config.Upgrades = {
	{
		Id = "Speed",
		Name = "Elf Overtime",
		Icon = "⏱️",
		Description = "Machines produce 12% faster per level.",
		MaxLevel = 5,
		BaseCost = 400,
		CostGrowth = 1.8,
		PerLevel = 0.12, -- tick interval multiplier = 1 - PerLevel * level
	},
	{
		Id = "Value",
		Name = "Shinier Toys",
		Icon = "✨",
		Description = "Every toy is worth 25% more per level.",
		MaxLevel = 5,
		BaseCost = 500,
		CostGrowth = 1.85,
		PerLevel = 0.25, -- income multiplier = 1 + PerLevel * level
	},
	{
		Id = "Capacity",
		Name = "Bigger Barracks",
		Icon = "🏰",
		Description = "+2 army capacity per level.",
		MaxLevel = 5,
		BaseCost = 350,
		CostGrowth = 1.7,
		PerLevel = 2, -- extra unit slots per level
	},
}

function Config.GetUpgrade(id: string)
	for _, upgrade in ipairs(Config.Upgrades) do
		if upgrade.Id == id then
			return upgrade
		end
	end
	return nil
end

function Config.UpgradeCost(upgrade, level: number): number
	return math.floor(upgrade.BaseCost * upgrade.CostGrowth ^ level)
end

function Config.GetItem(id: string)
	for _, item in ipairs(Config.Tycoon.Items) do
		if item.Id == id then
			return item
		end
	end
	return nil
end

--------------------------------------------------------------------------
-- UNITS
--------------------------------------------------------------------------
Config.Units = {
	BaseCap = 8, -- army slots before Capacity upgrades
	SpawnInterval = 2.0, -- seconds between units leaving your gate
	MaxQueue = 15, -- most units you can have waiting to spawn
	GlobalCap = 90, -- hard limit for the whole server (lag protection)
	AIStep = 0.2, -- seconds between AI decisions (5 times a second)
	AggroRange = 26, -- how far units look for enemies
	WaypointReach = 5, -- how close counts as "reached" a waypoint
	StuckSeconds = 5, -- nudge units that have not moved for this long

	-- Units are listed in the Barracks in `Order`.
	-- Requires = the tycoon item that unlocks the unit (nil = always available).
	-- Slots = how much army capacity the unit uses.
	Types = {
		NaughtyElf = {
			DisplayName = "Naughty Elf",
			Icon = "🧝",
			Order = 1,
			Cost = 35,
			Slots = 1,
			Health = 60,
			Damage = 8,
			AttackCooldown = 0.8,
			AttackRange = 4,
			WalkSpeed = 18,
			Requires = nil,
			Description = "Cheap, fast and very naughty. Weak alone, scary in a swarm.",
		},
		SnowmanBrute = {
			DisplayName = "Snowman Brute",
			Icon = "⛄",
			Order = 2,
			Cost = 140,
			Slots = 2,
			Health = 320,
			Damage = 24,
			AttackCooldown = 1.5,
			AttackRange = 5,
			WalkSpeed = 9,
			Requires = "PresentWrapper",
			Description = "Slow and tanky. Hits like a falling snowdrift.",
		},
		GingerbreadArcher = {
			DisplayName = "Gingerbread Archer",
			Icon = "🍪",
			Order = 3,
			Cost = 180,
			Slots = 1,
			Health = 90,
			Damage = 14,
			AttackCooldown = 1.3,
			AttackRange = 22,
			WalkSpeed = 13,
			Ranged = true,
			ProjectileSpeed = 70,
			Requires = "CookieOven",
			Description = "Fires candy-cane darts from range. Keep it behind your brutes.",
		},
		ReindeerRider = {
			DisplayName = "Reindeer Rider",
			Icon = "🦌",
			Order = 4,
			Cost = 260,
			Slots = 2,
			Health = 180,
			Damage = 18,
			AttackCooldown = 1.0,
			AttackRange = 5,
			WalkSpeed = 24,
			ChargeMultiplier = 3, -- first hit after marching deals triple damage
			Requires = "ReindeerStable",
			Description = "Fast charger. Its first hit after a run deals triple damage.",
		},
		Krampus = {
			DisplayName = "Krampus",
			Icon = "😈",
			Order = 5,
			Cost = 550,
			Slots = 3,
			Health = 900,
			Damage = 45,
			AttackCooldown = 1.8,
			AttackRange = 7,
			WalkSpeed = 11,
			SplashRadius = 8, -- enemies this close to the target also get hit
			SplashMultiplier = 0.5, -- for this fraction of the damage
			Requires = "NaughtyListVault",
			Description = "Huge health, huge hits, and his chains smack everyone nearby.",
		},
	},
}

-- Units sorted by Order, handy for UI lists.
function Config.GetUnitList()
	local list = {}
	for id, data in pairs(Config.Units.Types) do
		table.insert(list, { Id = id, Data = data })
	end
	table.sort(list, function(a, b)
		return a.Data.Order < b.Data.Order
	end)
	return list
end

--------------------------------------------------------------------------
-- KING OF THE HILL
--------------------------------------------------------------------------
Config.Capture = {
	PointsPerSecond = 1,
	TickSeconds = 1,
}

--------------------------------------------------------------------------
-- WORLD EVENTS
--------------------------------------------------------------------------
Config.Sleigh = {
	FirstFlight = 75, -- seconds into the round
	Interval = 150, -- seconds between flights
	Height = 140,
	Duration = 18, -- seconds to cross the sky
	GiftsPerFlight = 5,
	GiftCash = 150,
	GiftLifetime = 60,
}

Config.Blizzard = {
	EarliestStart = 180, -- seconds into the round
	LatestStart = 420,
	Duration = 30,
	UnitSpeedMultiplier = 0.75, -- units march 25% slower in the blizzard
}

--------------------------------------------------------------------------
-- DAILY GIFT
--------------------------------------------------------------------------
Config.Daily = {
	CooldownHours = 20,
	StreakResetHours = 48, -- miss more than this and the streak resets
	BaseReward = 300,
	StreakBonus = 75, -- extra per streak day
	MaxStreak = 7,
}

--------------------------------------------------------------------------
-- COSMETICS
-- Unlock.Type: "Default" | "Level" | "Wins" | "Robux"
-- Robux items use a Game Pass. Put your real GamePassId in place of 0.
--------------------------------------------------------------------------
Config.Cosmetics = {
	{ Id = "SantaHat", Name = "Classic Santa Hat", Icon = "🎅", Slot = "Hat", Unlock = { Type = "Default" } },
	{ Id = "ElfHat", Name = "Pointy Elf Hat", Icon = "🧝", Slot = "Hat", Unlock = { Type = "Level", Value = 3 } },
	{ Id = "Antlers", Name = "Reindeer Antlers", Icon = "🦌", Slot = "Hat", Unlock = { Type = "Wins", Value = 3 } },
	{
		Id = "StarHat",
		Name = "Golden Star Hat",
		Icon = "⭐",
		Slot = "Hat",
		Unlock = { Type = "Robux", GamePassId = 0, Price = 99 },
	},
	{ Id = "ElfEars", Name = "Elf Ears", Icon = "👂", Slot = "Ears", Unlock = { Type = "Default" } },
	{ Id = "Scarf", Name = "Cozy Scarf", Icon = "🧣", Slot = "Neck", Unlock = { Type = "Default" } },
	{ Id = "CandyScarf", Name = "Candy Cane Scarf", Icon = "🍬", Slot = "Neck", Unlock = { Type = "Level", Value = 4 } },
	{ Id = "ElfShoes", Name = "Jingle Elf Shoes", Icon = "👞", Slot = "Feet", Unlock = { Type = "Level", Value = 2 } },
	{ Id = "SnowTrail", Name = "Snowflake Trail", Icon = "❄️", Slot = "Trail", Unlock = { Type = "Level", Value = 2 } },
	{
		Id = "CandyTrail",
		Name = "Candy Cane Trail",
		Icon = "🍭",
		Slot = "Trail",
		Unlock = { Type = "Level", Value = 5 },
	},
	{
		Id = "AuroraTrail",
		Name = "Aurora Trail",
		Icon = "🌌",
		Slot = "Trail",
		Unlock = { Type = "Robux", GamePassId = 0, Price = 149 },
	},
}

Config.CosmeticSlots = { "Hat", "Ears", "Neck", "Feet", "Trail" }

Config.DefaultEquipped = {
	Hat = "SantaHat",
	Ears = "ElfEars",
	Neck = "Scarf",
	Feet = "None",
	Trail = "None",
}

-- Remove the player's own avatar hats while a festive hat is equipped
-- (stops two hats clipping into each other).
Config.RemoveAvatarHats = true

function Config.GetCosmetic(id: string)
	for _, cosmetic in ipairs(Config.Cosmetics) do
		if cosmetic.Id == id then
			return cosmetic
		end
	end
	return nil
end

-- Developer Product: a pack of Candy Cash for Robux. 0 = hidden in the shop.
Config.Robux = {
	CandyPackProductId = 0,
	CandyPackAmount = 2500,
	CandyPackPrice = 49,
}

--------------------------------------------------------------------------
-- DATA
--------------------------------------------------------------------------
Config.Data = {
	StoreName = "SantasWorkshopWars_v1",
	AutosaveSeconds = 180,
}

--------------------------------------------------------------------------
-- SOUNDS
-- All IDs are placeholders ("rbxassetid://0" = silent). Find free audio in
-- the Creator Store (Toolbox > Audio) and paste the IDs here.
-- Good search words: "christmas music", "jingle", "sleigh bells", "chime",
-- "fireplace", "winter wind", "fireworks", "ding".
--------------------------------------------------------------------------
Config.Sounds = {
	MusicCalm = { Id = "rbxassetid://0", Volume = 0.35 }, -- cozy magical loop
	MusicBattle = { Id = "rbxassetid://0", Volume = 0.4 }, -- intense loop for a contested plaza
	Wind = { Id = "rbxassetid://0", Volume = 0.15 }, -- soft winter wind loop
	Fireplace = { Id = "rbxassetid://0", Volume = 0.5 }, -- crackling fire loop (3D, in workshops)
	SleighBells = { Id = "rbxassetid://0", Volume = 0.6 }, -- unit spawns + Santa's sleigh
	PurchaseDing = { Id = "rbxassetid://0", Volume = 0.6 }, -- every purchase
	CashCollect = { Id = "rbxassetid://0", Volume = 0.5 }, -- collector pad
	CaptureChime = { Id = "rbxassetid://0", Volume = 0.7 }, -- someone captures the plaza
	Error = { Id = "rbxassetid://0", Volume = 0.4 }, -- "not enough cash" etc.
	GiftPop = { Id = "rbxassetid://0", Volume = 0.6 }, -- present popping open
	Fireworks = { Id = "rbxassetid://0", Volume = 0.6 },
	Victory = { Id = "rbxassetid://0", Volume = 0.7 }, -- round winner fanfare
	Hit = { Id = "rbxassetid://0", Volume = 0.25 }, -- unit hit (3D)
	Click = { Id = "rbxassetid://0", Volume = 0.4 }, -- UI button
}

--------------------------------------------------------------------------
-- GRAPHICS QUALITY PRESETS (chosen per player in Settings)
--------------------------------------------------------------------------
Config.Graphics = {
	Low = {
		SnowRate = 35,
		GroundSparkles = false,
		TwinklePerStep = 6,
		Aurora = false,
		Lanterns = false,
		Swirl = false,
		UnitFX = false,
		PostEffects = false, -- bloom + sun rays
		ConfettiCount = 20,
		FireworkRockets = 5,
		ConveyorPresents = false,
	},
	Medium = {
		SnowRate = 90,
		GroundSparkles = true,
		TwinklePerStep = 18,
		Aurora = true,
		Lanterns = true,
		Swirl = true,
		UnitFX = true,
		PostEffects = true,
		ConfettiCount = 45,
		FireworkRockets = 10,
		ConveyorPresents = true,
	},
	High = {
		SnowRate = 180,
		GroundSparkles = true,
		TwinklePerStep = 40,
		Aurora = true,
		Lanterns = true,
		Swirl = true,
		UnitFX = true,
		PostEffects = true,
		ConfettiCount = 80,
		FireworkRockets = 18,
		ConveyorPresents = true,
	},
}

-- Textures used by particles. The defaults are built into Roblox; swap in
-- your own snowflake / confetti decals for extra polish.
Config.Textures = {
	Snow = "rbxasset://textures/particles/smoke_main.dds",
	Sparkle = "rbxasset://textures/particles/sparkles_main.dds",
	Smoke = "rbxasset://textures/particles/smoke_main.dds",
	Fire = "rbxasset://textures/particles/fire_main.dds",
	Confetti = "rbxasset://textures/particles/sparkles_main.dds",
	Sky = { -- leave "" to use Roblox's default night sky
		Bk = "",
		Dn = "",
		Ft = "",
		Lf = "",
		Rt = "",
		Up = "",
		Moon = "rbxasset://sky/moon.jpg",
	},
}

return Config
