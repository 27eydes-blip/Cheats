# 🎄 Santa's Workshop Wars

![Map preview](docs/screenshots/preview-overview.png)

*Preview render of the parts MapBuilder generates (three.js, not Roblox Studio). More views are in `docs/screenshots/`, and `tools/render_preview/` explains how they're made.*

A Christmas tycoon + king-of-the-hill army battle for Roblox, written in Luau.

Every player owns a toy-factory plot on a snowy wheel-shaped map. Machines make
**Candy Cash**; Candy Cash buys more machines, upgrades and an army (Naughty Elves,
Snowman Brutes, Gingerbread Archers, Reindeer Riders, Krampus). Units march by
themselves to the **Frozen Star Plaza** in the middle. Whoever has the most living
units in the plaza earns 1 point per second. Most points after 10 minutes wins.

**You don't have to build anything first.** On startup `MapBuilder` generates
the whole Christmas Wonderland from parts: the map, plaza, tree, 8 plots,
machines, buttons, paths, lights and decorations. Units, cosmetics, UI and
effects are also built in code. You can swap any piece for your own model later
(see [Models to build by hand](#3-models-and-parts-to-build-by-hand)).

---

## 1. Step-by-step setup in Roblox Studio

### A. Create the place
1. Open Roblox Studio → **New** → **Baseplate**.
2. In **Explorer**, delete `Workspace > Baseplate` (the map has its own ground).
   Delete the default `SpawnLocation` too (the map makes `LobbySpawn`).
3. **File → Publish to Roblox** (DataStores and Game Passes need a published place).

### B. Game settings (Home → Game Settings)
| Setting | Value |
|---|---|
| Security → **Enable Studio Access to API Services** | **ON** (saving works in Studio) |
| Avatar → Avatar type | R15 (R6 also works) |
| Places → Max players | **8** (one per plot) |

### C. Properties to set by hand (scripts can't change these)
| Object | Property | Value |
|---|---|---|
| `Lighting` | `Technology` | **Future** (best glow). Use ShadowMap if phones struggle. |
| `Workspace` | `StreamingEnabled` | **false** (client effects need the whole map loaded) |
| `Workspace` | `SignalBehavior` | Default is fine |

### D. Add the scripts
Choose **one** method:

**Option 1 – Rojo (fastest).** Install [Rokit](https://github.com/rojo-rbx/rokit), run
`rokit install` inside `santas-workshop-wars/` (installs the pinned Rojo, StyLua and Selene
from `rokit.toml`), then `rojo serve`, and click **Connect** in the Rojo Studio plugin.
`default.project.json` maps every file to the right place. You can also build a place file
with `rojo build -o SantasWorkshopWars.rbxlx`.

**Option 2 – Copy and paste by hand.** Create each object in the table below
with the **exact name and type**, then paste in the contents of the matching file.
- **Script** = server script. **LocalScript** = client script. **ModuleScript** = module.
- File names end in `.server.luau` (Script), `.client.luau` (LocalScript) or
  `.luau` (ModuleScript). The object name in Studio is the file name without the extension(s).

| Studio location | Type | Name | File |
|---|---|---|---|
| ReplicatedFirst | LocalScript | `LoadingScreen` | `src/ReplicatedFirst/LoadingScreen.client.luau` |
| ReplicatedStorage | **Folder** | `Shared` | – |
| ReplicatedStorage › Shared | ModuleScript | `Config` | `src/ReplicatedStorage/Shared/Config.luau` |
| ReplicatedStorage › Shared | ModuleScript | `Remotes` | `src/ReplicatedStorage/Shared/Remotes.luau` |
| ReplicatedStorage › Shared | ModuleScript | `Util` | `src/ReplicatedStorage/Shared/Util.luau` |
| ReplicatedStorage › Shared | ModuleScript | `Theme` | `src/ReplicatedStorage/Shared/Theme.luau` |
| ReplicatedStorage › Shared | ModuleScript | `GameMath` | `src/ReplicatedStorage/Shared/GameMath.luau` |
| ServerScriptService | Script | `Main` | `src/ServerScriptService/Main.server.luau` |
| ServerScriptService | **Folder** | `Server` | – |
| ServerScriptService › Server | ModuleScript | `MapBuilder` | `src/ServerScriptService/Server/MapBuilder.luau` |
| ServerScriptService › Server | ModuleScript | `DataManager` | `…/Server/DataManager.luau` |
| ServerScriptService › Server | ModuleScript | `PlotManager` | `…/Server/PlotManager.luau` |
| ServerScriptService › Server | ModuleScript | `TycoonManager` | `…/Server/TycoonManager.luau` |
| ServerScriptService › Server | ModuleScript | `UnitFactory` | `…/Server/UnitFactory.luau` |
| ServerScriptService › Server | ModuleScript | `UnitManager` | `…/Server/UnitManager.luau` |
| ServerScriptService › Server | ModuleScript | `UnitAI` | `…/Server/UnitAI.luau` |
| ServerScriptService › Server | ModuleScript | `CaptureZone` | `…/Server/CaptureZone.luau` |
| ServerScriptService › Server | ModuleScript | `RoundManager` | `…/Server/RoundManager.luau` |
| ServerScriptService › Server | ModuleScript | `AtmosphereManager` | `…/Server/AtmosphereManager.luau` |
| ServerScriptService › Server | ModuleScript | `WorldEvents` | `…/Server/WorldEvents.luau` |
| ServerScriptService › Server | ModuleScript | `ShopManager` | `…/Server/ShopManager.luau` |
| ServerScriptService › Server | ModuleScript | `CharacterDecor` | `…/Server/CharacterDecor.luau` |
| ServerScriptService › Server | ModuleScript | `RateLimiter` | `…/Server/RateLimiter.luau` |
| ServerScriptService › Server | ModuleScript | `RemoteGuard` | `…/Server/RemoteGuard.luau` |
| ServerScriptService › Server | ModuleScript | `QuestManager` | `…/Server/QuestManager.luau` |
| ServerScriptService › Server | ModuleScript | `EventManager` | `…/Server/EventManager.luau` |
| ServerScriptService › Server | ModuleScript | `MonetizationManager` | `…/Server/MonetizationManager.luau` |
| ServerScriptService › Server | ModuleScript | `SocialManager` | `…/Server/SocialManager.luau` |
| ServerScriptService | **Folder** | `Tests` | – |
| ServerScriptService › Tests | ModuleScript | `TestHarness` | `src/ServerScriptService/Tests/TestHarness.luau` |
| StarterPlayer › StarterPlayerScripts | LocalScript | `ClientMain` | `src/StarterPlayer/StarterPlayerScripts/ClientMain.client.luau` |
| StarterPlayer › StarterPlayerScripts | **Folder** | `Client` | – |
| StarterPlayerScripts › Client | ModuleScript | `GraphicsSettings` | `…/Client/GraphicsSettings.luau` |
| StarterPlayerScripts › Client | ModuleScript | `MusicController` | `…/Client/MusicController.luau` |
| StarterPlayerScripts › Client | ModuleScript | `UIController` | `…/Client/UIController.luau` |
| StarterPlayerScripts › Client | ModuleScript | `ShopUI` | `…/Client/ShopUI.luau` |
| StarterPlayerScripts › Client | ModuleScript | `SettingsUI` | `…/Client/SettingsUI.luau` |
| StarterPlayerScripts › Client | ModuleScript | `AtmosphereClient` | `…/Client/AtmosphereClient.luau` |
| StarterPlayerScripts › Client | ModuleScript | `EffectsClient` | `…/Client/EffectsClient.luau` |
| StarterPlayerScripts › Client | ModuleScript | `CameraFX` | `…/Client/CameraFX.luau` |
| StarterPlayerScripts › Client | ModuleScript | `TutorialController` | `…/Client/TutorialController.luau` |
| StarterPlayerScripts › Client | ModuleScript | `ResultsUI` | `…/Client/ResultsUI.luau` |
| StarterPlayerScripts › Client | ModuleScript | `SpectateController` | `…/Client/SpectateController.luau` |
| StarterPlayerScripts › Client | ModuleScript | `SocialClient` | `…/Client/SocialClient.luau` |

You **don't** create RemoteEvents, GUIs, leaderstats or the map by hand. The scripts make them:
`ReplicatedStorage.Remotes`, `ReplicatedStorage.GameState`, `Workspace.Map`,
`Workspace.Units`, `ServerStorage.TycoonStorage` and the ScreenGuis.

### E. Add sounds (optional, but it's half the magic)
Every sound in `Config.Sounds` starts as `rbxassetid://0`, which means silent. In
**Toolbox → Audio** (the Creator Store), search for free tracks, right-click → *Copy Asset ID*,
and paste the IDs into `Config.Sounds`:

| Key | What to look for |
|---|---|
| `MusicCalm` | cozy / magical Christmas loop (music box, celesta, "jingle") |
| `MusicBattle` | faster, more intense festive loop |
| `Wind` | soft winter wind loop |
| `Fireplace` | crackling fire loop |
| `SleighBells` | sleigh bells (unit spawns, Santa's sleigh) |
| `PurchaseDing` · `CashCollect` · `GiftPop` · `Click` | happy ding / coin / pop / UI click |
| `CaptureChime` · `Victory` · `Fireworks` · `Error` | chime / fanfare / fireworks / soft "nope" |

Only use audio you are allowed to use (Roblox-uploaded or your own uploads).

### F. Press Play
Press **Play** (F5). You spawn in the plaza and a glowing path of lights leads
to your workshop. After the 30 s intermission the round starts and the buy
buttons appear. The Output window prints
`[MapBuilder] Built the Christmas Wonderland: N parts…` and
`🎄 [Main] Santa's Workshop Wars server ready.`

For multiplayer testing use **Test → Clients and Servers → 2–4 players → Start**.

---

## 2. How the scripts fit together

```
Server (ServerScriptService)                 Client (StarterPlayerScripts)
Main ──Init/Start──▶ MapBuilder              ClientMain ─▶ GraphicsSettings
                    AtmosphereManager                     MusicController
                    DataManager    (DataStore)            UIController  (HUD, toasts, banners)
                    CaptureZone    (king of the hill)     ShopUI        (Barracks/Upgrades/Shop/Daily)
                    PlotManager    (plots + routes)       SettingsUI    (graphics/music/sfx)
                    TycoonManager  (cash, machines)       AtmosphereClient (snow, aurora, twinkle)
                    UnitManager ─▶ UnitFactory, UnitAI    EffectsClient (confetti, sleigh, fireworks)
                    RoundManager   (game loop)
                    WorldEvents    (sleigh gifts, blizzard)
                    CharacterDecor (Santa hats etc.)
                    ShopManager    (daily gift, cosmetics, Robux)
Shared (ReplicatedStorage.Shared): Config · Remotes · Util · Theme
```

**Server authority.** Cash, purchases, units, damage, points, rewards and saves
happen only on the server:
- Clients send *requests* (`BuyUnit`, `BuyUpgrade`, `ClaimDaily`, `EquipCosmetic`, …).
  Each request is type-checked, rate-limited (`RateLimiter`) and checked against
  the server's own state (round playing, plot owned, unlock owned, enough cash).
- Machine buttons and the collector are `Touched` pads checked on the server
  (only the plot owner's living character counts).
- Units are owned by the server (`SetNetworkOwner(nil)`), so exploiters can't move them.
- Clients only *read* state through attributes (`Cash`, `UnitSlots`, `Item_<id>`,
  `GameState.State`…) and the `ZoneUpdate` / `Effect` remotes.

**Performance.** One AI loop for every unit (5 Hz, no script per unit), one route
computed with PathfindingService per plot, a per-player and server-wide unit cap
(`Config.Units.GlobalCap = 90`), unit parts with no collision and no mass, hit effects
batched into one remote per tick, and all decorative animation (twinkle, aurora,
lanterns, snow) done locally on the client and scaled by the graphics setting.

---

## 3. Models and parts to build by hand

Nothing here is **required**: everything is generated. Build these when you want
better art. The names must match exactly.

### 3a. Swap single models (keep the generated map)
Create a **Folder `Models` in ServerStorage** and drop Models into it. The pivot of
each model should be the **center of its base on the ground, facing −Z** (the front
faces the plaza).

| Path | Used for | Notes |
|---|---|---|
| `ServerStorage.Models.CenterTree` … `FrostedTree` | the trees | see [Trees](#trees) below |
| `ServerStorage.Models.Snowman` | snowman statues | |
| `ServerStorage.Models.GingerbreadHouse` | 8 houses around the plaza | ~12×10 stud footprint |
| `ServerStorage.Models.ReindeerStatue` | reindeer statues + the stable reindeer | |
| `ServerStorage.Models.PresentPile` | present piles | |
| `ServerStorage.Models.CandyCane` | big candy canes | the hook should point along −Z |
| `ServerStorage.Models.Items.<ItemId>` | tycoon machines | `Conveyor`, `ToyMaker`, `UpgradeStation`, `PresentWrapper`, `CookieOven`, `ReindeerStable`, `NaughtyListVault` |
| `ServerStorage.Models.Units.<UnitId>` | units | `NaughtyElf`, `SnowmanBrute`, `NutcrackerSoldier`, `GingerbreadArcher`, `IceWitch`, `ReindeerRider`, `Krampus` |
| `ServerStorage.Models.Units.Krampus_Frost` | premium Frost Krampus skin | Same rules as units; used for owners of the FrostKrampus pass |
| `ServerStorage.Models.Units.NutcrackerSoldier_RoyalGuard` | golden Royal Guard Nutcracker (cosmetic, 5 wins) | Same rules as units; used when the player equips the skin |
| `ServerStorage.Models.Cosmetics.<CosmeticId>` | **Accessory** objects | `SantaHat`, `ElfHat`, `Antlers`, `StarHat`, `FrostCrown`, `PeppermintHat`, `ElfEars`, `Scarf`, `CandyScarf`, `GoldScarf`, `ElfShoes` (trails are built in code) |
| `ReplicatedStorage.Models.Sleigh` | Santa's sleigh (client side) | PrimaryPart set, front faces −Z, all parts Anchored |

**Machine rules (`Items.<ItemId>`):**
- `Conveyor` needs a part named **`Belt`** with two Attachments, **`BeltStart`** and **`BeltEnd`**. Presents ride between them.
- `UpgradeStation` needs a **ProximityPrompt named `UpgradePrompt`**.
- Parts tagged `Spinner` (attributes `SpinSpeed`, `SpinAxis` = "X" or "Y") spin. Parts tagged `FloatingLantern` bob.

**Unit rules (`Units.<UnitId>`):**
- A Model with a **Humanoid** and **PrimaryPart = `HumanoidRootPart`** (unanchored).
- Every other part: `CanCollide`, `CanTouch` and `CanQuery` off, `Massless` on, welded to the root.
- Parts named **`TeamColor`** are painted the owner's color.
- Feet sit `Humanoid.HipHeight + HumanoidRootPart.Size.Y / 2` below the root's center.
- Style guide: Naughty Elf in dark red and green with glowing red eyes; Snowman Brute
  with a carrot nose, coal eyes and a top hat; Krampus with glowing eyes, horns, chains
  and golden bells (spooky, but still Christmas).
- **Nutcracker Soldier** (generated: 42 parts): black bearskin hat with a gold plume, red coat with gold trim and buttons, white pants, black boots, painted smile and rosy cheeks. For the march and jaw clack, give it **Motor6D** joints named `LegL`, `LegR`, `ArmL`, `ArmR` and `Jaw` (Part0 = root), and set the model attribute `Anim = "Nutcracker"`. The client animates their `Transform`.
- **Ice Witch** (generated: 28 parts): pale blue skin, white and icy-blue robe, crystal crown, long white hair, snowflake staff with a glowing tip.

### Trees

![All tree types](docs/screenshots/tree-lineup.png)

All trees come from `TreeBuilder` (ServerScriptService > Server). They use a chunky, classic Roblox style: four-wedge cone tiers, snow caps and Neon bulbs. Each giant-tree type is built **once** as a template (in `ServerStorage.SWW_TreeTemplates`) and then cloned. Each clone gets a seeded scale (0.8–1.2), rotation and slight tint, so the forest comes out identical on every server (`Config.Trees.Seed`).

| Model name (drop into `ServerStorage.Models`) | Where | Generated version | Close-up |
|---|---|---|---|
| `CenterTree` | the Frozen Star Plaza showpiece | 120 parts: 7 offset/rotated tiers with snow caps, a thick trunk on a snow mound, a warm spiral of 18 bulbs (3 real PointLights), 12 red/gold/blue ornaments, 5 hanging candy canes, 5 presents, a big star (pulsing PointLight, sparkles) and a sparkle volume | [tree-center.png](docs/screenshots/tree-center.png) |
| `TallPine` | groves | 38 parts: 5 tiers, heavy snow | [tree-pine.png](docs/screenshots/tree-pine.png) |
| `RoundSpruce` | groves | 8 parts: fat, short, stacked snowy puffs | [tree-spruce.png](docs/screenshots/tree-spruce.png) |
| `DecoratedTree` (old name `ChristmasTree` still works) | groves + 2 yard trees on every plot | 39 parts: 4 tiers, 6 bulbs, 4 ornaments, a small star (1 PointLight) | [tree-decorated.png](docs/screenshots/tree-decorated.png) |
| `FrostedTree` | groves | 21 parts: bare trunk, 8 branches with frost | [tree-frosted.png](docs/screenshots/tree-frosted.png) |

**Rules for your own trees:**
- Use a Model with its **pivot at the center of the trunk base, on the ground** (WorldPivot or PrimaryPart). Build giant trees at their normal size: clones are scaled with `Model:ScaleTo`.
- Make decoration `Anchored`, with `CanCollide`, `CanQuery` and `CanTouch` off. Only the trunk should collide.
- Optional tags the client understands:
  - `TreeDetail`: ornaments, bulbs and lights. Hidden on Low, and on trees farther than `TreeDetailDistance` (twice as far for the CenterTree).
  - `TreeLOD`: filler tiers hidden on Low.
  - `TreeSway`: top tiers that sway in the wind near players.
  - `TwinkleLight` with attribute `Palette = "Warm"`: warm twinkling bulbs.
  - On the star Model: `TreeStarPulse` (with a PointLight named `StarLight`) and `SpinModel`.
- Parts named `Foliage` get the per-tree tint.

**Placement:** groves of `Config.Trees.GroveSize` trees sit between plots, plus `RingTreesPerPlot` trees behind each plot near the rim. Variety weights are in `Config.Trees.Mix`. A spot is only used when the whole canopy (`TreeBuilder.Radius` × scale) stays clear of the plaza, the plots (with their buy buttons and gates), the paths and other decor. `run_sim.py map` checks this independently against the real generated parts.

**Detail levels (`Config.Graphics`):**

| Preset | Tree detail within | Sway within | Tiers |
|---|---|---|---|
| Low | none (no bulbs, ornaments or tree lights) | off | filler tiers hidden |
| Medium | 220 studs | 100 studs | all |
| High | 450 studs | 160 studs | all |

Sway is one looping Sine tween per top-tier part (±`SwayDegrees`, 1.6°). It starts when a tree comes within range and stops (snapping back) when it leaves, checked every 0.4 s. The center star's light pulses gently.

**Counts (measured by `run_sim.py map`):** 51 grove trees + 16 yard trees + the CenterTree = **2,183 tree parts** and **33 tree PointLights** (16 yard and 13 grove DecoratedTree stars, plus 4 on the CenterTree).

### 3b. A fully hand-built map
If **`Workspace.Map`** (a Folder) exists when the game starts, nothing is generated.
It must contain:

```
Workspace
└─ Map (Folder)
   ├─ FrozenStarPlaza   (Part, cylinder or disc; attribute Radius = zone radius)
   ├─ ZoneRing          (Model; parts recolored to the controller's color)   [optional]
   ├─ LobbySpawn        (SpawnLocation, Neutral = true)
   ├─ GlobalBoard       (Model, optional) › any Part with SurfaceGui › Frame "List" (+ UIListLayout)
   ├─ CenterTree        (Model) attributes Height, BaseRadius, TrunkHeight
   │  └─ TreeStar       (Model or Part; glows the controller's color; tag "SpinModel" to spin)
   └─ Plots (Folder)
      └─ Plot1 … Plot8  (Model, attribute Index = 1…8)
         ├─ Base             (Part, the plot floor)
         ├─ PlayerSpawn      (Part, invisible; where the owner is teleported)
         ├─ Gate (Model)
         │  └─ UnitSpawn     (Part, invisible, just outside the gate; units appear here facing its LookVector)
         ├─ Sign             (Part) › BillboardGui "SignGui" › TextLabel "Title"
         ├─ Collector        (Part)  › BillboardGui "CollectorGui" › TextLabel "Amount"
         ├─ Barracks (Model) › BarracksDoor (Part) › ProximityPrompt "BarracksPrompt"
         ├─ Buttons (Folder) › Button_<ItemId> (Model) › Pad (Part)
         │                       › BillboardGui "ButtonGui" › TextLabel "NameLabel", "CostLabel"
         ├─ Items (Folder)   › <ItemId> (Model) for every item in Config.Tycoon.Items
         └─ any Parts named "PlotColor" (banners/flags painted the owner's color)
```
Decorations are up to you. Use these tags so the client animates them:
`TwinkleLight` (Neon bulbs; attribute `BaseColor`), `FloatingLantern`, `Spinner`,
`SpinModel`, `FireplaceSound` (a Part inside each workshop), `AmbientFX` (particle emitters),
`Detail` (small parts hidden on Low graphics).
Keep the plot paths free of collidable parts so pathfinding can find a route.

### 3c. Roblox items you create on the website
| Item | Where it goes |
|---|---|
| Game Pass "2x Candy Cash" | `Config.Monetization.GamePasses.DoubleCash` |
| Game Pass "2x XP" | `Config.Monetization.GamePasses.DoublePoints` |
| Game Pass "North Pole VIP" | `Config.Monetization.GamePasses.VIP` |
| Game Pass "Frost Krampus" | `Config.Monetization.GamePasses.FrostKrampus` |
| Game Pass "Golden Star Hat" | `Config.Monetization.GamePasses.StarHat` |
| Game Pass "Aurora Trail" | `Config.Monetization.GamePasses.AuroraTrail` |
| Developer Products ×3 "Candy Cash 1k / 3k / 10k" | `Config.Monetization.CashPacks[n].ProductId` |
| Default Roblox emotes | already on R15 avatars (`wave`, `cheer`, `dance`, `laugh`) |

Search `Config.luau` for **`TODO(ID)`** to find all 11 placeholders.

While an ID is `0`, the shop shows the item but tells players it's "coming soon".

---

## 4. Testing checklist

**Automated logic tests**
- [ ] Output shows `[TestHarness] ✅ all N checks passed`. These cover cash math, income, rebirth, capture control, counters and balance, XP, the daily streak, quests, config integrity and remote rate limits.

**Boot**
- [ ] No red errors in Output. You see `[MapBuilder] Built…`, `[PlotManager] 8 plots ready.` and `server ready`.
- [ ] Loading screen shows snow, Santa's message and the candy-cane bar, then fades out.
- [ ] Night sky with a big moon, mist, aurora ribbons, falling snow that follows the camera.

**Joining / plots**
- [ ] You spawn on the plaza and a glowing path + beacon leads to your plot.
- [ ] Your sign says "<Name>'s Workshop" in your plot color, and the flag and gate arch are colored.
- [ ] Santa hat, elf ears and scarf appear on your avatar.
- [ ] A 9th player (set MaxPlayers 9 to test) gets the "Workshop Full" message, not an error.

**Tycoon**
- [ ] During Intermission no buy buttons show and buying via UI says "Not yet!".
- [ ] When the round starts: teleport to your plot, only the **Candy Conveyor** button shows.
- [ ] Buttons unlock in order; price text is green when affordable and red when not.
- [ ] The collector number rises; stepping on it pays out ("Jingle Cash!"), the counter animates.
- [ ] Each purchase: ding + present pops with confetti, the machine appears, the next button shows.
- [ ] Upgrade Station prompt opens Upgrades. Each upgrade levels to 5 and then shows MAX.
- [ ] Touching another player's buttons/collector does nothing.

**Units**
- [ ] Barracks prompt / ⚔ button opens the panel; locked units show the item that unlocks them.
- [ ] Buying queues units; one leaves the gate every 2 s with sleigh bells and sparkles.
- [ ] Army count never goes over capacity; Bigger Barracks raises it.
- [ ] Units walk the path to the plaza, wander inside it, and fight enemy units they meet.
- [ ] Archers fire darts, Riders hit hard on the first hit, Krampus damages groups.
- [ ] Health bars drop; dead units puff into snow.
- [ ] With 4 players spamming units the server stays near the 90-unit cap and doesn't lag badly.

**King of the hill**
- [ ] With only your units in the plaza: "Merry Capture!", chime, the star + ring turn your color, +1 point/s.
- [ ] Equal unit counts → nobody scores; 2 armies inside → "CONTESTED", intense music.
- [ ] Capture bar segments and the Nice List update every second.

**Rounds / data**
- [ ] Timer counts down; at 0 units vanish, everyone gathers at the tree, fireworks + snow burst, winner banner, crown on the winner.
- [ ] Next round: tycoons reset, the winner's stocking bonus is paid out ("Your stocking had…").
- [ ] Rejoin: Level, Wins, cosmetics, settings and daily streak are kept (needs API access ON).
- [ ] Daily Gift: claim once → cooldown timer; badge disappears.

**World events / settings / mobile**
- [ ] Santa's sleigh flies over ~75 s in and drops gifts; touching one pays Candy Cash.
- [ ] Blizzard (3–7 min in): heavy snow + fog, notice, units visibly slower for 30 s.
- [ ] Settings → Low removes aurora/sparkles/most point lights. FPS goes up.
- [ ] Device emulator (Test → Device: iPhone / Android tablet): HUD fits, buttons are tappable and don't overlap the thumbstick or jump button.

**Exploit checks (Studio command bar on the client, or an executor in a private test)**
- [ ] `game.ReplicatedStorage.Remotes.BuyUnit:FireServer("Krampus", 999)` with no Vault → "Locked!" and no units.
- [ ] Firing `BuyUpgrade`, `ClaimDaily` or `EquipCosmetic` with junk (`nil`, tables, huge numbers) → ignored, no errors.
- [ ] Setting your own `Cash` attribute on the client changes only your display, not what you can buy.

---

## 5. Balancing guide

All numbers are in `Config.luau`.

### Current unit stats
| Unit | Cost | Slots | HP | Damage / cooldown | DPS | Spawn time | Strong vs | Weak vs | Unlock |
|---|---|---|---|---|---|---|---|---|---|
| Naughty Elf | 30 | 1 | 55 | 7 / 0.7 s | 10 | 1.0 s | Archer ×1.6, Witch ×1.6 | Krampus, Brute, Nutcracker | – |
| Snowman Brute | 130 | 2 | 340 | 22 / 1.4 s | 15.7 | 2.0 s | Elf ×1.4, Rider ×1.5 | Archer, Witch | Present Wrapper |
| Nutcracker Soldier | 200 | 2 | 430 | 16 / 1.2 s | 13.3 | 2.0 s | Elf ×1.5, Archer ×1.5 (armor: takes ×0.6 from elves, ×0.7 from archers) | Krampus, Witch | Cookie Oven |
| Gingerbread Archer | 160 | 1 | 80 | 13 / 1.2 s, range 22 | 10.8 | 1.6 s | Brute ×1.6, Krampus ×1.6 | Elf, Rider, Nutcracker | Cookie Oven |
| Ice Witch | 190 | 1 | 60 | 14 / 1.8 s, range 28, slows 30% for 2 s | 7.8 | 1.8 s | Brute ×1.7, Nutcracker ×1.7 | Rider, Elf | Reindeer Stable |
| Reindeer Rider | 230 | 2 | 190 | 17 / 1.0 s (×3 first hit) | 17 | 2.0 s | Archer ×1.8, Witch ×1.8 | Brute | Reindeer Stable |
| Krampus | 520 | 3 | 850 | 42 / 1.8 s + 50% splash | 23+ | 3.5 s | Elf ×1.5, Nutcracker ×1.6 | Archer | Naughty List Vault |

**Ice Witch slow** (`Config.Units.Slow`): -30% walk speed for 2 s. It never stacks or refreshes, and a unit is immune for 3 s after a slow ends. Under constant fire a unit is slowed at most 40% of the time. `MaxAmount` (50%) caps it if someone raises `Amount`.

Two trade-offs keep every unit useful:
- **Cash vs slot efficiency.** Elves give the most DPS per Candy Cash; Krampus gives the most HP per army slot.
- **Rock-paper-scissors counters** (`Config.Units.Counters`). Each unit beats one or two others and loses to one or two. The TestHarness asserts this, so a later balance tweak can't break it by accident.

### Economy (per minute, at TickSeconds 1.5 = 40 ticks/min)
| Owned | Income / tick | ≈ Candy Cash / min |
|---|---|---|
| nothing (allowance) | 3 | 120 |
| + Conveyor (25) | 6 | 240 |
| + Toy Maker (120) | 12 | 480 |
| + Present Wrapper (400) | 24 | 960 |
| + Cookie Oven (900) | 46 | 1,840 |
| + Reindeer Stable (1,800) | 84 | 3,360 |
| + Naughty List Vault (3,200) | 144 | 5,760 |
| + Shinier Toys 5 (×2.0) + Elf Overtime 5 (×2.5) | – | ~28,800 |
| each rebirth | +10% forever (max ×2) | |

### Tuning tips
- **Rounds feel slow to start?** Raise `StartingCash` (150 → 250) or `BaseIncome` (2 → 4).
  The first minute is the most important to get fun.
- **Snowballing leader?** Lower `Upgrades.Value.PerLevel` (0.25 → 0.18) or cap Speed at 4 levels.
  You can also give a comeback bonus: extra `BaseIncome` for players with fewer points.
- **Plaza never changes hands?** Lower `Units.BaseCap` (8 → 6) so armies stay smaller, or
  raise `SpawnInterval` so reinforcements trickle in.
- **Elf spam too strong?** Raise Elf cost to 45 or lower HP to 45. Archers are the natural
  counter, so you can also give Archers +20% damage.
- **Krampus too strong?** Lower `SplashMultiplier` (0.5 → 0.35) or raise cost to 650.
  He should feel like a boss, but a pack of 6 elves (210 🍬) should still be able to bring him down.
- **Riders useless?** Raise `ChargeMultiplier` to 4 or WalkSpeed to 28 so they reach fights first.
- **Lag with many players?** Lower `Units.GlobalCap` (90 → 60) and `AIStep` stays at 0.2.
  Mobile players can switch to Low graphics.
- **Too much end-of-round cash?** Lower `WinnerBonusCash` or make the stocking bonus a
  percentage of the next round's `StartingCash`.
- A good test: two players of equal skill should swap control of the plaza 3–6 times per round.

---

## 6. Troubleshooting
| Problem | Fix |
|---|---|
| "DataStores unavailable" warning | Publish the place and enable **Studio Access to API Services**. |
| Map appears but no buttons | Buttons only show during **Playing**. Wait out the intermission (set `Config.Round.Intermission = 5` while testing). |
| Units stand still at the gate | Check Output for `Pathfinding failed`. Units then use a straight line. Make sure nothing collidable blocks the path. |
| No sound | The IDs in `Config.Sounds` are still `rbxassetid://0`. |
| Effects missing for some players | `Workspace.StreamingEnabled` must be **false**. |
| Hats look odd on some avatars | Set `Config.RemoveAvatarHats = true` (default), or add your own Accessory meshes in `ServerStorage.Models.Cosmetics`. |
| Want to edit Lighting yourself | Add a boolean attribute `CustomLighting = true` on `Lighting`. |

---

## Offline checks (no Studio needed)

`tools/check.sh` runs six checks:

| Check | Tool |
|---|---|
| Compile every script | `luau-compile` |
| Roblox-aware type check | `luau-lsp analyze` + `globalTypes.d.luau` + Rojo sourcemap |
| Lint | `selene` (std `roblox_sww.yml`) |
| TestHarness | the `luau` runtime |
| Run the real MapBuilder, report part / light counts | `tools/run_sim.py map` |
| 150-unit AI benchmark | `tools/run_sim.py ai` |
| Solo first-fight simulation | `tools/run_sim.py solo` |

The map check also covers trees: part budgets (≤ 40 per giant tree, ≤ ~120 for the CenterTree), and that no tree touches the plaza, a plot, a buy button, a gate or a path, and no two trees overlap. `tools/run_sim.py export` / `trees` dump parts for the preview renders in `tools/render_preview/`.

Install the tools with `rokit install` (rojo, selene, stylua, luau-lsp), plus `luau` / `luau-compile` from the luau-lang releases. Download `globalTypes.d.luau` from the luau-lsp repo.

## Debug mode

Set `Config.Debug.Enabled = true`. It's Studio-only by default, so it's safe if you forget to turn it off. You get:
- a 5 s intermission;
- +100k cash each round;
- instant unit spawns;
- an FPS / units / round / controller overlay.

Chat commands (Studio, or you as the game owner): `/cash [n]`, `/spawn elf 10`, `/endround`, `/skipintermission`, `/overlay`, `/help`.

See **STUDIO_TEST_STEPS.md** for the 15-minute test plan and **BUGS_FIXED.md** for everything fixed so far.
