# Symmetry Duel

A mobile-first web app for a school project: add face photos, then rank them by **facial
symmetry** with quick head-to-head duels, Beli-style. An automatic measurement from face
landmarks is shown next to your own votes, so you can compare "Measured" with "Your vote".

Everything runs in the browser. There is no backend and no account. Photos only leave the
device if you send a duel pack to friends yourself.

> **Symmetry is not attractiveness or worth.** It is one narrow, rough measurement of how
> closely the two sides of a face mirror each other. Every face is asymmetric, and that is
> normal. Only use photos of people who agreed to take part.

## Features

- **Add photos**: multi-select, drag and drop, or the camera on phones. Photos are shrunk to
  640px and stored in IndexedDB, so nothing is lost on refresh. A consent checkbox ("Everyone
  in these photos agreed to take part.") must be ticked before any photo can be added.
- **Placement**: each new face is slotted into the ranking with a binary search of
  "which is more symmetrical?" duels, about log2(n) of them, with a progress bar,
  undo, "too close to call" and skip.
- **Duel mode**: random matchups between ranked faces refine the order with Elo (K = 32).
- **Rankings**: rank, a 0-10 "Your vote" pill, the 0-100 "Measured" pill, and the W/L record.
  Tap a face for the detail view.
- **Automatic symmetry score** (MediaPipe Face Landmarker, in-browser):
  per-feature breakdown for eyes, brows, nostrils, mouth corners and jaw.
- **Photo checks**: head turned, tilted, tipped up or down, face too small, eyes closed,
  more than one face, and heuristics for glasses and hair or shadow over one side. Photos
  that fail are not scored. The glasses and hair checks are image heuristics and can be wrong,
  so after looking at the photo you can choose "I checked: nothing covers the face".
- **Mirror tools**: original, left + left, right + right, and a blend or wipe slider of the
  face against its own mirror image, plus a toggleable midline and landmark-pair overlay.
- **Export**: a PNG share card (uses the share sheet on phones) and CSV.
- **Class mode**: name the group, show faces as "Face A / Face B" during duels, and reveal
  names on the results page with one tap.
- **Vote with friends, on their own phones, with no server** (Ranking → Friends):
  1. You tick a consent box and tap **Send duel pack**: a JSON file with the group's photos
     and names goes out through the phone's share sheet (WhatsApp, AirDrop, email…).
  2. A friend opens the app, taps **Open a file**, picks the pack, and votes. The pack
     opens as a separate group on their phone, so it never mixes with their own photos.
  3. They tap **Send my votes back**, and you open their votes file. Each vote is applied
     with the same Elo update. Votes have ids, so opening a file twice, or a newer file that
     repeats older votes, never counts anything twice. The ranking shows whose votes it includes.
- **Groups**: keep several rankings on one phone (your own, and packs from friends),
  switch between them, or delete one with all its photos and votes.
- Dark and light themes, big tap targets, swipe or tap to choose, arrow keys on desktop,
  haptic feedback (`navigator.vibrate`), animations that respect `prefers-reduced-motion`.
- Installable PWA that works offline after the first load (including the face model).
- "Delete all data" in Settings wipes every photo, ranking and setting.

## Run it

Requires Node.js 20 or newer.

```bash
cd symmetry-duel
npm install        # also copies the MediaPipe WASM runtime into public/mediapipe
npm run dev        # http://localhost:5173 (also on your LAN; see below)
```

To try it on a phone on the same Wi-Fi, open the "Network" URL Vite prints. Offline mode and
installing as an app need HTTPS (or localhost), so test those on the deployed site or with
`npm run preview` on your computer.

## Test

```bash
npm test           # unit tests (Vitest)
npm run typecheck
```

The tests cover:

- **Symmetry math** (`test/symmetry.test.ts`): a perfectly mirrored synthetic face scores
  about 100 whatever its size, position or head roll; moving one side lowers the right
  feature; scores fall as asymmetry grows; tilted, turned, too-small, closed-eye and
  multi-face photos are flagged; the glasses and hair/shadow heuristics fire on synthetic images.
- **Binary insertion ranking** (`test/ranking.test.ts`): random insertions always produce a
  correctly sorted list, never in more than ceil(log2(n + 1)) duels; ties, undo and
  progress; Elo with K = 32; placement ratings keep the list sorted; the 0-10 vote score.
- **Export** (`test/exporters.test.ts`): CSV escaping, formula defusing and columns.
- **Sharing** (`test/share.test.ts`): duel pack and votes files are validated (wrong
  type, newer version, non-image data, bad ids, duplicates, unsafe names); votes merge with
  K = 32, oldest first, ties count as half, unknown photos are skipped, nothing is counted twice.

## Build

```bash
npm run build      # typecheck + production build into dist/
npm run preview    # serve dist/ at http://localhost:4173 to check the PWA and offline mode
```

The build precaches about 19 MB: the MediaPipe WASM runtime (about 15 MB) and the face model
(about 3.7 MB), so automatic measurement keeps working offline.

## Deploy

The output is a static site in `dist/`. No server code or environment variables are needed.

### Cloudflare Pages

1. In the Cloudflare dashboard: Workers & Pages → Create → Pages → connect the Git repository.
2. Settings:
   - Root directory: `symmetry-duel`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable `NODE_VERSION` = `22`
3. Deploy. `public/_headers` makes sure the service worker is never cached by the CDN.

Or from your machine with Wrangler:

```bash
npm run build
npx wrangler pages deploy dist --project-name symmetry-duel
```

### Vercel

1. Import the repository in Vercel and set the **Root Directory** to `symmetry-duel`.
2. The framework preset "Vite" works as is; `vercel.json` sets the build command, the
   `dist` output and the cache headers.

Or with the CLI: `cd symmetry-duel && npx vercel --prod`.

## How the measurement works

1. MediaPipe Face Landmarker finds 478 landmarks, including the centre of each pupil.
2. The point between the pupils is the origin. The eye line gives the head roll, which is
   rotated away, so the facial midline becomes a vertical line. All distances are divided by
   the inter-pupillary distance (IPD), so photo size does not matter.
3. For 43 landmark pairs (eye corners and lids, brows, nostrils, mouth corners and lips, jaw
   line), one point is mirrored across the midline and the distance to its partner is
   measured. A perfect mirror image gives 0.
4. Each feature's average distance `e` becomes a 0-100 score, `100 · exp(-e / t)`, with a
   tolerance `t` per feature (jaw landmarks are noisier, so they get more slack). The
   overall score is a weighted average: eyes 25%, brows 20%, nostrils 15%, mouth 20%, jaw 20%.

The tolerances are hand-picked, not calibrated on a dataset, so treat the number as a rough
comparison between photos taken the same way, not as a fact about a person.

**Your vote** is 10 times the chance that a face would beat an average face in the group
under the Elo model, so it is always between 0 and 10, and 5 is the group average.

## Privacy

- Photos and results are stored only in this browser's IndexedDB.
- The only way photos leave the device is a duel pack you send yourself, after confirming
  everyone in the photos agreed to be shared. Friends are asked not to forward them and can
  delete the group when they're done. Imported photos are re-encoded, never stored as received.
- The face model and WASM runtime are served by the app itself; a Content Security Policy
  (`connect-src 'self'`) blocks requests to any other server.
- "Delete all data" in Settings deletes the database. Uninstalling the app or clearing site
  data does the same.

## Project structure

```
symmetry-duel/
├── index.html
├── public/
│   ├── icons/                  app icons (SVG + PNG)
│   ├── models/face_landmarker.task   MediaPipe model (committed)
│   ├── mediapipe/              WASM runtime, copied from node_modules on install (git-ignored)
│   └── _headers                Cloudflare Pages headers
├── scripts/
│   ├── copy-mediapipe.mjs      copies the WASM runtime into public/
│   └── fetch-model.mjs         re-downloads the model if it is missing
├── src/
│   ├── main.ts                 entry: starts the app, registers the service worker
│   ├── styles.css              themes, layout, animations
│   ├── core/                   logic, no UI
│   │   ├── symmetry.ts         alignment, mirroring, scoring, photo checks (pure, tested)
│   │   ├── landmarks.ts        MediaPipe landmark pairs and feature weights
│   │   ├── ranking.ts          binary insertion, Elo, vote score, duel pairing (pure, tested)
│   │   ├── exporters.ts        CSV and PNG share card
│   │   ├── share.ts            duel pack / votes files: validation and merging (pure, tested)
│   │   ├── detector.ts         MediaPipe wrapper (lazy-loaded)
│   │   ├── image.ts            downscaling and mirror views
│   │   ├── db.ts               IndexedDB
│   │   ├── store.ts            app state
│   │   └── types.ts
│   └── ui/
│       ├── app.ts              router, tab bar, theme, explainer
│       ├── arena.ts            the duel cards (tap, swipe, keys)
│       ├── dom.ts, widgets.ts, haptics.ts, files.ts
│       └── screens/            rankings, add, place, duel, detail, settings, share (groups & friends)
└── test/                       Vitest unit tests
```
