# Hive Rush: Run 3 report

Gleyde Technologies, LLC · Created by Sam Eyde III

Run 3 had six parts:
- **A.** A frame-by-frame glitch hunt, all 21 glitches fixed, with automated guards.
- **B.** Fixes for the open issues from Run 2.
- **C.** Progression: every race pays.
- **D.** Eight data-driven skins and the Garage.
- **E.** A Capacitor iOS shell.
- **F.** This handoff.

The design log is `ART_LOG.md`: Round 23 is the glitch hunt, 24 the Run 2 fixes, and 25 progression, skins, Garage and iOS.

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (same artifact, republished).

---

## A. The glitch hunt

**Method.**
- `scripts/frames.mjs` records every frame at 60 fps (no skipping), with per-frame camera, Zip-position and timing telemetry.
- Scenarios:
  - the title;
  - two stationary cameras;
  - every space type (Chamber, fork, River, Drop, Nursery, Outside fork, Breach, Royal);
  - a Surge;
  - a full 78 s race;
  - and now the Garage, the results screen and a test flight.
- `scripts/glitch.py` steps through each capture and flags A-B-A flicker, pops, one-frame flashes and Zip wobble, with timestamps.
- An offline scan renders every tick of a full lap in Node and names the draw call behind each brightness jump.

### The glitch list, with what fixed each one

| # | Where / when | Glitch | Cause | Fix |
|---|---|---|---|---|
| 1 | Outside 1.83 s, 4.38 s; Breach 3.48 s, 4.85 s; race 6.8, 15.2, 30.8, 32.3, 39.7, 44.9, 48.5, 58.1 s | The whole frame goes dark purple or white for exactly one frame | A rect wholly off the left edge gave `TypedArray.fill` a negative end index, which counts from the buffer's end | Empty spans return early; unit test |
| 2 | Corridor→Chamber 0.25 s | Chamber props drawn over the corridor walls for single frames | Props flushed by a depth threshold | Props tagged by segment; stable sort (segment, depth, push order) |
| 3 | Every corridor | Wall cells step through colours; dither swims as the camera sways | Stepped fog levels; screen-anchored Bayer dither | Continuous fog and ramp blending, one flat colour per polygon |
| 4 | Chamber 2.5 s and others | Pollen orbs and rings balloon through the lens, then vanish | Full opacity up to the near plane | Per-prop fade from 1.2 m to 0.35 m |
| 5 | Nursery, Outside, River | Near floor tiles vanish whole, or project thousands of px wide | Whole-tile culling, no near clipping | Sutherland–Hodgman near clip for quads and floor hexes |
| 6 | Corridor→Chamber 1.20 s | The exit glow vanishes and the screen brightens in one frame | Full-strength exit light up to the mouth; full-strength entry burst | Exit light hands over across the last 6 m; entry burst swells over about 3 m |
| 7 | Chamber exit | The peek glow balloons through the exit hole | No distance fade | Fades over the last 6 m |
| 8 | Drop 560 m, Nursery exit 812 m | The end wall pops in at draw distance, and its corners vanish at the exit | Hard visibility limits | Fades in over 12 m, out over 2.4 m |
| 9 | Every open-space entry; race 42.4 s, 49.4 s | Zip jumps ±2–4 px for a frame | The shake started at full amplitude, from 61 and 53 rad/s sines | Smooth value noise with an eased attack (`core/noise.ts`) |
| 10 | Every open-space entry | Zip's tilt pops | The lean switched hard at openness 0.5 | Blended by openness |
| 11 | Breach approach | Light strobes | 11 Hz random flicker | Smooth noise |
| 12 | Far tunnel, glows | Rings and faint glows crawl | Dither inside moving shapes | Flat ring colours, rounded additive blending |
| 13 | Cells at 7.5 m and 14 m | Detail pops between LOD levels | Hard switch | 1.5 m cross-fade bands |
| 14 | Devices near budget | Quality flip-flops | No hysteresis | Steps down after 1 s over budget and up after 5 s under; detail range glides over 0.8 s |
| 15 | All frames | Uneven motion | Raw rAF deltas | `FramePacer`: vsync time, learned refresh interval (60 or 120 Hz), drift repaid, spikes clamped |
| 16 | HUD | Chromatic aberration and bloom on text | HUD in the world texture | HUD on its own layer after post-FX |
| 17 | Bloom | Small sparks blink | Point-sampled half-res bright pass | 2×2 box of thresholded taps |
| 18 | Grain | Crawl | Re-seeded 12×/s | Static grain |
| 19 | HUD numbers | Digits shuffle sideways | Proportional "1" | Tabular digits |
| 20 | Startup | A blank or unscaled frame | Canvas shown too early | Hidden until two frames are presented, then a 0.3 s fade |
| 21 | Race start, rematch, menu, title loop | Hard camera cuts | Jumps on screen | A dark veil over the world: dips out and lifts |

