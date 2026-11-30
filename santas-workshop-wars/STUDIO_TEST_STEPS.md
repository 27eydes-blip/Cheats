# 20-minute Studio test plan

Do these in order. Each step says what you should see. If something fails, the
Output window shows a `[SWW] <System> (<file>): …` line naming the file.

**Before you start (1 min)**
1. Sync with Rojo (`rokit install`, `rojo serve`, Connect) or paste the scripts (README §1D).
2. Set `Lighting.Technology = Future` and `Workspace.StreamingEnabled = false`, and turn on Game Settings → Security → *Studio Access to API Services*.
3. In `ReplicatedStorage/Shared/Config.luau` set `Config.Debug.Enabled = true` (5 s intermission, free cash, instant spawns, overlay). It's Studio-only, so it's safe to forget.

**Solo playtest: press Play (F5) (10 min)**

4. **0:00 Boot.** The loading screen fades out. Output shows `[SWW] MapBuilder: built …`, `🎄 [SWW] … server ready` and `[TestHarness] ✅ all … checks passed`. **There must be no red errors.** The debug bar at the top shows `FPS … • Units 0 • Intermission …`.
5. **0:03 Main menu.** The camera slowly orbits the big tree. You see the title, ▶ PLAY, 📖 HOW TO PLAY, ⚙ SETTINGS, a 💡 tip that changes every ~4 s, and "👥 1 online". HOW TO PLAY toggles 4 steps. SETTINGS opens the settings window **on top of** the menu (close it again, the menu is still there). Press **PLAY**: the menu slides away with a whoosh and the **intro flyover** flies from the star over the plaza to your plot. Press **Skip** (or any key) on a second test: it cuts straight to your character. The camera must end up normal (you can rotate it).
6. **0:05 World.** Night sky with aurora, snow falling around the camera, twinkling lights, the big tree with a gold star. You stand on the plaza with a glowing orb path and a beacon leading to your workshop. You're wearing a Santa hat, elf ears and a scarf.
7. **0:10 Round start.** The camera sweeps from the star down to you, with a "ROUND 1" banner. You're on your plot. The tutorial bar says to step on the gift ("Step 1/8", with a progress strip and a NEXT button), and a golden beam, a glowing outline and a bouncing ⬇ point at the **Candy Conveyor** button.
8. **0:15 First purchase.** Step on the button: it squashes and bounces, ding, a present pops with confetti, the conveyor rises out of the snow, and the Toy Maker button appears. The Conveyor's button stays and now reads "⬆ Lv2 🍬 40". Cash flashes red, then green when you collect.
9. **0:20 Collect.** The arrow moves to the golden pad. Step on it: "Jingle Cash!" (it starts with 60). Standing on it keeps paying out, and little 🍬 icons fly from the pad to the cash counter, which bumps as each lands. The arrow then points to the **Toy Maker** and the **Present Wrapper** buttons in turn. Later steps: upgrade the Conveyor to Lv2 and open 🔧 Workshop; the bar says "Tutorial done!" after step 8.
10. **0:30 First unit.** The ⚔ Army button pulses. Open it and buy 5 Naughty Elves. They leave the gate with sleigh bells and sparkles, and the overlay's `Units` count rises.
11. **0:45 First fight.** The elves walk the path into the plaza and fight the grey **Snow Goons** ("Snow Goons hold the plaza" toast). You see damage numbers, a small shake and a ring on big hits, and snow puffs plus 2–3 tiny bouncing presents when units die. A kill streak shows "DOUBLE ELF RUSH!" (or similar) in the middle of the screen.
12. **1:00 Capture.** Once the goons are down: a big "MERRY CAPTURE!" callout pops in the middle (confetti on you, a small shake), a chime, and the star and ring turn your colour. The capture bar shows your colour and your points tick up on the Nice List.
13. **1:30 Debug commands** (type them in chat):
    - `/cash 500000`, then open 🔧 **Workshop** and buy all 20 items up to Lv3. Each upgrade swaps in a bigger model: bulbs at Lv2, a gold star at Lv3, and the billboard shows ★★★. The sign's Workshop Level rises to 6 (wreaths, lit windows, 2nd chimney, bell tower, star). The Army header shows the cap rising with the Barracks item.
    - `/spawn krampus 3`. A Krampus slam shakes the camera.
    - `/spawn nutcracker 4` and `/spawn witch 4` next to `/spawn snowman 4`. Nutcrackers march stiffly and clack their jaws when they hit, with a wooden clack (if the sound ID is set). Witch bolts slow a Brute (it visibly walks slower for 2 s) with ice shards and a chime.
    - `/spawn elf 50`. Watch the FPS counter.
    - `/spawn krampus 2` next to enemy Brutes: a Krampus slam briefly **freezes the frame** (hit-stop, ~0.06 s) with a white flash. It must never leave the camera zoomed or stuck.
    - `/event giant`: "FROST GIANT!" callout, roar, the giant walks into the plaza with a big health bar and boss music. `/spawn brute 10` to kill it: "GIANT SLAYER!" and +600 🍬 for you. An achievement toast ("Giant Slayer") slides in on the right.
    - `/event rain`: presents drop over the plaza; walk into a few for cash. `/event blizzard`: heavy snow and fog, units slower.
    - `/final`: "FINAL MINUTE!" callout, the sky turns red-gold, music speeds up, a pulsing "FINAL MINUTE • POINTS x2" badge appears under the timer, and your points go up 2 per second.
    - `/sounds`: Output lists every empty `Config.Sounds` slot (all 35 until you add IDs).
