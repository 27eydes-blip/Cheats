--[[
	Config  (ModuleScript)
	Location: ReplicatedStorage > Shared > Config

	Every tunable number in Steal a Snowman lives here: creatures, belt odds,
	income, offline payout, steal rules, base upgrades, eggs, mutations, night
	events, secrets, monetization, rate limits, graphics presets and sounds.

	"Collect Christmas creatures, earn cash while you're away, and steal your
	friends' best ones before they steal yours."

	Anything marked TODO(ID) needs a real Roblox asset / pass / product id.
	Ids of 0 are safe: the game skips them (no sound, no prompt).
]]

local Config = {}

Config.GameName = "Steal a Snowman"
Config.Version = "0.1.0"

--------------------------------------------------------------------------
-- DEBUG (owner only). Turn Enabled off before publishing.
--------------------------------------------------------------------------
Config.Debug = {
	Enabled = false, -- master switch: chat commands + fast timers + overlay
	FastTimers = true, -- when Enabled: every Config.T() timer is multiplied by TimerScale
	TimerScale = 0.1, -- 5 min shop restock -> 30 s, 6 min night cycle -> 36 s
	OwnerUserIds = {}, -- extra user ids allowed to use commands (game.CreatorId always is)
	AllowInStudio = true, -- anyone in a Studio play test may use commands when Enabled
	Prefix = "/",
	StartCash = 0, -- extra Candy Cash on join while Enabled (0 = none)
}

-- Scales a timer (in seconds) for debug fast-timer mode.
function Config.T(seconds: number): number
	if Config.Debug.Enabled and Config.Debug.FastTimers then
		return seconds * Config.Debug.TimerScale
	end
	return seconds
end

-- Run the TestHarness when a Studio play test starts (prints PASS/FAIL).
Config.RunTestsInStudio = true

--------------------------------------------------------------------------
-- RARITIES + CREATURES
--------------------------------------------------------------------------
Config.Rarities = {
	{ Id = "Common", Color = Color3.fromRGB(220, 230, 240), Order = 1 },
	{ Id = "Uncommon", Color = Color3.fromRGB(110, 220, 120), Order = 2 },
	{ Id = "Rare", Color = Color3.fromRGB(80, 160, 255), Order = 3 },
	{ Id = "Epic", Color = Color3.fromRGB(190, 100, 255), Order = 4 },
	{ Id = "Legendary", Color = Color3.fromRGB(255, 180, 40), Order = 5 },
	{ Id = "Mythic", Color = Color3.fromRGB(255, 70, 110), Order = 6 },
	{ Id = "Secret", Color = Color3.fromRGB(40, 255, 230), Order = 7 },
}

-- Income is Candy Cash per second. Payback (Price / Income) grows with every
-- tier (25 s -> 150 s) so a rich base grows slower and slower (anti-snowball).
-- BeltWeight 0 = never on the belt (eggs and secrets only).
-- Model = the name CreatureBuilder looks for in ServerStorage.CreatureModels
-- before falling back to its built-in low-poly model (see README).
Config.Creatures = {
	{ Id = "Snowman", Name = "Snowman", Rarity = "Common", Price = 25, Income = 1, BeltWeight = 32, Model = "Snowman" },
	{ Id = "Elf", Name = "Elf", Rarity = "Common", Price = 75, Income = 2.5, BeltWeight = 28, Model = "Elf" },
	{ Id = "Gingerbread", Name = "Gingerbread Man", Rarity = "Uncommon", Price = 300, Income = 8, BeltWeight = 14, Model = "Gingerbread" },
	{ Id = "PenguinElf", Name = "Penguin Elf", Rarity = "Uncommon", Price = 900, Income = 20, BeltWeight = 10, Model = "PenguinElf" },
	{ Id = "Reindeer", Name = "Reindeer", Rarity = "Rare", Price = 3500, Income = 65, BeltWeight = 7, Model = "Reindeer" },
	{ Id = "Nutcracker", Name = "Nutcracker", Rarity = "Rare", Price = 9000, Income = 140, BeltWeight = 4, Model = "Nutcracker" },
	{ Id = "IceFairy", Name = "Ice Fairy", Rarity = "Epic", Price = 30000, Income = 380, BeltWeight = 2.6, Model = "IceFairy" },
	{ Id = "KrampusCub", Name = "Krampus Cub", Rarity = "Epic", Price = 80000, Income = 850, BeltWeight = 1.4, Model = "KrampusCub" },
	{ Id = "Yeti", Name = "Baby Yeti", Rarity = "Legendary", Price = 300000, Income = 2600, BeltWeight = 0.85, Model = "Yeti" },
	{ Id = "GoldenSanta", Name = "Golden Santa", Rarity = "Mythic", Price = 1500000, Income = 10000, BeltWeight = 0.15, Model = "GoldenSanta" },
	{ Id = "AuroraStag", Name = "Aurora Stag", Rarity = "Secret", Price = 5000000, Income = 30000, BeltWeight = 0, Model = "AuroraStag" },
	{ Id = "FrostPhoenix", Name = "Frost Phoenix", Rarity = "Secret", Price = 12000000, Income = 65000, BeltWeight = 0, Model = "FrostPhoenix" },
}