### Before → after (same captures, same metrics)

| Capture | Flash max | Pop max |
|---|---|---|
| River | 10.3 → 5.6 | 3.04 → 1.37 |
| Drop | 23.8 → 7.6 | 1.73 → 1.83 |
| Nursery | 15.1 → 6.8 | 1.66 → 1.42 |
| Outside | **107.3 → 5.0** | 6.47 → 2.16 |
| Breach | **175.1 → 4.9** | 13.26 → 2.10 |
| Royal | 5.2 → 3.6 | 3.04 → 1.47 |
| Surge | 14.3 → 14.0 (gold-grade pulses) | 1.71 → 1.45 |
| Full race, 78 s | **106.2 → 16.8** | 6.85 → 2.80 |

- Zip wobbles in a full race went from 5 to 1; the one left is an intentional bump.
- The offline full-lap scan finds no single-frame brightness jump above 25/255 (before: 9 frames, up to 105).

Before (top) and after (bottom) strips:

![Outside fork: before and after](docs/art/run3/glitch_outside.png)
![Wasp Breach: before and after](docs/art/run3/glitch_breach.png)
![Chamber entry: before and after](docs/art/run3/glitch_chamber-entry.png)
![The Drop: before and after](docs/art/run3/glitch_drop.png)

**Automated guards (CI, all three browsers).**
- A sprite-position jitter test on a stationary camera: zero A-B-A wobbles allowed.
- A frame-time hitch detector: it fails if a frame costs more than 2× the median and the hitch repeats on a fresh load.
- Unit tests for draw-order stability, frame pacing at 60 and 120 Hz, noise continuity and near clipping.

## B. The open issues from Run 2

- **Intro cards.**
  - Tap or Space skips them.
  - After the first race of a session, only the nemesis gets a card (whoever finished just ahead of you), in a 0.6 s quick intro.
  - The countdown takes about 2.7 s on repeat races.
- **Bumps.**
  - Rivals look ahead and steer around Zip.
  - A bump costs Zip 5% speed (12% against TANK, was 15%), with a 2.5 s cooldown per pair.
  - Aggressive bots now average 3.4–3.6 bumps per race (was 9+).
- **Rival spread.** Each rival has its own pace curve:
  - VEX starts hot and fades;
  - TANK is slow early and strong late;
  - JINX is flat and slow but takes the shortcuts;
  - RONIN is dead steady;
  - GLITCH bursts and stalls on an 8.5 s cycle.

  The rubber band is capped at ±4%. Finishes now spread over a median of 6.2 s (range 3.9–8.4 s; was about 1.5 s).
- **Full-race GIF.** Recorded with the skilled bot, which hits a Honey Surge at 30.7 s:

  ![Full race with a Surge](docs/art/run3/full-race.gif)
