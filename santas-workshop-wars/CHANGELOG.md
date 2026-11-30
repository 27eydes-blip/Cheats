# Changelog: Santa's Workshop Wars

Each entry lists what changed and the **decisions** made along the way
(the work was done autonomously, so the reasoning is written down here).

## Stage 1: Get it running

### Code review fixes (both reviews applied)
- **Server:**
  - The round loop now survives errors (BeginRound/EndRound wrapped in `pcall`, with a per-player `pcall` inside).
  - Session-locked DataStore saves.
  - Robux receipts are saved *before* cash is granted.
  - Gift boxes and buy pads check the character is really nearby.
  - The collector keeps paying out while you stand on it.
  - Cosmetics redress when data loads late.
  - Mid-round joiners spawn straight on their plot.
  - `MapBuilder` sets `CanCollide` before `CanQuery`.
- **Client:**
  - Toasts, banners and menu buttons moved to an overlay gui (DisplayOrder 20) above pop-up windows.
  - Taps on a window no longer fall through to the backdrop.
  - HUD panels sit below the Roblox top bar (`GuiService.TopbarInset`).
  - Background sounds start one by one, so one unset ID can't silence the rest.
  - Snow lifetime 9–12 s → 5–6.5 s, which roughly halves the live particle count.
  - The Low preset now also applies to effects created later.
  - The leaderboard and capture bar only rebuild when their data changes.

### Rojo
- `default.project.json` already mapped `src/` → ReplicatedFirst / ReplicatedStorage.Shared / ServerScriptService / StarterPlayerScripts.
- Added `rokit.toml` (pins rojo 7.4.4, stylua, selene), `stylua.toml`, `selene.toml` and a `.gitignore` for build output.

### Audit fixes
- `ShopUI`: replaced `AutomaticCanvasSize` with a hand-computed canvas height. The automatic version miscalculates under a `UIScale`, which could make the bottom of the shop unreachable on phones.
- `PlotManager`: a missing `Map.Plots` folder now warns instead of yielding forever (that would have blocked every module after it).
- `EffectsClient`: `WaitForChild("Plots")` now has a timeout.
- `DataManager`: the shutdown (`BindToClose`) save now releases the session lock. Otherwise the next server would wait up to 18 s to load.

**Decision:** the full line-by-line QA audit (QA phases 1–5) runs *after* stages 2–8, so it covers the final code rather than code that later stages rewrite.

## Stage 2: Fun and balance

### First 60 seconds
- `StartingCash` 150 → **100**, but the collector now starts **pre-filled with 60** (`CollectorStartAmount`). Your first step on it pays out at once ("instant cash"), which also teaches the pad.
- Candy Conveyor costs **25** (was 50), and `BaseIncome` is 3 (was 2).
- Naughty Elf costs **30** (was 35). The first unit is affordable within the first ~15 s, well under the 30 s target.
- New **TutorialController** (client) for first-time players:
  - A golden beam plus a bouncing ⬇ arrow points at the Conveyor button, then the collector, then the plaza.
  - The ⚔ Army button pulses on the "recruit an elf" step.
  - A hint bar sits above the menu.
  - Steps advance only on server-confirmed attributes (`Item_Conveyor`, `CollectCount`, `QueueCount`).
  - On finishing, the client fires `TutorialDone`. The server saves `TutorialDone` and grants 50 XP once.

### Balance
- **Decision: rock-paper-scissors counters** (`Config.Units.Counters`), so no unit is always best:

  | Unit | Strong vs | Weak vs |
  |---|---|---|
  | Elf | Archer | Krampus, Brute |
  | Brute | Elf, Rider | Archer |
  | Archer | Brute, Krampus | Elf, Rider |
  | Rider | Archer | Brute |
  | Krampus | Elf | Archer |

  Multipliers are 1.4–1.8×. Barracks cards show 💪 / 😰 icons for each unit's counters.
- Per-unit **SpawnTime** (Elf 1.0 s … Krampus 3.5 s): cheap units stream out faster.
- Every unit's stats were retuned, with DPS / HP-per-slot notes in comments. Elves keep the best DPS per cash; Krampus keeps the best HP per slot.
- Shinier Toys 0.25 → 0.20 per level (it snowballed too much). Upgrade base costs lowered slightly.
- New `Units.PerPlayerHardCap = 30` slots, on top of the global 90-unit cap.
- Machine costs were retuned so each one pays for itself in about 1–1.5 minutes.

### Code
- New **`Shared/GameMath`** module: every formula as a pure function (income, tick interval, unit cap, safe spend, counters/damage, capture control, XP, daily streak, quest picking, rebirth).
  - The server now uses it for cash, combat and capture, and the TestHarness (QA phase 5) tests it.
- `SpendCash` uses `GameMath.Spend`, which rejects NaN, negative and infinite costs. `AddCash` rejects NaN and infinity.
- Production accumulation is capped at 4 ticks, so a server hitch can't dump a burst of cash.
- Every `Theme.Button` now plays the click sound through a single hook (`Theme.OnClick`), with a hover grow and a hover sound. The duplicate per-button click calls were removed.
- `Config` gained the sections used by later stages (Rebirth, Quests, Daily rewards table, Monetization, Event, Social, RateLimits). `Config.Robux` was replaced by `Config.Monetization.CashPacks`.

## Stage 3: Retention

- **7-day login calendar** (`Config.Daily.Rewards`): Cash, XP and Snowflakes each day, and a **Snow Globe Trail** on day 7. It loops after day 7, and missing 48 h resets the streak. The Daily panel now shows all 7 tiles, with today's tile pulsing.
- **Daily quests** (new `QuestManager`):
  - Each player gets 3 quests per UTC day from a 10-quest pool. The pick is seeded by day + user id, so the list is stable all day.
  - Progress is reported from TycoonManager (build, upgrade, collect), UnitManager (recruit, Krampus, defeat), CaptureZone (hold the plaza), WorldEvents (gifts) and RoundManager (play, win).
  - State replicates as a JSON attribute (`QuestState`). A badge shows on the new 📜 Quests menu button when a reward is ready.
  - Claiming is validated on the server: the index is checked, progress must reach the goal, and a quest can't be claimed twice.
- **XP and levels:**
  - `AddXP` now goes through `GameMath.AddXP`, with the 2x XP pass and VIP multipliers applied.
  - Each level gives `LevelUpStockingBonus` (150) Candy Cash.
  - The tutorial grants 50 XP once.
- **Rebirth** (`Config.Rebirth`, handled in TycoonManager):
  - Requires the Naughty List Vault during a round, plus 12,000 Candy Cash (+50% per rebirth).
  - It resets this round's machines, upgrades and cash. Your army on the field stays.
  - It gives **+10% income forever** per rebirth, capped at 10 rebirths (2x).
  - **Decision:** rebirth boosts the economy, not fights, so new players still win fights they play well.
  - A Rebirth card was added to the Upgrades panel, and the whole server gets an announcement.
- **Play-again flow** (new `ResultsUI`):
  - About 6.5 s after the round ends (after the cutscene), a results screen shows: rank, points (with best), XP gained plus an animated level bar, Candy Cash added to the stocking, Snowflakes, and a quest reminder.
  - It has **🎄 Play Again** (marks you ready), **Quests** and **Shop** buttons.
  - When every player is ready, the intermission jumps to `ReadySkipTo` (5 s).
- **Rewards:** RoundManager now pays out per player inside `pcall`, so one bad profile can't block everyone else. It sends a personal `RoundResults` and tracks `BestRoundPoints`.
- **Saving:**
  - Load uses `UpdateAsync` to take a **session lock** (`LockJob` / `LockTime`). It waits up to 6×3 s for another server to release the lock, then takes it over.
  - Saves are refused if another server owns the lock.
  - The leave save and the shutdown save release the lock.
  - Each request has 3 retries with backoff.
  - **Decision:** autosave is now every 60 s (was 180) so the lock stays fresh. `LOCK_TIMEOUT` is 150 s, longer than two autosaves, so a live server's lock never looks stale.
- **Event currency:** a new `EventManager` adds ❄ Snowflakes, earned from rounds, wins, kills, capture points and gifts while the Frosty Festival is live. Quest and daily Snowflakes count all year.
- The CaptureZone controller calculation now uses `GameMath.ComputeController`.

## Stage 4: Game feel

