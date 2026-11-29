--[[
	Config  (ModuleScript)
	Location: ReplicatedStorage > Shared > Config

	EVERY number, name, price and ID of Steal a Snowman lives here.
	Change the game by editing this file; no other script needs touching.

	"Collect Christmas creatures, earn cash while you're away, and steal your
	friends' best ones before they steal yours."

	Search for "TODO(ID)" to find every placeholder ID you must replace
	(game passes, developer products, badge/sound/model IDs).
]]

local Config = {}

Config.GameName = "Steal a Snowman"
Config.Pitch = "Collect Christmas creatures, earn cash while you're away, and steal your friends' best ones before they steal yours."
Config.LogPrefix = "[SAS]"

--------------------------------------------------------------------------
-- DEBUG: fast timers + chat commands for the owner only.
-- Chat commands (Studio playtests, the game owner, and Debug.Admins):
--   /cash [amount]           add Candy Cash
--   /creature <type> [mut]   put a creature in your base (e.g. /creature santa golden)
--   /egg <egg> [count]       add eggs (snow, frost, golden, aurora, festive)
--   /night                   start a Blizzard Night now
--   /day                     end the night now
--   /restock                 restock the egg shop now
--   /present                 hide a golden present now
--   /dummy                   fill a free base with a fake player to steal from
--   /unlock                  remove every lock / shield (test stealing)
--   /sounds                  list empty sound slots
--   /overlay                 show / hide the debug overlay
--   /help
--------------------------------------------------------------------------
Config.Debug = {
	Enabled = false,
	StudioOnly = true, -- debug never switches on in a live server while this is true
	FastTimers = true, -- timers below run TimeScale times faster while debugging
	TimeScale = 10, -- hatch, restock, night and secret timers
	FreeCash = 100000, -- /cash default
	Overlay = true, -- FPS / parts / night / carry overlay
	Admins = {}, -- extra UserIds allowed to use chat commands, e.g. { 12345678 } -- TODO(ID) optional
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

-- How much faster the long timers run (1 in a normal game).
function Config.TimeScale(): number
	if Config.IsDebug() and Config.Debug.FastTimers then
		return math.max(1, Config.Debug.TimeScale)
	end
	return 1
end

-- Runs ServerScriptService > Tests > TestHarness when you press Play in Studio.
Config.RunTestsInStudio = true

--------------------------------------------------------------------------
-- ECONOMY
--------------------------------------------------------------------------
Config.Economy = {
	StartingCash = 60, -- enough for two Snowmen or one Elf: a purchase in the first seconds
	SellRefund = 0.5, -- selling a creature gives back this share of its price
	IncomeTick = 1, -- seconds between income payouts
	MaxCash = 1e15,
}

-- Rarities (Order is used for sorting and "rare enough to announce").
Config.Rarities = {
	Common = { Order = 1, Name = "Common", Color = Color3.fromRGB(235, 240, 250) },
	Uncommon = { Order = 2, Name = "Uncommon", Color = Color3.fromRGB(110, 220, 130) },
	Rare = { Order = 3, Name = "Rare", Color = Color3.fromRGB(90, 160, 255) },
	Epic = { Order = 4, Name = "Epic", Color = Color3.fromRGB(190, 110, 255) },
	Legendary = { Order = 5, Name = "Legendary", Color = Color3.fromRGB(255, 200, 60) },
	Mythic = { Order = 6, Name = "Mythic", Color = Color3.fromRGB(255, 90, 140) },
	Secret = { Order = 7, Name = "Secret", Color = Color3.fromRGB(120, 255, 240) },
}
Config.AnnounceRarityOrder = 5 -- Legendary and above get a server-wide callout

--------------------------------------------------------------------------
-- CREATURES
--   Price   Candy Cash on the belt
--   Income  Candy Cash per second in a base
--   Weight  how often it rides the belt (0 = never; eggs / secrets only)
--   Model   name of a Model in ServerStorage > CreatureModels to use instead
--           of the built-in chunky one (see README "Models to swap in")
-- Payback time (Price / Income) grows with the price on purpose: expensive
-- creatures are a worse deal per coin, so rich bases can't snowball forever.
--------------------------------------------------------------------------
Config.Creatures = {
	{ Id = "Snowman", Name = "Snowman", Icon = "⛄", Rarity = "Common", Price = 25, Income = 1, Weight = 30, Model = "Snowman" },
	{ Id = "Elf", Name = "Elf", Icon = "🧝", Rarity = "Common", Price = 60, Income = 2, Weight = 22, Model = "Elf" },
	{ Id = "GingerbreadMan", Name = "Gingerbread Man", Icon = "🍪", Rarity = "Common", Price = 150, Income = 4, Weight = 16, Model = "GingerbreadMan" },
	{ Id = "PenguinElf", Name = "Penguin Elf", Icon = "🐧", Rarity = "Uncommon", Price = 400, Income = 9, Weight = 11, Model = "PenguinElf" },
	{ Id = "Reindeer", Name = "Reindeer", Icon = "🦌", Rarity = "Uncommon", Price = 1000, Income = 20, Weight = 8, Model = "Reindeer" },
	{ Id = "Nutcracker", Name = "Nutcracker", Icon = "💂", Rarity = "Rare", Price = 2800, Income = 45, Weight = 5, Model = "Nutcracker" },
	{ Id = "KrampusCub", Name = "Krampus Cub", Icon = "😈", Rarity = "Rare", Price = 7500, Income = 100, Weight = 3.5, Model = "KrampusCub" },
	{ Id = "IceFairy", Name = "Ice Fairy", Icon = "🧚", Rarity = "Epic", Price = 22000, Income = 240, Weight = 2, Model = "IceFairy" },
	{ Id = "Yeti", Name = "Yeti", Icon = "🦍", Rarity = "Epic", Price = 60000, Income = 550, Weight = 1.2, Model = "Yeti" },
	{ Id = "GoldenSanta", Name = "Golden Santa", Icon = "🎅", Rarity = "Legendary", Price = 200000, Income = 1500, Weight = 0.5, Model = "GoldenSanta" },
	{ Id = "AuroraDragon", Name = "Aurora Dragon", Icon = "🐉", Rarity = "Mythic", Price = 1000000, Income = 6000, Weight = 0.1, Model = "AuroraDragon" },
	-- Never on the belt: Aurora Eggs (secrets) and the event egg only.
	{ Id = "SugarPlumFairy", Name = "Sugar Plum Fairy", Icon = "🍬", Rarity = "Legendary", Price = 260000, Income = 1900, Weight = 0, Model = "SugarPlumFairy" },
	{ Id = "NorthStarSpirit", Name = "North Star Spirit", Icon = "🌟", Rarity = "Secret", Price = 3000000, Income = 15000, Weight = 0, Model = "NorthStarSpirit" },
}

local creatureById = {}
for _, creature in ipairs(Config.Creatures) do
	creatureById[creature.Id] = creature
end

function Config.GetCreature(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return creatureById[id]
end

--------------------------------------------------------------------------
-- MUTATIONS: multiply a creature's income. Rolled rarest first.
--   Chance     per roll, before luck (night x2, eggs x1.5 - x5)
--   PriceMult  belt price multiplier
--------------------------------------------------------------------------
Config.Mutations = {
	{ Id = "Aurora", Name = "Aurora", Icon = "🌌", Mult = 10, PriceMult = 6, Chance = 0.001, Color = Color3.fromRGB(120, 255, 210) },
	{ Id = "Glitter", Name = "Glitter", Icon = "✨", Mult = 5, PriceMult = 3.5, Chance = 0.005, Color = Color3.fromRGB(255, 150, 240) },
	{ Id = "Golden", Name = "Golden", Icon = "🥇", Mult = 3, PriceMult = 2.4, Chance = 0.015, Color = Color3.fromRGB(255, 205, 60) },
	{ Id = "Candy", Name = "Candy", Icon = "🍭", Mult = 2, PriceMult = 1.7, Chance = 0.03, Color = Color3.fromRGB(255, 90, 110) },
	{ Id = "Frozen", Name = "Frozen", Icon = "🧊", Mult = 1.5, PriceMult = 1.3, Chance = 0.06, Color = Color3.fromRGB(140, 215, 255) },
}
Config.MutationMaxTotalChance = 0.9 -- luck can never make a mutation certain
Config.MutationAnnounceMult = 3 -- Golden and better get a server-wide callout

local mutationById = {}
for _, mutation in ipairs(Config.Mutations) do
	mutationById[mutation.Id] = mutation
end

-- Returns the mutation, or nil for "None" / unknown ids.
function Config.GetMutation(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return mutationById[id]
end

--------------------------------------------------------------------------
-- CONVEYOR BELT (runs along the X axis through the middle of the map)
--------------------------------------------------------------------------
Config.Belt = {
	Length = 160, -- studs
	Speed = 8, -- studs per second (20 s end to end)
	SpawnInterval = 2.5, -- seconds between creatures
	BuyRange = 16, -- how close the buyer must be (checked on the server)
	StarterEvery = 4, -- every 4th creature is a cheap starter so new players can always buy
	StarterPool = { "Snowman", "Elf" },
	Y = 3.2, -- height of creatures on the belt
}

--------------------------------------------------------------------------
-- BASES (8 single-screen plots, 4 on each side of the belt)
--------------------------------------------------------------------------
Config.Base = {
	Count = 8,
	Width = 40,
	Depth = 40,
	OffsetZ = 58, -- distance of base centres from the belt
	SpacingX = 44,
	StartSlots = 6,
	SlotColumns = 4,
	SlotSpacing = 8,
	StartNests = 1,
	DeliverMargin = 2, -- a thief must be this far inside their own base to deliver
}

-- Upgrades bought with Candy Cash (one level at a time).
Config.Upgrades = {
	Slots = { Name = "More Slots", Icon = "📦", Text = "+2 creature slots", Costs = { 500, 3000, 15000, 75000, 400000 }, PerLevel = 2 },
	Door = { Name = "Vault Door", Icon = "🚪", Text = "Thieves are stuck longer before they can run", Costs = { 1500, 12000, 90000 }, HoldSeconds = 0.75 },
	Lasers = { Name = "Candy-Cane Lasers", Icon = "🍭", Text = "Stealing from you takes longer", Costs = { 1000, 8000, 60000 }, GrabSeconds = 1 },
	Nests = { Name = "Nursery Nest", Icon = "🪺", Text = "+1 egg nest", Costs = { 2500, 50000 }, PerLevel = 1 },
}
Config.UpgradeOrder = { "Slots", "Lasers", "Door", "Nests" }

-- Base lock: buy it at your base's lock pad; nobody can start a steal while
-- it is up. The price grows with your income, so rich bases pay more.
Config.Lock = {
	Seconds = 60,
	Recharge = 45, -- after a lock ends, before the next one can be bought
	MinCost = 25,
	IncomeSeconds = 15, -- cost = this many seconds of your base income
	RobuxSeconds = 300, -- the Robux lock
	RobuxCooldown = 300, -- after a Robux lock ends, before the next Robux lock
}

--------------------------------------------------------------------------
-- STEALING (all checked on the server; see Shared/StealRules)
--------------------------------------------------------------------------
Config.Steal = {
	GrabSeconds = 2, -- stand next to the creature this long (+ lasers)
	GrabRange = 11, -- studs from the creature while grabbing
	CarryWalkSpeed = 13, -- the thief is slowed while carrying
	NormalWalkSpeed = 16,
	OwnerChaseSpeed = 19, -- the owner gets a boost while their creature is on the run
	TagRange = 6.5, -- owner (or Krampus) this close = tagged, creature returns
	MaxCarrySeconds = 45,
	Cooldown = 8, -- after a successful steal
	FailCooldown = 5, -- after being tagged / cancelled
	RobbedShield = 20, -- a robbed base is safe this long (no chain robbing)
	NewbieShield = 180, -- seconds of play time before a new player can be robbed
	RevengeGrabMult = 0.5, -- stealing back from someone who robbed you is twice as fast
	RevengeBonus = 0.25, -- + this share of the creature's price in cash
	TagReward = 0.1, -- the owner earns this share of the price for a tag
	-- Anti-teleport: a carrier may move CarryWalkSpeed x SpeedSlack on average,
	-- with a short burst allowance for lag.
	SpeedSlack = 1.5,
	BurstStuds = 8,
	MaxStrikes = 3, -- movement violations per steal before the carry is cancelled
	Step = 0.1, -- server tick for grabs, carries and tags
}

--------------------------------------------------------------------------
-- NURSERY + EGG SHOP (Grow a Garden hooks)
--   Timers use os.time(), so eggs keep hatching while the player is offline.
--   Luck multiplies every mutation chance for the hatched creature.
--------------------------------------------------------------------------
Config.Eggs = {
	SnowEgg = {
		Name = "Snow Egg", Icon = "🥚", Price = 200, HatchSeconds = 45, Luck = 1.5, Color = Color3.fromRGB(240, 246, 255),
		Pool = { { "Snowman", 28 }, { "Elf", 28 }, { "GingerbreadMan", 24 }, { "PenguinElf", 13 }, { "Reindeer", 7 } },
	},
	FrostEgg = {
		Name = "Frost Egg", Icon = "🧊", Price = 4000, HatchSeconds = 300, Luck = 2, Color = Color3.fromRGB(130, 205, 255),
		Pool = { { "PenguinElf", 28 }, { "Reindeer", 30 }, { "Nutcracker", 24 }, { "KrampusCub", 13 }, { "IceFairy", 5 } },
	},
	GoldenEgg = {
		Name = "Golden Egg", Icon = "🥇", Price = 60000, HatchSeconds = 1200, Luck = 3, Color = Color3.fromRGB(255, 205, 60),
		Pool = { { "KrampusCub", 30 }, { "IceFairy", 36 }, { "Yeti", 26 }, { "GoldenSanta", 8 } },
	},
	AuroraEgg = { -- never sold: hidden secrets only
		Name = "Aurora Egg", Icon = "🌌", Price = 0, HatchSeconds = 1800, Luck = 5, Color = Color3.fromRGB(120, 255, 210),
		Pool = { { "Yeti", 38 }, { "GoldenSanta", 40 }, { "AuroraDragon", 17 }, { "NorthStarSpirit", 5 } },
	},
	FestiveEgg = { -- limited-time event shop only
		Name = "Festive Egg", Icon = "🎁", Price = 15000, HatchSeconds = 600, Luck = 4, Color = Color3.fromRGB(255, 90, 110),
		Pool = { { "Reindeer", 30 }, { "Nutcracker", 30 }, { "IceFairy", 25 }, { "Yeti", 10 }, { "SugarPlumFairy", 5 } },
	},
}
Config.EggOrder = { "SnowEgg", "FrostEgg", "GoldenEgg", "AuroraEgg", "FestiveEgg" }
Config.EggCap = 20 -- most eggs of one kind a player can hold

function Config.GetEgg(id: any)
	if type(id) ~= "string" then
		return nil
	end
	return Config.Eggs[id]
end

-- The egg shop restocks for everyone at the same moment (same stock on every
-- server: it is generated from the restock number).
Config.Shop = {
	RestockSeconds = 300,
	Stock = {
		{ Id = "SnowEgg", Chance = 1, Min = 2, Max = 4 },
		{ Id = "FrostEgg", Chance = 0.6, Min = 1, Max = 2 },
		{ Id = "GoldenEgg", Chance = 0.15, Min = 1, Max = 1 },
	},
}

--------------------------------------------------------------------------
-- BLIZZARD NIGHT (99 Nights hooks)
--------------------------------------------------------------------------
Config.Night = {
	Interval = 240, -- seconds of day between nights
	Duration = 75,
	FirstDelay = 150, -- the first night of a server starts this long after it opens
	WarnSeconds = 15, -- "Blizzard Night in 15..." callout
	IncomeMult = 2, -- every creature earns double
	MutationLuck = 2, -- belt mutations are twice as likely
	Krampus = {
		Speed = 17, -- faster than a carrier (13), slower than a boosted owner (19)
		WanderSpeed = 9,
		TagRange = 7,
		HuntRange = 400, -- he hunts carriers anywhere on the map
		Model = "Krampus", -- ServerStorage > CreatureModels > Krampus to swap in
	},
}

--------------------------------------------------------------------------
-- SECRETS
--------------------------------------------------------------------------
Config.Secrets = {
	Present = { -- a golden present hides at one of the map's secret spots
		MinInterval = 180,
		MaxInterval = 360,
		Lifetime = 150,
		ClaimRange = 12,
		Rewards = { { "FrostEgg", 70 }, { "GoldenEgg", 25 }, { "AuroraEgg", 5 } },
	},
	Cave = { -- the hidden ice cave only opens during a Blizzard Night
		NightOnly = true,
		CooldownSeconds = 6 * 3600, -- per player
		ClaimRange = 14,
		Rewards = { { "FrostEgg", 60 }, { "GoldenEgg", 32 }, { "AuroraEgg", 8 } },
	},
}

--------------------------------------------------------------------------
-- OFFLINE EARNINGS (server time, capped)
--------------------------------------------------------------------------
Config.Offline = {
	Rate = 0.5, -- share of base income earned while away
	CapSeconds = 2 * 3600,
	VIPCapSeconds = 4 * 3600,
	MinSeconds = 60, -- shorter breaks pay nothing (no rejoin farming)
}

--------------------------------------------------------------------------
-- SOCIAL
--------------------------------------------------------------------------
Config.Social = {
	FriendBonus = 0.1, -- +10% cash per friend in your server...
	MaxFriendBonus = 0.3, -- ...up to +30%
	RevengeKeep = 5, -- how many "who robbed me" entries are remembered
	RevengeSeconds = 1800, -- how long a revenge stays active
	LeaderboardStore = "SAS_RichestBases_v1",
	LeaderboardSize = 10,
	LeaderboardRefresh = 90,
}

--------------------------------------------------------------------------
-- MONETIZATION. Nothing here wins a steal: no speed, no grab-time, no
-- un-stealable creatures. All IDs are placeholders: while an ID is 0 the
-- item shows as "coming soon" and nothing is prompted.
--------------------------------------------------------------------------
Config.Monetization = {
	GamePasses = {
		DoubleCash = 0, -- TODO(ID) Game Pass "2x Candy Cash"        suggested R$ 199
		VIP = 0, -- TODO(ID) Game Pass "North Pole VIP"              suggested R$ 249
		SkinGingerbread = 0, -- TODO(ID) Game Pass "Gingerbread Base" suggested R$ 99
		SkinIcePalace = 0, -- TODO(ID) Game Pass "Ice Palace Base"    suggested R$ 149
	},
	Products = {
		Restock = 0, -- TODO(ID) Developer Product "Restock my egg shop"   suggested R$ 29
		BaseLock5 = 0, -- TODO(ID) Developer Product "5-minute base lock"  suggested R$ 39
		SkinNorthernLights = 0, -- TODO(ID) Developer Product "Northern Lights Base" (event) suggested R$ 129
	},
	PassInfo = {
		DoubleCash = { Name = "2x Candy Cash", Icon = "🍬", Price = 199, Text = "Your creatures earn double. Works offline too." },
		VIP = { Name = "North Pole VIP", Icon = "👑", Price = 249, Text = "Gold name, +10% cash and 4 hours of offline earnings." },
		SkinGingerbread = { Name = "Gingerbread Base", Icon = "🍪", Price = 99, Text = "A cookie-and-icing look for your base." },
		SkinIcePalace = { Name = "Ice Palace Base", Icon = "🏰", Price = 149, Text = "A glassy ice-palace look for your base." },
	},
	ProductInfo = {
		Restock = { Name = "Restock my egg shop", Icon = "🔄", Price = 29, Text = "New eggs for you right now." },
		BaseLock5 = { Name = "5-minute base lock", Icon = "🔒", Price = 39, Text = "Lock your base for 5 minutes." },
		SkinNorthernLights = { Name = "Northern Lights Base", Icon = "🌌", Price = 129, Text = "Limited event look for your base." },
	},
	VIPCashBonus = 0.1,
}

-- Base skins (cosmetic only: colours and materials of your base).
Config.Skins = {
	Default = { Name = "Snowy Cabin", Icon = "🏠", Floor = Color3.fromRGB(236, 242, 250), Wall = Color3.fromRGB(176, 60, 60), Trim = Color3.fromRGB(255, 255, 255), Material = "SmoothPlastic", Unlock = "Free" },
	Gingerbread = { Name = "Gingerbread Base", Icon = "🍪", Floor = Color3.fromRGB(222, 184, 135), Wall = Color3.fromRGB(150, 92, 50), Trim = Color3.fromRGB(255, 250, 240), Material = "SmoothPlastic", Unlock = "Pass", Key = "SkinGingerbread" },
	IcePalace = { Name = "Ice Palace Base", Icon = "🏰", Floor = Color3.fromRGB(200, 235, 255), Wall = Color3.fromRGB(120, 190, 240), Trim = Color3.fromRGB(235, 250, 255), Material = "Ice", Unlock = "Pass", Key = "SkinIcePalace" },
	NorthernLights = { Name = "Northern Lights Base", Icon = "🌌", Floor = Color3.fromRGB(40, 50, 90), Wall = Color3.fromRGB(60, 200, 170), Trim = Color3.fromRGB(190, 120, 255), Material = "Neon", Unlock = "Product", Key = "SkinNorthernLights" },
}
Config.SkinOrder = { "Default", "Gingerbread", "IcePalace", "NorthernLights" }

-- Limited-time event shop. Set StartsAt / EndsAt to unix times (os.time()).
-- While both are 0 the event shop is closed (it is always open in debug).
Config.Event = {
	Name = "Twelve Days of Snowmen",
	StartsAt = 0, -- TODO(ID) unix time the event starts, e.g. 1766534400
	EndsAt = 0, -- TODO(ID) unix time the event ends
	Items = {
		{ Id = "FestiveEgg", Kind = "Egg", Limit = 5 }, -- Candy Cash (Config.Eggs.FestiveEgg.Price), 5 per player
		{ Id = "NorthernLights", Kind = "Skin" }, -- Robux (Config.Monetization.Products.SkinNorthernLights)
	},
}

function Config.IsEventOpen(now: number): boolean
	if Config.IsDebug() then
		return true
	end
	return Config.Event.EndsAt > 0 and now >= Config.Event.StartsAt and now < Config.Event.EndsAt
end

--------------------------------------------------------------------------
-- SAFETY: per-player rate limits for every client -> server request and
-- every ProximityPrompt. { max requests, per seconds }
--------------------------------------------------------------------------
Config.RateLimits = {
	-- RemoteEvents
	SellCreature = { 6, 2 },
	BuyUpgrade = { 4, 2 },
	BuyEgg = { 6, 2 },
	PlantEgg = { 6, 2 },
	HatchEgg = { 6, 2 },
	CancelSteal = { 4, 2 },
	SetRevengeTarget = { 4, 4 },
	SaveSettings = { 3, 5 },
	EquipSkin = { 4, 4 },
	BuyPass = { 3, 5 },
	BuyProduct = { 3, 5 },
	BuyEventItem = { 4, 4 },
	TutorialDone = { 2, 10 },
	-- RemoteFunctions
	GetProfile = { 6, 3 },
	GetShop = { 6, 3 },
	GetLeaderboard = { 3, 5 },
	-- ProximityPrompts (RemoteGuard.Prompt)
	PromptBuyBelt = { 6, 2 },
	PromptSteal = { 4, 2 },
	PromptLock = { 3, 3 },
	PromptNest = { 6, 2 },
	PromptPresent = { 4, 2 },
	PromptCave = { 3, 3 },
}

Config.Data = {
	StoreName = "SAS_PlayerData_v1",
	AutosaveSeconds = 60,
	LockTimeout = 150, -- a session lock older than this (crashed server) is taken over
	LockPollSeconds = 3,
	LockMaxWait = 45,
	Retries = 4,
}

--------------------------------------------------------------------------
-- SOUNDS: one named slot for every sound in the game.
-- All IDs are placeholders ("rbxassetid://0" = silent). Find free audio in
-- the Creator Store (Toolbox > Audio) and paste the IDs here. Type
-- /sounds in chat (debug) to print every slot that is still empty.
--   Category  Music / Ambient / SFX / UI (Settings toggles Music vs the rest)
--   Pitch     random pitch spread per play (0.06 = +-6%)
--------------------------------------------------------------------------
Config.Sounds = {
	-- MUSIC (looped; SoundController crossfades them)
	MusicDay = { Id = "rbxassetid://0", Volume = 0.3, Category = "Music" }, -- cozy Christmas loop
	MusicNight = { Id = "rbxassetid://0", Volume = 0.38, Category = "Music" }, -- Blizzard Night: tense bells
	MusicChase = { Id = "rbxassetid://0", Volume = 0.45, Category = "Music" }, -- while you carry or get robbed
	-- AMBIENT
	Wind = { Id = "rbxassetid://0", Volume = 0.15, Category = "Ambient" }, -- soft winter wind loop
	Blizzard = { Id = "rbxassetid://0", Volume = 0.35, Category = "Ambient" }, -- howling wind at night
	BeltHum = { Id = "rbxassetid://0", Volume = 0.2, Category = "Ambient" }, -- conveyor loop (3D)
	-- GAME SFX
	PurchaseDing = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- bought a creature / egg
	CashTick = { Id = "rbxassetid://0", Volume = 0.25, Category = "SFX", Pitch = 0.12 }, -- cash counter going up
	OfflineCash = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- "while you were away" payout
	Sell = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX" },
	Upgrade = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	Siren = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- YOUR SNOWMAN WAS STOLEN
	StealGrab = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- thief picks the creature up
	StealSuccess = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- thief got home
	Tagged = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- thief tagged, creature returns
	LockOn = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	LockOff = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX" },
	DoorSlam = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- vault door holds a thief
	LaserZap = { Id = "rbxassetid://0", Volume = 0.4, Category = "SFX", Pitch = 0.1 },
	EggPlant = { Id = "rbxassetid://0", Volume = 0.5, Category = "SFX" },
	EggCrack = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" },
	Hatch = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" },
	MutationSting = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- big mutation callout
	LegendaryBelt = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- a Legendary rides the belt
	Restock = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- egg shop restocked
	NightHorn = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" }, -- Blizzard Night begins
	Countdown = { Id = "rbxassetid://0", Volume = 0.4, Category = "SFX" }, -- night warning ticks
	KrampusRoar = { Id = "rbxassetid://0", Volume = 0.8, Category = "SFX" },
	KrampusLaugh = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- Krampus tags a thief
	SecretChime = { Id = "rbxassetid://0", Volume = 0.7, Category = "SFX" }, -- found a secret
	Callout = { Id = "rbxassetid://0", Volume = 0.6, Category = "SFX" }, -- default big callout sting
	-- UI
	Click = { Id = "rbxassetid://0", Volume = 0.4, Category = "UI" },
	Error = { Id = "rbxassetid://0", Volume = 0.4, Category = "UI" },
	PanelOpen = { Id = "rbxassetid://0", Volume = 0.3, Category = "UI" },
}
Config.SoundPitch = { Music = 0, Ambient = 0, SFX = 0.06, UI = 0.03 }

-- Names of every slot whose ID is still the placeholder.
function Config.EmptySoundSlots(): { string }
	local empty = {}
	for key, info in pairs(Config.Sounds) do
		if info.Id == "" or info.Id == "rbxassetid://0" then
			table.insert(empty, key)
		end
	end
	table.sort(empty)
	return empty
end

--------------------------------------------------------------------------
-- GRAPHICS: Low / Medium / High presets (Settings > Graphics; "Auto" picks
-- Low on phones and Medium on computers, and steps down if FPS stays low).
--------------------------------------------------------------------------
Config.AutoDowngradeFps = 40

Config.Graphics = {
	Low = {
		SnowRate = 25, -- snow particles per second around the camera
		TwinklePerStep = 0, -- string lights that change per step (0 = static)
		PostEffects = false, -- bloom + colour correction
		HideDetail = true, -- hides parts tagged "Detail" (icicles, gumdrops, snow piles)
		CreatureBobDistance = 0, -- creatures stand still
		MutationSparkles = false,
		BeltFps = 20, -- belt creatures move at this rate
		ConfettiCount = 12,
		Shadows = false,
		NightFog = false,
	},
	Medium = {
		SnowRate = 70,
		TwinklePerStep = 10,
		PostEffects = true,
		HideDetail = false,
		CreatureBobDistance = 90,
		MutationSparkles = true,
		BeltFps = 60,
		ConfettiCount = 40,
		Shadows = false,
		NightFog = true,
	},
	High = {
		SnowRate = 140,
		TwinklePerStep = 24,
		PostEffects = true,
		HideDetail = false,
		CreatureBobDistance = 220,
		MutationSparkles = true,
		BeltFps = 60,
		ConfettiCount = 90,
		Shadows = true,
		NightFog = true,
	},
}

-- Part budgets checked by tools/check.sh (keep the game phone-friendly).
Config.Budget = {
	MapParts = 900,
	MapPointLights = 24,
	MapParticleEmitters = 6,
	CreatureParts = 14, -- per creature model
}

Config.Tips = {
	"Buy creatures off the belt. They earn Candy Cash every second.",
	"Your creatures keep earning while you're offline (up to 2 hours).",
	"Lock your base before you go stealing!",
	"Run into a thief to tag them. Your creature comes straight back.",
	"Blizzard Night: everything earns 2x, but Krampus hunts thieves.",
	"Eggs keep hatching while you're away. Check the shop every 5 minutes.",
	"A golden present is hidden somewhere on the map...",
	"Something opens in the mountains when the blizzard comes.",
}

return Config
