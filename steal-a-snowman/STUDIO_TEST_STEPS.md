# Studio test steps

Nothing in this project has run in Roblox Studio yet. The server rules are tested on a mock; the client has only been compiled and type-checked. This list is ordered so the riskiest things come first. Allow about 30 minutes.

Before you start: `rojo serve`, connect the plugin, turn on **Game Settings > Security > Enable Studio Access to API Services**, and set `Config.Debug.Enabled = true` (timers run 10x faster; chat `/help`).

Keep the **Output** window open. Every problem the game notices is printed with a `[SAS]` prefix and the file name.

## 1. It starts (2 min)

1. Press **Play**.
2. Output shows `⛄ [SAS] Steal a Snowman server ready` and `[TestHarness] ✅ all ... checks passed`.
3. No red errors. No `[SAS] ... could not be loaded`.
4. The loading screen fades within a few seconds and you stand inside a red-walled base with your name on the sign. Reset your character (Esc > Reset): you respawn in your base again, not on the red pad by the belt.
5. The HUD shows `🍬 60`, three buttons on the left, four on the right, and chips for the night, restock and lock timers.

If the HUD is missing: look for `[SAS] UIController`. If you are not in a base: look for `[SAS] DataManager` (API access off?).

## 2. The first 30 seconds (3 min)

1. Walk to the belt. Creatures roll from the red hut on the left to the chimney on the right and each shows a name and price.
2. **Check:** they move smoothly and their parts stay together (they are welded to an anchored root that the server tweens).
3. Use the **Buy** prompt on a Snowman. Cash drops by 25, a toast appears, and the Snowman is on a pedestal in your base with `+1/s` over its head.
4. Cash now goes up every second.
5. Try to buy something you can't afford: red toast, nothing else.
6. The tutorial bar at the bottom moves to step 2.

## 3. Stealing, alone (6 min)

1. Chat `/dummy`. A base gets the sign "Dummy" and four creatures.
2. Chat `/creature reindeer` a couple of times so you own something.
3. Walk into the dummy base and use **Steal** on a creature.
4. **Check:** a bar "Stealing ... stay close!" fills in 2 seconds. Walk away during it: it cancels.
5. Do it again and wait. The creature jumps onto your back, you slow down, the bar says "RUN HOME!", a green arrow points at your base.
6. **Check:** the carried creature does not fling you around, sink you into the floor or push you (it is massless and non-colliding; this is the physics risk).
7. Walk into your base. Confetti, a big "YOU STOLE DUMMY'S ..." callout, the creature is on one of your pedestals and gone from the dummy's.
8. Steal again and press **DROP**. It goes back.
9. Steal again and stand still for 45 seconds. It goes back.

## 4. Stealing, two players (8 min)

Stop. **Test tab > Clients and Servers > 2 players > Start.** In either window chat `/unlock` (removes the 3-minute new-player shield) and give both players a creature with `/creature santa golden`.

1. Player 2 walks into Player 1's base and starts a steal.
2. **Player 1 check:** siren alert "SOMEONE IS STEALING YOUR ...!" with a flashing red frame.
3. When the grab finishes, Player 1 sees "... HAS YOUR ...!", black bars slide in and the camera swoops to look at the thief for about a second and a half, **then control returns**. This camera move is the riskiest client code. If the camera ever stays stuck, turn off *Settings > Chase camera* and report it.
4. Player 1 runs into Player 2: "TAGGED!", the creature is back on its pedestal with a working Steal prompt, Player 1 gets a cash reward.
5. Repeat and let Player 2 get home: Player 1 sees "YOUR ... WAS STOLEN!" with a **REVENGE** button; everyone sees the callout.
6. Player 1 opens **Revenge**, taps **Track**: a red arrow points at Player 2's base. Stealing back takes 1 second instead of 2.
7. Player 1 stands on the gold pad in their own base and uses **Lock base**: a blue dome appears, the lock chip counts down from 1:00, Player 2 gets "This base is locked!".
8. Player 2 starts a steal, then Player 2 closes their window mid-carry: the creature is back in Player 1's base.

## 5. Base upgrades and selling (3 min)

`/cash 1000000`, then open **BASE**.

1. Buy **More Slots**: two more pedestals appear.
2. Buy **Vault Door** and **Candy-Cane Lasers**: a grey door slab and red/white beams appear at the entrance.
3. Sell a creature: it disappears and cash goes up by half its price.
4. With two players: lasers make the grab bar longer; the door roots the thief ("THE VAULT DOOR HAS YOU!") before they can run.

## 6. Eggs and nursery (3 min)

1. Open **EGGS** (or use the prompt at the egg shop, far left of the map). The shop lists eggs with stock counts and a restock countdown.
2. Buy a Snow Egg, tap **Plant**. An egg sits in the nest by your left wall with a countdown over it.
3. When it says READY, tap **Hatch**: a new creature appears, with a big callout if it rolled Golden or better.
4. `/restock`: an announcement, and the shop list changes.
5. Plant an egg, stop the test, wait a minute, press Play again: the egg kept counting down.

## 7. Blizzard Night and secrets (4 min)

1. `/night`. Callout, the sky goes dark, snow thickens, the night chip counts down and income doubles.
2. A tall dark Krampus walks a loop around the belt. **Check:** he moves smoothly and stays upright.
3. Steal from the dummy during the night: "KRAMPUS IS HUNTING YOU!", he turns toward you and is faster than you. If he reaches you the creature goes home.
4. Walk to the far corner behind the trees (toward +X, +Z; `/overlay` helps). The ice wall of the cave is gone at night. Use the prompt on the glowing nest: you get a rare egg. `/day`: the wall is back and solid.
5. `/present`: the reply tells you where a golden present is hiding. Open it for a rare egg.

## 8. Saving and offline cash (3 min)

1. Own a few creatures, note your cash, stop the test.
2. Wait at least 2 minutes, press Play.
3. **This is the most important check in the file.** Your creatures, cash, upgrades and eggs are all back. (If they are not, saving is broken: look for `[SAS] DataManager` in the Output.)
4. A "While you were away..." window shows a payout (half your income x the seconds away).
5. Stop and press Play again within a minute: no payout.

## 9. Phone layout (2 min)

Test tab > **Device** > pick a phone in landscape.

1. All seven buttons are visible and none sit under Roblox's own top-left buttons, the jump button or the thumbstick.
2. Open every panel: it fits on screen and scrolls.
3. Settings > Graphics: cycle Low / Medium / High. Low removes sparkles, snow piles and creature bobbing.

## 10. Before publishing

- Set `Config.Debug.Enabled = false`.
- Fill in the `TODO(ID)` values you want live (README has the table).
- Publish, join from a real phone with a friend, and repeat sections 2 and 4 on the live server. Network lag is where the anti-teleport budget could wrongly cancel an honest carry; if that happens raise `Config.Steal.SpeedSlack` or `BurstStuds`.
