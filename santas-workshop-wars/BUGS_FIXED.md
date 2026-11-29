# Bugs fixed

**88 bugs fixed** in Santa's Workshop Wars.

## How this pass was done

- The work ran in 7 phases: known gaps, a line-by-line audit, end-to-end flows, exploit protection, a TestHarness, a debug flag, and this write-up.
- All checks were static. Every file was read and linted with selene, with 0 parse errors (the only warnings are about Roblox globals selene doesn't know).
- The new TestHarness (`src/ReplicatedStorage/Shared/TestHarness.luau`) ran outside Roblox with `python3 tools/run-tests.py <luau-runner> (any program that runs a .luau file, e.g. a small mlua/Luau runner)`. Result: **161 passed, 0 failed**.
- **Nothing was run in Roblox Studio.** Physics, pathfinding, DataStores, UI layout and remotes have not been seen working. `STUDIO_TEST_STEPS.md` lists what to check.
- The per-area notes are in `.audit/` (A = rounds/units/capture/world events, B = economy/data/plots/remotes/shop/monetization, C = client UI, D = map/FX/decor).

---

## Phase 1: Known gaps

1. **Queued units lost without a refund at round end**: `UnitManager.luau`, `RoundManager.luau`.
   - Cause: units that were paid for but still waiting in the queue were deleted when the round ended, and the player got nothing back.
   - Fix: the queue is refunded into the player's Stocking, with a "Refunded!" toast. Round cash is wiped each round, and the Stocking is paid out at the next round start.
2. **Shop window ran off phone screens**: `ShopUI.luau`.
   - Cause: the window was a fixed 740 units wide. The UI scale never goes below 0.55, so a 360x640 or 390x844 portrait phone is only about 654 or 709 design units wide. The canvas height was also worked out by hand and came out short while the window tweened open.
   - Fix: the window now fits the screen. It is at most 740 wide, stays 12 units from each edge and is taller in portrait. The ScrollingFrame uses `AutomaticCanvasSize = Y`.
3. **Capture bar rebuilt every segment on every update**: `UIController.luau`.
   - Cause: each ZoneUpdate destroyed and recreated all the segments.
   - Fix: the bar keeps one segment per army and updates its size, colour, label and order in place, and only when the unit counts change. `ControllerName` and `ControllerColor` are nil-safe.

## Phase 2: Line-by-line audit

4. **Intermission flipped between Waiting and Intermission forever**: `RoundManager.luau`.
   - Cause: when the player count fell below MinPlayers during the countdown, the state toggled every second and the timer froze.
   - Fix: the countdown breaks out to a stable "Waiting" and starts over when enough players are back.
5. **Unit spawner died for good after one error**: `UnitManager.luau`.
   - Cause: the spawn step had no pcall, so one error stopped units leaving any gate for the rest of the server's life, while players kept paying.
   - Fix: the step is wrapped in a pcall that warns on error.
6. **Capture zone loop died if Broadcast errored**: `CaptureZone.luau`.
   - Cause: only `Tick` was protected. One error in the between-rounds Broadcast stopped all later scoring.
   - Fix: both branches run inside a pcall.
7. **World events loop died after one error**: `WorldEvents.luau`.
   - Cause: the sleigh, blizzard and notices ran with no pcall, so one error removed them from every later round.
   - Fix: the per-second body moved into `WorldEvents:Step()`, which is called through a pcall.
8. **CaptureZone:Init crashed when the map failed to build**: `CaptureZone.luau`.
   - Cause: it indexed a nil `MapBuilder.Map`.
   - Fix: it falls back to `Workspace.Map`. With no map at all, it warns and keeps the default centre and radius.
9. **Autosave re-locked the save after the player left**: `DataManager.luau`.
   - Cause: a save still running at leave time could finish after the final save and stamp this server's lock again, so the player's next server waited about 15 s or more.
   - Fix: the profile is cleared before the final save, and an ordinary save skips its write once the player is gone.
10. **Shutdown didn't wait for saves already running**: `DataManager.luau`.
    - Cause: BindToClose only counted players still in the server, so saves for kicked players could be cut off.
    - Fix: a global count of active saves, and BindToClose waits up to 25 s for it to reach 0.
11. **Leaving while data loaded leaked state and kept the lock**: `DataManager.luau`.
    - Cause: the load finished after PlayerRemoving had run.
    - Fix: if the player has already left, the load cleans up and only releases this server's lock.
12. **NaN or inf XP or Stocking broke the save for good**: `DataManager.luau`, `GameMath.luau`.
    - Cause: NaN passed the `<= 0` checks, and a NaN value can't be JSON-encoded, so every later save failed.
    - Fix: finite-number checks on AddXP, AddStocking, TakeStocking, SetStat and GameMath.AddXP.
13. **NaN cash could "afford" anything**: `GameMath.luau`.
    - Cause: `cash < cost` is false for NaN.
    - Fix: Spend rejects cash that isn't finite or is negative, and the level inputs to the income and cost formulas are clamped to 0 or more.
14. **Rebirth price and income multiplier were wrong for returning players**: `TycoonManager.luau`.
    - Cause: the attributes were set before the save loaded, so they used 0 rebirths.
    - Fix: they are set again when the profile loads.
15. **A duplicate receipt could lose a purchase**: `MonetizationManager.luau`.
    - Cause: a second ProcessReceipt for the same purchase said "granted" while the first one was still saving, and that save could then fail.
    - Fix: the duplicate gets NotProcessedYet while the first one runs, and the grant runs inside a pcall.
16. **A cash pack bought right after joining wasn't granted**: `MonetizationManager.luau`.
    - Cause: the profile wasn't loaded yet, and Roblox only retries a receipt on the next join or purchase.
    - Fix: the receipt waits up to 10 s for the profile to load.
17. **A broken Gift Bank value put NaN into round cash**: `MonetizationManager.luau`, `TycoonManager.luau`.
    - Cause: no NaN check.
    - Fix: bad values are rejected, and the amount is floored and checked again before it is added.
18. **Plot spawn connection leaked, and an existing character was missed**: `PlotManager.luau`.
    - Cause: the CharacterAdded connection was never disconnected. A player who already had a character when they were handled was never teleported to their plot.
    - Fix: the connection is disconnected on leave, and an existing character is handled straight away.
19. **Plot indexes had gaps on a hand-built map**: `PlotManager.luau`.
    - Cause: non-Model children of `Plots` were counted.
    - Fix: indexes count only the plots that were added.
20. **PlotManager.Init crashed with no map**: `PlotManager.luau`.
    - Cause: it indexed a nil map.
    - Fix: a nil check with a clear warning.
21. **One missing server module hung the whole server**: `Main.server.luau`, `ShopManager.luau`.
    - Cause: `WaitForChild` had no timeout, and the README's copy-by-hand table left out several modules.
    - Fix: `WaitForChild(name, 10)` plus a pcall around `require`. A missing module is warned about and skipped, and ShopManager copes when the monetization or event module is missing.
22. **Unrelated shop requests shared one rate limit**: `ShopManager.luau`.
    - Cause: ClaimDaily, EquipCosmetic, SaveSettings and TutorialDone shared one limiter, so a few outfit clicks could eat the daily claim or the last settings save.
    - Fix: each remote has its own limiter, using the numbers in `Config.RateLimits`.
23. **Tutorial beam never came back after a respawn**: `TutorialController.luau`.
    - Cause: the beam was only rebuilt if it already existed, and the arrow was rebuilt every 0.3 s while the character was missing.
    - Fix: one condition rebuilds the beam whenever it is missing or still attached to the old character.
24. **Spectate camera froze when the watched player respawned**: `SpectateController.luau`.
    - Cause: the camera kept following the destroyed Humanoid.
    - Fix: the controller follows the watched player's CharacterAdded. The connection is cleaned up when the target changes and on exit.
25. **Spectate could jump to a player who was leaving**: `SpectateController.luau`.
    - Cause: the leaving player could still be in the target list.
    - Fix: the leaving player is excluded.
26. **Spectate hint pointed to the wrong side**: `SpectateController.luau`.
    - Cause: the text said the Watch button was on the right, but it is on the left.
    - Fix: the text now says "on the left".
27. **Settings quality buttons were cut off**: `SettingsUI.luau`.
    - Cause: four fixed-width buttons didn't fit the row, so "High" couldn't be seen or tapped.
    - Fix: the buttons share the row width.
28. **The Daily panel leaked an endless tween each time it opened**: `ShopUI.luau`.
    - Cause: the pulse tween repeats forever and was never cancelled.
    - Fix: the tween is cancelled in the panel's cleanup.
29. **HUD sat under the Roblox top bar on phones**: `UIController.luau`.
    - Cause: the top-bar height was read only once, often while it was still 0.
    - Fix: the HUD lays itself out again when `GuiService.TopbarInset` changes.
30. **ViewportSize connection leaked when the camera was replaced**: `UIController.luau`.
    - Cause: the old camera's connection was never disconnected.
    - Fix: one connection, moved to the new camera.
31. **Capture-bar segments swapped places on ties**: `UIController.luau`.
    - Cause: the server's sort isn't stable, so armies with equal counts came in a different order every second.
    - Fix: the client sorts by count and then by UserId.
32. **One broken client module stopped the whole client**: `ClientMain.client.luau`.
    - Cause: `require` had no timeout and no pcall.
    - Fix: `WaitForChild(name, 10)` plus a pcall. A module that fails is skipped with a warning.
33. **Lamp posts and the global board used the raw plot count**: `MapBuilder.luau`.
    - Cause: plots clamp the count to 4–8 but the plaza didn't, so posts could land on unit paths and block them.
    - Fix: one clamped count is used everywhere.
34. **Decor ignored Config.Map.GroundY**: `MapBuilder.luau`.
    - Cause: trees, statues, the board and other decor were placed at Y = 0.
    - Fix: GroundY is added to those positions.
35. **Hand-built override models weren't anchored**: `MapBuilder.luau`.
    - Cause: only `PivotTo` was called, so unanchored models fell apart or got pushed around.
    - Fix: every override is anchored before it is placed.
36. **The custom Lighting atmosphere was overwritten at startup**: `AtmosphereManager.luau`.
    - Cause: the blizzard-off tween used hard-coded values even with `CustomLighting = true`.
    - Fix: in that mode the calm values are captured from the user's own Atmosphere.
37. **CharacterDecor crashed if DataManager failed to load**: `CharacterDecor.luau`.
    - Cause: it indexed a nil DataManager.
    - Fix: nil checks. Players are then dressed in the default items.
38. **A custom sleigh broke, and bad sleigh data gave NaN**: `EffectsClient.luau`.
    - Cause: a sleigh model without a PrimaryPart lost its bells and its parts weren't anchored. A start equal to the finish, or a zero duration, gave NaN.
    - Fix: the bells go on any part, the parts are anchored and set non-colliding, the data is type-checked, a too-short flight is skipped, and the duration is at least 1 s.
39. **Machine pop-ins missed late plots and waited on each plot in turn**: `EffectsClient.luau`.
    - Cause: one pass over the plots that existed at the time, with a wait of up to 10 s on each.
    - Fix: one thread per plot, and plots added later are watched too.
40. **Effect parts were parented before their properties were set**: `EffectsClient.luau`.
    - Cause: `Parent` was copied inside the property loop.
    - Fix: `Parent` is set once, last. An unknown burst kind falls back to Sparkle.
41. **Round-end cutscene took the camera away from spectators**: `CameraFX.luau`.
    - Cause: the camera was always handed back to your own Humanoid.
    - Fix: the camera is only restored while a cutscene owns it, and an aborted pan gives the camera back.
42. **Tree swirl used the wrong size, or the wrong centre on a hand-built map**: `AtmosphereClient.luau`.
    - Cause: the tree was looked up before it replicated, and the orbit was fixed at the origin.
    - Fix: the swirl waits for `CenterTree` and orbits around its pivot.
43. **Low graphics left bloom and sun rays on**: `AtmosphereClient.luau`.
    - Cause: Lighting effects that replicated late were never adjusted.
    - Fix: a `Lighting.ChildAdded` handler applies the quality setting to them.
44. **Saved settings never loaded if the first fetch failed**: `GraphicsSettings.luau`.
    - Cause: the settings were requested once, and that request is rate-limited at boot.
    - Fix: up to 6 retries with growing waits.

## Phase 3: End-to-end flows

45. **Capture points drifted below one per second**: `CaptureZone.luau`.
    - Cause: a plain `task.wait` oversleeps a little on every tick.
    - Fix: ticks are scheduled against `os.clock()`. After a big hitch the schedule starts over instead of catching up in a burst.
46. **Points per tick ignored TickSeconds**: `CaptureZone.luau`.
    - Cause: points per second were awarded once per tick.
    - Fix: the award is multiplied by `TickSeconds`.
47. **Rounds lasted longer than Duration**: `RoundManager.luau`.
    - Cause: 600 separate `task.wait(1)` calls each oversleep.
    - Fix: the countdown runs to a fixed deadline.
48. **A leaving player could use up a gift**: `WorldEvents.luau`.
    - Cause: the gift was claimed even though the reward then had nowhere to go.
    - Fix: touches from leaving players and from removed parts are ignored.
49. **Stocking and Gift Bank cash were wiped when a player got a plot at round start**: `TycoonManager.luau`.
    - Cause: StartRoundFor ran twice, and the second run reset the cash the first run had paid in.
    - Fix: StartRoundFor runs once per round.
50. **A quick rejoin could load old data and later save it over newer progress**: `DataManager.luau`.
    - Cause: the new load could run before the old session's final save finished.
    - Fix: the load waits (up to 30 s) for that player's final saves.
51. **A failed data load was silent**: `DataManager.luau`.
    - Cause: the player played on default data, with saving off, and wasn't told.
    - Fix: an error toast says the session won't save and that rejoining later brings the progress back. It isn't shown in Studio without API access.
52. **One failed game-pass check removed a paid pass for the session**: `MonetizationManager.luau`.
    - Cause: the check ran only once.
    - Fix: up to 3 tries with backoff, then a warning.
53. **Saved equipped cosmetics were never re-checked**: `ShopManager.luau`, `MonetizationManager.luau`.
    - Cause: items whose pass was refunded, or ids removed from Config, kept being worn.
    - Fix: `ValidateEquipped` resets invalid slots after the pass checks. It only runs when every check answered.
54. **A dead owner's body still collected from the pad**: `TycoonManager.luau`.
    - Cause: the production loop only checked the root part's position.
    - Fix: it needs a living Humanoid.
55. **Barracks buttons stayed green when buying couldn't work**: `ShopUI.luau`.
    - Cause: they only looked at cash, not the round state or the queue room.
    - Fix: they are grey unless a round is playing and the queue has room, with a note between rounds. They update when the round state changes.
56. **Upgrade and Rebirth buttons looked buyable outside a round**: `ShopUI.luau`.
    - Cause: same as above.
    - Fix: green or purple only while Playing, with a notice line.
57. **Event shop didn't react when the festival started or ended**: `ShopUI.luau`.
    - Cause: the active flag was only read when the panel opened.
    - Fix: the panel re-fetches its data when the countdown reaches 0.
58. **Shop window was hidden behind the menu bar on landscape phones**: `ShopUI.luau`.
    - Cause: the bottom of the window was under the bottom menu bar.
    - Fix: the window height leaves room for the bar.
59. **Results buttons were clipped on 360x640**: `ResultsUI.luau`.
    - Cause: the fixed widths added up to more than the row.
    - Fix: the widths are shares of the row.
60. **Shop stats header text was unreadably small on phones**: `ShopUI.luau`.
    - Cause: one scaled line of about 70 characters.
    - Fix: a taller label that wraps.
61. **Returning players saw the tutorial when the DataStore was slow**: `TutorialController.luau`.
    - Cause: the tutorial started 4 s after join no matter what.
    - Fix: it also waits (up to 16 s more) for the `TutorialDone` value from the save.
62. **Settings panel showed stale values**: `SettingsUI.luau`.
    - Cause: the buttons were coloured once, when the panel was built.
    - Fix: they refresh on every settings change while the panel is open.
63. **Spectating carried over into the next round**: `SpectateController.luau`.
    - Cause: nothing ended spectate at round start.
    - Fix: plot owners leave spectate when the round starts.
64. **CharacterDecor leaked connections and dressed players twice**: `CharacterDecor.luau`.
    - Cause: there was no PlayerRemoving, and a double PlayerAdded hooked the player twice.
    - Fix: connections are stored per player, a second hook is skipped, and they are disconnected on leave.
65. **Dressing a character that was being removed threw errors**: `CharacterDecor.luau`.
    - Cause: there was no check after the wait for the profile.
    - Fix: Apply returns early if the character or the player is gone.
66. **Quick settings taps lost the final state**: `GraphicsSettings.luau`.
    - Cause: every tap sent a save, and the rate limit dropped the last one.
    - Fix: the save is debounced to one request about 1 s after the last change.
67. **A late settings load overwrote a change made this session**: `GraphicsSettings.luau`.
    - Cause: the retried fetch applied the old saved values.
    - Fix: the fetched values are skipped once the player has changed something.
68. **A wind gust cut the round-end snow burst short**: `AtmosphereClient.luau`.
    - Cause: gusts and bursts shared one variable.
    - Fix: separate values, and only the newest burst ends the burst.
69. **A missing client module broke whole effects and leaked parts**: `EffectsClient.luau`, `AtmosphereClient.luau`.
    - Cause: calls to sibling modules that hadn't loaded errored before the cleanup code ran.
    - Fix: nil-safe helpers for sound, shake, snow burst, notify and gust.
70. **Map waits gave up after 30 s on slow joins**: `EffectsClient.luau`, `AtmosphereClient.luau`.
    - Cause: a single `WaitForChild` with a timeout.
    - Fix: they keep waiting in the background thread.
71. **The Sounds setting didn't mute the fireplaces**: `MusicController.luau`.
    - Cause: the crackle sounds are created on the server.
    - Fix: their volume is set locally from the setting, including fireplaces that replicate later.
72. **A cutscene could put the camera back on a player you'd stopped watching**: `CameraFX.luau`.
    - Cause: the camera subject was saved at the start of the cutscene.
    - Fix: while you are spectating, the current subject is kept; otherwise the camera goes back to you.

## Phase 4: Exploit protection

73. **The queue refund let players carry round cash into the next round**: `UnitManager.luau`, `Config.luau`.
    - Cause: a player could spend everything on queued units at the buzzer and get it all back in the Stocking.
    - Fix: units bought in the last `Config.Round.QueueRefundGrace` (30) seconds are refunded at `Config.Round.QueueRefundLateRate` (25%).
74. **BuyUnit accepted NaN, strings and fractions**: `UnitManager.luau`.
    - Cause: `tonumber` and `math.clamp` let bad values through.
    - Fix: the amount must be a whole number from 1 to 100 (nil means 1), and it is then capped at 5. The unit id is length-checked.
75. **Unit caps were only checked by one caller**: `UnitManager.luau`.
    - Cause: SpawnUnit itself didn't check the caps.
    - Fix: SpawnUnit refuses past the per-player slot cap or the global cap.
76. **Gift Bank could go negative and give free cash**: `MonetizationManager.luau`.
    - Cause: a round could pay out bank cash while a receipt save was still running, and a failed save then rolled the bank below 0.
    - Fix: the bank is frozen while a receipt save runs, and the rollback stops at 0.
77. **The collector pad could be collected from anywhere**: `TycoonManager.luau`.
    - Cause: no distance check, so a faked touch worked from the plaza.
    - Fix: the root part must be within half the pad's size plus 6 studs.
78. **NaN Snowflakes bought event items for free**: `EventManager.luau`.
    - Cause: `NaN < price` is false.
    - Fix: a bad value counts as 0 and is reset.
79. **Touched handlers errored on parts being destroyed**: `TycoonManager.luau`.
    - Cause: `hit.Parent` can be nil.
    - Fix: they return early on a nil parent and type-check the root part.
80. **Remote arguments were only type-checked**: `TycoonManager.luau`, `QuestManager.luau`, `ShopManager.luau`, `EventManager.luau`, `MonetizationManager.luau`, `SocialManager.luau`.
    - Cause: long strings, fractions (ClaimQuest 1.5 claimed quest 1) and NaN ids got through.
    - Fix: `RemoteGuard.String` and `RemoteGuard.Int` on every client argument. BuyUpgrade also needs a plot.
81. **HUD overlapped on portrait phones**: `UIController.luau`, `SocialClient.luau`.
    - Cause: the HUD was laid out for landscape only.
    - Fix: in portrait it stacks top to bottom (timer, capture bar, then Cash and Nice List), the banner fits the width, and the social buttons sit below the Cash panel.
82. **Rapid Equip or Buy taps re-fetched the shop once per tap**: `ShopUI.luau`.
    - Cause: each tap scheduled its own reload and hit the GetShopData rate limit, so the panel showed "The elves are busy".
    - Fix: reloads are debounced per panel.
83. **"Open Gift" sent a claim on every tap**: `ShopUI.luau`.
    - Cause: the button stayed until the reload.
    - Fix: one claim per panel build.
84. **Saved cosmetic ids were worn without checks**: `CharacterDecor.luau`.
    - Cause: any id in the save was worn, including unknown, wrong-slot or unowned ones.
    - Fix: only known ids in their own slot that the player has unlocked are worn.
85. **Button price colours used the plot's name, not its owner**: `EffectsClient.luau`.
    - Cause: on a hand-built map the wrong plot was coloured.
    - Fix: the plot is found by its `OwnerId` attribute.

## Phase 5: TestHarness

86. **README unit stats table was out of date**: `README.md`.
    - Cause: Cost, HP, Damage and DPS per 100 no longer matched Config.
    - Fix: the table was updated, and the TestHarness expectations match it.
87. **Config.RunTestsInStudio did nothing**: `Main.server.luau`.
    - Cause: the setting had no code behind it.
    - Fix: Main runs the TestHarness once at startup when `Config.Debug` is on, or when `RunTestsInStudio` is on in Studio. New pure helpers in GameMath (NextUpgradeCost, ZoneController, RoundWinners, QueueRefund) are now used by the server, so the tests check the live rules.

## Phase 6: Debug flag

88. **Clients firing server-to-client remotes filled the output with warnings**: `Remotes.luau`.
    - Cause: Notify, ZoneUpdate, RoundEnded, Effect, OpenPanel, PlotAssigned and RoundResults had no server listener, so client fires queued up.
    - Fix: the server connects a do-nothing listener to each, so these fires are dropped quietly.

Not a bug: `Config.Debug` (added in phase 2 and wired up in phases 5–6) gives a 5 s intermission, +100,000 Candy Cash each round with a "Debug mode" toast, and runs the TestHarness at startup. Keep it `false` when publishing.

---

## Known limitations / not fixed

- **JoinFriend doesn't check that the friend is in that server.** It only checks friendship, so a client can teleport to any public server of this place while it has a friend. A fix needs a server-side presence lookup. Reserved servers are safe because they need an access code.
- **If GraphicsSettings fails to load, most client visuals break.** Every client module reads it, and those reads are not nil-safe.
- **Missing RemoteGuard or RateLimiter still hangs some server modules.** QuestManager, EventManager, SocialManager, MonetizationManager and others require them with `WaitForChild` and no timeout. Main survives, but those modules never load. The README table now lists both modules.
- **Some client modules still assume their siblings loaded.** Only EffectsClient and AtmosphereClient were made nil-safe. Nothing breaks while every module loads.
- **GraphicsSettings:Load fires Changed only for Quality, Music and Sfx**, not ScreenShake or Cutscenes. Nothing visible depends on this today.
- **A settings change made in the last second before leaving may not save.** The pending save is sent when the player is removed, but the client has no BindToClose.
- **Gift Bank cash is held to the next round** while a receipt save is running at round start. This is on purpose.
- **ValidateEquipped only runs when every pass check answered.** CharacterDecor still refuses unowned items in the meantime.
- **The late-refund rule (30 s, 25%) is a design choice.** Tune it in `Config.Round`.
- **The portrait HUD and Shop layouts were checked by hand** only for 360x640, 390x844 and their landscape versions. Roblox phones default to landscape.
- **Duplicate rate limiters.** Some modules keep their own limiter on top of RemoteGuard's, with the same numbers. This is harmless.
- **A stale comment.** The header of `Config.luau` still says the formulas are "tested by ServerScriptService > Tests". The tests are in `ReplicatedStorage > Shared > TestHarness`.
- **Nothing has been tested in Roblox Studio yet.** See `STUDIO_TEST_STEPS.md`.
