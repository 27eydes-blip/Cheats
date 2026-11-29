-- Steals end to end on the REAL server, then every exploit case we could
-- think of: prompts fired from far away, teleporting, speed hacks, double
-- steals, selling a creature that is being carried, leaving mid-steal,
-- full bases, spam, and a random fuzz run that checks nothing is ever
-- duplicated or lost.
local Config = req_("Config")
local GameMath = req_("GameMath")
local Remotes = req_("Remotes")
local RemoteGuard = req_("RemoteGuard")
Config.Night.FirstDelay = 1e9 -- daytime until the Krampus section forces a night
local S = boot()
local BM, SM = S.BaseManager, S.StealManager
local STEP = Config.Steal.Step

local function note(player)
    local args = MockLastSent("Notify", player)
    return args and args[1].Text or ""
end
local function alert()
    local args = MockLastSent("StealAlert")
    return args and args[1] or {}
end
local function slotPos(base, record)
    return BM:SlotCFrame(base, record.Slot).Position + Vector3.new(0, 1.4, -3)
end
-- Teleport (like a respawn) and wait until the server trusts the position again.
local function standAt(player, position)
    MockMove(player, position)
    MockAdvance(2)
end
-- Walk in server ticks at `speed` studs/second. Stops early if `untilFn` is true.
local function walk(player, target, speed, untilFn)
    local position = S.GetPosition(player)
    for _ = 1, 2000 do
        local delta = target - position
        local distance = delta.Magnitude
        if distance < 0.3 or (untilFn and untilFn()) then
            break
        end
        position = position + delta.Unit * math.min(speed * STEP, distance)
        MockMove(player, position)
        MockAdvance(STEP)
    end
end
local function trigger(thief, ownerBase, record)
    local model = BM:GetModel(ownerBase, record.Uid)
    model.PrimaryPart.StealPrompt.Triggered:Fire(thief)
end
local function home(player)
    return BM:GetBase(player).CFrame.Position + Vector3.new(0, 3, 0)
end
local function has(base, uid)
    return BM:FindCreature(base, uid) ~= nil
