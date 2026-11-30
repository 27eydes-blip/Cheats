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

--------------------------------------------------------------------------
-- FIRST IMPRESSION: main menu, intro flyover, tips (loading screen + menu)
--------------------------------------------------------------------------
Config.Intro = {
	ShowMenu = true, -- main menu after the loading screen (PLAY / HOW TO PLAY / SETTINGS)
	Flyover = true, -- camera flyover to your plot after PLAY (skippable; off with Settings > Cutscenes)
	MenuOrbitSpeed = 0.08, -- radians per second around the big tree behind the menu
}

Config.Tips = {
	"Step on the golden pad to collect Candy Cash from your machines.",
	"Every machine can be upgraded twice: walk onto its button again!",
	"Most units in the Frozen Star Plaza = you score 1 point per second.",
	"In the FINAL MINUTE every point counts double!",
	"Elves are cheap and fast. Archers melt Brutes. Krampus smashes swarms.",
	"Ice Witches slow big tanks. Send Riders or Elves to catch them!",
	"Nutcracker armor shrugs off elf pokes and candy-cane darts.",
	"The Frost Giant attacks everyone. Deal the most damage to win 600 Candy Cash!",
	"Present Rain: run into the plaza and grab the falling gifts!",
	"Build the Naughty List Vault to unlock Rebirth: +10% income forever.",
	"Your Stocking keeps round rewards for the next round.",
	"Low graphics hides small details and keeps phones smooth (Settings).",
}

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
	PlazaRadius = 46, -- radius of the Frozen Star Plaza (the capture zone)
	PlazaRingSegments = 40, -- glowing capture-circle segments per band (2 bands)
	CenterTreeHeight = 62,
	GroundY = 0, -- the Y value of the top of the ground

	-- Every Nth string-light bulb gets a real PointLight (the rest only glow
	-- with Neon + Bloom). Measured with tools/run_sim.py map: 16 keeps the whole
	-- map under ~220 PointLights. Lower = prettier but slower on phones.
	PointLightEvery = 16,

	-- Ground dressing (MapBuilder): soft snow colour patches, ice patches and
	-- a cobblestone footpath ring with lanterns linking all plot paths.
	SnowPatches = 24,
	IcePatches = 10,
	FootpathRadius = 96, -- between the plaza statues (64) and the gingerbread houses (112)
	FootpathLanterns = 16,
	FootpathLightEvery = 2, -- every 2nd lantern gets a real PointLight

	-- BUDGETS for the generated map at round start (tools/run_sim.py map fails
	-- if they're exceeded). Bought tycoon items come on top: up to +371 parts
	-- per fully maxed plot (no lights).
	Budget = {
		MaxParts = 9000,
		MaxPointLights = 215,
		MaxParticleEmitters = 40,
	},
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
-- TYCOON: 20 upgradable items per workshop
--
-- Every plot has 20 items in 4 tiers of 5. Each is BOUGHT on its button
-- (= level 1) and then UPGRADED on the same button (or in the 🔧 Workshop
-- panel) to level 2 and level 3. Items unlock strictly in order: an item's
-- button appears once the item before it is built. Each level makes the
-- model bigger, brighter and more decorated and gives a real benefit.
--
-- COSTS (CostCurve): item i costs Base * StepPerItem^(i-1) * TierJump^(tier-1),
-- rounded to a friendly number. So prices rise ~1.32x per item and jump an
-- extra 1.6x at every new tier; levels 2 and 3 cost 1.6x / 2.56x the base
-- price (1.6x per level). The TestHarness checks every price against this.
--
-- INCOME: tier 1 + 2 items add `Income` Candy Cash per tick PER LEVEL
-- (40 ticks per minute). Buying pays for itself in ~12 s (Conveyor) up to
-- ~45 s (tier 2); level-ups take ~1.6x / 2.6x as long.
--
-- BUFFS (tier 3 + 4): `Buffs` are PER LEVEL, added up over all items and
-- then clamped by BuffCaps, so stacking can never make fights unfair.
--
-- FIRST 60 SECONDS:
--   0s   spawn with 100 cash and a collector already holding 60
--   ~5s  tutorial -> Candy Conveyor (25), collect, Toy Maker (35), Present
--        Wrapper (45: unlocks Snowman Brutes)
--   ~15s first Naughty Elf (30) recruited
--------------------------------------------------------------------------
Config.Tycoon = {
	StartingCash = 100, -- Candy Cash every player starts each round with
	CollectorStartAmount = 60, -- the collector starts pre-filled (teaches "step here")
	TickSeconds = 1.5, -- how often items produce
	BaseIncome = 3, -- "Santa's allowance": earned every tick even with no items
	CollectDebounce = 0.5, -- seconds between collector pad pickups
	PurchaseCooldown = 0.35, -- seconds between two buys/upgrades by one player (server-checked)

	MaxLevel = 3,
	-- Cost to reach a level = item.Cost * LevelCostMultiplier[level] (1.6x per level).
	LevelCostMultiplier = { 1, 1.6, 2.56 },
	-- How item prices were generated (also checked by the tests, ±12%).
	CostCurve = { Base = 25, StepPerItem = 1.32, TierJump = 1.6 },

	-- Total item buffs are clamped to these (fights stay fair).
	BuffCaps = {
		Income = 0.5, -- at most +50% income from items (rebirths / 2x pass are separate)
		Damage = 0.15, -- at most +15% unit damage
		Health = 0.15, -- at most +15% unit health
		SnowmanHealth = 0.25, -- extra Snowman Brute health from the Snowman Forge
		KrampusDamage = 0.15, -- extra Krampus damage from the Krampus Cave
		SpawnSpeed = 0.3, -- units leave the gate at most 30% faster
		HealPerSecond = 0.015, -- plaza aura heals at most 1.5% max HP per second
		WinReward = 0.5, -- at most +50% round rewards (stocking cash + XP)
		UnitCap = 9, -- at most +9 army slots from items
	},

	-- Workshop Level rises with the total of all item levels (0..60) and
	-- changes the house: 2 wreaths, 3 more lit windows, 4 extra chimney
	-- smoke, 5 bigger roof (bell tower), 6 golden star + roof lights.
	WorkshopLevels = { 0, 6, 14, 24, 36, 50 }, -- total levels needed for workshop level 1..6

	Tiers = {
		{ Name = "Production", Icon = "🏭" },
		{ Name = "Income", Icon = "💰" },
		{ Name = "Army", Icon = "⚔️" },
		{ Name = "Magic", Icon = "✨" },
	},

	-- Unlock order = list order. Cost = level 1 price. Income = per tick per level.
	-- Buffs = per level (see BuffCaps). Slot = where it stands on the plot.
	Items = {
		-- TIER 1: PRODUCTION (payback 8-25 s)
		{ Id = "Conveyor", Name = "Candy Conveyor", Icon = "🎁", Tier = 1, Cost = 25, Income = 3, Description = "Carries wrapped toys to your collector." },
		{ Id = "ToyMaker", Name = "Toy Maker", Icon = "🧸", Tier = 1, Cost = 35, Income = 3, Description = "Turns candy into shiny toys." },
		{ Id = "PresentWrapper", Name = "Present Wrapper", Icon = "🎀", Tier = 1, Cost = 45, Income = 4, Description = "Wraps toys in ribbons. Unlocks Snowman Brutes." },
		{ Id = "CookieOven", Name = "Cookie Oven", Icon = "🍪", Tier = 1, Cost = 60, Income = 4, Description = "Bakes cookies. Unlocks Nutcracker Soldiers." },
		{ Id = "CandyCanePress", Name = "Candy Cane Press", Icon = "🍬", Tier = 1, Cost = 75, Income = 5, Description = "Presses candy canes. Unlocks Gingerbread Archers." },
		-- TIER 2: INCOME (payback ~40-45 s)
		{ Id = "HotCocoaStand", Name = "Hot Cocoa Stand", Icon = "☕", Tier = 2, Cost = 160, Income = 6, Description = "Warms everyone up. Unlocks Ice Witches." },
		{ Id = "GiftShop", Name = "Gift Shop", Icon = "🛍️", Tier = 2, Cost = 210, Income = 8, Description = "Sells toys to the townsfolk." },
		{ Id = "ElfBunkhouse", Name = "Elf Bunkhouse", Icon = "🛏️", Tier = 2, Cost = 280, Income = 10, Description = "Rested elves work harder." },
		{ Id = "SleighDock", Name = "Sleigh Loading Dock", Icon = "🛷", Tier = 2, Cost = 370, Income = 13, Description = "Ships presents all over the world." },
		{ Id = "ReindeerStable", Name = "Reindeer Stable", Icon = "🦌", Tier = 2, Cost = 490, Income = 17, Description = "Home for flying reindeer. Unlocks Reindeer Riders." },
		-- TIER 3: ARMY (buffs)
		{ Id = "BarracksWing", Name = "Barracks", Icon = "🏰", Tier = 3, Cost = 1000, Income = 0, Buffs = { UnitCap = 3 }, Description = "+3 army slots per level." },
		{ Id = "KrampusCave", Name = "Krampus Cave", Icon = "😈", Tier = 3, Cost = 1400, Income = 0, Buffs = { KrampusDamage = 0.05 }, Description = "Unlocks Krampus! +5% Krampus damage per level." },
		{ Id = "SnowmanForge", Name = "Snowman Forge", Icon = "⛄", Tier = 3, Cost = 1800, Income = 0, Buffs = { SnowmanHealth = 0.08 }, Description = "Packs snow harder: +8% Snowman Brute health per level." },
		{ Id = "NaughtyListVault", Name = "Naughty List Vault", Icon = "📜", Tier = 3, Cost = 2400, Income = 0, Buffs = { Income = 0.05 }, Description = "+5% Candy Cash per level. Unlocks Rebirth." },
		{ Id = "TrainingYard", Name = "Training Yard", Icon = "🎯", Tier = 3, Cost = 3100, Income = 0, Buffs = { Damage = 0.04 }, Description = "+4% unit damage per level." },
		-- TIER 4: MAGIC (buffs)
		{ Id = "NorthPoleGenerator", Name = "North Pole Generator", Icon = "⚡", Tier = 4, Cost = 6600, Income = 0, Buffs = { Income = 0.1 }, Description = "+10% Candy Cash per level." },
		{ Id = "StarBeacon", Name = "Star Beacon", Icon = "🌟", Tier = 4, Cost = 8700, Income = 0, Buffs = { SpawnSpeed = 0.08 }, Description = "Units leave the gate 8% faster per level." },
		{ Id = "AuroraTower", Name = "Aurora Tower", Icon = "🌌", Tier = 4, Cost = 11500, Income = 0, Buffs = { HealPerSecond = 0.004 }, Description = "Your units in the plaza heal 0.4% max HP per second per level." },
		{ Id = "SantasOffice", Name = "Santa's Office", Icon = "🎅", Tier = 4, Cost = 15000, Income = 0, Buffs = { WinReward = 0.15 }, Description = "+15% round rewards (stocking cash + XP) per level." },
		{ Id = "ChristmasTreeThrone", Name = "Christmas Tree Throne", Icon = "👑", Tier = 4, Cost = 20000, Income = 0, Buffs = { Income = 0.02, Damage = 0.02, Health = 0.02, SpawnSpeed = 0.02, WinReward = 0.05 }, Description = "A crown piece for your plot: +2% to everything per level." },
	},
}

-- Unlock chain: every item requires the one before it.
for i, item in ipairs(Config.Tycoon.Items) do
	item.Requires = {}
	if i > 1 then
		item.Requires = { Config.Tycoon.Items[i - 1].Id }
	end
	item.Index = i
	item.Buffs = item.Buffs or {}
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
-- tycoon resets (all 20 items and their levels, cash) but you keep +10% income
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
	BaseCap = 8, -- army slots before the Barracks item (+3 per level)
	SpawnInterval = 2.0, -- default seconds between units leaving your gate
	MaxQueue = 15, -- most units you can have waiting to spawn
	GlobalCap = 150, -- hard limit for the whole server (8 players x ~19 units; see tools/bench_ai.py)
	PerPlayerHardCap = 30, -- absolute slot cap per player, whatever the upgrades
	MaxPartsPerUnit = 46, -- budget per unit model (checked by run_sim ai); 150 units <= ~6,900 parts worst case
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
			Cost = 150, -- was 130: won every equal-cash fight in the balance sim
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
			Cost = 140, -- was 160 (balance sim: archers lost almost every fight)
			Slots = 1,
			SpawnTime = 1.6,
			Health = 90, -- was 80; a charging Rider still one-shots it (91.8)
			Damage = 13,
			AttackCooldown = 1.2, -- 10.8 DPS at range 22
			AttackRange = 22,
			WalkSpeed = 13,
			Ranged = true,
			ProjectileSpeed = 70,
			Requires = "CandyCanePress",
			Description = "Candy-cane darts from range. Melts brutes and Krampus.",
		},
		IceWitch = {
			DisplayName = "Ice Witch",
			Icon = "❄️",
			Order = 5,
			Cost = 165, -- was 190: won no equal-cash fight in the balance sim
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
			Requires = "HotCocoaStand",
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
			Health = 720, -- 240 HP per slot (still the best tank; was 850 and won every equal-slot fight)
			Damage = 42,
			AttackCooldown = 1.8, -- 23 DPS + splash
			AttackRange = 7,
			WalkSpeed = 11,
			SplashRadius = 8, -- enemies this close to the target also get hit
			SplashMultiplier = 0.5, -- for this fraction of the damage
			Requires = "KrampusCave",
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
		GingerbreadArcher = { SnowmanBrute = 1.6, Krampus = 2.0, NutcrackerSoldier = 0.7 },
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
	-- Pseudo team id that no player can have. Real UserIds are positive, but Studio's
	-- local test players are -1, -2, ... so small negative ids would merge Player1 with the goons.
	OwnerId = -1000001,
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
	Duration = 30,
	UnitSpeedMultiplier = 0.75, -- units march 25% slower in the blizzard
}