- New **CameraFX** client module:
  - **Screen shake** is bound to render priority Camera+1, so it's applied after the default camera and never drifts. It's distance-scaled.
    - Triggers: big hits (≥ `Units.BigHitDamage` = 40), Krampus slams, rebirths, and machines appearing nearby.
  - **Round-start camera pan:** a 3.2 s sweep from high above the Frozen Star Plaza, past the glowing star, down behind your character, with letterbox bars.
  - **Victory cutscene:** the camera circles the winner for 5.5 s (or the tree star if nobody won) while fireworks go off. The results screen opens after it.
  - Both can be switched off in Settings (**Screen shake**, **Cutscenes**). These settings are saved and validated on the server.
- **Floating damage numbers:**
  - The server now sends the damage of every hit in the effect batch.
  - Numbers pop, rise and fade. Big hits are gold with "!".
  - They only show within 85 studs, capped per preset (Low 8 / Medium 20 / High 35 on screen at once).
- **Purchase animations:**
  - Bought machines rise out of the snow with a staggered Back-ease (local only, skipped for models over 150 parts).
  - The present-pop confetti now also plays on rebirth, along with fireworks.
  - The cash counter pops and flashes green on income, red on spending.
- **UI sounds everywhere:**
  - Every `Theme.Button` plays click and hover sounds (a hover grow was added in stage 2).
  - Windows play a whoosh when they open and close.
  - The timer ticks for the last 5 s of intermission and the last 10 s of a round.
  - Results rows "pop" in with a click.
- **Phone budget:** damage numbers, shakes and pop-ins are all distance- or count-capped. Low quality caps damage numbers at 8.

## Stage 5: Monetization (no pay-to-win in fights)

- New **MonetizationManager**. It owns `ProcessReceipt`; the old candy-pack code was moved out of ShopManager.
- **Game passes** (`Config.Monetization.GamePasses`, all `0  -- TODO(ID)`):

  | Pass | What it does |
  |---|---|
  | 2x Candy Cash | Tycoon income ×2 |
  | 2x Points | XP ×2 |
  | North Pole VIP | Gold 👑 name on the Nice List, `[👑 VIP]` chat tag, 👑 VIP name tag over your head, VIP Golden Scarf, +10% XP and +10% stocking |
  | Frost Krampus | Icy-blue skin with cyan eyes; the stats are identical |
  | Golden Star Hat, Aurora Trail | Cosmetics |

  - Owned passes are checked on load (`UserOwnsGamePassAsync`) and granted on `PromptGamePassPurchaseFinished`. They're exposed as `Pass_<Key>` attributes.
  - **Decision:** the "2x Points" pass doubles **XP**, not capture points. Capture points decide who wins a round, so selling them would be pay-to-win.
- **Robux cash packs:** three developer products (1k / 3k / 10k).
  - **Decision:** bought cash goes to a **Gift Bank**, and at most `MaxBankPerRound` (400) of it enters each round, about the price of an early Snowman. Buyers get a head start, not a bought army.
  - Receipts are recorded and saved **before** granting, and deduplicated by `PurchaseId`.
- **Limited-time Christmas event shop** ("Frosty Festival", Dec 1 2026 to Jan 7 2027 UTC):
  - A new ❄ Festival menu button and panel show a live countdown, your Snowflake balance and the event cosmetics (Frost Crown 300, Gingerbread Trail 200, Peppermint Beanie 150).
  - Purchases are validated on the server in `EventManager` (event live, price, not owned already).
- The Shop panel gained Game Pass and Cash Pack sections ("Coming soon" while an ID is 0), plus buttons for Event and VIP cosmetics.
- New cosmetics were built in CharacterDecor: Frost Crown, Peppermint Beanie, VIP Golden Scarf, Gingerbread Trail, Snow Globe Trail.
- Every placeholder is marked `TODO(ID)` in `Config.luau` (11 in total).

## Stage 6: Social

- New **SocialManager** (server):
  - **Friend bonus:** when a Roblox friend is in the same server, *both* players get 🍬 250 (stocking) and ❄ 10, once per friend. It's tracked in `FriendsRewarded`, and friendship is checked with `IsFriendsWith` inside `pcall`.
  - **Global leaderboard:** all-time Wins and Points are kept in two `OrderedDataStore`s.
    - They're written after each round (throttled to once a minute per player) and on leave.
    - The top 10 is read every 120 s, with names cached.
    - It's shown on a new glowing **All-Time Nice List board** by the plaza (SurfaceGui) and in a new 🏆 **Top** panel (sent as JSON in `GameState.GlobalBoard`).
  - **Emotes:** the emote id is validated against `Config.Social.Emotes` and rate-limited, then broadcast as an effect.
  - **Join your friend:** the server re-checks the friendship and the job id format before `TeleportToPlaceInstance`.
- New **SocialClient** (client) adds a 2×2 button grid under the cash panel: 😀 Emote, 👀 Watch, 💌 Invite, 🏆 Top.
  - **Decision:** the grid sits there to stay clear of the Nice List, the thumbstick and the jump button on phones.
  - **Emote wheel:** Wave, Cheer, Dance and Ho Ho Ho use Roblox's default `Humanoid:PlayEmote`. Everyone nearby sees a confetti burst and a floating icon. Round winners cheer automatically.
  - **Invite:** `SocialService:PromptGameInvite`, guarded by `CanSendGameInviteAsync`.
  - **"Join your friend" prompt:** `GetFriendsOnline` finds friends in this game on another server and offers 🛷 Join or Stay here.
- New **SpectateController:** cycle through other players and the Frozen Star Plaza with ◀ ▶, and ✖ to return. The round-start camera pan is skipped while spectating. Players without a plot (full server) are told about spectate mode.

## Stage 7: Security and performance

- New **RemoteGuard**: the single front door for all **15** client-to-server RemoteEvents and the `GetShopData` RemoteFunction.
  - It checks the sender is a real `Player` still in the game.
  - It applies a per-remote rate limit from `Config.RateLimits`.
  - It runs every handler in `pcall`, so a malformed request can't throw on the server.
  - It counts rejected requests and logs spammers.
  - Handlers still check their own argument types and game rules (defense in depth).
- **Server authority** (re-verified):
  - Cash only changes in TycoonManager, through `GameMath.Spend` / `AddCash`, which reject NaN, negative and infinite values, so cash can't go negative.
  - Points only change in CaptureZone.
  - Rewards, quests, rebirth, event purchases and receipts are server-side.
  - Clients only read attributes.
- **Unit caps:** `GlobalCap` 90 units per server, `PerPlayerHardCap` 30 slots, `MaxQueue` 15, and upgrades can't exceed the hard cap.
- **Mobile performance:**
  - Small decorations are tagged `Detail` (ornaments, icicles, gumdrops, snowdrifts and snowbanks). On **Low** they're hidden locally with `LocalTransparencyModifier`, which costs no network traffic.
  - **Auto quality** steps down a preset when FPS stays under `Config.AutoDowngradeFps` (40) for two 5-second windows, then tells the player.
  - The unit AI uses squared distances in its nearest-enemy search.
  - Existing budgets still apply: AI at 5 Hz in one loop, effects batched, twinkle/aurora/lanterns animated on the client, PointLights disabled on Low, and particle counts per preset.
- **Graphics quality setting:** Auto / Low / Medium / High in Settings (since stage 1), plus the Screen shake and Cutscenes toggles (stage 4).
- **Not verified:** a real 60 FPS on phones can only be confirmed on a device. See the LAUNCH.md pre-launch checklist.

## Stage 8: Launch pack

- New `LAUNCH.md`:
  - 6 title ideas with a recommendation.
  - A store description with a keyword line.
  - 3 icon concepts and 4 thumbnail concepts.
  - A 30-second shot-by-shot trailer script.
  - A pre-launch checklist: Studio/website setup, test passes, launch-day tasks.

## QA phase 5 (written first): TestHarness

