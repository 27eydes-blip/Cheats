# Run 2: Sound, rivals, Flow + Surge, menus

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (same artifact, republished)

![A full race: countdown with the rival intro cards, through every space to the results](docs/art/run2/full-race.gif)

*A full race at 2× speed, driven by the crude recording bot (it sweeps side to side and pulses boost), so it finishes near the back. Captured at internal resolution, shown at about 6 frames per second; it ends on the results with JINX's taunt.*

## What's new

### Audio
All sound is original and synthesised live with Web Audio. There are no samples.

**Music**
- A 132 BPM chiptune in four stems: drums, bass, arp and lead.
- Every space has its own variation and key.
- Moving into a new space crossfades over the next bar.
- Outside in the Breakout, the music opens up into a bright mixolydian with four-on-the-floor drums and the lead always on.

**Layers follow the race**
- Title: a chill mix.
- Countdown: the arp alone.
- Racing: drums and bass. Flow brings in the arp, then the lead.
- Honey Surge: the full mix, with the lead an octave up.

**SFX**
- Wing buzz that pitches with speed.
- Pollen notes quantised to the music's 16th-note grid, in its key, rising with the chain.
- Boost whoomp and near-miss whoosh.
- Hit thud, with a brief low-pass sweep on the music.
- A wasp warning buzz panned to the wasp's side.
- Countdown beeps and the drafting hum.
- Slingshot, overtake, bump, the Flow "unwind", the Surge chord, and a finish fanfare with crowd cheer and claps.

**Mix**
- Music ducks on big moments, and a master limiter stops clipping.
- Separate music and SFX sliders, a mute toggle (also on the **M** key), and a haptics toggle.

### Rivals with personality
Five rivals race, each with their own look, trail colour, line and catchphrase:

| Rival | Look | Catchphrase | How it races |
|---|---|---|---|
| **VEX** | Red hornet | "OUTTA MY AIR." | Aggressive. Cuts into your line when you're close behind. |
| **TANK** | Huge gold bumblebee | "SLOW START. NO STOP." | Takes 2.6 s to wind up. Ploughs through hazards. A bump from TANK hurts. |
| **JINX** | Purple trickster | "RULES ARE SUGGESTIONS!" | Takes the risky fork shortcuts, chases pollen, makes the most mistakes. |
| **RONIN** | White, red scarf | "ONE LINE. NO WASTE." | Clean, stiff, perfect lines. Dodges 95% of hazards and never gambles. |
| **GLITCH** | Cyan cyber wasp | "BZZT. RECALCULATING." | Short, frequent boost bursts and jittery sideways blinks. |

**How they race**
- They fly real lines across the tube and open spaces, not fixed lanes.
- They bend toward pollen and line up for fork holes.
- They mostly step around hazards, and sometimes wobble off line.
- A mild, invisible rubber band (±8% at most) keeps the pack together.
- **Bumps** shove you both apart. From behind, you lose a little speed.

**Slipstream**
- Tuck in behind a rival to draft: up to +7% top speed, with screen streaks and a rising hum.
- Pull out or pass while drafting to slingshot: +12% for 1.3 s.

**Intro cards and post-race lines**
- Intro cards slide in over the countdown: each rival's colour, name and catchphrase.
- After the race, a taunt from the rival just ahead of you if you lost, or a respect line from the runner-up if you won.

### Flow and Honey Surge
- **Building Flow:** pollen chains, near misses, drafting, slingshots, rings and clean fork shortcuts all add to it.
- **Losing Flow:** it ebbs slowly. A hit takes more than half of it, with a soft unwind sound.
- **What Flow changes:**
  - it adds music layers;
  - it saturates the world's colour;
  - it lengthens Zip's trail;
  - it fills a cyan ring round the boost button.
- **Full Flow** waits for you: the ring turns gold and reads **SURGE!**.
- **Hold boost for HONEY SURGE:**
  - 6 s at 1.15× boost speed, with the full music mix;
  - the world grades gold;
  - every hazard becomes twinkling sparkle that you phase straight through;
  - bumped rivals get knocked aside.

![Flow at 70%, full, two Surge frames, after](docs/art/run2/flow-surge.png)

### Title and menus
- The title sits in the Great Chamber.
  - Zip is centre stage, all five rivals loop round him on staggered orbits, and the honey-drip logo hangs above.
  - The credit stays on screen: **Gleyde Technologies, LLC · Created by Sam Eyde III**.
