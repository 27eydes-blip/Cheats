--[[
	Config  (ModuleScript)
	Location: ReplicatedStorage > Shared > Config

	Every tunable number in Santa's Workshop Wars lives here: costs, unit
	stats, round timing, retention rewards, monetization IDs, sound IDs,
	colors and graphics presets. Formulas that use these numbers live in
	Shared > GameMath (and are tested by ServerScriptService > Tests).

	Both the server and the clients read this module, but ONLY the server
	decides what a purchase costs or how much damage a unit deals, so editing
	this file on a hacked client changes nothing.

	Search for "TODO(ID)" to find every placeholder ID you must replace.
]]

local Config = {}

Config.GameName = "Santa's Workshop Wars"

--------------------------------------------------------------------------
-- DEBUG / TESTING
-- Flip Enabled to true to test fast. With StudioOnly = true (default) the
-- debug effects only apply in Studio playtests, never on live servers,
-- even if you forget to switch them off before publishing.
--
-- Chat commands (Studio, or the game owner / Admins on live servers):
--   /cash [amount]        give Candy Cash (default FreeCash)
--   /spawn elf 10         spawn units right away (elf, snowman, nutcracker,
--                         archer, witch, rider, krampus)
--   /endround             finish the current round now
--   /skipintermission     start the next round now
--   /overlay              show / hide the debug overlay
--   /help                 list commands
--------------------------------------------------------------------------
Config.Debug = {
	Enabled = false,
	StudioOnly = true,
	Intermission = 5, -- seconds between rounds while debugging
	FreeCash = 100000, -- extra Candy Cash at round start while debugging
	InstantSpawn = true, -- units leave the gate every 0.1 s, ignoring SpawnTime
	Overlay = true, -- FPS / units / round / controller overlay
	Admins = {}, -- extra UserIds allowed to use chat commands, e.g. { 12345678 } -- TODO(ID) optional
	MaxSpawnPerCommand = 50,
}

-- True when the debug effects should apply on this server/client.
function Config.IsDebug(): boolean
	if not Config.Debug.Enabled then
		return false
	end
	if Config.Debug.StudioOnly then
		local ok, studio = pcall(function()
			return game:GetService("RunService"):IsStudio()
		end)
		return ok and studio == true
	end
	return true
end

-- Run ServerScriptService > Tests > TestHarness automatically in Studio.
Config.RunTestsInStudio = true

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

	-- Every Nth string-light bulb gets a real PointLight (the rest only glow
	-- with Neon + Bloom). Measured with tools/run_sim.py map: 16 keeps the whole
	-- map under ~220 PointLights. Lower = prettier but slower on phones.
	PointLightEvery = 16,
}

--------------------------------------------------------------------------
-- TREES (built by Server/TreeBuilder, placed by Server/MapBuilder)
--------------------------------------------------------------------------
Config.Trees = {
	Seed = 1225, -- same seed = same forest every server start
	CenterTiers = 7,
	GroveSize = 4, -- trees per grove between two plots
	RingTreesPerPlot = 3, -- trees in the outer ring behind each plot
	Mix = { -- relative weights of each variety
		TallPine = 4,
		RoundSpruce = 3,
		DecoratedTree = 2,
		FrostedTree = 2,
	},
	ScaleMin = 0.8,
	ScaleMax = 1.2,
	TintAmount = 0.14, -- 0 = identical greens, higher = more variety
	SwayDegrees = 1.6, -- wind sway of the top tiers (client only, near the camera)
	SwaySpeed = 0.9,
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
	ReadySkipTo = 5, -- when EVERY player presses "Play Again", intermission jumps to this
	EndCelebration = 12, -- fireworks + victory cutscene + results screen
	MinPlayers = 1, -- set to 2 for live servers so solo players wait

	WinnerBonusCash = 1000, -- added to the winner's Stocking (spent next round)
	ParticipationCash = 100, -- everyone who played gets this in their Stocking
	WinXP = 150,
	ParticipationXP = 25,
	XPPerPoint = 1,
}

-- XP needed to go from `level` to `level + 1`. Level 2 = 100 XP, level 10 ≈ 2,000 XP.
function Config.XPForLevel(level: number): number
	return math.floor(100 * level ^ 1.35)
end

