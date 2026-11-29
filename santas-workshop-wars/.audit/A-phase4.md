# Audit A, Phase 4: exploit protection (RoundManager / UnitManager / UnitAI / UnitFactory / CaptureZone / WorldEvents)

- **BuyUnit `amount` accepted NaN, strings and fractions** — src/ServerScriptService/Server/UnitManager.luau:342-349 (onBuyUnit) — Cause: `math.clamp(math.floor(tonumber(amount) or 1), 1, 5)`:
  - `tonumber` turned the strings "5", "0x5" and "5e0" into numbers.
  - NaN passed `math.floor`, and Luau's `math.clamp` passes NaN through.
  - Fractions were silently floored.

  Example: `FireServer("NaughtyElf", 0/0)` reached the buy loop with `count = NaN`. The loop was skipped and the player got a misleading "Not enough Candy Cash" notice. No cash was lost, but the input got past the type checks. — Fix: `amount` is optional (nil means 1). Otherwise it must pass `RemoteGuard.Int(amount, 1, 100)`, i.e. a real finite whole number with no NaN, inf, negatives, fractions, strings or tables. It is then clamped to 5. `unitType` now goes through `RemoteGuard.String(unitType, 32)` before the `Config.Units.Types` lookup. — Phase 4
- **Unit caps were only enforced by one caller** — src/ServerScriptService/Server/UnitManager.luau:107-125 (SpawnUnit) — Cause: the per-player slot cap and `Config.Units.GlobalCap` were checked only in `spawnStep`. `SpawnUnit` is a public method, so any other caller (a test harness, a future feature) could spawn past both caps. — Fix: `SpawnUnit` now refuses itself when `slotsUsed + Slots > TycoonManager:GetUnitCap(player)` or `AliveCount() >= GlobalCap`. Slots come from the unit type (Krampus = 3). `spawnStep` runs the same checks first, so normal play is unchanged. — Phase 4

## Needs a design decision (not changed)
- **Queue refund turns leftover round cash into next-round cash** — UnitManager.luau `RefundQueues` (added in the earlier pass and kept as instructed) — Round cash is normally wiped at round end. A player can spend it all in the last seconds on queued units (MaxQueue 15; for example 15 × Krampus = 7,800), have the queue refunded into the stocking by `EndRound → ClearAll(true, true)`, and start the next round with `StartingCash + 7,800`. Possible mitigations, none applied:
  - refund only units bought before the last N seconds;
  - refund a percentage of the cost;
  - cap the refund at what the player could have spawned.

## Verified OK
- **Player validity:** `RemoteGuard.On` checks that the sender is a Player still parented to Players, rate-limits per `Config.RateLimits[name]` (BuyUnit 8/1 s, ReadyUp 4/2 s) and pcalls the handler. BuyUnit also has its own 8/1 s `buyLimiter`, and limiter buckets are freed on leave.
- **BuyUnit game rules:** the round must be Playing, the player must own a plot, the `stats.Requires` item must be owned, and the queue room (`MaxQueue - #queue`) caps the count.
- **ReadyUp:** takes no arguments. It is accepted only in Waiting/Intermission/Ending and only sets `ready[player] = true`. The skip needs every connected player to be ready, so one client can't shorten the intermission for others. Ready flags are cleared on leave and at round start.
- **Cash can't go negative:** every spend is `TycoonManager:SpendCash` → `GameMath.Spend`, which rejects a non-finite or negative cost and a non-finite or negative cash value, and requires `cash >= cost`. It checks and deducts in one non-yielding call. Luau runs one handler at a time, and the buy loop doesn't yield between check and deduct, so two BuyUnit calls in the same frame run one after the other and the second sees the reduced cash. Units are queued only after a successful spend.
- **Per-player cap:** a unit leaves the queue only when `slotsUsed + Slots <= GetUnitCap`, where `GetUnitCap = min(GameMath.UnitCap(Capacity level), PerPlayerHardCap)`. Paid units beyond capacity wait in the queue (at most MaxQueue = 15) and never become alive. `slotsUsed` rises in SpawnUnit and falls exactly once in Kill, which is guarded by `Alive`. It is reset by ClearAll/ClearPlayer.
- **Global cap:** `spawnStep` reads `AliveCount()` once and increments it locally on each successful spawn. Players whose queues release in the same tick share that counter, so the total stays at or below GlobalCap. SpawnUnit re-checks it.
- **No client-awarded points or effects:**
  - Points come only from `CaptureZone:Tick → RoundManager:AddPoints`, based on server-side unit positions. No remote reaches AddPoints.
  - Effect/Notify/ZoneUpdate/RoundEnded/RoundResults are only fired by the server. Client FireServer calls on them have no server listener and do nothing.
  - Damage, Kill and the AI run only on the server.
  - Unit roots are server-owned (`SetNetworkOwner(nil)`), so clients can't move units into the plaza. Unit parts have CanTouch off.
- **Gift touches:**
  - The server's Touched handler requires a live Humanoid on a character that belongs to a Player still in the game, with the HumanoidRootPart within 12 studs of the gift.
  - A per-gift `claimed` flag means one payout per gift. Gifts are cleared at round start and end, and delayed drops from an old round are cancelled.
  - The reward amount comes from Config, not from the client.
- **UnitAI / UnitFactory / WorldEvents / CaptureZone:** no client remotes are handled in these files.

## Cross-file issues
- None required.
