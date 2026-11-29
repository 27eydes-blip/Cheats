# Studio test steps

The bug-fix pass (see `BUGS_FIXED.md`) was checked only outside Roblox. These steps cover what still has to be seen working in Roblox Studio. Each step says what to do, then what you should see (→).

Notes:
- "Server command bar" means: Test tab → switch to the **Server** view, then type in the command bar.
- "Client command bar" means the same with the **Client** view selected.
- Keep the Output window open the whole time. Any red error is a failed step.

---

## 0. Setup

1. Sync the scripts.
   - With Rojo: run `rojo serve` in `santas-workshop-wars/` and connect from the Rojo plugin.
   - By hand: create every row in README section 1D.
   → Explorer shows `ReplicatedStorage.Shared`, `ServerScriptService.Server` and `StarterPlayerScripts.Client` with every module listed in README 1D.
2. Publish the place, then turn on Game Settings → Security → **Enable Studio Access to API Services**.
3. In `ReplicatedStorage.Shared.Config`, set `Config.Debug = true`. For the round tests, also set `Config.Round.Duration = 90` for now.
4. Press **Play**.
   → The Output shows `[MapBuilder] Built…`, `[PlotManager] 8 plots ready.`, `server ready`, then `[TestHarness] 161 passed, 0 failed`. There are no `FAIL` lines.
   → The intermission lasts 5 s.
   → At round start a "Debug mode" toast appears, and Cash is about 100,100.
5. **Before publishing:** set `Config.Debug = false` and put `Config.Round.Duration` back to 600.

## 1. Join, plot, buy, cash, collector

1. Join (Play Solo).
   → You spawn in the plaza. A glowing path leads to your plot. Your sign says "<Name>'s Workshop" in your plot colour.
2. Wait for the round.
   → You are teleported to your plot. Only the Candy Conveyor button shows.
3. Step on the Conveyor button.
   → A "Ho Ho Ho! … built!" toast and a ding. The machine appears, the next buttons show, and Cash drops by exactly the price.
4. Wait, then step on the collector pad.
   → A "Jingle Cash! +🍬 N" toast. Cash rises by N, and the pad counter goes back to 0.
5. Reset your character (Esc → Reset) and let it lie on the pad until you respawn.
   → No cash is collected while you are dead.
6. **Collector from far away.** Stand at least 30 studs from your pad, then run this in the server command bar (replace `YourName`):
   ```lua
   local me = game.Players.YourName
   for _, plot in workspace.Map.Plots:GetChildren() do
     if plot:GetAttribute("OwnerId") == me.UserId then
       local pad = plot:FindFirstChild("Collector", true)
       local p = Instance.new("Part")
       p.Size = Vector3.new(2, 2, 2)
       p.Position = pad.Position + Vector3.new(0, 4, 0)
       p.Parent = me.Character
     end
   end
   ```
   → The part falls onto the pad, but you get **no** "Jingle Cash!" toast. Walk onto the pad and you do get the payout.
7. In the client command bar, run `game.Players.LocalPlayer:SetAttribute("Cash", 999999)`, then try to buy an expensive button.
   → Only your display changes. The server says "Not enough Candy Cash!" if you really can't afford it.

## 2. Units

1. Open ⚔ Army and buy 1 Naughty Elf.
   → A "Ho Ho Ho! … recruited!" toast. One elf leaves the gate with sleigh bells. It walks the path to the plaza and wanders inside it.
2. Buy ×5 several times.
   → The army count (UnitSlots) never goes over UnitCap, which is 8 at the start. Extra units wait in the queue, up to 15. After that you get "Barracks full!".
3. **Krampus slots.** Build up to the Naughty List Vault, wait for your army to die or start a new round, then buy Krampus one at a time.
   → At cap 8 only 2 Krampus are alive at once (3 slots each). The 3rd waits in the queue.
4. Buy Bigger Barracks 5 times.
   → UnitCap rises 8 → 10 → … → 18, and 6 Krampus fit.
5. **Fights** (Test → Clients and Servers → 2 players). Send both armies to the plaza.
   → Units attack each other and health bars drop. Archers fire darts, Krampus hits groups, and dead units puff into snow. UnitSlots goes down as units die, and queued units then spawn.
6. **Global cap** (4 players). All 4 players max out Bigger Barracks and spam units. In the server command bar run `print(#workspace.Units:GetChildren())` a few times.
   → It never goes above 90. Each player stays at or below their own cap (at most 30 slots).