--------------------------------------------------------------------------
-- CENTER-FIGHT DRAMA
--------------------------------------------------------------------------
-- The last minute of every round: points count double, the music speeds
-- up and the sky turns red-gold.
Config.FinalMinute = {
	Seconds = 60,
	PointsMultiplier = 2,
	MusicSpeed = 1.12, -- PlaybackSpeed of the music layers
	SkyTint = Color3.fromRGB(255, 196, 150), -- client ColorCorrection tint
	SkyAmbient = Color3.fromRGB(150, 70, 50), -- client OutdoorAmbient
}

-- Random plaza events during a round (one at a time, never the same twice
-- in a row, none in the final NoneInLastSeconds).
Config.PlazaEvents = {
	FirstAt = 120, -- seconds into the round
	MinGap = 95, -- seconds between event starts
	MaxGap = 135,
	NoneInLastSeconds = 80, -- at least the Frost Giant's Lifetime: a giant fight always ends (with its reward) before the round does
	Weights = { FrostGiant = 3, PresentRain = 4, Blizzard = 3 },
	PresentRain = {
		Count = 16, -- presents that fall into the plaza
		Duration = 10, -- seconds over which they fall
		Cash = 60, -- Candy Cash per present caught
		FallTime = 2.5,
		Lifetime = 25,
	},
}

