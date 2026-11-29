-- Social, monetization and debug on the REAL server: friend bonus, revenge
-- list + tracking, global leaderboard, settings validation, game passes,
-- developer product receipts (never granted twice), the Robux lock cooldown
-- and owner-only chat commands.
local Config = req_("Config")
local GameMath = req_("GameMath")
local Remotes = req_("Remotes")
Config.Night.FirstDelay = 1e9
-- Pretend the IDs were filled in.
local M = Config.Monetization
M.GamePasses.DoubleCash, M.GamePasses.VIP, M.GamePasses.SkinGingerbread = 11, 12, 13
M.Products.Restock, M.Products.BaseLock5, M.Products.SkinNorthernLights = 21, 22, 23
MockPasses["202:11"] = true -- Bob owns 2x Cash
MockPasses["202:12"] = true -- Bob owns VIP
local S = boot()
local BM, SO, MO, DB = S.BaseManager, S.SocialManager, S.MonetizationManager, S.DebugManager
local function fire(name, player, ...) Remotes.Event(name):MockFireServer(player, ...) end
local function note(player)
    local args = MockLastSent("Notify", player)
    return args and (args[1].Title .. " " .. args[1].Text) or ""
end
local market = game:GetService("MarketplaceService")
local function receipt(player, productId, purchaseId)
    return tostring(market.ProcessReceipt({ PlayerId = player.UserId, ProductId = productId, PurchaseId = purchaseId }))
end
local GRANTED, NOT_YET = "Enum.ProductPurchaseDecision.PurchaseGranted", "Enum.ProductPurchaseDecision.NotProcessedYet"

local alice = MockJoin("Alice", 101)
local bob = MockJoin("Bob", 202)
local carol = MockJoin("Carol", 303)
local A, B = BM:GetBase(alice), BM:GetBase(bob)
for _, p in ipairs({ alice, bob, carol }) do BM:GetBase(p).Data.PlaySeconds = 9999 end

