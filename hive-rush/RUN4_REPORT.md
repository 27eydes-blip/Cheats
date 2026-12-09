# Hive Rush: Run 4 report

Gleyde Technologies, LLC · Created by Sam Eyde III

Run 4 had two jobs, in this order:
1. Kill the glitches you see on a real iPhone. The desktop tests measured the wrong thing.
2. Make it fun: things to decide and things to fight.

The design log is `ART_LOG.md`: Round 27 covers the phone glitches, Round 28 the fun pass.

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (same artifact, republished). Add `#debug` to the URL for the glitch catcher.

![A full race at 3x speed: items, combos, rivals fighting](docs/run4/race.gif)

`docs/run4/race.gif`: one whole race (skilled bot, seed 3) played back at 3× in 20 s. It shows a Swarm off the line, the combo climbing to X5, item boxes, a Pollen Bomb in the slot, a Honey Surge, a Wax Shield and a Honey Trap. The pack reshuffles, and Zip goes from 6th to 1st.

---

## Part 1: glitches, tested like a phone

### The phone setup

`scripts/phone.mjs` (used in CI as `tests/e2e/phone.spec.ts`):
- **Device:** WebKit with iPhone emulation, 390×844, devicePixelRatio 3, real touch events, a mobile viewport.
- **Host:** the game runs inside an iframe below a header, like the artifact viewer.
- **During the run:** the host page scrolls, the phone rotates to landscape and back, and the tab is backgrounded for 1.5 s and resumed.
- **Cadence:** a 120 Hz mode gives two game frames per real frame with exact 8.33 ms timestamps. Chromium runs with the CPU throttled 4×.
- **Recording:** every frame is logged: interval, CPU time, sim ticks, quality tier, touch/resize/resume flags. Canvas geometry is read after the frame is painted.

### The glitch list (before → after)

| # | Seen at | Glitch | Cause | Fix |
|---|---|---|---|---|
| 1 | iframe, title + race | Pixels crawl/shimmer as the camera moves | Flex centring put the canvas at half a device pixel, so a source pixel covered 5 then 7 device pixels | Canvas origin snapped to the device-pixel grid after every size change |
| 2 | landscape, rotate | Uneven pixel columns | CSS width 843.33 px (504×5/3); layout rounded it and stretched the canvas by a hair | Backing sizes chosen so the CSS size is a whole CSS pixel at dpr 3 (unit test over 600 sizes) |
| 3 | iframe resize, safe-area change | Possible one-frame blank or wrong-size canvas | Only `window.resize` was watched | ResizeObserver on the container, which redraws at once |
| 4 | every race frame | Stutter every few frames (GC) | ~730 KB of garbage per frame, a GC every ~4 frames | int32 colours, no typed-array views, a numeric sprite cache, a comb mask computed once, HUD numbers from cached glyphs: **265 KB/frame, 25 GCs per 5 s (was 70)**. New Run 4 HUD numbers (score, combo) only rebuild their string when the value changes |
| 5 | back from background | World jumps forward | The first frame after resume carried all the hidden time | Resume is one ordinary frame; any stall is clamped at 1/15 s |
| 6 | 120 Hz | (checked) | — | Frame pacing uses the rAF timestamp, with interpolation every frame; ticks alternate 0/1 and never double-step |
| 7 | GPU-bound phone | Frame drops the CPU-based quality tiers couldn't see | Quality only watched CPU time | Dropped frames also step quality down (1 s down / 5 s up hysteresis) |
| 8 | boost | Colour fringes jumping at the screen edges | Chromatic aberration stepped a whole source pixel (6 device px) | Removed; the low tier also drops bloom (3 of the 4 post passes) |
| 9 | touch | Touches in the letterbox or safe-area padding were lost | Listeners were on the canvas only | Listeners on the full-screen container, pointer capture, no rubber-band/scroll/pinch/double-tap zoom |
| 10 | rotate (Firefox only) | One frame of the old canvas in the new layout | Firefox paints the iframe before its resize reaches the page | Out of the page's reach; the OS rotation animation covers it on a phone |

On the phone setup, the list is at zero for things the page controls.

### The glitch catcher

- Open the game with `#debug` and a small **"!"** button appears. Tap it to pack the last 5 s of frame times, plus device info, display cadence, canvas geometry, quality tier and game state, into an `HR4.…` text code with a COPY button.
- Paste the code to me and `node scripts/glitchcode.mjs '<code>'` prints every hitch.
- `#perf` shows a live hitch counter.

### CI on the phone setup (all three engines)

`tests/e2e/phone.spec.ts` fails on any of these:
- a frame over 2× the median, on two runs in a row;
- any one-frame canvas size change, or any frame off the pixel grid;
- a missed touch (12 drags plus a real touchscreen tap).

### Frame times on the phone setup (this build, with all of Part 2)

