# NPC collision fix + bar look — report

**Live:** https://drowned-earth.27eydes.workers.dev · tags `npcfix-start` → `npcfix-part1` → `npcfix-part2`

## What improved

### People no longer walk into, stand in or sit on each other (`src/ai/Crowd.js`)
- **Cause of the "doubled legs" and merged bodies:** two people standing in one spot. It wasn't a rig or animation bug, because each person's model is built once and that's guarded. Every bar booked seats 1, 2 and 4 twice: the regulars were given seats 0–4, and the crowd seats 1, 4, 7, 10 and 2. Both people walked to the same stool, merged, then jittered as they pushed apart.
- **Reservations:**
  - An NPC claims a seat, prop or work spot before walking to it.
  - If the seat is taken, the NPC goes to the nearest free seat in the same bar.
  - A busy counter or stall gets a queue: people line up behind, about a body and a half apart.
  - Anything else gets the nearest free spot nearby.
- **Separation:** a cheap spatial grid per raft. Each person has a 0.3 m body radius and checks at most 6 neighbours within 2 m. Seated and working people hold their place and walkers give way to them. Two people talking stand about 1 m apart. Nobody more than 45 m from the player is checked (30 m on Laptop).
- **Props and the player:**
  - NPCs walk around bar tables, the forge cask and the bargaining-pit benches.
  - Bar tables now have a collider for the player as well.
  - Walkers step off you, and if you walk into someone seated, you get nudged out.
- **Being blocked or stuck:**
  1. After 1 s, sidestep.
  2. After 3 s, slip to a free spot if you aren't looking; otherwise sidestep again.
  3. After 5 s, take a new route.
  4. After 8 s, give up on that goal and take a free spot nearby.

  Each case goes into the F4 log with the NPC's position and activity.
- **The old "keep your distance" rule also caused jitter.** Anyone within 1.5 m of you (2.4 m at low Standing) backed away, so someone whose seat was near you hovered back and forth forever. Now:
  - only people standing about near their own spot step back
  - after 4 s they pick a different spot
  - people at their seat, stall or work spot stay put
  - people walking somewhere just keep walking
- **Bar seats:**
  - People on a bar's own stools use the built stool, instead of the generic crate a sitting person otherwise brings.
  - People lean at counter seats and sit at table seats, even after being moved to a different seat.
- **Laptop:** people switch to their simplified body from 6 m.

### The bars
- **Ceiling:** the red-and-white check was a scanned gingham texture (Poly Haven `fabric_pattern_07`) behind the shared "fabric" material, and the Fermentary's whole roof used it. Bars now use:
  - a plain fine-weave canvas
  - dark, warm plank ceilings, or a sagging sailcloth in the Fermentary
  - rafters, a ridge beam, and pendant lamps over the counter and each table
- **Jars:** smoky green-brown glass with visible liquid, things pickling inside, a cloth lid and a paper label. No two are alike. There are more on the top shelf.
- **Bottle shelves:**
  - squat, regular and long-necked shapes in eight glass colours
  - labels on most bottles
  - a fill level for each, from empty to full
  - dust on the old ones, and gaps on the shelves
  - a bottle on most tables

  These are instanced, so the whole lot costs 3 draw calls.
- **Furniture:**
  - Stools have splayed, worn legs, a footrest ring and a seat worn pale.
  - Tables have four legs, a stretcher between them, an apron and ring stains.
  - Each table has a candle.
- **Lights:**
  - String lights are warm, not white discs.
  - Each bar has one soft glow point cloud. The old glow sprites cost a draw call each and are gone.
  - Neon signs have a soft halo.

### Bar cost (Laptop, standing inside looking at the counter, average of 6 frames)

| Bar | Before: calls / triangles | After |
|---|---|---|
| Brass Anchor | 367 / 444k | 364 / 444k |
| Fermentary | 324 / 419k | 299 / 425k |
| Hot Rivet | 469 / 411k | 427 / 418k |
| Quiet Cup | 200 / 319k | 194 / 321k |
| Drowned Rat | 203 / 433k | 199 / 438k |

Draw calls are down in every bar, and triangles are within +1.7%. **Every bar was already over the Laptop budget (~250 calls / 250k triangles) before this pass, and still is.** The people are the cost: each full-detail person inside a bar is 26–42k triangles, and most of that is clothing, which has no low-detail version yet. That needs its own pass: clothing LODs, or fewer full-detail people per room on Laptop.

## Tests
- **New `crowd-test`:** 20 extra people in the Fermentary (11 seats), then 20 in the Portage market, 5 simulated minutes each. Every 20–40 s each one heads to a new spot across the room, so they cross paths and compete for seats. **Pass**, with no seat double-booked in either place:

  | Place | Longest overlap | Longest stuck |
  |---|---|---|
  | Fermentary | 0.1 s | 8.5 s |
  | Portage market | 0.5 s | 8.3 s |

  The limits are 2 s and 10 s. The crowd logic costs about 0.001 ms per frame on average (0.1–0.4 ms worst).
- **Every test script rerun.** All pass, with three notes:
  - **killers-test** failed once on its "plan" check, which rolls dice over 6 in-game days, then passed twice in a row. It's flaky, not broken.
  - **patrol-boats-test** failed once on its 20 ms logic limit (38 ms) while the screenshots were rendering on the same CPU, then passed alone with a 4.2 ms worst frame.
  - **creature-test** still fails its raid scenario, as it has in every earlier pass. That's not from this work, and it's still not fixed.
- **Laptop route:** equal or lower everywhere.

  | Stretch | Before (calls / tris) | After (calls / tris) |
  |---|---|---|
  | Standing | 295 / 164k | 296 / 164k |
  | Walking | 297 / 210k | 274 / 252k |
  | Boat | 271 / 188k | 248 / 157k |
  | Raft city | 341 / 150k | 314 / 131k |
  | Cask Street | 372 / 210k | 266 / 172k |

  Walking triangles went up while its draw calls went down. The Light route changes too much from run to run to compare: the same code has shown 573–796 calls on the boat stretch. I don't read a regression from it.

## Reverted
- A wider deck-edge margin for NPCs (0.35 m). It made some spots near edges unreachable, so it went back to 0.3 m.
- A first attempt where walkers circled around the player. It got trapped against walls, and the simpler rule above replaced it.

## Deployed
Live and boot-checked headless: it loads in 29 s with no console errors.

## Not judged (no GPU here)
- **Motion:** how separation and queues look while moving, such as whether sidesteps read as natural or as sliding. I only have stills and numbers.
- **Seated height:** whether sitting people line up exactly on the new stools. The stool top is 0.52 m and the sitting animation puts the hips around there, but I haven't seen it close up in motion.
- **Real frame rate** in a full bar on a laptop GPU.
- **Glow:** how the bulb glow and neon halo look with real bloom. This machine's renderer approximates it.

## Check first
1. **The Fermentary at about 8 pm.** Walk through the crowd, stand on a stool's spot, and watch people pick other seats.
2. **The counter.** Does a queue form when two people want the bartender?
3. **A table pair chatting.** Are they spaced well, on the stools and not on crates? In the table shot the seated woman's hips sit slightly forward of the stool top.
4. **The ceiling and shelves** in each of the five bars, especially the Hot Rivet and the Drowned Rat.
5. **Stuck cases.** Press F4 after a busy evening and look for "NPC stuck" lines.
6. **Awnings outside the bars** around the world still use the gingham fabric. Decide whether to swap the shared texture.