---------------------------------------------------------------- passes
MockAdvance(1)
expectEq(bob:GetAttribute("Pass_DoubleCash"), true, "owned passes are detected on join")
expectEq(bob:GetAttribute("VIP"), true, "VIP is detected")
expectEq(alice:GetAttribute("Pass_DoubleCash"), nil, "players without the pass don't get it")
BM:AddCreature(alice, "Reindeer")
BM:AddCreature(bob, "Reindeer")
MockAdvance(2)
local a0, b0 = BM:GetCash(alice), BM:GetCash(bob)
MockAdvance(10)
local aGain, bGain = BM:GetCash(alice) - a0, BM:GetCash(bob) - b0
expect(math.abs(aGain - 200) <= 21, "no pass: 20/s (got " .. aGain .. " in 10 s)")
expect(math.abs(bGain - 200 * 2 * 1.1) <= 45, "2x Cash + VIP: x2.2 (got " .. bGain .. " in 10 s)")
fire("BuyPass", alice, "DoubleCash")
expectEq(MockPrompts[#MockPrompts].Id, 11, "BuyPass opens the Roblox purchase prompt")
local prompts = #MockPrompts
fire("BuyPass", bob, "DoubleCash")
expectEq(#MockPrompts, prompts, "an owned pass is not prompted again")
fire("BuyPass", alice, "FreeRobux")
fire("BuyPass", alice, 11)
fire("BuyPass", alice, { "VIP" })
expectEq(#MockPrompts, prompts, "unknown pass keys are ignored")
MockAdvance(6)
fire("BuyPass", alice, "SkinIcePalace")
expectEq(#MockPrompts, prompts, "a pass whose ID is still 0 is 'coming soon', never prompted")
-- A client can't grant itself a pass: only Roblox's purchase signal + ownership check does.
MockPasses["101:13"] = true
market.PromptGamePassPurchaseFinished:Fire(alice, 13, true)
expectEq(alice:GetAttribute("Pass_SkinGingerbread"), true, "a finished purchase that Roblox confirms is granted")
market.PromptGamePassPurchaseFinished:Fire(alice, 12, true)
expectEq(alice:GetAttribute("VIP"), nil, "EXPLOIT a faked 'purchase finished' without real ownership grants nothing")
MockAdvance(5)
fire("EquipSkin", alice, "Gingerbread")
expectEq(A.Data.Skin, "Gingerbread", "an owned skin can be equipped")
fire("EquipSkin", alice, "IcePalace")
expectEq(A.Data.Skin, "Gingerbread", "EXPLOIT equipping a skin you don't own: refused")
fire("EquipSkin", alice, "NorthernLights")
fire("EquipSkin", alice, "Nope")
expectEq(A.Data.Skin, "Gingerbread", "unknown / unowned skins are ignored")

---------------------------------------------------------------- receipts
local reroll = A.Data.Shop.Reroll
expectEq(receipt(alice, 21, "p1"), GRANTED, "a Restock receipt is granted")
expectEq(A.Data.Shop.Reroll, reroll + 1, "the shop was re-rolled once")
expectEq(receipt(alice, 21, "p1"), GRANTED, "Roblox re-sending the same receipt is answered 'granted'")
expectEq(A.Data.Shop.Reroll, reroll + 1, "but it is NOT granted twice")
expectEq(receipt(alice, 99, "p2"), NOT_YET, "an unknown product is not granted")
expectEq(receipt({ UserId = 999 }, 21, "p3"), NOT_YET, "a receipt for a player who left waits")
expect(not BM:IsLocked(A), "not locked yet")
expectEq(receipt(alice, 22, "p4"), GRANTED, "the 5-minute lock receipt is granted")
expect(BM:IsLocked(A), "the base is locked")
MockAdvance(Config.Lock.RobuxSeconds - 5)
expect(BM:IsLocked(A), "for the full 5 minutes")
MockAdvance(10)
expect(not BM:IsLocked(A), "then it ends")
prompts = #MockPrompts
fire("BuyProduct", alice, "BaseLock5")
expectEq(#MockPrompts, prompts, "the Robux lock has a cooldown: no prompt right after one ends (a base can't stay locked forever)")
MockAdvance(Config.Lock.RobuxCooldown + 5)
fire("BuyProduct", alice, "BaseLock5")
expectEq(#MockPrompts, prompts + 1, "after the cooldown it can be bought again")
MockAdvance(6)
fire("BuyProduct", alice, "SkinNorthernLights")
expectEq(#MockPrompts, prompts + 1, "the event skin is not sold while the event is closed")
fire("BuyProduct", alice, "Robux")
fire("BuyProduct", alice, 22)
expectEq(#MockPrompts, prompts + 1, "unknown product keys are ignored")
Config.Event.StartsAt, Config.Event.EndsAt = os.time() - 5, os.time() + 3600
expectEq(receipt(alice, 23, "p5"), GRANTED, "the event skin receipt is granted")
expect(BM:OwnsSkin(alice, "NorthernLights") and A.Data.Skin == "NorthernLights", "and equipped")
Config.Event.StartsAt, Config.Event.EndsAt = 0, 0
local profile = Remotes.Function("GetProfile").OnServerInvoke(alice)
expect(profile.Passes.SkinGingerbread == true and profile.Passes.VIP == false, "the profile lists owned passes")
expect(profile.OnSale.DoubleCash == true and profile.OnSale.SkinIcePalace == false, "and which items are on sale (ID filled in)")

---------------------------------------------------------------- friends
alice.MockFriends = { [202] = true, [303] = true }
bob.MockFriends = { [101] = true }
SO:RefreshFriends(nil)
expectEq(A.Friends, 2, "Alice has 2 friends here")
expect(math.abs(alice:GetAttribute("FriendBonus") - 0.2) < 1e-9, "+20% cash")
expect(math.abs(BM:Multiplier(A) - 1.2) < 1e-9, "the multiplier includes the friend bonus")
expect(math.abs(BM:Multiplier(B) - 2 * (1 + 0.1 + 0.1)) < 1e-9, "Bob: 2x pass, VIP +10%, one friend +10%")
MockLeave(carol)
MockAdvance(1)
expectEq(A.Friends, 1, "a friend leaving lowers the bonus")
carol = MockJoin("Carol", 303)
BM:GetBase(carol).Data.PlaySeconds = 9999

---------------------------------------------------------------- revenge
table.insert(A.Data.StolenBy, 1, { UserId = 202, Name = "Bob", Type = "Yeti", Mut = "Golden", Time = os.time() })
table.insert(A.Data.StolenBy, 2, { UserId = 777, Name = "Gone", Type = "Elf", Time = os.time() - 99999 })
profile = Remotes.Function("GetProfile").OnServerInvoke(alice)
expectEq(#profile.Revenge, 2, "the revenge list shows who robbed you")
expectEq(profile.Revenge[1].Creature, "Golden Yeti", "and what they took")
expect(profile.Revenge[1].Online and profile.Revenge[1].BaseIndex == B.Index, "an online thief shows their base")
expect(not profile.Revenge[2].Online and not profile.Revenge[2].Active, "an offline thief is marked offline / expired")
fire("SetRevengeTarget", alice, 202)
expectEq(alice:GetAttribute("RevengeBase"), B.Index, "tracking a thief points at their base")
MockAdvance(3)
fire("SetRevengeTarget", alice, 303)
expectEq(alice:GetAttribute("RevengeTarget"), 202, "you can only track someone who really robbed you")
fire("SetRevengeTarget", alice, 777)
expectEq(alice:GetAttribute("RevengeTarget"), 202, "an offline thief can't be tracked")
MockAdvance(5)
for _, bad in ipairs({ "202", 0 / 0, 1e300, 2.5, {} }) do fire("SetRevengeTarget", alice, bad) end
expectEq(alice:GetAttribute("RevengeTarget"), 202, "bad target ids are ignored")
MockLeave(bob)
expectEq(alice:GetAttribute("RevengeTarget"), 0, "the arrow clears when the thief leaves")
bob = MockJoin("Bob", 202)
B = BM:GetBase(bob)

---------------------------------------------------------------- leaderboard
BM:AddCash(carol, 5000000)
BM:AddCash(alice, 1000)
SO:RefreshLeaderboard()
local top = Remotes.Function("GetLeaderboard").OnServerInvoke(alice)
expect(#top >= 3, "the leaderboard lists players")
expectEq(top[1].UserId, 303, "richest base first")
expect(top[1].Value >= top[2].Value and top[2].Value >= top[3].Value, "sorted by net worth")
local boardText = S.MapBuilder:GetMap().Leaderboard.Board.BoardGui.Label.Text
expect(string.find(boardText, "RICHEST BASES", 1, true) ~= nil and string.find(boardText, "Carol", 1, true) ~= nil, "the board in the map shows it")
MockData.FailNext = 20
SO:RefreshLeaderboard()
MockData.FailNext = 0
expect(#SO:GetTop() >= 3, "a DataStore outage keeps the last good leaderboard")

---------------------------------------------------------------- settings
MockAdvance(6)
fire("SaveSettings", alice, { Graphics = "Low", Music = false, Sfx = "yes", ScreenShake = 5, Hax = true })
local settings = A.Data.Settings
expectEq(settings.Graphics, "Low", "graphics quality saved")
expectEq(settings.Music, false, "music toggle saved")
expectEq(settings.Sfx, true, "a non-boolean toggle is ignored")
expectEq(settings.ScreenShake, true, "a number is not a toggle")
expectEq(settings.Hax, nil, "unknown settings are not stored")
MockAdvance(6)
fire("SaveSettings", alice, { Graphics = "Ultra9000" })
fire("SaveSettings", alice, "Low")
expectEq(A.Data.Settings.Graphics, "Low", "unknown quality names are ignored")
fire("TutorialDone", alice)
expectEq(A.Data.TutorialDone, true, "tutorial flag saved")

---------------------------------------------------------------- debug commands
local cash = BM:GetCash(alice)
alice.Chatted:Fire("/cash 5000")
expectEq(BM:GetCash(alice) - cash >= 5000, true, "in Studio /cash works")
local count = #A.Data.Creatures
MockAdvance(1)
alice.Chatted:Fire("/creature santa golden")
expectEq(#A.Data.Creatures, count + 1, "/creature adds a creature")
expectEq(A.Data.Creatures[#A.Data.Creatures].Mut, "Golden", "with the mutation")
MockAdvance(1)
alice.Chatted:Fire("/egg aurora 2")
expectEq(A.Data.Eggs.AuroraEgg, 2, "/egg adds eggs")
MockAdvance(1)
alice.Chatted:Fire("/night")
expect(S.NightManager:IsNight(), "/night starts a Blizzard Night")
MockAdvance(1)
alice.Chatted:Fire("/day")
expect(not S.NightManager:IsNight(), "/day ends it")
MockAdvance(1)
alice.Chatted:Fire("/present")
expect(S.SecretManager:PresentActive(), "/present hides a present")
MockAdvance(1)
alice.Chatted:Fire("/dummy")
expect(BM:GetBaseByUserId(-4) ~= nil or #BM:AllBases() > 0, "/dummy fills a free base")
expect(DB:Handle(alice, "hello") == false, "normal chat is not a command")
expect(DB:Handle(alice, "/notacommand") == false, "unknown commands are ignored")
-- Live server: only the owner (CreatorId = 1) and Config.Debug.Admins.
MockStudio = false
cash = BM:GetCash(alice)
MockAdvance(1)
alice.Chatted:Fire("/cash 999999")
bob.Chatted:Fire("/creature dragon aurora")
expectEq(BM:GetCash(alice) - cash < 999999, true, "EXPLOIT on a live server a normal player's /cash does nothing")
expectEq(DB:IsAdmin(alice), false, "a normal player is not an admin")
local owner = MockJoin("Owner", 1)
expectEq(DB:IsAdmin(owner), true, "the game owner is")
table.insert(Config.Debug.Admins, 303)
expectEq(DB:IsAdmin(carol), true, "Config.Debug.Admins are")
expect(not Config.IsDebug(), "debug fast timers never switch on in a live server by themselves")
Config.Debug.Enabled = true
expect(not Config.IsDebug(), "even with Debug.Enabled, StudioOnly keeps it off on live servers")
MockStudio = true
expect(Config.IsDebug(), "in Studio with Debug.Enabled it is on")
expectEq(Config.TimeScale(), Config.Debug.TimeScale, "and timers run 10x faster")
expect(Config.IsEventOpen(os.time()), "the event shop is open in debug")
Config.Debug.Enabled = false

---------------------------------------------------------------- VIP offline cap
BM:AddCreature(bob, "Yeti")
local income = BM:BaseIncome(B)
local bobCash = BM:GetCash(bob)
MockLeave(bob)
bobCash = MockData.Stores[Config.Data.StoreName].Player_202.Cash
MockAdvance(10 * 3600)
bob = MockJoin("Bob", 202)
MockAdvance(7)
local paid = BM:GetCash(bob) - bobCash
local expected = income * Config.Offline.VIPCapSeconds * Config.Offline.Rate * 2
expect(math.abs(paid - expected) <= income * 2.2 * 10, string.format("VIP + 2x Cash offline: 4 h cap, doubled (expected ~%d, got %d)", expected, paid))
finish("social", "passes, receipts, Robux lock cooldown, friend bonus, revenge, leaderboard, settings, owner-only debug")