- New `ServerScriptService/Tests/TestHarness` with **24 tests and about 140 assertions** on the pure game logic (`Shared/GameMath`) and `Config`. It runs automatically on Play in Studio (`Config.RunTestsInStudio`) and never on live servers.
  - **Config integrity:** item requirements are ordered; unit, counter, cosmetic, pass, pack and quest references are valid; there's a 7-day calendar; every client→server remote has a rate limit (`Remotes.ClientToServer`); every sound key the code uses exists.
  - **Cash math:** safe spend (exact zero, overspend, negative, NaN, infinity and string costs are rejected), income per tick with upgrades, rebirth and 2x cash, the rebirth cap, the tick interval floor, unit cap, and upgrade cost growth.
  - **First-60-seconds simulation:** first unit by 30 s, Toy Maker by 60 s.
  - **Combat and balance:** counters and charge; every unit beats something and loses to something; at least two different units are "best" in some situation; the counters have teeth (Krampus two-shots elves, a Rider charge one-shots archers, archers out-range all melee, Krampus is the best tank per slot, elves the best DPS per cash).
  - **Capture:** empty, single, tie, majority, zero-count and three-way-tie rules, plus a 60-second scoring simulation. The 2x Points pass never boosts capture points.
  - **Progression:** XP levels, the bounded huge-XP case, multipliers, daily streak readiness / reset / loop, deterministic quest picks, and Util formatting.
- **Decision:** the harness was written while the three phase 1–4 audits ran in parallel. Their fixes follow below.
- README updated with every new script location, the new hand-built model names (Krampus_Frost, new cosmetic Accessories, GlobalBoard), all 11 placeholder IDs, and the current balance tables.

## QA phases 1–3: server audit fixes (static, logic, exploits)

Two independent line-by-line audits of the server found no syntax errors, bad require paths, circular requires or wrong API signatures. These logic and edge-case bugs were found and fixed:

**Saving and session lock (DataManager)**
- A player who left *while their data was loading* kept the lock, so their next server stalled. The lock is now released straight away.
- Saves for one player are **serialized**: one in flight at a time. After the final lock-releasing save, later saves (autosave, rebirth save) can't re-take the lock.
- "Did the write happen?" is now tracked with a `wrote` flag inside the transform, instead of guessing from `UpdateAsync`'s return value.
- `lockedElsewhere` is reset every time the transform runs, since UpdateAsync can call it more than once.
- Taking over a lock that looks fresh now happens after **45 s** of polling (was ~16 s), which gives a slow final save from the old server time to land.
- New `DataManager:CanSave(player)`. The daily gift and friend bonus are blocked while saves are offline, so they can't be farmed by rejoining during an outage.

**Money**
- A player with no plot at round start had their tycoon started **twice**, and the second start wiped the Stocking / Gift Bank cash just paid out. Fixed.
- Robux receipts replayed at join now wait up to 30 s for the profile instead of being deferred.
- Game passes are granted only after `UserOwnsGamePassAsync` confirms ownership.
- Mid-round joiners whose profile loads late now get their Stocking / Gift Bank paid out and the correct rebirth cost and multiplier (`ProfileLoaded` → `syncAll`).

**Exploits**
- The collector now pays out only during Playing, and only when the owner is really standing on it (stops faked remote touches).
- JoinFriend **no longer trusts the client's job id**. The server looks up the friend's real server with `GetPlayerPlaceInstanceAsync`, teleports with `TeleportAsync` + `TeleportOptions`, and reports async failures (`TeleportInitFailed`).
- ShopManager's shared rate limiter (one bucket for 4 remotes) was removed. RemoteGuard limits each remote separately, so spamming one remote can't block another.

**Rounds and units**
- `EndRound` cleanup steps (units, capture, tycoons, world events) each run in their own `pcall`, units first.
- Kill credit is kept when `Died` fires first (`LastAttacker`).
- Units check their *jittered* waypoint, so they no longer pause at waypoints.
- Health bars on hand-built unit models work (`Fill` is searched in the whole model).
- Plot indexes on hand-built maps ignore non-Model children.
- A freed plot handed to a waiting player mid-round now teleports them there.
- The plaza lamps and leaderboard board use the clamped plot count.

**Polish**
- The tree star's sparkles now change to the controller's colour too.
- Wins-based cosmetics (Antlers) are announced when the win happens.
- Classic avatar hats that report `AccessoryType.Unknown` are removed under the festive hat.
- If the avatar appearance never loads, characters are still dressed after 6 s.

## QA phase 4: UI and mobile (client audit fixes)

- **Screen shake no longer turns the camera for good.** The default camera builds the next frame's look direction from this frame's CFrame, so the shake rotation used to build up. Last frame's offset is now removed at `RenderPriority.Camera - 1`, before the camera updates.
- **Spectating:**
  - Cutscenes (round-start pan, victory orbit) are skipped while spectating.
  - Respawning no longer pulls the spectate camera back.
  - Watching a player who respawns follows their new character.
- **Settings can't be reset to defaults.** Loading retries up to 20 times. Saves are debounced (1 s) and held until the saved settings have arrived.
- **The tutorial hint hides** while a window or spectate mode is open (it covered "Play Again"). The Army-button pulse restarts if a hover or tap cancels it.
- **Phones:**
  - All HUD guis use `ScreenInsets = DeviceSafeInsets` to stay clear of notches and rounded corners. The layout re-flows when `GuiService.TopbarInset` changes.
  - The social buttons moved to **the right of the cash panel** (top of the screen), out of the dynamic-thumbstick zone. Their anchor is positioned with the cash panel.
  - On touch devices the menu bar uses 72 px buttons and is centred at 60% of the width, between the thumbstick and the jump button.
  - The emote wheel opens under the social buttons.
- **PC:** the TextChatService chat window is moved to the bottom-left, so it no longer covers the cash panel.
- **Panels:**
  - Reloading after a purchase keeps the scroll position and skips the pop animation.
  - The Daily calendar fits all 7 days on one row (88 px cells).
  - The day tile's endless pulse tween is cancelled when the panel closes (it leaked before).
  - The winner banner hides when Results opens.
  - The join-friend prompt sits below the toast stack.
- **Quests:** the server sends each quest's real `Index`, so a claim always matches the server list.
- **Phone cost:** spinning gears and spools only animate within 150 studs and never on Low. Their attributes are cached instead of read every frame.
- **Friends online:** friends playing on mobile (LocationType 1) and Xbox (5) are now detected for "Join your friend".

## QA phase 5: simulate and verify

- `QA_REPORT.md` gives a hand-traced walkthrough of every main flow (boot, join, tycoon, cash, units, capture, round, leave, death, data, Robux), the exploit and edge-case coverage, and the remaining known risks.
- The TestHarness (added earlier) covers cash math, scoring, capture control, unit stats and counters, progression and config integrity.

---

# "Make it actually work" pass

## Step 1: Self-check with real tools

The tools **could be installed** in this environment (earlier attempts had been blocked):

| Tool | Version | Result |
|---|---|---|
| `luau-compile` (luau-lang/luau) | latest release | **All 40 files compile.** This is the first real syntax check. |
| `luau-lsp analyze` + Roblox `globalTypes.d.luau` + Rojo sourcemap | 1.70.1 / Rojo 7.4.4 | 18 findings → **0** |
| `selene` | 0.27.1 | 1 error + 6 warnings → **0** |
| `luau` runtime | latest | **TestHarness: 238/238 checks pass (22 tests)**, now actually executed |

- **Type-checker fixes:**
  - `Remotes` cast of a possibly-nil folder.
  - `GameMath.PickQuests` element types.
  - Unknown-key tables in UnitManager / TestHarness.
  - `TycoonManager` indexed a storage `Folder` child directly; it now uses `FindFirstChild` with a nil guard.
  - `Tween?` nil warnings in the tutorial.
  - Three unused `Remotes` imports.
  - A shadowed local in MapBuilder.
  - `Player:IsFriendsWith` is deprecated; it's now `IsFriendsWithAsync`.
- **selene fixes:** an `if/elseif` with identical branches in the tutorial (merged), plus unused loop variables and parameters.
- **Decision:** `selene generate-roblox-std` can't download its API dump through this environment's TLS proxy (its HTTP client ignores the CA bundle). The repo now ships `roblox_sww.yml`, a Roblox globals std, so selene's general lints run; the Roblox API itself is checked by luau-lsp.
- **New tools:**
  - `tools/run_logic_tests.py` bundles Config, GameMath, Util, Remotes and TestHarness with a tiny Roblox stub and runs them on the standalone `luau` runtime, so balance changes can be tested without Studio.
  - `tools/check.sh` runs all four checks in one command.
  - `rokit.toml` now also pins luau-lsp.
- The earlier docs said "24 tests". The real count is **22 tests and 238 checks**.

## Step 2: First-play reliability

