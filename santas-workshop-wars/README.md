# 🎄 Santa's Workshop Wars

![Map preview](docs/screenshots/preview-overview.png)

*Preview render of the parts MapBuilder generates (three.js, not Roblox Studio). More views are in `docs/screenshots/`, and `tools/render_preview/` explains how they're made.*

A Christmas tycoon + king-of-the-hill army battle for Roblox, written in Luau.

Every player owns a toy-factory plot on a snowy wheel-shaped map with **20 upgradable
items** (4 tiers, levels 1–3). They make **Candy Cash** and buff your army, and Candy Cash
buys more items, upgrades and an army (Naughty Elves, Snowman Brutes, Nutcracker Soldiers,
Gingerbread Archers, Ice Witches, Reindeer Riders, Krampus). Units march by
themselves to the **Frozen Star Plaza** in the middle. Whoever has the most living
units in the plaza earns 1 point per second. Most points after 10 minutes wins.

The fight in the middle doesn't stay still: **plaza events** (a Frost Giant boss, Present Rain,
a Blizzard) hit every couple of minutes, the **final minute** doubles points, and big
centre-screen **callouts** shout every capture, steal and kill streak. Around that there's a
main menu, a skippable intro flyover, an 8-step tutorial, **25 achievements**, unit skins,
plot themes, capture effects and a results screen with MVP awards.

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
| ServerScriptService › Server | ModuleScript | `ItemBuilder` | `…/Server/ItemBuilder.luau` |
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

There are **35 named slots** in all, grouped by `Category` (Music, Ambient, SFX, UI); each has a
comment saying what to look for. Type **`/sounds`** in chat (debug mode) to print every slot that
is still empty, or run `python3 tools/check_sounds.py` offline.

- **Music is layered:** `MusicLobby` (intermission), `MusicCalm` (round), `MusicBattle` (plaza contested),
  `MusicFinal` (final minute) and `MusicBoss` (Frost Giant alive). The round layers play at the same time and
  cross-fade, so pick loops with the **same tempo and length** (e.g. stems of one track).
- **Pitch variation:** SFX get ±6% random pitch, UI ±3% (`Config.SoundPitch`, or a per-slot `Pitch`),
  so repeated hits and clicks don't sound robotic. Music and ambience are never pitched.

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
(`Config.Units.GlobalCap = 150`), unit parts with no collision and no mass, hit effects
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
| `ServerStorage.Models.Items.<ItemId>` (+ optional `<ItemId>_Lv2`, `<ItemId>_Lv3`) | the 20 tycoon items | `Conveyor`, `ToyMaker`, `PresentWrapper`, `CookieOven`, `CandyCanePress`, `HotCocoaStand`, `GiftShop`, `ElfBunkhouse`, `SleighDock`, `ReindeerStable`, `BarracksWing`, `KrampusCave`, `SnowmanForge`, `NaughtyListVault`, `TrainingYard`, `NorthPoleGenerator`, `StarBeacon`, `AuroraTower`, `SantasOffice`, `ChristmasTreeThrone`. Pivot = centre of the base, front facing −Z; it's placed at the item's slot (`ItemBuilder.SLOTS`), about 8 × 6.5 studs. |
| `ServerStorage.Models.Units.<UnitId>` | units | `NaughtyElf`, `SnowmanBrute`, `NutcrackerSoldier`, `GingerbreadArcher`, `IceWitch`, `ReindeerRider`, `Krampus` |
| `ServerStorage.Models.Units.Krampus_Frost` | premium Frost Krampus skin | Same rules as units; used for owners of the FrostKrampus pass |
| `ServerStorage.Models.Units.NutcrackerSoldier_RoyalGuard` | golden Royal Guard Nutcracker (cosmetic, 5 wins) | Same rules as units; used when the player equips the skin |
| `ServerStorage.Models.Cosmetics.<CosmeticId>` | **Accessory** objects | `SantaHat`, `ElfHat`, `Antlers`, `StarHat`, `FrostCrown`, `PeppermintHat`, `ElfEars`, `Scarf`, `CandyScarf`, `GoldScarf`, `ElfShoes` (trails are built in code) |
| `ReplicatedStorage.Models.Sleigh` | Santa's sleigh (client side) | PrimaryPart set, front faces −Z, all parts Anchored |

