-- run_sim.py social: SocialManager, MonetizationManager, DebugManager.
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
local Soc = req({ Name = "SocialManager" })
local Mon = req({ Name = "MonetizationManager" })
local Dbg = req({ Name = "DebugManager" })
local map = MapBuilder:Build()
S.DataManager, S.BaseManager, S.Conveyor, S.Steal, S.Nursery, S.Night, S.Social, S.Monetization, S.Debug = DM, BM, CM, SM, NM, Night, Soc, Mon, Dbg
BM.Now = function() return NOW end
CM.Clock = function() return CLOCK end
SM.Clock = function() return CLOCK end
Night.Clock = function() return CLOCK end
-- Pretend the developer products have real ids (TODO(ID) placeholders are 0).
Config.Monetization.Products.EventBundle.Id = 9001
Config.Monetization.Products.BaseLock5.Id = 9002
Config.Monetization.Products.Restock.Id = 9003
for _, m in ipairs({ DM, BM, CM, SM, NM, Night, Soc, Mon, Dbg }) do m:Init(S, map) end
local MPS = game:GetService("MarketplaceService")
check(MPS.ProcessReceipt == Mon.ProcessReceipt, "ProcessReceipt hooked")
DM.ProfileLoaded:Connect(function(p, d) BM:ProfileLoaded(p, d); NM:ProfileLoaded(p, d); Soc:ProfileLoaded(p, d); Mon:ProfileLoaded(p, d) end)
local FRIENDS = {}
Soc.AreFriends = function(a, b) return FRIENDS[a.Name .. b.Name] or FRIENDS[b.Name .. a.Name] or false end
local referrals = {}
local function join(name, referredBy)
    local p = newPlayer(name)
    rawset(p, "GetJoinData", function() return { ReferredByPlayerId = referredBy } end)
    DM:PlayerAdded(p)
    return p
end

------------------------------------------------------------------ friends
local alice = join("Alice")
BM:AddCreature(alice, { Id = "Reindeer" })
FRIENDS.AliceBob, FRIENDS.AliceCara, FRIENDS.AliceDan, FRIENDS.AliceEve = true, true, true, true
local bob = join("Bob", alice.UserId)
check(Soc:FriendCount(alice) == 1 and Soc:FriendCount(bob) == 1, "friends linked")
check(math.abs(BM:Income(alice) - 65 * 1.1) < 1e-9, "+10% income with a friend")
-- Invite reward: once.
local ad = DM:Get(alice)
check(ad.FriendsRewarded[tostring(bob.UserId)] == true, "invite rewarded")
local cash = BM:GetCash(alice)
check(not Soc:RewardInvite(alice, bob), "invite reward only once per friend")
check(BM:GetCash(alice) == cash, "no second payout")
-- Not referred = no reward; capped at 3 friends.
local cara, dan, eve = join("Cara"), join("Dan"), join("Eve")
check(ad.FriendsRewarded[tostring(cara.UserId)] == nil, "no reward without the invite")
check(Soc:FriendCount(alice) == 3, "friend bonus capped at 3 (has 4)")
check(math.abs(BM:Income(alice) - 65 * 1.3) < 1e-9, "+30% max")
-- A non-friend referral id is ignored.
local mallory = join("Mallory", alice.UserId)
check(ad.FriendsRewarded[tostring(mallory.UserId)] == nil, "referral from a non-friend ignored")
Soc:PlayerRemoving(bob); BM:PlayerRemoving(bob); DM:PlayerRemoving(bob); bob.Parent = nil
check(Soc:FriendCount(alice) == 3, "still 3 after one leaves (4 -> 3)")
Soc:PlayerRemoving(eve); BM:PlayerRemoving(eve); DM:PlayerRemoving(eve); eve.Parent = nil
check(Soc:FriendCount(alice) == 2, "friend bonus drops when friends leave")

------------------------------------------------------------------ beacon + board
BM:AddCreature(dan, { Id = "Yeti" })
local richest = Soc:UpdateBeacon()
check(richest == dan, "Dan is the richest")
check(Remotes.GameState():GetAttribute("RichestUserId") == dan.UserId, "richest replicated")
check(map.Bases["Base" .. BM:GetBaseIndex(dan)].Beacon:GetAttribute("On") == true, "beacon on Dan's base")
check(map.Bases["Base" .. BM:GetBaseIndex(alice)].Beacon:GetAttribute("On") == false, "no beacon on Alice's base")
local board = Soc:RefreshLeaderboard()
check(#board >= 2 and board[1].UserId == dan.UserId and board[1].Income >= board[2].Income, "leaderboard sorted (local fallback)")
check(string.find(map.GlobalBoard.BoardGui.Label.Text, "Dan", 1, true), "board shows names")

------------------------------------------------------------------ receipts
local flakes = ad.Snowflakes
local r1 = Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 9001, PurchaseId = "abc" })
check(r1 == Enum.ProductPurchaseDecision.PurchaseGranted, "bundle granted")
check(ad.Snowflakes == flakes + 50, "+50 snowflakes")
local r2 = Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 9001, PurchaseId = "abc" })
check(r2 == Enum.ProductPurchaseDecision.PurchaseGranted and ad.Snowflakes == flakes + 50, "same receipt never grants twice")
check(Mon.ProcessReceipt({ PlayerId = 424242, ProductId = 9001, PurchaseId = "x" }) == Enum.ProductPurchaseDecision.NotProcessedYet, "player not here: retry later")
check(Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 1, PurchaseId = "y" }) == Enum.ProductPurchaseDecision.NotProcessedYet, "unknown product")
-- Robux lock: 5 minutes, then a 30-minute cooldown, no stacking.
check(Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 9002, PurchaseId = "lock1" }) == Enum.ProductPurchaseDecision.PurchaseGranted, "lock granted")
check(BM:LockedUntil(alice) == NOW + Config.Monetization.RobuxLock.Duration, "locked 5 minutes")
HANDLERS.BuyProduct(alice, "BaseLock5")
check(lastNote(alice) == "Robux lock recharging (fair play!)", "Robux lock cooldown")
Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 9002, PurchaseId = "lock2" })
check(BM:LockedUntil(alice) <= NOW + Config.Monetization.RobuxLock.Duration, "a second lock never stacks past 5 minutes")
-- Restock product.
local seed = ad.ShopBuys.PersonalSeed
Mon.ProcessReceipt({ PlayerId = alice.UserId, ProductId = 9003, PurchaseId = "rs1" })
check(ad.ShopBuys.PersonalSeed == seed + 1, "Robux restock")
-- Pass placeholders: id 0 = "coming soon", no prompt.
HANDLERS.BuyPass(alice, "Cash2x")
check(lastNote(alice) == "2x Candy Cash is coming soon!", "TODO(ID) pass placeholder")
HANDLERS.BuyPass(alice, 5); HANDLERS.BuyPass(alice, "NotAPass")
Mon:SetPass(alice, "Cash2x", true)
check(alice:GetAttribute("Pass_Cash2x") == true, "2x pass attribute")
check(math.abs(BM:Income(alice) - 65 * 2 * (1 + 0.1 * Soc:FriendCount(alice))) < 1e-6, "2x pass doubles income")
Mon:SetPass(alice, "VIP", true)
check(alice:GetAttribute("VIP") == true, "VIP attribute")
HANDLERS.PlantEgg(alice, 4, "SnowEgg")