-- Bosses are neutral units that attack EVERY army. Same stat fields as
-- Config.Units.Types (the AI and damage code read them the same way).
Config.Bosses = {
	FrostGiant = {
		DisplayName = "Frost Giant",
		Icon = "🧊",
		Health = 1600, -- base HP ...
		HealthPerPlayer = 450, -- ... + this per player in the server
		Damage = 48,
		AttackCooldown = 2.2, -- 22 DPS + splash: dangerous to swarms
		AttackRange = 9,
		WalkSpeed = 8,
		SplashRadius = 10,
		SplashMultiplier = 0.5,
		Slots = 0,
		Lifetime = 75, -- stomps off after this many seconds if not beaten
		CaptureWeight = 5, -- counts as 5 units for plaza control while alive
		OwnerId = -1000002, -- pseudo team id, far below Studio test player ids (-1, -2, ...)
		Color = Color3.fromRGB(140, 210, 255),
		RewardCash = 600, -- to the player who dealt the most damage
		RewardPoints = 15, -- capture points to that player
		ShareCash = 150, -- to every other player who hit it
	},
}

-- Big centre-screen callouts (captures, multi-kills, events).
Config.Callouts = {
	MultiKillWindow = 3, -- seconds between kills to keep a streak going
	AnnounceAt = { 2, 3, 4, 5, 8, 12 }, -- streak sizes that get a callout
	PerPlayerGap = 2.5, -- min seconds between two streak callouts of one player
	Prefix = { [2] = "DOUBLE", [3] = "TRIPLE", [4] = "QUAD", [5] = "MEGA", [8] = "ULTRA", [12] = "LEGENDARY" },
	Verb = {
		NaughtyElf = "ELF RUSH",
		SnowmanBrute = "SNOWBALL SLAM",
		NutcrackerSoldier = "NUTCRACKER CRUNCH",
		GingerbreadArcher = "GINGER SNIPE",
		IceWitch = "FROSTBITE",
		ReindeerRider = "SLEIGH CHARGE",
		Krampus = "KRAMPUS SMASH",
	},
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
--   "Achievement" earn achievement Value (Config.Achievements)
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
	{ Id = "CandyStripeElves", Name = "Candy Stripe Elves", Icon = "🍬", Slot = "UnitSkin", UnitType = "NaughtyElf", Skin = "Candy", Unlock = { Type = "Level", Value = 8 } },
	{ Id = "AuroraWitch", Name = "Aurora Ice Witch", Icon = "🌌", Slot = "UnitSkin", UnitType = "IceWitch", Skin = "Aurora", Unlock = { Type = "Robux", GamePassKey = "AuroraWitch", Price = 99 } },
	{ Id = "GiantSlayerSnowmen", Name = "Frostbound Brutes", Icon = "⛄", Slot = "UnitSkin", UnitType = "SnowmanBrute", Skin = "Frostbound", Unlock = { Type = "Achievement", Value = "Giant1" } },
	-- Plot themes: recolour YOUR workshop house and plot (Config.PlotThemes).
	{ Id = "CandyPlot", Name = "Candy Workshop", Icon = "🍭", Slot = "PlotTheme", Unlock = { Type = "Level", Value = 5 } },
	{ Id = "GingerbreadPlot", Name = "Gingerbread Workshop", Icon = "🍪", Slot = "PlotTheme", Unlock = { Type = "Wins", Value = 3 } },
	{ Id = "FrostPlot", Name = "Frost Palace Workshop", Icon = "❄️", Slot = "PlotTheme", Unlock = { Type = "Robux", GamePassKey = "FrostPlot", Price = 129 } },
	-- Capture effects: what bursts over the plaza when YOU capture it (Config.ZoneEffects).
	{ Id = "CandyBurst", Name = "Candy Burst Capture", Icon = "🍭", Slot = "ZoneFX", Unlock = { Type = "Level", Value = 6 } },
	{ Id = "FrostNova", Name = "Frost Nova Capture", Icon = "💠", Slot = "ZoneFX", Unlock = { Type = "Achievement", Value = "Wins10" } },
	{ Id = "GoldenStars", Name = "Golden Stars Capture", Icon = "🌟", Slot = "ZoneFX", Unlock = { Type = "Robux", GamePassKey = "GoldenStarsFX", Price = 79 } },
}