- **Every `WaitForChild` has a timeout.** 147 literal calls were given 20 s, and the dynamic ones go through `Safe.WaitFor` or Remotes. They fall back instead of hanging:
  - A missing or broken module (server or client) is loaded through `Safe.Require` and replaced with `Safe.NullModule`, a do-nothing stand-in. The rest of the game still boots and the system is logged as disabled.
  - A missing `ReplicatedStorage.Remotes` / single RemoteEvent / RemoteFunction on the client becomes a harmless stub (connect and fire do nothing, invoke returns nil).
  - A missing `GameState` on the client becomes a local folder with default values, so the HUD still renders.
- **Missing models are generated.** `MapBuilder:FillMissing` checks a hand-built `Workspace.Map` and builds simple part-based versions of anything missing (each one logged with `[SWW]`):
  - the FrozenStarPlaza, the CenterTree, or the entire Plots folder;
  - per plot: Base, PlayerSpawn, Gate/UnitSpawn, Sign, Collector, Barracks, every `Button_<id>` and every machine in `Items`.
  - ServerStorage.Models overrides already fell back to generated units, decor, cosmetics and the sleigh.
- **Sound ID 0 is skipped silently.** `Util.MakeSound` returns nil for placeholder IDs with no warning, and every caller handles nil (verified).
- **Every system is wrapped and logs clearly.** The new `Shared/Safe` module provides `Safe.Log` (`[SWW] <System> (<file>): <error>`, the same message at most once per 10 s), `Safe.Call`, `Safe.Loop`, `Safe.WaitFor`, `Safe.Require` and `Safe.NullModule`.
  - Main and ClientMain use it for every load, Init, Start, PlayerAdded and PlayerRemoving.
  - All background loops are now `Safe.Loop`, so one bad tick can't kill a loop: production, unit spawner, AI, quests (×2), daily badge, world events and twinkle.
  - The round loop restarts itself if it ever crashes.
  - Every existing `warn("[X] …")` now reads `[SWW] X (Folder/File.luau): …`.
- Checks: compile ✅, luau-lsp 0 ✅, selene 0 ✅, TestHarness 238/238 ✅.

## Step 3: Debug tools

- `Config.Debug` is now a table: `Enabled` (ships **false**), `StudioOnly` (default **true**, so debug effects never apply on live servers even if left on), `Intermission = 5`, `FreeCash = 100000`, `InstantSpawn`, `Overlay`, `Admins`, `MaxSpawnPerCommand`. `Config.IsDebug()` is the single switch.
  - Intermission drops to 5 s (RoundManager).
  - Free cash is added at round start (TycoonManager).
  - Units leave the gate every 0.1 s (UnitManager).
- New **DebugManager** (server):
  - Chat commands: `/cash [amount]`, `/spawn elf 10` (aliases elf / snowman / archer / rider / krampus; respects the server unit cap), `/endround`, `/skipintermission`, `/overlay`, `/help`.
  - They're registered as `TextChatCommand`s, so they don't show up in chat, with a `Player.Chatted` fallback and a dedupe so a command never runs twice.
  - **Only you can use them:** anyone in a Studio playtest, otherwise the owner of a user-owned game or the UserIds in `Config.Debug.Admins`. Everyone else's commands are ignored silently.
  - Publishes `UnitCount` and `ServerFPS` to `GameState` once a second.
- New **DebugOverlay** (client): a small top-centre bar showing `FPS 60 (srv 60) • Units 42 • Playing 8:31 • Controller: Alice`. FPS is colour-coded (green ≥ 50, yellow ≥ 30, red below). It's on by default when debug is active, and toggled per player with `/overlay`.
- New test: debug ships disabled and Studio-only. Now **23 tests, 242 checks**, all passing on the luau runtime.

## Step 4: Performance (measured, not guessed)

New `tools/run_sim.py` and `tools/mock/roblox_mock.luau` run the **real** MapBuilder and UnitAI code on the luau runtime, using a Roblox mock (full CFrame matrix math, Instance tree, tags). `tools/check.sh` now runs both.

| Hot path | Before | After |
|---|---|---|
| **UnitAI** (150 units, 8 teams, 60 s simulated) | O(n²) nearest-enemy loop at 5 Hz, MoveTo every unit every tick | **10 Hz**; **spatial grid** (cells ≥ aggro range, 3×3 lookup, splash uses it too): **5.7%** of all-pairs checks; **avg 0.6 ms / worst 1.5 ms per tick** on the plain luau CLI; MoveTo **18/tick instead of 150** (only when the destination changes > 1.5 studs or every 3 s) |
| **Unit models** | built from ~30 parts for every spawn, destroyed on death | **pooled**: dead models are parked and recoloured for the next unit of the same type and skin (max 40 per type). HP lives in the unit record and the Humanoid's Dead state is disabled, so models can be reused |
| **Health bars** | a network write on every hit | redrawn once per AI tick, only for units that were hit |
| **CaptureZone** | read `Root.Position` for every unit | reuses the AI's cached `unit.Pos` |
| **MapBuilder** (measured) | 10,931 parts, 535 PointLights, 2,902 bulbs | **8,502 parts** (about 7,300 in Workspace, since unbought machines and buttons wait in ServerStorage), **275 PointLights**, 1,702 bulbs, 993 `Detail` parts hidden on Low. Changes: `PointLightEvery` 8→16; wider fence, path and roof light spacing; fewer path candy canes, outer-ring trees, random canes and snowdrifts; fewer tree ornaments |
| **Unit particles** | every unit emitting | **distance + budget culling** on the client every 0.5 s. Per preset: Low none; Medium 40 emitters within 90 studs; High 90 within 160 |

- `Config.Units.GlobalCap` 90 → **150** and `AIStep` 0.2 → **0.1**.
- New test: the graphics presets scale Low ≤ Medium ≤ High, and the 150-unit / 10 Hz config is locked in (24 tests, 259 checks).
- **Not verified:** real 60 FPS on phones needs a device. The overlay (Step 3) shows FPS and server FPS live, and Auto quality steps down below 40 FPS.

## Step 5: Gameplay polish (first Play)

- **The first fight always happens.**
  - **Decision:** neutral **Snow Goons** (`Config.Neutral`) guard the Frozen Star Plaza on servers with fewer than 3 players. 3 spawn 5 s into the round, then 1 every 25 s up to 5.
  - They're weaker elves (60% HP and damage), never score, and block capture until you clear them.
  - Shown in the capture bar and overlay as "Snow Goons". The tutorial's last step now says to beat them.
  - Simulated (`tools/run_sim.py solo`): 3 starter elves reach them and land the first hit **about 8–11 s after spawning** (it varies with random spawn spots), and win.
- **First 90 seconds, timed:** join → ≤30 s intermission (5 s with debug) → tutorial arrow to the Conveyor (25) → collector pays the pre-filled 60 → recruit elf (30) → march → first fight about 25 s into the round. **That's about 60 s from joining.**
- **Stuck, spinning, not walking:**
  - MoveTo is issued once per real destination change (no more per-tick re-targeting jitter).
  - Units only turn to face a target when it's more than ~25° off.
  - The stuck check now also covers units inside the plaza and hops them 4 studs toward their goal.
  - Units whose model was removed are cleaned up.
  - The Humanoid can't enter Dead, FallingDown, Ragdoll, GettingUp etc.
  - Darts can't hit a recycled model.
- **Phones:** the pop-up window now fits between the Roblox top bar and the bottom menu (its bottom used to sit under the menu buttons on short screens). It re-fits when the screen resizes. This adds to the stage-4 thumbstick-safe layout and safe insets.

## Step 6: Final docs

- `STUDIO_TEST_STEPS.md`: a numbered **15-minute Studio test plan**: setup, a solo first-play timeline (0:00 to 5:00), 3-player tests, phone emulation and the pass criteria.
- `BUGS_FIXED.md`: all 49 bugs fixed so far, with how each was found and fixed.
- README: new "Offline checks" and "Debug mode" sections.

