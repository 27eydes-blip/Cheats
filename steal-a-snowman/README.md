# ⛄ Steal a Snowman

**Collect Christmas creatures, earn cash while you're away, and steal your friends' best ones before they steal yours.**

A Roblox theft-and-grow game. Everything (map, creatures, UI) is built from code, so the place file can stay empty.

![Overview](docs/screenshots/overview.jpg)

More pictures are at the bottom. They are renders of the parts the game code generates, **not** Roblox Studio screenshots (see `tools/render_preview/README.md`).

> **Status:** the server logic is tested outside Roblox (about 38,000 automated checks, see "Checks"). **Nothing has been run in Roblox Studio yet.** The client (UI, camera, effects) only passes compile, type check and lint. Follow `STUDIO_TEST_STEPS.md` before you publish.

## The game in 30 seconds

1. A conveyor belt carries random Christmas creatures through the middle of the map.
2. Buy one with Candy Cash. It stands in your base and earns Candy Cash every second, even while you're offline (up to 2 hours).
3. Walk into someone else's base and steal a creature. The owner gets a siren; if they touch you before you get home, it runs back.
4. Spend cash on more slots, a vault door, candy-cane lasers, a nursery nest, and 60-second base locks.
5. Every few minutes a **Blizzard Night** hits: everything earns 2x, Krampus hunts thieves, and a hidden cave opens.

## Setup

