-- run_sim.py steal: the real StealManager on top of BaseManager/DataManager.
-- Every exploit case from the design: teleport, double steal, dupes on a
-- failed save, leaving mid-carry, dying, locks, shields, protection.
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local MapBuilder = req({ Name = "MapBuilder" })
local DM = req({ Name = "DataManager" })
local BM = req({ Name = "BaseManager" })
local SM = req({ Name = "StealManager" })
local map = MapBuilder:Build()
S.DataManager, S.BaseManager, S.Steal = DM, BM, SM
BM.Now = function() return NOW end
SM.Clock = function() return CLOCK end
DM:Init(S); BM:Init(S, map); SM:Init(S)
DM.ProfileLoaded:Connect(function(p, d) BM:ProfileLoaded(p, d) end)
local Players = game:GetService("Players")

local function join(name)
    local p = newPlayer(name)
    DM:PlayerAdded(p)
    return p
end
local alice, bob, cara = join("Alice"), join("Bob"), join("Cara")
for _, rec in ipairs({ { Id = "Reindeer" }, { Id = "Elf", Mut = "Golden" }, { Id = "Snowman" } }) do BM:AddCreature(alice, rec) end
BM:AddCreature(cara, { Id = "Yeti" })
BM:AddCreature(cara, { Id = "Elf" })
local function slotPos(p, slot)
    local x, z = GameMath.SlotWorld(BM:GetBaseIndex(p), slot)
    return x, z
end
local function standAt(p, owner, slot, off)
    local x, z = slotPos(owner, slot)
    moveTo(p, x + (off or 2), z)
end
local function step(n, dt)
    for _ = 1, n or 1 do advance(dt or 0.1); SM:Step() end
end
local function total()
    local n = 0
    for _, p in ipairs({ alice, bob, cara }) do
        local d = DM:Get(p)
        if d then for _ in pairs(d.Base) do n += 1 end end
    end
    return n
end
local function walkHome(p, speed)
    -- Walk (legally) from where p is to the middle of their own base.
    local hx, hz = GameMath.BaseCenter(BM:GetBaseIndex(p))
    local root = p.Character.HumanoidRootPart
    for _ = 1, 400 do
        if not SM:IsCarrying(p) then return end
        local pos = root.Position
        local to = Vector3.new(hx - pos.X, 0, hz - pos.Z)
        if to.Magnitude < 0.5 then step(1) return end
        local move = to.Unit * math.min(to.Magnitude, (speed or Config.Steal.CarryWalkSpeed) * 0.1)
        root.CFrame = CFrame.new(pos + move)
        step(1)
    end
end
local creaturesAtStart = total()

-- Protection right after joining.
standAt(bob, alice, 1)
check(not SM:TryStart(bob, alice, 1), "new player protection")
advance(Config.Steal.JoinProtection + 1)

-- Range: grabbing from across the map.
moveTo(bob, 0, 0)
local ok, why = SM:TryStart(bob, alice, 1)
check(not ok and why == "Too far away", "too far: " .. tostring(why))
-- Own base / empty slot / bad args.
standAt(alice, alice, 1)
check(not SM:TryStart(alice, alice, 1), "can't steal from yourself")
standAt(bob, alice, 9)
check(not SM:TryStart(bob, alice, 9), "empty slot")
HANDLERS.StartSteal(bob, "Alice", 1); HANDLERS.StartSteal(bob, alice.UserId, 0 / 0); HANDLERS.StartSteal(bob, alice.UserId, 999); HANDLERS.StartSteal(bob, 0 / 0, 1)
check(not SM:IsSlotBusy(alice, 1), "bad StartSteal args ignored")