### Still risky (needs a real Studio session)
1. **Humanoid movement and physics aren't simulated.** The mock moves units in straight lines. That units stand, walk, climb the 0.1-stud plaza edge and follow `MoveTo` on real Humanoids (non-colliding root + R15 HipHeight) is the biggest unverified assumption. If units float, sink or don't walk, set the root's `CanCollide = true` in `UnitFactory.newRig`.
2. **Pathfinding** on the generated map hasn't run. Units fall back to a straight route if it fails (logged).
3. **Rendering cost on phones** isn't measurable here. Expect about 7,800 parts and ~220 PointLights in Workspace (fewer on Low). Use the overlay and Auto quality.
4. **TextChatCommand** registration for debug commands relies on the default `TextChatCommands` folder. The `Player.Chatted` fallback covers legacy chat.
5. **Default emotes** (`Humanoid:PlayEmote`) may not play for every avatar.
6. **Pooled units** keep their Humanoid alive with the Dead state disabled. If a Humanoid still dies (e.g. the engine destroys parts below `FallenPartsDestroyHeight`), the unit is cleaned up on the next AI tick.
7. **DataStore session lock, receipts and teleports** can only be fully tested on a published place.

## Trees upgrade

Every tree was rebuilt in a chunky, classic Roblox style by a new `TreeBuilder` module. See the README "Trees" section and `docs/screenshots/tree-*.png`.

- **CenterTree (Frozen Star Plaza showpiece, 120 parts).**
  - 7 cone tiers (`Config.Trees.CenterTiers`), each made of 4 wedges, with a slight seeded offset and twist per tier.
  - Snow caps on every tier, and a thick trunk on a snow mound.
  - A warm spiral of 18 twinkling bulbs. Only 3 of them have PointLights.
  - 12 red/gold/blue ornaments, 5 hanging candy canes and 5 presents at the base.
  - A big star with a slowly pulsing PointLight, plus sparkle particles.
- **4 giant-tree varieties**, each built once as a template and cloned: TallPine (38 parts), RoundSpruce (8), DecoratedTree (39), FrostedTree (21). Each clone gets a seeded scale, rotation and tint.
- **Placement:** seeded groves between plots and around the rim. 51 trees, replacing the old 8 giant trees and the ring of 20 plain trees.
  - Every spot is checked against the plaza, plots (buy buttons, gates), paths and other decor.
  - The plot yard trees are now DecoratedTrees.
  - The old present piles under the center tree are now part of the CenterTree model.
- **Client (`AtmosphereClient`):**
  - Per-tree detail level by distance and preset: bulbs, ornaments and tree lights hidden on Low and on far trees; filler tiers hidden on Low.
  - Wind sway on top tiers near the camera, using one looping tween per part. It starts and stops by distance.
  - Star pulse, and a warm twinkle palette for tree bulbs.
- **Measured** (`run_sim.py map`): the map is **9,010 parts** (was 8,502) with **240 PointLights** (was 275). Trees account for 2,183 parts and 33 PointLights. Bulbs total 1,371 (was 1,702), because the old 90-bulb spiral strands are gone.
- **Verification:**
  - `run_sim.py map` now asserts the part budgets, the tree placement (oriented-box test against every plot, path and plaza part) and that no two trees overlap.
  - The mock gained `Clone`, `ScaleTo` and `WorldPivot`.
  - New `run_sim.py trees` mode and tree views in the preview viewer.

**Decisions**
- **Why 4-wedge cross tiers:** each side shows a clean triangle with a vertical gable "wall", which reads as a classic paper Christmas tree from every angle, for 4 parts a tier. Each tier is ~2× the step between tiers tall, so the next tier sits on its shoulders and every tier shows a skirt. (The first try had parallel slopes: each tier swallowed the one above, including its snow and ornaments.)
- **Decorations go on the visible gable walls**, slid sideways so the tier below doesn't hide them.
- **Snow caps keep the tier's full side width** (only depth and height shrink), so the snow covers the whole top band of each side.
- **Real lights stay low:** 4 on the CenterTree, 1 per DecoratedTree star, none on other trees. Everything else glows with Neon.
- **Sway is client-side only** and limited to trees within 100/160 studs (Medium/High), so the server never moves parts.
- **Preview viewer fix:** wedge triangles were wound inside-out (back-face culling hid their faces). This also affected roofs in earlier renders. Fixed in `tools/render_preview/viewer.html`.

## Two new units (7 total)

- **Nutcracker Soldier** (💂, 200 cash, 2 slots, 430 HP, 16 dmg / 1.2 s, speed 11). An armored front-liner.
  - **Counters:** beats Elves and Archers (×1.5). Its wooden armor takes only ×0.6 damage from elf pokes and ×0.7 from darts. Loses to Krampus (×1.6) and Ice Witches.
  - **Model:** 42 parts. Black bearskin hat with a gold plume, red coat with gold trim and buttons, team sash and epaulettes, white pants, black boots, a sabre, painted smile, rosy cheeks and a hinged jaw. Plus a tiny gold sparkle trail.
  - **Animation:** legs, arms and jaw are Motor6D joints. The client plays a stiff, straight-legged march and a double jaw clack with a wooden "clack" sound on every attack. Only nearby units animate: 50 / 100 / 140 studs on Low / Medium / High.
  - **Royal Guard skin:** a golden cosmetic, unlocked at 5 wins, in a new **Unit Skins** slot in the shop. Same stats.
- **Ice Witch** (❄️, 190 cash, 1 slot, 60 HP, 14 dmg / 1.8 s, range 28: the longest). A fragile ranged caster.
  - **Ice bolt:** slows the target 30% for 2 s (`Config.Units.Slow`). It never stacks or refreshes, and the target is immune for 3 s after the slow ends.
  - **Counters:** beats slow tanks (Brute, Nutcracker ×1.7). Riders (×1.8, a charge one-shots her) and Elves (×1.6) beat her.
  - **Model:** 28 parts. Pale blue skin, white and icy-blue robe and cape, crystal crown, long white hair, snowflake staff with a glowing tip. Frosty mist at her feet; ice-shard hit effect and a chime.
- **Unlock order:**
  - Elf, then Brute (Present Wrapper), then **Nutcracker** (Cookie Oven), then Archer (Cookie Oven), then **Witch** (Reindeer Stable), then Rider, then Krampus.
  - Building a machine that unlocks units now shows a "🔓 New unit unlocked!" toast.
  - Debug `/spawn nutcracker` and `/spawn witch` work.
- **Tests:**
  - TestHarness: +3 tests. Seven units in a clean unlock order, the new roles and counters, and the slow rules (no stacking, immunity, at most 40% slowed under constant fire, MaxAmount cap). 348 checks pass.
  - AI benchmark: now runs all 7 types and asserts that ice bolts and jaw clacks happen. It also builds every unit and skin and checks the 45-part budget.
  - Benchmark results: avg **1.0 ms** per AI tick (was 0.68). The witch's 32-stud aggro searches a 5×5 grid instead of 3×3; pair checks are 11% of all-pairs.

**Decisions**
- **Armor as counter values below 1.** This uses the existing counter table, so there's no new damage path to secure or test. The Barracks "weak vs" list only shows multipliers above 1.
- **The slow is applied when the bolt lands**, using the bolt's arrival time, and only to movement speed. Attack speed is unchanged: a slow that also cut DPS would make two witches too strong against tanks.
- **Client-only animation through Motor6D.Transform.** The server never moves joints, so 150 units cost the server nothing extra. Pooled models are re-detected when they respawn.
- Witches unlock with Riders (Reindeer Stable) for now. The tycoon rework in the next change moves unlocks onto the new items.

## 20 upgradable items per workshop

- **20 items in 4 tiers of 5**, each with **levels 1–3** (`Config.Tycoon.Items`):
  - **Production:** Conveyor, Toy Maker, Present Wrapper, Cookie Oven, Candy Cane Press.
  - **Income:** Hot Cocoa Stand, Gift Shop, Elf Bunkhouse, Sleigh Loading Dock, Reindeer Stable.
  - **Army:** Barracks (+3 slots per level), Krampus Cave (unlocks Krampus, +5% Krampus damage), Snowman Forge (+8% Brute health), Naughty List Vault (+5% cash, unlocks Rebirth), Training Yard (+4% damage).
  - **Magic:** North Pole Generator (+10% cash), Star Beacon (+8% spawn speed), Aurora Tower (plaza heal 0.4% HP/s), Santa's Office (+15% round rewards), Christmas Tree Throne (+2% to everything, plus a floating crown).
  - All values are per level; Lv3 = 3×.
