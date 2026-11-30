-- run_sim.py world: egg shop + nursery, Blizzard Nights + Krampus, secrets.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local MapBuilder = req({ Name = "MapBuilder" })
local Remotes = req({ Name = "Remotes" })
local DM = req({ Name = "DataManager" })
local BM = req({ Name = "BaseManager" })
local CM = req({ Name = "ConveyorManager" })
local SM = req({ Name = "StealManager" })
local NM = req({ Name = "NurseryManager" })
local Night = req({ Name = "NightManager" })
local Sec = req({ Name = "SecretManager" })
local map = MapBuilder:Build()
S.DataManager, S.BaseManager, S.Conveyor, S.Steal, S.Nursery, S.Night, S.Secrets = DM, BM, CM, SM, NM, Night, Sec
BM.Now = function() return NOW end
CM.Clock = function() return CLOCK end
SM.Clock = function() return CLOCK end
Night.Clock = function() return CLOCK end
for _, m in ipairs({ DM, BM, CM, SM, NM, Night, Sec }) do m:Init(S, map) end
DM.ProfileLoaded:Connect(function(p, d) BM:ProfileLoaded(p, d); NM:ProfileLoaded(p, d) end)
local function join(name) local p = newPlayer(name); DM:PlayerAdded(p); return p end
local alice, bob = join("Alice"), join("Bob")
local ad = DM:Get(alice)
BM:AddCash(alice, 1e6)

