# Audit A, Phase 3: end-to-end flows (RoundManager / UnitManager / UnitAI / UnitFactory / CaptureZone / WorldEvents)

- **Capture points drift below one per second** — src/ServerScriptService/Server/CaptureZone.luau:186-212 (Start) — Cause: the zone loop slept with a bare `task.wait(TickSeconds)`. task.wait always resumes a frame or more late, and each Tick adds its own run time, so the loop ticks slightly less than once per second. A controller holding the plaza for 600 s earns a few points less than 600, and ties between close players are decided by scheduler jitter. — Fix: ticks are scheduled against `os.clock()` (`nextTick += TickSeconds`). After a big server hitch the schedule resets to now + TickSeconds instead of firing a burst of catch-up ticks. — Phase 3
- **Points per tick ignored TickSeconds** — src/ServerScriptService/Server/CaptureZone.luau:130-131 (Tick) — Cause: the controller got `GameMath.CapturePoints()` (documented as "Points earned this second") once per tick. With `Config.Capture.TickSeconds` set to anything other than 1, the scoring rate changes: at 0.5 a controller scores 2 points per second, at 2 it scores 0.5. The HoldPlaza quest on the next line already scaled by TickSeconds. — Fix: award `CapturePoints() * Config.Capture.TickSeconds` per tick. — Phase 3
- **Round timer runs long** — src/ServerScriptService/Server/RoundManager.luau:326-334 (runLoop) — Cause: the round countdown was `task.wait(1)` 600 times, and each wait oversleeps, so the 10-minute round lasted several seconds longer than `Config.Round.Duration`. The `TimeLeft` the clients show drifted behind real time. — Fix: a fixed `roundEnds = os.clock() + Duration` deadline; each second waits until `roundEnds - (timeLeft - 1)`. It still ends early when everyone leaves. — Phase 3
- **Gift consumed by a leaving player** — src/ServerScriptService/Server/WorldEvents.luau:129-140 (dropGift Touched) — Cause: the Touched handler only checked that `GetPlayerFromCharacter` returned a player. A player whose character touched the gift while they were leaving still set `claimed = true` and destroyed the box. rewardGift then found no tycoon state and no profile (TycoonManager/DataManager PlayerRemoving), so the 150 Candy Cash went to nobody and nobody else could catch that gift. There was also no guard for `hit.Parent` being nil, for a part destroyed before the deferred event ran. — Fix: return early when `hit.Parent` is nil or `player.Parent` is nil, so the gift stays for other players. — Phase 3

## Flows traced, no bug found
1. **Buy → queue → spawn → march → fight → die → cleanup**
   - BuyUnit validates the round state, plot, unlock, queue room and cash.
   - The spawner respects the per-player and global caps.
   - Each plot gets a straight route right away in PlotManager:Start, replaced by the pathfinding route when ComputeAsync succeeds (pcall + Status check). The route belongs to the plot, not the owner, so it stays valid when the plot changes hands.
   - The stuck nudge covers blocked paths.
   - Kill is guarded by `Alive`, so `slotsUsed` drops exactly once whether death comes from Damage or Humanoid.Died. Each death syncs the army attributes and queues a Puff effect. The model is destroyed after 0.1 s, which also destroys its HealthChanged/Died connections.
   - Compact removes dead records every AI tick, and ClearAll/ClearPlayer reset everything.
2. **Capture zone**
   - `ComputeController` returns 0 on a tie at the top (tested for order independence) and 0 on an empty zone; one army means that army controls.
   - Dead units are excluded synchronously, so a unit dying on the boundary stops counting at once.
   - A controller who leaves has their units cleared in the first PlayerRemoving step. The next tick picks a new controller or neutral, repaints and notifies. `playerById` returns nil in between, so no points go to a departed player.
   - ZoneUpdate is sent every tick, and Broadcast is sent between rounds.
3. **Round lifecycle**
   - 0 players stays in Waiting; MinPlayers is re-checked each intermission second (phase 2 fix). The debug intermission works.
   - A mid-round joiner gets a plot through PlotManager.PlayerAdded, then TycoonManager:OnPlotAssigned → StartRoundFor while Playing. UnitManager.PlayerAdded sets up the queue, so the joiner can buy and their units spawn.
   - A mid-round leaver loses their units and queue (UnitManager first in LEAVE_ORDER), their plot is handed to a waiting player, and their points and ready flag are removed, so they can't be picked as winner.
   - If everyone leaves, the round ends early and the loop returns to Waiting.
4. **World events**
   - OnRoundEnd bumps `roundToken`, which cancels pending gift drops and the blizzard-end callback. It also clears gifts and switches the blizzard off.
   - OnRoundStart resets the elapsed time and the blizzard time and clears leftover gifts.

## Cross-file issues (not edited)
- None that break a flow.
