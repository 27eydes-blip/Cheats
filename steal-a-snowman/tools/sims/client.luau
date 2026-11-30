-- run_sim.py client: start every client module on the mock and drive the
-- UI: profile updates, every panel, steal alerts, callouts, effects,
-- context button (buy / steal / tag / lock), settings toggles.
local function check(cond, msg) assert(cond, msg) end
local Config = Config_
local GameMath = req({ Name = "GameMath" })
local Remotes = req({ Name = "Remotes" })
local Players = game:GetService("Players")
Remotes.Setup()
local me = Instance.new("Player"); me.Name = "Me"; me.DisplayName = "Me"; me.UserId = 77
local pg = Instance.new("PlayerGui"); pg.Name = "PlayerGui"; pg.Parent = me
local char = Instance.new("Model"); local root = Instance.new("Part"); root.Name = "HumanoidRootPart"; root.Parent = char
char.PrimaryPart = root; me.Character = char; char.Parent = workspace
me.Parent = Players
Players.LocalPlayer = me
local cam = Instance.new("Camera"); cam.CFrame = CFrame.new(0, 20, 20); cam.FieldOfView = 70
workspace.CurrentCamera = cam
-- A tiny map: belt creature, my base 1, someone else's base 2 with a creature.
local map = Instance.new("Model"); map.Name = "Map"; map.Parent = workspace
local belt = Instance.new("Folder"); belt.Name = "BeltCreatures"; belt.Parent = map
local bc = Instance.new("Model"); local bcr = Instance.new("Part"); bcr.CFrame = CFrame.new(0, 1, 0); bcr.Parent = bc; bc.PrimaryPart = bcr
bc:SetAttribute("BeltUid", 5); bc:SetAttribute("Price", 25); bc.Parent = belt
local bases = Instance.new("Folder"); bases.Name = "Bases"; bases.Parent = map
for i = 1, 2 do
    local b = Instance.new("Model"); b.Name = "Base" .. i; b.Parent = bases
    b:SetAttribute("OwnerId", i == 1 and 77 or 88)
    local cr = Instance.new("Folder"); cr.Name = "Creatures"; cr.Parent = b
    local pots = Instance.new("Folder"); pots.Name = "Pots"; pots.Parent = b
    local pot = Instance.new("Part"); pot.Name = "Pot1"; pot:SetAttribute("Pot", 1); pot.Parent = pots
    if i == 1 then pot:SetAttribute("Egg", "SnowEgg"); pot:SetAttribute("HatchAt", os.time() + 30) end
    local m = Instance.new("Model"); m.Name = "Slot1"; m:SetAttribute("Slot", 1)
    local mr = Instance.new("Part"); local x, z = GameMath.SlotWorld(i, 1); mr.CFrame = CFrame.new(x, 1, z); mr.Parent = m; m.PrimaryPart = mr
    local prompt = Instance.new("ProximityPrompt"); prompt.Name = "StealPrompt"; prompt.Enabled = true; prompt.Parent = mr
    m.Parent = cr
end
me:SetAttribute("BaseIndex", 1)
local other = Instance.new("Player"); other.Name = "Thief"; other.DisplayName = "Thief"; other.UserId = 88
local oc = Instance.new("Model"); local orr = Instance.new("Part"); orr.Name = "HumanoidRootPart"; orr.CFrame = CFrame.new(100, 3, 100); orr.Parent = oc
oc.PrimaryPart = orr; other.Character = oc; oc.Parent = workspace; other.Parent = Players

-- Start like ClientMain (loops are not run: task.spawn is a no-op here).
local realSpawn = task.spawn
task.spawn = function() end
local client = { Player = me }
for _, name in ipairs({ "State", "GraphicsSettings", "Audio", "HUD", "Panels", "StealFX", "WorldFX", "DebugOverlay" }) do
    client[name] = req({ Name = name })
end
client.State.Start()
for _, name in ipairs({ "GraphicsSettings", "Audio", "HUD", "Panels", "StealFX", "WorldFX", "DebugOverlay" }) do
    client[name]:Start(client)