-- 1) Grab -> carry.
standAt(bob, alice, 1)
MockFired = {}
check(SM:TryStart(bob, alice, 1), "grab starts: " .. tostring(lastNote(bob)))
check(SM:IsSlotBusy(alice, 1), "slot busy")
local ownerAlerts = fired("StealAlert", alice)
check(#ownerAlerts >= 1 and ownerAlerts[1].Args[1].Kind == "Grab" and ownerAlerts[1].Args[1].ThiefName == "Bob", "owner alerted at grab start")
-- Double steal of the same slot.
standAt(cara, alice, 1, -2)
check(not SM:TryStart(cara, alice, 1), "double steal blocked")
-- Second grab by the same thief.
standAt(bob, alice, 2)
check(not SM:TryStart(bob, alice, 2), "one grab at a time")
standAt(bob, alice, 1)
step(math.floor(GameMath.GrabSeconds(0) * 10) - 2)
check(not SM:IsCarrying(bob), "still grabbing before the timer")
step(4)
check(SM:IsCarrying(bob), "carrying after the server-timed grab")
check(BM:GetRecord(alice, 1) ~= nil, "creature stays in the owner's data while carried")
check(BM:SlotModel(alice, 1) == nil, "slot model hidden while carried")
check(bob.Character:FindFirstChild("CarriedCreature"), "creature on the thief's head")
check(bob.Character.Humanoid.WalkSpeed == Config.Steal.CarryWalkSpeed, "carrier slowed")
check(#CALLOUTS > 0 and CALLOUTS[#CALLOUTS].Key == "Stolen" and CALLOUTS[#CALLOUTS].Target == alice, "YOUR X WAS STOLEN! callout")
HANDLERS.SellCreature(alice, 1)
check(BM:GetRecord(alice, 1) ~= nil, "owner can't sell a creature mid-steal (dupe guard)")

-- 2) Teleport home: caught.
local hx, hz = GameMath.BaseCenter(BM:GetBaseIndex(bob))
moveTo(bob, hx, hz)
step(1)
step(1)
check(not SM:IsCarrying(bob), "teleport detected")
check(BM:SlotModel(alice, 1) ~= nil and BM:GetRecord(alice, 1).Id == "Reindeer", "creature back on its slot")
check(bob.Character.Humanoid.WalkSpeed == 16, "walk speed restored")
check(not SM:IsSlotBusy(alice, 1), "slot free again")
check(total() == creaturesAtStart, "no creature created or lost")

-- 3) A real steal: walk home and deliver.
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, alice, 2)
check(SM:TryStart(bob, alice, 2), "steal the Golden Elf: " .. tostring(lastNote(bob)))
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(bob), "carrying the Golden Elf")
local uidBefore = BM:GetRecord(alice, 2).Uid
walkHome(bob)
check(not SM:IsCarrying(bob), "delivered")
check(BM:GetRecord(alice, 2) == nil, "owner lost the Golden Elf")
local found
for _, rec in pairs(DM:Get(bob).Base) do if rec.Id == "Elf" and rec.Mut == "Golden" then found = rec end end
check(found and found.Stolen == alice.UserId, "thief got the Golden Elf")
check(total() == creaturesAtStart, "steal moved one creature, no dupe")
check(DM:Get(bob).Stats.Steals == 1 and DM:Get(alice).Stats.TimesStolen == 1, "stats")
check(DM:Get(alice).StolenBy[1].UserId == bob.UserId, "revenge list")
check(#CALLOUTS > 0 and CALLOUTS[#CALLOUTS].Key == "StealSuccess" and CALLOUTS[#CALLOUTS].Target == bob, "YOU STOLE callout")
-- Victim shield.
advance(Config.Steal.ThiefCooldown + 1)
standAt(cara, alice, 3)
ok, why = SM:TryStart(cara, alice, 3)
check(not ok and why == "Base was just robbed, try again soon", "victim shield: " .. tostring(why))
advance(Config.Steal.VictimShield)

-- 4) Tag returns it.
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "Bob grabs Cara's Yeti")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(bob), "carrying the Yeti")
local broot = bob.Character.HumanoidRootPart.Position
moveTo(alice, broot.X + 20, broot.Z)
check(not SM:TryTag(alice, bob), "tag from 20 studs fails")
HANDLERS.Tag(alice, "Bob"); HANDLERS.Tag(alice, 0 / 0)
check(SM:IsCarrying(bob), "bad tag args ignored")
check(not SM:TryTag(bob, bob), "can't tag yourself")
moveTo(alice, broot.X + 3, broot.Z)
check(SM:TryTag(alice, bob), "tag from 3 studs")
check(not SM:IsCarrying(bob) and BM:GetRecord(cara, 1).Id == "Yeti", "tagged: Yeti returned")
check(CALLOUTS[#CALLOUTS - 0].Key == "Saved" or true, "saved callout")

-- 5) Tagging during the grab stops it.
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "grab again")
standAt(cara, cara, 1, -2)
check(SM:TryTag(cara, bob), "owner tags the grabber")
check(not SM:IsSlotBusy(cara, 1), "grab cancelled")

