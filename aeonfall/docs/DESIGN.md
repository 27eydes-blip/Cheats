# AEONFALL — Design & Architecture

AEONFALL is an original pixel-art god-simulator sandbox. The player shapes a living world,
seeds life, watches civilizations rise and fall, and — through a chosen **Divine Domain** —
competes for the faith of mortals. Everything (art, sound, names, text) is generated in code.

This document is the contract the code is written against. It is updated as milestones land.

---

## 1. Goals that drive the architecture

| Goal | Consequence |
| --- | --- |
| 20k+ entities at 60fps | Simulation lives in a **Web Worker**, state is **struct-of-arrays typed arrays**, no per-entity objects. |
| Shareable worlds | **Deterministic seeded RNG** (`sfc32`), commands are applied only at tick boundaries, so `seed + command log` replays exactly. |
| Phones as first-class | Pointer Events for mouse/touch/pen, pinch zoom, bottom toolbar, PWA, safe-area insets, no hover-only UI. |
| No backend | IndexedDB saves, compressed base64 share strings, static hosting (any CDN / GitHub Pages / Cloudflare). |
| Testable headless | The sim core (`src/sim/engine.ts`) is plain TS with no DOM or worker APIs. The worker is a thin shell. Vitest runs the engine directly. |

## 2. Process layout

```
 ┌───────────────────────── main thread ─────────────────────────┐     ┌────────── worker ──────────┐
 │ main.ts  boot → loading screen → welcome modal                │     │ worker.ts (message shell)  │
 │ ui/*     toolbar, side column, HUD, modals                    │ cmd │   └ Engine (sim/engine.ts) │
 │ input/*  pointer/keyboard → camera moves or Commands ─────────┼────►│       world SoA arrays     │
 │ render/* chunk renderer, sprites, camera, overlays ◄──────────┼─────│       systems pipeline     │
 │          mirror of tile layers kept current by diffs          │frame│       undo journal         │
 └───────────────────────────────────────────────────────────────┘     └────────────────────────────┘
```

* **Pull-based frames.** The main thread asks for a frame (`{t:"pull"}`) once per animation frame,
  and only after the previous frame arrived. The worker answers with tile diffs (changed indices +
  new values) and a packed entity buffer, all as **transferables** (zero-copy). Back-pressure is
  automatic: a slow renderer never makes the worker queue up frames.
* **No SharedArrayBuffer**: it needs COOP/COEP headers that many static hosts cannot set. Diffs are
  cheap because only changed tiles move across.
* **Fixed timestep.** The engine advances in ticks (`TICKS_PER_SECOND = 30` at speed ×1). The worker
  loop accumulates real time × speed, runs whole ticks (capped per loop to avoid a death spiral),
  and reports `alpha` so the renderer interpolates entity positions between ticks.

## 3. Determinism rules

1. All randomness in `src/sim` comes from `Rng` (sfc32) instances seeded from the world seed and a
   stream id (`rng.fork("worldgen")`, `rng.fork("ecology")`). `Math.random` is banned in `src/sim`
   (a test greps for it).
2. Player actions are `Command`s. The engine queues them and applies them at the start of the
   next tick, in arrival order, and appends them to the command log with their tick number.
3. Iteration order is index order over typed arrays — never `Map`/`Set` iteration over keys that
   depend on insertion timing from the UI.
4. Floating-point: only basic arithmetic and `Math.*` functions that are deterministic for the
   same engine; worlds are reproducible per JS engine (cross-browser bit-exactness is a non-goal).

## 4. World data schema (struct-of-arrays)

World size `W × H` tiles (`512×512` default, `256`, `128`, `512`, `1024` options). Tile index
`i = y * W + x`. Every layer is one typed array of length `W*H`:

| Layer | Type | Meaning |
| --- | --- | --- |
| `height` | `Float32Array` | Elevation, `0..1`. `SEA_LEVEL = 0.42`. Below is water. |
| `ground` | `Uint8Array` | Surface material, `Ground` enum (deep ocean … lava). Derived by `classify()` from height/moisture/temperature, but brushes may override it. |
| `moisture` | `Float32Array` | `0..1`, drives forest/swamp/desert; wetter near rivers. |
| `temp` | `Float32Array` | `0..1` base climate (latitude + altitude). Seasons add an offset at read time. |
| `feature` | `Uint8Array` | Tree / rock / ore / … on the tile (`Feature` enum). |
| `river` | `Uint8Array` | `0` none, `1` stream, `2` river, `3` great river, `4` lake. Derived by hydrology. |
| `cover` | `Uint8Array` | Seasonal overlay (`Cover`: snow, autumn, bare, dry, flood, ice). Never changes `ground`. |
| `flow` | `Float32Array` | Flow accumulation in rain units (derived, not saved). |
| `riverDist` | `Uint8Array` | 4-neighbour distance to river/lake, capped at 15 (derived, not saved). |
| `road` | `Uint8Array` | `0` none, `1` road, `2` bridge. Laid by trade routes (saved, sent in diffs). |
| `fertility` | `Float32Array` | Plant growth potential. (M3) |
| `owner` | `Uint16Array` | Settlement/kingdom id owning the tile, `0` = none. (M4) |
| `fire` | `Uint8Array` | Fire intensity / burn timer. (M3) |

### Entities (agents / creatures)

Capacity-bounded SoA pool (`EntityPool`), dense index with a free list:

| Field | Type | Notes |
| --- | --- | --- |
| `alive` | `Uint8Array` | 0 = free slot |
| `species` | `Uint16Array` | index into species table (content + evolved) |
| `x, y` | `Float32Array` | tile-space position |
| `px, py` | `Float32Array` | previous tick position (render interpolation) |
| `vx, vy` | `Float32Array` | heading |
| `age, energy, hp` | `Float32Array` | life |
| `state` | `Uint8Array` | FSM state (wander, flee, eat, …) |
| `genome` | `Uint32Array × G` | packed genes (M3) |
| `home` | `Int16Array` | city id the agent belongs to (`-1` = wild) |
| `role` | `Uint8Array` | `0` creature, `1` citizen, `2` settler, `3` soldier, `4` raider, `5` caravan, `6` ship |
| `tx, ty` | `Float32Array` | role target (settler band site, war id, route path index …) |

Spatial hashing: a uniform grid of `8×8`-tile buckets rebuilt each tick (counting sort into
`bucketStart`/`bucketItems` Int32Arrays — no allocation per tick).

### Frame message (worker → main)

```ts
{
  t: "frame", alpha, speed, paused,
  diff: { idx: Int32Array, ground: Uint8Array, height: Float32Array, feature: Uint8Array,
          river: Uint8Array, cover: Uint8Array },   // parallel arrays, all transferred
  ents: Float32Array  // [x, y, px, py, species, flags] * count  (ENT_STRIDE = 6)
                      // flags: bit0 facing left, bit1 idle, bits 2+ role
  stats: { tick, entities, cities, folk, tickMs, ticksPerSec, undoDepth },
  civ?: CivView,      // cities + 64×64 Int8 pair tiers + wars + routes; only when changed, ≤ 1 per 6 frames
  events: CivEvent[]  // new chronicle lines since the last frame
}
```

Other messages: `init {size, seed, label, bench?}` and `load {data}` → `ready {w, h, seed, label,
tick, height, ground, feature, river, cover}`; `snapshot {id}` → `snapshot {id, data, tick}`
(deflate-compressed, transferred); `progress`, `error`.

### Commands (main → worker)

```ts
type Command =
  | { c: "strokeBegin" } | { c: "strokeEnd" }
  | { c: "brush", power: PowerId, x, y, radius, shape }
  | { c: "spawn", species, x, y, count }
  | { c: "undo" } | { c: "setSpeed", speed } | { c: "setPaused", paused }
  | { c: "newWorld", seed, size }
  | { c: "settlers", people, x, y }            // a settler band (undo removes it)
  | { c: "divine", act, a, b? };               // gift | bless | curse | rumor | marriage | incite | peace
```

### Undo journal

A stroke (`strokeBegin` … `strokeEnd`) collects the **first** previous value of every tile it
touches (`index → {height, ground, feature}`) into packed arrays. `undo` restores them in reverse
and marks them dirty. The journal keeps the last 64 strokes.

## 5. Systems pipeline (per tick, in this order)

1. `commands` — apply queued player commands.
2. `hydrology` — priority-flood drainage + flow accumulation → rivers/lakes. Runs
   `HYDRO_DEBOUNCE_TICKS` (20) after the last height-changing edit, and once a season on worlds
   ≤ 256² (so erosion can re-route rivers). ~13 ms at 256², ~80 ms at 512², ~330 ms at 1024².