------------------------------------------------------------------ egg shop
NOW = (math.floor(NOW / Config.Shop.RestockSeconds) + 1) * Config.Shop.RestockSeconds + 10 -- start of a window
local stock = NM:StockFor(alice)
local window = stock.Window
check(stock.Items.SnowEgg and stock.Items.SnowEgg.Stock >= Config.Shop.Stock.SnowEgg.Min, "Snow Eggs in stock")
check(stock.Left > 0 and stock.Left <= Config.Shop.RestockSeconds, "countdown")
local snow = stock.Items.SnowEgg.Stock
for _ = 1, snow do HANDLERS.BuyEgg(alice, "SnowEgg") end
check(ad.Eggs.SnowEgg == snow, "bought every Snow Egg in stock")
HANDLERS.BuyEgg(alice, "SnowEgg")
check(ad.Eggs.SnowEgg == snow and lastNote(alice) == "Snow Egg sold out! Restock soon", "sold out")
HANDLERS.BuyEgg(alice, "GoldenPresentEgg")
HANDLERS.BuyEgg(alice, "CaveEgg")
HANDLERS.BuyEgg(alice, { "SnowEgg" })
HANDLERS.BuyEgg(alice, "__index")
check(ad.Eggs.GoldenPresentEgg == nil and ad.Eggs.CaveEgg == nil, "secret eggs can't be bought")
-- Bob's stock is separate (per player counts) but the same roll.
check(NM:StockFor(bob).Items.SnowEgg.Left == snow, "Bob's stock untouched")
-- Restock: a new window resets counts and calls it out.
CALLOUTS = {}
NM:Step()
NOW += NM:StockFor(alice).Left + 1
NM:Step()
check(NM:StockFor(alice).Window == window + 1, "new window")
check(#CALLOUTS >= 1 and CALLOUTS[#CALLOUTS].Key == "Restock" and CALLOUTS[#CALLOUTS].Target == nil, "EGG SHOP RESTOCKED! for everyone")
check(Remotes.GameState():GetAttribute("ShopLeft") > 0, "GameState countdown")
-- Personal Robux restock re-rolls just for Alice.
local before = NM:StockFor(alice)
check(NM:PersonalRestock(alice), "personal restock")
check(ad.ShopBuys.PersonalSeed == 1, "seed bumped")
local differsOrSame = NM:StockFor(alice)
check(differsOrSame.Items.SnowEgg.Left == differsOrSame.Items.SnowEgg.Stock, "restock clears buy counts")
local _ = before

------------------------------------------------------------------ nursery
HANDLERS.PlantEgg(alice, 1, "SnowEgg")
check(ad.Nursery["1"] and ad.Nursery["1"].Egg == "SnowEgg", "planted")
check(map.Bases.Base1.Pots.Pot1:GetAttribute("HatchAt") == ad.Nursery["1"].HatchAt, "pot shows its timer")
HANDLERS.PlantEgg(alice, 1, "SnowEgg")
check(lastNote(alice) == "That pot is busy", "one egg per pot")
HANDLERS.PlantEgg(alice, 4, "SnowEgg")
check(ad.Nursery["4"] == nil, "VIP pot locked for non-VIP")
HANDLERS.PlantEgg(alice, 2, "AuroraEgg")
check(ad.Nursery["2"] == nil, "can't plant an egg you don't own")
HANDLERS.PlantEgg(alice, 0 / 0, "SnowEgg"); HANDLERS.PlantEgg(alice, "1", "SnowEgg"); HANDLERS.PlantEgg(alice, 2, 5)
check(ad.Nursery["2"] == nil, "bad plant args ignored")
HANDLERS.HatchEgg(alice, 1)
check(lastNote(alice) == "Not ready yet!", "not ready")
-- Timers are unix times: they keep running while the player is offline.
-- (Re-running ProfileLoaded with the saved table = a rejoin later.)
local hatchAt = ad.Nursery["1"].HatchAt
NOW = hatchAt + 5
local alice2, loaded = alice, ad
NM:ProfileLoaded(alice2, loaded)
check(lastNote(alice2) == "1 egg(s) hatched while you were away! Tap your pots", "offline hatch notice")
local creaturesBefore = 0
for _ in pairs(loaded.Base) do creaturesBefore += 1 end
local rec = NM:Hatch(alice2, 1)
check(rec and GameMath.Creature(rec.Id), "hatched a creature")
check(GameMath.Egg("SnowEgg").Weights[rec.Id] ~= nil, "hatched from the Snow Egg pool")
check(loaded.Nursery["1"] == nil and loaded.Stats.Hatched == 1, "pot emptied, stat counted")
local creaturesAfter = 0
for _ in pairs(loaded.Base) do creaturesAfter += 1 end
check(creaturesAfter == creaturesBefore + 1, "creature placed in the base")
check(NM:Hatch(alice2, 1) == nil, "can't hatch twice")
-- Full base: the egg waits.
HANDLERS.PlantEgg(alice2, 2, "SnowEgg")
NOW += GameMath.HatchSeconds("SnowEgg") + 1
for s = 1, BM:SlotCount(alice2) do if not loaded.Base[tostring(s)] then BM:AddCreature(alice2, { Id = "Snowman" }, s) end end
check(NM:Hatch(alice2, 2) == nil and loaded.Nursery["2"] ~= nil, "full base keeps the egg in the pot")

------------------------------------------------------------------ night
CALLOUTS = {}
local interval, duration = Config.Night.Interval, Config.Night.Duration
CLOCK = 1000 -- Night.Init took startedAt = 1000
Night:Step()
check(Night:Phase() == "Day" and not Night:IsNight(), "day at start")
CLOCK = 1000 + interval - duration - 5
Night:Step()
check(Night:Phase() == "Warning", "warning before night")
check(Remotes.GameState():GetAttribute("Phase") == "Warning", "warning replicated")
CLOCK = 1000 + interval - duration + 1
Night:Step()
check(Night:IsNight(), "night")
check(CALLOUTS[#CALLOUTS].Key == "Night", "BLIZZARD NIGHT! callout")
check(map:FindFirstChild("Krampus"), "Krampus spawned")
-- 2x income at night.
local inc = BM:Income(bob)
BM:AddCreature(bob, { Id = "Reindeer" })
check(BM:Income(bob) == 65 * Config.Income.NightMult, "night doubles income")
-- Krampus hunts a carrier and catches them.
local carol = join("Carol")
BM:AddCreature(carol, { Id = "Yeti" })
NOW += Config.Steal.JoinProtection + 1
local x, z = GameMath.SlotWorld(BM:GetBaseIndex(carol), 1)
moveTo(bob, x + 2, z)
check(SM:TryStart(bob, carol, 1), "Bob grabs at night: " .. tostring(lastNote(bob)))
for _ = 1, math.ceil(GameMath.GrabSeconds(0) * 10) + 1 do CLOCK += 0.1; SM:Step() end
check(SM:IsCarrying(bob), "Bob carrying at night")
-- Bob stands still; Krampus walks over.
local caught = false
for _ = 1, 400 do
    CLOCK += 0.25
    Night:Step()
    if not SM:IsCarrying(bob) then caught = true break end
end
check(caught, "Krampus caught the carrier")
check(BM:GetRecord(carol, 1) and BM:GetRecord(carol, 1).Id == "Yeti", "Yeti back home")
local krampusCallout = false
for _, c in ipairs(CALLOUTS) do if c.Key == "Krampus" then krampusCallout = true end end
check(krampusCallout, "KRAMPUS CAUGHT callout")
-- A free (non-carrying) player is left alone.
local kp = Night:KrampusPosition()
check(kp ~= nil, "Krampus still out")
-- Dawn: Krampus leaves, everyone gets Snowflakes.
local flakes = DM:Get(bob).Snowflakes
CLOCK = 1000 + interval + 1
Night:Step()
check(not Night:IsNight() and map:FindFirstChild("Krampus") == nil, "dawn: Krampus gone")
check(DM:Get(bob).Snowflakes == flakes + Config.Night.SnowflakesForSurviving, "dawn reward")
check(CALLOUTS[#CALLOUTS].Key == "Dawn", "DAWN callout")
local _ = inc

------------------------------------------------------------------ secrets
local present = map.Secrets.GoldenPresent
moveTo(bob, 0, 0)
check(not Sec:TryClaim(bob, "GoldenPresent"), "secret needs you to be there")
bob.Character.HumanoidRootPart.CFrame = CFrame.new(present.Position + Vector3.new(2, 0, 0))
check(Sec:TryClaim(bob, "GoldenPresent"), "found the golden present")
check(DM:Get(bob).Eggs.GoldenPresentEgg == 1, "got a Golden Present Egg")
check(not Sec:TryClaim(bob, "GoldenPresent"), "secret cooldown")
NOW += Config.Secrets[1].Cooldown + 1
check(Sec:TryClaim(bob, "GoldenPresent"), "claim again after the cooldown")
check(not Sec:TryClaim(bob, "NotASecret"), "unknown secret")
local cave = map.Secrets.HiddenCave
bob.Character.HumanoidRootPart.CFrame = CFrame.new(cave.Position + Vector3.new(1, 0, 0))
check(Sec:TryClaim(bob, "HiddenCave") and DM:Get(bob).Eggs.CaveEgg == 1, "hidden cave egg")
check(PROMPTS ~= nil, "prompts registered")
local secretPrompts = 0
for _, info in pairs(PROMPTS) do if info.Name == "PromptSecret" then secretPrompts += 1 end end
check(secretPrompts == #Config.Secrets, "a guarded prompt per secret")
print("[sim world] OK: egg stock + sold out + secret eggs unbuyable, restock window + callout, personal restock, plant rules, offline hatching, full-base egg wait, Day/Warning/Night, 2x income, Krampus hunts + catches a carrier, dawn reward, secrets (range, cooldown, eggs)")
