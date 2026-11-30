# Steal a Snowman

> **Collect Christmas creatures, earn cash while you're away, and steal your friends' best ones before they steal yours.**

This is a Christmas theft-and-grow Roblox game. It takes the belt-buying and base-robbing of Steal a Brainrot, the eggs, timers and restocks of Grow a Garden, and the night events of 99 Nights in the Forest. It uses a bright, chunky, low-poly snowy look, gives each player a base that fits on one screen, and has a phone-first UI with big buttons.

![Overview](docs/screenshots/preview-overview.png)

## The first 30 seconds

1. A **conveyor belt** runs through the middle of the map. It carries random creatures: Snowman, Elf, Gingerbread Man, Penguin Elf, Reindeer, Nutcracker, Ice Fairy, Krampus Cub, Baby Yeti and Golden Santa. The Aurora Stag and Frost Phoenix come only from eggs. Rarer creatures show up less often and cost more.
2. Walk up to one and tap the big **BUY** button. It appears in your base.
3. Every creature earns **Candy Cash every second**, and keeps earning (at half rate, capped) while you're offline.
4. Walk into someone else's base and tap **STEAL**. A grab takes a few seconds, the owner hears a siren, and then you run the creature home. If you get **tagged** on the way, it goes back to its owner.
5. Upgrade your base: **more slots**, a **bigger vault door** (slower grabs), a **laser candy-cane fence**, and the **Candy Lock**. The Candy Lock is a purchase that protects your base for 60 seconds.

## Hooks

| From | In Steal a Snowman |
|---|---|
| Steal a Brainrot | The belt of creatures, buying, bases, stealing and carrying, tags, locks |
| Grow a Garden | The **Nursery**: plant a Snow Egg, wait, hatch (timers run offline). The **egg shop** restocks every 5 minutes with a countdown and a "EGG SHOP RESTOCKED!" callout. **Mutations** (Frozen x1.5, Candy x2, Glitter x3, Golden x5, Aurora x10) get big callouts |
| 99 Nights | A **Blizzard Night** every 6 minutes with a countdown banner: the sky darkens, every creature earns 2x, and **Krampus** hunts anyone carrying a stolen creature. Hidden **secrets** (a golden present on the Giant Tree, a cave behind the frozen falls) give rare eggs |
| Social | A siren, a "YOUR SNOWMAN WAS STOLEN!" callout, a slow-mo chase camera and a server-wide steal feed. Also an invite bonus, a friend income bonus, a **REVENGE** list of who stole from you, a global richest-bases board, and a gold beacon over the richest base in the server |

There is no trading, so trades can't be used to dupe creatures.

## Setup