- **Buying and upgrading:** the item's glowing button builds it (Lv1). The same button then upgrades it ("⬆ Lv2 🍬…"), and so does the new 🔧 **Workshop** panel (`BuyUpgrade` remote, now taking an item id).
- **Server validation** (`TycoonManager:TryBuyLevel`): round running, own plot, unlock order (`GameMath.NextLevel`: strictly the previous item first), cash, a per-player cooldown (`PurchaseCooldown`, 0.35 s), and the remote rate limit.
- **Prices:** ~1.32× per item, an extra **1.6× jump per tier**, and **1.6× per level** (`CostCurve`, `LevelCostMultiplier`). Every price is tested against the curve.
- **Buffs** are added up and then clamped by `BuffCaps`: income +50%, damage +15%, health +15%, spawn speed +30%, army slots +9, and so on. A maxed army is at most ~1.32× as strong as a fresh one.
- **Models** (new `ItemBuilder`):
  - Built **on demand** when bought or upgraded, and swapped on upgrade. Nothing is pre-built.
  - 16–24 parts at Lv3 (budget 30). Lv2 is 8% bigger with twinkling bulbs; Lv3 is 16% bigger with a gold star and trim.
  - Small details are tagged `Detail` (hidden on Low). A floating billboard shows the name and ★ level.
  - Hand-built overrides: `ServerStorage.Models.Items.<Id>`, `<Id>_Lv2`, `<Id>_Lv3`.
- **Plot layout:** 20 slots (`ItemBuilder.SLOTS`) in columns at |x| 26 / 38, rows 13 studs apart. The Conveyor feeds the collector. The Throne sits in a back corner.
  - The centre walkway from the gate stays clear.
  - The Barracks building moved back 2 studs. The left yard tree and the plot snowman were removed to make room.
  - `run_sim.py map` checks that no item, button or building overlaps.
- **Workshop Level 1–6** (from the total of all item levels):
  - Each level adds house decorations: wreaths, more lit windows, a second smoking chimney, a bell tower (bigger roof), then a golden star and roof trim.
  - It's shown on the plot sign and in the Workshop panel.
- **Effects wired in:**
  - Unit HP and damage multipliers at spawn (UnitManager).
  - Spawn delay.
  - Aurora heal loop, once a second.
  - Round reward multiplier (RoundManager).
  - Unit cap and income, synced to player attributes (`ItemLv_<id>`, `WorkshopLevel`, `IncomePerTick`, `Buff_<key>`).
- **Unit unlocks moved onto the new items:** Brute → Present Wrapper, Nutcracker → Cookie Oven, Archer → Candy Cane Press, Ice Witch → Hot Cocoa Stand, Rider → Reindeer Stable, Krampus → Krampus Cave.
- **Removed:** the Upgrade Station item and the Speed / Value / Capacity upgrades. They're replaced by the item levels: the Barracks for army slots, the Generator, Vault and Throne for income. Production ticks are a fixed 1.5 s.
- **Tutorial:** points at the first 3 items (Conveyor, collect, Toy Maker, Present Wrapper), then the army and the plaza.
- **Rebirth** resets all 20 items, their levels, buttons, the house decorations, buffs and cash.
- **Tests:**
  - TestHarness: 32 tests, 629 checks. New ones cover 20 items / 4 tiers / unlock chain, cost scaling, unlock order and max level, buff stack caps, workshop level, the rebirth reset state, benefit text, a first-30-seconds sim (3 tutorial items + first unit) and a 10-minute pacing sim.
  - New `run_sim.py tycoon`: runs the **real TycoonManager** on a generated plot. It covers locked and unaffordable buys, the cooldown, Lv1–3 model swaps without duplicates, buttons, max level, Workshop Lv6 decor, the unit cap, rebirth clearing everything, and no buying between rounds.
  - `run_sim.py map` builds all 20 items × 3 levels (part budget, billboard, Detail tags, footprint inside the plot, no overlaps).
- **Measured:**
  - Map at round start: **7,659 parts / 184 PointLights** (was 9,010 / 240, including ~1,200 stored machine parts).
  - A maxed plot adds 371 parts, so all 8 maxed is ~10,600.
  - AI benchmark with all 7 unit types: 1.0 ms avg per tick.
- **Renders:** new `items` and `units` gallery exports. `docs/screenshots` has `items-t1…t4`, `items-levels`, `units`, `unit-nutcracker`, `unit-witch`, plus refreshed map views (plot 1 shown maxed).
  - The preview viewer can now switch off its stand-in point lights per view (they were far brighter than the in-game ones).
  - The forest's seeded layout changed because each plot now plants one yard tree instead of two. It's still identical on every server.

**Decisions**
- **"About 1.6x per tier":** I applied 1.6× as the jump between tiers *and* between levels. On its own, a flat 1.6× per tier would make tier 4 only ~4× tier 1, and everything would be bought within a few minutes. The steady 1.32× step between items keeps the 10-minute round paced: tier 2 at ~0:50, tier 3 at ~2:20, tier 4 at ~7:30 for a player who puts everything into the tycoon, and maxing all 20 takes more than one round.
- **Build models on demand instead of storing 3 levels × 20 items × 8 plots.** That would have been ~10,000 template parts in memory, and swapping models keeps every level visually distinct.
- **One button per item that becomes its upgrade pad**, so upgrades work the classic tycoon way: walk and touch. The panel is for convenience and for phones.
- **Combat buffs are small and capped** (+15% damage / health) and only apply to units at spawn, so a mid-fight upgrade can't change a unit's numbers. Rebirth doesn't touch units already on the field.
- **Krampus is now reachable earlier** (Krampus Cave is item 12, ~2:40 for a focused player). He still costs 520 and 3 slots, and Archers / Nutcracker armor still counter him and his targets.

### Risky: test these in Studio
1. **`Model:ScaleTo` on generated items** (Lv2 / Lv3 sizes). If it errors, the item stays Lv1-sized (pcall), but check that the billboard sits above the model.
2. **Motor6D animation on server-owned units:** the Nutcracker march and jaw are set via `Transform` on the client in `Stepped`. Check they animate and that units still walk (the joints are massless, with no collisions).
3. **Item swap + `popIn` on upgrade:** the new model rises from the snow each level. Check there's no flicker or player getting stuck when an upgrade rebuilds a solid model under someone.
4. **Workshop panel on a small phone:** 20 rows plus the rebirth card must scroll, and the button text must fit (it uses TextScaled).
5. **Buff numbers in real fights:** Aurora heal + Training Yard on a maxed plot vs a fresh player.

## "Ultra good" pass

### Part 1: world art
- **Workshop houses:**
  - A bigger roof: wood gable with a deep front/back overhang and a thick snow layer on top.
  - Red-and-white candy-cane corner posts and candy trim along the front eave.
  - Snow piles around the house, warm porch lamps by the door, and taller chimneys with smoke.
  - The Workshop Level decor moved up to match the new roof.
- **Ground:**
  - 24 soft snow-colour patches and 10 reflective ice patches, placed only on clear ground.
  - A cobblestone **footpath ring** (radius 96) linking every plot path, with 16 lanterns; every 2nd has a real light.
- **Plaza** (radius 42 → **46**):
  - The capture circle is now two glowing bands, a bright outer one and a soft inner one.
  - A raised marble curb surrounds it.
  - 8 candy-striped marble **pillars**, each with a glowing orb (real light) and a hanging banner.
  - The bands, orbs, orb lights and banners all tween to the controller's colour (CaptureZone now recolours lights too).
  - The old lamp posts were removed.
- **Budgets** in `Config.Map.Budget` (max 9,000 parts, 215 PointLights, 40 emitters at round start), enforced by `run_sim.py map`.
  - Now: **8,270 parts / 196 PointLights / 26 emitters** (was 7,659 / 184).
  - Ground counts are in `Config.Map` (SnowPatches, IcePatches, FootpathLanterns, FootpathLightEvery).
- The roof overhang is kept to the house's width so it never covers the tier-1 item slots (the layout check caught it).

### Part 2: centre-fight drama
- **Final minute** (`Config.FinalMinute`):
  - When 60 s are left, a "FINAL MINUTE!" callout plays and capture points count **×2**.
  - The music speeds up to ×1.12.
  - The sky turns red-gold: a local ColorCorrection tint, a warm OutdoorAmbient and a red-gold aurora.
  - A pulsing "⏰ FINAL MINUTE • POINTS x2" badge sits under the timer.
  - Debug: `/final` jumps there.