- **PLAY**, or a tap anywhere else, goes straight into the countdown with no fade.
- A menu row sits under PLAY:
  - **SETTINGS** opens a panel with music and SFX sliders, mute, haptics and reduced effects. Changes apply at once and are saved.
  - **GARAGE**, **DAILY** and **RANKS** show a "COMING SOON" toast.

![Title, intro cards, GO, corridor, Great Chamber, Breach, results with the rival's line](docs/art/run2/play-sheet.png)

## Frame times (CI, all green)
CPU frame time in ms (p50 / p95) from the CI browser suites. The gate is p95 < 12 ms everywhere; I did not loosen it.

| Browser | Title flythrough | Mid-race (corridor → Great Chamber) | Racing 5 rivals |
|---|---|---|---|
| Chromium | 4.8 / 5.7 | 5.4 / 6.9 | 5.4 / 6.5 |
| Firefox | 5 / 6 | 5 / 7 | 6 / 7 |
| WebKit | 6 / 7 | 6 / 8 | 6 / 8 |

Firefox and WebKit report whole milliseconds.

## Playtest (20 headless races per skill level, `scripts/playtest.ts`)

| Bot | Avg place | 1st place finishes | Surges per race | Drafts per race |
|---|---|---|---|---|
| Skilled (0.9) | 2.0 | 6/20 | 2.1 | 18 |
| Middling (0.6) | 2.8 | 5/20 | 1.8 | 19 |
| Sloppy (0.3) | 4.2 | 1/20 | 1.4 | 16 |
| Hands-off | 6th, every race | — | 0 | — |

The rivals' character shows in the numbers:
- RONIN hits 0.1 hazards per race and takes no forks.
- TANK hits about 8 hazards per race and shrugs them off.
- JINX and VEX take both forks.
- JINX still finishes last of the five, because the risk costs as much as it saves.

**Fixes the playtest forced**
- Drafting and Surge made the skilled bot unbeatable (20/20 wins), so:
  - rival pace went up to 1.25–1.36× cruise;
  - Flow gains were halved;
  - the draft lift dropped from +10% to +7%.
- Full Flow decayed off 1.0 on the very next tick, so the Surge was armed for one frame only. Full Flow now holds until you use it.
- At GO, everyone was in someone's wake, so "DRAFTING" fired on the grid. Drafting now counts only from 2 s after GO.
- The intro cards collided with the first-race hint. The hint now waits for GO.

## Honest problems
- **The audio is unverified by ear.** I can't listen in this environment. The graph builds and runs without page errors in the Chromium captures, and the e2e suites pass on all three browsers, but the levels are reasoned, not tuned. Expect some balancing: the wing buzz may be too present, the cheer is synthesised noise bursts rather than a real crowd, and the pollen notes may get busy in long chains.
- **Bumps are frequent:** about 10 per race for an aggressive player. The bot dives through the pack chasing pollen. It may read as busy rather than physical.
- **The rubber band packs the field.** All five rivals finish within about 1.5 s of each other. The race is close, but placings swing on small things.
- **The pre-race cards stretch the countdown by 1.4 s,** to 4.4 s total. That is fine on a first race and a little long on the tenth. There is no "seen it" skip yet.
- **Glitch's sideways blinks** are a position jump with no visual glitch effect, so they read as jitter.
- **Perf in this container:** the Firefox and WebKit gates fail locally at p95 12–15 ms. They fail by the same amount on the Run 1 build, so it's this machine; CI passes comfortably at 6–8 ms. The 12 ms gate is unchanged.
- **The recording bot is crude,** so the GIF shows a back-of-the-pack race and no Surge. The Surge stills above use a test hook (`__hive.setFlow(1)`) to fill Flow.

## What I'd do next
1. A real listen and mix pass on a phone speaker and on headphones, with per-sound level trims in a Sound Lab like the Feel Lab.
2. Skip the intro cards after the first race of a session, or tap to skip.
3. A visual for GLITCH's blinks (an RGB-split ghost), a horn tell before TANK rams, and a "!" over VEX when he cuts across.
4. Rival-to-rival interactions (bumps, drafting each other), so the pack feels alive when you're not in it.
5. A smarter recording bot, so the showcase GIF shows a Surge and a podium.
6. Ghost replays of your best lap, and then Daily, the first "coming soon" to make real.