--------------------------------------------------------------------------
-- MUTATIONS (multiply income). Chance is per roll, by source.
--------------------------------------------------------------------------
Config.Mutations = {
	{ Id = "Frozen", Mult = 1.5, Color = Color3.fromRGB(150, 220, 255), Belt = 0.05, Egg = 0.08 },
	{ Id = "Candy", Mult = 2, Color = Color3.fromRGB(255, 120, 180), Belt = 0.025, Egg = 0.045 },
	{ Id = "Glitter", Mult = 3, Color = Color3.fromRGB(255, 240, 140), Belt = 0.01, Egg = 0.02 },
	{ Id = "Golden", Mult = 5, Color = Color3.fromRGB(255, 200, 40), Belt = 0.004, Egg = 0.008 },
	{ Id = "Aurora", Mult = 10, Color = Color3.fromRGB(80, 255, 200), Belt = 0.001, Egg = 0.0025 },
}
-- Mutations at or above this multiplier get a server-wide callout.
Config.MutationAnnounceMult = 3
-- A mutated belt creature costs Price * PriceMult(mult) = Price * mult^0.8.
Config.MutationPriceExponent = 0.8

--------------------------------------------------------------------------
-- MAP
--------------------------------------------------------------------------
Config.Map = {
	BaseCount = 8, -- 4 on each side of the belt
	BaseSize = 44, -- studs, square
	BaseGap = 10, -- between neighbouring bases
	BeltGap = 26, -- from belt centre to the front edge of a base
	BeltWidth = 10,
	BeltLength = 240,
	SlotSpacing = 7,
	SlotColumns = 5,
	PotCount = 3, -- nursery pots per base (VIP gets +1, see Monetization)
	Budget = { MaxParts = 1400, MaxPointLights = 40, MaxParticleEmitters = 12 }, -- map only; a full server adds up to 8 x 20 creatures x ~13 parts
}

--------------------------------------------------------------------------
-- CONVEYOR BELT
--------------------------------------------------------------------------
Config.Belt = {
	SpawnInterval = 2.2, -- seconds between new creatures
	TravelSeconds = 34, -- end to end
	MaxOnBelt = 18,
	BuyRange = 16, -- studs from the creature (server checked)
	BuyCooldown = 1.2, -- per player, stops one rich player sweeping the belt
	NightLuck = 1.6, -- night multiplies Rare+ belt weights by this
	MoveStep = 0.1, -- server update interval for belt models
}