- **Plaza events** (`Config.PlazaEvents`): the first at 2:00, then every 95–135 s. Never the same twice in a row, and none in the last 45 s. Debug: `/event giant|rain|blizzard`.
  - **Frost Giant** (`Config.Bosses.FrostGiant`, new 30-part ice-golem model with a big boss bar):
    - A neutral boss that attacks **every** army: 22 DPS plus splash. HP is 1,600 + 450 per player.
    - It counts as 5 units for plaza control.
    - It stomps away after 75 s.
    - The top damage dealer gets 🍬600 and 15 points ("GIANT SLAYER!"); everyone else who hit it gets 🍬150.
  - **Present Rain:** 16 gifts fall into the plaza over 10 s, 🍬60 each (no PointLights, so phones stay happy).
  - **Blizzard:** moved into the event rotation (it was a single random time per round).
- **Callouts** (new `CalloutUI` and `Callout` remote):
  - Big centre text with a scale-pop and tilt, a sound, and confetti (on you for your own callouts, plus a small shake).
  - Events: "MERRY CAPTURE!", "STAR STOLEN!", multi-kills within 3 s ("DOUBLE ELF RUSH!", "TRIPLE KRAMPUS SMASH!", "MEGA FROSTBITE!", …), "FINAL MINUTE!", "FROST GIANT!", "GIANT SLAYER!", "PRESENT RAIN!", "BLIZZARD!".
  - Queue of 3; small streaks are rate limited per player.
- **Per-round stats** for the results screen (Part 4): RoundKills, RoundCaptures, PlazaSeconds, RoundStreak. Lifetime BestStreak and GiantsSlain are saved.
- **Tests:** +4. Final-minute points, streak text, event picker (no repeats in 3,000 picks, weights respected, 3–5 events per round), Frost Giant stats and scaling.

### Part 3: first impression
- **Main menu** (new `MainMenu`, opens when the loading screen fades):
  - The camera slowly orbits the big tree.
  - Title, a pulsing **▶ PLAY**, **📖 HOW TO PLAY** (4 one-line steps) and **⚙ SETTINGS**.
  - A rotating tip (`Config.Tips`, 12 tips) and the round state plus players online.
  - `Config.Intro.ShowMenu` turns it off.
- **Intro flyover** (`CameraFX:IntroFlyover`) after PLAY: ~8 s, letterboxed.
  - Shots: the whole map from high up → a sweep around → past the tree's star → down to **your** workshop.
  - Captions: "8 workshops. 1 Frozen Star." / "Hold the plaza to score!" / "This is YOUR workshop!".
  - A **Skip ▶** button, and any key / tap / click also skips.
  - It respects Settings → Cutscenes and `Config.Intro.Flyover`.
  - The round-start pan doesn't fight it.
- **Tutorial:**
  - A "do this next" bar with a gold **NEXT ▶** badge, the instruction, a **step counter** (2/8) and a **progress strip**.
  - The current target gets a glowing **Highlight** (always on top) as well as the beam and bouncing arrow.
  - Two new steps: upgrade the Conveyor to Lv2 (teaches upgrade pads), then open the 🔧 Workshop panel.
  - It waits until the menu / flyover is done.
- **Loading screen:** rotating tips above the snow, a percentage in the status line, and a minimum of 4 s so it can be read.
- **Test:** every tutorial purchase (Conveyor, Toy Maker, Present Wrapper, first elf, Conveyor Lv2) is affordable within the first minute. Tips fit on one line.

### Part 4: progression and flex
- **25 achievements** (`Config.Achievements`, new `AchievementManager`):
  - Each watches one saved stat: Wins, RoundsPlayed, UnitsDeployed, EnemiesDefeated, TotalPoints, BestRoundPoints, BestStreak, GiantsSlain, Rebirths, BestWorkshopLevel, Level, DailyStreak, GiftsCaught, MVPs, and the tutorial.
  - Earning one gives XP + Snowflakes once, awards the Roblox badge when `BadgeId` is set (all `TODO(ID)`), unlocks achievement cosmetics, and shows a **toast** that slides in on the right ("🏅 Achievement unlocked!", rewards, x/25).
  - Checked every 4 s and after a profile loads; catch-up toasts are spaced out.
  - The Shop panel opens with an **Achievements** grid showing progress and ✅.
- **Cosmetics layer** (all cosmetic only; 3 new Robux options, everything else earned by play). Two new slots:
  - **Unit skins:** Candy Stripe Elves (level 8), Frostbound Brutes (earned by the "Giant Slayer" achievement), **Aurora Ice Witch** (Robux), plus the existing Royal Guard Nutcracker and Frost Krampus.
  - **Plot themes** (`PlotTheme` slot, `Config.PlotThemes`): Candy (level 5), Gingerbread (3 wins), **Frost Palace** (Robux). They recolour the house walls (and material), wooden roof, candy trim and plot floor; the original look is restored when unequipped or the plot is freed.
  - **Capture effects** (`ZoneFX` slot, `Config.ZoneEffects`): Candy Burst (level 6), Frost Nova (the "Plaza Champion" achievement), **Golden Stars** (Robux). They burst over the plaza when *you* capture it: coloured confetti, sparkles, and an expanding glowing ring on Medium/High.
  - New unlock type `Achievement`.
- **Results screen:** round **awards** cards for 🏅 MVP, ⚔ Most Kills and ⭐ Most Plaza Time (`GameMath.RoundAwards`: MVP is most points, then kills, then plaza time; no award for 0), each in the winner's colour and highlighted if it's you.
  - Personal rows for kills, best streak and time holding the plaza.
  - MVPs are saved.
- **Tests:** +3. 25 achievements valid, earning rules (met / unmet / never twice), round-award tie-breaks, and every cosmetic linked to a real unit, theme, effect or achievement. The logic-test runner gained an `Enum` stub; the unit-build check covers the new skins and the Frost Giant (30 parts).

### Part 5: sound and music system
- **`Config.Sounds` is the single list of named slots** for every sound: 35 slots across Music (5 layers), Ambient, SFX and UI.
  - Each slot has an `Id`, `Volume`, `Category` and an optional `Pitch` spread, with a comment saying what it's for.
  - New slots: MusicLobby, MusicFinal, MusicBoss, BigHit, UnitDeath, CashFly, ButtonDown, Achievement (plus the Part 2 drama sounds).
- **`/sounds`** (debug chat command) prints every empty slot with its category to Output and replies with a summary. `Config.EmptySoundSlots()` drives it.
- **`tools/check_sounds.py`** (now part of `check.sh`): every sound name used in the code (`:Play("X")`, `MakeSound`, `soundAt`, `Sound =`, Notify / Callout arguments) must have a slot, so a typo fails the build.
- **Dynamic music layers** (rewritten `MusicController`, mix rule in `GameMath.MusicLayerMix`):
  - All layers loop in sync from the start and only their volumes crossfade: Lobby in intermission; Calm in the round; + Battle when the plaza is contested; + Boss while a Frost Giant lives; + Final in the last minute (Calm dips under Boss/Final). Ending fades low for the fanfare.
  - The final minute speeds every layer to ×1.12.
  - Missing layers are skipped.
- **Pitch variation:** each 2D play gets `Util.RandomPitch(key)` (per-slot `Pitch`, or a category default of ±6% SFX / ±3% UI / 0 music) from a 3-voice pool, so overlapping repeats don't cut each other off. 3D one-shots (`Util.MakeSound`) get a fresh pitch too.
- **Buttons** now have a press hook (`Theme.OnPress` → "ButtonDown") as well as hover and click.
- **Test:** +1. Slot shape and categories, `/sounds` reports the placeholders, the pitch maths, and the music mix for intermission / quiet / contested + final + boss.

### Part 6: feel
- **Hit-stop + impact on big hits** (≥ `BigHitDamage`, within 70 studs):
  - A 70 ms freeze of the local toy-soldier animation and a quick −3° FOV punch that springs back.
  - A white impact flash (skipped on Low), a shake, an expanding neon impact ring (skipped on Low) and the heavy "BigHit" thud.
  - Rate-limited to one every 0.25 s, and it never interrupts cutscenes.
  - Normal hits get a pitch-varied "Hit".