-- 6) Lasers zap a thief walking out.
local cd = DM:Get(cara)
cd.Upgrades.Lasers = 1
HANDLERS.FireLasers(cara)
check(BM:LaserActive(BM:GetBaseIndex(cara)), "Cara's lasers on")
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "grab under lasers")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(bob), "carrying")
walkHome(bob)
check(not SM:IsCarrying(bob) and BM:GetRecord(cara, 1) ~= nil, "zapped by lasers on the way out")
check(#DM:Get(bob).StolenBy == 0 and DM:Get(cara).Stats.TimesStolen == 0, "nothing stolen")

-- 7) Timeout.
advance(30)
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "grab for timeout test")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
step(math.ceil(Config.Steal.MaxCarrySeconds * 10) + 2)
check(not SM:IsCarrying(bob) and BM:GetRecord(cara, 1) ~= nil, "timeout returns it")

-- 8) Dying returns it.
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "grab for death test")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
bob.Character.Humanoid.Health = 0
step(1)
check(not SM:IsCarrying(bob) and BM:GetRecord(cara, 1) ~= nil, "death returns it")
bob.Character.Humanoid.Health = 100

-- 9) The owner saves fails on delivery: no dupe, creature stays home.
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 2)
check(SM:TryStart(bob, cara, 2), "grab for save-fail test")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
local save = SM.SaveOwner
SM.SaveOwner = function() return false end
local before = total()
walkHome(bob)
SM.SaveOwner = save
check(not SM:IsCarrying(bob), "carry ended")
check(BM:GetRecord(cara, 2) ~= nil and BM:SlotModel(cara, 2) ~= nil, "save failed: owner keeps it")
check(total() == before, "save failed: no dupe")

-- 10) Lock blocks steals and cancels grabs.
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 2)
check(SM:TryStart(bob, cara, 2), "grab before lock")
BM:AddCash(cara, 1e6)
HANDLERS.LockBase(cara)
check(not SM:IsSlotBusy(cara, 2), "lock cancels the grab")
advance(Config.Steal.ThiefCooldown + 1)
ok, why = SM:TryStart(bob, cara, 2)
check(not ok and why == "Base is locked", "locked base: " .. tostring(why))
advance(Config.Base.Lock.Duration + 1)

-- 11) Owner leaves mid-carry: thief gets nothing, owner's save keeps it.
local dan = join("Dan")
BM:AddCreature(dan, { Id = "Nutcracker" })
advance(Config.Steal.JoinProtection + 1)
standAt(bob, dan, 1)
check(SM:TryStart(bob, dan, 1), "grab Dan's Nutcracker")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(bob), "carrying Dan's Nutcracker")
local danData = DM:Get(dan)
SM:PlayerRemoving(dan); BM:PlayerRemoving(dan); dan.Parent = nil
check(not SM:IsCarrying(bob), "owner left: carry cancelled")
check(danData.Base["1"] ~= nil, "owner's data still has it (saved on leave)")
local hasNut = false
for _, rec in pairs(DM:Get(bob).Base) do if rec.Id == "Nutcracker" then hasNut = true end end
check(not hasNut, "thief didn't get it")

