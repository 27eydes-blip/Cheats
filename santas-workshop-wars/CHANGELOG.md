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