--------------------------------------------------------------------------
-- INCOME + OFFLINE
--------------------------------------------------------------------------
Config.Income = {
	StartCash = 100,
	TickSeconds = 1,
	NightMult = 2, -- all creatures earn 2x during a night event
	FriendBonusPer = 0.1, -- +10% income per friend in the server...
	FriendBonusMax = 3, -- ...up to 3 friends
	Offline = {
		Rate = 0.5, -- offline creatures earn 50% of online income
		CapSeconds = 3 * 3600, -- at most 3 hours of offline earnings
		VIPCapSeconds = 5 * 3600,
		MinSeconds = 30, -- shorter absences pay nothing (server hops)
	},
}

--------------------------------------------------------------------------
-- BASE UPGRADES
--------------------------------------------------------------------------
Config.Base = {
	StartSlots = 8,
	MaxSlots = 20,
	SlotCost = { Base = 500, Growth = 1.9 }, -- slot n (0-based extra) costs Base * Growth^n
	Vault = { -- bigger vault door: thieves need longer to grab a creature
		Costs = { 1500, 12000, 90000, 600000 },
		GrabBonus = 0.8, -- +0.8 s grab time per level
	},
	Lasers = { -- laser candy-cane fence across the entrance
		Costs = { 2500, 25000, 200000 },
		Duration = { 8, 12, 16 }, -- seconds active per use, by level
		Cooldown = 45,
	},
	Lock = { -- "Candy Lock": a purchase that protects the base for 60 s
		Duration = 60,
		Cooldown = 90, -- after the lock ends
		CostSeconds = 20, -- costs 20 s of current income...
		MinCost = 50, -- ...but never less than this
	},
}

--------------------------------------------------------------------------
-- STEALING (all server checked)
--------------------------------------------------------------------------
Config.Steal = {
	GrabSeconds = 3, -- hold the prompt this long (plus vault bonus)
	GrabRange = 9, -- studs from the slot to start a grab
	CarryWalkSpeed = 13, -- thieves are slower than normal (16)
	MaxCarrySeconds = 45, -- creature returns after this
	DeliverRadiusPad = 2, -- delivery = inside own base floor (+ this pad)
	TagRange = 7, -- tagger must be this close to the carrier
	TagCooldown = 1.5,
	ThiefCooldown = 8, -- seconds between steal attempts per thief
	VictimShield = 20, -- a base can't be stolen from again for 20 s
	JoinProtection = 45, -- new players can't be stolen from for 45 s
	ThiefJoinDelay = 20, -- and can't steal in their first 20 s
	TeleportTolerance = 1.6, -- allowed speed = CarryWalkSpeed * this (+ slack)
	TeleportSlack = 6, -- studs of slack per check (lag, ramps, knockback)
	MaxStrikes = 2, -- speed violations before the carry is cancelled
	RevengeSeconds = 120, -- revenge buff length after pressing Revenge
	RevengeGrabMult = 0.5, -- revenge steals grab twice as fast
	StolenByHistory = 5, -- entries kept in the revenge list
	SnowflakesPerSteal = 3, -- event currency
}

--------------------------------------------------------------------------
-- NURSERY + EGG SHOP (Grow a Garden hooks)
--------------------------------------------------------------------------
-- Weights: creature id -> weight. Hatch timers keep running offline.
Config.Eggs = {
	{
		Id = "SnowEgg",
		Name = "Snow Egg",
		Price = 200,
		HatchSeconds = 60,
		InShop = true,
		Weights = { Snowman = 30, Elf = 30, Gingerbread = 22, PenguinElf = 12, Reindeer = 5, Nutcracker = 1 },
	},
	{
		Id = "FrostEgg",
		Name = "Frost Egg",
		Price = 2500,
		HatchSeconds = 180,
		InShop = true,
		Weights = { Gingerbread = 25, PenguinElf = 30, Reindeer = 25, Nutcracker = 14, IceFairy = 5, KrampusCub = 1 },
	},
	{
		Id = "AuroraEgg",
		Name = "Aurora Egg",
		Price = 40000,
		HatchSeconds = 600,
		InShop = true,
		Weights = { Nutcracker = 25, IceFairy = 35, KrampusCub = 25, Yeti = 12, GoldenSanta = 2.5, AuroraStag = 0.5 },
	},
	{
		Id = "GoldenPresentEgg",
		Name = "Golden Present Egg",
		Price = 0,
		HatchSeconds = 900,
		InShop = false, -- secrets only
		Weights = { IceFairy = 40, KrampusCub = 32, Yeti = 20, GoldenSanta = 6, AuroraStag = 2 },
	},
	{
		Id = "CaveEgg",
		Name = "Glacier Cave Egg",
		Price = 0,
		HatchSeconds = 300,
		InShop = false,
		Weights = { Reindeer = 40, Nutcracker = 30, IceFairy = 20, Yeti = 8, FrostPhoenix = 2 },
	},
}