1. Install [rokit](https://github.com/rojo-rbx/rokit). Then, in this folder, run `rokit install` to get rojo 7.4.4, selene, stylua and luau-lsp (see `rokit.toml`).
2. Run `rojo serve`. In Roblox Studio, install the Rojo plugin and click **Connect**. Or run `rojo build -o StealASnowman.rbxl` and open the file.
3. In Studio, turn on **Game Settings > Security > Enable Studio Access to API Services** to test saving. Without it the game runs with fresh data each time. Steals still work, but nothing persists.
4. Press **Play**. The server builds the whole map from code, so no place file is needed. The TestHarness prints `[TestHarness] all N checks passed` to the Output.
5. To test fast, set `Config.Debug.Enabled = true` (in `src/ReplicatedStorage/Shared/Config.luau`). This speeds up the timers 10x and turns on the chat commands below. **Set it back to false before publishing.** The TestHarness fails if it's left on.

See [STUDIO_TEST_STEPS.md](STUDIO_TEST_STEPS.md) for a full play-test script.

## Checks (no Studio needed)

```
tools/check.sh
```

The script runs these steps:

1. Compiles every script.
2. Type-checks with luau-lsp and the Roblox definitions (download `globalTypes.d.luau`; the URL is at the top of the script).
3. Lints with selene.
4. Runs the TestHarness and EconomySim on the `luau` runtime, then two audits: `audit_remotes.py` (every client-to-server remote and prompt goes through RemoteGuard with a rate limit and validates its arguments) and `check_sounds.py` (every sound used has a slot).
5. Runs eight simulations that execute the real server and client modules on a Roblox mock (`tools/mock/roblox_mock.luau`):

| Sim | What it proves |
|---|---|
| `map` | Part/light budget, every base piece, slots and pots don't overlap, secrets are hidden, creature part counts |
| `boot` | The real `Main.server.luau` loads all 10 managers with no warnings, and a joining player gets a base |
| `economy` | Belt buy, double-buy, buy cooldown, range, cash checks, income x night x pass, upgrades, lasers, sell, Candy Lock |
| `data` | A fake DataStore: retries, session lock polling and takeover, lost-lock saves skipped, offline payout (2 h, capped week, clock skew), outage = no saving |
| `steal` | Every steal and exploit case: teleport, speed hack, double steal, failed save (no dupe), leaving mid-carry, death, lock, tags, lasers, revenge |
| `world` | Egg stock, restock, plant/hatch (offline), the night cycle, Krampus catching a carrier, dawn, secrets |
| `social` | Friend bonus, invite reward once, leaderboard, beacon, idempotent receipts, Robux lock limits, event shop, skins, debug commands |
| `client` | Every client module starts, all 7 panels build, steal alerts, callouts, chase cam, context button |

## Script locations

```
src/
  ReplicatedFirst/LoadingScreen.client.luau        title card + tips
  ReplicatedStorage/Shared/
    Config.luau      every number: creatures, odds, income, offline cap, steal rules, upgrades,
                     eggs, mutations, nights, secrets, monetization TODO(ID)s, rate limits,
                     graphics presets, sound slots, Debug
    GameMath.luau    every rule as a pure function (income, offline, rolls, steal rules, layout)
    Remotes.luau     every RemoteEvent / RemoteFunction + the GameState folder
    Util.luau, Safe.luau
  ServerScriptService/
    Main.server.luau             boots everything, player lifecycle
    Server/RemoteGuard.luau      the single front door for remotes and prompts (player check, rate limit, pcall)
    Server/RateLimiter.luau
    Server/DataManager.luau      DataStore with retries + session lock, Broken-on-outage
    Server/BaseManager.luau      bases, cash, income tick, offline payout, upgrades, Candy Lock, lasers, sell
    Server/ConveyorManager.luau  the belt
    Server/StealManager.luau     grab -> carry -> deliver/return, tags, anti-teleport, revenge
    Server/NurseryManager.luau   egg shop stock + restock, plant / hatch
    Server/NightManager.luau     Blizzard Night cycle + Krampus
    Server/SecretManager.luau    Golden Present + Hidden Cave
    Server/SocialManager.luau    friends, invites, leaderboard, richest beacon
    Server/MonetizationManager.luau  passes, products, skins, event shop, ProcessReceipt
    Server/DebugManager.luau     owner-only chat commands
    Server/MapBuilder.luau, Server/CreatureBuilder.luau
    Tests/TestHarness.luau, Tests/EconomySim.luau
  StarterPlayer/StarterPlayerScripts/
    ClientMain.client.luau
    Client/State, GraphicsSettings, Audio, Widgets, HUD, Panels, StealFX, WorldFX, DebugOverlay
tools/  check.sh, run_logic_tests.py, run_sim.py (+ sims/), audit_remotes.py, check_sounds.py,
        mock/roblox_mock.luau, render_preview/
```

## Model names to swap in

All art is built from parts, so the game runs as-is. To use real models, put a **Model** in **ServerStorage > CreatureModels** with the exact name below. CreatureBuilder clones it instead of building its own. Pivot the model at its feet, have it face -Z, and give it a PrimaryPart. Mutations recolour parts that have the attribute `Role = "Body"` (every part counts if none have it).

| Creature (Config id) | Model name | Rarity |
|---|---|---|
| Snowman | `Snowman` | Common |
| Elf | `Elf` | Common |
| Gingerbread Man | `Gingerbread` | Uncommon |
| Penguin Elf | `PenguinElf` | Uncommon |
| Reindeer | `Reindeer` | Rare |
| Nutcracker | `Nutcracker` | Rare |
| Ice Fairy | `IceFairy` | Epic |
| Krampus Cub | `KrampusCub` | Epic |
| Baby Yeti | `Yeti` | Legendary |
| Golden Santa | `GoldenSanta` | Mythic |
| Aurora Stag | `AuroraStag` | Secret (eggs only) |
| Frost Phoenix | `FrostPhoenix` | Secret (Cave Egg only) |
| Night Krampus | `KrampusBoss` (built-in; swap by editing CreatureBuilder) | event NPC |

Map pieces you can replace after `MapBuilder:Build()` (keep these names, because managers look them up): `Floor`, `VaultDoor`, `Lasers/Laser1..3`, `Slots/Slot1..20`, `Pots/Pot1..4`, `Sign`, `LockDome`, `Beacon`, `Spawn` in each `Bases/BaseN`, plus `Secrets/GoldenPresent`, `Secrets/HiddenCave`, `GlobalBoard` and `KrampusLair`.

## Fill in before launch (`TODO(ID)`)

* `Config.Monetization.Passes`: Cash2x and VIP game pass ids.
* `Config.Monetization.Products`: Restock, BaseLock5 and EventBundle developer product ids.
* `Config.Monetization.Skins`: CandyLand and IcePalace game pass ids.
* `Config.Sounds`: every `rbxassetid://0` is an empty slot (silent). Paste audio ids; a bare number works too.
* `Config.Event.EndsAt`: the unix end time of the limited-time event shop (0 = always on).

While an id is 0, its button shows "coming soon" instead of a broken purchase prompt.

## Debug commands (owner only, `Config.Debug.Enabled`)

`/help`, `/cash 5000`, `/flakes 100`, `/spawn Reindeer Golden`, `/give Yeti Aurora`, `/egg AuroraEgg 3`, `/hatch`, `/night 30`, `/restock`, `/offline 3600`, `/lock 60`, `/unlock`, `/pass Cash2x|VIP`, `/stealtest`

Commands are allowed for `game.CreatorId`, for `Config.Debug.OwnerUserIds`, and for anyone in a Studio play test (`AllowInStudio`). A corner overlay shows FPS, phase, shop window and save state.

## Safety model

* **Server-authoritative:** cash, ownership, steals, locks, eggs and timers all live on the server. The client only *requests* things, and the server re-checks every rule with `GameMath`.
* **One front door:** every RemoteEvent, RemoteFunction and ProximityPrompt goes through `RemoteGuard`, which does a player check, applies a per-player token bucket from `Config.RateLimits`, and runs the handler in a pcall. `tools/audit_remotes.py` fails the build if any handler skips the guard, has no rate limit, or never validates its arguments.
* **Steals:** the server times the grab, so a client can't skip the hold. The thief must stay in range. There is one grab per slot and one carry per thief. Movement is checked for teleports on every step: a big jump returns the creature at once, and small jumps count as strikes. Delivery is blocked right after a strike. The creature stays in the owner's data until delivery. At delivery the server removes it from the owner and **saves the owner first**, and only then gives it to the thief. If that save fails, the owner keeps it, so there's no dupe. The owner can't sell a creature mid-steal. If either player leaves, or the thief dies, the creature returns.
* **Data:** UpdateAsync with retries, a session lock (JobId + time, polled, stale-lock takeover), and saves are skipped if another server took the lock. If a load fails, that session never saves, and that player can't rob or be robbed.
* **Offline earnings:** uses server `os.time()` only, pays half rate, caps at 3 h (5 h for VIP), and pays nothing for absences under 30 s or a clock that went backwards.
* **Monetization:** nothing stops stealing for long. The Robux lock lasts 5 minutes at most, once per 30 minutes, and never stacks. Passes add cash or cosmetics, not steal immunity. Receipts are idempotent.

## Economy (from the EconomySim)

* A greedy bot makes its first buy in the first seconds and about 16 buys in the first 2 minutes. It reaches about 17/s at 1 minute and 33/s at 2 minutes, and is never stuck for more than about 10 s.
* **Anti-snowball:** payback time grows by tier (25 s for a Snowman, 150 s for Golden Santa) and slots cap at 20. The income doublings take about 70 s at first and over 2,000 s after 4 hours. Offline pay is capped. The richest base gets a beacon, and one steal from a rich base is worth more than 10x a new player's whole base.

## Graphics

The Low / Medium / High presets work like Santa's Workshop Wars. **Auto** picks Low on phones and Medium on computers, and steps down one level if the FPS stays under 40. The presets control snow rate, post effects, hidden "Detail" parts, twinkle lights, belt effects, shadows and the chase camera. The map is about 790 parts, against a budget of 1,400 that the `map` sim checks. Creatures are 11 to 18 parts each.

## Previews

The images in `docs/screenshots/` come from `tools/render_preview/render.sh`, which uses three.js to draw the exact parts that MapBuilder and CreatureBuilder generate. They are **not** Roblox screenshots.

| | |
|---|---|
| ![](docs/screenshots/preview-base.png) | ![](docs/screenshots/preview-belt.png) |
| ![](docs/screenshots/preview-night.png) | ![](docs/screenshots/preview-lasers.png) |
| ![](docs/screenshots/preview-tree.png) | ![](docs/screenshots/preview-cave.png) |
| ![](docs/screenshots/preview-creatures.png) | ![](docs/screenshots/preview-mutations.png) |

See also: [CHANGELOG.md](CHANGELOG.md) · [LAUNCH.md](LAUNCH.md) · [STUDIO_TEST_STEPS.md](STUDIO_TEST_STEPS.md)