**Machine rules (`Items.<ItemId>`):**
- `Conveyor` needs a part named **`Belt`** with two Attachments, **`BeltStart`** and **`BeltEnd`**. Presents ride between them.
- Items are built when bought and rebuilt when upgraded, so the `_Lv2` / `_Lv3` models can look completely different.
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
         ├─ Buttons (Folder) › Button_<ItemId> (Model) › Pad (Part)   [optional: generated if missing]
         │                       › BillboardGui "ButtonGui" › TextLabel "NameLabel", "CostLabel"
         ├─ Items (Folder)   › <ItemId> (Model)                     [optional: generated if missing]
         ├─ Workshop (Model) › WorkshopLevel2…6 (Models, attribute WorkshopLevel) [optional house decor]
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

| Game Pass "Aurora Ice Witch skin" (R$ 99) | `Config.Monetization.GamePasses.AuroraWitch` |
| Game Pass "Frost Palace Workshop" (R$ 129) | `Config.Monetization.GamePasses.FrostPlot` |
| Game Pass "Golden Stars Capture" (R$ 79) | `Config.Monetization.GamePasses.GoldenStarsFX` |
| Badges (optional, one per achievement) | `BadgeId` on each entry in `Config.Achievements` |

Search `Config.luau` for **`TODO(ID)`** to find all 39 placeholders (14 passes/products + 25 badges).
Achievements work without badges; a `BadgeId` of `0` just skips the Roblox badge.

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
- [ ] Each purchase: ding + present pops with confetti, the item rises out of the snow, the next button shows.
- [ ] The same button now reads "⬆ Lv2 🍬…"; upgrading swaps in a bigger model with bulbs (Lv2), then a gold star (Lv3); the billboard shows ★★☆.
- [ ] 🔧 Workshop panel: all 20 items with level, cost, benefit; locked / affordable / maxed states; scrolls on a phone.
- [ ] Workshop Level rises on the sign; wreaths, windows, chimney smoke, bell tower and star appear.
- [ ] Rebirth (after the Vault) clears every item and button except the Conveyor, and the house goes back to Lv1.
- [ ] Touching another player's buttons/collector does nothing.

**Units**
- [ ] Barracks prompt / ⚔ button opens the panel; locked units show the item that unlocks them.
- [ ] Buying queues units; one leaves the gate every 2 s with sleigh bells and sparkles.
- [ ] Army count never goes over capacity; the Barracks item raises it (+3 per level).
- [ ] Units walk the path to the plaza, wander inside it, and fight enemy units they meet.
- [ ] Archers fire darts, Riders hit hard on the first hit, Krampus damages groups.
- [ ] Health bars drop; dead units puff into snow.
- [ ] With 4 players spamming units the server never goes over the 150-unit cap (`Units.GlobalCap`) and doesn't lag badly.

**King of the hill**
- [ ] With only your units in the plaza: "Merry Capture!", chime, the star + ring turn your color, +1 point/s.
- [ ] Equal unit counts → nobody scores; 2 armies inside → "CONTESTED", intense music.
- [ ] Capture bar segments and the Nice List update every second.

**First impression**
- [ ] After loading: the main menu with the camera orbiting the tree, rotating tips, PLAY / HOW TO PLAY / SETTINGS.
- [ ] PLAY: the intro flyover to your plot; the Skip button (or any key / tap) ends it at once.
- [ ] Tutorial: 8 steps with NEXT, a step counter and a progress strip; the target glows.

**Progression and feel**
- [ ] Achievement toasts slide in on the right; Shop → Achievements shows progress for all 25.
- [ ] Equipping a plot theme recolours your house at once; unequipping restores it.
- [ ] Capture effect bursts over the plaza when you capture with one equipped.
- [ ] Results screen shows MVP, Most Kills and Most Plaza Time cards.
- [ ] Big hits freeze the frame for a moment with a flash; dead units drop little presents; collected cash flies to the counter; buttons squash and bounce.

**Rounds / data**
- [ ] Timer counts down; at 0 units vanish, everyone gathers at the tree, fireworks + snow burst, winner banner, crown on the winner.
- [ ] Next round: tycoons reset, the winner's stocking bonus is paid out ("Your stocking had…").
- [ ] Rejoin: Level, Wins, cosmetics, settings and daily streak are kept (needs API access ON).
- [ ] Daily Gift: claim once → cooldown timer; badge disappears.