- **Audio safety.**
  - `scripts/audio-levels.mjs` renders every sound through the real mix offline. CI fails if any sound is more than 3 dB above the music peak.
  - The loudest is the wasp warning, at 3.4 dB *under* the music.
  - Gentler defaults: master 0.7, music 0.6, SFX 0.75.
  - Nothing is created or played before the first tap, and an e2e test proves no AudioContext exists until then.

## C. Progression: every race pays

![Results: pollen counting up, daily missions paying in, the rank bar filling, RANK UP](docs/art/run3/results_progression.png)

- **Pollen**
  - Each race pays for placement, pollen collected, overtakes, close calls and Surges. It is never zero; last place pays 15.
  - The results screen rolls the total up line by line, with the wallet beside it.
- **XP and Hive Rank 1–50**
  - Every rank pays a reward: Pollen, and a skin at Ranks 3, 12 and 25.
  - Each rank gained gets a full RANK UP! moment: rays, the number slammed in, the reward, sound and haptics.
- **Daily missions.** Three a day, the same for everyone on that date, such as "Draft for 10 s", "Finish top 3" and "Collect 120 pollen". There are 11 templates, and rewards are credited the moment they complete.
- **Personal best.** NEW BEST! pulses, or "0.4 S FROM YOUR BEST".
- **Save.** `localStorage`, versioned JSON, every access in try/catch, a repair pass on load, and migration of the old best time. It sits behind a `ProfileStore` interface, ready for a Supabase store with one jsonb row per player.
- **Screens.** DAILY and RANKS open from the title. The title shows a rank, wallet and missions chip.

## D. Skins and the Garage

Each skin is one JSON manifest covering:
- palette, pattern, accessory and wing style;
- trail, boost burst, hit effect and finish celebration;
- Garage idle;
- rarity and unlock source.

All of it is cosmetic. A unit test validates every manifest, checks the unlock data against the progression rules, checks that nothing in the simulation reads a skin, and checks that every pair of skins differs in more than 25% of sprite pixels.

The 8 skins in the tunnel (Honey, Bumble, Carpenter, Hornet / Neon, Ghost, Magma, Royal):