end
task.spawn = function(fn, ...) return fn(...) end
check(pg:FindFirstChild("SAS_HUD") and pg:FindFirstChild("SAS_FX"), "HUD + FX guis created")

-- Profile arrives.
local now = os.time()
local profile = {
    ServerNow = now, Cash = 1234, Income = 12.5, RawIncome = 12.5, BaseIndex = 1, Slots = 9,
    Base = { ["1"] = { Id = "Snowman", Uid = 1 }, ["2"] = { Id = "Elf", Mut = "Golden", Uid = 2 } },
    Upgrades = { Slots = 1, Vault = 1, Lasers = 1 },
    Costs = { Slot = 950, Vault = 12000, Lasers = 25000, Lock = 250 },
    LockedUntil = 0, LockCooldownUntil = 0, RobuxLockReadyAt = 0, LaserReadyIn = 0,
    Eggs = { SnowEgg = 2, AuroraEgg = 1 },
    Nursery = { ["1"] = { Egg = "SnowEgg", PlantedAt = now - 10, HatchAt = now + 50 }, ["2"] = { Egg = "FrostEgg", PlantedAt = now - 999, HatchAt = now - 1 } },
    Pots = 3, Shop = { Window = 5, Left = 120, Items = { SnowEgg = { Stock = 4, Left = 2, Price = 200, Name = "Snow Egg" }, FrostEgg = { Stock = 0, Left = 0, Price = 2500, Name = "Frost Egg" } } },
    ShopWindow = 5, StolenBy = { { UserId = 88, Name = "Thief", Creature = "Reindeer", Mut = "Candy", At = now - 60 } },
    Snowflakes = 75, Owned = { Gingerbread = true }, Skin = "Classic", Settings = { Graphics = "Low", Music = false, Sfx = true, ChaseCam = true },
    Stats = { Steals = 1, TimesStolen = 1, Saves = 0, Hatched = 2, NightsSurvived = 1 }, TutorialDone = false,
    Revenge = { UserId = 88, Name = "Thief", BaseIndex = 2, Until = now + 100 }, Persistence = "None",
}
Remotes.Event("Profile").OnClientEvent:Fire(profile)
check(client.State.Profile == profile, "profile stored")
check(client.GraphicsSettings.Choice == "Low" and client.GraphicsSettings.Music == false, "saved settings loaded")
Remotes.Event("Leaderboard").OnClientEvent:Fire({ { UserId = 88, Name = "Thief", Income = 999 } })

-- Every panel builds (and re-builds) without errors.
local panel = pg.SAS_HUD.Panel
local function rows()
    local list = panel:FindFirstChildOfClass("ScrollingFrame")
    local n = 0
    for _, c in ipairs(list:GetChildren()) do if c.ClassName == "Frame" then n += 1 end end
    return n
end
local minRows = { Shop = 6, Nursery = 3, Base = 8, Revenge = 3, Board = 1, Store = 6, Settings = 7 }
for _, name in ipairs({ "Shop", "Nursery", "Base", "Revenge", "Board", "Store", "Settings" }) do
    client.Panels.Open(name)
    client.Panels.Refresh()
    check(panel.Visible and rows() >= minRows[name], name .. " panel has " .. rows() .. " rows")
end
client.Panels.Close()

-- Settings toggles save.
MockSent = {}
client.GraphicsSettings:SetQuality("High")
client.GraphicsSettings:SetToggle("ChaseCam", false)
local saved = false
for _, s in ipairs(MockSent) do if s.Remote == "SaveSettings" then saved = true end end
check(saved, "settings saved to the server")
client.GraphicsSettings:SetToggle("ChaseCam", true)

