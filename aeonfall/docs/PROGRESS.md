# AEONFALL — Progress log

## Milestone 1 — Skeleton ✅ (2026-12-16)

**What landed**

- **Project**: Vite 8 + TypeScript (strict) + Vitest, self-contained in `aeonfall/` with its own
  CI workflow (`.github/workflows/aeonfall.yml`). No runtime dependencies.
- **PWA**: `manifest.webmanifest`, offline service worker (`public/sw.js`: network-first shell,
  cache-first hashed assets), procedurally generated pixel-planet icons (`scripts/gen-icons.mjs`,
  incl. maskable + apple-touch-icon), iOS full-screen meta tags, safe-area insets.
- **Simulation worker** (`src/sim/`): deterministic `Engine` (pure TS, no DOM) wrapped by a thin
  worker shell. Fixed 30 ticks/s timestep with speed multipliers, pull-based frames with
  zero-copy transferable tile diffs + packed entity buffers, render interpolation alpha.
- **World**: struct-of-arrays layers (height, moisture, temperature, ground, feature), seeded
  island worldgen (fBm + ridged mountains + squircle ocean falloff), 21 ground materials,
  biome classification from height/moisture/temperature, climate-appropriate trees, bushes,
  rocks, ore, cacti, flowers and reeds. Shareable by seed (`?seed=…&size=…`).
- **Creatures v0**: entity pool (32k cap, free list), wildlife seeded at worldgen (Bleatling,
  Tuskhog, Emberfox, Glimfin), habitat-aware wandering, lava kills, stranded creatures weaken.
- **Renderer** (`src/render/`): 32×32-tile chunk canvases at 4 px/tile, dirty-rect repaint
  (incl. neighbour chunks for shading/foam) with a per-frame repaint budget, hill shading,
  dithered water depth gradient, shoreline foam, 8×8 pixel sprites with 2-frame walk cycles and
  flipped variants, far-zoom dot LOD, brush cursor preview.
- **Camera & input**: mouse (left = power / pan when no power, right/middle = pan, wheel zoom at
  cursor), touch (one finger pans or paints; two fingers pinch-zoom + pan; 70 ms tap delay so a
  pinch never leaves a stray brush mark), keyboard (Space, Ctrl+Z, WASD, +/−, [ ], 1–6, Esc).
  Drag strokes are interpolated so fast swipes leave no gaps; continuous powers repeat while held.
- **Powers that work now**: Uplift, Subside, Deluge, Dune Dust, Green Breath, Hoarfrost, Magma
  Vein, Grove Seed, Unmake; spawn Bleatling/Tuskhog/Emberfox/Glimfin; Divine Eye inspector.
  Brush size 0–24 and circle/square/spray shapes. Every other planned power is in the bar with a
  milestone badge.
- **Undo**: stroke-based journal in the worker (first-touch tile values + spawned entities),
  64 strokes deep.
- **UI**: pixel-styled panels, 6-tab bottom toolbar (Terrain, Peoples, Creatures, Nature, Ruin,
  Misc), left column (Undo, Pause, Speed ×1/2/5/10/25, Inspect + upcoming panels), HUD with
  calendar (Year / 4 named seasons) and population, toasts, menu, worlds modal (seed + size,
  copy share link), news.