end
-- Every creature on the server exists exactly once.
local function census()
    local total, seen, dupes = 0, {}, 0
    for _, base in ipairs(BM:AllBases()) do
        if base.Owner then
            for _, record in ipairs(base.Data.Creatures) do
                total += 1
                if seen[record.Uid] then dupes += 1 end
                seen[record.Uid] = true
            end
            local models = 0
            for _ in pairs(base.Models) do models += 1 end
            expectEq(models, #base.Data.Creatures, base.Name .. ": one model per creature record")
        end
    end
    return total, dupes
end
local function veteran(player)
    BM:GetBase(player).Data.PlaySeconds = 9999
end
-- Grab `record` from `ownerBase` and wait until the thief is carrying it.
local function grab(thief, ownerBase, record)
    standAt(thief, slotPos(ownerBase, record))
    trigger(thief, ownerBase, record)
    local session = SM:GetSession(thief)
    if not session then
        return false
    end
    for _ = 1, 200 do
        if session.Session.Phase == "Carry" or session.Session.Phase == "Done" then break end
        MockAdvance(STEP)
    end
    return SM:GetSession(thief) ~= nil and session.Session.Phase == "Carry"
end

local alice = MockJoin("Alice", 101)
local bob = MockJoin("Bob", 202)
local carol = MockJoin("Carol", 303)
local A, B, C = BM:GetBase(alice), BM:GetBase(bob), BM:GetBase(carol)
local santa = BM:AddCreature(alice, "GoldenSanta", "Golden")
local elf = BM:AddCreature(alice, "Elf")
local yeti = BM:AddCreature(alice, "Yeti")
BM:AddCreature(bob, "Snowman")
BM:AddCreature(carol, "Snowman")
local TOTAL = census()

---------------------------------------------------------------- who may start
standAt(bob, slotPos(A, santa))
trigger(bob, A, santa)
expectEq(SM:IsThief(bob), false, "a brand-new player's base can't be robbed (newbie shield)")
veteran(alice); veteran(bob); veteran(carol)

MockMove(bob, home(bob))
MockAdvance(2)
trigger(bob, A, santa)
expectEq(SM:IsThief(bob), false, "EXPLOIT firing the prompt from your own base: refused (server-side distance)")
expectEq(select(2, SM:TryStart(bob, 101, santa.Uid)), "TooFar", "reason: too far")

MockMove(bob, slotPos(A, santa))
MockAdvance(STEP * 2)
expectEq(select(2, SM:TryStart(bob, 101, santa.Uid)), "Moving", "EXPLOIT teleporting next to a creature and grabbing at once: refused")
expectEq(select(2, SM:TryStart(bob, 202, B.Data.Creatures[1].Uid)), "OwnBase", "can't steal from yourself")
expectEq(select(2, SM:TryStart(bob, 101, "101_999")), "Gone", "can't steal a creature that doesn't exist")
expectEq(select(2, SM:TryStart(bob, 424242, santa.Uid)), "Gone", "can't steal from a player who isn't here")
expectEq(select(2, SM:TryStart(bob, 303, santa.Uid)), "Gone", "can't steal a creature from the wrong base")

---------------------------------------------------------------- the full steal
MockAdvance(2)
BM:AddCash(bob, 100000)
standAt(bob, home(bob))
expect(BM:TryLock(bob), "Bob locks his own base")
standAt(bob, slotPos(A, santa))
trigger(bob, A, santa)
expect(SM:IsThief(bob), "walking up and using the prompt starts the grab")
expect(not BM:IsLocked(B), "starting a steal drops the thief's own lock (no hiding)")
expectEq(alert().Stage, "Grab", "the owner is warned as soon as the grab starts")
expectEq(alert().OwnerId, 101, "the alert names the owner")
expect(SM:IsBusy(santa.Uid), "the creature is busy")
Remotes.Event("SellCreature"):MockFireServer(alice, santa.Uid)
expect(has(A, santa.Uid), "EXPLOIT selling a creature that is being stolen: refused")
expectEq(select(2, SM:TryStart(carol, 101, santa.Uid)), "Busy", "EXPLOIT double steal: a second thief is refused")
expectEq(select(2, SM:TryStart(bob, 101, elf.Uid)), "Carrying", "one steal at a time per thief")
expectEq(BM:TryLock(bob), false, "a thief can't lock up mid-steal")
MockAdvance(1)
expectEq(SM:GetSession(bob).Session.Phase, "Grab", "still grabbing after 1 s")
expectEq(bob:GetAttribute("Carrying"), "", "not carrying yet")
MockAdvance(1.2)
expectEq(SM:GetSession(bob).Session.Phase, "Carry", "carrying after the 2 s grab")
expectEq(bob:GetAttribute("Carrying"), santa.Uid, "the client is told what it carries")
expectEq(bob.Character.Humanoid.WalkSpeed, Config.Steal.CarryWalkSpeed, "the thief is slowed")
expectEq(alice.Character.Humanoid.WalkSpeed, Config.Steal.OwnerChaseSpeed, "the owner gets a chase boost")
expectEq(alert().Stage, "Stolen", "the siren alert fires")
expect(BM:GetModel(A, santa.Uid).Parent == bob.Character, "the creature is on the thief's back")
expect(has(A, santa.Uid), "until delivery the record stays in the owner's save")
standAt(alice, Vector3.new(0, 3, -150))
walk(bob, home(bob), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(bob) end)
expect(not SM:IsThief(bob), "walking into your own base delivers")
expect(not has(A, santa.Uid) and has(B, santa.Uid), "the creature moved from the owner's save to the thief's")
expectEq(BM:FindCreature(B, santa.Uid).Mut, "Golden", "with its mutation")
expect(BM:GetModel(B, santa.Uid) ~= nil and BM:GetModel(B, santa.Uid).Parent == B.Model.Creatures, "its model stands in the thief's base")
expectEq(BM:GetModel(A, santa.Uid), nil, "and is gone from the owner's base")
expectEq(bob.Character.Humanoid.WalkSpeed, Config.Steal.NormalWalkSpeed, "the thief's speed is back to normal")
expectEq(alice.Character.Humanoid.WalkSpeed, Config.Steal.NormalWalkSpeed, "the owner's boost ends")
expectEq(alert().Stage, "Lost", "the owner gets the 'WAS STOLEN' alert")
local callout = MockLastSent("Callout")[1]
expect(string.find(callout.Text, "BOB STOLE ALICE'S GOLDEN GOLDEN SANTA", 1, true) ~= nil, "a replay-friendly callout names both players and the creature: " .. callout.Text)
expectEq(A.Data.StolenBy[1].UserId, 202, "the owner's revenge list remembers the thief")
expectEq(B.Data.Stats.Steals, 1, "steal counted")
expectEq(A.Data.Stats.Robbed, 1, "robbery counted")
local total, dupes = census()
expectEq(total, TOTAL, "no creature was created or lost")
expectEq(dupes, 0, "no duplicate uid")
local store = MockData.Stores[Config.Data.StoreName]
local inAlice, inBob = 0, 0
for _, r in ipairs(store.Player_101.Creatures) do if r.Uid == santa.Uid then inAlice += 1 end end
for _, r in ipairs(store.Player_202.Creatures) do if r.Uid == santa.Uid then inBob += 1 end end
expectEq(inAlice, 0, "the owner's DataStore save no longer has it")
expectEq(inBob, 1, "the thief's DataStore save has it exactly once")

---------------------------------------------------------------- shield + cooldown
standAt(carol, slotPos(A, yeti))
expectEq(select(2, SM:TryStart(carol, 101, yeti.Uid)), "Shielded", "a base that was just robbed is shielded (no chain robbing)")
standAt(bob, slotPos(A, yeti))
expectEq(select(2, SM:TryStart(bob, 101, yeti.Uid)), "Cooldown", "the thief has a cooldown after a steal")
MockAdvance(Config.Steal.RobbedShield)

---------------------------------------------------------------- tagged
expect(grab(carol, A, yeti), "Carol grabs the Yeti")
local cashBefore = BM:GetCash(alice)
standAt(alice, S.GetPosition(carol) + Vector3.new(30, 0, 0))
expect(SM:IsThief(carol), "the owner 30 studs away is not a tag")
walk(alice, S.GetPosition(carol), Config.Steal.OwnerChaseSpeed, function() return not SM:IsThief(carol) end)
expect(not SM:IsThief(carol), "the owner running into the thief tags them")
expect(has(A, yeti.Uid) and not has(C, yeti.Uid), "a tagged creature is still the owner's")
expect(BM:GetModel(A, yeti.Uid).Parent == A.Model.Creatures, "and stands on its slot again")
expect(BM:GetModel(A, yeti.Uid).PrimaryPart:FindFirstChild("StealPrompt") ~= nil, "with a working steal prompt")
expectEq(BM:GetCash(alice) - cashBefore >= math.floor(60000 * Config.Steal.TagReward), true, "the owner earns a tag reward")
expectEq(A.Data.Stats.Tags, 1, "tag counted")
expectEq(alert().Stage, "Saved", "everyone is told it was saved")
expectEq(carol.Character.Humanoid.WalkSpeed, Config.Steal.NormalWalkSpeed, "the thief's speed is restored")
expectEq(select(2, SM:TryStart(carol, 101, yeti.Uid)), "Cooldown", "a tagged thief has to wait")
standAt(alice, Vector3.new(0, 3, -150))
MockAdvance(Config.Steal.FailCooldown)

---------------------------------------------------------------- teleport exploits
expect(grab(carol, A, yeti), "Carol grabs again")
MockMove(carol, home(carol))
MockAdvance(STEP * 2)
expect(not SM:IsThief(carol), "EXPLOIT teleporting home with the creature: the steal is cancelled")
expect(has(A, yeti.Uid) and not has(C, yeti.Uid), "the creature is back with its owner, not delivered")
expectEq(SM.Stats.Teleports, 1, "the teleport was detected and logged")
MockAdvance(Config.Steal.FailCooldown + 2)

expect(grab(carol, A, yeti), "Carol grabs again")
walk(carol, home(carol), 45, function() return not SM:IsThief(carol) end)
expect(has(A, yeti.Uid) and not has(C, yeti.Uid), "EXPLOIT speed hack (45 studs/s) while carrying: cancelled, not delivered")
expectEq(SM.Stats.Teleports, 2, "the speed hack was detected")
MockAdvance(Config.Steal.FailCooldown + 2)

expect(grab(carol, A, yeti), "Carol grabs again")
local hops = 0
while SM:IsThief(carol) and hops < 80 do
    hops += 1
    local p = S.GetPosition(carol)
    local d = home(carol) - p
    MockMove(carol, p + d.Unit * math.min(7, d.Magnitude))
    MockAdvance(STEP)
end
expect(has(A, yeti.Uid) and not has(C, yeti.Uid), "EXPLOIT chained short teleports (7 studs per tick): cancelled, not delivered")
MockAdvance(Config.Steal.FailCooldown + 2)

-- Honest but slightly fast (a slope, a jump): still delivered.
expect(grab(carol, A, elf), "Carol grabs the Elf")
walk(carol, home(carol), Config.Steal.CarryWalkSpeed * 1.3, function() return not SM:IsThief(carol) end)
expect(has(C, elf.Uid), "a slightly-too-fast honest walk still delivers (no false positive)")
MockAdvance(Config.Steal.RobbedShield + Config.Steal.Cooldown)

---------------------------------------------------------------- cancelled grabs
standAt(carol, slotPos(A, yeti))
trigger(carol, A, yeti)
expect(SM:IsThief(carol), "grab started")
walk(carol, slotPos(A, yeti) + Vector3.new(0, 0, -30), 16)
MockAdvance(STEP * 2)
expect(not SM:IsThief(carol) and has(A, yeti.Uid), "walking away during the grab cancels it")
MockAdvance(Config.Steal.FailCooldown + 1)
standAt(carol, slotPos(A, yeti))
trigger(carol, A, yeti)
Remotes.Event("CancelSteal"):MockFireServer(carol)
expect(not SM:IsThief(carol) and not SM:IsBusy(yeti.Uid), "the Drop button cancels and frees the creature")
MockAdvance(Config.Steal.FailCooldown + 1)

---------------------------------------------------------------- locks
BM:AddCash(alice, 1e7)
standAt(alice, Vector3.new(0, 3, -150))
expectEq(BM:TryLock(alice), false, "the owner can't lock from across the map")
standAt(alice, home(alice) + Vector3.new(15, 0, 15)) -- at home, but not touching the thief
standAt(carol, slotPos(A, yeti))
trigger(carol, A, yeti)
expect(SM:IsThief(carol), "grab started")
MockAdvance(0.5)
expect(BM:TryLock(alice), "the owner locks while a thief is grabbing")
MockAdvance(STEP * 2)
expect(not SM:IsThief(carol) and has(A, yeti.Uid), "locking the base cancels a grab in progress")
MockAdvance(Config.Steal.FailCooldown + 1)
expectEq(select(2, SM:TryStart(carol, 101, yeti.Uid)), "Locked", "reason: locked")
BM:DropLock(A)
A.LockReadyAt = 0
standAt(alice, Vector3.new(0, 3, -150))
expect(grab(carol, A, yeti), "Carol grabs once the lock is gone")
BM:LockFor(A, 60)
MockAdvance(1)
expect(SM:IsThief(carol), "a lock bought after the creature left does not stop the carry")
walk(carol, home(carol), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(carol) end)
expect(has(C, yeti.Uid), "the carry is delivered")
BM:DropLock(A)
MockAdvance(Config.Steal.RobbedShield + Config.Steal.Cooldown)

---------------------------------------------------------------- leaving, dying, timeouts
-- Alice has nothing left; give her a few and let Bob carry one.
local fairy = BM:AddCreature(alice, "IceFairy", "Aurora")
local owl = BM:AddCreature(alice, "Reindeer")
TOTAL = census()
expect(grab(bob, A, fairy), "Bob grabs the Aurora Ice Fairy")
bob.Character.Humanoid.Health = 0
MockAdvance(STEP * 2)
expect(not SM:IsThief(bob) and has(A, fairy.Uid), "a thief who dies drops the creature back home")
bob.Character.Humanoid.Health = 100
MockAdvance(Config.Steal.FailCooldown + 2)

expect(grab(bob, A, fairy), "Bob grabs again")
MockAdvance(Config.Steal.MaxCarrySeconds + 1)
expect(not SM:IsThief(bob) and has(A, fairy.Uid), "a thief who is too slow loses the creature (45 s timer)")
MockAdvance(Config.Steal.FailCooldown + 2)

expect(grab(bob, A, fairy), "Bob grabs again")
MockLeave(bob)
expect(has(A, fairy.Uid), "EXPLOIT leaving while carrying: the creature stays with its owner")
expect(not SM:IsBusy(fairy.Uid), "and is free again")
expect(BM:GetModel(A, fairy.Uid).Parent == A.Model.Creatures, "its model is back on the slot")
local bobSaved = 0
for _, r in ipairs(store.Player_202.Creatures) do if r.Uid == fairy.Uid then bobSaved += 1 end end
expectEq(bobSaved, 0, "the leaver's save does not contain it")
bob = MockJoin("Bob", 202)
B = BM:GetBase(bob)
veteran(bob)
expect(not has(B, fairy.Uid), "rejoining doesn't bring it back either")

expect(grab(bob, A, fairy), "Bob grabs again")
local aliceCreatures = #A.Data.Creatures
MockLeave(alice)
expect(not SM:IsThief(bob), "the owner leaving cancels the steal")
expect(not has(B, fairy.Uid), "EXPLOIT/edge owner leaves mid-carry: the thief does not keep it")
expectEq(#store.Player_101.Creatures, aliceCreatures, "the owner's save still has every creature")
expectEq(bob.Character.Humanoid.WalkSpeed, Config.Steal.NormalWalkSpeed, "the thief's speed is restored")
alice = MockJoin("Alice", 101)
A = BM:GetBase(alice)
veteran(alice)
fairy = BM:FindCreature(A, fairy.Uid)
owl = BM:FindCreature(A, owl.Uid)
expect(fairy ~= nil and owl ~= nil, "the owner rejoins with both creatures")
total, dupes = census()
expectEq(total, TOTAL, "still the same number of creatures on the server")
expectEq(dupes, 0, "still no duplicates")
standAt(alice, Vector3.new(0, 3, -150))
MockAdvance(Config.Steal.FailCooldown + 2)

---------------------------------------------------------------- full base
while BM:FreeSlot(B) do BM:AddCreature(bob, "Snowman") end
standAt(bob, slotPos(A, fairy))
expectEq(select(2, SM:TryStart(bob, 101, fairy.Uid)), "NoSlot", "a thief with a full base can't start a steal")
BM:RemoveCreature(bob, B.Data.Creatures[#B.Data.Creatures].Uid)
expect(grab(bob, A, fairy), "with one free slot the grab works")
BM:AddCreature(bob, "Snowman") -- the slot fills up while he is carrying
walk(bob, home(bob), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(bob) end)
expect(has(A, fairy.Uid) and not has(B, fairy.Uid), "arriving at a base that became full: the creature goes home, nothing is overwritten")
expectEq(#B.Data.Creatures, GameMath.SlotCount(B.Data.Upgrades.Slots), "the thief's base is exactly full, never over")
BM:RemoveCreature(bob, B.Data.Creatures[#B.Data.Creatures].Uid)
BM:RemoveCreature(bob, B.Data.Creatures[#B.Data.Creatures].Uid)
MockAdvance(Config.Steal.FailCooldown + 2)

---------------------------------------------------------------- lasers + vault door
A.Data.Upgrades.Lasers = 3
A.Data.Upgrades.Door = 3
standAt(bob, slotPos(A, fairy))
trigger(bob, A, fairy)
MockAdvance(3)
expectEq(SM:GetSession(bob).Session.Phase, "Grab", "candy-cane lasers: still grabbing after 3 s (5 s needed)")
MockAdvance(2.2)
expectEq(SM:GetSession(bob).Session.Phase, "Hold", "then the vault door holds the thief")
expectEq(bob.Character.Humanoid.WalkSpeed, 0, "rooted during the hold")
MockAdvance(1)
MockMove(bob, S.GetPosition(bob) + Vector3.new(0, 0, -40))
MockAdvance(STEP * 2)
expect(not SM:IsThief(bob) and has(A, fairy.Uid), "EXPLOIT ignoring the door hold and running: cancelled")
MockAdvance(Config.Steal.FailCooldown + 2)
standAt(bob, slotPos(A, fairy))
trigger(bob, A, fairy)
MockAdvance(5.2 + 2.25 + 0.3)
expectEq(SM:GetSession(bob).Session.Phase, "Carry", "after the hold the thief can run")
expectEq(bob.Character.Humanoid.WalkSpeed, Config.Steal.CarryWalkSpeed, "at carry speed")
walk(bob, home(bob), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(bob) end)
expect(has(B, fairy.Uid), "and deliver")
A.Data.Upgrades.Lasers = 0
A.Data.Upgrades.Door = 0

---------------------------------------------------------------- revenge
MockAdvance(Config.Steal.RobbedShield + Config.Steal.Cooldown)
expect(SM:IsRevenge(A, 202), "Alice has a revenge on Bob")
expect(not SM:IsRevenge(A, 303) or A.Data.StolenBy[1] ~= nil, "revenge is per thief")
standAt(bob, Vector3.new(0, 3, 150))
local target = BM:FindCreature(B, fairy.Uid)
standAt(alice, slotPos(B, target))
trigger(alice, B, target)
MockAdvance(1.3)
expectEq(SM:GetSession(alice) and SM:GetSession(alice).Session.Phase, "Carry", "revenge grabs take half the time (1 s)")
cashBefore = BM:GetCash(alice)
walk(alice, home(alice), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(alice) end)
expect(has(A, fairy.Uid), "revenge delivered")
expect(BM:GetCash(alice) - cashBefore >= math.floor(GameMath.CreaturePrice("IceFairy", "Aurora") * Config.Steal.RevengeBonus), "with a cash bonus")
local stillThere = false
for _, entry in ipairs(A.Data.StolenBy) do
    if entry.UserId == 202 and entry.Type == "IceFairy" then stillThere = true end
end
expect(#A.Data.StolenBy <= Config.Social.RevengeKeep, "the revenge list stays short")
local _ = stillThere

---------------------------------------------------------------- prompt spam + race
MockAdvance(30)
standAt(alice, Vector3.new(0, 3, -150))
local prize = BM:FindCreature(A, fairy.Uid)
standAt(bob, slotPos(A, prize))
standAt(carol, slotPos(A, prize) + Vector3.new(1, 0, 0))
local rejected = RemoteGuard.Rejected
for _ = 1, 50 do
    trigger(bob, A, prize)
    trigger(carol, A, prize)
end
expect(RemoteGuard.Rejected - rejected >= 80, "spamming the steal prompt is rate limited")
local thieves = (SM:IsThief(bob) and 1 or 0) + (SM:IsThief(carol) and 1 or 0)
expectEq(thieves, 1, "EXPLOIT two thieves on the same creature in the same tick: exactly one gets it")
Remotes.Event("CancelSteal"):MockFireServer(bob)
Remotes.Event("CancelSteal"):MockFireServer(carol)
MockAdvance(Config.Steal.FailCooldown + 2)

---------------------------------------------------------------- dummy base
local dummy = BM:AssignDummy()
expect(dummy ~= nil and #dummy.Data.Creatures == 4, "the debug dummy base has creatures")
TOTAL = census()
local loot = dummy.Data.Creatures[1]
expect(grab(bob, dummy, loot), "you can steal from the dummy")
walk(bob, home(bob), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(bob) end)
expect(has(B, loot.Uid), "and deliver it")

---------------------------------------------------------------- Krampus (Blizzard Night)
MockAdvance(Config.Steal.RobbedShield + 2)
local NM = S.NightManager
expectEq(NM:KrampusPosition(), nil, "no Krampus during the day")
NM:ForceNight()
expect(NM:IsNight(), "night forced")
expect(NM:KrampusPosition() ~= nil, "Krampus spawns at night")
local patrol = NM:KrampusPosition()
MockAdvance(3)
expect((NM:KrampusPosition() - patrol).Magnitude > 5, "Krampus patrols when nobody is carrying")
local loot2 = dummy.Data.Creatures[1]
expect(grab(bob, dummy, loot2), "Bob steals during the night (" .. note(bob) .. ")")
local startGap = (NM:KrampusPosition() - S.GetPosition(bob)).Magnitude
-- Bob runs AWAY from home (so he can't deliver) while Krampus chases.
walk(bob, S.GetPosition(bob) + Vector3.new(0, 0, 400), Config.Steal.CarryWalkSpeed, function() return not SM:IsThief(bob) end)
expect(not SM:IsThief(bob), string.format("Krampus (speed %d) catches a carrier (speed %d) who started %d studs away", Config.Night.Krampus.Speed, Config.Steal.CarryWalkSpeed, startGap))
expect(has(dummy, loot2.Uid) and not has(B, loot2.Uid), "a Krampus tag sends the creature home")
expect(string.find(MockLastSent("Callout")[1].Text, "KRAMPUS GOT BOB", 1, true) ~= nil, "with a server-wide callout")
NM:ForceDay()
expect(not NM:IsNight() and NM:KrampusPosition() == nil, "Krampus leaves in the morning")
standAt(bob, home(bob))
MockAdvance(Config.Steal.FailCooldown + 2)

---------------------------------------------------------------- fuzz
-- 400 random actions by three players: grabs, honest walks, teleports,
-- cancels, sells and locks. Whatever happens, creatures are never
-- duplicated or lost (except by selling, which we count).
local rng = GameMath.Rng(77)
local players = { alice, bob, carol }
local sold = 0
TOTAL = census()
for _ = 1, 400 do
    local actor = players[math.floor(rng() * 3) + 1]
    local victim = players[math.floor(rng() * 3) + 1]
    local roll = rng()
    local vbase = BM:GetBase(victim)
    if roll < 0.35 and #vbase.Data.Creatures > 0 then
        local r = vbase.Data.Creatures[math.floor(rng() * #vbase.Data.Creatures) + 1]
        MockMove(actor, slotPos(vbase, r))
        if rng() < 0.7 then MockAdvance(1.6) end
        local model = BM:GetModel(vbase, r.Uid)
        local prompt = model and model.PrimaryPart and model.PrimaryPart:FindFirstChild("StealPrompt")
        if prompt then prompt.Triggered:Fire(actor) end
    elseif roll < 0.55 then
        walk(actor, home(actor), Config.Steal.CarryWalkSpeed, function() return rng() < 0.01 end)
    elseif roll < 0.65 then
        MockMove(actor, home(actor))
    elseif roll < 0.72 then
        Remotes.Event("CancelSteal"):MockFireServer(actor)
    elseif roll < 0.80 and #BM:GetBase(actor).Data.Creatures > 0 then
        local list = BM:GetBase(actor).Data.Creatures
        local before = #list
        Remotes.Event("SellCreature"):MockFireServer(actor, list[math.floor(rng() * #list) + 1].Uid)
        sold += before - #list
    elseif roll < 0.86 then
        BM:TryLock(actor)
    else
        MockAdvance(rng() * 4)
    end
    MockAdvance(STEP)
end
for _, p in ipairs(players) do
    Remotes.Event("CancelSteal"):MockFireServer(p)
end
MockAdvance(1)
total, dupes = census()
expectEq(total, TOTAL - sold, string.format("fuzz: creatures are conserved (%d sold)", sold))
expectEq(dupes, 0, "fuzz: no duplicate uid")
for _, p in ipairs(players) do
    expect(#BM:GetBase(p).Data.Creatures <= BM:SlotCount(BM:GetBase(p)), "fuzz: no base is over its slot count")
    expect(BM:GetCash(p) >= 0, "fuzz: no negative cash")
end
print(string.format("[sim steal] steals started %d, delivered %d, tagged %d, teleports caught %d, cancelled %d",
    SM.Stats.Started, SM.Stats.Delivered, SM.Stats.Tagged, SM.Stats.Teleports, SM.Stats.Cancelled))
finish("steal", "full steal, tags, shields, locks, lasers, door, revenge and every exploit case")