-- Bonus Candy Cash (into the Stocking) for every level reached.
Config.LevelUpStockingBonus = 150

--------------------------------------------------------------------------
-- TYCOON
-- FIRST 60 SECONDS (designed so a new player is busy and rewarded at once):
--   0s   spawn with 100 cash and a collector already holding 60 (instant cash)
--   ~5s  tutorial arrow -> Candy Conveyor (25) bought, confetti
--   ~10s step on the collector -> "Jingle Cash! +60" (now ~135)
--   ~15s first Naughty Elf (30) recruited; a few more fit easily
--   ~45s Toy Maker (120) affordable, first elves reach the plaza
--------------------------------------------------------------------------
Config.Tycoon = {
	StartingCash = 100, -- Candy Cash every player starts each round with
	CollectorStartAmount = 60, -- the collector starts pre-filled (teaches "step here")
	TickSeconds = 1.5, -- how often machines produce (before Speed upgrades)
	MinTickMultiplier = 0.4, -- Speed upgrades can't push ticks below 40% (0.6s)
	BaseIncome = 3, -- "Santa's allowance": earned every tick even with no machines
	CollectDebounce = 0.5, -- seconds between collector pad pickups

	-- Purchasable machines, in unlock order. A button only appears once
	-- everything in `Requires` is owned. `Income` is Candy Cash per tick.
	-- Payback time (cost / (income * 40 ticks per min)): every machine pays
	-- for itself in roughly 1-1.5 minutes, so buying is always worth it.
	Items = {
		{
			Id = "Conveyor",
			Name = "Candy Conveyor",
			Cost = 25, -- affordable instantly
			Income = 3,
			Requires = {},
			Description = "Carries wrapped toys to your collector pad.",
		},
		{
			Id = "ToyMaker",
			Name = "Toy Maker Machine",
			Cost = 120,
			Income = 6,
			Requires = { "Conveyor" },
			Description = "Turns candy into shiny toys.",
		},
		{
			Id = "UpgradeStation",
			Name = "Upgrade Station",
			Cost = 250,
			Income = 0,
			Requires = { "ToyMaker" },
			Description = "Unlocks workshop upgrades.",
		},
		{
			Id = "PresentWrapper",
			Name = "Present Wrapper",
			Cost = 400,
			Income = 12,
			Requires = { "ToyMaker" },
			Description = "Wraps toys in ribbons. Unlocks Snowman Brutes.",
		},
		{
			Id = "CookieOven",
			Name = "Cookie Oven",
			Cost = 900,
			Income = 22,
			Requires = { "PresentWrapper" },
			Description = "Bakes cookies. Unlocks Gingerbread Archers.",
		},
		{
			Id = "ReindeerStable",
			Name = "Reindeer Stable",
			Cost = 1800,
			Income = 38,
			Requires = { "CookieOven" },
			Description = "Home for flying reindeer. Unlocks Reindeer Riders.",
		},
		{
			Id = "NaughtyListVault",
			Name = "Naughty List Vault",
			Cost = 3200,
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
		BaseCost = 350,
		CostGrowth = 1.8,
		PerLevel = 0.12, -- tick interval multiplier = 1 - PerLevel * level
	},
	{
		Id = "Value",
		Name = "Shinier Toys",
		Icon = "✨",
		Description = "Every toy is worth 20% more per level.",
		MaxLevel = 5,
		BaseCost = 450,
		CostGrowth = 1.85,
		PerLevel = 0.2, -- income multiplier = 1 + PerLevel * level (was 0.25: snowballed)
	},
	{
		Id = "Capacity",
		Name = "Bigger Barracks",
		Icon = "🏰",
		Description = "+2 army capacity per level.",
		MaxLevel = 5,
		BaseCost = 300,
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
-- REBIRTH (prestige)
-- Once you own the Naughty List Vault you can rebirth mid-round: your
-- tycoon resets (machines, upgrades, cash) but you keep +10% income
-- FOREVER per rebirth. It's an economy boost only; fights are unchanged.
--------------------------------------------------------------------------
Config.Rebirth = {
	RequiresItem = "NaughtyListVault",
	BaseCost = 12000, -- Candy Cash needed for the first rebirth
	CostGrowthPerRebirth = 0.5, -- each rebirth costs +50% of BaseCost more
	MultiplierPerRebirth = 0.1, -- +10% income per rebirth
	MaxRebirths = 10, -- caps the bonus at 2x income
	XPReward = 250,
}

--------------------------------------------------------------------------
-- UNITS
-- BALANCE: rock-paper-scissors so no unit is always best.
--   Elf swarm   beats Archers, Witches         loses to Krampus (splash), Brutes, Nutcrackers
--   Brute       beats Elves, Riders            loses to Archers, Witches (slow, big target)
--   Nutcracker  beats Elves, Archers           loses to Krampus, Witches
--   Archer      beats Brutes, Krampus          loses to Elves, Riders, Nutcrackers (fragile)
--   Ice Witch   beats Brutes, Nutcrackers      loses to Riders and Elves that reach her
--   Rider       beats Archers, Witches         loses to Brutes
--   Krampus     beats Elves, Nutcrackers       loses to Archers
-- Cash efficiency vs slot efficiency: Elves give the most DPS per Candy
-- Cash, big units give the most health per army slot. Early game (cheap
-- slots, little cash) favors elves; late game (capped slots) favors big
-- units. Counters keep both viable all round long.
--------------------------------------------------------------------------
Config.Units = {
	BaseCap = 8, -- army slots before Capacity upgrades
	SpawnInterval = 2.0, -- default seconds between units leaving your gate
	MaxQueue = 15, -- most units you can have waiting to spawn
	GlobalCap = 150, -- hard limit for the whole server (8 players x ~19 units; see tools/bench_ai.py)
	PerPlayerHardCap = 30, -- absolute slot cap per player, whatever the upgrades
	AIStep = 0.1, -- seconds between AI decisions (10 times a second; spatial grid keeps it cheap)
	AggroRange = 26, -- how far units look for enemies
	WaypointReach = 5, -- how close counts as "reached" a waypoint
	StuckSeconds = 5, -- nudge units that have not moved for this long
	BigHitDamage = 40, -- hits this strong shake nearby cameras

	-- Ice Witch slow (applied when her ice bolt lands). It never stacks:
	-- a slowed unit can't be slowed again until the slow ends, and then it
	-- is immune for ImmuneAfter seconds, so nobody is frozen forever.
	Slow = {
		Amount = 0.3, -- -30% walk speed
		Duration = 2, -- seconds
		ImmuneAfter = 3, -- seconds of immunity after a slow ends
		MaxAmount = 0.5, -- hard cap if someone raises Amount (never below 50% speed)
	},

	-- Requires = tycoon item that unlocks the unit (nil = always available).
	-- Slots = army capacity used. SpawnTime = seconds before the next unit
	-- can leave the gate after this one (cheap units stream out faster).
	-- DPS / TTK numbers in comments are vs a neutral target.
	Types = {
		NaughtyElf = {
			DisplayName = "Naughty Elf",
			Icon = "🧝",
			Order = 1,
			Cost = 30, -- first unit: affordable in the first seconds
			Slots = 1,
			SpawnTime = 1.0,
			Health = 55,
			Damage = 7,
			AttackCooldown = 0.7, -- 10 DPS, 33 DPS per 100 cash (best value)
			AttackRange = 4,
			WalkSpeed = 18,
			Requires = nil,
			Description = "Cheap, fast and very naughty. Swarm the archers!",
		},
		SnowmanBrute = {
			DisplayName = "Snowman Brute",
			Icon = "⛄",
			Order = 2,
			Cost = 130,
			Slots = 2,
			SpawnTime = 2.0,
			Health = 340, -- 170 HP per slot
			Damage = 22,
			AttackCooldown = 1.4, -- 15.7 DPS
			AttackRange = 5,
			WalkSpeed = 9,
			Requires = "PresentWrapper",
			Description = "Slow and tanky. Flattens elves and riders.",
		},
		NutcrackerSoldier = {
			DisplayName = "Nutcracker Soldier",
			Icon = "💂",
			Order = 3,
			Cost = 200,
			Slots = 2,
			SpawnTime = 2.0,
			Health = 430, -- 215 HP per slot: the sturdiest front-liner after Krampus
			Damage = 16,
			AttackCooldown = 1.2, -- 13.3 DPS (24 vs elves / archers)
			AttackRange = 5,
			WalkSpeed = 11, -- medium-slow: a stiff toy-soldier march
			JawClack = true, -- the jaw clacks on every attack (client animation + sound)
			Requires = "CookieOven",
			Description = "Armored toy soldier. Holds the line vs elves and archers.",
		},
		GingerbreadArcher = {
			DisplayName = "Gingerbread Archer",
			Icon = "🍪",
			Order = 4,
			Cost = 160,
			Slots = 1,
			SpawnTime = 1.6,
			Health = 80,
			Damage = 13,
			AttackCooldown = 1.2, -- 10.8 DPS at range 22
			AttackRange = 22,
			WalkSpeed = 13,
			Ranged = true,
			ProjectileSpeed = 70,
			Requires = "CookieOven",
			Description = "Candy-cane darts from range. Melts brutes and Krampus.",
		},
		IceWitch = {
			DisplayName = "Ice Witch",
			Icon = "❄️",
			Order = 5,
			Cost = 190,
			Slots = 1,
			SpawnTime = 1.8,
			Health = 60, -- fragile: dies fast if anything reaches her
			Damage = 14,
			AttackCooldown = 1.8, -- 7.8 DPS (13 vs slow tanks), slow attack rate
			AttackRange = 28, -- longest range in the game
			WalkSpeed = 12,
			Ranged = true,
			ProjectileSpeed = 55,
			SlowOnHit = true, -- ice bolt slows the target (Config.Units.Slow)
			Requires = "ReindeerStable",
			Description = "Long-range ice bolts slow their target. Melts big slow tanks.",
		},
		ReindeerRider = {
			DisplayName = "Reindeer Rider",
			Icon = "🦌",
			Order = 6,
			Cost = 230,
			Slots = 2,
			SpawnTime = 2.0,
			Health = 190,
			Damage = 17,
			AttackCooldown = 1.0, -- 17 DPS, first hit 51
			AttackRange = 5,
			WalkSpeed = 24,
			ChargeMultiplier = 3, -- first hit after marching deals triple damage
			Requires = "ReindeerStable",
			Description = "Fast charger. Its first hit is triple damage. Hunts archers.",
		},
		Krampus = {
			DisplayName = "Krampus",
			Icon = "😈",
			Order = 7,
			Cost = 520,
			Slots = 3,
			SpawnTime = 3.5,
			Health = 850, -- 283 HP per slot (best tank)
			Damage = 42,
			AttackCooldown = 1.8, -- 23 DPS + splash
			AttackRange = 7,
			WalkSpeed = 11,
			SplashRadius = 8, -- enemies this close to the target also get hit
			SplashMultiplier = 0.5, -- for this fraction of the damage
			Requires = "NaughtyListVault",
			Description = "Boss of the naughty list. His chains smash elf swarms.",
		},
	},

	-- Counters[attacker][defender] = damage multiplier (missing = 1).
	Counters = {
		-- Values below 1 are armor: the Nutcracker's wooden coat shrugs off
		-- elf pokes and candy-cane darts.
		NaughtyElf = { GingerbreadArcher = 1.6, IceWitch = 1.6, NutcrackerSoldier = 0.6 },
		SnowmanBrute = { NaughtyElf = 1.4, ReindeerRider = 1.5 },
		NutcrackerSoldier = { NaughtyElf = 1.5, GingerbreadArcher = 1.5 },
		GingerbreadArcher = { SnowmanBrute = 1.6, Krampus = 1.6, NutcrackerSoldier = 0.7 },
		IceWitch = { SnowmanBrute = 1.7, NutcrackerSoldier = 1.7 },
		ReindeerRider = { GingerbreadArcher = 1.8, IceWitch = 1.8 },
		Krampus = { NaughtyElf = 1.5, NutcrackerSoldier = 1.6 },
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

-- Unit ids this unit is strong / weak against (for the Barracks cards).
function Config.GetCounterInfo(unitId: string)
	local strong, weak = {}, {}
	for defender, multiplier in pairs(Config.Units.Counters[unitId] or {}) do
		if multiplier > 1 then
			table.insert(strong, defender)
		end
	end
	for attacker, row in pairs(Config.Units.Counters) do
		if (row[unitId] or 1) > 1 then
			table.insert(weak, attacker)
		end
	end
	return strong, weak
end

--------------------------------------------------------------------------
-- NEUTRAL "SNOW GOONS"
-- A small neutral squad that guards the Frozen Star Plaza when few players
-- are online, so a solo player still gets a first fight within ~60 s of
-- the round starting. They never score; while they hold the plaza nobody
-- does, so you must clear them to capture it.
--------------------------------------------------------------------------
Config.Neutral = {
	Enabled = true,
	OnlyWhenPlayersBelow = 3, -- only spawn on servers with fewer players than this
	UnitType = "NaughtyElf", -- body + base stats
	MaxAlive = 5,
	RespawnSeconds = 25, -- one goon every N seconds until MaxAlive
	FirstSpawnDelay = 5, -- seconds after the round starts
	HealthScale = 0.6, -- weaker than a real elf
	DamageScale = 0.6,
	Color = Color3.fromRGB(110, 120, 140),
	Name = "Snow Goons",
	OwnerId = -1, -- pseudo team id (never a real player)
}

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
-- DAILY LOGIN STREAK (7-day calendar, loops after day 7)
-- Miss more than StreakResetHours and you start again at day 1.
-- Cash goes into the Stocking (or straight into the wallet mid-round).
--------------------------------------------------------------------------
Config.Daily = {
	CooldownHours = 20,
	StreakResetHours = 48,
	Rewards = {
		{ Cash = 250, XP = 50, Snowflakes = 5 }, -- day 1
		{ Cash = 350, XP = 75, Snowflakes = 5 },
		{ Cash = 450, XP = 100, Snowflakes = 10 },
		{ Cash = 600, XP = 125, Snowflakes = 10 },
		{ Cash = 750, XP = 150, Snowflakes = 15 },
		{ Cash = 900, XP = 200, Snowflakes = 20 },
		{ Cash = 1500, XP = 300, Snowflakes = 40, Cosmetic = "SnowGlobeTrail" }, -- day 7 prize
	},
}

--------------------------------------------------------------------------
-- DAILY QUESTS (3 per day, same for the whole day, reset at 00:00 UTC)
-- Kind = what counts as progress (the server calls QuestManager:Progress).
--------------------------------------------------------------------------
Config.Quests = {
	PerDay = 3,
	Pool = {
		{ Id = "Recruit25", Kind = "RecruitUnits", Goal = 25, Text = "Recruit 25 units", XP = 120, Cash = 300, Snowflakes = 10 },
		{ Id = "Build6", Kind = "BuildMachines", Goal = 6, Text = "Build 6 machines", XP = 100, Cash = 250, Snowflakes = 8 },
		{ Id = "Hold90", Kind = "HoldPlaza", Goal = 90, Text = "Control the plaza for 90 seconds", XP = 150, Cash = 400, Snowflakes = 15 },
		{ Id = "Defeat40", Kind = "DefeatEnemies", Goal = 40, Text = "Defeat 40 enemy units", XP = 140, Cash = 350, Snowflakes = 12 },
		{ Id = "Collect5k", Kind = "CollectCash", Goal = 5000, Text = "Collect 5,000 Candy Cash", XP = 100, Cash = 250, Snowflakes = 8 },
		{ Id = "Play2", Kind = "PlayRounds", Goal = 2, Text = "Finish 2 rounds", XP = 120, Cash = 300, Snowflakes = 10 },
		{ Id = "Win1", Kind = "WinRound", Goal = 1, Text = "Win a round", XP = 250, Cash = 600, Snowflakes = 25 },
		{ Id = "Gifts3", Kind = "CatchGifts", Goal = 3, Text = "Catch 3 of Santa's gifts", XP = 100, Cash = 250, Snowflakes = 10 },
		{ Id = "Upgrade5", Kind = "BuyUpgrades", Goal = 5, Text = "Buy 5 upgrades", XP = 110, Cash = 300, Snowflakes = 8 },
		{ Id = "Krampus1", Kind = "RecruitKrampus", Goal = 1, Text = "Recruit a Krampus", XP = 150, Cash = 400, Snowflakes = 12 },
	},
}

function Config.GetQuest(id: string)
	for _, quest in ipairs(Config.Quests.Pool) do
		if quest.Id == id then
			return quest
		end
	end
	return nil
end

--------------------------------------------------------------------------
-- COSMETICS
-- Unlock.Type:
--   "Default"  everyone has it
--   "Level"    reach Level Value          "Wins"   win Value rounds
--   "Robux"    Game Pass (GamePassKey in Config.Monetization.GamePasses)
--   "VIP"      owners of the VIP pass     "Event"  buy with Snowflakes in the event shop
--   "Special"  granted by something else (e.g. day 7 of the login streak)
--------------------------------------------------------------------------
Config.Cosmetics = {
	{ Id = "SantaHat", Name = "Classic Santa Hat", Icon = "🎅", Slot = "Hat", Unlock = { Type = "Default" } },
	{ Id = "ElfHat", Name = "Pointy Elf Hat", Icon = "🧝", Slot = "Hat", Unlock = { Type = "Level", Value = 3 } },
	{ Id = "Antlers", Name = "Reindeer Antlers", Icon = "🦌", Slot = "Hat", Unlock = { Type = "Wins", Value = 3 } },
	{ Id = "StarHat", Name = "Golden Star Hat", Icon = "⭐", Slot = "Hat", Unlock = { Type = "Robux", GamePassKey = "StarHat", Price = 99 } },
	{ Id = "FrostCrown", Name = "Frost Crown", Icon = "❄️", Slot = "Hat", Unlock = { Type = "Event", Price = 300 } },
	{ Id = "PeppermintHat", Name = "Peppermint Beanie", Icon = "🍬", Slot = "Hat", Unlock = { Type = "Event", Price = 150 } },
	{ Id = "ElfEars", Name = "Elf Ears", Icon = "👂", Slot = "Ears", Unlock = { Type = "Default" } },
	{ Id = "Scarf", Name = "Cozy Scarf", Icon = "🧣", Slot = "Neck", Unlock = { Type = "Default" } },
	{ Id = "CandyScarf", Name = "Candy Cane Scarf", Icon = "🍬", Slot = "Neck", Unlock = { Type = "Level", Value = 4 } },
	{ Id = "GoldScarf", Name = "VIP Golden Scarf", Icon = "👑", Slot = "Neck", Unlock = { Type = "VIP" } },
	{ Id = "ElfShoes", Name = "Jingle Elf Shoes", Icon = "👞", Slot = "Feet", Unlock = { Type = "Level", Value = 2 } },
	{ Id = "SnowTrail", Name = "Snowflake Trail", Icon = "❄️", Slot = "Trail", Unlock = { Type = "Level", Value = 2 } },
	{ Id = "CandyTrail", Name = "Candy Cane Trail", Icon = "🍭", Slot = "Trail", Unlock = { Type = "Level", Value = 5 } },
	{ Id = "GingerTrail", Name = "Gingerbread Trail", Icon = "🍪", Slot = "Trail", Unlock = { Type = "Event", Price = 200 } },
	{ Id = "SnowGlobeTrail", Name = "Snow Globe Trail", Icon = "🔮", Slot = "Trail", Unlock = { Type = "Special", Text = "Day 7 login reward" } },
	{ Id = "AuroraTrail", Name = "Aurora Trail", Icon = "🌌", Slot = "Trail", Unlock = { Type = "Robux", GamePassKey = "AuroraTrail", Price = 149 } },
	-- Unit skins: change how YOUR units look (same stats, cosmetic only).
	{ Id = "RoyalGuardNutcracker", Name = "Royal Guard Nutcracker", Icon = "💂", Slot = "UnitSkin", UnitType = "NutcrackerSoldier", Skin = "RoyalGuard", Unlock = { Type = "Wins", Value = 5 } },
}

Config.CosmeticSlots = { "Hat", "Ears", "Neck", "Feet", "Trail", "UnitSkin" }

Config.DefaultEquipped = {
	Hat = "SantaHat",
	Ears = "ElfEars",
	Neck = "Scarf",
	Feet = "None",
	Trail = "None",
	UnitSkin = "None",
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

--------------------------------------------------------------------------
-- MONETIZATION. NO PAY-TO-WIN IN FIGHTS:
--   * 2x Cash doubles TYCOON income only.
--   * 2x Points doubles XP / quest XP, NOT capture points (points decide
--     who wins a round, so they can't be bought).
--   * Purchased Candy Cash goes to a "Gift Bank" and at most MaxBankPerRound
--     of it enters each round, so money can't buy a giant army.
--   * Frost Krampus is a skin: same stats.
-- Every ID below is a placeholder. Create the pass/product on the Creator
-- Dashboard and paste its ID over the 0.
--------------------------------------------------------------------------
Config.Monetization = {
	GamePasses = {
		DoubleCash = 0, -- TODO(ID) Game Pass "2x Candy Cash"     suggested R$ 199
		DoublePoints = 0, -- TODO(ID) Game Pass "2x XP Points"     suggested R$ 149
		VIP = 0, -- TODO(ID) Game Pass "North Pole VIP"            suggested R$ 249
		FrostKrampus = 0, -- TODO(ID) Game Pass "Frost Krampus skin" suggested R$ 99
		StarHat = 0, -- TODO(ID) Game Pass "Golden Star Hat"       suggested R$ 99
		AuroraTrail = 0, -- TODO(ID) Game Pass "Aurora Trail"      suggested R$ 149
	},
	PassInfo = { -- shown in the shop
		DoubleCash = { Name = "2x Candy Cash", Icon = "🍬", Price = 199, Text = "Your machines make double Candy Cash." },
		DoublePoints = { Name = "2x XP", Icon = "⭐", Price = 149, Text = "Double XP from rounds and quests." },
		VIP = { Name = "North Pole VIP", Icon = "👑", Price = 249, Text = "Gold name, VIP scarf, +10% XP and stocking bonus." },
		FrostKrampus = { Name = "Frost Krampus", Icon = "🥶", Price = 99, Text = "Your Krampus becomes icy blue. Same stats." },
	},
	DoubleCashMultiplier = 2,
	DoublePointsXPMultiplier = 2,
	VipXPBonus = 0.1,
	VipStockingBonus = 0.1,

	-- Developer Products: Candy Cash into the Gift Bank.
	CashPacks = {
		{ Key = "Small", ProductId = 0, Amount = 1000, Price = 25 }, -- TODO(ID)
		{ Key = "Medium", ProductId = 0, Amount = 3000, Price = 59 }, -- TODO(ID)
		{ Key = "Large", ProductId = 0, Amount = 10000, Price = 149 }, -- TODO(ID)
	},
	MaxBankPerRound = 400, -- most Gift Bank cash that enters one round
}

--------------------------------------------------------------------------
-- LIMITED-TIME CHRISTMAS EVENT ("Frosty Festival")
-- Earn Snowflakes by playing while the event is live; spend them in the
-- event shop. Dates are UTC.
--------------------------------------------------------------------------
Config.Event = {
	Name = "Frosty Festival",
	Start = os.time({ year = 2026, month = 12, day = 1, hour = 0 }),
	End = os.time({ year = 2027, month = 1, day = 7, hour = 0 }),
	SnowflakesPerRound = 10,
	SnowflakesPerWin = 25,
	SnowflakesPerKill = 0.25, -- 1 per 4 kills
	SnowflakesPerPoint = 0.2, -- 1 per 5 capture points
	SnowflakesPerGift = 5,
}

--------------------------------------------------------------------------
-- SOCIAL
--------------------------------------------------------------------------
Config.Social = {
	FriendBonusCash = 250, -- once per friend: both players get this in their Stocking
	FriendBonusSnowflakes = 10,
	GlobalBoardSize = 10,
	GlobalBoardRefresh = 120, -- seconds
	WinsStore = "SWW_GlobalWins_v1",
	PointsStore = "SWW_GlobalPoints_v1",
	Emotes = { -- default Roblox emotes (Humanoid:PlayEmote) + a festive burst
		{ Id = "wave", Name = "Wave", Icon = "👋" },
		{ Id = "cheer", Name = "Cheer", Icon = "🎉" },
		{ Id = "dance", Name = "Dance", Icon = "💃" },
		{ Id = "laugh", Name = "Ho Ho Ho", Icon = "🎅" },
	},
}

--------------------------------------------------------------------------
-- SECURITY: rate limits per remote (requests, per seconds)
--------------------------------------------------------------------------
Config.RateLimits = {
	BuyUnit = { 8, 1 },
	BuyUpgrade = { 6, 1 },
	Rebirth = { 1, 3 },
	ClaimDaily = { 3, 2 },
	ClaimQuest = { 6, 2 },
	EquipCosmetic = { 6, 2 },
	BuyCosmetic = { 4, 2 },
	BuyEventItem = { 4, 2 },
	BuyPass = { 4, 2 },
	BuyCashPack = { 4, 2 },
	SaveSettings = { 4, 2 },
	TutorialDone = { 2, 5 },
	ReadyUp = { 4, 2 },
	Emote = { 2, 2 },
	JoinFriend = { 2, 5 },
	GetShopData = { 10, 5 },
}

--------------------------------------------------------------------------
-- DATA
--------------------------------------------------------------------------
Config.Data = {
	StoreName = "SantasWorkshopWars_v1",
	AutosaveSeconds = 60, -- also refreshes the session lock (see DataManager)
}

--------------------------------------------------------------------------
-- SOUNDS
-- All IDs are placeholders ("rbxassetid://0" = silent). Find free audio in
-- the Creator Store (Toolbox > Audio) and paste the IDs here.
-- Good search words: "christmas music", "jingle", "sleigh bells", "chime",
-- "fireplace", "winter wind", "fireworks", "ding", "whoosh", "pop".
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
	Hit = { Id = "rbxassetid://0", Volume = 0.25 }, -- big unit hit
	Click = { Id = "rbxassetid://0", Volume = 0.4 }, -- every UI button
	Hover = { Id = "rbxassetid://0", Volume = 0.15 }, -- mouse over a button
	Whoosh = { Id = "rbxassetid://0", Volume = 0.35 }, -- panel opens / closes
	QuestComplete = { Id = "rbxassetid://0", Volume = 0.6 },
	Rebirth = { Id = "rbxassetid://0", Volume = 0.7 },
	Tick = { Id = "rbxassetid://0", Volume = 0.3 }, -- last 5 seconds countdown
	NutcrackerClack = { Id = "rbxassetid://0", Volume = 0.35 }, -- small wooden "clack" (search "wood knock")
	IceChime = { Id = "rbxassetid://0", Volume = 0.35 }, -- ice bolt hit (search "ice chime")
}

--------------------------------------------------------------------------
-- GRAPHICS QUALITY PRESETS (chosen per player in Settings)
-- "Auto" starts on Low (phones) / Medium (PC) and steps down by itself if
-- the frame rate stays under AutoDowngradeFps.
--------------------------------------------------------------------------
Config.AutoDowngradeFps = 40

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
		HideDetail = true, -- hides ornaments, icicles, gumdrops, snowdrifts (tag "Detail")
		ConfettiCount = 20,
		FireworkRockets = 5,
		ConveyorPresents = false,
		DamageNumbers = 8, -- max floating numbers on screen
		UnitFXDistance = 0, -- unit sparkles / snow puffs off
		MaxUnitEmitters = 0,
		TreeDetailDistance = 0, -- tree ornaments / bulbs / lights hidden everywhere
		TreeSwayDistance = 0, -- no wind sway
		TreeLowTiers = true, -- hide filler tiers ("fewer tiers")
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
		HideDetail = false,
		ConfettiCount = 45,
		FireworkRockets = 10,
		ConveyorPresents = true,
		DamageNumbers = 20,
		UnitFXDistance = 90, -- only units this close to the camera emit
		MaxUnitEmitters = 40, -- and at most this many emitters at once (2 per unit)
		TreeDetailDistance = 220, -- trees further away drop ornaments / bulbs / lights
		TreeSwayDistance = 100, -- only trees this close sway in the wind
		TreeLowTiers = false,
	},
	High = {
		SnowRate = 160,
		GroundSparkles = true,
		TwinklePerStep = 40,
		Aurora = true,
		Lanterns = true,
		Swirl = true,
		UnitFX = true,
		PostEffects = true,
		HideDetail = false,
		ConfettiCount = 80,
		FireworkRockets = 18,
		ConveyorPresents = true,
		DamageNumbers = 35,
		UnitFXDistance = 160,
		MaxUnitEmitters = 90,
		TreeDetailDistance = 450,
		TreeSwayDistance = 160,
		TreeLowTiers = false,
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