Config.CosmeticSlots = { "Hat", "Ears", "Neck", "Feet", "Trail", "UnitSkin", "PlotTheme", "ZoneFX" }

-- Plot themes recolour the house walls, roof, trim and plot floor.
Config.PlotThemes = {
	CandyPlot = { Walls = Color3.fromRGB(255, 150, 200), Roof = Color3.fromRGB(250, 250, 255), Trim = Color3.fromRGB(230, 40, 90), Floor = Color3.fromRGB(255, 232, 244), Material = Enum.Material.SmoothPlastic },
	GingerbreadPlot = { Walls = Color3.fromRGB(165, 96, 46), Roof = Color3.fromRGB(250, 248, 240), Trim = Color3.fromRGB(240, 70, 80), Floor = Color3.fromRGB(244, 234, 214), Material = Enum.Material.Sand },
	FrostPlot = { Walls = Color3.fromRGB(150, 210, 250), Roof = Color3.fromRGB(235, 248, 255), Trim = Color3.fromRGB(90, 170, 240), Floor = Color3.fromRGB(215, 238, 255), Material = Enum.Material.Ice },
}

-- Capture effects (client) when the wearer captures the plaza.
Config.ZoneEffects = {
	CandyBurst = { Colors = { Color3.fromRGB(255, 80, 140), Color3.fromRGB(255, 255, 255), Color3.fromRGB(255, 60, 60) }, Count = 60 },
	FrostNova = { Colors = { Color3.fromRGB(150, 230, 255), Color3.fromRGB(255, 255, 255) }, Count = 50, Ring = true },
	GoldenStars = { Colors = { Color3.fromRGB(255, 215, 80), Color3.fromRGB(255, 245, 200) }, Count = 70, Ring = true },
}