Config.Shop = {
	RestockSeconds = 300, -- the egg shop rotates every 5 minutes
	AnnounceBefore = 30, -- "Restock in 30 s!" warning
	-- Stock roll per window: chance this egg is in stock, and how many.
	Stock = {
		SnowEgg = { Chance = 1, Min = 3, Max = 6 },
		FrostEgg = { Chance = 0.7, Min = 1, Max = 3 },
		AuroraEgg = { Chance = 0.25, Min = 1, Max = 1 },
	},
	Seed = 7331, -- same stock on every server for the same 5-minute window
}

--------------------------------------------------------------------------
-- NIGHT EVENTS (99 Nights hooks)
--------------------------------------------------------------------------
Config.Night = {
	Interval = 360, -- a Blizzard Night starts every 6 minutes...
	Duration = 75, -- ...and lasts 75 s
	WarnBefore = 20, -- countdown banner before the night
	KrampusSpeed = 17, -- faster than a carrying thief (13): run for your base!
	KrampusWanderSpeed = 9,
	KrampusCatchRange = 5,
	KrampusRetargetSeconds = 0.25,
	SnowflakesForSurviving = 2, -- event currency for anyone online at dawn
}

--------------------------------------------------------------------------
-- SECRETS
--------------------------------------------------------------------------
Config.Secrets = {
	{ Id = "GoldenPresent", Name = "Secret Golden Present", Egg = "GoldenPresentEgg", Cooldown = 4 * 3600, Hint = "Something glitters on the tallest tree..." },
	{ Id = "HiddenCave", Name = "Hidden Glacier Cave", Egg = "CaveEgg", Cooldown = 3600, Hint = "Listen for dripping ice behind the frozen falls." },
}

--------------------------------------------------------------------------
-- CALLOUTS (big centre-screen text)
--------------------------------------------------------------------------
Config.Callouts = {
	Stolen = { Text = "YOUR %s WAS STOLEN!", Color = Color3.fromRGB(255, 60, 70), Sound = "Siren" },
	StealSuccess = { Text = "YOU STOLE A %s!", Color = Color3.fromRGB(120, 255, 140), Sound = "StealSuccess" },
	Saved = { Text = "%s SAVED!", Color = Color3.fromRGB(120, 200, 255), Sound = "Tagged" },
	Mutation = { Text = "%s %s!", Color = Color3.fromRGB(255, 230, 120), Sound = "MutationFanfare" },
	Night = { Text = "BLIZZARD NIGHT!", Color = Color3.fromRGB(170, 190, 255), Sound = "NightHorn" },
	Dawn = { Text = "DAWN! You survived the night", Color = Color3.fromRGB(255, 220, 150), Sound = "Dawn" },
	Restock = { Text = "EGG SHOP RESTOCKED!", Color = Color3.fromRGB(140, 255, 200), Sound = "Restock" },
	Secret = { Text = "SECRET FOUND: %s", Color = Color3.fromRGB(255, 215, 60), Sound = "SecretFound" },
	Krampus = { Text = "KRAMPUS CAUGHT %s!", Color = Color3.fromRGB(255, 90, 60), Sound = "KrampusRoar" },
}