![All 8 skins racing](docs/art/run3/skins_tunnel.png)
![Close-ups: each skin's trail](docs/art/run3/skins_closeup.png)

Individual stills are in `docs/art/run3/skins/`.

| Skin | Rarity | Unlock |
|---|---|---|
| Honey | Common | Starter |
| Bumble | Common | Hive Rank 3 |
| Carpenter | Rare | 900 Pollen |
| Hornet | Rare | **First win (free)** or 1500 Pollen |
| Neon | Epic | 2400 Pollen |
| Ghost | Epic | Hive Rank 12 |
| Magma | Legendary | 6000 Pollen |
| Royal | Legendary | Hive Rank 25 |

**The Garage.**
- Zip turns on a honeycomb pedestal under a spotlight in the rarity colour, with motes rising and the skin's idle animation.
- A carousel shows every skin. Locked ones are darkened, with a padlock and how to unlock them.
- **Buttons.** EQUIP, BUY and TEST FLIGHT (10 s down the corridor in that skin, boosting so the trail and burst show).
- **Equip or unlock.** Plays rays, a flash, a ring of sparks, a fast double spin, a banner, sound and haptics.
- **The title screen.** Wears the equipped skin.

![Garage: browsing, buying, equipping](docs/art/run3/garage.png)
![The title wearing the equipped skin (Royal)](docs/art/run3/title_royal.png)

**Glitch check on the new screens**, with the same tools as part A:
- **Garage.** Flicker mean 0.09%, flash max 0.8, no wobble. The only pops are the user's own taps, when the skin swaps.
- **Results.** Flash and pop max 3.3. Flicker matches the race baseline: the camera flying through repeating comb.
- **Test flight.** The only flashes are the boost bursts, which fade over 0.6 s.

## E. iOS prep

- Capacitor 7 with app id `com.gleyde.hiverush` and app name Hive Rush; `ios/` is generated.
- **Display.** Portrait-only, status bar hidden, full screen. The page handles the notch and home bar itself (`viewport-fit=cover` + `env(safe-area-inset-*)`).
- **Haptics.** The Haptics plugin is installed, and `core/haptics.ts` calls it through the native bridge.
- **Audio unlock.** Audio unlocks on the first touch or click by playing a silent sample inside the gesture, and resumes after interruptions such as calls and Siri.
- **To build on a Mac**, run:
  ```bash
  npm run ios:sync
  ```
  ```bash
  npm run ios:open
  ```
- Nothing is signed or submitted.

## Performance (CI, hosted runners, CPU frame time)

Numbers are in ms from the final run. The gate is unchanged: p95 under 12 ms, on all three engines.

WebKit is close to the gate. Its first attempt on the final commit measured p95 12–14 ms and failed; the rerun of the same commit passed at 10–12 ms. Before Run 3's C and D work, WebKit measured p95 8–9 ms.

I benchmarked the build from before progression and skins against the final build, on the same machine:
- Chromium: identical (attract 3.6/4.4 vs 3.6/4.6; race 4.2/5.6 vs 4.1/5.3).
- WebKit: within its 1 ms timer resolution (8–9/10–12 both).

So I can't attribute a regression to the new code. Hosted-runner noise is the likely cause, but WebKit has the least headroom.

| Engine | Attract p50/p95 | Mid-race p50/p95 | Racing 5 rivals p50/p95 |
|---|---|---|---|
| Chromium | 4.8 / 7.4 | 5.4 / 8.4 | 5.3 / 7.2 |
| Firefox | 5 / 6 | 5 / 6 | 5 / 6 |
| WebKit | 8–9 / 11–12 | 8 / 10 | 8 / 10 |

## Honest problems

- **Garage skin swap.** Changing skins in the Garage is a hard cut of Zip's sprite: the rasteriser has no per-sprite alpha, so there is no cross-fade. The burst on equip covers it, but browsing is a cut.
- **Turntable side pose.** It is simpler than the front and back: small side wings, and accessories drawn smaller.
- **Wagon-wheel strobing.** At full speed through repeating comb, the camera can step close to half a cell per frame. The flicker metric counts that as A-B-A even though nothing is wrong with the frames. It is the same in races, results and test flight, and it is the main thing left that a sharp eye might call shimmer. Motion blur or a speed-scaled cell density would be the next lever.
- **Test flight coverage.** It shows the trail and boost burst. The hit and finish effects only appear in real races.
- **Device-local progress.** Progress lives only on the device. Clearing site data loses it, and a changed clock can reroll the dailies. Both are fixed by the Supabase store.
- **iOS not run on hardware.** The shell has not been built, because this environment has no Mac or Xcode and CocoaPods was not run. Safe area, haptics and audio unlock are coded to the platform rules, and the audio gate is tested in WebKit, but not on a real iPhone.
- **Dependencies.** Capacitor's CLI brings `tar` advisories; it is a dev-only tool that never ships in the game. The `vitest` advisory predates this run.
- **WebKit headroom.** The hosted WebKit runner sits at p95 10–12 ms against the 12 ms gate, and one CI attempt failed on it before a clean rerun. Next step: trim the per-frame build cost (UI text caching, fewer glow circles) to win back about 2 ms.
- **GIF size.** The full-race GIF is 14 MB at 8 fps (an earlier cut was 27 MB).

## Next

1. **Accounts.** A Supabase `ProfileStore` (one jsonb row) with sign-in, so progress survives devices; server-side daily seeds and payout checks.
2. **Garage polish.** A sprite alpha path for cross-fading skin swaps and a proper three-quarter turntable pose.
3. **Speed shimmer.** Speed-scaled motion blur on the comb at top speed.
4. **iOS on device.** Build on a Mac, run on an iPhone, and tune haptic strengths and audio latency; then TestFlight.
5. **More skins and a rotating shop.** Use the same manifest format, plus a weekly featured skin.
