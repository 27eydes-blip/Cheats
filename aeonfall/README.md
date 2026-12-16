# AEONFALL

An original pixel-art god-simulator sandbox. Shape the land, seed the living, and watch the ages
fall. Runs in any modern browser, installs as a PWA on iOS/Android, and needs no server.

![World view](docs/screenshots/03-world.png)

| Rivers & lakes | Winter | Night |
| --- | --- | --- |
| ![Rivers](docs/screenshots/08-rivers-close.png) | ![Winter](docs/screenshots/10-winter.png) | ![Night](docs/screenshots/09-night.png) |

| Close up | Phone |
| --- | --- |
| ![Zoomed](docs/screenshots/04-zoomed.png) | ![Mobile](docs/screenshots/07-mobile-world.png) |

| Peoples & relations | A Tidewright capital | City panel |
| --- | --- | --- |
| ![Relations](docs/screenshots/13-relations.png) | ![City](docs/screenshots/14-city-close-1.png) | ![Panel](docs/screenshots/15-city-panel.png) |

![City styles](docs/screenshots/city-styles/styles.png)

## What's in it

- Seeded island worlds with 21 ground types, rivers and lakes from real drainage, erosion,
  and seasons (snow lines, autumn, floods, drought, ice).
- A deterministic simulation in a Web Worker; creatures that wander by habitat.
- Five peoples (Stonekin, Tidewrights, Greenfolk, Dunewalkers, Ashborn) who found cities in
  their own homelands, each with its own city style, skills and values; trade roads and sea
  lanes, alliances, feuds, raids and wars you can inspect ("why?") and meddle with.
- Terrain brushes, creature spawning, undo, inspect.
- Saves in the browser (IndexedDB) with autosave, shareable world strings and `.aeon` files.
- Animated water, drifting clouds, a day/night cycle, synthesized sound.
- Installable PWA that works offline, touch-first controls.

## Play locally

```bash
cd aeonfall
npm install
npm run dev          # http://localhost:5173
```

URL options: `?seed=amber-isle-101` (same seed → same world), `&size=128|192|256|512|1024`,
`&nowelcome=1`, `&bench=20000` (scatter N creatures for profiling), `?styles=1` / `?styles=gray`
(city style sheet).

### Controls

| | Desktop | Touch |
| --- | --- | --- |
| Move camera | Right/middle drag, WASD, or left drag with no power selected | One finger (no power) / two fingers |
| Zoom | Mouse wheel, `+` / `−` | Pinch |
| Use a power | Pick it in the bottom bar, then left click / drag | Tap / drag |
| Undo | Ctrl/Cmd+Z | ↶ button |
| Pause / speed | Space / ⏩ button | Buttons on the left |
| Brush size | `[` `]` | − / + above the bar |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Icons → typecheck → production build in `dist/` (static, deploy anywhere) |
| `npm test` | Vitest unit tests + the 100k-tick soak test |
| `npm run soak` | Only the soak test |
| `npm run shots` | Playwright smoke test + screenshots into `shots/` (needs a running server) |
| `node scripts/bench.cjs` | fps / sim cost at 0, 5k and 20k creatures |
| `node scripts/bench-civ.cjs` | fps with ~5k agents and 20+ cities |
| `node scripts/shots-civ.cjs` | Peoples & cities screenshots into `docs/screenshots/` |
| `node scripts/city-styles.cjs` | City style sheet (colour + grayscale) into `docs/screenshots/city-styles/` |

## Docs

- [docs/DESIGN.md](docs/DESIGN.md) — architecture, determinism rules, data schema.
- [docs/PROGRESS.md](docs/PROGRESS.md) — milestone log, measurements, known issues.

All art, text and sound in AEONFALL are generated in code for this project.