-- Context button: belt -> BUY.
root.CFrame = CFrame.new(2, 3, 2)
client.HUD.Tick()
check(client.HUD.Context() and client.HUD.Context().Kind == "Buy" and client.HUD.Context().Uid == 5, "BUY near the belt")
-- Someone else's base -> STEAL.
local x2, z2 = GameMath.SlotWorld(2, 1)
root.CFrame = CFrame.new(x2 + 2, 3, z2)
client.HUD.Tick()
check(client.HUD.Context() and client.HUD.Context().Kind == "Steal" and client.HUD.Context().OwnerId == 88, "STEAL in another base")
-- A carrier next to me -> TAG.
other:SetAttribute("Carrying", true)
orr.CFrame = CFrame.new(x2 + 4, 3, z2)
client.HUD.Tick()
check(client.HUD.Context().Kind == "Tag" and client.HUD.Context().UserId == 88, "TAG a nearby carrier")
other:SetAttribute("Carrying", nil)
-- Home -> LOCK.
local x1, z1 = GameMath.BaseCenter(1)
root.CFrame = CFrame.new(x1, 3, z1 + 10)
client.HUD.Tick()
check(client.HUD.Context().Kind == "Lock", "LOCK at home")

-- Steal alerts + callouts + effects (owner + thief sides).
local alerts = {
    { Kind = "Grab", ThiefId = 88, ThiefName = "Thief", Creature = "Snowman", Duration = 3 },
    { Kind = "Carry", ThiefId = 88, ThiefName = "Thief", Creature = "Snowman", MaxSeconds = 45 },
    { Kind = "Saved", ThiefId = 88, Creature = "Snowman" },
    { Kind = "Stolen", ThiefId = 88, ThiefName = "Thief", Creature = "Snowman" },
    { Kind = "GrabStart", Duration = 3 },
    { Kind = "GrabCancel", Text = "You moved away" },
    { Kind = "Carrying", MaxSeconds = 45, Creature = "Yeti" },
    { Kind = "Hunted" },
    { Kind = "Delivered", Creature = "Yeti" },
    { Kind = "Returned", Reason = "Tagged", Text = "Bob tagged you!" },
    { Kind = "Feed", Text = "Thief STOLE Me's Snowman!", Big = true },
    "garbage", { Kind = 5 },
}
for _, a in ipairs(alerts) do Remotes.Event("StealAlert").OnClientEvent:Fire(a) end
Remotes.Event("Callout").OnClientEvent:Fire({ Key = "Stolen", Text = "YOUR SNOWMAN WAS STOLEN!", Color = Color3.new(1, 0, 0), Sound = "Siren", ThiefId = 88, Chase = true })
Remotes.Event("Callout").OnClientEvent:Fire({ Key = "Mutation", Text = "GOLDEN REINDEER!", By = "Thief" })
Remotes.Event("Callout").OnClientEvent:Fire("bad")
Remotes.Event("Effect").OnClientEvent:Fire("OfflinePayout", { Cash = 5000, Seconds = 7200 })
Remotes.Event("Effect").OnClientEvent:Fire("Hatch", { Creature = "IceFairy", Mut = "Glitter" })
Remotes.Event("Notify").OnClientEvent:Fire({ Text = "Hello", Kind = "success", Sound = "Purchase" })
Remotes.Event("Notify").OnClientEvent:Fire(42)
check(cam.CameraType ~= Enum.CameraType.Scriptable, "chase camera handed the camera back")

-- Night + restock attributes drive the banner; pots show timers; own prompts hidden.
local gs = Remotes.GameState()
gs:SetAttribute("Phase", "Night"); gs:SetAttribute("PhaseLeft", 42); gs:SetAttribute("ShopLeft", 75)
client.HUD.Tick()
for t = 1, 10 do client.WorldFX.Tick(t) end
client.StealFX.HideOwnPrompts()
check(map.Bases.Base1.Creatures.Slot1.PrimaryPart.StealPrompt.Enabled == false, "own steal prompts hidden")
check(map.Bases.Base2.Creatures.Slot1.PrimaryPart.StealPrompt.Enabled == true, "other prompts stay")
local _ = realSpawn
print("[sim client] OK: every client module starts, profile + settings load, 7 panels build, settings save, context button BUY/STEAL/TAG/LOCK, 11 steal alerts + bad payloads, callouts, chase cam returns the camera, offline popup, hatch, night banner, pot timers, own prompts hidden")