--------------------------------------------------------------------------
-- SOCIAL
--------------------------------------------------------------------------
Config.Social = {
	InviteRewardCash = 500, -- once per friend who joins you for the first time
	InviteRewardSnowflakes = 5,
	LeaderboardStore = "SAS_RichestBases_v1", -- OrderedDataStore
	LeaderboardRefresh = 90,
	LeaderboardSize = 10,
	RichestBeacon = true, -- the server's richest base gets a gold beacon (target!)
}

--------------------------------------------------------------------------
-- MONETIZATION (nothing that breaks stealing). TODO(ID) = fill in real ids.
--------------------------------------------------------------------------
Config.Monetization = {
	Passes = {
		Cash2x = { Id = 0, Name = "2x Candy Cash", Price = 199 }, -- TODO(ID) game pass
		VIP = { Id = 0, Name = "VIP", Price = 299 }, -- TODO(ID) game pass: gold name, +1 nursery pot, 5 h offline cap
	},
	Products = {
		Restock = { Id = 0, Name = "Personal Egg Restock", Price = 25 }, -- TODO(ID) developer product
		BaseLock5 = { Id = 0, Name = "5-Minute Base Lock", Price = 49 }, -- TODO(ID) developer product
		EventBundle = { Id = 0, Name = "Snowflake Bundle (50)", Price = 79 }, -- TODO(ID) developer product
	},
	-- Robux base lock limits so it can't make a base permanently unstealable.
	RobuxLock = { Duration = 300, Cooldown = 1800 },
	VIPExtraPots = 1,
	Skins = { -- premium cosmetic base skins (no stats). Robux via pass id or Snowflakes.
		{ Id = "Classic", Name = "Classic Snow", PassId = 0, Snowflakes = 0 },
		{ Id = "CandyLand", Name = "Candy Land", PassId = 0, Snowflakes = 0, Robux = 99 }, -- TODO(ID) game pass
		{ Id = "IcePalace", Name = "Ice Palace", PassId = 0, Snowflakes = 0, Robux = 149 }, -- TODO(ID) game pass
		{ Id = "Gingerbread", Name = "Gingerbread Hut", PassId = 0, Snowflakes = 60 },
		{ Id = "AuroraNight", Name = "Aurora Night", PassId = 0, Snowflakes = 120 }, -- limited event skin
	},
}

-- Limited-time event shop (Snowflakes). Set EndsAt to a unix time to hide it after.
Config.Event = {
	Name = "Winter Wonderland Week",
	EndsAt = 0, -- 0 = always on (TODO: set the real end time)
	Items = {
		{ Id = "EventSnowEgg", Kind = "Egg", Egg = "FrostEgg", Snowflakes = 25, Name = "Frost Egg" },
		{ Id = "EventAuroraEgg", Kind = "Egg", Egg = "AuroraEgg", Snowflakes = 90, Name = "Aurora Egg" },
		{ Id = "EventSkinGinger", Kind = "Skin", Skin = "Gingerbread", Snowflakes = 60, Name = "Gingerbread Hut skin" },
		{ Id = "EventSkinAurora", Kind = "Skin", Skin = "AuroraNight", Snowflakes = 120, Name = "Aurora Night skin" },
	},
}

--------------------------------------------------------------------------
-- REMOTE RATE LIMITS: { max requests, per seconds }. Every client->server
-- remote MUST have an entry (tools/audit_remotes.py checks this).
--------------------------------------------------------------------------
Config.RateLimits = {
	BuyBelt = { 4, 1 },
	BuyUpgrade = { 4, 1 },
	SellCreature = { 4, 1 },
	BuyEgg = { 4, 1 },
	PlantEgg = { 4, 1 },
	HatchEgg = { 4, 1 },
	LockBase = { 2, 1 },
	FireLasers = { 2, 1 },
	StartSteal = { 2, 1 },
	Tag = { 4, 1 },
	Revenge = { 2, 1 },
	EquipSkin = { 2, 1 },
	BuyEventItem = { 2, 1 },
	BuyPass = { 2, 2 },
	BuyProduct = { 2, 2 },
	SaveSettings = { 2, 2 },
	TutorialDone = { 1, 5 },
	GetProfile = { 4, 2 },
	-- (ProximityPrompts are guarded by the same limiter, see RemoteGuard.Prompt)
	PromptBuy = { 4, 1 },
	PromptSteal = { 3, 1 },
	PromptSecret = { 2, 1 },
}

