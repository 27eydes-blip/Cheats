# QA Report: Santa's Workshop Wars

**Update:** the real toolchain was installed later: luau-compile, luau-lsp with Roblox types, selene and the luau runtime. All of them pass, and MapBuilder and UnitAI have been executed against a Roblox mock (CHANGELOG "Make it actually work"). The original notes follow.

There was **no Luau compiler or Roblox Studio** in the environment where this was first written. Instead, quality came from these checks:

1. A block/bracket balance checker run on every file after every change (all 40 Luau files pass).
2. A cross-module check that every `S.X:Method()` / `Client.X:Method()` call targets a function that exists.
3. Five independent line-by-line audits by separate reviewers:
   - first pass: server, client;
   - QA pass: server core, server gameplay, client UI.
4. `ServerScriptService/Tests/TestHarness`: 24 tests and 259 checks on the pure logic, run on Play in Studio. **Update:** this suite now also runs outside Studio on the real luau runtime, and all checks pass. See `tools/check.sh`.
5. Hand-traced execution of every main flow (below).

## Flows traced end to end
| Flow | Path | Status |
|---|---|---|
| Boot | Main → Remotes.Setup → Init in order (MapBuilder first) → Start → existing players | ✅ every Init/Start is in `pcall`; a missing Map/Plots warns instead of hanging |
| Join | DataManager (leaderstats, lock + load in background) → Round/Tycoon/Unit state → PlotManager.AssignPlot → (Playing) StartRoundFor → CharacterDecor | ✅ late profile → `ProfileLoaded` pays the stocking and refreshes rebirth info |
| Tycoon | buttons shown only while Playing → owner touch (alive, ≤10 studs, 1 s debounce) → `TryBuyItem` (`GameMath.Spend`) → clone machine → refresh buttons | ✅ |
| Cash | production 4 Hz → `IncomePerTick` (value, rebirth, 2x pass) → collector; collect only while Playing, standing on the pad | ✅ |
| Units | BuyUnit (guard, type, round, plot, unlock, queue room, per-unit spend) → spawner (slot cap, hard cap, global cap, SpawnTime) → waypoints → AI 5 Hz (counters, charge, ranged, splash) → Damage → Kill (credit) → destroy → Compact | ✅ |
| Capture | 1 Hz: count units in the circle → `ComputeController` (empty/tie = nobody) → +1 point → star, ring and sparkles repaint → ZoneUpdate | ✅ |
| Round | Waiting → Intermission (ready-up skip) → BeginRound (clear, reset, start tycoons once each, teleport, events) → 600 s → EndRound (cleanup steps in `pcall`, winners, crowns, per-player rewards in `pcall`, RoundResults) → celebration → loop | ✅ the loop survives errors |
| Leave mid-round | units cleared → tycoon state freed → plot reset and handed to a waiting player (teleported) → points / ready removed → quests → global board write → final save releases the lock | ✅ |
| Death / reset | CharacterAdded → teleport to plot (Playing) → redress (appearance or 6 s fallback); spectate camera kept | ✅ |
| Data | load: `UpdateAsync` lock (polls up to 45 s; a stale lock >150 s is taken over) → reconcile defaults; saves serialized, `wrote` flag, 3 retries; autosave 60 s; BindToClose releases the lock; failed load → defaults with saving off, and once-per-player rewards blocked | ✅ |
| Robux | ProcessReceipt waits for the profile → dedupe by PurchaseId → record + Gift Bank → **save first** → grant; passes re-verified with `UserOwnsGamePassAsync` | ✅ |

## Exploit and edge cases
- All 15 client→server remotes and `GetShopData` go through **RemoteGuard**: a real player in the game, a per-remote rate limit, `pcall`, and logging of spammers. Every handler type-checks its arguments.
- Cash can't go negative (`GameMath.Spend` rejects negative, NaN, infinite and string costs). Units can't exceed per-player, hard or global caps.
- Spam: purchases have no yields between check and change, plus a pad debounce, so they can't duplicate. Quests can't be double-claimed. Receipts are deduped.
- Faked touches: buy pads (≤10 studs), the collector (must be standing on it) and gifts (≤12 studs) check the character's real position.

## Known risks (need Studio / device testing)
1. **Never executed.** Expect a few small runtime errors on the first Play. The Output names the file and line, and every system is isolated in `pcall`, so one error won't stop the rest.
2. **Humanoid-only unit rigs.** These use a non-colliding root with R15 HipHeight. Both reviewers believe they stand and walk; confirm in Play.
3. **Default emotes.** `Humanoid:PlayEmote("wave")` etc. may not play for avatars whose description lacks those emotes. The confetti burst still shows. Add your own emote animations if needed.
4. **Mobile 60 FPS** is unmeasured. Use the Low preset, Auto step-down and the LAUNCH.md device checklist.
5. **Hand-built map.** Follow the README naming exactly. `MapBuilder:Validate` warns about anything missing.
6. **Rebirth multiplier** accumulates for veterans (max 2x income). It's economy-only, but watch match fairness in analytics.