3. `seasons` — recompute `cover` for `ceil(h / 30)` rows per tick (whole map every 30 ticks).
   Per-tile hash jitter makes snow lines and autumn colour creep rather than flip.
4. `erosion` — river beds deepen a band of rows per tick (whole map once a season), floored
   just above sea level; dirty only when the change is visible.
5. `ecology` — plant growth/spread, fire spread (M3).
6. `agents` — needs, decisions, movement for creatures and people (M3–M4).
7. `civilization` — peoples & cities (`src/sim/civ/`, see §12): cities, economy, trade
   routes and roads, relations, wars and raids, folk agents.
8. `society` — politics, religion, tech, diplomacy, war (M5).
9. `divine` — faith income, domain auras, rival god AI (M6).
10. `events` — chronicle log, discovery unlocks (M7).

Worldgen order: heights → climate → classify → thermal erosion (3 passes) → hydrology → carve
river channels → re-classify → hydrology again → wetter river valleys → classify → features →
initial seasonal cover.

Expensive systems are **amortized**: each tick processes a slice of the map (`rowsPerTick`), so
cost per tick stays flat as the world grows. Offscreen regions can be stepped at lower frequency
(LOD) because the renderer reports its viewport to the worker.

## 6. Rendering

* **World texture**: each tile is `TILE_PX = 4` texture pixels. The map is split into `32×32`-tile
  chunks, each an offscreen canvas (`128×128` px) painted from palette with per-tile hashed
  variation, hill-shading from the height gradient, water depth gradient and shore foam. A chunk is
  repainted only when a diff touches it (dirty-rect) — plus its neighbours' borders for shading.
* **Camera**: `x, y` in texture pixels, `zoom` in screen-px per texture-px. Visible chunks are
  `drawImage`d with smoothing off. Zoom is anchored on the cursor / pinch midpoint.
* **Sprites**: 8×8 pixel art defined as strings in `src/render/sprites.ts` and baked once into an
  atlas canvas. Entities are interpolated between ticks. Far zoom LOD draws 1-pixel dots.
* **Animated water**: per chunk, two RGBA effect frames (shore foam, open-water glints, river
  shimmer, bubbling lava) are built lazily into an LRU cache (96 chunks) and swapped every 420 ms
  — one draw per chunk, only when zoomed in (≥ 1.5). Chunks record which effects they need.
* **Clouds**: baked pixel clouds with shadows, drifting with *simulation* time (they stop when
  paused), fading out when zoomed close.
* **Day/night**: 3240-tick days (108 s at ×1, 2.7 years, so every season sees day and night). A translucent wash (warm at dusk, deep blue at night) is drawn
  over the world, then additive glows (lava, Emberfox tails). Night depth shrinks at high game
  speed so fast-forward doesn't strobe; toggles in the menu; off by default for reduced motion.
* **Overlays** (later): heatmaps, territory borders, weather.
* A future WebGL path can replace the chunk compositor without touching the sim.

## 7. UI

* Pixel-styled DOM panels (CSS `image-rendering: pixelated`, hard drop shadows, 2-px borders),
  system monospace font, bitmap pixel font for the logo (rendered to canvas from `font5x7.ts`).