**World events / settings / mobile**
- [ ] Santa's sleigh flies over ~75 s in and drops gifts; touching one pays Candy Cash.
- [ ] Plaza events start at 2:00 and come every ~2 min: Frost Giant, Present Rain or Blizzard, each with a big callout (`/event giant|rain|blizzard` forces one).
- [ ] Frost Giant: health bar, roar, stomps hit everyone; the top damage dealer gets "GIANT SLAYER!" and 600 🍬.
- [ ] Final minute: "FINAL MINUTE!", red-gold sky, faster music, badge under the timer, points tick ×2 (`/final`).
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
| Snowman Brute | 150 | 2 | 340 | 22 / 1.4 s | 15.7 | 2.0 s | Elf ×1.4, Rider ×1.5 | Archer, Witch | Present Wrapper |
| Nutcracker Soldier | 200 | 2 | 430 | 16 / 1.2 s | 13.3 | 2.0 s | Elf ×1.5, Archer ×1.5 (armor: takes ×0.6 from elves, ×0.7 from archers) | Krampus, Witch | Cookie Oven |
| Gingerbread Archer | 140 | 1 | 90 | 13 / 1.2 s, range 22 | 10.8 | 1.6 s | Brute ×1.6, Krampus ×2.0 | Elf, Rider, Nutcracker | Cookie Oven |
| Ice Witch | 165 | 1 | 60 | 14 / 1.8 s, range 28, slows 30% for 2 s | 7.8 | 1.8 s | Brute ×1.7, Nutcracker ×1.7 | Rider, Elf | Reindeer Stable |
| Reindeer Rider | 230 | 2 | 190 | 17 / 1.0 s (×3 first hit) | 17 | 2.0 s | Archer ×1.8, Witch ×1.8 | Brute | Reindeer Stable |
| Krampus | 520 | 3 | 720 | 42 / 1.8 s + 50% splash | 23+ | 3.5 s | Elf ×1.5, Nutcracker ×1.6 | Archer | Naughty List Vault |

![All units](docs/screenshots/units.jpg)
Close-ups: [Nutcracker Soldier](docs/screenshots/unit-nutcracker.jpg), [Ice Witch](docs/screenshots/unit-witch.jpg). Skins and the Frost Giant: [units-skins](docs/screenshots/units-skins.jpg).

**Balance sim** (`tools/run_sim.py balance`, part of `check.sh`): every pair of unit types fights with equal Candy Cash (900) and with equal army slots (8), using the real UnitAI and damage code. Every unit wins some matchups and loses others. Brutes are the best per cash and Krampus the best per slot; elves win on cash only, by design. Ranged units look weak in pure one-type fights because they can't kite there; they shine behind a front line. The sim also checks the Frost Giant: Brutes, Nutcrackers, Archers and Krampus beat it in 25–40 s, while elves, Witches and Riders can't.

**Ice Witch slow** (`Config.Units.Slow`): -30% walk speed for 2 s. It never stacks or refreshes, and a unit is immune for 3 s after a slow ends. Under constant fire a unit is slowed at most 40% of the time. `MaxAmount` (50%) caps it if someone raises `Amount`.

Two trade-offs keep every unit useful:
- **Cash vs slot efficiency.** Elves give the most DPS per Candy Cash; Krampus gives the most HP per army slot.
- **Rock-paper-scissors counters** (`Config.Units.Counters`). Each unit beats one or two others and loses to one or two. The TestHarness asserts this, so a later balance tweak can't break it by accident.

### Tycoon items (20 per workshop, levels 1–3)
![Tier 1 items at Lv3](docs/screenshots/items-t1.jpg)

More: [tier 2](docs/screenshots/items-t2.jpg), [tier 3](docs/screenshots/items-t3.jpg), [tier 4](docs/screenshots/items-t4.jpg), [Lv1 / Lv2 / Lv3](docs/screenshots/items-levels.jpg), [a maxed plot](docs/screenshots/preview-workshop.png).

Each item is **built** on its glowing button (Lv1), then **upgraded** on the same button or in the 🔧 **Workshop** panel (Lv2, Lv3). Items unlock strictly in list order. Benefits are **per level** (Lv3 = 3×). All numbers are in `Config.Tycoon`.

