# Hive Rush: next-run report

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (version `1796791869-8394`)
Tap PLAY, drag anywhere to steer, and hold the round BOOST button in the bottom right. Add `?feel` to the URL for the Feel Lab sliders.

All the stills are in `docs/art/next/`. In every before/after image the top row is **before** and the bottom row is **after**.

---

## 1. Speed in the open spaces
`docs/art/next/speed-before-after.png` compares round 14 (before) with round 19 (after) in the chamber, river, nursery, outside, breach and royal spaces.

- **Near foreground in every open space**, alternating sides every 4.5 m and passing 1.2–2.3 m from the camera:
  - hanging comb strands in the chamber;
  - honey streams over the river;
  - wax pillars in the nursery;
  - flower stems with heads outside;
  - torn wax fangs with sparks and tumbling chunks in the breach;
  - banners in the royal space.
- **Motion:** near props get a motion smear (ghost copies along the motion), plus 26 streaming motes in the space's own colour and 16 white floor dashes.
- **Camera:**
  - the field of view widens by 7% in open spaces and more with speed and boost;
  - the flight line is lowered in every big room (the chamber line now sits 2.6 m over the floor), so the floor and river rush past underneath;
  - a speed buzz in the camera grows above 19 m/s and on boost, and is skipped with reduced motion.
- **Wind sound:** band-passed noise whose level and pitch rise with speed, boost and openness. It is the base layer of the new audio.
- **Rivals:** they overtake close by, five of them now, with trails.
- **My scoring:** 8/10 in the chamber, river, nursery, outside and royal spaces, and 7.5 in the breach, where the red haze still flattens depth. Corridors are unchanged.

## 2. Wasp Breach events
See `breach-before-after.png`, `breach-dive.png` (a dive, frame by frame) and `breach-chunk-knock.png`.

There are **4 events per pass**. Each is scripted to the track, warned 24–30 m ahead (about 1.3 s) by a flashing red and white target ring with a "!", and lands at a fixed spot, so you can dodge it.
1. A yellow-and-black wasp dives across the racing line from the right (u = 28).
2. A chunk of torn wax: a roof crack glows, its shadow grows on the floor, it falls and smashes into debris (u = 62).
3. A wasp chases a rival and knocks it spinning into the wall, with stars (u = 92).
4. A second dive, from the left (u = 104).

Around them, sparks and wax chunks tumble past the camera from the torn walls, and ambient wasps patrol off the line.

## 3. Readable forks
`forks-before-after.png` shows the chamber fork (2 frames), the nursery fork and the outside fork.

- **Arches:** 20 m before each split, visible from about 40 m, which is about 2 s at cruise, each branch has a thick hex arch with a sign board:
  - main branch: coloured for where it leads, with a pollen icon;
  - shortcut: red, with a skull icon, pulsing fast.
- **Peek:** the main hole glows in its destination's colour, and the shortcut hole glows red.
- **Pollen:** trails run into both branches, and each passes through its arch.
- **Bug fixed:** the before image shows the outside fork's side hole on the *wrong* side. The pollen trail led into a blank wall.

## 4. Great Chamber money shot
See `curtain-before-after.png`.

The honey curtain moved from the far centre of the room (u = 104) to 46 m in and 3.1 m to the right of the line. It is wider, and the hero and title shots are re-framed on it. You now fly right past a wall of falling honey a few seconds after entering.

## 5. What is playable now
See `play.png`: countdown, GO, corridor, river, breach and results, captured from a real browser race played by a bot.

- **Steering:** drag-to-steer, relative to your finger:
  - in tubes, sideways orbits the wall and up/down moves toward the centre or the edge;
  - in open spaces, it offsets you from the racing line;
  - it runs on a smooth spring, with no lag added on top of 60 Hz input;
  - on desktop, arrows/WASD steer and Space boosts.
- **Boost:** a big hold button with a meter round its rim. Pollen refills it, and **boost rings** give free bursts.
- **Pollen chain:** each pollen in a chain plays a rising note, with "X5"-style pops.
- **Hazards:** drips, river geysers and the breach events slow you to 55% for about a second, with a red flash, shake and "OUCH!". They never kill.
- **Fork shortcuts:** 3 of them. Steer into the red hole and you gain 24 m behind a white flash.
- **Race:**
  - 3-2-1-GO with beeps, then 5 rubber-banded rivals and a live place shown as "3RD/6";
  - a timer, a pollen count and a progress strip;
  - a chequered start/finish gate, and one lap of 1434 m (about 60–70 s);
  - results with place, time, best time (saved), pollen and shortcuts.
  - **REMATCH** restarts in about 60 ms, measured in the browser. MENU returns to the title.
- **First-race hint:** "DRAG TO STEER · HOLD TO BOOST" with an animated finger and an arrow. It shows once per device.
- **Feel Lab** (`?feel`): 11 sliders (steering ×3, springs ×2, cruise, boost, drain, pollen fill, hit slow, recovery), saved in localStorage.
- **Sound:** wind, pollen notes, ring, hit, shortcut, countdown, overtake and finish fanfare. All procedural, with no asset files.

**Tests:**
- 6 new unit tests sim whole races headlessly. They check that the race finishes, is deterministic, that boost is faster, that a pollen-chasing pilot collects at least 1.4× more pollen than hands-off flying, that all shortcuts work and save time, and that hazards only slow you.
- 2 new browser tests: tapping the title starts a race and REMATCH restarts it, and a CPU budget test while racing 5 rivals.

**Perf** (cpuP95; the gate is 12 ms and stays untouched):

| Browser | Racing | Title |
|---|---|---|
| Chromium | 8.2 ms | 5.6–7 ms |
| Firefox | 10 ms | — |
| WebKit | 11 ms | 11 ms (one run at 13) |

## 6. Honest problems
- **WebKit headroom is thin.** The title screen measures 11 ms p95 against the 12 ms gate, and one local run in three hit 13. If CI flakes on it, that is the first thing to fix (the title's sunbeams and the full-screen post pass are the likely costs).
- **The breach still reads muddy.** A big red haze disc flattens the contrast, and the knock event is busy. You see "wasp + tumble", not a clean beat.
- **The honey curtain is inside steering reach.** If you steer hard right in the chamber, the screen goes yellow for half a second.
- **Rivals don't collide or react.** They are rubber-banded ghosts on fixed lanes, and they ignore hazards.
- **Not yet tested on a real phone.** Touch is wired with pointer events (multi-touch: one finger steers, one holds boost). I tested it with mouse input in desktop browsers.
- **The tube orbit snaps to the bottom near each mouth.** Your steering is overridden for the last few metres before an open space (by design, so you always thread the hole), but it can feel like losing control.
- **Placement is easy to win:** holding boost whenever the meter has charge takes 1st. The rubber band needs a harder top end.
- **Fork arches show best in the chamber.** At the nursery fork the shortcut arch sits off screen until late.

## 7. What I'd do next
1. Phone playtest pass: steering sensitivity, the boost button's size and position, and checking the hint actually teaches.
2. Rival AI: real lines, drafting and getting hit by hazards, plus a harder rubber band so 1st has to be earned.
3. Breach clarity: drop the haze disc, give each event its own colour cue and a sound sting.
4. A results-screen replay of your best moment, and a ghost of your best lap.
5. Free up WebKit title-screen headroom before adding more effects.