7. Between rounds, try to buy a unit.
   → "Not yet!" Army buttons are grey, and the header says recruiting opens at round start.

## 3. Capture zone

1. **Empty plaza.**
   → The capture bar says "No armies in the plaza yet". The star is the neutral colour and nobody scores.
2. **One army.** Send only your units in.
   → A "Merry Capture!" toast and a chime. The star and ring turn your colour.
3. **Points per second.** Note your Points on the Nice List, wait exactly 60 s (use a stopwatch) while you hold the plaza alone, then read it again.
   → About +60 (59–61), not fewer.
4. **Tie** (2 players, equal unit counts inside).
   → "❄ CONTESTED! Snowball fight! ❄", battle music, and nobody scores. The two segments don't swap places every second.
5. **Contested, unequal** (for example 5 against 3).
   → The army with more units controls and scores. The bar shows both segments.

## 4. Rounds, reset and refunds

1. Let a round end.
   → All units vanish and everyone gathers at the tree. You see fireworks, a snow burst, the winner banner and a crown on the winner. The results screen opens about 6.5 s later.
2. **Refund (bought early).** Solo, fill your army to cap with elves. With more than 30 s left, buy 5 Krampus so they stay queued (QueueCount = 5).
   → At round end: "Refunded! 🍬 2,600 for 5 queued unit(s) went into your stocking."
   → At the next round start: "Jingle Cash! 🧦 Your stocking had 🍬 …". The amount includes the 2,600, plus any winner bonus.
3. **Refund (bought in the last 30 s).** Same setup, but buy the 5 Krampus with less than 30 s on the timer.
   → The refund toast says 🍬 650 (25% of 2,600).
4. **Mixed.** Buy 2 Krampus early and 3 in the last 30 s.
   → 🍬 1,430 (2 × 520 + 3 × 130).
5. Next round:
   → Tycoons are reset and only the Conveyor button shows. If you were spectating, you are back on your own character.
6. Set `Config.Round.MinPlayers = 2`, play solo, and watch the State for 30 s.
   → It stays on "Waiting". It doesn't flip to Intermission and back every second.

## 5. Joining and leaving mid-round

1. Start 2 players. Mid-round, add a 3rd: Test → Clients and Servers → add a player.
   → The new player gets a plot, is teleported there, gets starting cash plus stocking, and can buy units.
2. Close one player's window mid-round while they hold the plaza.
   → Their units vanish within 1 s and their plot sign resets. The next tick picks a new controller, or the plaza goes neutral. There are no errors.
3. Set Max players to 9 and join 9.
   → The 9th player gets "Workshop Full". About 12 s later they get "Tap 👀 Watch on the left…". When a plot frees up, it goes to them.

## 6. DataStore

1. **API access ON.** Play, gain a level or a win, change some settings, equip a cosmetic, then stop and play again.
   → Level, Wins, cosmetics, settings and the daily streak are kept.
2. **API access OFF.** Play.
   → One warning appears: "DataStores unavailable …". There are no red errors and no "Santa's list is stuck" toast. The game still plays.
3. **Quick rejoin** (API ON, published place, Team Test or a live server). Leave and rejoin the same server within 2 s.
   → Your newest progress loads, not an older copy. There is no 15 s wait.
4. **Shutdown with players.** With 2 or more players in a live test server, shut it down from the Creator Dashboard, then rejoin.
   → Everyone's progress from just before the shutdown is kept.
5. **Failed load toast.**
   - In `DataManager.luau`, add `error("load test")` as the first line inside the `UpdateAsync` callback in `load` (about line 155). Play with API ON.
   → After the retries, a "Santa's list is stuck! ❄ … this session won't be saved" toast. The game is still playable.
   - Then **remove the line**.
6. Buy a cash pack right after joining (in Studio the purchase is a test purchase).
   → The Gift Bank cash arrives at the next round start.

## 7. Phone layout

1. Add custom devices: Test → Device emulator → Manage Devices → Add. Add **360x640** and **390x844** in portrait, and **640x360** and **844x390** in landscape.
2. For each of the 4 devices, open every panel: Army (Barracks), Upgrades, Gift (Daily), Quests, Shop, Festival (Event) and Settings. Scroll each one to the bottom.
   → The window stays inside the screen with a gap on both sides. Nothing is cut off. The last row can be scrolled fully into view. In landscape, no row is hidden under the bottom menu bar. The Shop header wraps onto 2 readable lines. All 4 quality buttons (incl. "High") are visible in Settings.
