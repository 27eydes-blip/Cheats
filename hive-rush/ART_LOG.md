# Hive Rush: art log (overnight "stop looking like a tunnel" run)

Every round: capture phone-size stills (195×422, 6× nearest) at fixed seeds with
`node scripts/art.mjs NN` into `docs/art/round-NN/` (plus `sheet.png`, all stills side by side),
look at them, score each 1-10 on **variety / fun / readability / speed / wow**, fix the lowest,
keep it if the scores rise. Scores are my own honest read of the sheet at phone size.

**Key test** every round: put the stills side by side. Do more than two look like "the same tunnel"?

## Round 00: baseline (stage 2 tunnel)

![round 00](docs/art/round-00/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 2 | 3 | 5 | 4 | 4 |
| forager / nursery / vault / stores / wasp / royal | 1 | 2-3 | 4 | 5 | 3-4 |

Key test: **fails**. All seven stills are the same hex tube in different tints. Brown, no
characters, nothing to look at but walls.

## Round 01: break the tube

What changed (the big structural round):

- **Track of spaces** (`src/data/track.json`, `src/world/track.ts`): a 1,435 m loop of 14 segments.
  Seven open spaces (Great Chamber, Honey River, The Drop, Nursery Hall, Breakout, Wasp Breach,
  Royal Hall) joined by 72 m comb corridors (4 s each). Every segment is 4-10 s at cruise (tested).
  Three forks (chamber, nursery, breakout exits).
- **One projection for everything**: the tunnel renderer gained a camera offset and `projectW`;
  every space is a different shape fed to it (wide cavern, flattened channel, vertical shaft of
  rings, hall, open ground under a sky, ruined hall, throne room). Painter's order with a
  depth-sorted prop queue flushed per segment, so a corridor's far mouth genuinely opens onto the
  space beyond, and each space's far wall genuinely has the next corridor's hexagonal mouth cut in it
  (`src/render/world.ts`, `src/render/spaces.ts`).
- **Racing line** (`src/world/flight.ts`): pure function of s; open spaces weave, every space
  eases onto the tube line at its mouths. The pilot blends tube orbit ↔ open flight (camera follows
  Zip in the open, banks into turns, spins in the Drop, does a happy barrel roll bursting outside).
- **Characters**: sprites painted per pixel at the exact on-screen size, then auto-outlined
  (`src/render/sprites.ts`). Zip (face view, 4 expressions, 4-frame wing flutter, red scarf),
  three rivals (blue / pink / green, helmets, coloured additive trails), workers (back, side, face),
  nurse bees carrying jelly, wasps, Queen Aura, larvae, flowers, a giant sunflower.
- **Palettes per space** (`src/data/spaces.json`), bright and saturated.
- **Post-FX palette quantisation off** (decision): the 32-colour zone palette was built from the
  amber tunnel ramps and turned the sky and meadow sepia. The world is now authored in exact colours;
  grain off too (gritty, not fun). Bloom, vignette and boost chroma stay. The entry flash moved into
  the post shader (a full-screen additive rect cost ~1 ms in software).
- Perf work so the new world costs what the old tunnel did: sprite paint budget + warm-up queue,
  coarse buckets for big sprites, primitives for very big props, run-length sprite blits, flat
  fog bands on floors/walls (dither kept for sky and tunnel fog), half-resolution bend table.

![round 01](docs/art/round-01/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 6 | 5 | 6 | 4 | 5 |
| chamber | 6 | 5 | 5 | 5 | 5 |
| corridor | 4 | 5 | 6 | 6 | 5 |
| river | 7 | 5 | 5 | 5 | 5 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 6 | 5 | 4 | 5 | 5 |
| royal | 7 | 6 | 6 | 5 | 6 |

Key test: **passes**. Only the corridor is a tube; the rest read as different places.
Lowest: breach readability (4: muddy red-black, shards read as blobs); chamber is still brown and
sparse; the title still sits over a generic chamber with a small Zip.

## Round 02: Wasp Breach readability (+ CI WebKit perf)

**CI first.** Round 01's CI failed on WebKit only: CPU p95 12 ms against the `< 12` gate (Chromium
and Firefox passed). An A/B of the stage-2 build vs round 01 under the same harness
(`scripts/perf-boot.mjs`, the e2e gate's boot scenario, 3x CPU throttle in Chromium) showed round 01
only ~10% heavier, so part of the jump was runner variance, but the gate stays as it is, so the
fix is less work per frame:
- **Corridor scissor.** Deep in a corridor the tube hides everything beyond its far
  cross-section, so the next space (background, planes, props, glows) is now clipped to that
  hexagon's bounding box. New `OP_CLIP` in the display list; the software rasteriser honours it in
  every primitive.
- **Off-screen culling** of hexes against the screen / clip rect; sub-pixel hexes become one pixel.
- **Far end-wall LOD**: the plain honeycomb cells around a far mouth blur into the wall colour, so
  only the honey-filled ones draw until they are > 2.2 px.
- Result near the chamber mouth: 8.5k → 6.2k draw commands; boot scenario Chromium p50 5.3 ms
  (stage 2: 5.1).

**Art.** Breach readability was 4. Causes found:
1. The shard silhouettes were *concave* six-point polygons; the rasteriser fills convex
   polygons only, so they rendered as broken blobs. Rebuilt as two convex wedges each: an ink
   outline, a dark body, a fire-lit face on the side toward the blaze and a hot orange rim.
2. Wasps used bee yellow and read as more Zips. Wasps are now orange-red with black stripes.
3. Empty black top half: the sky is now a burning horizon band (white-hot → orange → red →
   smoke-black) with a far wall of torn comb teeth and smoke columns, and the floor has glowing
   ember cracks.
4. A giant tumbling chunk filled the top right: debris is smaller and never spawns closer than 7 m.

![round 02](docs/art/round-02/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 6 | 5 | 6 | 4 | 5 |
| chamber | 6 | 5 | 5 | 5 | 5 |
| corridor | 4 | 5 | 6 | 6 | 5 |
| river | 7 | 5 | 5 | 5 | 5 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | **7** | **6** | **6** | 5 | **6** |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (breach total 25 → 30). Still weak: the top third of the breach is dark, and the near-floor
glows make a red haze. Next lowest: the title and the chamber (both brown, both a 5 on fun and wow).

## Round 03: the title screen

Round 02's CI: **green on all three engines** (WebKit p95 7 ms, Firefox 7, Chromium 6).

The title scored lowest on fun and wow (5/5; speed 4): a small Zip in a corner of a generic
flythrough, starting in a corridor. Changes (Part 4 of the brief):
- **Set in the Great Chamber.** With the title up the pilot starts 16 m into the Chamber and moves
  at 22% pace, a slow hover past comb sheets and pillars, looping back before the far mouth. Tap /
  PLAY eases the pace back to full and the race carries on from there.
- **Zip front and centre**: 1.5x size, joy face, bigger bob, a warm halo. The pose eases in and
  out over ~0.3 s (`World.title`).
- **Rivals zip around him**: on the title they orbit Zip (blue, pink, green), coloured trails
  included, and blend back into race positions when play starts.
- **Honey drips off the logo**: seven drops on the bottom word swell, stretch and fall on a loop.
- **Sunbeams through a crack**: a white-hot zigzag in the roof and four beams fanning down.
- **PLAY button**: a chunky honey button with depth, ink border, a play triangle and the big
  logo face (P, L, A, Y added to the display font), breathing glow. Replaces "TAP TO FLY".
- The credit band is unchanged.
- **New e2e gate.** The boot frame-rate test now measures the Chamber title, which is cheaper
  than the race, so I added a second gate, `holds the CPU budget mid-race`: `?notitle`, through
  the first corridor into the Chamber, the same p95 < 12 ms. Nothing was loosened.

![round 03](docs/art/round-03/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | **7** | **7** | **7** | **5** | **7** |
| chamber | 6 | 5 | 5 | 5 | 5 |
| corridor | 4 | 5 | 6 | 6 | 5 |
| river | 7 | 5 | 5 | 5 | 5 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (title 26 → 33). Still wrong: the whole title is one hue (amber on amber), and the sunbeams
vanish against the bright comb. That is the Chamber's palette problem, which is next.

## Round 04: the Great Chamber stops being brown

Lowest after round 03: the Chamber (6/5/5/5/5), and the title's single amber hue came from it.
- **Palette**: shadows, fog, floor and far wall move from brown-orange to deep plum / violet
  (`#14041e` → `#a8286a` sky ramp, plum fog, magenta floor bands). Gold wax, pillars, honey and
  Zip now sit on their complementary colour and pop; nothing else changed in the props.
- **Flight lanes**: ribbons of side-view workers stream across the upper chamber in alternate
  directions, 12 per lane every 9 m (mirrored sprites, `World.bee(..., mirror)`), on top of
  the wandering swarm. The chamber now holds ~130 bees at a time; most are 2–6 px.

![round 04](docs/art/round-04/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | **8** | 7 | **8** | 5 | 7 |
| chamber | **7** | **6** | **7** | 5 | **6** |
| corridor | 4 | 5 | 6 | 6 | 5 |
| river | 7 | 5 | 5 | 5 | 5 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (chamber 26 → 31, title 33 → 35). Lowest now: the river (27: a flat yellow sheet under a
dark ceiling) and the corridor's variety.

## Round 05: the Honey River flows

Round 04's CI: green on all three engines.

The river was lowest (7/5/5/5/5): a flat yellow sheet under a black void, with nothing showing
Zip was skimming it. Changes:
- **Flow you can read**: shorter bands (1.6 m), each ending in a dark-amber ripple trough with a
  white-gold crest riding on some. They rush at the camera, so the river reads as fast water.
  (The first attempt drew the troughs as a separate pass and the next band painted over them.
  Fixed by drawing each band's trough inside the band.)
- **Zip skims it**: a dark oval shadow on the honey right under him and spray flicking off to
  both sides. (The shadow is placed a metre further ahead than strict perspective puts it, so on
  screen it sits right under him.)
- **A cave of comb**: golden honeycomb hangs from the roof every 5 m, alternating sides, so the
  top half is gold on plum, not black. Ceiling drips stay.
- Cost: river frames are still the cheapest open space (node bench raster p50 0.9 ms).

![round 05](docs/art/round-05/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 5 | 7 |
| chamber | 7 | 6 | 7 | 5 | 6 |
| corridor | 4 | 5 | 6 | 6 | 5 |
| river | **8** | **7** | **7** | **7** | **7** |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (river 27 → 36). Lowest now: the corridor (26). After that the nursery and royal hall
(readability 5–6).

## Round 06: every corridor points somewhere

Round 05's CI: green on all three engines.

The corridor was lowest (26; variety 4). It is the one space that is, correctly, a tube. The
fix is to make each one a different run-up into what comes next:
- **Destination-coloured fog.** Each corridor's zone now fogs into the colour of the space it
  leads to: violet before the Drop, sky blue before Breakout, red before the Wasp Breach, pink
  before the Nursery, plum before the Chamber, deep orange before the River, white-gold before the
  Royal Hall. Fog was pulled in (3.5 → 13 m, was ~5.5 → 16) so the back third of the tube takes
  the colour and the vanishing point glows with it.
- New zone **Sunny Gate** (`meadow`): the corridor before Breakout used to share the forager zone
  with the first corridor, so it had to fog plum. The zone-count test now expects 7.
- **Exit light**: an additive glow of the destination colour at the far end of the tube, growing
  over the last 60 m (`World.exitLight`). Subtle against gold; strong against the cooler fogs.
- Tried first and **not kept as the whole fix**: the exit glow alone. The river-bound corridor
  (the scored still) changed almost nothing, orange on gold.

![round 06](docs/art/round-06/sheet.png)

The four other corridors, same frame of the race (`SHOTS=… node scripts/art.mjs`):

![corridors](docs/art/round-06/corridors.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 5 | 7 |
| chamber | 7 | 6 | 7 | 5 | 6 |
| corridor | **6** | **6** | 6 | 6 | **6** |
| river | 8 | 7 | 7 | 7 | 7 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 8 | 6 | 5 | 6 | 6 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (corridor 26 → 30; the other four corridors look like four different places). Lowest now:
the nursery (readability 5, messy walls) and the royal hall.

## Round 07: the Nursery Hall reads

Round 06's CI: green on all three engines.

The nursery was lowest on readability (5): a pale pink haze, half the frame empty floor and roof,
and Zip's white wings lost against it. Changes:
- **Deeper palette**: magenta floor and plum roof instead of pastel; fog pushed back (14 → 50 m).
  Zip and the cream cells now separate from the room.
- **A floor of giant brood cells**: capped cream cells with highlights in a hex lane, with the odd
  open cell. The floor reads as comb, and its perspective sells speed.
- **A comb roof**: darker cells, about one in five glowing like a nightlight.
- **Royal-jelly lanterns**: glowing cream orbs on threads every 2.4 m, swaying.
- Cost: nursery raster p50 1.4 ms (node bench), cheaper than any corridor.

![round 07](docs/art/round-07/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 5 | 7 |
| chamber | 7 | 6 | 7 | 5 | 6 |
| corridor | 6 | 6 | 6 | 6 | 6 |
| river | 8 | 7 | 7 | 7 | 7 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 7 | **7** | **7** | 6 | **7** |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | 7 | 6 | 6 | 5 | 6 |

Kept (nursery 31 → 34; variety drops 8 → 7 because a comb box is closer to a tube, but it is
pink, flat-floored and full of larvae, so it does not read as the same tunnel). Lowest now:
the royal hall and the breach (30 each).

## Round 08: the Royal Hall gets a ceiling and a Queen

Round 07's CI: green on all three engines.

The royal hall (30) was a white-out: cream fog, white sky glow, white ceiling. Queen Aura was
off to the side 41 m away, lost in the haze, so she wasn't "watching" anything.
- **Royal purple vault**: the ceiling is deep purple banded with banner violet; the floor is gold
  marble; fog is warm gold and starts later (18 → 62 m). Gold columns, the red carpet and the
  purple banners now each have their own value.
- **Queen Aura on a balcony** at the end of the hall, centred over the racing line: the racers
  pass beneath her. She is bigger (4.2 m), and the halo and end-wall glow were cut so she
  isn't washed out.

![round 08](docs/art/round-08/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 5 | 7 |
| chamber | 7 | 6 | 7 | 5 | 6 |
| corridor | 6 | 6 | 6 | 6 | 6 |
| river | 8 | 7 | 7 | 7 | 7 |
| drop | 8 | 7 | 6 | 7 | 7 |
| nursery | 7 | 7 | 7 | 6 | 7 |
| outside | 9 | 8 | 7 | 5 | 8 |
| breach | 7 | 6 | 6 | 5 | 6 |
| royal | **8** | **7** | **7** | 5 | **7** |

Kept (royal 30 → 34). Lowest now: the breach (30). Across the board the weakest column is
**speed** (5 in five stills): the open spaces feel like cruising. That is next.

## Round 09: speed you can see in a still

Round 08's CI: green on all three engines.

The weakest column across the stills was **speed** (5 in the title, chamber, outside, breach
and royal hall). The open spaces read as cruising because the only speed cue was eight
one-pixel lines, which vanish at 195 px wide.
- **Speed lines are tapered wedges** (thin at the vanishing-point end, 1–4 px at the outer end,
  wider with boost), and there are more of them (8 + 12·boost + speed term, was 4 + 10·boost).
- **Wind streaks past Zip**: 3–6 short wedges whip down past his sides, faster on boost. They
  tie the speed to the character, not only to the frame edge.
- Tried and dropped inside the round: two parallel 1-px lines per streak. Still too thin.

![round 09](docs/art/round-09/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | **6** | 7 |
| chamber | 7 | 6 | 7 | **6** | 6 |
| corridor | 6 | 6 | 6 | 6 | 6 |
| river | 8 | 7 | 7 | 7 | 7 |
| drop | 8 | 7 | 6 | **8** | 7 |
| nursery | 7 | 7 | 7 | 6 | 7 |
| outside | 9 | 8 | 7 | **6** | 8 |
| breach | 7 | 6 | 6 | **6** | 6 |
| royal | 8 | 7 | 7 | **6** | 7 |

Kept (+7 across the set). Lowest now: the breach (31) and the chamber (32).

## Round 10: the Breach, second pass

The breach (31) still had a black top third, a near-black floor, and big translucent red haze
discs from the ember glows at every spike base.
- **Crimson smoke sky** instead of black, with the burning band raised so it sits behind the
  shards; the black shard silhouettes now read against it.
- **Lava fissures**: the floor cracks are glowing strips with a white-hot core, twice as many,
  out to 34 m. The floor reads as a floor, and they rush past, which adds speed.
- **Less haze**: spike-base glows are smaller and half as bright.
- Hanging shards lowered from 8 m to 5.6 m. Barely visible change in the still; kept because it
  is harmless.

![round 10](docs/art/round-10/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| title | 8 | 7 | 8 | 6 | 7 |
| chamber | 7 | 6 | 7 | 6 | 6 |
| corridor | 6 | 6 | 6 | 6 | 6 |
| river | 8 | 7 | 7 | 7 | 7 |
| drop | 8 | 7 | 6 | 8 | 7 |
| nursery | 7 | 7 | 7 | 6 | 7 |
| outside | 9 | 8 | 7 | 6 | 8 |
| breach | 7 | **7** | **7** | 6 | 6 |
| royal | 8 | 7 | 7 | 6 | 7 |

Kept (breach 31 → 33). Its top third is still plain. Lowest now: the chamber (32), whose
"wow" moment is not happening in the still.

## Round 11: the Great Chamber gets its falls

The chamber (32) is meant to be the "wow" space, but in the hero still the right-hand pillar
was a dull brown pole. I relaid the honey falls so that they land in shot: six falls at
varied widths, one per side every ~24 m, plus a 3.2 m-wide honey curtain dead ahead at 104 m.
- The brown pole on the right is now a glowing amber fall with a bright core line, and it
  catches the green rival's trail.
- The central curtain is past the hero still's draw distance, so it is a reveal later in
  the chamber, not part of this still.

![round 11](docs/art/round-11/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| chamber | 7 | **7** | 7 | 6 | **7** |

Other stills unchanged. Kept (chamber 32 → 34). Lowest now: the corridor (30).

## Round 12: Zip pops in the comb tubes

In the corridor still (30), Zip's yellow-and-black body sank into the bright amber comb walls.
- **Dark backing disc** (plum, alpha 140) behind Zip, drawn only inside closed tubes, scaled by
  how closed the tube is. A first try drew it everywhere, and in the dark rooms it read as a
  murky bubble, so it is now corridor-only.

![round 12](docs/art/round-12/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| corridor | 6 | 6 | **7** | 6 | 6 |

Other stills unchanged. Kept (corridor 30 → 31).

## Round 13: speed hoops in the corridors

The corridor (31) was still one continuous amber blur with no beat to it.
- **Speed hoops**: a hex ring every 8 m down every corridor, inset from the walls, drawn as a
  dark band in the zone's far-fog colour with a bright core in its vanishing-point glow. Each
  corridor's hoops carry its destination's colours, and they stream past at speed.
- Two misses on the way, logged for honesty:
  - Additive-only gold rings were invisible on gold walls.
  - Spaced 14 m apart, no ring landed in the still.
  - Verified in a node render diff (hoops on/off) before re-capturing.
- Cost: 24 extra polys per frame; corridor build p95 stays at 1.8–3.1 ms in `bench-spaces`.

![round 13](docs/art/round-13/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| corridor | **7** | 6 | 7 | **7** | 6 |

Other stills unchanged. Kept (corridor 31 → 33).

## Round 14: the Drop reads

In the Drop (readability 6), Zip is yellow on a ring of bright yellow comb, right at its edge.
- The round-12 dark backing now also shows in the Drop (scaled by openness, 0.8×), so Zip reads
  as a clear silhouette over the ring. Other open spaces still don't get it, because in dark
  rooms it reads as a murky bubble.

![round 14](docs/art/round-14/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| drop | 8 | 7 | **7** | 8 | 7 |

Other stills unchanged. Kept (drop 36 → 37).

## Round 15: Breach alarm pulse (reverted)

I tried to raise the breach's wow (6) with a pulsing red-orange "hive alarm" glow in from the
screen edges (left, right and top, four stacked additive bands).
- At a subtle strength it was invisible in the still: red on red.
- At a visible strength (alpha 64) it washed the whole frame toward flat orange, lowered the
  contrast of the shards and wasps, and showed hard stepped bands at the edges. It read worse.

![round 15](docs/art/round-15/sheet.png) (the reverted attempt)

**Reverted.** No score change. A better way to make the breach more dramatic is a real event,
such as a wasp swooping across the racing line or the comb wall cracking open, not a
screen-space tint.

---

# Next run: speed, events, forks, then make it playable

## Round 16: speed in the open spaces

Speed was the weakest score (6) in most open spaces: nothing passed close to the camera, so big
rooms felt floaty. Changes:
- **Near-camera foreground** (`nearProps`): every 4.5 m, alternating sides, something stands
  1.25–1.85 m beside the racing line and whips past big at the screen edge:
  - Great Chamber: hanging comb strands with honey beads and falling drops
  - Honey River: honey streams pouring from the roof, with splash glows
  - Nursery Hall: wax pillars with glowing windows
  - Breakout: tall flower stems, heads drawn with primitives, so they don't thrash the sprite
    cache this close
  - Wasp Breach: torn comb fangs shedding sparks
  - Royal Hall: banners, every 9 m and further out, after the first try blocked the top of the
    screen
- **Motion smear**: anything within 7 m draws two ghost copies further back along its motion.
- **Streaming motes**: 26 streaks per frame in the space's colour, recycled through a 14 m slab
  around the camera.
- **Floor dashes**: 16 bright dashes rush along the floor under Zip, like road markings.
- **Lower flight line**:
  - Great Chamber: 2.6 m over the floor (was 7 m)
  - Breakout: 1.5 m over the meadow
  - Wasp Breach, Nursery Hall, Royal Hall: lowered too
  - Floor stripes are finer (2.2–2.6 m), so the ground rushes past.
- **Wider FOV in the open**: `fovFor()` is shared by the game and offline renders, and adds 7% at
  full openness.
- **Camera buzz**: grows above 19 m/s and with boost (off in reduced-motion mode).
- Cost: open-space build p95 1.5–2.4 ms in `bench-spaces`. Chromium e2e cpuP95 is 5.8 ms on the
  title and 7.8 ms mid-race.

![round 16](docs/art/round-16/sheet.png)

| still | variety | fun | readability | speed | wow |
|---|---|---|---|---|---|
| chamber | 7 | 7 | 7 | **8** | 7 |
| river | 8 | 7 | 7 | **8** | 7 |
| drop | 8 | 7 | 7 | 8 | 7 |
| nursery | 7 | 7 | 7 | **8** | 7 |
| outside | 9 | 8 | 7 | **8** | 8 |
| breach | 7 | 7 | 7 | **7** | 6 |
| royal | 8 | 7 | 7 | **8** | 7 |

Kept. The breach is held back by its own clutter; the events come next.

## Round 17: Breach events + track items
- **Items as data** (`src/world/items.ts`): every pollen, ring, hazard and event is placed once, at a fixed (s, x, y). The renderer draws from the same list that gameplay collides with. Event animations converge on their item's point exactly as Zip arrives, so a dodge looks and plays the same.
- **Breach events per pass (4):** a wasp dive across the line at u=28, a wax chunk falling and smashing at u=62, a wasp knocking a rival into the wall at u=92, and a second dive from the other side at u=104. Each is telegraphed 24–30 m ahead by a flashing red and white reticle with a "!" on the impact point.
- **Readability fixes:** the first dive wasps were orange on red and you couldn't see them. They are now yellow and black (`LOOK_WASP_DIVE`) with a pale halo. Reticle glow is capped at 36 px and the "!" at 16 px so they don't flood the screen up close. I removed the red flicker discs because they only added haze. Ambient wasps now stay off the racing line.
- **Not great:** the Breach still has a large red haze disc that flattens contrast, and the knock event is busy, so it reads as "wasp + rival tumble" rather than a clean beat. Breach speed: 7 → 7.5.
- Perf (Chromium e2e): title cpuP95 7.0 ms, race 9.1 ms. Under the 12 ms gate.

## Round 18: Readable forks + Chamber money shot
- **Fork arches:** 20 m before each fork's far wall (about 2 s at cruise, and visible from about 40 m), each branch gets a thick hexagonal arch with a sign board on top.
  - Main branch: the arch takes the colour of the space it leads to (river orange, outside sky blue…) and carries a pollen icon.
  - Shortcut: red, with a skull icon and a fast pulse.
  - The arches stand on the two pollen trails, so the trail runs through its arch.
- **Peek:** the main hole glows in its destination colour with a white core, and the shortcut hole glows red.
- **Fixes:**
  - The shortcut hole now always sits on `shortcutSide()`. The old far wall used the opposite side from the gameplay item, so the pollen trail led to a blank wall.
  - Packed colours in the Float32 prop buffer came out shifted (the first arches turned green). Props now pass a palette index.
- **Chamber curtain:** moved from u=104 on the centre line to u=46, 3.1 m right of the line, 2.6 m wide. The title shot now starts 24 m before it, and the chamber hero still 16 m before it. The sheet now fills the right third of the frame while you fly past it, instead of appearing far down the room.

## Round 19: PLAYABLE (stage 3 + basic stage 4)
- **Steering (relative drag):** drag anywhere, and Zip moves by how far your finger moves, not to where it is.
  - In tubes, horizontal drag orbits Zip round the wall and vertical drag moves him toward the centre or the edge.
  - In open spaces, drag offsets him from the racing line (±3.4 m, -1.6..+2.2 m). The offset closes smoothly on each mouth so he always threads the hole. At forks, the shortcut side opens up to the side hole.
  - Steering runs on a critically damped spring. Stiffness is 16 in tubes and 11 in the open, against 4.2 for the cinematic attract pilot. Keyboard: arrows/WASD, Space or Shift to boost, R/Enter to rematch, Esc for the menu.
- **Boost:** a big button bottom right with a 20-segment meter round its rim. Hold to burn (0.38/s). Pollen refills 4.5% each, a ring gives a free 1.3 s burst plus 15%, and a slow trickle refills it.
- **Pollen chain:** each pollen in a chain plays the next note up a pentatonic scale, and "X5"-style pops appear from 3 on. The chain breaks after 1.4 s without pollen, or on a hit.
- **Hazards slow, never kill:** drips, geysers, wasp dives, the falling chunk and the knocked rival. A hit drops speed to ×0.55 and recovers over 1.1 s, with a red edge flash, camera shake, "OUCH!" and a thud.
- **Race:** 3-2-1-GO countdown with beeps, then 5 rivals, which are now real racers with their own track distance.
  - The rivals are rubber-banded so the field stays close, and they boost now and then.
  - The lap is 1434 m through a chequered start/finish gate. The HUD shows place, time, pollen and a progress strip.
  - Results show place, time, best (localStorage), pollen and shortcuts, with a NEW BEST flash. REMATCH restarts in 61 ms (measured in the browser). MENU returns to the title.
- **Tuning from a headless sim test** (`tests/unit/race.test.ts`):
  - At first, hands-off flying collected 62% of the pollen, so steering didn't matter. I widened the pollen swings (corridor spiral ±1.9 rad, open trails ±1.9/1.7 m) and tightened the pickup radius to 0.55 m. Hands-off now gets 136 and a pollen-chasing bot 225.
  - Fork shortcuts never triggered, because at the far wall the tube blend had already pulled Zip back to the centre. The trigger now sits 6 m before the wall, and all 3 work, each saving 24 m.
- **Feel Lab** (`?feel`): DOM sliders for 11 values (steer sensitivity ×3, springs ×2, cruise, boost, drain, pollen fill, hit slow, recovery), saved in localStorage, with a reset button.
- **First-race hint:** "DRAG TO STEER" with a sliding finger, and "HOLD TO BOOST" with an arrow to the button. It shows through the countdown and the first 5 s, once per device.
- **Audio** (WebAudio, procedural):
  - wind noise whose level and band-pass frequency rise with speed, boost and openness;
  - pollen notes, ring whoosh, hit thud, shortcut arpeggio, countdown beeps, overtake blip and finish fanfare.
- **Perf while racing 5 rivals:** cpuP95 8.2 ms Chromium, 10 Firefox, 11 WebKit. The WebKit title screen sits at 11 ms p95, with one 13 ms outlier out of 3 runs. That is the thinnest margin, so I'm watching it.
- **Known issue:** the honey curtain at u=46 is within steering reach, and flying through it fills the screen with yellow for about half a second. I've kept it for now: it reads as "splash through the waterfall".

# Run 1: playable, fast, juicy

## Round 20: Game feel pass
- **Steering:** the springs are stiffer (critically damped, stiffness 22 in tubes and 16 in the open, up from 16/11). That puts the time constant at about 45–60 ms, so Zip follows the thumb with no visible lag. The Feel Lab storage key is bumped to v2 so the new defaults apply.
  - Zip **banks**: pre-painted tilt sprites, ±3 steps of 0.11 rad, driven by his sideways velocity (the tube orbit relative to the camera roll, or the drift in open spaces) and smoothed over 70 ms.
  - The tilted variants are warmed at boot, so nothing is painted mid-race.
- **Pollen:** each pickup in a chain plays the next note up a pentatonic scale, and the chain resets after 1.5 s.
  - A gold particle flies from Zip to the counter on an eased curve with a sideways flick. When it lands, the counter pops a size up with a glow.
- **Near miss:** a hazard passing 0–0.7 m outside its hit radius counts as a dodge. It triggers a "CLOSE!" pop by Zip, 60 ms of slow motion (×0.3), a white sparkle burst, a whoosh and a light haptic tick.
  - Close calls are counted on the results screen.
- **Boost:** the FOV punches 13% wider and settles over 0.22 s. A sub-bass whoomp (70 Hz sine plus a rising noise hiss) and a medium haptic play.
  - Zip's new trail ignites: it turns orange with a white core and gets wider and longer.
- **Zip's trail:** a ribbon behind Zip made from his recent screen positions, streaming down toward the camera. Its length is wired to a `trailLen` value that Run 2's Flow meter will drive.
- **Hit:** 50 ms hit-stop (the sim freezes), camera shake, a red edge flash and dark honey splats that slap onto the "lens" and slide down. Speed drops to ×0.55 and recovers smoothly; there is never a dead stop. A heavy haptic plays.
- **Overtake:** a "+1" pops by the place counter (eased back-out), with a whoosh and a blip.
- **Finish:**
  - the last 22 m play in slow motion, easing down to ×0.42;
  - pollen-coloured confetti and a success haptic;
  - results animate in: the heading drops with an overshoot, then each row slides in with its number rolling up (time, best, pollen, close calls, shortcuts), and REMATCH rises in.
  - REMATCH is tappable from the first frame of the results.
- **Haptics:** `core/haptics.ts` calls Capacitor Haptics when the native shell provides it, and does nothing on the web.
- **Easing:** every HUD animation uses easeOutBack, easeOutCubic, easeInCubic or easeInOut. There are no linear snaps.

## Round 20: HUD
- **Top left:** place, big (scale 4), with "/6".
- **Top right:** time (scale 2) and the pollen count (scale 2, popping).
- **Progress bar** under the top row: the lap from start to finish, rivals as dots in their trail colours, Zip as a bigger gold dot, and a chequered flag at the end.
- **Bottom right:** the boost button with its meter.
- **Space banners** (the zone names) slam in when Zip enters each space.
- **Safe area:** the canvas already sits inside `env(safe-area-inset-*)`, because `#game` is padded, so the HUD only adds a 2 px margin for rounded corners.

## Round 21: Self-playtest (`scripts/playtest.ts`, `scripts/replay.mjs`)
The playtest runs 20 headless races per skill level. Its bot is human-ish: it re-plans every 0.2–0.35 s, aims with noise, dodges hazards it sees and chases pollen, rings and shortcuts.

**Findings and fixes:**
1. **Unfair: every corridor's honey drip was hit 20 of 20 times, even by a perfect dodger.**
   - The drips sat 8 m before each mouth, where Zip is eased to the bottom of the tube to thread the hole, and within hit range of that spot.
   - Fix: they now sit 33 m in, 117° round the tube from the pollen spiral.
   - After the fix, the worst hazard is hit in 7/20 races by a decent bot and 1/20 by a near-perfect one. Close calls per race rose from 1.8 to 7.4, because hazards are now near the line rather than on it.
2. **Too easy: the skilled bot won 20/20.**
   - Rival base pace is now 1.07–1.23× cruise, and they boost more often. The rubber band is mild, at ±8%.
   - Result:

     | Bot | Avg place | 1st place finishes |
     |---|---|---|
     | Skilled (0.9) | 2.1 | 3/20 |
     | Middling (0.6) | 2.4 | — |
     | Sloppy (0.3) | 3.1 | — |
     | Hands-off | 6th, every race | — |
3. **Boring stretches of more than 3 s:** a few of 3–4 s, late in the Breach and at the river exit. Every open space now gets a third pollen trail at 78–90% of its length, except forks, which already have their branch trails.
4. **Honey curtain:** the bot steered into it every race. Its half-width of 2.6 m put the inner edge 0.5 m from the line, and the screen went fully yellow.
   - Fix: the curtain is now 1.5 m half-width, centred 3.5 m right of the line. A soft steering edge beside it stops Zip 0.7 m short, so you skim it.
5. **Watched replays:** 5 browser races with a bot on real mouse and keys, one frame per second.
   - Found: Space, the boost key, restarted the race the instant it finished, skipping the results. Key rematch now needs the results to have been up for 1.2 s, and ignores key repeat.
   - HUD and pops read fine. The pollen count was too small to read at a glance, so it is now scale 2.
- **Perf** (Chromium e2e): title 5.8 ms, mid-race 7.3 ms, racing 5 rivals 7.0 ms p95.

## Round 22: Run 2: sound, rivals, Flow + Surge, menus
**Audio** (`src/audio/music.ts`, `src/audio/sfx.ts`): original Web Audio synthesis only, no samples.
- **Music:** a 132 BPM chiptune with four stems (drums, bass, arp, lead).
  - Every space kind has its own variation and key. A change crossfades over the next bar.
  - Outside, it opens up: a bright mixolydian, four-on-the-floor, with the lead always in.
- **Stem layering:**
  - The title plays a chill mix. The countdown plays the arp alone.
  - Racing has drums and bass. Flow brings in the arp, then the lead.
  - Honey Surge plays the full mix with the lead an octave up.
- **Mix:**
  - The chain is stems → hit low-pass → duck → music volume → master → limiter. SFX have their own bus.
  - Big moments (hit, Surge, finish) duck the music.
  - Settings has music and SFX sliders and mute. M toggles mute.

**Rivals** (`src/sim/rivals.ts`): the roster is VEX, TANK, JINX, RONIN and GLITCH. Each rival has a pace, acceleration, dodge chance, mistake rate, fork risk, boost habit and line stiffness.
- **Movement:** they fly real cross-section positions, interpolated in the renderer, not fixed lanes.
- **Choices:** each rival sees each item its own way, through a deterministic hash per (rival, item).
  - Greedy rivals bend toward pollen; risk-takers line up for fork holes 40 m out.
  - They mostly step around hazards. RONIN dodges 95% of the time, TANK doesn't bother.
- **Mistakes:** a rival sometimes wobbles off its line for half a second.
- **Personalities:**
  - VEX cuts across into your line when you're 1–9 m behind.
  - TANK takes 2.6 s to wind up off the grid, and a hazard costs him 6%, not 40%.
  - GLITCH blinks sideways and boosts in short, frequent bursts.
  - JINX takes forks.
- **Bumps** shove both bees apart.
  - From behind, you lose 10%, or 22% against TANK.
  - In a Surge, the rival is the one knocked.
- **Slipstream:** sit within about 1 m of a rival's line, 0.8–9 m behind, to draft, worth up to +7% top speed.
  - The HUD shows streaks, and a hum rises with the draft.
  - Pull out or pass while the draft is above 45% for a slingshot: +12% for 1.3 s.
  - Drafting only counts from 2 s after GO, because on the grid everyone is in a wake.
- **Intro cards** run over a countdown lengthened by 1.4 s. **Post-race line:** the winner's taunt if you lost; respect from the runner-up if you won.

**Flow + Honey Surge:**
- **Flow builds from:**
  - pollen: +1.1%, up to +2.1% with the chain;
  - rings: +4%;
  - near misses: +7%;
  - drafting: +4%/s;
  - slingshots: +6%;
  - shortcuts: +12%.
- **Flow drains:** it ebbs at 1.5%/s, and a hit keeps only 45% of it, with an "unwind" sound.
- **Full Flow waits for you.** The first build let it decay off 1.0 on the next tick, so the Surge was armed for a single frame. Caught while capturing stills.
- **Flow on screen:**
  - post-FX saturation, up to -0.45 desat;
  - Zip's trail length, 0.3 → 1.0;
  - the music layers;
  - a ring round the boost button that reads SURGE! when full.
- **Surge:** 6 s at 1.15× boost speed with the full mix. Hazards become twinkling star clusters you phase through.
  - The world goes gold through a uGold post grade. The first version was a sepia wash that flattened everything, so it is now a warm multiply that keeps hue and contrast.

**Retune** (`scripts/playtest.ts`, 20 races each; it now also reports drafts, slings, Surges, bumps and per-rival rank, hits and shortcuts).
- **Before retuning:** the skilled bot won 20/20, because drafting and Surges are a big new edge.
- **Fixes:** rival paces raised to 1.25–1.36× cruise; Flow gains halved; draft lift cut from +10% to +7%.

Final numbers, after the "full Flow waits" fix:

| Bot | Avg place | 1st place finishes | Surges per race |
|---|---|---|---|
| Skilled (0.9) | 2.0 | 6/20 | 2.1 |
| Middling (0.6) | 2.8 | 5/20 | 1.8 |
| Sloppy (0.3) | 4.2 | 1/20 | 1.4 |
| Hands-off | 6th, every race | — | — |

Rival character shows in the numbers: RONIN almost never hits anything (0.1 hazards per race) and never takes a fork. TANK hits about 8 hazards per race and shrugs them off. JINX takes both forks but finishes last of the five.

**Title and menus:**
- All five rivals loop round Zip on staggered orbits, with TANK flying wide.
- Under PLAY is a row of pills: SETTINGS, GARAGE, DAILY, RANKS.
  - GARAGE, DAILY and RANKS show a "COMING SOON" toast.
  - SETTINGS opens a DOM sheet: music, SFX, mute, haptics, reduced effects. Changes apply at once and persist.
- Tapping PLAY, or anywhere else, goes straight into the countdown with no fade.

## Round 23: Run 3: the glitch hunt

**Method.** `scripts/frames.mjs` records every frame at 60 fps in capture mode (no skipping) with per-frame telemetry: camera, Zip's screen position, sim ticks, interpolation alpha, quality. `scripts/glitch.py` then steps through each run and flags:
- **flicker:** A-B-A pixels (a pixel changes and changes back next frame);
- **pop:** frame difference far above its ±10-frame median;
- **flash:** a one-frame brightness spike;
- **zip wobble:** a second-difference spike in Zip's screen position.

A Node scan (render every tick of a full lap offline, flag mean-luminance jumps and any single draw covering more than 60% of the screen) found the culprits behind each flag.

Scenarios: title (180 frames), stationary camera at 40 m and 340 m, a fly-through of every space type (300 frames each: 50 corridor→Chamber, 175 Chamber fork, 285 River, 485 Drop, 675 Nursery, 875 Outside fork, 1100 Breach, 1295 Royal), a Surge (480 frames) and a full bot race (4,700 frames, 78 s). Captures are in `docs/art/run3/`.

### Glitch list (before), with timestamps, and what fixed each one

| # | Where / when (capture, time) | Glitch | Cause | Fix |
|---|---|---|---|---|
| 1 | Outside 1.83 s, 4.38 s; Breach 3.48 s, 4.85 s; race 6.8 s, 15.2 s, 30.8 s, 32.3 s, 39.7 s, 44.9 s, 48.5 s, 58.1 s | Whole frame goes dark purple or white for exactly one frame (flash metric 66–175) | A rect clipped wholly off the left edge gave `TypedArray.fill` a negative end index, which counts from the end of the buffer: one tiny off-screen rect flooded most of the frame | `span()` returns on an empty span; unit test added |
| 2 | Corridor→Chamber 0.25 s | Chamber props (comb chunk, pole) drawn over the corridor walls for single frames | Props were flushed by a depth threshold, so a prop just short of the chamber start drew in the corridor pass, unclipped | Props carry their segment tag; stable sort by (segment, depth, push order) |
| 3 | Every corridor | Wall cells change colour in visible steps as they approach; screen-space dither swims as the camera sways | Fog levels were stepped and randomly rounded; ramp shades dithered with a screen-anchored Bayer pattern | Continuous fog and ramp blending (bilinear in the pre-fogged tables), one flat colour per polygon |
| 4 | Chamber 2.5 s and others | Pollen orbs and rings balloon through the lens then vanish (flash 24) | Drawn at full opacity right up to the near plane | Generic per-prop fade across 1.2→0.35 m (display-list `fade`), orbs and rings fade too |
| 5 | Nursery, Outside, River | Near floor tiles, flowers and quads vanish whole while still on screen, or project thousands of pixels wide | Whole-tile culling at 0.6 m; no near-plane clipping | Sutherland–Hodgman near clip (`render/clip.ts`) for world quads and floor hexes |
| 6 | Corridor→Chamber 1.20 s (f72) | A big white exit glow vanishes the frame the corridor ends; screen brightens in one frame | Exit light stayed at full strength to the mouth; entry burst started at full strength | Exit light hands over over the last 6 m; entry burst swells over ~3 m |
| 7 | Chamber exit (s 221) | Destination-colour peek glow balloons through the exit hole, then vanishes | No fade with distance | Peek glows fade over the last 6 m before the wall |
| 8 | Drop 560 m; Nursery exit 812 m | The far end wall pops in at draw distance; at the exit its corners vanish at 0.6 m | Hard visibility limits | End walls fade in over their first 12 m in range and out over the last 2.4 m |
| 9 | Corridor→Chamber f72, Royal, race 42.4 s, 49.4 s | Zip jumps ±2–4 px for a frame at every open-space entry | The entry shake started at full amplitude (2.4 px) on the first open frame, and used 61/53 rad/s sines (random-looking jumps at 60 Hz) | Smooth value noise (`core/noise.ts`) with an eased attack; the speed buzz and hit shake use it too, and hit shake ramps in over 30 ms |
| 10 | Every open-space entry | Zip's tilt pops | Lean formula switched hard at openness 0.5 | Tube and open lean blended by openness |
| 11 | Breach approach | Light strobes | Ambient flicker was 11 Hz random steps | Smooth noise breathing |
| 12 | Far tunnel, glows | Far-end rings and low-alpha glows crawl | Screen-space dither inside moving shapes; Bayer dither in additive blend | Flat ring colours, rounded additive |
| 13 | Corridor cells at 7.5 m and 14 m | Cell detail pops between LOD levels | Hard LOD switch | 1.5 m cross-fade bands at both LOD boundaries |
| 14 | Any device near budget | Quality level flip-flops, detail range jumps | 1.5 s check with no hysteresis; hard lodNear switch | Step down after 1 s over budget, up after 5 s comfortably under; detail range glides over ~0.8 s |
| 15 | All frames | Uneven motion from rAF timestamp jitter | Raw frame deltas, timed from inside update() | `FramePacer`: vsync timestamp, snap to the learned refresh interval with drift repaid, spikes clamped at 0.1 s; 120 Hz learned within ~10 frames |
| 16 | HUD | Chromatic aberration, bloom, vignette and gold grade applied to text | HUD in the same texture as the world | HUD and title on their own straight-alpha layer composited after post-FX |
| 17 | Bloom | Small bright sparks blink as they move | Half-res bright pass point-sampled one pixel in four | 2×2 box of thresholded taps |
| 18 | Post grain | Dither crawl | Grain re-seeded 12×/s | Static grain |
| 19 | HUD numbers | Counters shuffle sideways | Proportional "1" | Tabular digits |
| 20 | Startup | Blank or unscaled canvas for a frame | Canvas shown before the first frame | Canvas hidden until two frames are presented, then a 0.3 s fade |
| 21 | Race start, rematch, menu, title loop | Hard camera cuts | Camera jumps on screen | A dark veil over the world: lifts after a cut; the title loop dips out and back in |

**Not glitches (kept):** Zip's and the rivals' wing flap; the deliberate speed buzz at top speed; hazards and lanterns passing close (now faded).

**Pixel camera note.** The view is a projected 3D tunnel, not a scrolling plane, so there is no single scroll offset to snap. The shimmer the brief describes came from screen-anchored dither (#3, #12, #18) and stepped colours, and those are gone. Sprites are snapped once after projection (`Math.round`) and HUD positions are integers.

### After (same captures, same metrics)

| Capture | flash max before → after | pop max before → after |
|---|---|---|
| River 285 | 10.3 → 5.6 | 3.04 → 1.37 |
| Drop 485 | 23.8 → 7.6 | 1.73 → 1.83 |
| Nursery 675 | 15.1 → 6.8 | 1.66 → 1.42 |
| Outside 875 | 107.3 → 5.0 | 6.47 → 2.16 |
| Breach 1100 | 175.1 → 4.9 | 13.26 → 2.10 |
| Royal 1295 | 5.2 → 3.6 | 3.04 → 1.47 |
| Surge (8 s) | 14.3 → 14.0 | 1.71 → 1.45 |
| Full race (78 s) | 106.2 → 16.8 | 6.85 → 2.80 |

Zip wobbles in the full race went from 5 to 1; the one left (65.2 s) is a rival bump shove, which is intentional. The Surge's flash values are its gold-grade pulses. The largest remaining race "flash" (34.7 s) was a Nursery pillar fading past the lens in about one frame at full speed, so the pass fade now starts right behind Zip (1.2 m) and takes 2–3 frames. Strips: `docs/art/run3/glitch_*.png` (before on top, after below).

The remaining flash values (3–8) are legitimate motion: a lantern or hazard passing close, the entry swell. The offline full-lap scan shows no single-frame luminance jump above 25/255 anywhere on the track (before: 9 such frames, up to 105).

## Round 24: Run 3: the open issues from Run 2

**Intro cards and countdown.** The first race of a session keeps the full roster cards and the 1 s countdown beats. From the second race on, only the nemesis (whoever finished just ahead of Zip last time) gets a card, with a NEMESIS tag, in a 0.6 s quick intro, and the beats drop to 0.7 s: about 2.7 s from tap to GO (under 3 s). A tap or Space during the intro or countdown skips straight to the last beat.

**Bumps.** Rivals now look ahead (3 m back to 4 m ahead) and steer around Zip when he is within 1.7 m; TANK, who is unstoppable, barely bothers. A bump costs Zip 5% speed (12% against TANK) instead of 15%, the rival slows to 90%, and the same pair can't bump again for 2.5 s. Aggressive bots now average 3.4–3.6 bumps a race (was 9+).

**Rival spread.** Each rival has a pace curve over the race (`paceCurve` in rivals.ts): VEX goes out hard and fades, TANK starts slow and is strongest late, JINX is flat and slow but cuts corners, RONIN is dead steady, and GLITCH surges and stalls on an 8.5 s cycle. The rubber band is capped at ±4%. Playtest, 20 races each:

| Bot skill | Avg place | Wins | Bumps | Rival spread, first to last (median, range) |
|---|---|---|---|---|
| 0.9 | 2.1 | 4 | 3.5 | 6.2 s (3.9–8.4) |
| 0.6 | 2.8 | 1 | 3.6 | 6.3 s (3.9–8.3) |
| 0.3 | 3.8 | 0 | 3.5 | 6.3 s (3.6–8.8) |

The bot that plays these races (`src/sim/bot.ts`) is shared by the playtest and a capture-mode autopilot (`__hive.autopilot(skill)`), so recorded footage shows a real driver.

**Full-race GIF.** `BOT=0.9 node scripts/gif.mjs out.gif 3 0 75 12`. The skilled bot hits a Honey Surge at 30.7 s and finishes 4th in 54.7 s: `docs/art/run3/full-race.gif`, kept at 8 fps and 40 colours so it stays around 14 MB.

**Audio safety.**
- `scripts/audio-levels.mjs` renders every one-shot, the ambience beds, and the title, race and Surge music through the real mix graph in an OfflineAudioContext. It measures the loudest 50 ms RMS of each with both faders equal.
- It fails if any sound is more than 3 dB above the music peak. CI runs it after the Chromium suite.
- The loudest sound is the wasp warning at −3.4 dB under the music. The hard hit and whoomp are −5 and −6 dB under. Everything else is −9 dB or quieter.
- New defaults are gentler: master 0.7 (was 0.8), music 0.6 (was 0.7), SFX 0.75 (was 0.9). The −4 dB limiter stays.
- Nothing plays before the first tap. The AudioContext is created only inside `Sfx.unlock()`, which is called only from pointer and key handlers, and the music starts there. The context suspends when the page is hidden.

## Round 25: Run 3: progression, skins, Garage, iOS shell

**Progression (`src/meta/progress.ts`, pure functions; `profile.ts` stores them).**
- **Pollen, every race.** The payout adds:
  - placement: 60 / 45 / 35 / 26 / 20 / 15 for 1st to 6th;
  - collected pollen ÷ 4;
  - 4 per overtake (up to 10);
  - 3 per close call (up to 15);
  - 20 per Surge.

  Last place with nothing collected still pays 15. A skilled bot race pays about 150–200, plus missions.
- **XP and Hive Rank 1–50.** Rank n costs 200 + 40(n−1) XP, so about 300 races to Rank 50. A race gives 80 XP, plus 20 per place above last, plus close calls, Surges and overtakes, plus 30 for a clean race (no hits).
- **Rank rewards.** Every rank pays Pollen (60 + 15·rank, +150 on every fifth rank, +1000 at Rank 50). Ranks 3, 12 and 25 give a skin instead, plus half the Pollen.
- **Daily missions.** The day's three missions are picked from a hash of the date, so everyone gets the same set that day. The first is always an easy one. There are 11 templates. Missions pay out the moment the race that completes them finishes.
- **Personal best.** One best per track id. The results screen shows NEW BEST!, "0.4 S FROM YOUR BEST" or FIRST TIME ON THE BOARD.
- **Save.** One versioned JSON object under `hive-rush.profile.v1`. Every read and write is in a try/catch, and `sanitize()` repairs bad data. The Run 1–2 best time migrates over. `ProfileStore` is the seam where a Supabase store will go (one row, `data jsonb`).
- **Results screen.**
  - TIME rolls up, then the best line.
  - The big +POLLEN number counts up as each line ticks in (place, collected, overtakes, close calls, Surges, then missions and rank rewards), with the wallet total beside it.
  - Then the Hive Rank bar fills. Each rank gained gets RANK UP!: rays, the number slams in, the reward shows, and the Surge sound plus a success haptic play.
  - A skin won shows as a ribbon.
  - The rival's quip shows only when there's room.
- **Title.** A chip at the top right shows the rank, the wallet and today's missions done.
- **DAILY and RANKS.** Sheets in the same style as Settings. Daily shows progress bars and the time until the missions roll over. Ranks lists every reward and scrolls to the next one.

**Skins (`src/skins/`).**
- One JSON manifest per skin covers:
  - palette (4 body shades, stripe, accent, eyes, optional emissive glow), pattern and accessory;
  - wing style;
  - trail, boost, hit and finish effects;
  - Garage idle;
  - rarity and unlock source.
- `validateSkin()` rejects anything malformed or stat-like. The unit test runs it over every file, checks the unlock data against the progression rules, checks that nothing in `src/sim/` imports skins, and checks that every pair of skins differs in more than 25% of sprite pixels.
- The painter got patterns (stripes, fuzzy, gloss, neon, cracks), accessories (scarf, goggles, visor, crown, horns), wing styles (round, long, swept, quad, crystal, ember) and pupil and emissive colours, in all three views.
- Trails: ribbon, puffs, chips, embers, twin, wisp, fire, sparkle. Boost bursts: flare, ring, fire, lightning. Hits: splat, chips, shards, glitch, wisp, lava. Finishes: confetti, fireworks, wisps, embers, crowns.

| Skin | Rarity | Look | Unlock |
|---|---|---|---|
| Honey | Common | The original: gold, pink scarf | Starter |
| Bumble | Common | Dark fuzzy head, wide bands, orange tail | Hive Rank 3 |
| Carpenter | Rare | Glossy blue-black shell, violet long wings, goggles; wood-chip trail | 900 Pollen |
| Hornet | Rare | Slim red wasp, swept wings, visor; ember trail, fire boost, fireworks | First win (or 1500 Pollen) |
| Neon | Epic | Midnight body, laser-pink stripes, crystal cyan wings; twin pink/cyan trail, lightning boost | 2400 Pollen |
| Ghost | Epic | Pale moonlight, cyan eyes, crystal wings; wisp trail | Hive Rank 12 |
| Magma | Legendary | Black rock with molten cracks, horns, ember wings; fire trail, lava hit, rising embers | 6000 Pollen |
| Royal | Legendary | Purple and gold, crown, four wings; sparkle trail, crowns at the finish | Hive Rank 25 |

**Garage.**
- Zip turns on a honeycomb pedestal. The view switches face, side and back by quadrant, the width squashes with the turn, and each pose is cached.
- A spotlight cone and floor glow in the rarity colour, with fixed-seed motes rising through it. Each skin plays its idle (bounce, hover, float, pulse, smolder, regal).
- A carousel of all eight skins. Locked ones are darkened, with a padlock and how to unlock them.
- EQUIP, BUY n and TEST FLIGHT. Test flight is 10 s down the first corridor in that skin, with boost bursts at 1.5, 4, 6.5 and 9 s. Tap to exit.
- Equipping or unlocking plays its own moment: rays, a flash, a ring of sparks, a fast double spin, a banner, the Surge or fanfare sound, and a success haptic. Not enough Pollen shakes the wallet.
- The equipped skin flies on the title and in races.

**Glitch check on the new screens.** Same tools as Round 23:
- **Garage (520 frames, scripted taps).** World flicker mean 0.09%, flash max 0.8, zip wobbles 0. The only pops are the scripted taps (carousel step and skin swap at 1, 2, 3 and 6.5 s), which are user-driven changes.
- **Results (360 frames).** Flash max 3.3 and pop max 3.3. Flicker matches the race baseline (mean 4.4% vs 3.2%, max 12% vs 17%): it is the fast camera through repeating comb. No HUD element jitters, thanks to the tabular digits and integer layout.
- **Test flight (680 frames).** Flash up to 10 at the boost bursts, which fade over 0.6 s and are intended. Pops are only at the dips in and out.
- The rank-up overlay originally sat over the reward lines unreadably. It now has a near-opaque band with gold rules.

**iOS (Capacitor 7).**
- `capacitor.config.ts`: app id `com.gleyde.hiverush`, name Hive Rush, `webDir: dist`, no content inset (the page handles the safe area with `viewport-fit=cover` and `env(safe-area-inset-*)`), scrolling off.
- `ios/` is generated, portrait-only, with the status bar hidden and full screen required. The Haptics plugin is installed, and `core/haptics.ts` already calls it through the Capacitor bridge.
- The audio context is created only inside a gesture. iOS also unlocks on touchend and click, by playing a one-sample silent buffer inside the gesture, and resumes from 'interrupted' (calls, Siri).
- An e2e test proves no AudioContext exists before the first tap.
- Capacitor 9 needs Node 24, so I pinned 7.6 to match CI's Node 22.
- Nothing is signed or submitted. `npm run ios:sync`, then `npm run ios:open`, on a Mac.

## Round 26: WebKit frame headroom

- **The problem.** CI's WebKit runner sat at p95 11–12 ms against the 12 ms gate, and two of three runs failed.
- **Not a code regression.** A same-machine A/B of the build before progression and skins against Run 3's final build measured identical (WebKit p95 11 for both).
- **Where the time went.** Each frame, both the world frame and the HUD texture went raster → `putImageData` into a 2D canvas → `texImage2D(canvas)`. That is two extra full-frame copies and a texture reallocation every frame.
- **The fix.** `SoftBackend.present` now hands the raster's bytes straight to the WebGL texture with `texSubImage2D`. It sets the texture's own premultiply flag and restores the previous binding. Canvas mode still uses the old path.
- **Pixels.** The same build with the new path and the old one, compared: max channel delta 1 on Chromium and 4 on WebKit (rounding in the straight-alpha HUD). No pixel differs by more than 8.
- **Result.** Local WebKit cpu went from 9/11 to 7/9 (p50/p95, five alternating pairs). The gate is unchanged.

## Round 27: Run 4, phone glitch hunt (test like a phone, not a desktop)

The Run 3 tests measured desktop frames at devicePixelRatio 1 with a mouse. The new setup is `scripts/phone.mjs` and `tests/e2e/phone.spec.ts`:
- WebKit at iPhone size (390×844, dpr 3, touch, mobile viewport).
- The game inside an iframe below a 57.33 px header, like the artifact viewer, with the host page scrolled.
- Rotated to landscape and back, then backgrounded for 1.5 s and resumed.
- A 120 Hz cadence: two game frames per real frame with exact 8.33 ms timestamps.
- Chromium with the CPU throttled 4× (the only engine Playwright can throttle).

Each frame logs its interval, CPU time, sim ticks, tier and touch/resize/resume flags (`src/core/trace.ts`). Canvas geometry is read after each frame's rendering steps, so it shows what was painted.

### Glitch list (before → after)

| # | Seen at | Glitch | Cause | Fix |
|---|---|---|---|---|
| 1 | iframe, title + race | Pixels crawl/shimmer as the camera moves | Flex centring left the canvas at half a device pixel (0,1.5 dev px); each source pixel covered 5 then 7 device pixels | Canvas origin snapped to the device-pixel grid after every size change (`applyCanvasSize`) |
| 2 | landscape, rotate | Uneven pixel columns | CSS width 843.33 px (504×5/3); layout rounded it, so the canvas stretched by a hair | Backing sizes chosen so the CSS size is a whole CSS pixel on integer dpr (`chooseResolution`, unit test over 600 sizes) |
| 3 | iframe resize, safe-area change | Possible one-frame blank or wrong-size canvas | Only `window.resize` was watched; a container change without it left the old size | ResizeObserver on `#game`, which redraws at once so the cleared canvas is never painted |
| 4 | every race frame (Chromium) | Stutter every few frames | About 730 KB of garbage per frame and a GC every ~4 frames. Uint32 colours (above 2^31) were boxed at every call; there was a `subarray` view per sprite run, key strings and a closure per bee sprite even on cache hits, a closure called up to 15× per comb cell, and a HUD clock re-baked as a sprite | Colours travel as int32; plain copy loops; a numeric bee-sprite cache; a comb mask computed once per sheet; HUD numbers drawn from cached glyphs. Now **265 KB/frame, 25 GCs per 5 s (was 70)**. The rest is V8 boxing doubles in call arguments, which Safari's JavaScriptCore doesn't do |
| 5 | back from background | World jumps forward | The first frame after resume carried the whole hidden time (clamped at 0.1 s = 6 catch-up ticks in one frame) | Resume is one ordinary frame (`visibilitychange`/`pageshow`); any stall is clamped at 1/15 s (4 ticks) |
| 6 | 120 Hz | (checked, clean) | — | Ticks alternate 0/1 per frame and never double-step; interpolation carries the in-between frames. The hitch counter now measures against the display's real cadence (median of recent intervals), not a fixed 60 Hz |
| 7 | GPU-bound phone | Frame drops the CPU-based quality tiers couldn't see | Quality only watched CPU time | Dropped frames (over 1.5× the display's own fast cadence) also step quality down, with the same 1 s / 5 s hysteresis. A steady 30 Hz iframe counts as nothing dropped; an alternating 16/33 ms pattern counts half |
| 8 | boost | Colour fringes jumping at the screen edges | Chromatic aberration sampled nearest from the low-res frame, stepping a whole source pixel (6 device pixels) as boost rose and fell | Removed. The low tier also drops bloom (three of the four post passes) |
| 9 | touch | A thumb in the letterbox or safe-area padding did nothing | Pointer listeners were on the canvas only | Listeners on the full-screen container, with pointer capture and `lostpointercapture`. The page can't rubber-band, scroll or pinch-zoom (non-passive `touchmove` outside sheets; `gesturestart` blocked) |
| 10 | rotate (Firefox only) | One frame of the old canvas in the new layout | Firefox lays out and paints the iframe before its resize event or ResizeObserver reaches it | Out of the page's reach. On a phone the OS rotation animation covers it. The CI test still requires whole pixels on the grid for every visible frame |

### Glitch catcher

- `#debug` shows a "!" button. One tap packs the last 5 s of frames (interval, CPU, ticks, tier, touch/resize/resume flags) with the device, display cadence, canvas geometry, quality tier and game state into an `HR4.…` code of about 3 KB, with COPY.
- `node scripts/glitchcode.mjs '<code>'` prints the summary and every hitch.
- `#perf` (or `?perf`) now shows a live hitch counter: "hitches N (last X s ago)".

### CI (phone setup, all three engines)

`tests/e2e/phone.spec.ts`:
- **Canvas geometry:** whole device pixels and on the grid in every visible frame, one size for a steady race, and exactly one backing change each way on rotation.
- **No missed touches:** 12 drags, inside the canvas, on its edge and on the container, plus a real touchscreen tap; all counted and all the drag distance delivered.
- **Frame times:** the same seeded phone-sized race twice in the iframe; any frame over 2× the median on both runs fails.

## Round 28: Run 4 Part 2, making it fun (gameplay, not graphics)

The verdict was "boring: nothing to decide and nothing to fight". These are the design decisions, with the numbers from `npx tsx scripts/playtest.ts 40` using the skilled bot (skill 0.8).

### Decisions

- **Race length 60–90 s.** The old track took 51 s. I made corridors 72 → 84 m and stretched every space 1.2× (capped at the 10 s rule), so the track is 1698 m. The skilled bot finishes in ~61 s; a human with hits and less boost lands around 65–80 s. Set pieces placed at a fixed metre mark were re-aimed: the Royal Hall throne now sits at 71% of the hall. Golden frames moved to the same relative spots.
- **Power-ups** (`src/sim/powerups.ts`). One slot. Item boxes are glowing honey cells with a "?" core: a row of three at the mouth of every other corridor, a row in every open space, and two in each fork's risky lane. Odds depend on place: the leader mostly gets Shields and Traps; the back of the pack gets Dash, Swarm and Bombs. **Queen's Call** is last place only (12%).
  - Stinger Dash: 0.7 s at 1.32× speed; knocks aside anyone just ahead on your line.
  - Pollen Bomb: a cloud thrown behind you that slows whoever flies through it.
  - Wax Shield: eats one hit (10 s).
  - Honey Trap: a sticky puddle dropped behind you.
  - Swarm: 3 s carried at 1.28×, phasing through hazards.
  - Queen's Call: a golden beam hits the leader.
- **Rivals use items too.** They pick boxes up at 75% when they fly near one. Every item is **telegraphed for 0.8 s**: its icon bobs over the rival's head with a red flash before it fires. They use them on each other and on Zip, so the pack keeps reshuffling.
- **Barrel roll:** flick sideways across a quarter of the screen inside 150 ms (keyboard R). Landing it clean pays +22% boost, a burst and 150 combo points. A hit mid-roll is a harder hit. Visually, Zip sweeps through his tilt frames with a white helix round him.
- **Wall-ride strips:** cyan streaks up one wall of every other corridor. Riding out on the wall over them gives a burst and combo points.
- **Combo meter:** pollen, rings, near misses, tricks, overtakes, zaps, boxes, strips and blocks all chain if each comes within 3.5 s of the last. The multiplier goes x2 at 5, x3 at 12 and x5 at 25. It's drawn as a big X-number under the place, with a draining window bar and a centre "X3 COMBO!" pop with a rising chime. A hit breaks it. The score is the top centre number and pays up to 60 pollen on the results screen.
- **Risk vs reward:** each fork's narrow lane already had more pollen; it now also has two item boxes and two drips. A near miss fills boost faster (+0.12 meter) and adds to the combo.
- **Getting hit:** short, clear and funny. Zip spins for 0.45 s (tilt flicking side to side), you hear "BONK!" (a knock that springs back up) and see the word. Recovery is faster: hitRecover 1.1 → 0.7 s, hitSlow 0.55 → 0.6.
- **Coach tips** until a race has used an item and landed a roll: "TAP!" over the item slot and "FLICK SIDEWAYS TO ROLL".

### Playtest (40 races, skilled bot)

| | before (Run 3) | after |
|---|---|---|
| race time | 51 s | 61 s |
| average place | 2.3 | 2.6 (targets 2nd–3rd) |
| Zip's position changes | ~3 | 17.8 (target ≥ 6) |
| items used / boxes / zaps | — | 8.4 / 15.6 / 5.3 |
| barrel rolls landed | — | 4.9 |
| best combo chain | — | 109 |
| quiet stretches over 3 s | 0 | 0 |

The rival pace was rebalanced (VEX 1.33 → 1.315, TANK 1.345 → 1.33, RONIN 1.325 → 1.31). Items cost the leaders time.

Bug found by the playtest: the roll timer landed at exactly 0.55, and the start check was `> 0.55`, so a race allowed **one** roll. It's fixed, and a unit test covers several rolls.

## Round 29 — Run 5, step 1: your bee

The career starts here. It's built as pure rules in `src/career/` (bee, career, store). They have no DOM, so the screens and the balance simulator drive the same functions. A DOM shell in `src/ui/career/` sits over the game.

Decisions:
- **PLAY now opens the career.** Tapping the title (or Space/Enter) opens the shell: the hatch screen the first time, the Hive Home after that. The old manual race is the **FREE RACE** button in the Hive Home. The menu pills are unchanged. The e2e test now hatches a bee and starts a Free Race from the home.
- **Hatching:** three eggs, each a different personality, so the choice always means something. They are seeded, so the same seed gives the same eggs. Each egg carries a one-line hint ("It rattles. Impatiently.") and the stats it leans to. Egg 1 is always classic honey (hue 40), so Zip's own amber is always on offer. The name defaults to ZIP.
- **Stats:** all six start at 8–14, plus 6 on the two lean stats. The caps by stage are Larva 30, Young Bee 50, Racer 68, Champion 84, Legend 100. Gains taper as a stat nears its cap, so the last points cost the most.
- **Growth stages:** a larva becomes a Young Bee after its first week. After that the bee grows a stage on promotion out of leagues 2, 4 and 6, so growth is earned on race day, not by grinding. Every evolution plays a moment: the old and new sprites flicker, a light burst fires, the caps rise and every stat gets +2 on an animated hex chart. The look grows too: larva → round wings + scarf → long wings + goggles → swept wings, gloss + goggles → crystal wings, glow, crown. A skin keeps its own look on every stage (and gets a crown as a Legend).
- **Mood** has 5 steps: training ×0.8 / 0.88 / 1 / 1.08 / 1.16, the same multiplier on race pace (step 3). **Bond** runs 0–100 in tiers: Cheer at 20, a stronger Cheer and the look back at 45, a Cheer that can fire an ability at 70, near-certain coach calls at 90.
- **The Hive Home** is drawn at 160×150 and scaled up crisp. It has a comb wall, a window to the meadow, a nest that grows with upgrades, nectar pots (one per garden level), a training hoop and target (wing), trophies on the shelf and portraits of legends. The bee wanders the room. It naps in the nest when tired or injured (with Zs), eats at the garden and plays with a ball. Tap it and it hops and says something in character. Tap the room and it flies over to look.
- **Upgrades** are paid in Pollen and share the race wallet: Nest (−10 fatigue more per Rest), Garden (−20% nectar cost per level), Wing (+5% training gain per level). Costs are 120–1,100, so an upgrade is roughly one to six races' pay. That is not pay-to-win: there is no real money anywhere.
- **Performance:** while the shell is open and no race runs, the scene returns before building or drawing the world. The career costs the 12 ms frame budget nothing.

## Round 30 — Run 5, step 2: training weeks

- **A week is 3 actions plus race day.** The actions are TRAIN, REST, FEED, PLAY and SPAR. Nothing waits on the clock: every action resolves at once.
- **The 6 training games are the real race,** started from a chosen point with a time limit and a goal on the HUD banner with a countdown (`src/career/drills.ts`):
  - Sprint Drills: the start + Great Chamber, 25 s, distance.
  - Dodge Course: The Drop + Nursery, 28 s, hits and near misses.
  - Endurance Flight: Vault + Honey River, 40 s, pollen and best chain.
  - Boost Lab: 32 s, rings, surges and tricks.
  - Wasp Gauntlet: the Breach, 26 s, distance minus hits.
  - Fork Maze: 42 s, the shortcuts taken at each fork.
  Drills pay no Pollen and the results screen is skipped; the shell comes straight back with the grade.
- **PLAY IT or SIM IT.** Simmed sessions are capped at an A (score 0.86), so S grades and breakthroughs (≥ 0.97) only come from flying it yourself. Doing it by hand is the way to do better.
- **Calibration** (`scripts/drills.ts`, playtest bot at skill 0.35, 0.65 and 0.9, 10 seeds each): an expert bot gets roughly B–A medians with occasional S. Sprint was retuned after a browser run gave a C for 603 m: the band is now 440–740 m. The bot is a rough proxy for a human (it scores the Gauntlet *higher* at low skill, because it flies slower and so is hit less), so the bands are generous rather than exact.
- **Grades:** C/B/A/S give +2/3.2/4.5/6 to the main stat and 40% of that to a second stat. These gains are multiplied by mood (×0.8–1.16), the favourite game (×1.15), the training wing (+5% a level) and a taper near the cap. A breakthrough is ×1.6 with a 50% chance to learn an ability (the abilities hook lands in step 4).
- **Fatigue:** +17 per training and +12 per spar. Above 50, grades drop. Above 60, there is a (fatigue−60)/160 chance of a minor injury, which allows only Rest, Feed or Play until next week. The bee says it's tired in its own voice. Three of the same drill in a row bores it (mood −1); its favourite lifts it.
- **Spar:** pick a rival (names from the race roster; WRAITH and NOVA appear in later leagues). The win odds are a logistic on the overall-rating gap plus mood. Small gains go to that rival's two best stats, and the rivalry moves one step.
- **The result screen** shows a big grade letter that pops in, the hex chart growing from the old stats with a flash on every gain, the gains counting up line by line, and a light burst on a breakthrough.

## Round 31 — Run 5, step 3: race day

Your bee races on its own; you coach (`src/career/raceday.ts`, `src/ui/career/raceday.ts`, `src/ui/career/broadcast.ts`).

**Stats become physics.** The race sim gained an optional `RaceSetup` (length, rival pace, Zip's pace curve, draft and surge multipliers, a hit shield, a per-step hook). A race without a setup is unchanged, and the golden images still match.
- Speed: Zip's cruise and boost ×(0.84 + 0.0032·Speed), 1.0 at 50. Rivals' paces are scaled to match, so equal stats mean an equal engine.
- Agility: the jockey's skill is 0.3 + 0.0065·Agility (aim, dodging, lines). Rivals get it as handling, 0.9 + 0.0022·Agility. Without that, a high-agility bee's jockey out-flew the rivals' fixed AI and won everything at high levels; that was the first calibration bug.
- Stamina: a fade over the second half of 0.16·(1 − Sta/100), scaled by race length. The Comb Cup and later leagues race the full track, so stamina matters more there, as the brief asks.
- Boost: drain ×(1.2 − 0.004·B), fill ×(0.8 + 0.006·B), and a little boost speed.
- Grit: hit slow 0.45 + 0.0035·G, recovery 1.0 − 0.005·G, holding the line in a headwind, and winning bumps.
- Smarts: the chance of taking shortcuts, reading fog, and carrying out coach calls.
- Mood: ±1.2% pace a step.
- Personality shows in the race. A hothead starts hot and surges when passed. A calm bee fades 30% less. A showoff is +2% in finales. A clever bee takes more shortcuts and gets calls right more often. A scrappy bee gets +3% from 4th or worse late on.

**Strategies:**
- Front-Runner: +2.2% early, 1.5× fade.
- Drafter: 1.5× slipstream, saves boost, strikes after 75%.
- Closer: −1.2% early, +5% after 70%, 0.7× fade.
- Brawler: fires items at once, bumps, a rougher line.
Each also has its own boost plan.

**Coach calls** come at 27%, 57% and 83%, and the race freezes until you answer. A fork ahead gives SHORTCUT or SAFE. The last call gives ALL OUT, WAIT FOR THE LINE or ATTACK. Leading gives DEFEND, PUSH or HOLD. Otherwise it's ATTACK X, PUSH or HOLD. The hints show the numbers that decide the call: Stamina against the field, Agility+Smarts against the field, Grit against the target. The bee carries a call out with a chance of 45% + 0.4% per Smarts + 0.3% per bond (more if Clever, +20% at ONE MIND); a misread does 35%. The right call lifts the pace 5% for 8 s; a wrong one costs 3.5%.
- First pass: calls were pure effects, and a random coach was only 0.16 places worse than a smart one.
- After making the situation decide the right call: **smart coach 2.48 average place vs random 3.10 (+0.64 places)**, 40 races in each of 7 leagues at equal stats. That is inside the brief's 0.5–1.

**Cheer** needs bond 20. It gives +3.5% (+1.5% per bond tier) for 5 s and Flow +0.35. At BEST BUDS it fires a random equipped ability.

**Broadcast:** a LIVE bug with the race name and camera number, a position tower that redraws only when the order changes, the announcer ticker (lead changes, the risky route, the final 200, photo finishes, misread calls, bumps) and big green ability callouts. The camera hard-cuts between CHASE, WIDE (with letterbox bars), TIGHT and LOW (a dutch tilt) every 5–8 s by the race clock, so the same race cuts the same way, and it cuts to TIGHT on big moments. Your bee flies in its own colour and stage look. The HUD hides the boost and item buttons and the combo meter.

**Determinism and replay:** the race snapshots the bee at the start line. Same seed + same bee + same calls = the same race (unit test). The post-race replay re-runs the race from its script (the calls plus the Cheer tick), fast-forwards headless to 200 ticks before the best moment, then shows it live under a REPLAY bug.

**Coach's Notes** explain the race and say what to train next:
- Fading late: stamina against the strongest-stamina rival.
- A slow first quarter: speed against the fastest rival.
- Hits: agility and grit.
- Shortcuts missed: smarts.
- No Surge in a long race: boost.
- Each call: places gained or lost in the 8 s after, misreads, and ✓ when it was the right call.
- Then: "Train next: X. Try <drill>."

**Calibration** (`scripts/raceday.ts`, a bee at the league level vs that league's field): at a rival base pace of 1.25 the equal-stat average place was about 2.2–2.5. The base is set to **1.28** so a bee has to out-train the field to win. Strategy spread at equal stats is within about ±0.6 places, with Closer weakest in the Crown league; to be revisited with the 1,000-career balance run.

## Round 32 — Run 5, step 4: abilities

There are **30 abilities** (`src/career/abilities.ts`): 11 common, 9 rare, 5 legendary, and 5 rare ones unique to a personality (Red Mist for Hothead, Zen Flight for Calm, Spotlight for Showoff, Mapmaker for Clever, Never Quit for Scrappy). They are built from four shapes so each is a line or two:
- a one-shot **burst** when a condition first holds (Last Gasp: the final 200 m while behind; Fast Start; Second Wind; Underdog; Legend's Heart),
- a **repeat** with a cooldown (Overclock on a full meter, Slingshot Pro, Open Air, Tunnel King, Red Mist, Spotlight),
- a **passive** set up at the start and announced the first time it matters (Slipstream Master ×2 draft, Iron Wings and Ghost Step shields, Honey Heart ×1.5 Surge, Shortcut Sense, Quick Recovery, Clean Line, Honey Tank, Pressure Proof, Royal Presence),
- **custom** (Bully knocks the rival on your nose aside, Second Surge, Supernova, Royal Jelly).
Every firing makes a big green callout, an announcer line and a "moment" for the replay. Royal Jelly is story-only (step 6).

- **Learning:** a training breakthrough has a 50% chance to teach one: 68% common, 28% rare, 4% legendary. A bee never learns another personality's unique, and its own unique is a little more likely. Story events, mentors and legacy also teach (steps 6 and 8).
- **Four slots.** The ABILITIES screen shows the slots, what is learned with equip and unequip, and what is still out there by tier. With 30 to find, the choice of four is a real one.
- **Rivals have abilities too** (`RIVAL_FX`): phase-of-race lifts (VEX's Fast Start and Last Gasp, NOVA's Supernova, AURA's Royal Presence) with a callout in the rival's colour the first time each fires. Rivals gain more abilities in the higher leagues (1 + league/2).
- **Value check** (`scripts/abilities.ts`: each ability alone, 30 paired races at league 3): from about +0.6 places (Shortcut Sense, Royal Jelly) down to noise. None dominates. The sample is too small to rank them; the balance pass reruns it with more races.
- The first draft had 32; Tailwind Rider (the same as Open Air in the Breakout) and Pollen Magnet (dull) were cut to keep 30.

## Round 33 — Run 5, step 5: leagues, rivals and promotions

- **Seven leagues** (`src/career/leagues.ts`): Larva League (4 races, half-length track), Meadow Circuit (4), Comb Cup (5, full track, Stamina matters), Honey Masters (5, rivals switch strategies), Wasp Wars (5), Royal Grand Prix (6), and the Queen's Crown (6). Purse and points scale by league. WRAITH, NOVA and AURA replace GLITCH, JINX and TANK from leagues 4, 5 and 6.
- **Promotion ceremony** (`src/ui/career/leagues.ts`): a top-3 finale gives a pixel trophy (a cup, a shield, then the crown), a bouncing crowd of bees, confetti, a light burst, prize money (150 × the league purse), and a new skin added to the Garage: Bumble, Carpenter, Hornet, Neon, Magma, Ghost, then Royal. Skins are cosmetic only. Winning the Crown finale awards the Crown. Missing out shows a "SO CLOSE" screen in your bee's voice, and the next season starts.
- **Growth follows promotions:** Racer after the Meadow Circuit, Champion after the Honey Masters, Legend after the Royal Grand Prix. The ceremony says when an evolution is next.
- **Rivals remember** (`recordRace`): a rival who finishes right next to your bee sours by 3 (the relation turns from Neutral to Rivalry and then Nemesis), and every rival your bee beats trains a little harder (boost +0.25, up to 8). The LEAGUE screen shows the road to the Crown, standings, and each rival's rating and relation (Mentor, Respect, Neutral, Rivalry, Nemesis).
- Tests: a unit test for rivalries, and an e2e test that jumps to the Larva finale, races it, and checks the ceremony, the trophy, the Bumble skin and the Meadow Circuit.

## Round 34 — Run 5, step 6: story events

`src/career/story.ts` holds 15 events. About 85% of weeks open with one (none in the first, tutorial, week). They are seeded by career and week, so reopening the week never re-rolls. Each event has 1–3 choices with clear hints, and the result screen shows what happened, what your bee says, stat gains, any ability learned, and whether the choice used one of the week's three actions.
- **Rivals:** RONIN's spar-to-learn (beat him for Slipstream Master), VEX's public challenge (settled on race day: beat VEX for a big mood and bond lift, lose and he gloats; it shows at the top of Coach's Notes), JINX's shortcut map (real only if she likes you), GLITCH's mid-air crash, TANK's long flight, and RONIN secretly training WRAITH (the betrayal, from league 4).
- **Your bee:** the storm (rest or sneak out: bigger gains and a risk of a knock that drops with Grit), the secret honey cell (feast, share or sell), a fan letter, a bad dream, and a wasp ambush (from league 3).
- **Mentors:** any rival at relation 40+ becomes a mentor once and teaches its signature move (VEX Fast Start, TANK Iron Wings, JINX Shortcut Sense, RONIN Slipstream Master, GLITCH Overclock, WRAITH Ghost Step, NOVA Supernova). Sharing, helping and sparring raise relations; close finishes and taunts lower them.
- **The royal jelly thread** runs in order: the nurse's secret (Meadow Circuit or later), AURA's scout (Comb Cup or later), then AURA at your nest (Wasp Wars or later), who can awaken **Royal Jelly**, the story-only legendary ability.
- Bug found while testing: opening the week again cleared an unanswered event. Fixed, with a unit test.

## Round 35 — Run 5, step 7: leagues 4–7 and the AURA finale

Leagues 4–7 were already in the ladder (step 5). This round gives each one its own character:
- **Honey Masters (4):** 40% of rivals pick a different strategy each race, so the pre-race field screen is worth reading.
- **Wasp Wars (5): rough racing.** Each race plan has a `rough` value: 1 in Wasp Wars and 0.6 above it. Every third of a second, a rival within 2.2 m may shove your bee. The odds rise with the rival's Grit over yours, and are higher for brawlers. How hard the shove lands drops with your Grit. The announcer calls it ("TANK SHOVES ZIP INTO THE WALL!", or "...ZIP BARELY FLINCHES!"), each shove is a replay moment, and Coach's Notes say "Shoved 4 times in a rough field: Grit 48 vs TANK's 66." The shove rolls use their own seeded stream, so races stay deterministic (tested).
  - `scripts/grit.ts` measures what +12 Grit is worth at league level: **0.21 places in the Comb Cup, 0.67 in Wasp Wars**. Grit matters about three times more where it should. About 3.9 shoves a race.
  - Wasp Wars is now harder overall for a bee at league level (4.6 average place with a flat build). The balance pass sets the final difficulty curve.
- **Royal Grand Prix (6):** WRAITH, NOVA and AURA are in the field, and rivals carry up to 4 abilities.
- **The Queen's Crown (7):** the finale is billed "THE CROWN · WIN IT ALL". AURA speaks on the pre-race screen ("Show me what my jelly made of you."), and the announcer opens with "THE QUEEN'S CROWN! AURA HERSELF ON THE LINE!" Only a win takes the Crown: the ceremony shows the crown trophy and the Royal skin, and the Crown is counted on your bee.

## Round 36 — Run 5, step 8: legacy and the Hall of Legends

- **Retiring** (`retire()` in `src/career/career.ts`): after 4 races, your bee can retire from the HALL OF LEGENDS screen, and the Crown ceremony offers it too. You pick **one learned ability** to pass on. The next egg also gets a **stat head start**: 2 + the league reached, +3 for a Crown, +1 per earlier generation up to 3, capped at 12. The next bee also gets **half its parent's colour**, its parent's name, and generation +1. So each generation starts stronger and looks like its family.
- The retirement screen shows the bee's portrait, its best stat and record, the legacy to choose, and a goodbye line in its personality's voice. Then the light burst and confetti, its **gold-framed portrait** is hung, and THE NEXT GENERATION opens the hatchery ("ZIP's legacy lives on: +4 to every stat, one ability, and a trace of colour").
- **The Hall of Legends** is a gallery, newest first. Each legend has a framed portrait (its own colour and final stage), generation, personality, stage, weeks, record, trophies, its four equipped abilities in tier colours, and a ♛ for a Crown. The hive counts its crowns. The Hive Home wall shows the three latest portraits in their colours.
- Story flags reset with each new bee, so every bee gets its own story; the hive's crown count carries over. Story events that happen once are once per bee.
- Tests: legacy unit tests (inheritance, head start, colour, generation, a fresh story, and that an unlearned ability can't be passed) and an e2e test (retire, pass Honey Heart, hatch ZAP as generation 2 with it).

## Round 37 — Run 5, step 9: friend races and the Hive Tournament

- **Share codes** (`src/career/friends.ts`): a bee travels as `HIVE-<base64>-<checksum>`. The code holds name, personality, colour, stage, generation, the six stats, up to 4 equipped abilities, the coach's strategy, and a short record. The checksum catches typos. Decoding cleans everything: stats clamp to the stage's cap, unknown abilities are dropped, and names are cleaned. A forged "999 Speed" code just becomes a capped bee (tested).
- **FRIENDS & CUP screen:** your code with COPY, a box to paste a friend's code (a broken code is rejected with a friendly message), and a friends list (up to 12). **RACE** puts the friend's bee in the field in its own colours (a look registered by name), with four rivals at the stronger bee's league. You watch it live as a broadcast and make your coach calls; the friend's bee runs its own strategy and its race-phase abilities. No points, prizes or Pollen: just bragging rights and REMATCH.
- **The Hive Tournament:** enter your bee for this ISO week (e.g. 2026-W50). The 8-bee bracket is your bee, your friends, and seeded hive bees at your level to fill it. Each match is **two legs** so neither bee always has the main-racer side: in each leg, one bee races as the main racer with its abilities and the smart coach, and the other races in the field. Lower combined place wins. The results are in after your next race day (or once the real week turns). The UI races one duel per tick with a progress bar, so the page never freezes. The bracket shows the quarter-finals, semis and final with scores. The winner takes ✿120 (shop money, cosmetic only) and the hive counts cups won. The same week always gives the same draw and results (tested).
- **Ready for Supabase:** all sharing goes through `HiveService` (`publish` / `lookup`; local today). Brackets are a pure function of week + entries, so a server job can run them and write results the client reads back.
- `RaceDay.order()` / `finishNames()` now give the finishing order (moved out of the UI so duels can use it).
- **Limitation:** in the field, a friend's bee uses only race-phase abilities (Fast Start, Last Gasp, Supernova...). Abilities that need the main racer's controls (shields, draft multipliers) only apply when that bee is the main racer, which is why tournament matches have two legs.
- Local frame-rate check: this machine measured 50–57 fps for both this build and the step-4 build (interleaved runs; CPU p95 8–9.5 ms, gate 12 ms). That's machine noise, not a regression. CI decides.

## Round 38 — Run 5: the balance pass (1,000 careers)

**Tools** (all in `scripts/`, bundled with esbuild for Node):
- `balance.ts` runs whole careers with a bot coach. `careers N offset [casual]` prints one JSON line per career.
- `dominance.ts` runs paired races for stats, strategies, coach calls and abilities.
- `curve.ts` measures win rate against the stat gap per league.
- `calibrate.ts` bisects each league's rival pace.
- `grit.ts` measures what Grit is worth.

**What the first runs found, and the fixes:**
1. **Careers were far too short** (1.7 h to the Crown). All growth now goes through one knob, `growth(c) = BALANCE.gainK × BALANCE.league[c.league]`. That covers training, sparring, feeding and story gains. Early leagues grow fast so the first hour feels quick, and the late ones slow down. Small gains also carry fractions between actions (`Bee.frac`), so a +0.4 isn't rounded away.
2. **The Royal Grand Prix and Crown were unwinnable.** Rivals had up to 4 abilities, AURA got +6 and the Crown finale had a boost on top. Now rivals carry at most 3 abilities (1 + league/2), AURA's bonus is +3, the finale boost stops below the Crown, Royal Presence on rivals is a 1.2% lift, and `LEAGUE_PACE` is calibrated per league.
3. **Speed dominated** (+10 Speed was worth 2–3× any other stat). Smarts, Agility and Boost now also scale Zip's pace directly, and rivals mirror it, all through one `STAT_K` factor.
4. **Stamina could go negative.** PUSH and HOLD multiplied the fade. Call effects on fade are now additive.
5. **Front-Runner was last in every league.** Its early lift went from +2.2% to +3% and its extra fade from 1.5× to 1.3×. It is now second-best in Wasp Wars.
6. **Weak abilities:**
   - Underdog: +5% → +7%.
   - Spotlight: +3% → +4% while leading.
   - Bully: every 6 s → 5 s, with a slightly harder knock.
   - Earlier in the pass: Fast Start, Second Wind, Quick Recovery, Open Air, Honey Tank, Zen Flight, Supernova and Legend's Heart were tuned, and Royal Jelly was trimmed to +2%.
7. **Choosing `gainK`:**

   | gainK | Median hours to the Crown |
   |---|---|
   | 0.28 | 4.1 |
   | 0.2 | 5.7 |
   | 0.15 | 8.4 |
   | 0.13 | 9.6 |

   **0.14 was chosen.**
8. The ability test went over the 5 s limit when the machine was loaded (it takes 2.9 s alone). It now has a 30 s timeout; nothing it checks changed.

**Final results** (good coach, 1,000 careers, seeds 0–999):

| Target | Result |
|---|---|
| Good player reaches the Crown in 8–12 h | **median 8.6 h** (p10 7.5, p90 9.8; min 5.7, max 11.8). 75% of careers land in 8–12 h, 25% a little under 8. 100% reach the Crown. Median 148 weeks. |
| Upsets in 15–25% of races | **22.2%** of races are won by a bee rated 5+ OVR below the best bee in the field (46.7% at a 3+ gap, 66% at 2+). |
| Good coach calls are worth +0.5–1 place | **+0.71 / +0.70 / +0.80 places** (smart vs random calls, 100 paired races, leagues 1 / 3 / 5). |
| No single stat dominates | +10 in one stat, in places: league 1: Speed .89, Boost .71, Agility .48, Smarts .42, Grit .13, Stamina −.02. League 3: Speed .70, Agility .69, Smarts .68, Boost .61, Stamina .30, Grit .06. League 5: Speed .86, Smarts .74, Agility .67, Boost .60, Stamina .47, Grit .38. Speed leads but is never more than ~0.2 places ahead of the next stat. Stamina grows with track length and Grit with rough racing (Grit is worth 0.67 places in Wasp Wars vs 0.21 in the Comb Cup, `scripts/grit.ts`): they matter where the brief says they should. |
| No single strategy dominates | Average place, a level bee: L1 Closer 3.31 · Brawler 3.39 · Drafter 3.73 · Front 3.89. L3 Closer 3.13 · Drafter 3.53 · Brawler 3.77 · Front 4.00. L5 Brawler 2.94 · Front 3.23 · Drafter 3.40 · Closer 3.43. The best strategy changes by league; the spread is 0.5–0.9 places. |
| No single ability dominates | Each ability alone, 180 paired races: from +0.76 (Royal Jelly, story-only) and +0.58 (Perfect Line, Legend's Heart) down to about 0 (Royal Presence, Pressure Proof, Spotlight). The best ability is worth less than +10 Speed. |
| Determinism | Same seed + bee + calls = the same race (unit test). |

**For contrast, a casual coach** (sims every drill, random calls, random strategy, ignores fatigue and mood), 59 careers: 85% reach the Crown within the 420-week cap, with a **median of 19.8 h**. Good coaching gets there about 2.3× faster.

Seasons per league (good coach): Larva 1.4, Meadow 2.1, Comb Cup 3.3, Honey Masters 5.1, Wasp Wars 4.2, Royal GP 6.2, Crown 5.6. Cumulative hours at each promotion: 0.2, 0.7, 1.8, 3.3, 4.6, 6.7, 8.6. The bee wins 16% of its races; average place 4.05 of 8.

**Not fixed, reported:** OVR is a plain average, so the top-rated bee by OVR loses 81% of races (pace leans on Speed, Smarts and Agility). The 5+ OVR upset rate is still in range. The pre-race screen should show a pace rating. The hours are a time model, not a playtest.

## Round 39 — HIVE OS: a high-tech, clearer look for the whole game

The brief: "way more high tech and clearer". One theme now covers every screen (`src/ui/theme.ts`):
- **The look:** dark navy glass panels with thin neon-cyan edges and corner brackets, a faint hex grid and scan lines. Cyan marks the interface and information. Honey amber is kept for the brand, Pollen and the one main action on each screen. Green means good and red means danger. Text on the career screens is a clean sans-serif, with monospace for labels and numbers.
- **Title:** the screenshot showed the menu row covering PLAY and the honey drips running into the tagline. The layout is now built bottom-up (credit, menu row, PLAY) and top-down (status chip, logo, tagline); the logo shrinks to fit the space left, so nothing can overlap. Other changes:
  - The logo is chrome (white to cyan to honey), with a glint that sweeps across it.
  - The tagline sits on a dark backing with cyan rules either side.
  - Soft fades calm the flythrough behind the interface.
  - A HUD frame and scan line run round the screen.
  - PLAY is a solid honey bar with chamfered corners and breathing brackets.
  - The menu items are four glass tiles.
  - In landscape, PLAY is no longer stretched across the screen.
- **Career screens** (one style sheet in `kit.ts`): cards are glass with clipped corners, and headings are cyan with a status dot. The main action (THIS WEEK, START LINE, CONTINUE) is solid cyan; everything else is a quieter glass button. The top bar is a status strip, the stat chart is a cyan hologram, the Hive Home has a cyan frame, and the tier colours on ability cards now show inside the clipped cards.
- **Race-day broadcast:** a glass position tower with your bee lit in cyan, glass ticker and coach-call cards, a red LIVE tag and a neon Cheer button.
- **Settings / Daily / Ranks:** shared `hx-sheet` / `hx-card` / `hx-btn` classes, with a blurred backdrop, cyan sliders and a honey DONE button.
- **Race HUD:** glass panels for place and time, an ice-chrome place number and countdown, a cyan progress line, glass boost and item rings, and a glass combo meter and rival cards. The results screen has a deeper backdrop, the same honey REMATCH bar as PLAY, and MENU as a real button.
- **Garage:** a dark showroom with the HUD frame, a steel pedestal with cyan seams, and outlined glass buttons.
- The game world (the hive, the bees) is unchanged, so the golden images still match. The credit stays bright: the e2e check for light credit text caught a dimmed version, and the text was fixed rather than the test.
- Screenshots: `docs/hiveos/`.

## Round 40 — more to do each week

Feedback: the week screen was a short list of buttons above a big empty space. Now:
- **Three new actions** (`src/career/career.ts`):
  - **FORAGE:** earns ✿ Pollen (18 + 9 per league, ×1.2 for Scrappy bees), costs 8 fatigue, and a 25% chance of a lucky find (a small stat gain). It gives a way to earn Pollen for nectar and upgrades between races.
  - **STUDY:** race tapes. Smarts (about 55% of a B grade), plus a little of the stat the next field is strongest in. Fatigue −4. Clever bees learn more and enjoy it. The result screen gives a **scouting report**: who has the field's best stat, their strategy, and what the weather means.
  - **CROSS-TRAIN:** half a B grade in each of the bee's two weakest stats, for 12 fatigue. It evens out a lopsided bee (Run 5 found lopsided builds made "OVR favourite" a weak label).
- **Weekly challenge** (from week 2): one seeded goal a week (an A in a named drill, win a spar, a lucky find, study, or any S), paying ✿30–100. It is paid once, at the moment it is met, with a CHALLENGE COMPLETE card on the result screen.
- **The week screen now shows:**
  - **Next race:** the name, race number, finale tag, length, weather, the biggest threat by OVR, your OVR, and your season position.
  - **Your bee:** a portrait, six stat bars against the stage cap, and **Train next**: the stat where the next field is furthest ahead of you, highlighted in honey.
  - **This week:** a log of each action and its gains.
  - Empty slots read "SLOT 1 · OPEN" instead of "1 ACTION".
- The balance bots don't use the new actions, so Round 38's numbers still describe the good coach. All three actions sit well below a hand-played training session, so they add choices without shortening the climb.
- Tests: 5 unit tests (forage, study, cross-train, the challenge rolls, paid once) and an e2e test (forage pays, study's scouting report, the log, three new action kinds, then race day).

## Round 41 — races that look rendered, not pixelated

Feedback: "make the races look way better and ultra real, less pixel-like". The world is drawn by the CPU raster at about 195 × 422 and was scaled up with nearest-neighbour. That hard pixel grid was most of the look. The raster already uses most of the 12 ms CPU budget (p95 about 8–9 ms in Chromium), so drawing more CPU pixels was not an option. All of the change is on the GPU, and the CPU frame cost is unchanged.
- **Bigger GPU output** (`src/core/display.ts`): the canvas is now the raster × `out`. `out` is the largest of 3 or 2 that divides the integer scale and keeps the canvas within 800k pixels: a phone at dpr 3 gets 585 × 1266 instead of 195 × 422. CSS covers the rest of the scale with smooth filtering. The camera zoom draws the frame and the HUD `out` times larger, so the HUD stays crisp.
- **New post pass** (`src/render/postfx.ts`, final shader):
  - **Edge smoothing:** FXAA on the low-res frame, evaluated at each output pixel and sampled bilinear, so polygon stair-steps become smooth slopes. A light unsharp mask, held back on edges, keeps it from going soft.
  - **Speed blur:** in a race, the screen edges streak toward the vanishing point, more with speed and boost. It is off in reduced effects and on the low quality tier.
  - **Filmic grade:** an S-curve on luminance (hue kept), a soft film shoulder instead of clipped flat whites, a little more colour, and a faint cool-shadow / warm-light split. A first try (ACES with exposure 1.3) washed the honey to cream and turned whites lavender, so it was replaced.
  - **Smooth vignette:** a lens falloff instead of the 1/6-step dithered bands.
  - **Fine per-frame film grain:** it hides 8-bit banding in the sky and gradients. It stays deterministic under the manual clock.
- `?pixel` brings back the old look (out = 1, nearest-neighbour, dithered vignette, no grade) for comparison.
- **GPU probe** (`src/core/gpu.ts`): the first full Chromium run dropped from 57 to 16 fps. This machine has no GPU, so WebGL ran in software (SwiftShader), and 4× the canvas meant 4× the work. At boot the game now times 4 full-screen passes on a throwaway context (SwiftShader 14.5 ms, WebKit's software path 50 ms; a real GPU well under 8 ms) and checks the renderer string for SwiftShader or llvmpipe. Slow GPUs keep out = 1 and nearest CSS (the HUD stays sharp). They keep the grade, smooth vignette and grain, but skip edge smoothing and speed blur, which read about 14 texels a pixel. `?hiout` forces the big canvas; the canvas e2e test uses it so CI still checks that path.
- **Unchanged:**
  - The CPU raster and its golden images: everything new is presentation.
  - The integer-scale and device-pixel-grid rules, including the phone test for whole device pixels.
- **Tests:**
  - The e2e canvas test now checks canvas = raster × out, and that CSS × dpr = raster × scale with `image-rendering: auto`.
  - A new unit test checks that `out` divides the scale, stays within the pixel budget, and is 1 with `?pixel`.
  - The perf gates are untouched.
- **Not changed:** the HUD fonts are still pixel fonts, drawn crisp at the higher output size. The world is the part that now reads as a rendered picture.
- Screenshots: `docs/real/`.

## Round 42 — HD text, smooth HUD shapes, light shafts

Feedback after Round 41: "we need to make this so much better". With the world smoothed, the 3×5 bitmap font scaled 3–6× was the most obviously pixelated thing left: the place, timer, pollen, banners, buttons, logo and credit.
- **HD text** (`src/render/hdtext.ts`): `bakeText` now records what each text sprite says (`Sprite.text`: the string, the style and the glyph box). On the smooth presentation (out > 1) the HUD raster hands those sprites to a GPU layer instead of blitting them.
  - The layer draws each one once into a canvas at the canvas's own resolution, with a heavy system font (Helvetica Neue / Arial Black and others), fitted to exactly the bitmap glyph box. Gradient ramps, outlines, drop shadows and italic slant carry over.
  - It shows them as pooled Phaser images over the HUD. Layout is identical, because the CPU still measures every box with the bitmap font.
  - Textures are cached per sprite with LRU eviction. Changing numbers (the clock) were already drawn glyph by glyph, so they reuse a handful of textures.
  - Under a clip, text goes to the GPU only when it is fully inside, so clipped lists stay correct. Unclipped text can run off the screen edge (the BOOST label used to fall back to pixels there).
  - The title logo is now a glossy italic chrome face, and the credit is in real mixed case, sharper and easier to read.
- **Smooth HUD shapes:** with the letters on their own layer, the HUD raster texture is sampled bilinear on out > 1, so the boost ring, panels and pips lose their stair steps without blurring any text.
- **Title fades:** the fade bands overlapped by a pixel, which doubled their alpha. Once the picture was smoothed that showed as dark horizontal lines over the title. The bands now tile exactly, in finer steps.
- **Light shafts and lens streaks** (post, fast GPUs only): 10 steps along the bloom toward the far end of the tunnel make the glow pour out in warm rays. Four taps either side give a soft anamorphic streak on highlights. Both are stronger on boost and off in reduced effects and on the low tier.
- **Unchanged:** slow and software GPUs (out = 1) and `?pixel` keep the bitmap text and the old blit path. Golden images, the CPU raster and the layout all match.