* **Bottom toolbar**: 6 tabs — Terrain, Peoples, Creatures, Nature, Destruction, Misc. Powers are
  data (`src/content/powers.ts`) with `tab`, `icon`, `kind`, `unlock` and `milestone`. Unbuilt
  powers render as "coming soon"; undiscovered creatures render as silhouettes ("Witness this
  creature in a world first!").
* **Left column**: Undo, Pause, Speed (×1/×2/×5/×10/×25), Inspect, Stats, and (later) Diplomacy,
  Wars, Bonds, Plague, Atlas, Codex.
* **Brush bar**: size (1–24) and shape (circle/square/spray).
* **Loading screen**: animated pixel planet on a starfield, rotating status lines and quotes
  (`src/content/flavor.ts`, 100+ of each kind combined), real progress from world generation.
* **Welcome modal**: logo, tagline, tips, NEWS / SAVES / CLOSE, a floating "wish upon a star"
  comet (feedback/thanks, the original-game equivalent of a rating prompt).

## 8. Persistence

* `src/save/snapshot.ts`: `"AEON" | u32 version | u32 headerLen | header JSON | sections`.
  The header holds seed, label, size, tick, entity counters, RNG states and system scheduling
  state; sections are the raw little-endian bytes of `height, moisture, temp, ground, feature,
  river, cover` and the entity pool arrays (up to `hi`, plus the free list so future spawn slots
  match). Derived layers (`flow`, `riverDist`) are recomputed on load. A restored engine continues
  bit-identically (tested).
* Compression: `CompressionStream("deflate-raw")`, run in the worker.
* `src/save/db.ts`: IndexedDB `aeonfall` with a `meta` store (name, seed, tick, size, thumbnail)
  and a `blobs` store, so the list never loads world data. Autosave slot every 2 min and on
  `visibilitychange → hidden`; the welcome modal offers **Continue**.
* Share string: `AEON1:` + base64url of the compressed snapshot (whitespace ignored), or a
  downloadable `.aeon` file. Sizes: ~730 KB compressed at 256², ~2.6 MB at 512², ~10 MB at 1024².
  A compact `seed + command log` share is a later improvement.

## 9. Content & mods

All gameplay data lives in `src/content/*` as typed JSON-compatible objects (species, traits,
buildings, techs, powers, events). Mod blocks (M8) are JSON documents validated against the same
schemas and hot-loaded into the worker.

## 10. Testing

* **Vitest** unit tests on the engine: RNG determinism, worldgen reproducibility, brushes, undo,
  entity pool, (later) every system.
* **Soak test**: 100k ticks headless with entities and random commands, asserting no exceptions,
  no `NaN` in any float layer, and entity counts within capacity.
* **Playwright** screenshots after every milestone (`npm run shots`).

## 11. Performance budget

| Target | Budget |
| --- | --- |
| Mid-range phone, 5k agents | 60 fps render, ≤ 8 ms sim per tick |
| Mid-range phone, 20k agents | 30 fps |
| Desktop, 20k agents | 60 fps |

Measured numbers are recorded in `docs/PROGRESS.md`.

## 12. Peoples & Cities

Everything lives in `src/sim/civ/` (pure, deterministic, worker-side) plus content in
`src/content/peoples.json`.

**Peoples** (data-driven): `id, key, name, lore, homeland` (ground names), `values` (pride,
curiosity, piety, greed, honor, secrecy, freedom; 0..1), `skills` (8 core skills, ×0.3..2.0),
`extraSkills` (defense, fishing, naval, raiding, alchemy …), `war {style, attack, defense}`,
`traits` (tags such as `logging`, `smelting`, `secretive`), `likes` / `dislikes` (`{tag, weight,
why}` matched against the other people's traits), `weaknesses`, `cityStyle`, `phonemes` (names),
`palette`, `leaders` (archetypes with aggression / generosity / diplomacy). `validatePeoples()`
checks ranges. `staticAttitude(a, b)` turns likes, dislikes, value distance and secrecy into a
named list of parts.

**Cities** are a struct-of-arrays (`MAX_CITIES = 64`): `alive, people, ruler, blended, x, y,
pop, happiness, unrest, army, morale, tier, res[7], prod[7], leader…, flags` (at war, starving,
flooded, blessed, cursed, frozen, coastal, raided). Resources: food, timber, ore, tools, herbs,
mana, goods. Tiers: hamlet < 15 < village < 40 < town < 100 < city; the largest city ≥ 150 is
the capital.

**Founding** (`founding.ts`): `checkSite` rejects water, edges, lava/peaks, big rivers,
mountains (except Stonekin/Ashborn), sites closer than `MIN_CITY_DIST = 40`, non-homeland land
(< 20 % fit) and sites with no water within 4 tiles (Dunewalkers dig wells: rivers within 9).
It scores homeland fit, rivers (×1.6 for Dunewalkers), coast (×1.9 Tidewrights, −20 when
inland), skill-weighted resource nodes, Greenfolk forest, floodplain and winter-cold
penalties. `searchSite` scans a grid deterministically.

**Economy**: each city sums `tileYield` over its radius every 30 ticks: soil × farming × season
(winter 0.15, snow 0.1, floods drown fields except for the Tidewrights, drought spares the
Dunewalkers), fish (stopped by ice), timber (felled, except by the Greenfolk), ore × mining,
herbs, fire-vent mana × magic, homeland foraging and herding. Ore → tools by smithing.
Shortages: hunger → unrest → expansion (settler bands) or raids. Once a season each city looks
for a partner with complementary surpluses; routes are A* paths (land: weighted heuristic, 8k
node budget; sea: 10k), at most one built per tick, laying roads and bridges. A caravan or ship
walks each route and calls `exchange` at each end.

**Relations** (`relations.ts`): for each ordered pair a 9-factor vector — Values (static),
Trade, Borders, Culture, History, Leader, Events, Grievance, Respect. Score = sum, clamped to
±100; pair tier from the mean of both directions with ±3 hysteresis: feud < −60 ≤ rival < −20 ≤
neutral ≤ 20 < friendly ≤ 60 < ally. History, Events and Grievance are memories that decay per
rebuild (0.996 / 0.98 / 0.993). Rows rebuild every 60 ticks, staggered per city. Specific
rules: felling near Greenfolk woods and smelting within 24 tiles add Grievance; Tidewrights
value trade ×1.3, oath-keepers ×1.25, and fair trade builds History; Ashborn value whoever buys
their mana and buyers warm to them; Dunewalkers resent anyone holding the water they lack,
honour generous leaders ×2 and (being proud) respect strength. Allies send food aid, lend 30 %
of their army in defence and trade ×1.5. Rivals/feuds may declare war (chance scales with
leader aggression, needs a strength edge); declaring on a friend brands you an oathbreaker with
every honourable city.

**War** (`war.ts`): resolved every 30 ticks once the army arrives: attack × style (naval ×1.6
by sea, mounted ×1.35 on open ground, ambush in forest, fire boosted by mana and burns woods to
ash) vs defence × tier × style (walls +20 % per tier, archers ×1.6 in forest), losses reduced by
fortifications, morale and supply (distance). Ends by conquest (siege ≥ 1: ruler changes, the
city keeps its people and becomes *blended*, loot), exhaustion (morale < 0.2) or treaty.
Dunewalker raids loot weak cities (strength < 60 % of theirs) but skip generous hosts.

**Folk agents** (`folk.ts`): citizens wander their city, settlers walk to the band's site,
soldiers/raiders march, caravans/ships follow route paths, warships follow sea paths. They are
ordinary entities with `role ≠ 0`, so the creature AI skips them.

**Rendering** (`src/render/citygen.ts`, `cities.ts`): `cityArt(style, tier, variant, dir)` is a
pure pixel generator (layout, silhouettes, landmark, palette per style; tiers 1–5); below zoom
1.35 cities draw as 11×11 outlined icons (castle, anchor, tree, tent, spire). Labels carry the
ruler's banner, tier pips and status badges. Lights at night, forge/vent smoke, relation lines
(green/gray/red, wars dashed). `?styles=1` / `?styles=gray` renders the style sheet.

**UI**: city panel (stats, stores, leader, relations with bars and a two-way factor table,
history, divine actions), Peoples Codex, Chronicle, event feed (click to fly there), relations
overlay toggle, settler powers in the Peoples tab.

**Persistence**: snapshot v2 adds `w.road`, every civ array (`c.*`) and the JSON lists (wars,
raids, routes, bands, history, chronicle). v1 saves still load (no peoples).

## 13. Governments & the Republic of the Dunes

Code: `src/sim/civ/gov.ts` (all states), `src/sim/civ/republic.ts` (the Dunewalker federation),
`src/sim/civ/polsoak.ts` (a stand-alone driver for soaks). Content: `src/content/governments.json`
and `src/content/republic.json`. All names are fictional; no real regimes, flags, symbols or slogans.

**Polities.** Every city is its own state, except that all Dunewalker-ruled cities form one
federal *Republic of the Dunes* (each city is a district). Conquest moves a city into the
victor's state. Politics talks to the city simulation only through the `PolEnv` interface
(population, happiness, food, wealth, war, plague, refugees…), so the same code runs inside the
engine and in the fast stand-alone driver. Each state updates once a season, staggered by id;
the cost is a few microseconds per state.

**Forms of government** (data): tribal council, monarchy, elective monarchy, noble oligarchy,
merchant republic, theocracy, military junta, assembly democracy, representative republic,
constitutional republic (federal), autocracy, one-party state. Each defines how leaders are
chosen, term length and limit, succession (`council | heir | nobles | priests | generals |
deputy | struggle`), who holds power, tax and conscription, law, courts, press, checks and
balances, base legitimacy and faction influence. Each people has weighted starting types
(Dunewalkers: always the constitutional republic).

**State variables.** Legitimacy (0..100) and stability (0..100) are separate and both come
from named parts that the panel shows as a "why" table. Legitimacy: form of government,
prosperity, victories, lost wars, famine, plague, economic crashes, corruption, inequality,
polarization, the ruler's competence, faction support, propaganda (authoritarian), civil
war. Authoritarian states multiply success and failure by 1.6 (fragile legitimacy). Stability:
legitimacy, calm streets, army loyalty, faction grievances, secret police, street militias,
civil war, contested elections. Both move gradually (15 % / 20 % per season toward target).
Eight factions (nobles, merchants, army, clergy, farmers, laborers, scholars, radicals) carry
wealth, loyalty, grievance and influence; policies (tax, military, border, rights, religion,
trade, regulation, welfare, federal) drift toward what the powerful factions want. Corruption
grows with years in power and shrinks with courts and a free press.

**Events.** Shocks (market panics, plague), elections on fixed terms (incumbents can lose),
successions by type (with succession crises), coups (needs a disloyal army in an unstable
state; much rarer under strong courts), revolutions (illegitimate rule + desperate commoners),
civil wars, reforms and constitutional change. Authoritarian states run secret police,
censorship and propaganda, scapegoat other peoples and grow aggressive.

**Democratic backsliding** (never scripted). In a weak democracy (low legitimacy or
stability) with a deep crisis and high polarization a movement may form: a charismatic
outsider, a name drawn from neutral word lists, a symbol, a paramilitary wing and a
scapegoat. Stages: *fringe → rising → in office* (elites miscalculate and invite it in, or it
wins an election) *→ emergency rule* (after an incident; courts and army can refuse)
*→ consolidating* (purges of courts, press, then parties; each can be resisted) *→ one-party
state*. Citizens then comply, resist, inform, flee (refugees to other states) or hide others,
in shares set by the people's values. Counter-forces at every stage: economic recovery,
independent courts, a loyal army, a united opposition (grows with the threat) and the player.
The Instability gauge and the Democratic Backsliding index (courts, press, polarization,
opposition unity, corruption and the movement's progress) warn early; the chronicle warns at 50.

**The Republic of the Dunes.** Separation of powers (Steward of the Dunes, House of Wells,
Senate of Oases, High Court of the Sands), a written constitution (articles + bill of rights +
amendments), districts with governors, 4-year terms, two-term limit, primaries within each
party's wings, an electoral college (winner-take-all per district, a majority wins, else the
House decides) that can differ from the popular vote, midterms, judicial review (rights floor,
religion ceiling, emergencies longer than a year), impeachment (House majority, two-thirds of
the Senate to remove), governors resisting federal overreach, citizens with party
affiliations. Parties are data: the dominant *Republican Party of the Dunes* ("Dunes
Republicans", about 90 % identification; wings: traditionalists, free-traders, populists,
libertarians, religious conservatives), the *Oasis Reform League* (about 10 %) and the small
*Free Wells Party*. Display names can be renamed in Menu → Party names (display only, so saves
stay deterministic). Voter anger at the party in power grows with bad times, corruption,
scandals and fatigue after long rule, so the dominant party sometimes loses; foreign policy
(trade, isolationist, hawkish) follows the winning wing. Backsliding follows exactly the same
rules as for every other democracy.

**Player tools.** City panel → Government section (legitimacy, stability, gauges, movement
watch), the full Government panel (constitution, why tables, factions, policies, parties,
districts, history), Election night, the Politics overlay (state colours, federation ties,
legitimacy rings, pulsing warnings), and six divine actions: inspire reformers, expose
corruption, strengthen courts, tempt a faction, avert crisis, incite revolution.

## 14. Animals

Species are data (`src/content/animals.json`) and get species ids 0–3 and 11–33 (4–10 are folk
and vehicles). `content/animals.ts` turns the data into flat lookup tables the sim reads in hot
loops: `PRED_OF[pred*64+prey]`, `HUNTED`, `IS_PREDATOR`, and `HABITAT_PREF[sp*32+ground]`
(slot 31 is "near a river").

**Behaviour** (`sim/agents.ts`, `Ecology`) runs on the shared `EntityPool`. The `state` field
holds Wander, Idle, Flee, Hunt, Sleep or Away. `tx/ty` holds a livestock anchor, and `home`
holds the leader for followers or the city for livestock. Threat checks run every 6 ticks per
animal, staggered by id, against a grid with 8-tile cells. Followers copy their leader's flee
or hunt target and otherwise steer toward the leader, which keeps groups together. All
randomness comes from the engine's agents stream, so runs are deterministic and saves replay.

**Packing**: flags bits 5–6 hold the variant (a hash of slot and species, about 4 % rare),
bit 7 asleep, bit 8 winter coat, bit 9 away (not drawn or discovered), bit 10 alarmed.

**Rendering**: frames are baked once per (species, variant, frame, winter, facing) into a
canvas cache. Flyers get a ground shadow and are drawn raised. Sleeping animals show a "z"
when zoomed in, and glowing species add a light at night.

## 15. City art

- **Content**: all city art data is in `content/citystyles.json`.
  - Per style: a 16-colour palette with fixed slots, roofs per tier, street style, house
    sizes and specials per tier.
  - Shared tones (water, leaf, autumn, snow, glow, fire, crop, flower, trunk, scorch, bare)
    are the only colours allowed besides the palette, and a test enforces it.
- **Bake** (`render/citygen.ts`): `cityArt(style, tier, variant, dir, {season, wear, lod,
  frame})` is a pure, seeded function.
  - It returns an RGBA sprite (4 px per tile) and a second palm frame where palms exist.
  - It also returns anchors: lights, smoke, flags, boats, crops, palms, laundry, fountains,
    bunting, the avenue, beasts, specials and districts.
  - A kind mask (ground, street, wall, roof, leaf, water, detail) drives the outline,
    snow and ruin passes.
  - `ruinArt(style, tier, variant, burned, overgrown)` draws the ruins.
- **Cache** (`render/cities.ts`): `CityLayer` bakes on demand into an LRU of 160 canvases.
  - The key is style, tier, id mod 3, direction, season and wear bucket (age <25, <70,
    older).
  - LOD: the icon below zoom 0.85, the cluster sprite to 1.35, buildings above that, with
    cross-fades.
- **Live layer** (`render/citylife.ts`): per frame, it draws only the anchored details, the
  festival effects and the dust weather.
  - Lights are added after the night wash.
  - The cosmetic RNG depends only on the tick and the city id, so a replay looks identical.
- **Photo mode** (`ui/photo.ts`): pauses the world and hides the UI; `Game.renderPhoto(2)`
  redraws at 2× into an offscreen-sized canvas.

## 16. Art rules (art & UI fix pass)

- **One pixel grid.** The logical pixel is one texture pixel; a tile is `TILE_PX = 4` of them.
  - At zoom × dpr ≥ 1 the whole world (terrain, cities, citizens, animals, props, lights) is drawn
    into a low-resolution buffer at 1 buffer pixel per logical pixel. It is then blitted at the
    integer scale `k = round(zoom × dpr)`, so no sprite can use finer pixels than the terrain.
  - `Camera.scale` and `Camera.z` snap the zoom to that integer scale. Labels, overlays and the
    cursor are drawn afterwards at full resolution.
  - Whole tiles as pixels were rejected: a citizen would then be one pixel.
- **Scale** (in logical pixels):

  | Thing | Size |
  |---|---|
  | Person | 8 × 10 figure on a 14 × 13 canvas (tool room, outline, shadow; `render/folkart.ts`) |
  | House | 20–27 wide, 15–24 tall (Dunewalker huts from 14 × 11) |
  | Landmark | 28–44 wide (temple, hall, library, forge, capitol) |
  | Lighthouse, Ashborn spire | ≤ 40 / ≤ 42 tall |
  | Small animal | 4–7 px (`render/microart.ts`) |
  | Large animal | 8–12 long, ≤ 9 tall (lower than a house wall) |
  | Tree | 10–18 tall, whole trees drawn across tiles (`paintTrees` in `terrain.ts`) |
  | Street / lot | 4 px / rows every 28 px |

  `tests/artpass.test.ts` checks these sizes.
- **People (8×10).** One world sprite at every sprite zoom, original art, on the low-res buffer
  at integer positions; every person drawn is a real sim entity at its sim position:
  - rows 0–1 hair or the people's headwear (Stonekin and Tidewright caps, Greenfolk straw hat,
    Dunewalker turban, Ashborn hood; an iron helmet on soldiers and raiders), rows 2–4 a face
    with an eye on the front side (Stonekin may wear a beard), rows 5–7 the shirt (lit top row,
    shaded back arm, front hand) and an accent belt, rows 8–9 trousers and boots.
  - 64 looks per people from the entity id (`content/folklook.ts`): 4 skin tones around the
    people's own, 4 hair colours, 4 hair styles or headwear.
  - A tool in the hand (axe, pickaxe, hoe, fishing rod, spear, sword) or a sack on the back.
    Frames: standing, two walk steps, and a stroke (the tool turned a quarter about the hand;
    spears thrust).
  - Folk render flags: bits 5–10 look, 11–13 tool, 14 stroke.
  - A 4-neighbour ink outline and a soft shadow row. Shirts as before: Stonekin yellow,
    Tidewrights blue, Greenfolk chartreuse, Dunewalkers orange, Ashborn crimson (tests keep the
    RGB and CIE ΔE distances).
  - The 8×12 sprite (`render/citizenArt.ts`) is only a portrait: Codex, inspect panel, toolbar.
- **People in town.** Someone whose feet are on a building's footprint has gone indoors and is
  not drawn (`render/townfolk.ts`). Everyone is drawn back to front by feet row.
- **Lives** (`sim/civ/people.ts`, tested in `tests/people.test.ts`). Every person is someone:
  - A name (`personName` from the people's phonemes), an age (birth tick; citizens die of old
    age in their 60s–80s and a younger one takes their place) and two traits (brave, strong,
    quick, lazy, kind, greedy, curious, stubborn, clever, cheerful, timid, tough), all from the
    slot and birth tick.
  - Traits matter: quick walk faster, lazy rest longer, strong carry more and hit harder, tough
    have more health, brave hit more often, curious wander more, timid run when hurt.
  - Jobs: woodcutter (axe, beside a tree), miner (pickaxe, by ore, rock or hills), farmer (hoe,
    on open fields by town), fisher (rod, on a bank), townsfolk, wanderer. A job is picked by
    what the town is short of and what its land offers.
  - A worker's day: rest, walk out to a site, work there swinging the tool (4–18 s), walk home
    with a sack, add 0.8 (strong 1.2) of the good to the town's stores, rest. Nobody sets out at
    night.
  - Wanderers walk 16–38 tiles into the wild, or to the nearest friendly town, rest, and come
    home.
  - Fights: soldiers and raiders look (every 6 ticks) for an enemy within 3.2 tiles: anyone of
    a town at war with theirs, or (raiders) anyone not friendly. They pair off one on one, stand
    1.6 tiles apart east–west, and swing every 12–19 ticks; a hit takes 1–3 health. The loser
    is gone; the winner's kill count goes up (five kills reach the chronicle). A citizen who
    falls costs their town one pop. The abstract war (armies, morale, siege) is unchanged.
  - Per-person state lives in the entity pool (job, carry, foe, hp, born, kills; saved).
- **Inspect and follow.** A tap on a person (no power selected, or the Divine Eye) opens their
  panel: name, people, age, work, what they are doing, traits, health, what they carry, foes
  felled, home, and a Follow button. Following keeps the camera on them (zoomed to at least 3)
  until the player pans. The render buffer carries each entity's slot id (`ENT_STRIDE` 7).
- **Animals and buildings.** A town sprite is one layer, so an animal whose feet (± half its
  width) fall on a building's ground footprint (`CityArt.footprints`: walls plus roof depth)
  is behind the building and not drawn. Render-only: the sim's paths to water and food are
  unchanged.
- **Water.** Walkers step only onto land (`walkable` in `sim/civ/land.ts`: not sea, lava or a
  wide river; ice and bridges are fine). The target tile is checked before every step. Anyone
  found on water is moved to `nearestLand` (only ships sail). `tests/water.test.ts` runs
  15k ticks on 3 seeds plus a flood test.
- **Calm terrain.** Each biome has 3 close tones (mid, light, dark), picked by hill shade, value
  noise and a 4×4 Bayer dither.
  - Coasts are smooth: a sub-tile land weight bilinear in the 4 nearest tile centres, a sand
    rim, a 1-px foam line and a shallow band.
  - Features (rocks, flowers) are drawn only on uniform tiles.
- **Town plan** (`Town` in `render/citygen.ts`), shared by all styles:
  - East–west streets (4 px) every `rowH` = 28 px, clipped to the town's rounded-square
    footprint, plus a north–south avenue. The tier radius is 32–56 px (scaled ×1.4 with the
    8×10 people).
  - A paved plaza just north of the main street.
  - Lots in the band above each street. A building fronts its street and stays inside its lot,
    with a gap of at least 2 px to its neighbours (gardens, trees or palms in the gaps).
  - Landmarks reserve their span, plus the band above when they are tall.
  - Districts come from the position: market by the plaza, docks toward the water, temple north
    of the plaza, craft to the east, residential elsewhere.
  - `cityPlan()` exposes the footprints, and a test checks that no two buildings overlap at any
    tier or variant.
- **Palette.** Each people has 16 colours plus the shared tones. The outline (slot 0) is a
  mid-dark tint of the style's walls, never near-black. Each surface has 3 tones, lit from the
  top-left.
- **Lights.** Lights are additive pixel halos (`render/halo.ts`): the lit pixel and its 4
  neighbours, plus diagonals and a second ring for lamps and fires. They are drawn only once
  darkness > 0.15, so only at dusk and night.
  - Windows are single sparkles.
  - There are no circles: the far-zoom city glow is a few window sparkles.
- **Spacing.** Cities and seasonal Dunewalker camps keep `MIN_CITY_DIST` (40 tiles) on the
  512×512 default world, so each town has room for its fields and wild land between it and the
  next. Borders rub at both radii + 10. Settler and expansion searches scale with
  `SITE_SCALE = MIN_CITY_DIST / 16`; trade, raid and war reach scale with `DIST_SCALE = 1.6`.
  A caravan's haul and the goodwill it leaves scale with the road length (`path / 24`, 1–6),
  so far partners are not starved of trade by rarer trips.
- **Ashborn houses** are towers: a flat basalt roof band, a straight 5-px shaft with a glowing
  slit, a small 3-row cap, a needle and an ember (within the 16-px house height). Ashborn
  landmarks keep their spires.
- **Chunk repaints.** Diffs that change nothing are skipped, and only tree tiles mark the wider
  area a whole tree covers. Cover-only (seasonal) changes repaint one chunk per ~60 ms in frames
  with no other repaint, so 60 fps holds.
- **UI.**
  - The event feed is a one-line ticker (latest event, unread badge) above the toolbar. It opens a
    slide-up panel of the last 30 events (click an event to fly there; "Chronicle" opens the
    full log).
  - Ticker, panel, toasts and the left column use `--toolbar-h` (measured with a
    ResizeObserver), so they never cover the toolbar or each other.
  - Toasts are compact and wrap, with at most 3 visible; older ones dim, then fade.
  - The HUD clock wraps instead of clipping.

## 17. The Outer Rim (rim nation; internal key `gloamkin`)

`src/sim/civ/gloam.ts` holds their rules. Founding: `checkSite` rejects Gloamkin sites
closer than `RIM_MIN` (0.58 of the half-width) to the world centre, and adds a rim bonus.

They never start fights:
- `maybeWar` and `tryRaid` return early for a Gloamkin ruler.
- `answerStrike` declares war back on any raider.

Turrets:
- Turrets stand on a ring (`ringR(tier)`, `turretXY`); the sim and the renderer share them.
- Every 10 ticks, and only while a Gloamkin town is at war or being raided, each town fires
  up to 1 + tier shots at hostile soldiers and raiders within reach.
- A shot takes 7 hp. Each shot goes into `civ.shots`, and the engine drains it into a
  `Fx.Bolt` effect (FX_STRIDE is now 8, with the bolt's source).
- Sieges against them lose `turretSiegeLoss` extra each round, and raids face 1.8× defence.

Seasonal (`gloamSeason`):
- Unrest is capped at 0.2.
- Castaways come in from the two most miserable towns.
- Refugees weight Gloamkin gates at 0.4× distance.
- The town holds 2.5× max population.
- 40% of new citizens are of other peoples.
- Chronicle lines cover the tyrant cult.

Render:
- `layoutGloamkin` (citygen): the curtain wall, watchtowers, the Eye Spire and the castaway camps.
- `drawTurrets` (cities.ts).
- A shadow veil over their territory (territory.ts).

## 18. Births, rankings and navigation

- **Births** (`Civ.births`, every `CITY_PERIOD`): the world gets `BIRTHS_PER_WINDOW` (75)
  people per `BIRTH_WINDOW` (5400 ticks = 3 min at ×1). They are shared among cities by
  `birthW`, set in `updateCity` as room × safety × (√pop + 2) × food factor (× herbs,
  ÷ 2 without timber). A starving town or one with no food surplus gets none.
- **Rankings** (`Civ.rank`, every `RANK_PERIOD` = 300 ticks): countries are keyed like
  territory.ts (1000 + polity id, or the city id). Score = 100 × mean(GDP / best GDP,
  pop / best pop, army / best army). `rankBonus` runs every `BIRTH_WINDOW` and adds
  `RANK_BONUS` (15, 10, 9) births to the top three, spread by room.
- **Navigation** (`folk.ts` `steer`): per-entity `navBest` (closest distance so far),
  `navStuck` (ticks without progress), and a detour waypoint (`navDx/navDy/navOn`). After
  `STUCK_TICKS` (30) without progress, `detour()` runs a BFS over walkable tiles in an
  81 × 81 window and returns the furthest of the next 12 path tiles reachable in a straight
  line. Waypoints chain until `clearLine` to the target is dry. If no reachable tile is more
  than 3 tiles closer, a citizen on an errand gives up (rest, or deliver if carrying).
  `navIdle` is a 3 s backstop. All nav arrays are saved with the civ.
- **Town growth** (`townFill`): within a tier, the share of ordinary lots built rises
  0.7 → 1 with population. Unbuilt lots are building sites. A lot hash, not the layout RNG,
  decides which lots wait, so the layout is identical at every stage.
- **Civic buildings** (`CIVIC_KINDS`, `placeCivic`): up to three per town (tier − 1, one
  fewer for Dunewalkers), drawn from 12 kinds and seeded by the city. Each is 20–44 px in
  its larger dimension, like the other landmarks.

## 19. Armed forces and military bases

- **Clocks.** Weather has its own clock, `SEASON_TICKS` = 3000 and `CLIMATE_TICKS` = 12000, read
  through `seasonOf(tick)`. The history year (`TICKS_PER_YEAR` 1200) still drives dates and
  harvests.
- **Branches** (`military.ts`). Each city has per-city `tech`, `era`, `navy`, `air` and
  `armor` (Float32/Uint8, saved).
  - `growForces` moves each branch toward a target set by population, era and the people's
    skills: 3% a city period, 1.5% at war.
  - `updateEras` runs from `rank()` and logs era changes.
  - War uses `forceAttack` and `forceDefense`, scaled by `eraMul` = 1 + 0.35 × era.
    `takeLosses` splits losses across soldiers and branches.
- **Units.** Species `WARSHIP_SPECIES`, `WARPLANE_SPECIES` and `WARMACHINE_SPECIES` have role 7
  (`Role.Force`). `muster` runs every 150 ticks and spawns or retires units to match branch
  strength: 1 unit per 2–2.5 strength, capped per kind per city, `MAX_FORCES` 160 in the
  world.
- **Entity field use for units:**

  | Field | Meaning |
  |---|---|
  | `carry` | era |
  | `energy` | muzzle flash |
  | `job` | plane ammo, or patrol counter |
  | `foe` | target city |
  | `born` | base slot |
  | `kills` | altitude 0–3 |
  | `tx`, `ty` | waypoint |
  | `state` | `St`: Patrol, Sortie, Home, Parked, Taxi, Takeoff, Approach, Landing |
- **Pack flags (role 7):**

  | Bits | Meaning |
  |---|---|
  | 5–8 | heading (16 points) |
  | 9–10 | era |
  | 11 | firing |
  | 12–21 | home city |
  | 22–23 | altitude |
- **Bases** (`bases.ts`, pure geometry shared with the renderer). Each city stores
  `airBase`, `armyBase` and `navyBase` as anchor tiles (−1 when none). `baseDir` bit 0 is the
  runway axis; bits 1–2 are the pier direction (E, S, W, N).
  - Layouts are in local tiles: u runs along the base, v across it.
    - Airfield: runway v 0–3, apron v 3–6, stands at u = 2.6 + 3.8s.
    - Fort: motor-pool bays at u = 2.4 + 3.6s.
    - Naval base: quay at u −4..0, pier out to u 9, moorings alternating sides of the pier.
  - `landSite` and `navySite` search rings of 17–36 tiles. A land base must be dry, not too
    steep and not on a river. It must stay `townReach` from every town (18 tiles; Outer Rim
    `ringR(5)` + 5) and must not overlap another base.
  - A naval base needs land under most of its quay, water along the pier and moorings, and
    open sea at the pier head.
  - Towns founded or moved later keep `BASE_CLEAR` (18) from bases (`clearOf`). Bases are
    re-cleared of trees whenever `buildBases` runs.
- **Rendering.**
  - `render/bases.ts` paints each base on the world pixel grid (4 px a tile), turned into
    place with an affine transform, before the towns.
  - `render/warart.ts` and `render/warunits.ts` bake unit sprites from 3D models
    (`WAR_SCALE` 3 px a unit, 2×2 supersampling). They are drawn at `UNIT_PX` 0.9 world px a
    unit in a full-resolution overlay. The day/night tint is reapplied there with
    `source-atop`.
  - Aircraft lift and shadow offset scale with packed altitude.

## 20. Decisive wars, great powers and the two new peoples

- **Wars** (`sim/civ/war.ts`).
  - `stepWars` always ends in `decide(winner, loser)`:
    - siege ≥ 1, or the defender's morale < 0.2 (and not above the attacker's): the attacker
      wins;
    - the attacker's morale < 0.2: the defender wins;
    - after two years, the side with the larger (army + forces) × morale wins. The
      defender's side also counts its defence multiplier, the attacker's its siege progress.
  - `decide` razes the losing town (`destroyCity`, a burned ruin) and gives the winner 60% of
    its stores and 15% of its people. It `annex`es every other town of the losing polity:
    ruler change, `politics.onConquest`, forces halved, new leader. The polity is then empty
    and drops out.
  - `maybeWar` (relations.ts) needs the attacker at 1.3× strength (1× in a feud), 25 or more
    people, and both towns three or more years old.
  - The `treaty` ending is kept only for the player's Peace and Marriage powers.
- **Great powers** (`Civ.doctrine`, run inside `rank()`).
  - The score d = 0.3·prosperity + 0.2·order + 0.2·era/3 + 0.2·size + 0.1·peace.
    - prosperity: GDP per person over 1.5× the world mean, clamped to 0–1;
    - size: the larger of towns/4 and population/240.
  - g = clamp((d − 0.62) / 0.25), only from era 1 on, and only for two or more towns or 100
    or more people. `civ.power` eases halfway to g at each ranking. A country is a great power
    at ≥ 0.5.
  - `growForces` scales the navy and air targets by 1 + 2.5·power.
  - `wanted` raises the visible caps by GREAT {ship 10, plane 9, tank 3} × power.
  - `standOf` gives stands only to the first STANDS {4, 4, 3}. Later units roll out of
    stand 0 and live on patrol: planes circle the capital, ships patrol off the naval base.
- **Peoples 6 and 7** (data-driven through `extraSkills`).
  - `fertility` multiplies the birth weight. `wealth` scales GDP (wealth^1.6), grain imports
    (0.6·(wealth−1) of need), hired soldiers (1 + 0.5·(wealth−1)) and defence
    (1 + 0.6·(wealth−1)). `content` adds (content − 1)·0.4 happiness.
  - Mirefolk: fertility 1.6, settlement 1.4, wealth 0.3, content 1.35.
  - Gildborn: wealth 2, fertility 0.7, settlement 0.8.
  - City styles `mirefolk` (`layoutMirefolk`, `reeds`) and `gildborn` (`layoutGildborn`; civic
    buildings are domed and colonnaded).
  - Folk species are in `LATER_FOLK` after `FORCE_UNITS`.

## 21. One nation per people, losing towns, and three more peoples

- **One nation per people** (`Politics.nationOf`, `Politics.unite` in `sim/civ/gov.ts`).
  - Every town of a people belongs to that people's single nation. `onFound` joins it, and
    `unite()` runs each season and after a load, so stray states are folded back in.
  - The name is the people's: "Greenfolk", "Outer Rim", "Dunewalkers" (`stateName`). The
    form of government is shown beside it (`typeName`, the leader's title), not in the name.
  - Towns of one nation never war on each other (`sameNation`). They march to each other's
    aid within 90 tiles, sending 0.4 of their army.
- **Losing a war** (`decide` in `war.ts`).
  - The fought-over town is razed and looted; the losing nation keeps its other towns, with
    −0.2 morale. It is destroyed only when its last town falls.
  - A nation down to one town fights only one war at a time (`maybeWar`).
- **Alliances** come from long friendships. While two towns are Friendly and at peace, "Past
  wars & aid" grows by 0.2 per relations update and decays by 0.996. Conquest no longer
  makes mixed-culture towns, so this is now where alliances come from.
- **Peoples 8–10.**
  - Lumenari, the scholars and inventors. They have `research` 2, which multiplies tech growth
    in `growForces` (Ashborn 1.6 and Dunewalkers 0.6 use the same key), and `industry` 1.6.
    War style "engines": attack × (1 + 0.2·era). City style `lumenari` (`layoutLumenari`) is
    a grid town with a brass lens tower and its light.
  - Saltreavers, the sea raiders. They have `raiding` 2, `naval` 2 and `fishing` 1.6, on
    coasts, islands and shores. `seafaring(people)` (naval style) gives them what the
    Tidewrights have: sea routes, flood-tolerant sites and naval war. City style `saltreavers`
    (`layoutSaltreavers`) is a harbour with a stake palisade on the landward side.
  - Cloudsworn, the sky-temple monks. They have `ward` 2, `coldSurvival` 1.8, `healing` 1.5
    and `content` 1.15, and live on mountains, hills and snow. War style "ward":
    - they never declare war;
    - defence × (1 + 0.08·tier + 0.15·(ward − 1));
    - `wardGuard` (0.3·pop·ward) defends with the soldiers and counts in `strength`, so
      would-be attackers are deterred.
    City style `cloudsworn` (`layoutCloudsworn`) has a tiered pagoda with a golden finial,
    plus prayer flags.

## 22. Smoothness: repaint, draw and movement rules

- **Partial terrain repaints** (`Renderer.applyDiff`, `paintTiles`).
  - A changed tile marks only the tiles whose picture can change: `TerrainPainter.touched`.
    That is 3×3 for ground, cover, roads and features (biome edges blend from neighbours),
    2 tiles for height and rivers (shading and bridges), and 3 aside, 4 up, 2 down for trees.
  - A chunk keeps a deduped list of those tiles and repaints just their bounding box.
    Over 420 tiles it falls back to a whole-chunk repaint.
  - Whole-chunk repaints run a few rows a frame (`paintRows`, about a 4 ms budget). A chunk
    never painted is still painted at once.
  - `tests/repaint.test.ts` checks partial against full repaints after random edits.
- **Water cache.** `waterClass` keeps an `Int8Array` per tile, cleared 3×3 by `invalidate`.
- **GPU world layer** (`Renderer.worldLayer`, `#world-layer`).
  - In close zoom the world is drawn into a canvas at one pixel per world pixel. A CSS
    transform (translate, then scale k/dpr, `image-rendering: pixelated`) lets the
    compositor do the ×k upscale.
  - The main canvas is cleared to transparent and carries units, lines, labels and the
    cursor.
  - Far zoom and `renderPhoto` (`single = true`) keep the one-canvas path, so photos hold
    the whole picture.
- **Units.**
  - `WarUnits` draws to the main canvas directly, with no off-screen force canvas.
  - `fitted()` caches each sprite and shadow at its on-screen size and night tint (alpha
    quantised to 1/32). Frames copy it 1:1; at most 48 re-fits a frame, and the old picture
    is stretched meanwhile.
  - New headings are baked in `bake.worker.ts`, at most 24 in flight. Meanwhile the
    nearest baked heading is shown.
- **Movement anti-jitter.**
  - `stepToward` tries each sidestep pair and prefers the side nearer the last heading.
    It never takes a sidestep that doubles back; the walker waits instead.
  - Non-citizens with no way closer get `NAV_HOLD`. Soldiers and raiders then mill within
    2 tiles.
  - `spreadOut` and `military.nudge` drop the push component against a walker's heading.
  - Animals slide around obstacles (`BOUNCE_TURNS`) or pause. A fleeing animal keeps its
    line unless the new threat is ahead.
  - In fights, units step to the free side of a foe, or strike from where they stand.

## 23. Nation wars and the royal court

- **Sides** (`sim/civ/war.ts`).
  - A `War` has sides `pa`/`pb`: polity ids, or -1 for a free town, which is then named by
    `ca`/`cb`. `sideOf(civ, w, c)` gives 1, 2 or 0.
  - `warOf(civ, c)` finds the war a town's nation is in. A nation is in at most one:
    `declareWar` refuses otherwise, and `maybeWar` never starts one.
  - `a`/`b` are the front: the attackers' staging town and the town under attack. `fx`/`fy`
    is the battlefield. `pickFront` picks the nearest pair of opposing towns and a passable
    point on rings around the target (radius `TOWN_R + 2..10`, a few angles off the line
    between them).
- **Muster.** Each round, every town on both sides tops its soldiers up to
  `min(FIELD_MAX = 14, 3 + 1.2·army)`; a town with army under 0.5 sends none. A seafaring
  attacker's staging town sends troop ships instead.
- **A round** (once a second).
  - Attack is the sum over side A of `(army·attackMul + forces)·supply`, where supply falls
    with distance (0.5–1.1).
  - Defence is the target in full, plus the other B towns at `supply·0.8`, plus outside
    allies and temple wards.
  - Each side's will (`ma`/`mb`) falls with its losses (at most 0.009 a round). The siege
    rises by at most 0.012 a round.
  - When the siege is complete, a will breaks or 4 years pass, `decide` runs. A fallen
    town is destroyed (`fallTown`). If the loser still has towns and the will to fight, the
    front moves to their next town; otherwise the war ends.
- **Shown** through `WarView` (both side lists, deaths, towns lost) to `ui/wars.ts` (banner
  and tracker) and `CityRenderer.drawWars` (march lines, siege ring, battle marker).
- **Court** (`sim/civ/court.ts`).
  - Rulers and guards are ordinary citizens with `Job.Ruler` and `Job.Guard`, so saves need
    no new fields. `tendCourts` runs every 150 ticks: one ruler and 2 guards in each capital,
    and courtiers anywhere else become townsfolk.
  - They are left out of `civ.citizens`.
  - `stepRuler`: in peace, a slow stroll near the centre. At war, the town edge toward the
    front, state `ST_RALLY`.
  - `stepGuard`: a step behind the ruler, on one side.
- **Render flags.** Bit 18 marks the ruler, bit 19 a guard and bit 20 a ruler rallying.
  `folkCanvas` caches by court kind. The art is in `render/folkart.ts`: `REGALIA` per
  people, the ruler's body cells, and the guard's plume and tabard.
- **Battle** (`sim/civ/battle.ts`).
  - `rosters` lists each war's soldiers on foot by side, once a tick.
  - `stepSoldierAtWar` retargets every 8 ticks. Attackers go for the nearest enemy on their
    own land area, within 45 tiles. Defenders only take on enemies within `HOLD_R = 6` of
    the field. With no one to fight, attackers storm the besieged town and defenders hold
    the field. A soldier on other land with no way closer goes home.
  - `strikePoint` is where a side's planes and guns aim: the enemy soldier nearest the
    front, else a town. `strike` kills enemy soldiers within r with chance p (at most 1 per
    blast) and counts them in `deadA`/`deadB`. Planes hit at radius 1.8 with p 0.3; tanks
    and warships at 1.6 with p 0.35.
  - `landLabels` labels connected walkable land (4-neighbour flood fill), cached 600 ticks.
  - `seaLane(w, c)` is the water path from c's harbor (or its nearest shore within 60
    tiles) to the shore nearest the field, cached per war, town and front.
  - A troop ship is a Soldier with `SHIP_SPECIES`: `tx` holds the war id, `ty` the front
    town at launch, `carry` its cargo (up to `TROOPS_PER_SHIP = 8`) and `timer` its step on
    the lane. On arrival it lands the soldiers (`spawnTroops(..., from)`) and sails back.

## 24. Town buildings and bigger towns

- Towns raise buildings from a list of 28 (`sim/civ/buildings.ts`): one project at a time, paid up front in timber (or goods at 2:1), built over 0.5–3 years, slowed by war. The choice is deterministic (no RNG): the cheapest suitable building first, favoured by the people's skills.
- Room per tier: 2, 5, 9, 14, 19, 24, 28 (hamlet → metropolis).
- Effects are small and stack: food, production, goods, research, army size, flat war strength, happiness, birth share, storage.
- Population cap ×3 (1,260 base). Tiers 6 (Great City, 450+) and 7 (Metropolis, 850+) keep the capital's look on wider footprints (TOWN_R 16/18, TIER_R 64/72).

## 25. The Vorsk

- People id 11, style `vorsk`. Homeland: Snow, Tundra, Taiga. Extra skills: coldSurvival 2, air 2 (airT ×2, airships from tier 2 in era 0), build 1.4, fortress 1.8 (defenseMul × (1 + 0.5·(fortress−1))).
- Site score: `(0.45 − temp)·60 + northness·10`; happiness: `−0.15·snow + 0.5·max(0, temp − 0.55)`.
- Government: always `oneparty`, "Chairman of the Iron Council". Rulers are named `<heir> Zarovin`, rise at 21–28 and yield at 30; legitimacy part "Zarovin bloodline" +20.
- War motive (`vorskMotive`): a threat (a town within 55 tiles, its strength > 0.6× theirs, army > 8, and they hold ≥ 0.7×) or crowding (pop ≥ 70 and ≥ 1.2× stronger). Otherwise they never declare war.
- Cruelty (`cruelToPrisoners`, `fallTown`): −15% pop to the camps, unrest +0.2, a `cruelty` chronicle line, −10 Events opinion in every other town; `civ.prisoners` counts them.


## 26. National jets

Every people flies its own jet fighter once its nation reaches the Modern Age (era 3). Older aircraft, warships and war machines stay shared. Each design has its own outline, paint and insignia, and carries the country colour in the insignia (`render/warart.ts`, `jetModel`, `JET_NAMES`).

| People | Jet | Look |
| --- | --- | --- |
| Stonekin | Anvil | Stubby armoured body, thick straight wings with tip tanks, twin engine pods, diamond insignia |
| Tidewrights | Gull | Cranked gull wings on floats, white with navy stripes, T-tail, dorsal engine, ring insignia |
| Greenfolk | Leafwing | Tailless leaf-shaped wing with veins, forest green, leaf insignia |
| Dunewalkers | Sirocco | Long slender swept wings, drop tanks, sand with brown stripes, sun insignia |
| Ashborn | Ember | Forward-swept wings and canards, black with flames, twin exhausts, flame insignia |
| Outer Rim | Nightblade | Sawtooth flying wing, almost black, buried engines, no fins |
| Mirefolk | Heron | Long glider wings, needle body, V-tail, engines slung under the wings |
| Gildborn | Sovereign | Cream ogival delta, gold leading edges and canards |
| Lumenari | Prism | Pearl crescent wing, glowing cyan strips, twin canted fins, three engines |
| Saltreavers | Cutlass | Dogtooth wings, very long red-tipped nose, charcoal with red slashes, crossed-blades insignia |
| Cloudsworn | Lotus | Twin booms, wide pale wings, petal canards, pusher engine |
| Vorsk | Red Air | The biggest jet (1.25× the others): a near-black double delta in splinter camouflage, canards, a nose painted with bear jaws, a blood-red canopy, red claw marks across the wings, intakes that glow red like eyes, four missiles, canted twin fins, two glowing exhausts, snowflake insignia |

- The renderer (`render/warunits.ts`) reads the people of each unit's home town from the city view. The art cache, the model cache and the bake worker key on that people for jets only.
- The rankings tooltip names a Modern-Age nation's jet ("flying Red Air jets").
- The sprite is sized from the model's own extent (reach 8–12).

### The Red Air (fear of the Vorsk air force)

- `redAirFear(civ, vorsk, enemy)` (`sim/civ/war.ts`) is 0–0.6. It is the Vorsk nation's air force against the other side's air force (`ra / (ra + ea + 8)`), times 0.8 + 0.1 × era. It is 0 with no Vorsk air force and between two Vorsk towns.
- **Deterrence** (`maybeWar`): to attack the Vorsk, a nation needs 2.5 × fear more edge in strength than usual, and even then it holds back with chance 1.5 × fear (at most 90%).
- **Dread** (`announceRedAir`): once per war, when the fear is at least 0.15, the chronicle says "The Red Air rises over …". The enemy towns lose 0.15 × fear morale.
- **Morale**: every battle round, the Vorsk's enemy loses another 0.004 × fear war will on top of the normal drain, whether the Vorsk attack or defend.
- **Exhaust** (`UnitModel.exhaust`, `WarLayer.exhaustTrail`): in flight the Red Air drags a long exhaust from each engine. It starts as hot orange puffs at the nozzle and cools to dark grey smoke that swells, wavers and fades over about 42 model units. The puffs stream backwards over time. On top of the trail are a long roaring afterburner (white, yellow, orange, red) and a few sparks. The trail is drawn under the plane, and the unit's paint reach grows to cover it.
- **From the start** (`modelEra`, `sim/civ/military.ts`): Vorsk warplanes are always built as the Red Air (unit era 3), from their very first air force. They never fly balloons or airships. That era also sets how planes fly (jet speed, turn rate and 6 shots). Their ships and tanks still follow the nation's era. The war strength of the air force still comes from the nation's era (`eraMul`).

### Vorsk fortress towns (scarier, stronger)

- **Palette**: near-black outlines, dark iron-grey concrete walls (#2a2e36 / #454c56 / #666e7a), deeper blood-red roofs and banners, and dimmer amber windows.
- **Curtain wall** (`layoutVorsk`): an eight-sided wall, seven pixels deep, with iron spikes along the top and a blood-red band. There is a guard tower halfway along every side except the gate's.
- **Bastions**: big towers at all eight corners, each with a sloped footing, a spiked parapet, red-lit arrow slits, a long red banner with a pale bar and a red warning lamp. They are 13 + 3 × tier tall on the north side and lower on the south side, so the town behind them shows.
- **Gatehouse**: two towers with banners and searchlights, and a half-raised iron portcullis.
- **War works**: two smokestacks behind the north wall, with red bands and smoke.
- **Barbed wire**: a ring of iron posts and barbs around the whole fort, with a gap for the road.
- Vorsk towns get a wider canvas margin (44 px a side, 56 px on top) to fit all of this.

### Vorsk kremlins (a Russian look, all original)

- **Tent roofs** (`tentRoof`): every tower wears a tall dark-green pointed tent roof with gilt ribs and a gold spike. The south towers get smaller ones so the town behind them shows.
- **Swallowtail merlons**: forked teeth along the curtain wall in place of the iron spikes.
- **Onion domes** (`onionDome`): the Council Hall carries a great gold dome with a gold spire and red lamp, plus blue, green and red domes. Some are striped with white. Big halls get four side domes.
- **Chapels** (`vorskChapel`): white-walled chapels with a red roof band and one onion dome, set in gaps along the rows (45% of gaps of 8+ px).
- **Gate clock**: a white clock face over the gate.
- Every colour still comes from the Vorsk 16 plus the shared tones (gold from crop and glow, blues from water, greens from leaf). No real flags or emblems are used.

### Iron Capital (tier 8, the Vorsk only)

- The Vorsk max population is ×2 (`VORSK_POP_MUL`), so about 2,650.
- Past 1,500 people (`IRON_CAPITAL_POP`), a Vorsk metropolis becomes an **Iron Capital**: tier 8, TIER_R 84 and TOWN_R 21, a bigger fortress with more rows. Other peoples still stop at Metropolis (tier 7).
- All tier clamps now go to 8.

### Vorsk growth (grander and stronger with every size)

- `vorskGrowth(tier) = 1 + 0.1 × (tier − 4)` from tier 5 (1.4 at an Iron Capital). It multiplies Vorsk town defence (`defenseMul`) and the Red Air budget (`growForces`).
- The art grows with size (`Gen.size`): side domes on the hall from size 6, the stepped **Iron Tower** over the hall from size 7 (taller at 8), more smokestacks, and at size 8 an outer wall ring with 16 towers.

### Soviet-style pride (original symbols only)

- A heroes' square: the ruler's statue in a long coat and fur hat with a raised arm, on a stepped plinth with a gold plaque, and an eternal flame either side. It stands at the south edge of the plaza, facing down the avenue, with the market stalls split into two rows around it.
- A red slogan banner across the hall front, snowflake emblems on the hall and bastion banners, and slim red pennant poles at every crossing on the avenue.
- **The Day of the Iron North** (`dayOfTheIronNorth`): once a year, every Vorsk-ruled town of size 5 or more holds a parade. It logs a "parade" event to the ticker and gives every Vorsk town of that polity +0.1 happiness and +0.1 morale.
- There are no real-world flags, stars or hammer and sickle. The emblem is the Vorsk snowflake.

### The Vorsk state's name

- The Vorsk state is called the **People's Liberation Army of the North** (`VORSK_STATE`). It is the only nation not named after its people; the people are still the Vorsk.
- The rankings panel shortens it to "PLA of the North".

### Vorsk town names

- The first Vorsk towns are always **Krovavsk**, **Kostigrad** and **Krovograd**, in that order. They come from `phonemes.named`, which reserves name seeds 0, 1 and 2 (see `freshNameSeed`).
- If a named town is lost, the next new Vorsk town takes its name.
- Later towns use the generator, which now also has the starts "Krov" and "Kost".

### Vorsk border colour

- The Vorsk country's border and territory tint are always deep red (`VORSK_RED` #d0141c in render/territory.ts). The same colour is used for its rankings chip, war chips and military units.
- No other country draws the plain red (#e84a4a) from the shared list, so the Vorsk red stays distinct. The Outer Rim keeps its own brighter red.

### Walkers going indoors (placed people no longer vanish)

- Problem: a town only shows some of its people walking about. When it showed more than its cap (`walkerCap`), or a walker reached old age, the walker was removed where it stood. A band placed next to a full town, or a band whose new town started over the cap, looked as if its members died right away. Their headcount (pop) was never lost.
- `walkerCap(civ, c)` now shows everyone in a small town, up to 6. Bigger towns show about one in five, up to 4 + 3 per tier.
- A walker over the cap, or at old age, now goes to `ST_INDOORS`: it walks to a door in the inner town and leaves the map there, after at most 600 ticks. Walkers on their way indoors don't count toward the cap.

### People die only in war

- Population falls only in war: battles (`stepWars`), fights (`stepFight`), conquest and the Vorsk prison camps. God powers the player casts (fire, meteors, plague and so on) still kill.
- Starvation no longer kills. It stops growth and raises unrest.
- A plague from politics brings sickness and grief (happiness −, unrest +) and no deaths.
- Would-be refugees stay home, bitter (unrest +).
- The Outer Rim's castaways still arrive at the Rim, but the towns they drift from don't shrink.
- Walkers no longer retire of old age.
- Settlers leaving (−8) found a town of members × 2 + 4 for the same nation, so the nation gains.
- The folded nations panel now shows **population**, labelled "People". It used to show GDP with no label, and GDP swings hard with the seasons (Vorsk output can drop 40% in winter), so it looked like the Vorsk were dying off.

### Bigger militaries

- `MIL_SCALE` = 2 sets each town's targets for soldiers, navy, air force and armour (×2), and the army it starts with.
- Units on view per town (`CAP`): 7 ships, 6 planes and 6 tanks. A great power adds up to 16 ships, 16 planes and 6 tanks (`GREAT`). Units beyond a base's stands patrol around it.
- Soldiers per town in a war: up to 24 (`FIELD_MAX`), wanting 4 + 1.2 × army strength.
- Seed 3, 40 years: 157 war machines on the map (was 70), and every nation's military figure roughly doubled.
- Side fix: anything that clears trees (a new base, a felled tree, Ashborn fire) now sends woodcutters working there to find other work (`releaseWoodcutters`). Before, they went on chopping thin air.

### The Iron Vigil and winter dress (Vorsk)

`ironVigil(g, x, base, H)` in citygen.ts draws the colossus as a post step so it sits on top
of the snow and walls. Height H = 40 + 10 × size (+20 at size 8); the town art widens its side
margin so the statue never clips. Its proportions scale with the figure height, so it reads
as one silhouette at every zoom: hat, shoulders, flared coat, raised arm, banner. Colours come
from the Vorsk palette and the shared shade tones (cityart palette rule).

The world figure (folkart.ts) keeps the 5 × 6 grid and the art-pass rules (dark rows 4–5, a
shirt far from every other people's and ΔE ≥ 40 from grass, sand and snow): the coat hem is
drawn in its shade colour and the felt boots in dark grey for that reason.

### The Xyl and the Coreborn

The Xyl and the Coreborn use the shared Town grid, so lots, landmarks, built buildings and
districts work as they do for every other people. Their buildings are drawn differently:
`Gen.draw` sends Xyl buildings to `xylPod` and Coreborn buildings to `glassBlock`.

- **Xyl landmarks** (hive, saucer, beacon) are post steps. The saucer's beam is painted only
  over open ground, so the pods under it stay clear.
- **Coreborn skyscrapers** are Town landmarks with `sky: true`. Their height comes from
  `skyMax(size)`, and the top margin of the art grows with it.

The corner islands are raised in `generateWorld` before the climate pass. Founding rules check
them with `cornerIsland(world, x, y)`. Xyl bands are placed with `Civ.xylLanding`.

### Bake time budget
`CityLayer.bake` counts the bakes and the milliseconds spent in each frame. Once a frame has spent 9 ms:
- a re-bake keeps the old art;
- a new town at full detail falls back to its baked cluster (LOD 1) art, or to an empty placeholder, until a later frame has budget.

Every frame still gets at least one bake, so nothing stays missing for long.