| # | Tier | Item (id) | Lv1 | Lv2 | Lv3 | Benefit per level |
|---|---|---|---|---|---|---|
| 1 | 1 Production | Candy Conveyor (`Conveyor`) | 25 | 40 | 64 | +3 🍬/tick |
| 2 | 1 Production | Toy Maker (`ToyMaker`) | 35 | 56 | 90 | +3 🍬/tick |
| 3 | 1 Production | Present Wrapper (`PresentWrapper`) | 45 | 72 | 115 | +4 🍬/tick · unlocks Snowman Brute |
| 4 | 1 Production | Cookie Oven (`CookieOven`) | 60 | 96 | 154 | +4 🍬/tick · unlocks Nutcracker |
| 5 | 1 Production | Candy Cane Press (`CandyCanePress`) | 75 | 120 | 192 | +5 🍬/tick · unlocks Gingerbread Archer |
| 6 | 2 Income | Hot Cocoa Stand (`HotCocoaStand`) | 160 | 256 | 410 | +6 🍬/tick · unlocks Ice Witch |
| 7 | 2 Income | Gift Shop (`GiftShop`) | 210 | 336 | 538 | +8 🍬/tick |
| 8 | 2 Income | Elf Bunkhouse (`ElfBunkhouse`) | 280 | 448 | 717 | +10 🍬/tick |
| 9 | 2 Income | Sleigh Loading Dock (`SleighDock`) | 370 | 592 | 947 | +13 🍬/tick |
| 10 | 2 Income | Reindeer Stable (`ReindeerStable`) | 490 | 784 | 1,254 | +17 🍬/tick · unlocks Reindeer Rider |
| 11 | 3 Army | Barracks (`BarracksWing`) | 1,000 | 1,600 | 2,560 | +3 army slots |
| 12 | 3 Army | Krampus Cave (`KrampusCave`) | 1,400 | 2,240 | 3,584 | unlocks Krampus · +5% Krampus damage |
| 13 | 3 Army | Snowman Forge (`SnowmanForge`) | 1,800 | 2,880 | 4,608 | +8% Snowman Brute health |
| 14 | 3 Army | Naughty List Vault (`NaughtyListVault`) | 2,400 | 3,840 | 6,144 | +5% Candy Cash · unlocks Rebirth |
| 15 | 3 Army | Training Yard (`TrainingYard`) | 3,100 | 4,960 | 7,936 | +4% unit damage |
| 16 | 4 Magic | North Pole Generator (`NorthPoleGenerator`) | 6,600 | 10,560 | 16,896 | +10% Candy Cash |
| 17 | 4 Magic | Star Beacon (`StarBeacon`) | 8,700 | 13,920 | 22,272 | +8% spawn speed |
| 18 | 4 Magic | Aurora Tower (`AuroraTower`) | 11,500 | 18,400 | 29,440 | plaza heal 0.4% max HP/s |
| 19 | 4 Magic | Santa's Office (`SantasOffice`) | 15,000 | 24,000 | 38,400 | +15% round rewards (stocking cash + XP) |
| 20 | 4 Magic | Christmas Tree Throne (`ChristmasTreeThrone`) | 20,000 | 32,000 | 51,200 | +2% income, damage, health, spawn speed; +5% rewards |

- **Prices** follow `CostCurve`: each item costs ~1.32× the one before it, and every new tier adds an extra **1.6×** jump. Levels cost **1.6×** per level (Lv2 = 1.6×, Lv3 = 2.56× the build price). The TestHarness checks every price against the curve (±12%).
- **Buff caps** (`BuffCaps`; totals are clamped after adding everything up): income +50%, unit damage +15%, unit health +15%, Snowman Brute health +25%, Krampus damage +15%, spawn speed +30%, plaza heal 1.5%/s, round rewards +50%, army slots +9. A fully upgraded army is at most ~1.32× as strong as a fresh one. Rebirths and the 2x Cash pass are separate.
- **Workshop Level** (from the total of all item levels, 0–60; `WorkshopLevels` = 0 / 6 / 14 / 24 / 36 / 50): Lv2 wreaths on the windows, Lv3 more lit windows, Lv4 a second smoking chimney, Lv5 a bell tower (bigger roof), Lv6 a golden star and gold roof trim. It's shown on the sign and in the Workshop panel.
- **Looks:** Lv2 is 8% bigger with 4 twinkling bulbs; Lv3 is 16% bigger with a gold star and gold trim. Small details are tagged `Detail` and hidden on Low graphics. A billboard above each item shows its name and level (★★☆).
- **Pacing** (greedy test player who puts everything into the tycoon, no units): tier 2 at 0:50, tier 3 at 2:20, Krampus Cave at 2:40, Vault at 3:35, tier 4 at 7:30. Income is ~3,000 🍬/min at 1:00, ~9,300/min at 4:00 and ~12,000/min at 10:00. Maxing all 20 items takes longer than one round. Real players also spend on units, so they're slower.
- **Rebirth** (needs the Vault) resets all 20 items, their levels, the house decorations and cash, and keeps +10% income forever.