| setup | frames | interval median | hitches (> 2× median) | game CPU p50 / p95 |
|---|---|---|---|---|
| WebKit, iPhone 390×844 dpr 3, iframe, 60 Hz | 108 | 46 ms* | **0** | 12 / 19 ms* |
| Chromium, 4× CPU throttle, iframe, 60 Hz | 152 | 33.3 ms (a steady 30) | **0** | 23 / 39 ms |
| Chromium, iframe, 120 Hz | 520 | 8.25 ms | 41 (see below) | **4.75 / 6.5 ms** (max 10) |
| Desktop CI perf gates, all 3 engines | — | — | — | p95 under 12 ms (gate unchanged) |

\* WebKit in this Linux container composites dpr-3 canvases in software. That's slow here and doesn't reflect an iPhone's GPU; what the run shows is that the frames are **even**.

---

## Part 2: making it fun

You were right that it was boring: there was nothing to decide and nothing to fight. Here's what changed (details in `ART_LOG.md` Round 28):

1. **Shorter, busier races: 60–90 s.** The skilled bot takes ~61 s; a human takes ~65–80 s. The bot playtest finds no stretch longer than 3 s without an event.
2. **Power-ups.** Item boxes are glowing honey cells with a "?". There are rows in corridors and open spaces, and two in each fork's risky lane. You get one random item, and last place gets better ones:
   - **Stinger Dash:** a short charge that knocks aside whoever is just ahead.
   - **Pollen Bomb:** a cloud thrown behind you that slows rivals.
   - **Wax Shield:** blocks one hit (a cyan bubble round Zip).
   - **Honey Trap:** a sticky puddle dropped behind you.
   - **Swarm:** a cloud of worker bees carries you forward for 3 s, through hazards.
   - **Queen's Call:** rare, last place only. A golden beam hits the leader.

   The item slot is bottom left. It spins like a roulette when you grab a box; tap it (or press E) to fire.
3. **Rivals fight.** They grab boxes and **telegraph** every item for 0.8 s: the icon bobs over their head with a red flash. Then they use it on each other and on you. Zip's position changes **17.8 times per race** on average (target ≥ 6).
4. **Tricks.**
   - **Barrel roll:** flick sideways fast, or press R. Landed clean, it gives a boost burst and points; rolling into a hazard gives a worse hit.
   - **Wall-ride strips:** cyan streaks up one corridor wall. Ride out on the wall over them for a burst.
5. **Risk vs reward.** The fast fork lane now has more pollen, two item boxes and two drips. Near misses fill boost fast and feed the combo.
6. **Combo meter.** Pickups, near misses, tricks, overtakes, zaps, boxes and blocks chain within 3.5 s of each other. The multiplier climbs ×2 → ×3 → ×5. You get a big number under your place, a draining window bar, a centre "X5 COMBO!" and a rising chime. The combo score is the number at the top and pays pollen at the finish.
7. **Getting hit** is short and funny: Zip spins, there's a "BONK!" (a knock that springs back up), and you're back to speed in 0.7 s (was 1.1 s).
8. **Coach tips** until you've used an item and landed a roll: "TAP!" over the slot, "FLICK SIDEWAYS TO ROLL".
9. **Rebalanced.** Over 40 races, the skilled bot averages **2.6th**, places 1–6: 9 / 12 / 10 / 4 / 5 / 0. It uses 8.4 items and lands 4.9 rolls per race; its best combo averages 109. Unit tests guard the race length, position changes, items, rolls and combos.

## Problems, honestly

- **I can't test on your iPhone.** Everything above is emulation. If something still glitches, tap the "!" in `#debug` and paste me the code; it holds exactly what I need.
- **120 Hz in the emulator shows 41 "hitches"** of 25 ms. The game's own CPU on those frames is 4–7 ms, under the 8.3 ms budget. The cause is the headless host missing a real frame under container load (the game sees three 8.3 ms slots at once). Interpolation keeps the motion continuous across them. On a real 120 Hz iPhone, Safari drives rAF itself. Separately, with a 4× throttled CPU at 120 Hz the game can't fit two frames per real frame. That's expected: quality steps down, and the game would settle at 60.
- **Power-ups cost a little CPU.** Chromium at 4× throttle went from p50 19 ms to 23 ms. The desktop gates still hold (p95 under 12 ms on all three engines), and the effects are flat shapes with no per-frame noise, so they can't shimmer.
- **The combo is easy to keep at ×5** for a good player, because pollen is everywhere and only a hit breaks it. It's tuned on the generous side for now; tightening the window is a one-line change.
- **The 20 s GIF is 9 MB** (283 frames, 64 colours). That's the price of a full race at a readable frame rate.
- **The bot is the playtester.** A human's race will be longer and messier. The coach tips are there because the bot doesn't need them and you might.