You need [Rokit](https://github.com/rojo-rbx/rokit) (it installs Rojo, selene, StyLua and luau-lsp from `rokit.toml`).

```sh
cd steal-a-snowman
rokit install
rojo serve
```

1. Open a new **Baseplate** in Roblox Studio and delete the Baseplate and SpawnLocation.
2. Install the Rojo plugin, click **Connect**.
3. *Game Settings > Security*: turn on **Enable Studio Access to API Services** (saving needs it).
4. Press **Play**. The Output window should show `⛄ [SAS] Steal a Snowman server ready` and `[TestHarness] ✅ all ... checks passed`.

`rojo build -o StealASnowman.rbxlx` also works and gives you a place file to open. The project file turns **StreamingEnabled off** (the arrows and prompts expect all 8 bases to be loaded); keep it off if you build the place by hand.

No Rojo? Create the same tree by hand; each file's header says where it goes (for example `Location: ServerScriptService > Server > BaseManager`).

## Where the scripts are

| Roblox location | Folder | What |
| --- | --- | --- |
| ReplicatedStorage > Shared | `src/ReplicatedStorage/Shared` | `Config` (every number and ID), `GameMath` (formulas), `StealRules` (steal state machine), `Remotes`, `Util`, `Safe` |
| ServerScriptService | `src/ServerScriptService` | `Main` boots everything |
| ServerScriptService > Server | `src/ServerScriptService/Server` | one module per system (table below) |
| ServerScriptService > Tests | `src/ServerScriptService/Tests` | `TestHarness`, `EconomySim` |
| StarterPlayerScripts | `src/StarterPlayer/StarterPlayerScripts` | `ClientMain` + `Client/*` |
| ReplicatedFirst | `src/ReplicatedFirst` | `LoadingScreen` |

| Server module | Job |
| --- | --- |
| `DataManager` | saves, DataStore retries, session lock, offline earnings |
| `MapBuilder` | builds `Workspace.Map` (belt, 8 bases, shop, board, trees, cave, secret spots) |
| `CreatureFactory` | creature, egg and Krampus models |
| `BaseManager` | cash, creature slots, income, upgrades, lock, selling, skins |
| `BeltManager` | the conveyor and buying from it |
| `StealManager` | grab, carry, tag, deliver, anti-teleport |
| `NurseryManager` | egg shop restock, nests, hatching, event shop |
| `NightManager` | Blizzard Night cycle and Krampus |
| `SecretManager` | golden present and hidden cave |
| `SocialManager` | friend bonus, revenge, leaderboard, settings |
| `MonetizationManager` | game passes, developer products, receipts |
| `DebugManager` | owner-only chat commands |
| `RemoteGuard`, `RateLimiter` | the one guarded door for every remote and prompt |

| Client module | Job |
| --- | --- |
| `UIController` | HUD, toasts, panel framework |
| `Panels` | Base, Eggs, Revenge, Top, Store, Settings, offline payout |
| `CalloutUI` | big callouts, siren alert, "YOUR SNOWMAN WAS STOLEN!" |
| `StealUI` | grab bar, carry timer, Drop button |
| `CameraFX` | shake, FOV punch, chase camera |
| `WorldClient` | day/night sky, snow, twinkle lights, creature bob, arrows |
| `SoundController`, `GraphicsSettings`, `Tutorial`, `DebugOverlay` | as named |

## Things you must fill in (`TODO(ID)`)

Search `Config.luau` for `TODO(ID)`. While an ID is `0` the item shows "Coming soon" and nothing is ever prompted.

| What | Where | Suggested |
| --- | --- | --- |
| Game passes: 2x Candy Cash, North Pole VIP, Gingerbread Base, Ice Palace Base | `Config.Monetization.GamePasses` | R$ 199 / 249 / 99 / 149 |
| Developer products: Restock, 5-minute lock, Northern Lights Base | `Config.Monetization.Products` | R$ 29 / 39 / 129 |
| Event dates (unix time) | `Config.Event.StartsAt / EndsAt` | closed while both are 0 |
| 34 sound slots | `Config.Sounds` | `rbxassetid://0` is silent; `/sounds` lists empty ones |
| Extra admins | `Config.Debug.Admins` | optional |

Nothing for Robux affects a steal: no speed, no faster grab, no un-stealable creature. The Robux lock is the same lock everyone buys with Candy Cash, only longer, and it has a 5-minute cooldown so a base can't stay locked forever.

## Models to swap in

The built-in creatures are chunky block figures (8 to 14 parts each). To use your own, put a `Model` in **ServerStorage > CreatureModels** with one of these names. It needs a `PrimaryPart` with its bottom at the feet and the front facing -Z. Scripts inside swapped-in models are deleted.

`Snowman`, `Elf`, `GingerbreadMan`, `PenguinElf`, `Reindeer`, `Nutcracker`, `KrampusCub`, `IceFairy`, `Yeti`, `GoldenSanta`, `AuroraDragon`, `SugarPlumFairy`, `NorthStarSpirit`, and `Krampus` (the night hunter).

To use your own map, put a `Map` model in Workspace with the names listed at the top of `MapBuilder.luau`; the Output says what is missing.

## Rules worth knowing (all in `Config.luau`)

| Rule | Value |
| --- | --- |
| Starting cash | 60 (two Snowmen or one Elf) |
| Belt | a creature every 2.5 s, 20 s end to end, every 4th is a cheap starter |
| Mutations | Frozen x1.5, Candy x2, Golden x3, Glitter x5, Aurora x10 (11% of belt creatures, doubled at night) |
| Slots | 6, up to 16 |
| Steal | 2 s grab (+1 s per laser level), door holds the thief 0.75 s per level, carry speed 13, owner chases at 19, 45 s limit |
| Base lock | 60 s, costs 15 s of your income (min 25), 45 s recharge. Starting a steal drops your own lock |
| Shields | new players can't be robbed for 3 minutes (ends if they steal); a robbed base is safe for 20 s |
| Revenge | stealing back from someone who robbed you: half the grab time, +25% of the price in cash |
| Offline | 50% of base income, capped at 2 h (VIP 4 h), nothing under 60 s away |
| Egg shop | restocks every 5 min, same stock on every server |
| Blizzard Night | every 4 min for 75 s: 2x income, Krampus (speed 17) hunts carriers, cave opens |
| Friends | +10% cash per friend in your server, up to +30% |

**Trading-free on purpose.** There is no remote that moves anything from one player to another, so there is nothing to dupe. The only way a creature changes owner is `StealRules.Transfer`, which removes it from the loser before adding it to the winner.

**One interpretation to check:** "a lock that protects the base for 60 seconds after a purchase" is built as a lock you *buy* each time at the gold pad in your base. If you meant an automatic lock after buying a creature, say so; it is a small change in `BeltManager:TryBuy`.

## Safety

- Cash, ownership, steals and timers live only on the server. Clients send requests such as "sell this id".
- Every RemoteEvent, RemoteFunction and ProximityPrompt goes through `RemoteGuard` (real-player check, per-player rate limit from `Config.RateLimits`, pcall). `tools/audit_remotes.py` fails the build otherwise.
- Steal positions are read from the server's copy of the character. A carrier has a movement budget (walk speed x 1.5 plus a small burst), so teleporting and speed hacks cancel the steal. A creature being stolen is "busy": it can't be stolen twice or sold.
- Saves: retries with back-off, a session lock so a server hop can't load stale data, a cleaner that drops duplicated or impossible records, and no saving at all if the load failed (an outage can't wipe a save).
- Offline pay uses `os.time()` on the server and the last save's timestamp, is capped, and is paid once per visit.

