# Agent C — client UI files — Phase 3 (end-to-end flows + phone layout)

## Fixed

- **Barracks buttons stay green when buying cannot work** — src/StarterPlayer/StarterPlayerScripts/Client/ShopUI.luau (buildBarracks refresh, ~258-300) — Cause: the colours only looked at Cash. Between rounds (server: "Not yet!") and with a full queue (server: "Barracks full!", queue ≥ Config.Units.MaxQueue), both buy buttons showed green/red as if the purchase would go through. Nothing refreshed the panel on a State change, so a Barracks panel left open across round end/start kept the old look. — Fix: the buttons turn grey unless State == "Playing" and the queue has room. Outside a round the header says "Recruiting opens when the round starts". GameState.State is connected and disconnected with the panel. — Phase 3
- **Upgrades / Rebirth buttons look buyable outside a round** — ShopUI.luau (buildUpgrades refresh / refreshRebirth) — Cause: the server refuses both outside Playing ("Upgrades open when the round starts" / "You can rebirth during a round"), but the client coloured them green/purple whenever there was enough cash. This also happened during the Ending/Intermission screens while the panel stayed open. — Fix: green/purple only while Playing, plus a notice line saying upgrades open at round start. Refreshes on GameState.State. — Phase 3
- **Event shop doesn't react when the festival starts or ends while it is open** — ShopUI.luau (buildEvent timer loop) — Cause: `event.Active` was only read when the panel opened. With the panel open at the start time, the countdown reached 0 and the items stayed "Not available". At the end time, the buttons kept firing BuyEventItem, which the server rejects. — Fix: when startsIn or secondsLeft reaches 0, the panel re-fetches (ui:Reload("Event", 2)). — Phase 3
- **Shop window hidden behind the menu bar on landscape phones** — ShopUI.luau fitWindow — Cause: 640x360 → scale 0.55 → 1164x655 design units, so the window was 740x524, centred 20 above the middle, with its bottom at y = 569. The bottom menu bar (overlay, DisplayOrder 20, above the panels) starts at 655 − 106 = 549, so the last ~20 units of every panel, including its last row and the scroll end, sat under the menu buttons. 844x390 is the same (bottom 616 vs menu 579). — Fix: h ≤ designH − 184 (bottom ≤ designH − 112), with a 240 minimum. Now 640x360 → 470 tall, 844x390 → 501, portrait 360x640 → 900 (unchanged). — Phase 3
- **Results buttons clipped on a 360x640 phone** — src/StarterPlayer/StarterPlayerScripts/Client/ResultsUI.luau:~131-176 — Cause: Play Again 260 + Quests 170 + Shop 170 + 2×12 gaps = 624 units. The content width on 360x640 is 590 (window 630.5 − 24 − padding 16), so the horizontally centred row overflowed by 17 on each side and the ScrollingFrame clipped the outer buttons. — Fix: share-based widths (0.42 / 0.29 / 0.29 of the row, −8 each). They add up exactly to the row width with the gaps: 590 → 240/163/163, 700 (desktop) → 286/195/195. — Phase 3
- **Shop stats header shrinks to unreadable text on phones** — ShopUI.luau buildShop header — Cause: a single TextScaled line of ~70 characters in a 28-tall label shrinks to ~8 px text at 590 units × 0.55 scale. — Fix: 44 tall + TextWrapped, so it wraps onto two lines instead. — Phase 3
- **Returning players see the tutorial when the DataStore is slow** — src/StarterPlayer/StarterPlayerScripts/Client/TutorialController.luau:~312-326 — Cause: the loop started 4 s after join no matter what. If the profile took longer to load, `TutorialDone` was still nil, so a veteran player got step 1 (hint bar, beam, arrow, and a ding if they had already re-bought the conveyor) until the attribute arrived. — Fix: after the 4 s, also wait (up to 16 s more) until DataManager has set `TutorialDone` (always true/false after a load). After that, a player is treated as new. — Phase 3
- **Settings panel shows stale values** — src/StarterPlayer/StarterPlayerScripts/Client/SettingsUI.luau build — Cause: the buttons were coloured once when the panel was built. GraphicsSettings:Load() (the saved settings arrive from GetShopData after join) and Auto quality stepping down both change the values without updating an open panel. So a player who opened Settings in the first seconds saw the defaults (e.g. Music ON while their saved setting was OFF, so the music was off). — Fix: every refresh is collected and re-run on GraphicsSettings.Changed. The connection is returned as the panel cleanup, so it is disconnected on close. — Phase 3
- **Spectating carries over into the next round** — src/StarterPlayer/StarterPlayerScripts/Client/SpectateController.luau (Start, State listener) — Cause: nothing ended spectate at round start. A plot owner who was watching someone at the end of a round kept watching while their tycoon reset and buy buttons appeared. CameraFX also skips the round-start pan while spectating. — Fix: when State becomes "Playing" and the player has a PlotIndex, Exit() (camera back to their own Humanoid). Players without a workshop keep spectating. — Phase 3