14. **3:00 Panels.** Check each one:
    - **Workshop:** 20 rows in 4 tiers. Locked rows say "🔒 After …", affordable ones are green, too expensive ones grey, maxed ones "⭐ MAX". It scrolls on an iPhone. With 12k+ cash, Rebirth announces "REBIRTH! Income x1.1": every item and button disappears except the Conveyor button, and the house goes back to Workshop Lv1.
    - **Shop → Unit Skins:** Royal Guard Nutcracker shows "🔒 5 wins" (after 5 wins: equip it, and new Nutcrackers spawn golden). Frostbound Brutes unlock after the giant kill above: equip them, and new Brutes spawn icy blue.
    - **Shop → Plot Theme:** Candy Workshop needs Level 5 and Gingerbread 3 wins. A fresh profile won't have these yet: play a few rounds with `/endround`, or test the Robux one's "Coming soon" text. Equip: the house walls, roof and floor recolour at once. Unequip: the normal colours come back (check the roof trim and floor too).
    - **Shop → Capture FX:** equip Candy Burst (Level 6), then capture the plaza: a candy burst plays over the star.
    - **Shop → Achievements:** 25 cards, unlocked ones gold, the rest with a progress bar.
    - **Quests:** progress bars move.
    - **Gift:** Day 1 claims, then shows a countdown.
    - **Shop:** equip Snowflake Trail (level 2 after the tutorial XP); Robux items say "Coming soon".
    - **Festival:** the countdown and Snowflakes show.
    - **Settings:** switch Low → High, and toggle Screen shake and Cutscenes off and on.
15. **4:00 End the round.** Type `/endround`: units puff away, everyone gathers at the tree, fireworks, the victory orbit with letterbox bars and the crown on the winner (you). About 6 s later the **results screen** opens with award cards (👑 MVP, ⚔ Most Kills, ⭐ Most Plaza Time) and your own kills / captures / plaza time. Press **🎄 Play Again**: it shows "Ready (1/1)" and the next round starts within ~5 s.
16. **5:00 Data.** Stop, then Play again: your Level, Wins, equipped cosmetics, settings and daily streak are kept (needs API access). The tutorial doesn't repeat.

**Multiplayer: Test → Clients and Servers → 3 players → Start (5 min)**

17. Each player gets a different plot colour and sign. Player 3 joining mid-round goes straight to their plot.
18. Send elves from two players into the plaza at once: the bar shows "CONTESTED", the music switches (if sound IDs are set), and nobody scores on a tie. When player 2 takes the plaza from player 1, everyone sees "STAR STOLEN!" in player 2's colour, and only player 2 gets the confetti and shake.
    During `/event giant` with 2–3 players: the giant has more HP, attacks every army, and only the top damage dealer gets "GIANT SLAYER!".
19. A player's Brutes beat Elves, and Archers beat Brutes (the Barracks cards show 💪 / 😰).
20. Close one client mid-round: their units vanish, their plot resets and is freed, and there are no errors.
21. Run `/skipintermission` and `/endround` a few times quickly: rounds cycle cleanly with no leftover units (the overlay shows `Units 0` between rounds).

**Phone check (2 min)**

22. Test → Device → **iPhone 14 landscape**, then **iPad**:
    - The HUD clears the notch and the top bar.
    - The menu bar sits between the thumbstick area and the jump button.
    - Pop-up windows fit above the menu.
    - Social buttons sit next to the cash panel.
    - The tutorial hint hides while a window is open.
    - The main menu buttons and the intro Skip button are reachable with a thumb.
    - Shop → Achievements fits and scrolls; achievement toasts don't cover the menu bar.
    - Callouts fit on screen (the text scales down) and the cash fly-ups land on the cash counter, not off to the side.
23. Settings → Graphics **Low**: aurora, ornaments, icicles and unit sparkles disappear, callouts stop tilting and use less confetti, and FPS goes up.

**Pass:** no red errors in Output, every step behaves as described, and the FPS stays above 50 on desktop with 100+ units.