### Plaza events, final minute and callouts
All in `Config.PlazaEvents`, `Config.Bosses`, `Config.FinalMinute` and `Config.Callouts`.

| Event | What happens |
|---|---|
| **Frost Giant** (boss) | A 30-part ice giant (1,600 HP + 450 per player, so 3,400 with 4 players) stomps into the plaza and attacks everyone. While he's alive he counts as 5 units for plaza control (`CaptureWeight`). Whoever deals the most damage gets 600 🍬, 15 points and the "GIANT SLAYER!" callout; everyone else who hit him gets 150 🍬. He leaves after 75 s if nobody kills him. |
| **Present Rain** | 16 presents fall into the plaza over 10 s. Walk into one for 60 🍬. They melt after 25 s. |
| **Blizzard** | Thick snow and fog for 30 s, and all units walk 25% slower. |

- The first event comes at **2:00**, then one every **95–135 s** (weighted random, never the same twice in a row), and none in the last 45 s.
- **Final minute:** plaza points ×2, a red-gold sky, faster music, a "FINAL MINUTE!" callout and a pulsing badge under the timer.
- **Callouts:** MERRY CAPTURE!, STAR STOLEN!, kill streaks named after the unit (DOUBLE ELF RUSH!, TRIPLE SNOWBALL SLAM!, MEGA KRAMPUS SMASH! … at 2, 3, 4, 5, 8 and 12 kills), FROST GIANT!, GIANT SLAYER!, FINAL MINUTE!. At most 3 wait in the queue, so the screen never lags behind the fight.
- The TestHarness checks an event is worth at most ~1.5 minutes of income, so events are exciting but don't flood the economy.

### Achievements and cosmetics
- **25 achievements** (`Config.Achievements`): wins, rounds played, units deployed and defeated, points, kill streaks, giants slain, rebirths, workshop level, player level, daily gifts, presents caught and MVP. Unlocking one shows a toast on the right ("🏅 Achievement unlocked!") with XP and Snowflakes, and awards the Roblox badge if `BadgeId` is set. Players who already meet a goal get it on their next join. Shop → **Achievements** shows all 25 with progress.
- **Unit skins:** Royal Guard Nutcracker (5 wins), Candy Stripe Elves (Level 8), Frostbound Brutes (slay a Frost Giant), Aurora Ice Witch (Robux).
- **Plot themes** recolour your house and plot: Candy Workshop (Level 5), Gingerbread Workshop (3 wins), Frost Palace (Robux). ![Plot themes](docs/screenshots/preview-themes.jpg)
- **Capture effects** burst over the plaza when you capture it: Candy Burst (Level 6), Frost Nova (10 wins achievement), Golden Stars (Robux).
- **Results screen** awards: 👑 MVP, ⚔ Most Kills, ⭐ Most Plaza Time, plus your own kills, captures and plaza seconds.

### Tuning tips
- **Rounds feel slow to start?** Raise `StartingCash` (100 → 150) or `BaseIncome` (3 → 5).
  The first minute is the most important to get fun.
- **Snowballing leader?** Lower `Tycoon.BuffCaps.Income` (0.5 → 0.3) or the per-level income of tier 2 items.
  You can also give a comeback bonus: extra `BaseIncome` for players with fewer points.
- **Plaza never changes hands?** Lower `Units.BaseCap` (8 → 6) so armies stay smaller, or
  raise `SpawnInterval` so reinforcements trickle in.
- **Elf spam too strong?** Raise Elf cost to 45 or lower HP to 45. Brutes, Nutcrackers and Krampus
  are the natural counters, so you can also raise the Brute's ×1.4 against elves.
