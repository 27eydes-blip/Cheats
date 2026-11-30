# Bugs fixed

Bugs found by the code reviews, the QA audits and the real toolchain, in the order they were fixed. CHANGELOG.md has the full story.

## Real toolchain pass ("make it actually work")
| # | Bug | Found by | Fix |
|---|---|---|---|
| 1 | `Remotes.getFolder` cast a possibly-nil value to `Folder` | luau-lsp | Typed locals and return paths |
| 2 | `GameMath.PickQuests` returned `{any?}` instead of `{string}` | luau-lsp | Typed pool and picked arrays |
| 3 | `TycoonManager` indexed a storage `Folder` child (`.Items`) without a nil check | luau-lsp | `FindFirstChild` + guard |
| 4 | Tutorial `Tween?` used without a nil check | luau-lsp | Local tween variables |
| 5 | `Player:IsFriendsWith` / `GetRankInGroup` are deprecated | luau-lsp | `IsFriendsWithAsync`; the owner check no longer needs groups |
| 6 | Three unused `Remotes` imports, a shadowed `count`, an unused `S` | luau-lsp | Removed / renamed |
| 7 | Tutorial `if/elseif` with two identical branches | selene | Merged into one condition |
| 8 | Unused loop variables and parameters (6) | selene | Renamed to `_` |
| 9 | `WaitForChild` calls with no timeout could hang a system forever (147 calls) | review | Timeouts + fallbacks (`Safe.WaitFor`, stub remotes, offline GameState, null modules) |
| 10 | One error inside a background loop killed that loop for good | review | All loops are `Safe.Loop`; the round loop restarts itself |
| 11 | A module that failed to `require` stopped Main / ClientMain entirely | review | `Safe.Require` + `Safe.NullModule` |
| 12 | A hand-built map missing a piece broke plots, buttons or machines | review | `MapBuilder:FillMissing` generates them |
| 13 | Map was 10,931 parts with 535 PointLights (too heavy for phones) | `run_sim.py map` | 8,502 parts, 275 PointLights |
| 14 | UnitAI was O(n²) and re-issued MoveTo every tick (jitter / spin, network spam) | `run_sim.py ai` | Spatial grid (5.7% of pairs) + deduped MoveTo (18 calls/tick vs 150) |
| 15 | Every unit was built from scratch and destroyed on death | profiling | Model pool keyed by type and skin |
| 16 | Health bars wrote over the network on every hit | profiling | Batched once per AI tick |
| 17 | Solo players had no enemy, so no first fight | first-play review | Neutral Snow Goons on small servers |
| 18 | Pop-up window bottom hidden under the menu bar on short phones | first-play review | `fitWindow()` between the top bar and the menu |
| 19 | Units could stand still in the plaza forever when blocked | first-play review | Stuck check also covers the plaza and picks a new spot |
| 20 | Ranged darts could damage a recycled model | pooling review | Unit id check before applying damage |

## QA audits (phases 1–4)
| # | Bug | Fix |
|---|---|---|
| 21 | Session lock never released when a player left during load | Release on the "left while loading" path |
| 22 | Overlapping saves could re-take a released lock | Per-player save mutex + released flag |
| 23 | Save success was inferred from `UpdateAsync`'s return value | `wrote` flag set inside the transform |
| 24 | Lock takeover after ~16 s could load stale data | Poll up to 45 s; stale only after 150 s |
| 25 | A player with no plot had their tycoon started twice, wiping Stocking / Gift Bank cash | Start only once |
| 26 | Replayed Robux receipts at join were deferred | Wait up to 30 s for the profile |
| 27 | Game pass granted only on the client-reported `purchased` flag | Re-verified with `UserOwnsGamePassAsync` |
| 28 | Collector paid out from any distance and outside rounds | Playing-only + standing check |
| 29 | JoinFriend trusted the client's job id | Server looks up the friend's real server |
| 30 | One rate-limit bucket shared by 4 remotes | Per-remote limits in RemoteGuard |
| 31 | One failing EndRound cleanup step skipped the rest | Each step in its own pcall |
| 32 | Kill credit lost when `Died` fired first | `LastAttacker` (now HP-based) |
| 33 | Units paused at every waypoint (jitter vs reach radius) | Compare against the jittered point |
| 34 | Screen shake permanently rotated the camera | Undo the offset before the camera updates |
| 35 | Cutscenes took the camera back from spectators | Skipped while spectating |
| 36 | A slow load reset saved settings to defaults | Retry + debounced save after load |
| 37 | Tutorial hint covered "Play Again" | Hidden while windows are open |
| 38 | HUD under notches / top bar, social buttons in the thumbstick zone | Safe insets, top-bar offset, new layout |
| 39 | Daily tile tween leaked; day 7 wrapped to a second row | Cancelled on close; 88 px cells |
| 40 | Quest claim index could mismatch the server's list | Server sends `Index` |
| 41 | Daily gift / friend bonus farmable during a DataStore outage | `DataManager:CanSave` gate |

## First code reviews
| # | Bug | Fix |
|---|---|---|
| 42 | Toasts and banners hidden under pop-up windows | Overlay gui at DisplayOrder 20 |
| 43 | Taps on a window fell through and closed it | `Active` window + hit test |
| 44 | One unset sound ID stopped all background sounds | Each sound started on its own |
| 45 | The round loop could freeze on any error | pcall + per-player pcall |
| 46 | Robux could be granted twice if a save failed | Save receipt first, then grant |
| 47 | Gifts and buy pads could be "touched" from across the map | Distance checks |
| 48 | Collector only paid out on a fresh step | Pays out while standing on it |
| 49 | `AutomaticCanvasSize` wrong under UIScale (shop not scrollable to the bottom) | Hand-computed canvas |