## Checks

```sh
tools/check.sh
```

Needs `luau` and `luau-compile` ([luau releases](https://github.com/luau-lang/luau/releases)), `luau-lsp`, `rojo`, `selene` on PATH, and `globalTypes.d.luau` from luau-lsp in this folder (URL in the script).

| Step | What it does |
| --- | --- |
| compile, type check, lint | every script |
| `TestHarness` | 37,000+ checks on income, offline caps, mutation odds, restock, night cycle, steal rules and exploit cases |
| economy sim | bots play the first 2 minutes and a 6-hour session (numbers below) |
| sound check, remote audit | every sound has a slot; every remote and prompt is guarded and validated |
| `run_sim.py map / rules / steal / data / social` | runs the **real** `Main` and server modules on a mock Roblox API: 850+ checks including teleport, speed hack, double steal, dupe, leave-mid-carry, prompt spam, DataStore outage, session lock and a random fuzz |

Economy sim results with the shipped numbers:

- First 2 minutes (median of 20 runs): first purchase after 3 s, 15 purchases, longest wait 17 s, first egg at about 90 s.
- A lone veteran's income: 1.2K/s at 10 min, 19K/s at 1 h, 52K/s at 4 h, 69K/s at 6 h. Growth per doubling of play time keeps shrinking.
- A newcomer joining a 4-hour veteran earns 14% of the veteran's income after 30 min and 30% after 2 h; with stealing switched on, 96%.

The sim's bots are simple (buy the best affordable thing, raid every 30 s with a 50% success rate). Treat its numbers as a sanity check, not a forecast of real players.

## Debug mode

Set `Config.Debug.Enabled = true`. In Studio only (while `StudioOnly` is true), hatching, restock, the night cycle and secrets run 10x faster, and the event shop is open.

Chat commands work in Studio, and on live servers only for the game owner and `Config.Debug.Admins`:

`/cash [n]` `/creature santa golden` `/egg frost 3` `/night` `/day` `/restock` `/present` `/dummy` `/unlock` `/sounds` `/overlay` `/help`

`/dummy` puts a fake player with four creatures in a free base, so you can test stealing alone.

## Not built yet

- No rebirth or prestige. Late-game cash piles up with little to spend it on besides eggs and locks.
- Badges, daily rewards, and private-server settings.
- Krampus walks in straight lines (no pathfinding); the map is open, so it mostly works, but he can clip a base corner.

## Pictures

| | |
| --- | --- |
| ![Belt](docs/screenshots/belt.jpg) | ![Base](docs/screenshots/base.jpg) |
| ![Bases](docs/screenshots/bases.jpg) | ![Egg shop](docs/screenshots/shop.jpg) |
| ![Creatures](docs/screenshots/creatures.jpg) | ![Mutations](docs/screenshots/mutations.jpg) |
| ![Common](docs/screenshots/creatures-common.jpg) | ![Rare](docs/screenshots/creatures-rare.jpg) |
| ![Night](docs/screenshots/night.jpg) | ![Night overview](docs/screenshots/night-overview.jpg) |
| ![Cave](docs/screenshots/cave.jpg) | ![Present](docs/screenshots/present.jpg) |
| ![Eggs](docs/screenshots/eggs.jpg) | ![Top](docs/screenshots/top.jpg) |