## Traced, no break found (client side)

- Join: LoadingScreen (DisplayOrder 100) fades after game:IsLoaded() + Remotes. The HUD is built in Init and reads every attribute once in Start (Cash, UnitSlots/UnitCap/QueueCount, Level/XP/XPNext, DailyReady, QuestsReady) and then on change, so attributes that arrive before or after the UI is built are both shown. Purchase feedback is the server Notify (toast in UIController + sound in MusicController) + Effect.
- Panels: every buy path gets a server reply (Notify) for each rejection, and Item_/Upg_/Cash/QueueCount attribute changes refresh Barracks/Upgrades live (TycoonManager syncAll resets them at the next round, so locks come back). Shop/Daily/Event reload after a purchase. The client's Config.UpgradeCost matches GameMath.UpgradeCost. No nil/NaN in the panel text: every server field is always sent, and the client shows a default for each attribute that has not arrived yet.
- Capture bar / Nice List: empty plaza → "No armies" label. Ties → Contested title, and segments now in a stable order (phase 2). A player who leaves drops out of GetLeaderboard and the rows rebuild by key; their segment is freed. Round end: the winner banner and setLeaderboard(results). CaptureZone sends an empty state on reset. Results open 6.5 s later and close on the next Playing.
- Respawn mid-round: the tutorial beam re-attaches (phase 2 fix), and spectate re-applies after your own respawn and follows the watched player's respawn. Joining mid-round: the timer/HUD read GameState immediately, and ZoneUpdate arrives within 1 s.

## Phone layout check (ShopUI, by hand)

scale = clamp(min(w/1280, h/720)·1.05, 0.55, 1.3). Window width = min(740, designW − 24). Content width = window − 24 − 16 padding.

| Viewport | scale | design | window | content |
|---|---|---|---|---|
| 360x640 | 0.55 | 654.5 x 1163.6 | 630.5 x 900 | 590.5 |
| 390x844 | 0.55 | 709 x 1534.5 | 685 x 900 | 645 |
| 640x360 | 0.55 | 1163.6 x 654.5 | 740 x 470 (was 524) | 700 |
| 844x390 | 0.569 | 1483 x 685 | 740 x 501 (was 548) | 700 |

Widest rows at 590 content (row = content − 8 = 582):
- Barracks grid: 216 cells, 2 per row (442).
- Upgrades/Rebirth row: name/description 90..372, button 378..568.
- Quests row: text 14..366, button 378..568.
- Shop cosmetics 156 cells (3 per row), passes/packs 216 (2 per row).
- Event 170 cells (3 per row).
- Daily calendar 92 cells (5 + 2 rows), claim button 380, countdown 460.
- Global board rows are scale-based.
- Settings toggles 220..400.
- Results row was 624 → fixed (above).
- Settings quality row was 464 in 352 → fixed in phase 2.

All fit now.

## Cross-file issues (not my files)

- **GraphicsSettings:Load fires only Quality/Music/Sfx** — GraphicsSettings.luau:130-132 — ScreenShake/Cutscenes that are loaded from the save never fire Changed. Today every reader polls the field, and SettingsUI refreshes on any Changed event, so nothing visible is broken, but a future listener on "ScreenShake"/"Cutscenes" would miss the loaded value.
- (still open from phase 2) **SaveSettings can drop the final state** — GraphicsSettings save() sends a request per tap, and the server rate-limits twice (RemoteGuard 4/2 s + ShopManager's shared 6/2 s). Debounce save().
- **HUD on portrait phones (not ShopUI, noted only)** — UIController/SocialClient — at 654 design units wide, the 260-wide Cash panel and Nice List (y ≈ 113) overlap both ends of the 580-wide capture bar (y 60..136). Roblox phones default to landscape (StarterGui.ScreenOrientation), where everything fits (1164+ units wide), so I did not change this. A portrait layout would have to move the Cash panel, the Nice List and the social buttons together.