--------------------------------------------------------------------------
-- ACHIEVEMENTS (25). Stat = a number in the player's save data; earned
-- when Stat >= Goal. BadgeId = a Roblox badge to award too (0 = none).
-- Reward = XP + Snowflakes given once.
--------------------------------------------------------------------------
Config.Achievements = {
	{ Id = "Tutorial", Name = "Elf in Training", Icon = "🎓", Text = "Finish the tutorial", Stat = "TutorialDoneNumber", Goal = 1, XP = 50, Snowflakes = 5, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Win1", Name = "Merry Victory", Icon = "🏆", Text = "Win a round", Stat = "Wins", Goal = 1, XP = 100, Snowflakes = 10, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Wins10", Name = "Plaza Champion", Icon = "🥇", Text = "Win 10 rounds", Stat = "Wins", Goal = 10, XP = 300, Snowflakes = 30, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Wins50", Name = "Legend of the North Pole", Icon = "👑", Text = "Win 50 rounds", Stat = "Wins", Goal = 50, XP = 1000, Snowflakes = 100, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Rounds10", Name = "Regular Helper", Icon = "🎄", Text = "Play 10 rounds", Stat = "RoundsPlayed", Goal = 10, XP = 100, Snowflakes = 10, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Rounds100", Name = "Year-Round Elf", Icon = "📅", Text = "Play 100 rounds", Stat = "RoundsPlayed", Goal = 100, XP = 600, Snowflakes = 60, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Units100", Name = "Army Builder", Icon = "🧝", Text = "Deploy 100 units", Stat = "UnitsDeployed", Goal = 100, XP = 100, Snowflakes = 10, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Units1000", Name = "Toy Soldier General", Icon = "💂", Text = "Deploy 1,000 units", Stat = "UnitsDeployed", Goal = 1000, XP = 500, Snowflakes = 50, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Defeat100", Name = "Naughty Lister", Icon = "📜", Text = "Defeat 100 enemy units", Stat = "EnemiesDefeated", Goal = 100, XP = 150, Snowflakes = 15, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Defeat1000", Name = "Krampus Would Be Proud", Icon = "😈", Text = "Defeat 1,000 enemy units", Stat = "EnemiesDefeated", Goal = 1000, XP = 600, Snowflakes = 60, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Points500", Name = "Star Keeper", Icon = "⭐", Text = "Score 500 points in total", Stat = "TotalPoints", Goal = 500, XP = 150, Snowflakes = 15, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Points5000", Name = "Guardian of the Star", Icon = "🌟", Text = "Score 5,000 points in total", Stat = "TotalPoints", Goal = 5000, XP = 700, Snowflakes = 70, BadgeId = 0 }, -- TODO(ID)
	{ Id = "RoundPoints150", Name = "Star Hog", Icon = "🐷", Text = "Score 150 points in one round", Stat = "BestRoundPoints", Goal = 150, XP = 250, Snowflakes = 25, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Streak3", Name = "Triple Trouble", Icon = "💥", Text = "Get a 3-kill streak", Stat = "BestStreak", Goal = 3, XP = 100, Snowflakes = 10, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Streak8", Name = "Ultra Rampage", Icon = "🔥", Text = "Get an 8-kill streak", Stat = "BestStreak", Goal = 8, XP = 400, Snowflakes = 40, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Giant1", Name = "Giant Slayer", Icon = "🧊", Text = "Deal the most damage to a Frost Giant", Stat = "GiantsSlain", Goal = 1, XP = 300, Snowflakes = 30, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Giant10", Name = "Frost Breaker", Icon = "❄️", Text = "Deal the most damage to 10 Frost Giants", Stat = "GiantsSlain", Goal = 10, XP = 800, Snowflakes = 80, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Rebirth1", Name = "Born Again", Icon = "🌱", Text = "Rebirth once", Stat = "Rebirths", Goal = 1, XP = 300, Snowflakes = 30, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Rebirth5", Name = "Eternal Workshop", Icon = "♾️", Text = "Rebirth 5 times", Stat = "Rebirths", Goal = 5, XP = 1000, Snowflakes = 100, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Workshop6", Name = "Master Workshop", Icon = "🏠", Text = "Reach Workshop Level 6", Stat = "BestWorkshopLevel", Goal = 6, XP = 400, Snowflakes = 40, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Level10", Name = "Senior Elf", Icon = "🔟", Text = "Reach level 10", Stat = "Level", Goal = 10, XP = 0, Snowflakes = 30, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Level25", Name = "Head Elf", Icon = "🎖️", Text = "Reach level 25", Stat = "Level", Goal = 25, XP = 0, Snowflakes = 100, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Daily7", Name = "Seven Days of Christmas", Icon = "🗓️", Text = "Claim 7 daily gifts in a row", Stat = "DailyStreak", Goal = 7, XP = 300, Snowflakes = 40, BadgeId = 0 }, -- TODO(ID)
	{ Id = "Gifts25", Name = "Present Catcher", Icon = "🎁", Text = "Catch 25 falling gifts", Stat = "GiftsCaught", Goal = 25, XP = 200, Snowflakes = 20, BadgeId = 0 }, -- TODO(ID)
	{ Id = "MVP1", Name = "Most Valuable Elf", Icon = "🏅", Text = "Be the round MVP", Stat = "MVPs", Goal = 1, XP = 200, Snowflakes = 20, BadgeId = 0 }, -- TODO(ID)
}

function Config.GetAchievement(id: string)
	for _, achievement in ipairs(Config.Achievements) do
		if achievement.Id == id then
			return achievement
		end
	end
	return nil
end

Config.DefaultEquipped = {
	Hat = "SantaHat",
	Ears = "ElfEars",
	Neck = "Scarf",
	Feet = "None",
	Trail = "None",
	UnitSkin = "None",
	PlotTheme = "None",
	ZoneFX = "None",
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
		AuroraWitch = 0, -- TODO(ID) Game Pass "Aurora Ice Witch skin" suggested R$ 99
		FrostPlot = 0, -- TODO(ID) Game Pass "Frost Palace Workshop" suggested R$ 129
		GoldenStarsFX = 0, -- TODO(ID) Game Pass "Golden Stars Capture" suggested R$ 79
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
	BuyUpgrade = { 6, 1 }, -- buy or upgrade a tycoon item from the Workshop panel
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
-- SOUNDS: one named slot for every sound in the game.
-- All IDs are placeholders ("rbxassetid://0" = silent). Find free audio in
-- the Creator Store (Toolbox > Audio) and paste the IDs here. Type
-- /sounds in chat (debug) to print every slot that is still empty.
--   Category  Music / Ambient / SFX / UI (Settings toggles Music vs the rest)
--   Pitch     random pitch spread per play (0.06 = ±6%) so repeated sounds
--             don't feel robotic. Defaults: SFX 0.06, UI 0.03, Music 0.
-- Good search words: "christmas music", "jingle", "sleigh bells", "chime",
-- "fireplace", "winter wind", "fireworks", "ding", "whoosh", "pop".
--------------------------------------------------------------------------
Config.Sounds = {
	-- MUSIC LAYERS (looped; MusicController crossfades them with the round state)
	MusicLobby = { Id = "rbxassetid://0", Volume = 0.3, Category = "Music" }, -- intermission: soft music box
	MusicCalm = { Id = "rbxassetid://0", Volume = 0.35, Category = "Music" }, -- round, plaza quiet: cozy magical loop
	MusicBattle = { Id = "rbxassetid://0", Volume = 0.4, Category = "Music" }, -- contested plaza: drums/strings layer (same tempo as Calm)
	MusicFinal = { Id = "rbxassetid://0", Volume = 0.45, Category = "Music" }, -- final minute: urgent bells layer
	MusicBoss = { Id = "rbxassetid://0", Volume = 0.45, Category = "Music" }, -- Frost Giant alive: heavy layer
	-- AMBIENT
	Wind = { Id = "rbxassetid://0", Volume = 0.15, Category = "Ambient" }, -- soft winter wind loop
	Fireplace = { Id = "rbxassetid://0", Volume = 0.5, Category = "Ambient" }, -- crackling fire loop (3D, in workshops)
	-- GAME SFX
	SleighBells = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- unit spawns + Santa's sleigh
	PurchaseDing = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- every purchase
	CashCollect = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX" }, -- collector pad
	CashFly = { Id = "rbxassetid://0", Volume = 0.35, Category = "SFX", Pitch = 0.12 }, -- coins landing in the cash counter
	CaptureChime = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- someone captures the plaza
	Error = { Id = "rbxassetid://0", Volume = 0.4, Category = "UI" }, -- "not enough cash" etc.
	GiftPop = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- present popping open
	Fireworks = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	Victory = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- round winner fanfare
	Hit = { Id = "rbxassetid://0", Volume = 0.25, Category = "SFX", Pitch = 0.12 }, -- unit hit
	BigHit = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX", Pitch = 0.08 }, -- heavy hit (hit-stop + shake)
	UnitDeath = { Id = "rbxassetid://0", Volume = 0.35, Category = "SFX", Pitch = 0.15 }, -- poof + presents burst
	QuestComplete = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	Rebirth = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" },
	Tick = { Id = "rbxassetid://0", Volume = 0.3, Category = "UI" }, -- last seconds countdown
	NutcrackerClack = { Id = "rbxassetid://0", Volume = 0.35, Category = "SFX", Pitch = 0.1 }, -- small wooden "clack" (search "wood knock")
	IceChime = { Id = "rbxassetid://0", Volume = 0.35, Category = "SFX", Pitch = 0.1 }, -- ice bolt hit (search "ice chime")
	Callout = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- big centre callouts ("MERRY CAPTURE!")
	StreakCallout = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- multi-kill callouts
	FinalMinute = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- final-minute horn / bells
	BossRoar = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- Frost Giant arrives
	GiantSlain = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- Frost Giant beaten
	PresentRain = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- presents start falling
	Achievement = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- achievement toast
	-- UI
	Click = { Id = "rbxassetid://0", Volume = 0.4, Category = "UI" }, -- every UI button
	ButtonDown = { Id = "rbxassetid://0", Volume = 0.3, Category = "UI" }, -- crunchy press-in of a button
	Hover = { Id = "rbxassetid://0", Volume = 0.15, Category = "UI" }, -- mouse over a button
	Whoosh = { Id = "rbxassetid://0", Volume = 0.35, Category = "UI" }, -- panel opens / closes
}

-- Default pitch spread per category (see Sounds.Pitch).
Config.SoundPitch = { Music = 0, Ambient = 0, SFX = 0.06, UI = 0.03 }

-- Sound slot keys that still have no audio (sorted). Used by /sounds.
function Config.EmptySoundSlots(): { string }
	local empty = {}
	for key, info in pairs(Config.Sounds) do
		local id = tostring(info.Id or "")
		if id == "" or id == "rbxassetid://0" or id == "0" then
			table.insert(empty, key)
		end
	end
	table.sort(empty)
	return empty
end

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