--------------------------------------------------------------------------
-- DATA
--------------------------------------------------------------------------
Config.Data = {
	StoreName = "SAS_PlayerData_v1",
	AutosaveSeconds = 60,
	Retries = 4,
	LockTimeout = 150, -- session lock: a stamp older than this is a crashed server
	LockPollSeconds = 3,
	LockMaxWait = 45,
}

--------------------------------------------------------------------------
-- SOUNDS: every sound the code plays has a named slot (check_sounds.py).
-- rbxassetid://0 = empty slot (silent). TODO(ID): paste real audio ids.
--------------------------------------------------------------------------
Config.Sounds = {
	-- MUSIC (looped)
	MusicDay = { Id = "rbxassetid://0", Volume = 0.3, Category = "Music" }, -- cheerful sleigh-bell loop
	MusicNight = { Id = "rbxassetid://0", Volume = 0.35, Category = "Music" }, -- tense blizzard loop
	MusicChase = { Id = "rbxassetid://0", Volume = 0.4, Category = "Music" }, -- carrying / being stolen from
	-- AMBIENT
	Wind = { Id = "rbxassetid://0", Volume = 0.15, Category = "Ambient" },
	BeltHum = { Id = "rbxassetid://0", Volume = 0.2, Category = "Ambient" },
	-- SFX
	Purchase = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	CashTick = { Id = "rbxassetid://0", Volume = 0.25, Category = "SFX" },
	Error = { Id = "rbxassetid://0", Volume = 0.5, Category = "UI" },
	Click = { Id = "rbxassetid://0", Volume = 0.4, Category = "UI" },
	Siren = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- your creature is being stolen
	GrabStart = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	StealSuccess = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" },
	Tagged = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" },
	MutationFanfare = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" },
	NightHorn = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" },
	Dawn = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	Restock = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	SecretFound = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" },
	KrampusRoar = { Id = "rbxassetid://0", Volume = 0.9, Category = "SFX" },
	Hatch = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" },
	Plant = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX" },
	LockOn = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	LaserOn = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	OfflineCash = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" },
}
-- Random pitch spread per category (1 +- spread) so repeats sound less robotic.
Config.SoundPitch = { Music = 0, Ambient = 0, SFX = 0.06, UI = 0.03 }
Config.MusicSlots = { "MusicDay", "MusicNight", "MusicChase" }

--------------------------------------------------------------------------
-- GRAPHICS PRESETS (Low / Medium / High; "Auto" picks Low on phones)
--------------------------------------------------------------------------
Config.AutoDowngradeFps = 40
Config.Graphics = {
	Low = { SnowRate = 30, PostEffects = false, HideDetail = true, Twinkle = false, BeltFX = false, ShadowsOn = false, ChaseCam = true },
	Medium = { SnowRate = 80, PostEffects = true, HideDetail = false, Twinkle = true, BeltFX = true, ShadowsOn = false, ChaseCam = true },
	High = { SnowRate = 160, PostEffects = true, HideDetail = false, Twinkle = true, BeltFX = true, ShadowsOn = true, ChaseCam = true },
}

--------------------------------------------------------------------------
-- UI (phone first: big buttons)
--------------------------------------------------------------------------
Config.UI = {
	ButtonHeight = 64,
	Font = Enum.Font.FredokaOne,
	Colors = {
		Cash = Color3.fromRGB(120, 255, 140),
		Panel = Color3.fromRGB(28, 40, 80),
		Accent = Color3.fromRGB(255, 80, 90),
		Text = Color3.fromRGB(255, 255, 255),
		Night = Color3.fromRGB(150, 170, 255),
	},
}

return Config
