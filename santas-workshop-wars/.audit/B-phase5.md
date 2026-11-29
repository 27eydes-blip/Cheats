# Audit B, Phase 5 (TestHarness)

- **New**: src/ReplicatedStorage/Shared/TestHarness.luau. `TestHarness.Run(modules?)` prints `[TestHarness] PASS <name>` / `[TestHarness] FAIL <name>: expected X got Y` and `[TestHarness] N passed, M failed`, and returns (passed, failed). Each section is pcall-wrapped, so an error becomes a FAIL instead of a crash. It only requires Shared Config and GameMath (or takes them as `{Config=, GameMath=}` in a plain Luau runtime; Config needs a `Color3.fromRGB` shim outside Roblox).
- **Coverage**:
  - **Spend**: exact balance, normal, insufficient, negative / NaN / ±inf / string cost, NaN / inf / negative cash, free item, and 200 spends that never go negative.
  - **Income per tick**: base, all machines, Value levels, rebirths (incl. the MaxRebirths cap), the 2x pass, combined, bad levels, and tick-interval bounds.
  - **Costs**: upgrade costs for every level (matching the formula and Config.UpgradeCost, rising, positive), MAX at and above MaxLevel, machine costs/income >= 0 and Requires existing, and rebirth cost.
  - **Scoring**: CapturePoints * TickSeconds over N ticks, the 2x pass not boosting points, a tie scoring 0, and winner selection (single, co-winners on equal scores, all zero, empty, NaN).
  - **Capture control**: empty, zero counts, single army, two armies, a tie, a tie below a leader, and the contested/tie flags.
  - **Units**: every unit has Cost/Health/Damage/AttackCooldown/Slots > 0, Requires names an existing item, DPS per 100 cash matches the README table (±0.05), and unit cap per Bigger Barracks level, the PerPlayerHardCap and every unit fitting in BaseCap are checked.
  - **Refunds**: QueueRefundLateRate in [0,1], QueueRefundGrace >= 0, on-time and late refund, bad costs.
  - **XP**: NaN and inf are ignored.
- **New pure GameMath helpers** (mirroring server code exactly, so the tests check the live rules):
  - `NextUpgradeCost(upgrade, level)`: nil at MAX. TycoonManager.onBuyUpgrade now uses it.
  - `ZoneController(counts)`: the first return of `ComputeController`, which CaptureZone:Tick already calls (the rule isn't inline there).
  - `RoundWinners(scores)`: mirrors RoundManager:EndRound's rule.
  - `DPSPer100Cash(unit)`.
  - `QueueRefund(cost, late)`: mirrors UnitManager:RefundQueues.
- **Main.server.luau**: when `Config.Debug` is true (or `Config.RunTestsInStudio` while in Studio; that existing setting had no code behind it), Main requires Shared.TestHarness after boot and runs it once inside pcall. The out-of-date comments pointing at "ServerScriptService > Tests" (Config, GameMath) now point at the new location.
- **Ran it** in a plain Luau runtime (mlua/Luau) with a Color3 shim: **157 passed, 4 failed**. All 4 failures are real documentation drift, not code bugs. README section 5's "DPS per 100 🍬" column is out of date with Config:

  | Unit | Config now | README says |
  |---|---|---|
  | NaughtyElf | 33.3 | 28.6 |
  | SnowmanBrute | 12.1 | 11.4 |
  | GingerbreadArcher | 6.8 | 6.0 |
  | ReindeerRider | 7.4 | 6.9 |
  | Krampus | 4.5 (matches) | 4.5 |

  The Cost / HP / Damage columns are stale too (Config: Elf 30 cost, 55 HP, 7 dmg / 0.7 s; Brute 130, 340, 22 / 1.4; Archer 160, 80, 13 / 1.2; Rider 230, 190, 17 / 1.0; Krampus 520, 850, 42 / 1.8). **Cross-file (README owner)**: update the table to these values. Once README is updated, update `README_DPS_PER_100` in TestHarness.luau to match.