- **Discovery loop**: discoverable creatures appear as silhouettes ("Witness this creature in a
  world first!"); seeing one on screen unlocks it with a chime and toast, persisted to
  localStorage (Codex seed).
- **Loading screen**: rotating procedural pixel planet + twinkling stars, bitmap-font logo,
  107 original status lines, 45 original quotes, real progress (worldgen → chunk painting).
- **Welcome modal**: logo, tagline, tips, NEWS / WORLDS / CLOSE, floating "make a wish" comet.
- **Audio**: WebAudio synth blips (UI, brush per power, spawn, discovery fanfare), mute toggle.
- **Tests**: 28 Vitest tests — RNG, worldgen reproducibility/island shape, brushes, undo
  exactness, spawn undo, lava, command-log replay determinism, sim purity (no `Math.random`/DOM
  in `src/sim`), and a **100k-tick soak** with 3k creatures + random meddling (no NaN, in bounds).
  The soak caught a real bug (creatures leaving the map at x = −0.1 via `| 0` truncation), fixed.

**Verification**

- `npm test`: 28/28 pass (soak ≈ 27 s, ≈ 0.27 ms/tick at 3k creatures on a 128² world).
- `npm run build`: 62 kB JS (23 kB gzip) + 14 kB worker + 8 kB CSS. Service worker registers in
  the preview build; manifest served.
- Playwright (`npm run shots`): loading, welcome, world, painting, zoom, undo, creatures tab,
  iPhone 13 emulation — no console errors.

**Performance** (`node scripts/bench.cjs`, headless Chromium on the CI-class container, 256² world)

| Creatures | Zoom | Render fps | Sim ms/tick |
| --- | --- | --- | --- |
| 125 | fit / close | 60 / 60 | ~0.1 |
| 5,125 | fit / close | 60 / 60 | ~0.3 |
| 20,125 | fit / close | 60 / 60 | 1–1.8 |

Not yet measured on a real mid-range phone — to do in milestone 9.

**Known issues / notes**

- Chunk textures are full-resolution canvases (128×128 each): a 1024² world uses 1024 chunks
  (~64 MB of canvas memory). Fine on desktop; phones default to 192². A WebGL path or texture
  LOD is planned for M9.
- Tree sprites are confined to their 4×4 tile (no overhang across chunk edges).
- Saves (IndexedDB + share strings) are not in yet; seeds are shareable via URL.
- Sound uses simple synth blips only; the layered soundtrack comes in M9.

## Milestone 2 — Terrain & climate depth ✅ (2026-12-16)

**What landed**

- **Saves** (built first): binary engine snapshots (`src/save/snapshot.ts`) covering every tile
  layer, the entity pool including its free list, RNG states and system scheduling, so a loaded
  world continues *exactly* as the original would have. Compressed in the worker. IndexedDB
  store with separate metadata/blob stores (`src/save/db.ts`). **Saves modal**: save with a
  name and map thumbnail, load, share string (`AEON1:` base64url, copied to the clipboard),
  download/open `.aeon` files, import pasted strings, delete (two-tap confirm). **Autosave**
  every 2 minutes and when the app goes to the background; the welcome modal now reads
  NEWS / SAVES / CLOSE plus **Continue** when an autosave exists.
- **Hydrology** (`src/sim/hydrology.ts`): priority-flood depression filling gives every tile a
  drainage receiver, rain weighted by moisture accumulates downstream, and flow thresholds make
  streams, rivers and great rivers; filled depressions become lakes. Rivers live in their own
  `river` layer, so painted ground survives under them. Re-derived 20 ticks after any
  height-changing edit or undo, and once a season on worlds ≤ 256².
- **Erosion**: three thermal-erosion passes and river-channel carving at worldgen; at runtime
  river beds slowly deepen (bigger rivers faster), floored just above sea level. River valleys
  are wetter, so banks are greener.
- **Seasons** (`src/sim/seasons.ts`): a seasonal temperature offset (warmest mid-Highsun,
  coldest mid-Frostwane) drives a `cover` overlay: snow lines that advance and retreat, deciduous
  trees turning amber/crimson/gold then bare, summer drought browning dry grassland, spring
  floods along lowland rivers, rivers/lakes/shallows freezing in winter. The base biome never
  changes. Swept a band of rows per tick with per-tile jitter, so changes creep across the map.
- **Creatures**: fish swim up rivers and lakes; land creatures ford streams and cross frozen
  rivers but are blocked by big rivers and lakes.
- **Rendering**: rivers (2-px streams that connect diagonally, full-tile rivers and lakes),
  ice, snow-capped canopies, autumn/bare trees, flood and drought tints. **Animated water**:
  2-frame shore foam, sea glints, river shimmer and bubbling lava from a lazily built LRU cache.
  **Drifting clouds** with shadows that follow simulation time and fade when zoomed in.
  **Day/night cycle** (24 s days at ×1) with dusk tint and glowing lava and Emberfox tails.
  Night is shallower at high speeds; menu toggles for day/night, clouds and water animation
  (off by default when the OS asks for reduced motion).
- **UI**: HUD shows time of day; Divine Eye shows river/lake and seasonal state.
- **Protocol**: the frame diff is now one `diff` object (adds `river`, `cover`); `ready` adds
  `tick`, `label`, `river`, `cover`; new `load` / `snapshot` messages.

**Tests** (50 total, all passing): 9 hydrology/erosion (drainage reaches a sink with no cycles,
water conservation, downstream accumulation, valley → river, pit → lake, determinism, rivers in
generated worlds flow into water, debounced re-derivation after edits, thermal erosion conserves
material, bed floor), 7 seasons (temperature curve, snow line moves, autumn and bare trees,
spring-only floods, ice never on open sea, a simulated year never changes base biomes,
determinism), 4 save (full round trip, **continuation is bit-identical over 1,200 ticks**,
compression + share string with wrapped whitespace, rejection of bad input). The 100k-tick soak
now runs with all the new systems active.

Browser check (`npm run shots`): rivers close-up, night, winter at ×25, Saves modal, and
**save → reload → Continue** restoring the same seed and tick from IndexedDB; no console errors.

**Measurements**

| | 256² | 512² | 1024² |
| --- | --- | --- | --- |
| Worldgen (Node) | 0.44 s | 1.3 s | 4.8 s |
| River re-derivation | 13 ms | 78 ms | 334 ms |
| Season sweep per tick | 0.13 ms | 0.16 ms | 0.6 ms |
| Save size raw / compressed | 1.1 MB / 0.73 MB | 4.1 / 2.6 MB | 16 / 10 MB |

Render (`node scripts/bench.cjs`, headless Chromium, 256²): 60 fps at 125 and 5,125 creatures
at both zooms; 20,125 creatures 60 fps zoomed out and 56–60 fps zoomed in. The first version
lost ~10 fps there; switching water from a 2-draw cross-fade to 2-frame swapping and the night
wash from `multiply` to a translucent fill won most of it back. Sim tick 0.2–1.8 ms.

**Known issues / risks**

- Rivers are re-derived as a whole: 512²/1024² worlds pay 80–330 ms in the worker after an
  edit (a brief creature hitch). Incremental/local re-routing is a future optimisation; those
  sizes skip the per-season refresh.
- Undo restores a stroke's original heights even if erosion has changed them since (harmless).
- Share strings are large (hundreds of KB at 256²); the `.aeon` file is the practical way to
  move big worlds. A compact seed + command-log share is planned.
- Ice cover on the sea only forms on shallows; there is no sea-ice spread yet.
- The day length (24 s) is a gameplay choice, deliberately unrelated to the 40 s year.

## Milestone — Peoples & Cities ✅ (2026-12-16)

Pulled forward ahead of more climate work. Five original peoples now settle, trade, quarrel and
go to war on the river, cover and season layers from Milestone 2 — still 256² by default, and
nothing new needs the river re-derivation.

**What landed**

- **Peoples** (`src/content/peoples.json`, validated on load): Stonekin (mountains, miners,
  walls), Tidewrights (coasts, sailors and traders), Greenfolk (forests, healers, ambushers;
  take only deadwood), Dunewalkers (deserts, riders and raiders, honour hospitality), Ashborn
  (volcanic ash, fire magic, secretive). Values, skills, likes/dislikes with reasons, phonemes
  for names, palettes, leader archetypes. Worldgen now raises fire-vent volcano fields with ash
  and places herb nodes, so every people has a homeland and its resource.
- **Cities**: founding rules (spacing, water, homeland, rivers/coasts preferred), names, tiers
  hamlet → capital, leaders who age and die, banners. Growth from food, housing, safety and
  skills. Winter, snow, floods, drought and river ice feed into food and movement, each people
  in its own way (Tidewrights farm flooded fields and wade shallows; Dunewalkers shrug off
  drought and move camp with the dry season; Stonekin walk snow best). Settler bands spread
  cities and can be spawned from the Peoples tab.
- **Economy**: resource nodes (ore, timber, fish, fertile soil, herbs, fire vents), skill-based
  production, tools from ore, needs and surpluses, trade routes over A* roads (with bridges) and
  sea lanes, with visible caravans and ships. Hunger leads to unrest, expansion and raids.
- **Relations**: 9 named factors per direction, tiers with hysteresis, memories that decay,
  per-pair history, food aid and military help between allies. The four required cases are
  rules, not scripts: Greenfolk grievances over felling and smelting near their woods; trade
  that warms Tidewrights and Stonekin into alliance; Dunewalker raids on the weak that spare
  generous hosts and respect strength; distrust of the Ashborn that fades for their mana buyers.
- **Conflict**: wars with marching soldiers and warships, morale and supply, people-specific
  styles (walls, sea strikes, forest ambush, mounted raids, fire magic that burns woods to ash);
  ends by conquest (the city keeps its people and is marked blended), exhaustion or treaty.
  Oathbreakers are remembered.
- **Visuals**: procedurally generated city art per style for tiers 1–5 plus far-zoom icons, see
  `docs/screenshots/city-styles/` (colour and grayscale). Labels with banners, tier pips and
  status badges; night lights, forge and vent smoke; relations overlay.
- **UI**: city panel with "why" table, divine actions (gift, bless, curse, plant rumour, forge
  marriage, incite war, broker peace), Peoples Codex, Chronicle, event feed, settler powers.
- **Protocol / saves**: entities gain `home, role, tx, ty`; frames carry `civ` (when changed, at
  most every 6th frame) and `events`; `road` is a new tile layer; new `settlers`, `divine`,
  `cityInfo` messages. Snapshot v2 (v1 still loads).

**Tests** (84 total, all passing): 27 civ tests (peoples validation; founding: spacing, water,
wells, mountains, homeland, river and coast preference, determinism; production by skill;
winter/snow/flood/drought/ice; movement; growth by skill; tier thresholds and hysteresis; score
= sum of factors; decay rates; the four emergent cases; walls; conquest keeps the people;
evenly matched wars end without conquest; oathbreakers), 5 city-style tests (art for every tier
grows; anchor-aligned silhouette IoU < 0.7 for every pair at every tier — max measured 0.56;
luminance-quartile distance > 25 in grayscale — min 38; icon shapes differ by ≥ 20 cells — min
27; determinism), a save round trip with peoples that continues bit-identically for 3,000
ticks, the 100k-tick soak with all five peoples plus settler and divine meddling (no NaN in any
civ array), and a 10-seed test requiring at least one cross-people alliance and one war.

**Measurements**

- 10 seeds × 20 years at 256² (no player input): 28–35 cities, 3.1k–4.2k people, wars in
  10/10 worlds (4–22 declared), conquests in 10/10, cross-people alliances in 6/10, feuds
  in 6/10. Whole engine ≈ 0.15 ms per tick in Node.
- Headless Chromium (`node scripts/bench-civ.cjs`, 1280×800): **5,109 agents (251 folk) and 21
  cities: 60.1 fps, p95 frame 16.8 ms, worst 16.8 ms, sim 0.5–0.8 ms/tick** at fit zoom,
  close zoom (city sprites) and with the relations overlay.
- Founding search and A* were the only spikes (14–25 ms at first); weighted heuristics, node
  budgets, one route per tick and a cheap homeland pre-check bring them under 4 ms.

**Known issues / risks**

- Wars and raids are resolved at city level; soldiers on the map are a visual of that, not
  individual combatants.
- Kin cities of the same people ally readily, so alliances are common within a people; cross
  people alliances need years of trade (they happen in most worlds but not all).
- A people can be wiped out or conquered early in some seeds (e.g. the Stonekin in
  amber-isle-101 lose their only city within the first decade). Spawning settlers brings them back.
- City art is anchored on the city tile; big coastal cities can overlap the water's edge and
  neighbouring labels when two cities are at minimum spacing at high tiers.
- The chronicle keeps the last 400 events; per-pair history the last 10.

## Add-on — Realistic governments & the Republic of the Dunes ✅ (2026-12-16)

**Done**

- `governments.json`: 12 forms of government with selection, terms, succession, power, tax,
  conscription, law, courts, press, checks and faction influence; 8 factions; per-people
  starting types; neutral movement word lists.
- `gov.ts`: states, legitimacy and stability with "why" parts, factions, policies, shocks,
  elections, successions, coups, revolutions, civil wars, reforms, authoritarian behaviour,
  the staged democratic-backsliding pathway with counter-forces, refugees, divine actions.
- `republic.ts`: the Republic of the Dunes (federal districts, Steward, House of Wells, Senate of
  Oases, High Court, constitution and amendments, primaries, campaigns, polls, debates,
  endorsements, scandals, electoral college, midterms, judicial review, impeachment, governors,
  citizen party affiliation, foreign stance by ruling wing).
- City relations, war and economy read the government (stance, aggression, scapegoats,
  production, unrest, army size). Saves include politics; older saves rebuild states on load.
- UI: Government section in the city panel, full Government panel, Election night, Politics
  overlay (side bar, crown), citizen party in the Divine Eye, Menu → Party names, new event
  kinds in the feed.
- Tests (`tests/gov.test.ts`, 22): content, legitimacy math, gradual movement and clamping,
  elections and incumbents losing, monarchy succession, term limits, primaries, electoral
  college vs popular vote, House-decided elections, impeachment thresholds, judicial review,
  federation districts, coup and revolution triggers, counter-forces stopping a movement in
  office, divine miracles protecting a democracy, backsliding index, and two 100-seed soaks.

**Frequencies (100 seeds × 100 years each, stand-alone driver; ×2 = twice the shocks)**

| Regime | movements formed | reached office | democracy fell | restored later | still democratic at 100 y |
|---|---|---|---|---|---|
| Dunes republic ×1 | 9 | 5 | 1 | 1 | 100 |
| Dunes republic ×2 | 26 | 14 | 4 | 0 | 96 |
| Tidewright republic ×1 | 14 | 2 | 1 | 0 | 99 |
| Tidewright republic ×2 | 32 | 13 | 7 | 2 | 94 |
| Tidewright merchant republic ×1 | 11 | 3 | 2 | 0 | 98 |
| Tidewright merchant republic ×2 | 30 | 17 | 11 | 3 | 91 |
| Greenfolk assembly ×1 | 2 | 0 | 0 | 0 | 99 (1 coup) |
| Greenfolk assembly ×2 | 20 | 3 | 1 | 1 | 100 |

Collapse happens in 0–2 % of normal centuries and 1–11 % of harsh ones; most movements fizzle
or are stopped. The Dunes republic falls at the same rate as the other democracies.

Republic of the Dunes, 100 seeds × 100 years (2,500 general elections): dominant party won
2,142 (86 %), the Oasis Reform League 358 (14 %), and the opposition won at least once in all
100 histories. 703 peaceful transfers of power, 0 contested; 23 electoral-college/popular-vote
splits; 34 impeachments; about 10 laws struck down per century; still a democracy after 100
years in 100/100.

In the full engine (128², 40 years, seeds 1–6): 9 general elections per seed, the opposition
won 1–3 of them, and the Dunes stayed a democracy in every seed where they survived (in one seed
the Dunewalker cities were conquered).

**Performance**: `bench-civ.cjs` still 60.1 fps (p95 16.8 ms) with 5.1k agents and 22 cities;
sim 0.4–0.6 ms/tick.

**Screenshots**: `20-politics-overlay.png`, `20b-politics-overlay-near.png`,
`21-government-section.png`, `22-government-panel.png`, `22b-…republic.png`,
`22c-…factions.png`, `23-election-night.png` (`node scripts/shots-gov.cjs`).

**Known issues**

- With about 90 % party identification and winner-take-all seats, the opposition rarely wins
  House seats or districts, even in years it wins the Stewardship.
- Districts founded between midterms have no governor until the next midterm.
- Generic democracies model parties only as "ruling vs opposition"; only the Dunes have full
  primaries, chambers and courts.

## Add-on — Defined animals ✅ (2026-12-16)

27 species in `src/content/animals.json` (data-driven: class, size, speed, movement, habitat,
diet, prey, group, activity, winter strategy, lifespan, population cap, keeper peoples, body
template, 3 colour variants with one rare, a WebAudio voice and Codex lore):

| Class | Species |
|---|---|
| Herbivore | bleatling, tuskhog, deer, rabbit, crag ibex |
| Predator | emberfox, grey wolf, brown bear, duskmane lion |
| Bird | crag eagle, crow, reed duck, moon owl, grey heron |
| Fish | glimfin, reef shark, songwhale |
| Insect | honeybees, shell beetle |
| Livestock | camel, cow, horse, chicken, goat |
| Fantastic | cinder wyrm (fireproof), lanternwing (glows at night), rimeback |

- **Art** (`render/animalart.ts`): nine procedural body templates (quad, hopper, bird, wader,
  fish, whale, bee, beetle, moth), shaded from the top-left with a soft coloured outline,
  4-frame walk + idle + sleep, winter coats. Predators have a forward eye and a tooth; prey
  have a side eye with a catch-light. Class icons appear in the Codex, inspect and hover.
- **Ecology** (`sim/agents.ts`, `Ecology`): a spatial grid rebuilt each tick. Herds, packs,
  flocks, schools and swarms follow a leader. Prey flee together, predators hunt as a pack and
  kill near the target. Everything keeps away from lava and vents (except fireproof animals).
  Animals sleep outside their active hours, hibernators sleep through winter, migrants leave
  in Frostwane and return in spring. Breeding happens in spring and summer, capped per
  species. Cities of tier 1+ keep livestock from their people's list near town; a destroyed
  city's livestock go feral.
- **UI**: spawn powers are generated from the data, each with the animal's own voice. The
  Divine Eye shows class, state (grazing, fleeing, hunting, sleeping, hibernating…), coat
  variant, age, condition and group size. Hovering with the Divine Eye shows a tooltip. The
  Codex creatures tab has class filters, variants, food-web lines and a "hear it" button.
- **Tests** (`tests/animals.test.ts`, 16): data coverage, diet and prey rules, unique
  silhouettes, variant rarity, habitat for fish and deer, herd cohesion, a herd fleeing
  together, pack kills, tight schools, fire avoidance, day/night sleep, hibernation and
  migration, livestock tether, breeding cap, determinism. Full suite: 122/122.
- **Fix**: settlers could be steered off the map edge (caught by the soak). `steer` now clamps.

**Performance**: `bench-civ.cjs` 60.1 fps (p95 16.7 ms), 1.5k agents (populations are now
capped by the ecology), sim 0.7 ms/tick.

**Screenshots**: `bestiary.png`, `bestiary-gray.png` (`node scripts/bestiary.cjs`),
`24-wildlife.png`, `25-animal-inspect.png`, `26-codex-creatures.png`
(`node scripts/shots-animals.cjs`).

## Add-on — Beautiful cities & the Dunewalker showcase ✅ (2026-12-16)

- **Data** (`content/citystyles.json`): each style has a 16-colour palette (outline, ground ×2,
  wall ramp ×3, roof ramps A/B ×3, accents ×2, trim, window) plus shared water, leaf, snow,
  glow, fire and scorch tones. It also sets roofs per tier, streets, house sizes and which
  special buildings unlock at which tier. Light comes from the upper left: lit left edges,
  shaded right edges, outline last.
- **Generator** (`render/citygen.ts`): seeded layouts per style.
  - Streets grow from the centre, and crossings become plazas with lamps.
  - Districts: market, docks, temple, craft and residential.
  - Houses: more than 6 variants per tier, with mirroring, wall-tone jitter, shutters,
    awnings and arched doors.
  - Rare specials: temple, hall, market, library, forge, observatory, harbor and capitol.
  - Ageing: cracks and ivy appear as a town ages. Ruins are roofless; burned ruins sit on
    scorched ground, and old ruins grow gardens and trees.
  - Seasons: snow on roofs in winter (frost only in the desert), autumn trees, flooded
    streets in spring.
  - The generator also records anchors for every live detail.
- **Dunewalkers** (republic of the oasis): tents → mud-brick → sandstone → domes → a capital.
  - The capital has a domed capitol with a colonnade, pavilions, a reflecting pool with a
    fountain, a palm-lined parade avenue, obelisks and flags.
  - Details: windcatchers, rooftop gardens, awnings, a bazaar and tethered camels.
  - Its far icon is a dome with a banner.
- **Live layer** (`render/citylife.ts`):
  - Movement: chimney smoke, waving flags, rocking boats, laundry, crop ripple, swaying palms
    (two baked frames), fountain sparkle, drifting sand and heat haze.
  - Weather: cosmetic dust storms, deterministic from the tick.
  - Festivals: election bunting, a parade and confetti.
  - Night: lit windows (most go dark late at night), street lamps and torches, as a core
    pixel with soft halos.
- **Camera**: smooth eased zoom.
  - Level of detail: an icon when far, a cluster sprite in between, full buildings up close,
    with cross-fades.
  - Name banners are ribbons with a waving flag of the polity's colours.
- **Photo mode** (camera button or `P`): hides the UI, pauses, frees the camera, can toggle
  labels and saves a 2× PNG.
- **Sim**:
  - Destroyed cities leave ruins (burned when lost to war or raids). Ruins are saved and
    cleared when a new town is founded on top.
  - Livestock per city was cut to 1 + tier, at most 6.
  - Animals and folk are drawn at 0.6× and 0.7× so they sit at the scale of the houses.
- **Tests**: `tests/cityart.test.ts` (11) and `tests/citygen.test.ts`.
  - Palette compliance in every season and level of wear.
  - At least 6 house variants per style and tier.
  - Specials by tier, districts and docks, winter snow.
  - Wear and ruins (scorch, green, no roofs, no lights).
  - The Dunewalker tiers (tents, teal domes, capitol, pool, avenue, palm frames, camels).
  - Lights and flags, cluster LOD, the dust-storm rhythm, determinism, and grayscale
    readability.
  - Full suite: 133/133.

**Performance**: `bench-civ.cjs` 60.2 / 60.1 / 59.7 fps, p95 16.7–16.8 ms, about 1.45k
agents. Baked city sprites are kept in an LRU cache (160 entries); the live details are a
few hundred fillRects.

**Screenshots** (`docs/screenshots/cities/`):
- `node scripts/city-styles.cjs`: `showcase.png` and `showcase-gray.png` (5 styles × tiers
  1/3/5 × day/night/winter, plus wear, ruins and icons), `dunewalkers.png` and
  `dunewalkers-gray.png` (tiers 1–5 × day, dusk, night, dust storm, election festival),
  `lod.png`.
- `node scripts/shots-cities.cjs`: `world-lod-*`, `world-p{0..4}-day/night`,
  `world-photo-mode.png`, `world-photo-2x.png`.

## Art & UI fix pass ✅ (2026-12-17)

A visual pass for phones, with no new features. Before and after images at the same zoom
(day, night, winter) are in `docs/screenshots/art-pass/` (`before-*`, `after-*`, `compare-*`).
They come from `node scripts/shots-artpass.cjs <label>`.

- **One pixel grid.**
  - The world is rendered into a buffer at 1 px per logical pixel and scaled by an integer, so
    every sprite shares the terrain's pixel grid.
  - The camera zoom snaps to that integer scale.
- **Calm terrain.** 2–3 close tones per biome with Bayer dithering replace the per-tile speckle.
  Coasts are curved, with a sand rim, a foam line and a shallow band.
- **City layout.**
  - A shared grid planner: streets, an avenue, a central plaza, lots with gaps, and districts.
  - Landmarks are capped at about 6 tiles: the lighthouse is ≤ 22 px, the Ashborn spire
    ≤ 24 px, and spire and tower roofs are capped too.
  - Tier radius is now 12–26 px (it was 9–27). Each tier has fewer landmarks: the market plus
    about 3 at tier 5.
- **Scale.**
  - New world-scale sprites for every animal (`microart.ts`) and for citizens (`folkart.ts`).
  - A citizen is about 1 tile, with one body colour and headwear per people.
  - The `?sprites=1` sheet shows them all.
- **Palette.** Outlines are mid-dark tints of each style's walls. Lights are small additive
  pixel halos and window sparkles, shown at dusk and night only.
- **Dunewalkers.** Each tier is a step up:
  - Tier 1: a camp of tents in two rows around a pool, with palms.
  - Tier 2: mud brick.
  - Tier 3: sandstone, a domed temple, a bazaar of striped stalls on the oasis plaza.
  - Tier 4: domes, palm-lined avenue.
  - Tier 5: a domed capitol with a colonnade and flags facing the oasis, bunting and obelisks.
  - Camels and horses wait in a caravan yard.
- **UI.**
  - The event feed is a ticker plus a slide-up panel.
  - Toasts are compact and wrap, with at most 3 visible, fading out.
  - The left column scrolls instead of reaching the toolbar, and "coming soon" buttons are
    hidden on phones.
  - The HUD clock wraps.
- **Sim.** Seasonal Dunewalker camps now keep the full 16-tile city spacing (it was 8), so towns
  never overlap.
- **Detail citizens** (follow-up). An 8×12 citizen sprite (`citizenArt.ts`) is used at the
  closest zooms (≥ 8) and as each people's portrait; the 1-tile figures stay for normal play.
  Drawn everywhere, it was taller than the houses (`citizens-8x12-phone-city.png`).
- **Tests.** `tests/artpass.test.ts` checks:
  - citizen size and colours;
  - animal sizes and distinct silhouettes;
  - no overlapping buildings in any plan;
  - compact cities;
  - house and landmark heights.

## Small citizens pass ✅ (2026-12-17)

Citizens are now extra small (4×6) but still read as people, and everything else was redrawn
to match. Before and after phone shots (390 px, default zoom 3) are in
`docs/screenshots/citizens/` (`before-*`, `after-*`, `compare-*`,
`after-zoom-grass-sand-snow.png`). They come from `node scripts/shots-citizens.cjs <label>`.

- **Citizen.** A 4×6 figure (6×9 with outline and shadow): hat, face, shirt with a hand or
  spear, legs with 2 walk frames. Shirts in 5 distinct saturated colours. The 1-tile figure and
  the close-zoom 8×12 world sprite are gone; 8×12 is only the portrait.
- **Scale.**
  - Houses 14–20 px.
  - Landmarks 28–44 px.
  - Streets 3 px, with 20-px rows.
  - Whole trees 10–18 px.
  - Small animals 4–7 px, large ones 8–12 px.
  - Boats and flags redrawn.
  - Tiers 1–5 re-checked for all five peoples (`?styles=1`).
- **Crowds.** At most 4 / 6 / 9 / 12 / 16 townsfolk per tier, on street and plaza spots that
  don't overlap each other or buildings.
- **Water.** Walkers check the target tile before every step, anyone on water is moved to the
  nearest land, and caravans spawn on land. `tests/water.test.ts` checks it.
- **Spacing.** `MIN_CITY_DIST` is 22 (was 16) for the bigger towns; war borders reach further,
  so wars still happen.
- **Performance.** Cover-only diffs repaint gradually, and tree anchors are cached:
  `bench-civ.cjs` gives 60.1 / 59.5–60.2 / 59.5–60.1 fps (fit / close / relations), p95 16.8 ms.

## Small citizens follow-up ✅ (2026-12-17)

Five fixes on top of the 4×6 pass. The single-scale rule holds: every world figure is the 4×6
citizen sprite. Before and after phone shots (day, night, coast, dunes, winter, plus two
festivals) are in `docs/screenshots/citizens2/` (`before-*`, `after-*`, `compare-*`). The
before set comes from the previous commit (render-only festival switch added). Ashborn tiers
are in `compare-ashborn-tiers.png`.

1. **Parade.**
   - The 1-px parade dots are gone. A festival now marches a column of citizen sprites (the
     town's people, 2 walk frames) back and forth on the plaza's parade line.
   - Marchers count against the crowd cap and overlap no one.
   - The Greenfolk standing stone moved to the clearing's west end, which leaves room on the
     green.
2. **Soldiers and raiders.**
   - At draw time they are nudged apart by at most 2 px, and any still overlapping a figure in
     front is not drawn. Sim positions are unchanged.
   - Crowd spots keep clear of them.
   - `tests/townfolk.test.ts` piles walkers onto busy plazas (5 styles × 2 tiers × festival
     on/off × 12 seeds) and checks that no two drawn figures overlap by more than 1 px.
3. **Greenfolk.**
   - Lighter, yellower shirt (#9ae83c) and a golden straw hat (#f0c84a).
   - On grass, the shirt's colour difference (ΔE) rose from 33 to 45 and the hat's from 23
     to 50.
   - A new test checks every people on grass, sand and snow.
4. **Ashborn houses.** Towers instead of pyramids: a flat roof band, a straight 5-px shaft and
   a small cap. Width stays 14–15 px and height ≤ 16 px.
5. **Animals.**
   - An animal on a building's footprint is drawn behind it, which means not at all, since the
   town is one sprite.
   - This is render-only: no sim code changed, so paths to water and food are unaffected.

- **War check** (30 seeds × 18k ticks, 128² world): 235 wars before the rescale (b7cf18a),
  185 now, 167 with the old border reach. Every seed has a war. The fewer wars come from fewer
  cities (22-tile spacing: 8.6 vs 13.4 on average), and the widened reach brings the count back
  toward the old one, so it stays.
- **Performance:** `bench-civ.cjs` 60.1–60.2 / 60.2 / 59.3–59.5 fps (fit / close /
  relations), p95 16.7–16.8 ms.
- **Tests:** 150 pass (5 new: parade, no-festival crowd, busy plaza, nudging, footprints;
  plus the contrast test).

## Bigger world ✅ (2026-12-17)

Phase 1 of the "people like the reference" request: a 512×512 default map, cities 40 tiles
apart.

- `MIN_CITY_DIST` 40; settler and expansion searches scale with it (`SITE_SCALE`); trade, raid,
  war, aid and supply reach scale by `DIST_SCALE` 1.6.
- Caravan hauls and trade goodwill scale with road length, so distant partners can still become
  allies.
- The alliance/war soak test runs on 512-tile worlds (thresholds unchanged).
- Benchmark at 512²: 60 fps at fit, close zoom and with the relations overlay (21 cities,
  tick 1–1.7 ms); 60 fps with 21k agents.
- Shots: `docs/screenshots/world512/`.

## People 8×10 ✅ (2026-12-17)

Phase 2: original 8×10 people, each one a real sim person.

- `render/folkart.ts`: head with hair or headwear, face and eye, shirt, belt, trousers, boots;
  64 looks per people (skin, hair colour, hair style); tools in hand; stand, 2 walk frames and a
  stroke frame. Soldiers and raiders wear helmets and carry spears, swords or axes; settlers
  carry sacks.
- Every person is drawn at their sim position (no decorative crowd); those on a building
  footprint are indoors.
- Towns scaled ×1.4 to match: houses 20–27 px wide and up to 24 px tall, streets 4 px every
  28 px, tier radius 32–56 px. Citizens walk the whole town.
- Tried 48-tile spacing: no cross-people alliances in 10 seeds and half the chronicle, so it
  stays at 40.
- Bench at 512²: 60 / 59.4 / 60 fps (fit / close / relations), 58 fps with 21k agents.
- Shots: `docs/screenshots/people/`, city sheets in `docs/screenshots/cities/`.

## People's lives ✅ (2026-12-17)

Phase 3: behaviour.

- Jobs you can watch: woodcutters, miners, farmers and fishers walk out to a matching tile, work
  with their tool swinging, then carry a sack home and add to the town's stores.
- Roaming: wanderers head into the wild or to a friendly neighbouring town and back. Nobody sets
  out at night.
- Visible fights: soldiers and raiders pair off one on one with enemies, stand facing each other
  and swing until one falls (kills counted; five reach the chronicle).
- Individuals: a name, an age, two traits that change behaviour, death of old age. Tap a person
  (no power needed) for their panel; Follow keeps the camera on them.
- Tests: `tests/people.test.ts` (work, carrying, roaming, names/ages/traits, mutual one-on-one
  fights with a fallen soldier, no fights at peace). 151 tests pass.
- Bench at 512²: 60 / 59 / 60 fps (fit / close / relations). There is one ~100 ms frame on the
  first jump to close zoom, from generating the bigger town sprites (p95 16.7 ms).
- Shots: `docs/screenshots/behaviour/` (work, carry, person panel, following, fight).

## Overnight pass: bugs, power board, borders, names, the Gloamkin ✅ (2026-12-17)

- **Bug hunt.** Fixed towns ghosting at mid zoom (hard level-of-detail cuts), beaded
  rivers (diagonal river bridges), snow patches stuck in the wrong season (a chunk repaint
  budget), and roamers stuck far from home (shorter roam timeout). Browser fuzz and sim
  invariant scripts ran clean afterwards.
- **Power board.** Redesigned: coloured tabs with counts, a detail card, a recent row and a
  slot grid. 26 working god powers in a new forces system (fire that spreads and burns out,
  lightning, bombs, meteors, acid rain, tornadoes, quakes, volcanoes, plague, a UFO and
  more), plus divine acts on towns. All are deterministic and saved.
- **Country borders.** Each polity gets a tinted territory and a bright border line, with a
  toggle in settings.
- **Names.** Town names are built from each people's own word list (Stonekin forges and
  holds, Tidewright harbours, Dunewalker sands, …).
- **The Gloamkin** (sixth people). Pale hooded folk of the world's rim:
  - They only settle beyond 58% of the way out from the world's centre.
  - They never declare war or raid. Anyone who strikes them gets war back.
  - Turrets ring every town and shoot hostile soldiers and raiders, drawn as red bolts.
  - The Watch caps unrest, and raiders against them face 1.8× defence.
  - Their towns hold 2.5× the people and take in castaways from the unhappiest towns each
    season, about 500 across the nation in 40 years. 40% of their street folk are
    castaways of other peoples.
  - Their ruler is the Hierophant of the Unblinking Eye, an original tyrant cult.
  - Their city is a black curtain wall bristling with red-lensed watchtowers, the Eye
    Spire, and shack camps outside the walls. A shadow veil covers their land.
  - Screenshots: `gloamkin-city.png`, `gloamkin-rim.png`, `gloamkin-turrets.png`.
  - Tests: `tests/gloamkin.test.ts`.

## Smaller people, real trades, fewer animals ✅ (2026-12-17)

- **Smaller people.** World figures are now 5×7 (from 8×10), about a third of a house tall.
  They keep each people's hat and colours and the tool in hand.
- **Trades you can watch.** About 85% of townsfolk now have a trade (before, half idled or
  wandered):
  - Woodcutters chop trees and carry a log home.
  - Fishers stand on the shore with a rod and bring home a fish.
  - Miners dig ore veins and bring back a glinting lump of ore.
  - Quarriers (new) cut rock on hills and carry a stone block.
  - Farmers bring home a sheaf of grain.
  - Work spots come from a scan of the real trees, ore, rock and shoreline around each
    town, so miners find the ore.
  - Each load is drawn in their arms.
  - Carriers walk to their own spot in town instead of all to the plaza.
  - People standing close step apart, which halved overlapping figures.
- **Fewer animals.** Animal caps no longer grow past a 256² map, and swarming species have
  lower caps. A 512 world now holds about 870 animals after 10 years (from about 3,400).
  Farm animals graze a pasture outside each town instead of walking among the houses.
- **Glitch fixes.** The white "z" drawn over every sleeping animal is gone (at night it
  covered the map in stray glyphs). The separate Gloamkin turret sprites are gone too
  (they cluttered the wall); bolts now fire from the wall's watchtowers.
- **Diplomacy.** Towns at war with the same foe make common cause. Before, only 1 of the 10
  soak seeds ever formed an alliance; now 3 do.
- Screenshots: `jobs-town-phone.png`, `jobs-closeup-phone.png`.

## Growing towns, rankings, the Outer Rim, people who never stall ✅ (2026-12-17)

- **Births are a world-wide budget.** About 75 people are born across the whole world every
  3 minutes at normal speed (`BIRTHS_PER_WINDOW` per `BIRTH_WINDOW` = 5400 ticks). Each city
  period the budget is shared among towns by their growth weight (`birthW`: room, food surplus,
  safety, herbs). The old per-city compound growth is gone. Towns send settlers from 55 people
  (or 55% full) so the map still fills up at the slower pace.
- **Ranking bonus.** Every 3 minutes the top three countries get +15, +10 and +9 extra births,
  spread over their towns by room. The chronicle says who won them.
- **Rankings panel** (`src/ui/rankings.ts`) on the left beside the side column. Countries (a
  state with its towns, or a free town) are ranked by the average of GDP, population and
  military, each against the leader. GDP is yearly output valued by resource; military is the
  army plus watchtowers for the Outer Rim. Tap a row to fly there; tap the header to fold it
  (folded by default on phones: top three by GDP). Toasts drop below it.
- **Longer days.** `DAY_TICKS` is 3240 (108 s at ×1, was 24 s). That is 2.7 years per day, so
  every season still sees both day and night. Animals breed at less than half the old rate.
- **The Outer Rim.** The Gloamkin are now just called the Outer Rim. All their towns have
  Rim names (Rimhold, Outerwatch, Farrimgate, Highrimreach…) via `phonemes.themed = 100`.
- **People never stall.** Walkers track progress toward their target. After 1 s without
  getting closer they search (BFS, 40-tile window) for a way round lakes, cliffs and dead-end
  bays, and follow straight-line waypoints until the way ahead is clear. If the target can't be
  reached, a citizen gives up and picks something else to do; a carrier drops the load there.
  A backstop ends any errand after 3 s without moving. Stall episodes (60+ ticks without
  moving while on an errand) went from 18 per 4 minutes on seed 7 to 0 on seeds 3, 7 and 11;
  the longest pause is now about 1 s.
- **Towns keep growing.** `BASE_MAX_POP` is 420 (was 260). Within a tier, a town's lots fill in
  as its population grows (70/80/90/100%, `townFill`). Lots not yet built show building sites
  (timber frames and a ladder), and the same lots fill first, so nothing jumps around.
- **Many more building types.** Every city has its own layout (variant = city id, not id % 3).
  There are 12 civic buildings: granary, barracks, tavern, bathhouse, watchtower, warehouse,
  clock tower, school, windmill, guildhall, bakery and shrine. Each town draws up to three from
  the pool, seeded by the city. Houses vary too: long halls and small cottages, two-storey town
  houses, half-timbering, trade signs, flower boxes, woodpiles and crates, dormers and
  dovecotes.
- Tests: `tests/growth.test.ts` (9 new) covers the birth budget for 2 and 5 towns, the
  15/10/9 bonus, ranking order, long days, the lake-bay detour, giving up on an island target,
  Rim names, the fill stages and civic variety. Spec tests updated for the new rules:
  - animals: day constants come from `DAY_TICKS`;
  - civ: "skilled farmers grow faster" now compares birth weight;
  - soak: alliances are checked over 30 minutes of game time instead of 10, because peoples
    spread more slowly. 6 of 10 seeds form alliances by then.
- Screenshots: `docs/screenshots/rankings-phone.png`, `rankings-phone-folded.png`,
  `rankings-desk.png`, `town-variety-phone.png`, `town-variety-0-phone.png` and
  `town-variety-1-phone.png`.

## Armed forces, military bases and slow seasons ✅ (2026-12-17)

- **Three branches.** Every town now builds a navy, an air force and an army of war machines
  on top of its foot soldiers (`src/sim/civ/military.ts`). Research (`tech`) grows with
  population, town tier and the people's smithing and magic. It moves a town through four eras
  (`src/content/eras.ts`): Age of Sail and Siege, Age of Steam (700), Age of Engines (2000)
  and Modern Age (4500). Each era multiplies the branches' strength by 1.35.
  - Navies need a harbour on open sea (500+ connected water tiles; oasis ponds don't count).
  - Air forces start with the Age of Steam.
  - Armour grows with the people's warfare skill.
  - Building slows to half speed while a town is at war.
- **They fight.** War attack and defence add the branches (`forceAttack`, `forceDefense`).
  Losses come out of soldiers and machines alike (`takeLosses`). A conquered town keeps 30%
  of its fleet, planes and tanks.
- **Units you can see (role 7).** Units by era:

  | Unit | Sail and Siege | Steam | Engines | Modern |
  |---|---|---|---|---|
  | Warship | galley | ship of the line | ironclad | battleship |
  | Warplane | scout balloon | airship | propeller fighter | jet |
  | War machine | siege engine | field cannon | steam tank | battle tank |

  - Each is a small top-down 3D model (`src/render/warart.ts`). It is supersampled, lit from
    the upper left, outlined and tinted with its country's colour, then cached per heading and
    frame.
  - Units are drawn in a full-resolution overlay after the world blit (`drawForces`), so
    they stay crisp at any zoom.
  - Effects: wakes, funnel smoke, propeller blur, afterburners and muzzle flashes.
  - In war, battleships and tanks shell enemy towns and planes bomb them. Shells arc, bombs
    fall, and both end in a shock ring, fireball and debris (`Fx.Shell`, `Fx.Bomb`).
- **Bigger, and living on bases** (`src/sim/civ/bases.ts`, `src/render/bases.ts`). Units are
  about twice the old size: 0.9 world px per model unit, sprites at 3 px per unit.
  - Each branch has a base outside its town, at least 18 tiles from any town centre (Outer
    Rim walls and camps get more room). Trees never grow back on a base, and new or moving
    towns keep 18 tiles from bases.
  - **Airfield** (18×6 tiles). Early eras get a grass strip, windsock, wooden shed and airship
    mooring masts. Later eras get an asphalt runway with edge lines, centre dashes and
    threshold bars, plus an apron with yellow stands, a hangar and a control tower with a
    beacon.
    - Planes wait on their stands, taxi out and take off. Altitude is packed into the entity
      flags, so the plane climbs and its shadow slides away. After the patrol or bombing run
      they line up 9 tiles out, land, taxi back and rearm.
  - **Army fort** (13×9 tiles). The early fort has a palisade and tents. Later it gets stone,
    then concrete, walls with towers, barracks and a motor pool with bays. Tanks park in the
    bays and go out on patrol rings.
  - **Naval base.** A quay on the shore with a pier and finger jetties out to open water. Early
    eras have wooden planks and barrels; later eras add warehouses, containers and a gantry
    crane, plus a harbour light. Warships moor beside the pier and sail out on patrol.
  - Every base flies its country's flag and changes look with the era.
- **Rankings** show an era badge (⚙ ✈ ★). The tooltip splits military into soldiers, navy,
  air and armour.
- **Seasons ten times slower, with no glitch at the change.**
  - Weather now runs on its own clock: one season is `SEASON_TICKS` = 3000 (100 s at ×1, was
    10 s). The history year (`TICKS_PER_YEAR`) is unchanged.
  - The HUD season and time-of-day labels have fixed widths (invisible ghost text), and the
    population counter only grows wider, so nothing reflows.
  - Town re-dressing at a season change is spread over frames (2 bakes a frame, old art shown
    until the new is ready).
  - Measured on a phone viewport: frames at the season change are 35–38 ms, with no layout
    change (was a ~50 ms hitch and the clock box changing from 24 to 37 px).
- Tests: `tests/military.test.ts` (8): season clock, eras, all three branches fielded,
  warships never on land, planes climb and land, branch strength in war, base placement (dry,
  outside towns, no overlaps, pier on water), parked units on their own base, and save
  round-trip of bases. Spec tests updated for the slower seasons:
  - seasons: uses `CLIMATE_TICKS`; wildfire ash is ignored in the biome check.
  - animals: finds winter with `seasonOf`.
- Screenshots: `docs/screenshots/bases-airfield-phone.png`, `bases-fort-phone.png`,
  `bases-navy-phone.png` and `bases-desk.png`.

## Voyagers find a home ✅ (2026-12-17)

- **Placed inside a nation, voyagers join it.** A people set down within `JOIN_R` (26 tiles)
  of a town joins that town at once. Every member becomes a citizen of the town (and so of its
  nation) and picks a trade with `pickJob`. The chronicle notes it: "5 Tidewrights voyagers
  settle in Tinhold and take up its trades."
- **No band wanders for ever.** When the map is full and a band finds no free site within reach
  after half a year (600 ticks, 20 s at ×1), it joins the nearest town instead of picking another
  random spot. A band placed where no town could ever be founded joins the nearest town at once.
- Tests: `tests/voyagers.test.ts` (2).
  - A band set down beside a town becomes its working citizens and stays.
  - Six bands placed far from towns in a full world (seed 7, 30000 ticks) are all settled
    after 4800 ticks. Without the fix, 4 settlers were still wandering.

## Uncrowded shores and streets ✅ (2026-12-17)

- **Fishers.** A town keeps at most 1–3 fishers, by how much shore it has (`fisherCap`). Each
  takes a stretch of bank of its own: no two fishers work within 2.5 tiles of each other.
  Extra fishers (in old saves too) take up other trades. On seed 7 at year 100 the most
  fishers in one town went from 9 to 3. Before, a lake shared by several Outer Rim towns was
  ringed by dozens of anglers.
- **Fewer fish.** Glimfin are capped at 40 in the world (was 120), in schools of 3–6
  (was 4–10).
- **Tanks stay out of towns.** War machines exercise around their fort (6–13 tiles out). Every
  drive is checked against every town's reach, Outer Rim walls included. New units of every
  branch only appear at their base, never in a town street; until the base is built, the
  strength exists on paper only. Tank samples inside towns at peace went from 226 to 0
  (seed 7, 100 years).
- Test: `tests/military.test.ts` "war machines on exercise keep out of towns, and towns keep a
  few fishers, not a crowd".

## Decisive wars, great powers, the Mirefolk and the Gildborn ✅ (2026-12-17)

- **Every war has a winner, and the loser's nation is destroyed** (`sim/civ/war.ts`
  `decide`).
  - A war ends when the siege breaks the town, when one side's morale falls below 0.2, or after
    two years, when the side with the stronger hand wins. Exhaustion and treaty endings are
    gone. Only the player's own Peace and Marriage powers can still end a war without a
    winner.
  - The town that lost is razed into a burned ruin. 60% of its stores and 15% of its people go
    to the winner. Every other town of the beaten nation is annexed: the winner's people rule
    it, its leader changes, its forces are halved, and it joins the winning state. The losing
    state disappears from the rankings. The log reads, for example, "Merchant Republic of
    Amberpurse won the war. Reedslough lies in ashes and Assembly of Reedslough is no more."
  - Because a war is now a fight to the death, towns are careful to start one. The attacker
    must be stronger: 1.3× its rival's strength, or 1× in a feud. It must have 25 people or
    more. Neither town may be under three years old. Attacker and defender lose morale at the
    same base rate (0.010 each round; it was 0.012 against 0.008).
  - World check (seed 7, 125 years): the world keeps growing to 37 towns while wars destroy
    nations along the way.
- **Great powers** (`Civ.doctrine`, `civ.power`, saved).
  - Each country is scored on wealth (GDP per person against the world mean), order (low
    unrest), research (era), size (towns, or population for a single great city) and peace.
  - A country past the Age of Sail scoring high enough becomes a great power, and gets a log
    entry. It has a ★ in the rankings, before its name.
  - A great power builds up to 3.5× the navy and air force. It fields up to 14 ships, 12
    planes and 6 war machines per town (4, 3 and 3 before). The world cap is 360 machines
    (was 160).
  - Machines beyond a base's stands live at sea, or in the air over the capital. Ships
    patrol up to 16 tiles off the pier head.
  - Seed 11 at year 100: Farrimkeep (Outer Rim) has navy 91 and air force 85. Ordinary
    nations have about 5. Two rich Gildborn republics are rising to join it.
- **Two new peoples** (ids 6 and 7; their folk species take ids after the war machines, so
  saved ids never move).
  - **Mirefolk: dirt poor and thriving.** Reed-cutters and eel-fishers of the marshes.
    - Births ×1.6; town room ×1.4; +0.14 happiness ("content"). Their output fetches
      0.3^1.6 ≈ 15% of its worth in GDP. Fine farmers and fishers.
    - Crowded thatched stilt villages: reed beds in every gap, marsh pools all round.
    - Figure: river-blue smock and a wide reed hat.
    - Towns like Sedgewallow, Cattailraft and Eelpool.
  - **Gildborn: fabulously rich.** Merchant princes of the golden hills.
    - GDP ×3 (2^1.6); trade 2.0; they import over half their bread with gold.
    - Births ×0.7; their gold hires 50% more soldiers and buys 60% stronger walls.
    - Marble houses with gilded roofs and gold domes; a golden obelisk and fountain on the
      plaza.
    - Figure: violet silk with a gold circlet.
    - Towns like Goldvale, Saffronhall and Bullionhaven.
  - Both have settler powers, icons, governments and parties, leaders (Reed Elder, Mother of
    Many; Merchant Prince, Golden Doge) and likes and dislikes. The Mirefolk resent greed; the
    Gildborn look down on the humble.
- Tests:
  - `tests/nations.test.ts`: great powers outbuild ordinary countries; the rankings name
    them; Mirefolk are poor but thriving; Gildborn are rich.
  - `tests/civ.test.ts`: a beaten nation is razed and its other towns annexed; every war has
    a winner.
  - Updated for the new rules: walls test, eight peoples, the two merchant peoples share a top
    skill (trade), soak test sees every people.
  - `tests/voyagers.test.ts`: a band on the road for 1.5 years joins the nearest town
    (`BAND_GIVE_UP`).
- Screenshots: `nations-mirefolk-phone.png`, `nations-gildborn-phone.png`,
  `nations-great-power-phone.png`.

## One nation per people, and three new peoples ✅ (2026-12-17)

- Every people is one nation with one name: "Assembly of the Greenfolk", "Kingdom of the
  Saltreavers", and so on. New towns join it, and it never wars on itself.
- Losing a war costs the town, not the nation. The town burns and the nation fights on in
  its other towns; it is gone only when its last town falls.
- Three new peoples:
  - **Lumenari**: scholars and inventors. Fastest research, early jets and battleships.
  - **Saltreavers**: sea raiders. Fast navy, coastal raids for loot.
  - **Cloudsworn**: sky-temple monks. Peaceful, never start wars, and temple wards make
    them very hard to beat.
- Balance:
  - Friendly towns at peace slowly grow into allies.
  - A nation down to its last town fights one war at a time.
- Tests: 194/194 pass. Some test specs changed to match the new rules:
  - the war tests: a town is lost, not the nation;
  - there are 11 peoples;
  - the skill test now checks that every people's profile is distinct.
  New tests cover:
  - Lumenari research;
  - Saltreaver raids;
  - Cloudsworn defence, with a control that raiders in a feud do declare war.
- Bench: 512 world, 20 towns, 1.1 ms/tick at 30 ticks/s.
- Screenshots: `lumenari-town.png`, `saltreavers-harbour.png`, `cloudsworn-temple.png`.

## Way less glitchy ✅ (2026-12-17)

Measured in a phone-sized browser (iPhone 13 screen, CPU slowed 4×, a year-50 world):

| | Before | After |
|---|---|---|
| Town view, normal speed | 11.9 fps, 23 hitches over 100 ms | 32 fps, 0–1 hitches |
| Town view, ×5 speed | 14.3 fps | 37 fps |
| Mid zoom (over a base with 27 planes, ships and tanks) | 12 fps | 21 fps |
| Far zoom | — | 41 fps |
| Frame draw time (median, town) | 41 ms | 5 ms |
| Longest main-thread stall | 148 ms | under 50 ms |

- **Smoother frames:**
  - the close-zoom world picture is scaled up by the GPU instead of being redrawn at full
    phone resolution;
  - changed tiles repaint alone instead of whole 32×32 chunks;
  - stale chunks repaint a few rows a frame;
  - water shapes are cached;
  - planes, ships and tanks are drawn straight to the screen, from art pre-scaled once per
    zoom and night tint (it was re-filtered every frame: 35 ms → 7 ms at mid zoom);
  - their art is baked off the main thread.
- **No more back-and-forth shuffling:**
  - walkers no longer flip direction to step around each other, and wait instead of
    doubling back;
  - soldiers and raiders hold a spot when there is no way closer;
  - animals slide along obstacles instead of bouncing;
  - crowd pushes no longer shove walkers backwards.
  - Direction reversals per moving step: Saltreaver raiders 36% → 1.9%, chickens 20% →
    under 1%, settlers 15% → 0%, every people's citizens 0–0.2%.
- Tests: 195/195 pass.
  - New `repaint.test.ts`: 600 random edits, and the partial repaint must match a full
    repaint pixel for pixel.
  - The rank-bonus test now counts every town of a nation, including ones settled during
    the test.
  - The new layer was also checked pixel for pixel against the old one-canvas picture
    (0 differing pixels at 4 zooms, day and night).
- Bench: 512 world, 20 towns, 0.7 ms/tick at 30 ticks/s.
- Screenshots: `smooth-town-phone.png`, `smooth-night-phone.png`.

## Slightly smaller people ✅ (2026-12-17)

- World people are now 5×6 pixels instead of 5×7: the two shirt rows became one. Head,
  hats, tools, loads and walking are unchanged; tools and loads moved up with the hand.
- Tests: the art-pass spec now expects 5×6 figures, with the shirt on row 2 and the legs on
  rows 4–5. All art tests pass.
- Screenshot: `people-5x6.png` (before and after, every people).

## Wars between whole nations, and rulers you can see ✅ (2026-12-17)

- **Nation against nation.** A war is now fought by two whole nations (or a free town),
  never by two towns alone.
  - Every town of both nations is on a side and sends soldiers to one front: 3 plus 1.2 per
    point of army, up to 14 a town, topped up each round. Planes, ships and tanks of every
    town join in.
  - A nation fights one war at a time; nobody piles on.
  - The battlefield is open ground just outside the town under attack.
  - When that town falls, the armies march on the nation's next town until one side breaks
    and sues for peace, or the losing nation has no towns left.
- **Wars are a big deal.**
  - A declaration sounds a war horn and shows a "⚔ WAR ⚔" banner with "Watch the front".
    A town falling and a victory have their own banner and sound.
  - A war tracker under the rankings shows each war: both nations, a tug-of-war bar of
    their will to fight, the march, the siege's progress, and towns lost and soldiers fallen
    on each side. Tap it to fly to the front.
  - On the map, dashed lines in each nation's colour run from every town to the front. A
    pulsing crossed-swords marker sits on the battlefield, and a ring around the besieged
    town fills as the siege goes on.
  - Measured: about one natural war every 3 minutes of play, lasting about 2 minutes, with
    an average of 78 soldiers in the field and up to 122.
- **Rulers.** Each nation's leader walks its capital, with two royal guards.
  - The ruler wears their people's regalia: an iron crown, bicorne, leaf circlet, jewelled
    turban, horned circlet, reed crown, towering gold crown, scholar's hat, plumed captain's
    hat or white sun hood. The Outer Rim tyrant wears a black visor helm with a red lens.
  - Every ruler also has a gold collar and sash, a robe and cape in the nation's colours,
    and a sceptre.
  - Guards wear plumed helms and tabards and carry spears.
  - In a war the ruler goes to the edge of town facing the front and raises a war banner.
  - Inspecting the ruler shows ♛, the leader's name and age, and their title.
  - The court is extra: it doesn't count against a town's crowd cap or births.
- **Fixes.**
  - The war tracker no longer shows an empty panel at the start.
  - People at work hold their place by the tree or rock instead of being jostled off it.
- Tests: new `nationwar.test.ts`.
  - Sides cover every town; one war per nation; soldiers from every town march to one
    front; the front moves on when a town falls.
  - Each capital has a ruler and 2 guards, marked in the render flags; the ruler rallies at
    war.
  - Updated for the new rules: the "enemy of my enemy" test (no second war against the same
    nation), the soldiers-fight test (now tracks the soldiers it placed) and the wording of
    the beaten-nation log.
- Tests: 200/200 pass. Bench: 512 world, 21 towns, 0.8 ms/tick at 30 ticks/s (was 0.7).
- Screenshots: `war-banner.png`, `war-battle.png`, `leaders.png`, `rulers-live.png`.

## Nations named by their people ✅ (2026-12-17)

- A nation's name is now its people's: "Greenfolk", "Outer Rim", "Dunewalkers",
  "Saltreavers" and so on, instead of names like "Assembly of the Greenfolk" or "Republic of
  the Dunes". It is the same everywhere: rankings, war banners and tracker, chronicle,
  inspector and the government panel. The form of government is still shown beside the name
  in the government panel and in the leader's title.
- Old saves are renamed when they load.
- Tests: the one-nation test now expects the name "Stonekin".

## Real battles: armies fight, air force and armour strike, troop ships cross the sea ✅ (2026-12-17)

- **Soldiers fight each other** (`src/sim/civ/battle.ts`). Before, they gathered at a point
  and only paired off if an enemy came within 3 tiles, so the armies often stood a few tiles
  apart.
  - Attackers now charge the nearest enemy soldier they can walk to.
  - Defenders hold the field before the town under attack and charge whoever comes within 6
    tiles of it, so the clash happens at the front marker (and in reach of Outer Rim turrets).
  - When no defenders are left, the attackers storm into the town's streets.
- **Air force, armour and navy kill.** Bombs and shells used to be for show.
  - Planes fly bombing runs over the enemy's soldiers nearest the front, else over the
    enemy town.
  - Tanks roll out to the enemy's soldiers and shell them from range.
  - Warships off the coast shell enemy soldiers within 16 tiles.
  - A hit can kill an enemy soldier (never one of your own). They count among the war's
    fallen, as do soldiers killed by Outer Rim turrets.
- **Troop ships.** A town that can't walk to the front (an island, or across a strait) loads
  up to 8 soldiers onto a troop ship. The ship sails from the town's nearest coast to a beach
  by the front, lands them, and sails home. Soldiers stranded on the wrong shore go home so
  the next ship can carry them.
  - The front is now chosen between towns the armies can walk between when there is such a
    pair, and the battlefield is always on the target town's land.
  - Land areas come from a cached flood fill of walkable tiles.
- **Measured** in the same incited war (Greenfolk vs Lumenari):
  - before: 0 soldiers in hand-to-hand fighting at the front;
  - after: steady fighting from the armies' meeting at about 40 s, with 13 killed hand to
    hand and 8 by bombs and shells in the first 70 s.
  - In the island test, ships ferried 6–8 soldiers a trip across a 30-tile strait, wave after
    wave.
- **Fix:** the pathfinder could hang and crash the game on a trade route whose harbor index
  was off the map (a town on the map's edge). It now answers "no path".
- Tests: 204/204 pass. New in `nationwar.test.ts`: armies close and fight hand to hand, a
  strike kills only enemies and counts them, troop ships carry soldiers across the sea and
  land them, and the pathfinder guard.
- Bench: 512 world, 0.6 ms/tick at 30 ticks/s.
- Screenshot: `battle-air-armour.png`.

## Town buildings and bigger towns ✅ (2026-12-17)

- **28 buildings towns build themselves** (`src/sim/civ/buildings.ts`): granary, well, mill, shrine, tavern, watchtower, bakery, workshop, warehouse, barracks, school, bathhouse, stables, brewery, clock tower, lighthouse, guild hall, hospital, theatre, courthouse, cistern, arena, bank, university, citadel, grand monument, aqueduct, grand palace.
- A town works on one project at a time. It pays in timber (goods count at two for one), builds over months or years (war slows the work) and picks what its people favour. Small towns run out of room (2 buildings for a hamlet, up to 28 for a metropolis), so they must grow to build more.
- Each building does something: more food, trade, research or soldiers, walls (war strength), happiness, bigger stores or more children. Grand buildings (tier 5+) are headline events in the ticker.
- Finished buildings are drawn in the town (16 new building sprites). The town panel lists them with what each does, plus the project under way.
- **Towns can grow 3× bigger:** the base population cap went from 420 to 1,260. Two new tiers sit above the capital: **Great City** (450+) and **Metropolis** (850+), with wider streets (18-tile reach, a 72 px sprite radius).
- Tests: `tests/buildings.test.ts` (7). 211/211 pass. Sim 0.8–0.9 ms per tick at 30 ticks/s.
- Screenshot: `docs/screenshots/town-buildings.png`.

## The Vorsk: a twelfth people of the frozen north ✅ (2026-12-18)

- **Who they are:** fur-clad northerners (brown fur hats with ear flaps, frost-grey greatcoats with white fur collars). They are an original people inspired by a cold, iron-fisted one-party state, with no real-world flags, symbols or names.
- **Love the cold:** they pick the coldest, most northern sites, farm under the snow (5× the usual), walk faster in snow, are happiest in deep snow and unhappy in warm lands.
- **Air force:** double the planes of anyone else, and airships even before steam (from village size).
- **Strong towns:** star forts (an eight-sided wall with a bastion at every corner) around a grey grid under red roofs, with a Council Hall flying a red banner below a radio mast. Fortress walls give +40% war defence on top of strong walls (defence 2.0); they build 40% faster.
- **Government:** a one-party state (the Iron Party of the North), led by the Chairman of the Iron Council. Every Chairman is a young Zarovin heir in his twenties, with +20 legitimacy from the bloodline and high charisma. At thirty he yields to a new heir; Vorsk town governors stay young the same way.
- **Behaviour:** they keep to themselves. They start a war only when (a) a strong army stands within 55 tiles of a Vorsk town ("a threat on the northern border"; they strike first even if a little weaker), or (b) a Vorsk town is crowded (70+) and the target is weaker ("living space for the north").
- **Cruel to prisoners:** a town they conquer loses 15% of its people to the frost camps, along with its garrison, and suffers unrest. A town they raze has its survivors marched north in chains. Each act is a headline, and every other nation thinks worse of them. The Greenfolk, Cloudsworn, Mirefolk and Tidewrights dislike their cruelty; the Ashborn dislike the cold.
- Tests: `tests/vorsk.test.ts` (7); the peoples count test now expects 12. 218/218 pass.
- Screenshots: `docs/screenshots/vorsk-towns.png`, `docs/screenshots/vorsk-live.png`.

## National jets ✅ (2026-12-18)

- Each of the 12 peoples has its own jet fighter design once its nation reaches the Modern Age. The designs are Anvil, Gull, Leafwing, Sirocco, Ember, Nightblade, Heron, Sovereign, Prism, Cutlass, Lotus and Frostbear (later renamed Red Air). Each has its own shape, paint and insignia, and the insignia is in the country colour (DESIGN §26).
- Older aircraft, ships and tanks stay shared. The renderer, caches and bake worker key jets on the owner's people.
- The rankings tooltip names the nation's jet.
- Tests: `tests/jets.test.ts` (4) checks that every design is distinct, is a jet, fits its sprite and carries the insignia, and that other units are unchanged. Full suite 222/222.
- Screenshot: `docs/screenshots/national-jets.png`.

## The Red Air ✅ (2026-12-18)

- The Vorsk jet is now the **Red Air**. It is 1.25× bigger than every other jet and darker, with bear jaws on the nose, red claw marks across the wings, glowing red intakes, missiles and glowing exhausts.
- Other nations fear it (DESIGN §26, "The Red Air"):
  - they need a much bigger edge before attacking the Vorsk, and most still hold back;
  - when the Red Air goes to war, the chronicle and ticker announce it and enemy morale drops;
  - in every battle the Vorsk's enemies lose heart faster.
- Tests: 4 new tests (`tests/vorsk.test.ts`: fear, deterrence and dread; `tests/jets.test.ts`: the biggest jet). The jets reach limit allows the Vorsk jet up to 16 because it was made bigger on request.
- Screenshot: `docs/screenshots/vorsk-red-air.png` (replaces vorsk-frostbear.png).
- The Red Air flies with a jet exhaust: a long afterburner flame, sparks and a smoke trail streaming behind each engine (`docs/screenshots/red-air-exhaust.png`). Test: only the Red Air has it.
- The Vorsk fly the Red Air from their first air force: no more blimps in the early eras (`modelEra`). In a live run (seed vorsk-1, year 20) the Vorsk planes were jets flying with their exhaust (`docs/screenshots/red-air-live-phone.png`). Test in `tests/vorsk.test.ts`.

## Vorsk fortress towns ✅ (2026-12-18)

- Vorsk towns look far scarier and stronger:
  - darker iron-grey concrete and blood-red colours;
  - a thick spiked wall with a red band, guard towers along it and big bastions with red banners and warning lamps;
  - a gatehouse with searchlights and a portcullis;
  - smoking war-work chimneys and a barbed-wire ring around the town (DESIGN §26, "Vorsk fortress towns").
- Checks: full suite 228/228; a live run (seed vorsk-1, year 38, Bearfort) showed no errors.
- Screenshots: `docs/screenshots/vorsk-towns.png` (all sizes) and `docs/screenshots/vorsk-fortress-phone.png` (live).

## Vorsk kremlins and Iron Capitals ✅ (2026-12-18)

- A more Russian look for Vorsk towns:
  - green tent roofs with gold spires on every tower;
  - forked battlements;
  - a gold onion dome and coloured domes on the Council Hall;
  - white onion-domed chapels around town;
  - a clock over the gate.
- Vorsk cities can grow much bigger: double max population and a new eighth size, the **Iron Capital** (1,500+ people), which only the Vorsk can reach.
- Tests: the full suite is 229/229 (new: Iron Capital test). The palette test still passes with the domes.
- Screenshots: `vorsk-towns.png`, `vorsk-iron-capital.png` (Metropolis vs Iron Capital) and `vorsk-kremlin-phone.png` (live, year 38, a Red Air overhead).

## Vorsk growth and pride ✅ (2026-12-18)

- Vorsk cities grow grander and stronger with every size. `vorskGrowth` scales their defence and the Red Air. The art adds hall domes, the Iron Tower and an outer wall ring.
- A heroes' square with the ruler's statue and eternal flames, a slogan banner on the hall, snowflake emblems and red pennants down the avenue.
- A yearly parade, the Day of the Iron North, raises happiness and morale.
- Tests: vorskGrowth, and the parade happening once a year and only in great towns.
- Screenshots: `docs/screenshots/vorsk-sizes.png`, `docs/screenshots/vorsk-proud-phone.png`.

## The People's Liberation Army of the North ✅ (2026-12-18)

- The Vorsk country is now named the People's Liberation Army of the North ("PLA of the North" in the rankings). The people keep the name Vorsk. A test covers it.

## Vorsk town names ✅ (2026-12-18)

- The first three Vorsk towns are Krovavsk, Kostigrad and Krovograd. A lost name passes to the next new town.
- A test covers it. Screenshot: `docs/screenshots/vorsk-krovavsk-phone.png`.

## Red Vorsk borders ✅ (2026-12-18)

- The border and territory around Vorsk towns are now deep red instead of a random list colour such as blue. No other country takes the plain red. Screenshot: `docs/screenshots/vorsk-red-border-phone.png`.

## Placed people no longer vanish ✅ (2026-12-18)

- Cause: the walker cap removed extra townspeople on the spot. Placed bands that joined a full town, or founded a town over the cap, seemed to die.
- Fix: small towns show everyone (up to 6), and extra or old walkers walk home and go inside instead of vanishing.
- A headless probe placed 407 people: none vanished in the street, and only 4 died (in fights).
- Tests: tests/settlers.test.ts (3).

## Only war kills; bigger militaries ✅ (2026-12-18)

- The "700 then 200" Vorsk drop was GDP, not people: the folded nations panel showed unlabelled GDP, which swings with the seasons. It now shows labelled population.
- People now die only in war (and by god powers). Starvation, plague, refugees, the Rim's castaways and old age no longer remove anyone.
- Militaries are twice as strong, with more ships, planes, tanks and soldiers on the map.
- Woodcutters stop when their tree is cleared.
- Tests: tests/nodeath.test.ts (4), including a 15-year whole-world check that every population loss is a war loss. The castaway test was updated for the new rule. Screenshot: `docs/screenshots/bigger-militaries-phone.png`.

## Overnight batch: bigger map, unlimited nations, the Iron Vigil ✅ (2026-12-18)

- Default map is 640 × 640 (25% wider than 512). `DEFAULT_WORLD_SIZE` in constants.ts.
- Nations grow without limit: births no longer stop at the comfortable size; past it the
  town works harder (`intensity`) and keeps a small overflow birth share.
- Militaries have no cap. The army, navy, air force and armour targets follow population
  times `leaderDrive` (the leader's aggression and the military policy). The map shows a
  square-root view of very large forces (`onView`) so it stays smooth.
- Vorsk towns of tier 3+ raise the **Iron Vigil**, a colossal statue outside the east wall:
  a soldier in a fur hat and greatcoat raising a snowflake banner, a sword point-down, on a
  stepped plinth with eternal flames and a floodlight at night.
- Vorsk people dress for the deep winter: dark fur ushanka with ear flaps and a grey fur
  brim, white fur collar, knee-length sheepskin coat with a red sash, red mittens, felt
  boots. Soldiers wear the ushanka in army grey.
- Fix: a woodcutter whose tree vanished while walking to it no longer stands chopping air.
- Screenshots: `docs/screenshots/vorsk-iron-vigil.png`, `docs/screenshots/vorsk-winter-folk.png`.

## Two new peoples: the Xyl and the Coreborn ✅ (2026-12-18)

- **Every world has four corner islands**, each ringed by open sea (`cornerIslands` in
  worldgen.ts).
- **The Xyl** (people 13) are green star visitors.
  - Their towns stand only on the corner islands, and no other people may build there.
  - A Xyl band set down anywhere comes down on the nearest island that has room.
  - They never trade with outsiders, never raid and never start a war. Temple-ward defence
    makes them very hard to beat.
  - Towns are egg-shaped pods round a hive of glowing crystals, with alien flora and a beacon.
    Over a grown town hangs a silver mothership with a pale beam.
  - Their people are bald and green, with one huge black eye and a violet suit. Their aircraft
    is the Skydisc, a wingless saucer.
  - The Outer Rim never takes in Xyl castaways.
- **The Coreborn** (people 14) are humans whose robots do everything.
  - Any Coreborn with a tool or a load, and every soldier, is drawn as a robot. Soldiers have a
    red visor. Idle citizens are people in teal.
  - Their cities are glass blocks with solar roofs, with skyscrapers that grow taller with every
    size. A black pyramid Core with a floating ring stands on the central plaza, with robots on
    the square and delivery drones overhead.
  - They have the best settlement, industry and research skills. Their aircraft is the Wraith,
    a pilotless drone.
- Screenshots: `docs/screenshots/xyl-live.png`, `coreborn-live.png`, `xyl-towns.png`,
  `coreborn-towns.png`.
- Tests: `tests/newpeoples.test.ts` (8).

## Bug and glitch sweep: smoother frames ✅ (2026-12-18)

- **Sim soak** (640 map, 40 years): no NaN values, no entities off the map. Average 1.6 ms a tick, and the rare slow ticks stay in the worker.
- **Browser fuzz** (seeds 41/42/43, 350 random actions each): 0 errors.
- **Woodcutters** no longer stand forever at a tree that vanished while they walked to it. They rest and pick a new job.
- **City art bakes now run on a time budget** (9 ms a frame):
  - a camera jump used to bake a dozen towns in one frame and caused a 117 ms hitch;
  - a town that misses the budget shows its cluster art, or nothing, for a frame and bakes on the next;
  - worst frame on the glitch meter is now 33 ms; 0 hitches at x1, x5 and x25; ~59.6 fps.

## Known issues (end of the add-ons)

- Art pass: big towns are still busy with walking citizens and animals at close zoom (that is
  the sim's population, not the art); a later pass could thin crowds inside towns.
- Art pass: in Emberfall, autumn trees still read as orange/red speckle on grassland at far
  zoom.
- An armed walker hidden to avoid an overlap can blink in and out as a crowded column
  passes through a plaza.
- Parades fit on most squares from tier 2 to 5, but not every tier and variant. A
  Dunewalker tier-1 camp and some small Greenfolk and Ashborn plazas have no 8-px run of open
  paving, so they show bunting and confetti only.
- On the oasis and bazaar plazas the parade marches along the square's paved edge in front of
  the stalls, not across the middle.
- Animals hide while behind a building's footprint. One walking along a house's side wall can
  still overlap its edge by a pixel or two.
- Caravans and ships aren't occluded by buildings.
- Wildlife and livestock still crowd some city edges at high zoom; the ecology caps the
  numbers per species but not per area around towns.
- Ashborn ruins sometimes grow ordinary green trees; they should get burnt scrub instead.
- At high sim speed the night is faint on purpose (`nightAmplitude`), so screenshots of
  night views need speed 1.
- In the 100-seed runs the Dunes' dominant party wins 86% of elections, which is realistic
  but makes for slow-changing politics.
- Vite warns that `govpanel.ts` is both statically and dynamically imported; this is
  harmless.
- Detours search a 40-tile window. A walker whose way round is longer than that (a huge
  inland sea) gives up instead of finding it.
- With many Outer Rim states, their red border colour makes several rankings chips the same
  colour.

## Next 10 ideas

1. Each building in a city can be clicked to inspect it (who lives there, which special,
   history).
2. Tiers beyond Capital (great cities and metropolises) with wider town radii.
3. Caravans and ships moving along trade routes between allied cities.
4. Weather systems that move: rain fronts, blizzards and real sandstorms that hurt crops.
5. Monuments built from the chronicle: statues of famous rulers and war memorials.
6. A Dunewalker campaign of scenarios, such as saving the republic from a populist
   strongman.
7. A replay timeline that scrubs the world through its whole history, using determinism.
8. A mod loader for new styles, species and governments from JSON packs.
9. An adaptive soundscape per city style: bazaar chatter, harbor bells, forge hammers.
10. Online sharing of photo-mode shots with their seed, so anyone can open the same world.

## Next: Milestone 3 — Life

Plants that grow and spread, herbivore/predator food webs, hunger and reproduction, fire and the
first disasters, the stats panel.