------------------------------------------------------------------ event shop + skins
ad.Snowflakes = 200
HANDLERS.BuyEventItem(alice, "EventSkinGinger")
check(ad.Owned.Gingerbread == true and ad.Snowflakes == 140, "bought a skin with Snowflakes")
HANDLERS.BuyEventItem(alice, "EventSkinGinger")
check(ad.Snowflakes == 140, "can't buy an owned skin twice")
HANDLERS.BuyEventItem(alice, "EventAuroraEgg")
check(ad.Eggs.AuroraEgg == 1 and ad.Snowflakes == 50, "bought an egg")
HANDLERS.BuyEventItem(alice, "EventAuroraEgg")
check(ad.Eggs.AuroraEgg == 1, "not enough Snowflakes")
HANDLERS.BuyEventItem(alice, {}); HANDLERS.BuyEventItem(alice, "Nope")
HANDLERS.EquipSkin(alice, "IcePalace")
check(ad.Skin == "Classic", "can't equip an unowned skin")
HANDLERS.EquipSkin(alice, "Gingerbread")
check(ad.Skin == "Gingerbread", "equipped")
local floor = map.Bases["Base" .. BM:GetBaseIndex(alice)].Floor
check(floor.Material == Mon.SkinLooks.Gingerbread.Material, "skin changes the base look")
HANDLERS.EquipSkin(alice, "Classic")
check(floor.Material == Enum.Material.SmoothPlastic, "classic look restored")
Config.Event.EndsAt = NOW - 1
HANDLERS.BuyEventItem(alice, "EventSnowEgg")
check(lastNote(alice) == "The event is over!", "limited-time shop closes")
Config.Event.EndsAt = 0

------------------------------------------------------------------ debug commands
check(Dbg:Run(alice, "/cash 999") == nil, "debug off: commands ignored")
Config.Debug.Enabled = true
local creator = alice -- game.CreatorId = 1 in the mock; make Alice the creator
alice.UserId = 1
local before = BM:GetCash(alice)
check(Dbg:Run(alice, "/cash 1000") ~= nil and BM:GetCash(alice) == before + 1000, "/cash")
check(Dbg:Run(alice, "hello") == nil, "normal chat is not a command")
check(Dbg:Run(dan, "/cash 1000") == nil or game:GetService("RunService"):IsStudio(), "non-owners blocked outside Studio")
Config.Debug.AllowInStudio = false
check(Dbg:Run(dan, "/cash 1000") == nil, "non-owner blocked")
check(string.find(Dbg:Run(alice, "/give Yeti Aurora"), "Aurora Baby Yeti", 1, true), "/give")
check(string.find(Dbg:Run(alice, "/give Hacked"), "Unknown", 1, true), "/give validates")
check(string.find(Dbg:Run(alice, "/egg SnowEgg 2"), "+2", 1, true), "/egg")
Dbg:Run(alice, "/night 30")
CLOCK += 0.1; Night:Step()
check(Night:IsNight(), "/night")
check(string.find(Dbg:Run(alice, "/offline 7200"), "counted 7200", 1, true), "/offline")
Dbg:Run(alice, "/lock 60")
check(BM:LockedUntil(alice) > NOW, "/lock")
Dbg:Run(alice, "/unlock")
check(BM:LockedUntil(alice) == 0, "/unlock")
check(Dbg:Run(alice, "/nope") == nil, "unknown command ignored")
check(Dbg:Run(alice, "/spawn GoldenSanta Golden") ~= nil and CM:Count() >= 1, "/spawn")
Config.Debug.Enabled = false
local _ = creator
print("[sim social] OK: friend links + bonus cap + leave, invite reward once + referral checks, richest beacon, leaderboard, idempotent receipts, Robux lock 5 min + cooldown + no stacking, restock product, pass placeholders, 2x + VIP, event shop + end date, skins, debug commands owner-only")