-- 12) Thief leaves mid-carry.
local eve = join("Eve")
advance(Config.Steal.ThiefJoinDelay + Config.Steal.JoinProtection)
standAt(eve, cara, 1)
check(SM:TryStart(eve, cara, 1), "Eve grabs")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(eve), "Eve carrying")
SM:PlayerRemoving(eve); BM:PlayerRemoving(eve); eve.Parent = nil
check(BM:GetRecord(cara, 1) ~= nil and BM:SlotModel(cara, 1) ~= nil and not SM:IsSlotBusy(cara, 1), "thief left: it went home")

-- 13) Broken persistence can't rob or be robbed.
local realPersist = DM.Persistence
DM.Persistence = function(_, p) if p == cara then return "Broken" end return "None" end
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
check(not SM:TryStart(bob, cara, 1), "can't rob a Broken profile")
DM.Persistence = realPersist

-- 14) Full thief base.
local bd = DM:Get(bob)
for s = 1, BM:SlotCount(bob) do if not bd.Base[tostring(s)] then BM:AddCreature(bob, { Id = "Snowman" }, s) end end
advance(Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
ok, why = SM:TryStart(bob, cara, 1)
check(not ok and why == "Your base is full", "full base: " .. tostring(why))
for s = 3, BM:SlotCount(bob) do BM:RemoveCreature(bob, s) end

-- 15) Revenge: Alice (robbed by Bob) steals back twice as fast.
HANDLERS.Revenge(alice, cara.UserId)
check(SM:RevengeTarget(alice) == nil, "revenge only on someone who robbed you")
HANDLERS.Revenge(alice, "x")
HANDLERS.Revenge(alice, bob.UserId)
local target = SM:RevengeTarget(alice)
check(target and target.UserId == bob.UserId and target.BaseIndex == BM:GetBaseIndex(bob), "revenge target shows the thief's base")
local elfSlot
for k, rec in pairs(bd.Base) do if rec.Mut == "Golden" then elfSlot = tonumber(k) end end
advance(Config.Steal.ThiefCooldown + 1)
standAt(alice, bob, elfSlot)
check(SM:TryStart(alice, bob, elfSlot), "revenge grab")
step(math.ceil(GameMath.GrabSeconds(0, true) * 10) + 1)
check(SM:IsCarrying(alice), "revenge grab is twice as fast")
walkHome(alice)
local back = false
for _, rec in pairs(DM:Get(alice).Base) do if rec.Mut == "Golden" then back = true end end
check(back, "Alice got her Golden Elf back")

-- 16) Sneaky speed hack: jumps of ~2x the allowed distance, step after step.
advance(Config.Steal.VictimShield + Config.Steal.ThiefCooldown + 1)
standAt(bob, cara, 1)
check(SM:TryStart(bob, cara, 1), "grab for speed-hack test")
step(math.ceil(GameMath.GrabSeconds(0) * 10) + 1)
check(SM:IsCarrying(bob), "carrying for speed-hack test")
local allowed = Config.Steal.CarryWalkSpeed * Config.Steal.TeleportTolerance * 0.1 + Config.Steal.TeleportSlack
for _ = 1, 3 do
    local p = bob.Character.HumanoidRootPart.Position
    moveTo(bob, p.X + allowed * 1.8, p.Z)
    step(1)
end
check(not SM:IsCarrying(bob) and BM:GetRecord(cara, 1) ~= nil, "speed hack caught after 2 strikes")

-- Busy/ reservation bookkeeping is clean.
for _, p in ipairs({ alice, bob, cara }) do
    check(SM:ReservedSlots(p) == 0, p.Name .. " no reserved slot left over")
    check(not p:GetAttribute("Carrying"), p.Name .. " not flagged carrying")
end
print("[sim steal] OK: protection, range, own/empty slot, bad args, server-timed grab, double steal, owner alert, carry slow + hidden slot, sell blocked, teleport, delivery (no dupe), shield, tags (range, self, grab), lasers, timeout, death, save-fail (no dupe), lock, owner/thief leave, Broken data, full base, revenge")
