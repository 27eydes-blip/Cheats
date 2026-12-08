# Hive Rush: morning report (overnight art run)

**Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (republished this morning with the
final build). It is private to you.
**Full round-by-round log:** [ART_LOG.md](ART_LOG.md). The stills for every round are in
`docs/art/round-NN/`.

## Before / after

Top row: round 00, the stage-2 tunnel. Bottom row: the final build (round 14's code; round 15 was
reverted).

![before and after](docs/art/final/before-after.png)

Key test ("more than two look like the same tunnel?"):
- **Round 00: failed.** All seven stills were the same hex tube in different tints.
- **Now: passes.** Only the corridor still is a tube. Every other still is a different place,
  with a different shape, palette and set of characters.

## One still per space

| | | |
|---|---|---|
| ![title](docs/art/round-14/title.png) **Title**: Great Chamber, Zip centre stage, rivals orbiting, honey-drip logo, sunbeams, PLAY, credit | ![chamber](docs/art/round-14/chamber.png) **Great Chamber**: plum cavern, glowing comb, honey falls, worker lanes | ![corridor](docs/art/round-14/corridor.png) **Comb Corridor**: speed hoops and destination-coloured fog |
| ![river](docs/art/round-14/river.png) **Honey River**: banded flowing honey, comb ceiling sheets, skim spray | ![drop](docs/art/round-14/drop.png) **The Drop**: vertical shaft of comb rings, spinning camera | ![nursery](docs/art/round-14/nursery.png) **Nursery Hall**: brood-cell floor, glowing comb roof, lanterns, larvae |
| ![outside](docs/art/round-14/outside.png) **Breakout**: sky, sun rays, meadow, giant sunflower | ![breach](docs/art/round-14/breach.png) **Wasp Breach**: crimson smoke sky, shards, lava fissures, wasps | ![royal](docs/art/round-14/royal.png) **Royal Hall**: gold pillars, red carpet, purple ceiling, Queen Aura on her balcony |

## Final scores (1-10, my honest read at phone size)

| still | variety | fun | readability | speed | wow | total (round 00 → now) |
|---|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 6 | 7 | 18 → 36 |
| chamber | 7 | 7 | 7 | 6 | 7 | ~16 → 34 |
| corridor | 7 | 6 | 7 | 7 | 6 | ~16 → 33 |
| river | 8 | 7 | 7 | 7 | 7 | ~16 → 36 |
| drop | 8 | 7 | 7 | 8 | 7 | ~16 → 37 |
| nursery | 7 | 7 | 7 | 6 | 7 | ~16 → 34 |
| outside | 9 | 8 | 7 | 6 | 8 | ~16 → 38 |
| breach | 7 | 7 | 7 | 6 | 6 | ~16 → 33 |
| royal | 8 | 7 | 7 | 6 | 7 | ~16 → 35 |

Round 00's tunnel stills all scored about the same (variety 1, fun 2-3, readability 4, speed 5,
wow 3-4), so "~16" stands for all of them.

## The 3 best stills

Breakout, Honey River, The Drop:

![best three](docs/art/final/best3.png)

## What changed

- **Round 01: the structural change.** The single tube became a 1,435 m loop of 14 segments:
  - seven open spaces joined by comb corridors, with three forks
  - all of them drawn through the same projection and software rasteriser
  - painter-ordered, so each corridor mouth opens onto the space beyond
  - a racing line that weaves through the open spaces
  - Zip, three rivals with coloured trails, workers, nurses, wasps, Queen Aura, larvae, flowers
    and a giant sunflower
- **Rounds 02-10: one weak space at a time.**
  - Breach: convex shards, a crimson sky, lava fissures (02, 10)
  - Title: Zip centre stage, rivals orbiting, honey drips, sunbeams through a crack, a PLAY
    button, credit kept (03)
  - Chamber: no longer brown (04)
  - River: honey that flows (05)
  - Corridors: each one shines in its destination's colour (06)
  - Nursery: brood floor and glowing roof (07)
  - Royal Hall: ceiling and a Queen on a balcony (08)
  - Speed lines you can see in a still (09)
- **Round 11:** honey falls in the Great Chamber's hero shot.
- **Rounds 12 and 14:** Zip gets a dark backing in bright places (corridors and the Drop), so she
  never sinks into the comb.
- **Round 13:** speed hoops every 8 m down each corridor, in the destination's colours.
- **Round 15:** a red "alarm pulse" for the Breach. It washed the frame out, so it was
  **reverted** and logged.
- **Performance:**
  - The rasteriser gained a scissor clip (`OP_CLIP`).
  - Corridors clip and cull to the far mouth.
  - End walls drop far cells.
  - A new e2e test holds the mid-race CPU p95 under 12 ms, alongside the title-screen gate. No
    gate was weakened.
  - Local Chromium this morning: title cpuP95 6.9 ms, mid-race 9.8 ms, 60 fps.

## Honest remaining problems

- **Speed is still the weakest score (6) in most open spaces.** The speed lines help, but the big
  open rooms feel floaty compared with the corridors.
- **The corridor is still a tube** (by design, it's the connector). It still reads as one long
  amber blur between hoops, with readability carried by Zip's backing disc rather than by the
  walls themselves.
- **The Breach's "wow" (6)** needs an event, not a tint: a wasp swooping across the line, or the
  wall cracking open.
- **The chamber's central honey curtain** is past the hero still's draw distance. It shows up
  later in the flight, not in the still.
- **Scores are my own read of the stills.** No playtesting with people happened.
- **Local WebKit perf is noisy** (12-14 ms p95, even on the old build). CI WebKit runs at 7-8 ms.
  The CI gates are green, but WebKit has the least headroom.
- **The forks exist in the track data**, but nothing in the art signposts them yet.

## What's next

1. Breach events: a wasp dive across the racing line, and a comb wall bursting open.
2. Fork signage: glowing arrows or a coloured mouth trim showing where each branch leads.
3. Speed in open spaces: near-field flyby props (pollen, other workers) and FOV kicks on boost.
4. Juice: sparkle bursts on ring passes and rival overtakes, plus Zip expressions reacting to
   them.
5. Workers waving and ducking as Zip passes; more crowd in the Great Chamber.

## State

- Everything is committed and pushed to `claude/elegant-galileo-5kbszv`. No PR was opened.
- Unit tests pass (46) and Chromium e2e passes (7).
- **CI is green** on the final commit (b812b28): typecheck, unit, determinism, golden images,
  build, and the Chromium, Firefox and WebKit browser suites all pass.
- CI title-screen CPU p95 (gate < 12 ms):

  | browser | CPU p95 | fps |
  |---|---|---|
  | Chromium | 4.2 ms | 60 |
  | Firefox | 5 ms | 60 |
  | WebKit | 7 ms | 60 |