3. **Portrait HUD** (360x640 and 390x844).
   → From top to bottom: Roblox top bar, timer, capture bar, then Cash on the left and the Nice List on the right. The social buttons and emote wheel are below the Cash panel. Nothing overlaps or sits under the top bar.
4. **Results screen** (end a round on each device).
   → "🎄 Play Again", "Quests" and "Shop" all fit in one row and can be tapped.
5. **Landscape and desktop.**
   → The HUD looks as it did before: timer at the top, capture bar under it, and panels beside it.

## 8. Exploit checks

Run each line in the **client** command bar during a round. Start with `local R = game.ReplicatedStorage.Remotes`.

1. `R.BuyUnit:FireServer("NaughtyElf", "5")`
   → Nothing is bought, cash is unchanged and there is no error.
2. Run the same with `1.5`, `0/0` (NaN), `math.huge`, `1e9` and `{}` as the amount.
   → Each one: nothing bought, no error.
3. `R.BuyUnit:FireServer("NaughtyElf", 5)`
   → 5 elves bought, which is normal.
4. `R.BuyUnit:FireServer(string.rep("x", 500))` and `R.BuyUnit:FireServer({})`
   → Ignored.
5. `R.BuyUpgrade:FireServer("Speed")` without an Upgrade Station
   → "Locked!".
6. `R.BuyUpgrade:FireServer({})`, `R.BuyUpgrade:FireServer(string.rep("a", 100))` and `R.BuyUpgrade:FireServer(nil)`
   → Ignored, no error.
7. `R.ClaimQuest:FireServer(1.5)`
   → Nothing is claimed.
8. `R.EquipCosmetic:FireServer("Hat", "StarHat")` without the pass, and `R.EquipCosmetic:FireServer("Neck", "SantaHat")` (wrong slot)
   → "Locked!", or ignored. The outfit doesn't change.
9. `for i = 1, 200 do R.Effect:FireServer("Confetti", {}) R.Notify:FireServer({Title = "hi"}) end`
   → No other player sees anything, and the Output has no "event queue" warnings.
10. `R.JoinFriend:FireServer(0/0, "x")`
    → Ignored. `R.JoinFriend:FireServer(1, string.rep("a", 40))` with a non-friend gives "You can only join your Roblox friends".
11. Collector from far away: see step 1.6.

## 9. Spectate

1. Tap 👀 Watch.
   → The camera follows another player and the bar shows their name. ◀ and ▶ switch between players.
2. Let the watched player reset.
   → The camera follows them after they respawn and doesn't freeze where they died.
3. While watching player B, have player B leave.
   → The camera moves to someone else, never to the leaving player.
4. Spectate while a round ends.
   → The victory cutscene plays. Afterwards the camera stays on the spectated player, not your own character.
5. Stay spectating until the next round starts.
   → With a plot, spectate ends and you are back on your own character. Without a plot, you keep spectating.

## 10. Cutscenes

1. Round start, not spectating.
   → A short camera pan, then normal control comes back.
2. Round end.
   → A victory orbit around the winner, then the camera returns to your character.
3. Reset your character during the victory orbit.
   → The camera returns to your new character and doesn't stay Scriptable.
4. Settings → Cutscenes OFF.
   → No pans or orbits.

## 11. Settings save debounce

1. In Settings, quickly tap quality Low → Medium → High → Auto, then toggle Music OFF, Sounds OFF and Shake OFF, all within about 2 s. Wait 2 s, then stop and play again (API ON).
   → All your final choices are kept after the rejoin.
2. With Sounds OFF:
   → The workshop fireplaces are silent too.
3. Open Settings within the first 2 s after joining.
   → Once the saved settings arrive, the buttons update to show them.

## 12. Cosmetics validation

1. Equip a Level 3 hat with a fresh save at level 1.
   → "Locked!" and the outfit doesn't change.
2. If you have a DataStore editor plugin: set `Equipped.Hat = "NotAThing"` and `Equipped.Neck = "SantaHat"` in your save, then rejoin.
   → Only valid default items are worn, with no errors. After the pass checks finish, those slots read "None".
3. Buy the VIP pass (test purchase), equip the VIP Golden Scarf, then remove the pass (in Studio: rejoin without the test purchase).
   → The scarf is no longer worn.