- **Death poofs:** a defeated unit puffs into snow and **presents burst out**: 3 on Medium, 4 on High (one in the team's colour), arcing up and out, bouncing down and shrinking away. Capped at 36 at once, none on Low, plus a pitch-varied "UnitDeath" pop.
- **Cash popups:**
  - Earned Candy Cash shows a green "+🍬 N" pop over your character.
  - 2–6 candies (1 on Low) arc into the cash counter; the counter bumps on arrival and "CashFly" plays.
  - On its own unscaled ScreenGui; rate limited.
- **Crunchy buttons:**
  - Every UI button squashes to 88% in 50 ms with a tiny tilt, springs back past 100% with a Back ease, and pulses its outline.
  - Plus a press sound (ButtonDown) as well as click and hover.
  - Your own 3D buy pads squash down and spring back with sparkles when you step on them (local only).

### Part 7: balance and safety
- **New balance sim** (`tools/run_sim.py balance`, part of `check.sh`): uses the real UnitAI.
  - Every unit fights every unit twice: at equal Candy Cash (900) and at equal army slots (8). Armies start 36 studs apart, as when two marches collide.
  - It asserts that every unit wins somewhere, every unit loses somewhere, and no unit beats everything.
  - It also sends the Frost Giant (4-player HP, 3,400) against a 16-slot army of each type; full armies of most types must be able to beat it.
- **Balance changes from the sim:**

  | Unit | Change | Why |
  |---|---|---|
  | Krampus | HP 850 → **720** | He won every equal-slot fight; at 240 HP/slot he's still the tankiest. |
  | Archer | damage vs Krampus ×1.6 → **×2.0**, cost 160 → **140**, HP 80 → **90** | Archers lost almost every fight. A charging Rider still one-shots one (91.8 damage). |
  | Snowman Brute | cost 130 → **150** | It won every equal-cash fight. |
  | Ice Witch | cost 190 → **165** | |

- **Result:**
  - Each unit now has wins and losses.
  - Still dominant in one mode only: Brutes win most equal-cash fights but lose 2–3 equal-slot ones, and Krampus is the reverse (loses to Brutes and Nutcrackers on cash).
  - Elves win nothing per slot but lots per cash, by design.
  - Ranged units fight best behind a front line, which a pure one-type fight can't show.
  - The Frost Giant shreds elf swarms, Witches and Riders, and gets beaten by Brutes, Nutcrackers, Archers and Krampus in 25–40 s (well inside its 75 s).
- **Event economy test:**
  - A whole Present Rain is worth ≤ 1.5 minutes of mid-game income, and the giant's cash ≤ 1 minute.
  - The giant's points are ≤ 30 s of holding the plaza, and the final minute is at most ×2.
  - Events are ≥ 90 s apart, and a blizzard or giant always ends before the next event.
- **Remote audit** (`tools/audit_remotes.py`, part of `check.sh`): all 15 RemoteEvents and 1 RemoteFunction must have exactly one RemoteGuard registration (player check, rate limit, pcall) and a `Config.RateLimits` entry. Handlers that take arguments must validate them. No raw `OnServerEvent` / `OnServerInvoke` is allowed anywhere.
- **Manual re-audit of this pass's new features:**
  - Callouts, achievements, round awards, final-minute points, boss rewards and Present Rain payouts are all decided on the server.
  - Present Rain gifts reuse the sleigh-gift touch check: the character must be within 12 studs.
  - Equipping a unit skin, plot theme or capture effect goes through `EquipCosmetic`, which checks the slot and ownership. Capture effects are read from saved data on the server, never sent by the client.
  - Known and accepted: firing `TutorialDone` early grants the one-time tutorial XP and the "Elf in Training" achievement (50 XP + 5 Snowflakes, once per account).
- **Budgets re-checked:**
  - Map: 8,270 parts / 196 PointLights / 26 emitters, within `Config.Map.Budget`.
  - Every unit model ≤ `Config.Units.MaxPartsPerUnit` (46), so 150 units ≤ ~6,900 parts worst case.
  - UnitAI averages ~0.9 ms per 10 Hz tick for 150 units.
  - The Frost Giant is one extra unit outside `GlobalCap`.

### Finish: docs and renders
- **README:** new unit numbers, sections for plaza events / final minute / callouts and achievements / cosmetics, the 35 sound slots with music layers and pitch variation, the new offline checks (`balance`, `check_sounds.py`, `audit_remotes.py`), updated performance numbers and the new debug commands (`/event`, `/final`, `/sounds`).
- **STUDIO_TEST_STEPS.md:** now a 20-minute plan that covers the main menu, intro flyover and skip, the 8-step tutorial, callouts, hit-stop, death presents, cash fly-ups, every plaza event, the final minute, themes, skins, capture effects, achievements, results awards and phone layout.
- **Preview renders:** re-rendered overview, plaza, workshop and top views with the new world art. New: `preview-themes.jpg` (Candy, Gingerbread and Frost plots next to a normal one) and `units-skins.jpg` (Candy elves, Aurora witch, Frostbound brute and the Frost Giant). `tools/run_sim.py export` now paints themes on plots 2–4, and the unit gallery includes the skins and the giant.

## Perfection pass
Every system was reviewed again, file group by file group, and each finding was checked by a second engineer before being fixed. Fixes:

- **Saves and money**
  - Shutdown waits for saves that are still running, so the last player's progress and session lock aren't cut off.
  - A save that failed to load can no longer overwrite the real save.
  - Game passes bought in-game are granted immediately instead of after a rejoin, and the thank-you toast shows the item's name.
  - The global leaderboard is only written from saves that actually loaded.
  - Join Friend works. It used to read the first value of `GetPlayerPlaceInstanceAsync` as "success", so it always failed.
- **Achievements**
  - A returning player whose old save meets many goals gets two toasts plus a "+N more" note instead of a flood.
  - Each toast shows its own count (10/25, 11/25 …).
  - Toasts wait until the main menu closes.
- **Plot themes:** a saved theme is painted when the profile loads, not only when you equip it.
- **Capture callouts**
  - A plaza flipping through a tie, the Snow Goons or the Frost Giant no longer repeats MERRY CAPTURE.
  - A retake within 10 s of losing the plaza is quiet.
  - The tie and Snow Goons notices are rate-limited.
  - The ring recolour is set once instead of tweening 116 parts on the server.
- **Pseudo team ids:** the Snow Goons and the Frost Giant now use the owner ids `-1000001` and `-1000002`. The old ids, -1 and -2, are the UserIds Studio gives local test players, which merged Player1 into the goons and Player2 into the giant. A test checks the new ids stay out of that range.
- **Frost Giant**
  - Attack range is measured on the ground. Measured in 3D, the giant's tall body kept elves out of range, so they could never hit it.
  - Its health bar stays on top.
  - `BossAlive` clears the moment it dies.
  - It can't spawn in the last 80 s, so it can never block the final minute or vanish without a reward.
  - The Frost Breaker text now says what is counted.
- **Units:** the Aurora Tower heal only applies inside the plaza. Avatar hats come back after you unequip a game hat.
- **Camera:**
  - The victory cutscene and respawn no longer take the camera from the open main menu.
  - Spectating or respawning during a cinematic stops it cleanly.
  - Changing a setting before saved settings arrive no longer throws them away.
  - Tutorial step 2 highlights the collector pad.
- **UI and effects:**
  - The FINAL MINUTE badge moved off the plaza panel title, and it, the toasts and the new-player guide path wait for the main menu.
  - Callout outlines fade with the text.
  - Sound effects respect the mute setting and skip empty slots.
  - Emitters are pooled per position, so bursts no longer all appear at the last hit.
  - Music layers start together after they load.
  - The final-minute sky also applies when you join during the final minute.
  - Death bursts are lighter on Low.
  - Cash fly-ups follow the UI scale.
  - The PLAY button keeps pulsing after a hover.
  - Results no longer say "1st" in a round nobody won.
- **Rounds and debug**
  - Intermission goes back to Waiting when players drop below the minimum, instead of flickering.
  - `/final` only works during a round.
  - The `CustomLighting` opt-out keeps your Atmosphere.
- **Sounds:** IDs pasted as plain numbers now work. The sound test no longer fails once you fill in real IDs.
- **World art:**
  - The Workshop Lv6 gold roof strips follow the roof.
  - The ridge lights sit above the snow.
  - Path ends, snow and ice patches and the Throne carpet no longer z-fight.
  - The plaza curb has gaps at the 8 entrances.
  - The Lv2 Conveyor bulbs are visible.
  - The map's fixed random seed no longer makes every server's plaza events identical.
- **Numbers:** the map is now 8,061 parts and 191 PointLights. All checks pass (TestHarness, map, tycoon, AI, solo and balance sims).
