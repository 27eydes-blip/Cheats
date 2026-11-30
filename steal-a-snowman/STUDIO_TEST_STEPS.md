# Studio test steps

`tools/check.sh` already proves the rules, data handling and exploit cases on a Roblox mock. This script covers the things only Roblox Studio can show: physics, cameras, prompts, UI on a real screen, DataStores and purchases.

## 0. Setup (once)

1. Run `rokit install`, then `rojo serve`, then connect the Rojo plugin.
2. Turn on **Game Settings > Security > Enable Studio Access to API Services** (for saving and the leaderboard).
3. For fast timers and chat commands, set `Config.Debug.Enabled = true`. Remember to turn it off again.
4. Press **Play**. In Output, look for:
   * `[SAS] Steal a Snowman 0.1.0 started (10 managers)`
   * `[TestHarness] all N checks passed (26 tests)`
   * no `[SAS] ... failed to load` warnings.

## 1. First 30 seconds (solo, Play)

| Step | Expect |
|---|---|
| Wait for the loading screen | The title card fades out, and you spawn in your own base (Base 1) |
| Look at the HUD | Cash `$100`, `+$0/s`, SHOP / NURSERY / BASE / REVENGE on the left, BOARD / INVITE / STORE / SETTINGS on the right, and a tutorial banner "1/3 Walk to the BELT..." |
| Walk to the belt | Creatures ride left to right with tags above them. The big bottom button changes to **BUY $25** |
| Tap BUY (or press E on the prompt) | "Bought Snowman!", the cash drops, and the Snowman appears on slot 1 of your base. The tutorial moves to 2/3 |
| Wait 10 s | The cash goes up every second. The sign over your base shows `$1/s` |
| Buy 2 more | The tutorial reaches 3/3. Press **OK** to finish it |

## 2. Base upgrades

| Step | Expect |
|---|---|
| BASE panel > Slots +1 | Slot 9 lights up on the floor and the cost goes up |
| Vault Door | The door slabs get bigger. The grab time shown goes up by 0.8 s |
| Laser Fence, then **FIRE!** | Red neon beams appear across your entrance for 8 s, then recharge |
| Stand in your base and tap **LOCK BASE $X** | A blue force-field dome for 60 s, then a 90 s cooldown (shown in BASE) |
| Sell a creature | You get half its price back |

## 3. Stealing (2 players)

Use **Test > Clients and Servers > 2 Players**. Wait 45 s, the new-player protection (`Config.Steal.JoinProtection`; Debug mode does not shorten it).

| Step | Expect |
|---|---|
| Player 2: walk into Player 1's base and stand next to a creature | The bottom button shows **STEAL!** (the prompt on your *own* creatures is hidden) |
| Tap STEAL | Player 2: a "GRABBING..." bar (3 s plus vault bonus). Player 1: a **siren**, a pulsing red screen and "THIEF: Player2..." |
| Player 2 walks away mid-grab | The grab is cancelled ("You moved away") |
| Grab completes | The creature sits on Player 2's head and Player 2 walks slower. Player 1 sees **YOUR SNOWMAN WAS STOLEN!** and the **slow-mo chase camera** (about 2.5 s, then the camera comes back). Everyone sees a feed line |
| Player 1 runs up and taps **TAG PLAYER2!** | The creature returns to its slot. Player 1 sees "SNOWMAN SAVED!" and Player 2 sees "Player1 tagged you!" |
| Steal again and run home | "YOU STOLE A SNOWMAN!" The creature moves to Player 2's base, and Player 1's REVENGE badge shows 1 |
| Player 1: REVENGE > REVENGE | A red beam points to Player 2's base. Stealing from Player 2 now grabs 2x faster for 2 minutes |
| Player 1 fires the lasers, then Player 2 steals and walks out | "ZAPPED by the laser fence!" and the creature returns |
| Player 2 resets (dies) while carrying | The creature returns |
| Player 1 locks while Player 2 is grabbing | The grab is cancelled |

## 4. Nursery and egg shop

| Step | Expect |
|---|---|
| SHOP | The stock list with a "restocks in m:ss" countdown, and the SHOP button shows the timer |
| Buy a Snow Egg, then NURSERY > PLANT | An egg sits on pot 1 with a countdown billboard (1:00, or 6 s in Debug) |
| Wait, then **HATCH!** | A "HATCHED: ..." callout, and the creature appears in a free slot. Mutations of Glitter or better get a server-wide callout |
| Wait for the restock (`/restock` forces a personal one) | "Egg shop restocks in 30 s!", then **EGG SHOP RESTOCKED!** |
| Plant an egg, stop the game, wait past the timer, press Play again | "1 egg(s) hatched while you were away!" (needs API access) |

## 5. Blizzard Night

Run `/night 40`, or wait 6 minutes (36 s in Debug).

| Step | Expect |
|---|---|
| Warning phase | A purple banner: "Blizzard Night in 0:20!" |
| Night | **BLIZZARD NIGHT!** The sky darkens, fog and heavy snow roll in, the music changes, the banner reads "2x CASH", and income doubles. **Krampus** walks out of his lair by the frozen falls |
| Carry a stolen creature | "KRAMPUS IS HUNTING YOU! RUN!" He walks at 17 against your 13 and catches you: **KRAMPUS CAUGHT ...!** and the creature returns |
| Dawn | "DAWN!" and +2 Snowflakes |

## 6. Secrets

| Step | Expect |
|---|---|
| Giant Tree (far left corner): climb the nearly invisible ice steps | A golden present on the top branch. Press **Open**: "SECRET FOUND", +1 Golden Present Egg, and the server sees "found a SECRET" |
| Frozen falls past the belt's end: walk *through* the ice | A hidden cave with a glowing egg: +1 Glacier Cave Egg |
| Claim again | "recharging: back in ..." |

## 7. Offline earnings and saving

1. Buy a few creatures. Note your income.
2. Stop the game, wait over 30 s, and Play again. A **WHILE YOU WERE AWAY +$X** popup appears, paying half rate for the time you were away (`/offline 7200` simulates 2 h).
3. Your creatures, upgrades, eggs and Snowflakes are all still there.
4. SETTINGS shows "Saving is OFF" when API access is off.

## 8. Phone

Use **Test > Device emulator > a phone in landscape**.

* Every button is thumb-sized and nothing overlaps: the cash block is at the top centre, the columns sit at the left and right edges, the context button is at the bottom centre, and toasts appear under the cash block.
* Graphics **Auto** resolves to Low: details are hidden, there are no post effects, and the snow is lighter.
* Panels fit between the two columns and scroll.

## 9. Monetization (with real ids)

* Put the real ids in `Config.Monetization` (TODO(ID)). Test purchases in Studio are free.
* 2x Cash doubles your income, and VIP adds a gold "[VIP]" tag on your sign and a 4th pot.
* The 5-minute lock works once, and then shows "Robux lock recharging" for 30 minutes.
* Buy a product, then rejoin. It is not granted twice.

## 10. Before publishing

* `Config.Debug.Enabled = false` (the TestHarness fails otherwise)
* `tools/check.sh` prints **ALL CHECKS PASSED**
* All TODO(ID)s filled in, or left at 0 on purpose (those buttons show "coming soon")