- **Krampus too strong?** Lower `SplashMultiplier` (0.5 → 0.35) or raise cost to 650.
  He should feel like a boss, but four Archers (560 🍬, ×2.0 damage against him) should still bring him down.
- **Riders useless?** Raise `ChargeMultiplier` to 4 or WalkSpeed to 28 so they reach fights first.
- **Lag with many players?** Lower `Units.GlobalCap` (150 → 100) or raise `AIStep` (0.1 → 0.2 s).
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

`tools/check.sh` runs all of these:

| Check | Tool |
|---|---|
| Compile every script | `luau-compile` |
| Roblox-aware type check | `luau-lsp analyze` + `globalTypes.d.luau` + Rojo sourcemap |
| Lint | `selene` (std `roblox_sww.yml`) |
| TestHarness | the `luau` runtime |
| Every `Config.Sounds` slot has a valid shape and category; lists empty slots | `tools/check_sounds.py` |
| Every RemoteEvent / RemoteFunction has exactly one RemoteGuard handler, a rate limit and argument checks; no raw `OnServerEvent` | `tools/audit_remotes.py` |
| Run the real MapBuilder, report part / light counts; build all 20 items × 3 levels and check budgets and overlaps | `tools/run_sim.py map` |
| Real TycoonManager end to end: unlock order, cash, cooldown, upgrades, maxed items, rebirth reset | `tools/run_sim.py tycoon` |
| 150-unit AI benchmark | `tools/run_sim.py ai` |
| Solo first-fight simulation | `tools/run_sim.py solo` |
| All 7 units against each other (equal cash and equal slots) + Frost Giant fights | `tools/run_sim.py balance` |

The map check also covers trees: part budgets (≤ 40 per giant tree, ≤ ~120 for the CenterTree), and that no tree touches the plaza, a plot, a buy button, a gate or a path, and no two trees overlap. `tools/run_sim.py export` / `trees` dump parts for the preview renders in `tools/render_preview/`.

Install the tools with `rokit install` (rojo, selene, stylua, luau-lsp), plus `luau` / `luau-compile` from the luau-lang releases. Download `globalTypes.d.luau` from the luau-lsp repo.

### Performance (measured by `tools/run_sim.py`)
| What | Number |
|---|---|
| Map at round start | **8,061 parts**, **191 PointLights**, 26 particle emitters. Budget (`Config.Map.Budget`, asserted by the map check): 9,000 / 215 / 40. Tycoon items and buttons are built on demand, so nothing is pre-built in ServerStorage. |
| House (Workshop Level decor) | +52 hidden parts per plot (shown as the level rises) |
| One tycoon item | 16–24 parts at Lv3 (budget 30), no PointLights. Bulbs and stars are Neon; small details are tagged `Detail` and hidden on Low. |
| A fully maxed plot | +371 item parts. Worst case, all 8 plots maxed: ~10,600 parts. |
| Trees | 1,704 parts, 21 PointLights |
| Units | Every model ≤ `Units.MaxPartsPerUnit` (46): Krampus 46, Nutcracker 42, Rider 29, Witch 28, Archer 23, Elf 22, Brute 21. 150 units ≤ ~6,900 parts worst case. |
| Frost Giant | 30 parts, one at a time, outside `GlobalCap` |
| UnitAI, 150 units / 8 teams, all 7 types | avg **~0.9 ms**, worst ~5 ms per 10 Hz tick (plain luau CLI) |
| Effects | Death presents capped at 36 live, callout confetti 24 (8 on Low), cash fly-ups 1 GUI. Low graphics turns off tilt, hit-stop FOV punch, details and most particles. |

## Debug mode

Set `Config.Debug.Enabled = true`. It's Studio-only by default, so it's safe if you forget to turn it off. You get:
- a 5 s intermission;
- +100k cash each round;
- instant unit spawns;
- an FPS / units / round / controller overlay.

Chat commands (Studio, or you as the game owner): `/cash [n]`, `/spawn elf 10`, `/event giant|rain|blizzard` (start a plaza event now), `/final` (jump to the final minute), `/sounds` (print empty sound slots), `/endround`, `/skipintermission`, `/overlay`, `/help`.

Set `Config.Intro.ShowMenu = false` to skip the main menu while testing, or `Config.Intro.Flyover = false` to skip the intro flight.

See **STUDIO_TEST_STEPS.md** for the 20-minute test plan and **BUGS_FIXED.md** for everything fixed so far.
