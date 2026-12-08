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
