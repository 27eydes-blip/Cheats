# Hive Rush: Run 1 report (playable, fast, juicy)

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (version `1796792867-4802`). Tap PLAY, drag to steer, hold BOOST. Add `?feel` to the link for the Feel Lab.

**Media** in `docs/art/run1/`:
- `race-juice.gif`: 9 s of a real race, captured in the browser while a bot drags the mouse.
- `play-before.png` and `play-after.png`: the same six moments (countdown, GO, corridor, river, Breach, results) before and after this run.

## A. Carry-over from the last run
All five items were already done and committed last run, and are still in place:
- speed in open spaces (my score: 8/10, 7.5 in the Breach);
- 4 telegraphed Breach events per pass;
- fork arches with destination icons;
- the Chamber honey curtain in the main shot;
- the playable race.

Two fixes this run:
- The bot flew into the honey curtain in every race, and the screen went fully yellow. The curtain is narrower now, and a soft edge in the steering lets you skim past it instead of through it.
- Placings were too easy. See D.

## B. What it feels like now
- **Steering:** stiffer critically damped springs. The response time is about 50 ms, which feels glued to the thumb. Zip **banks** into turns with tilted sprites, ±0.33 rad.
- **Pollen:** each pickup in a chain plays the next note of a rising pentatonic run, and the chain resets after 1.5 s. A gold particle flies to the counter, and the counter pops when it lands.
- **Near miss:** "CLOSE!" pops by Zip, with 60 ms of slow motion, a sparkle burst, a whoosh and a haptic tick. Close calls are counted on the results screen.
- **Boost:** the FOV punches 13% wide, then settles. Speed lines thicken, a sub-bass whoomp plays, and Zip's new trail ignites orange with a white core.
- **Hit:** 50 ms hit-stop, shake, a red edge flash, honey splats sliding down the screen and "OUCH!". Speed drops to 55% and recovers over about 1 s; Zip never stops dead.
- **Overtake:** "+1" pops by the place counter, with a whoosh.
- **Finish:** the last 22 m play in slow motion, then pollen confetti. On the results screen the heading drops in with an overshoot and each number rolls up. REMATCH works from the first frame and restarts in about 60 ms.
- **Haptics:** through Capacitor Haptics when the game runs in the native app shell; on the web they do nothing.
- **Easing:** every HUD animation is eased, with no linear snaps.

## C. HUD
- **Top left:** a big place counter ("3RD /6").
- **Top right:** the time and a big pollen counter.
- **Progress bar:** a chequered finish, rivals as coloured dots, Zip as a gold dot.
- **Boost:** the button and meter, bottom right.
- **Space banners:** a name banner slams in as Zip enters each space.
- **Safe area:** everything sits inside it. The canvas is already padded by the safe-area insets, and the HUD adds a margin for rounded corners.

## D. Playtest (details in ART_LOG.md, round 21)
I ran 20 headless races per skill level with a human-like bot: reaction delay, aim noise, hazard dodging and boost use. I also watched 5 browser replays as contact sheets at 1 frame per second.

| Problem | Fix |
|---|---|
| **Unfair:** every corridor drip was hit 20/20, even by a perfect bot. They sat where Zip is auto-centred to thread the next hole. | Moved them earlier and across the tube. The worst hazard is now hit in 7/20 races, and close calls went up 4× (1.8 → 7.4 per race). |
| **Too easy:** a skilled bot won 20/20. | Rivals are faster, with a mild ±8% rubber band. |
| **Boring:** a few quiet spells of 3–4 s in the Breach and at the river exit. | Added a third pollen trail late in every open space. |
| **Confusing:** Space, the boost key, skipped the results screen if you were holding it as you crossed the line. | Rematch by key now needs the results to have been up for 1.2 s. |
| **Hard to read:** the pollen count was too small. | Now twice the size. |

Placings after the fixes:

| Bot | Avg place | 1st place finishes |
|---|---|---|
| Skilled | 2.1 | 3/20 |
| Middling | 2.4 | — |
| Sloppy | 3.1 | — |
| Hands-off | 6th every race | — |

## Performance
CI passed on all 3 browsers. Slowest frames (p95), against the unchanged 12 ms gate:

| Where | Machine | Chromium | Firefox | WebKit |
|---|---|---|---|---|
| Title screen | CI | 3.9 ms | — | — |
| Mid-race | this machine | 7.3 ms | — | — |
| Racing 5 rivals | this machine | 7.0 ms | ≈10 ms | ≈11 ms |

The Firefox and WebKit racing numbers are last run's local measurements. I didn't re-measure them this run.

## Honest problems
- **The rivals are still ghosts.** They don't block you, don't dodge, and don't take forks. That's Run 2.
- **Audio is basic:** sound effects only, no music yet. Also Run 2.
- **Not tested on a real phone.** I can't check haptics or touch feel from here; everything was driven by mouse and keyboard in desktop browsers.
- **Hands-off still collects a lot of pollen (129 vs about 150 for a good bot),** because the corridor spirals cross the bottom of the tube. Pollen rewards steering less than it should.
- **Bank direction in tubes** is derived from the orbit against the camera roll. It reads right in captures, but it is subtle when the camera rolls with Zip.
- **The GIF is 4 MB.**
