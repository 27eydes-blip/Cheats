# The Hollows, Arsenal, Sound and Patrol Boats — report

**Live:** https://drowned-earth.27eydes.workers.dev

## What changed

1. **Rename.** The enforcers are now **the Hollows** everywhere: the UI, dialogue, radio, news, quests, Heat, data, docs and code ids. One member is "a Hollow". The fog sea is still the Hush. The faction carries its lore line (the masks). To rename them again, run `scripts/rename-enforcers.py`; `scripts/rename-check.mjs` confirms nothing of the old name is left.
2. **The Hollows themselves** (`src/crime/HollowForce.js`, `src/data/hollows.json`):
   - **Look:** masks, lenses and a mark showing rank.
   - **Ranks:** five, from deckhand and watcher up through sergeant and captain to marshal. Each rank has its own toughness, weapon, reach and aim.
   - **Squads:** teams that work together. They spread out, flank, search the place you were last seen and call for backup.
   - **Heat stages 1–5:** a patrol boat with warnings, then pursuit boats, then searchlights and loudspeakers, then armed squads and blockades, then drones and a Marshal hunt.
   - **Informants:** witnesses report you after a delay. You can pay them to stay quiet.
   - **Two boat checkpoints** (East Channel and Rusthold Gate):
     - Good Standing gets you waved through.
     - A bounty, or 3 or more stars, gets you arrested.
     - Otherwise they inspect you and seize contraband and stolen goods. You can bribe them.
     - Each checkpoint has a locked Hollow locker you can pick.
   - **Three Hollows with lives of their own:**
     - Brann, a conscript.
     - Merrow, a sergeant who takes bribes.
     - Dace, who defects once you've solved a killer's case and gives you a Hollow carbine.
3. **Patrol boats** (`src/vehicles/HollowBoats.js`, `src/ai/Patrol.js`):
   - **Three types:** a skiff (7 m), a pursuit boat (9.5 m) and a heavy cutter (13 m). Each has its own crew, cabin, hull number, red/blue light bar and searchlight. A cutter carries a ram, and its net launcher fires at 4 stars and slows you down.
   - **Motion:** the boats bob and pitch on the waves, the bow lifts at speed, and they leave a wake.
   - **Loudspeaker lines** get harsher as the stars go up.
   - **Limits:** at most 3 boats at once. Each boat's details are merged into one mesh per material and drawn only within 220 m.
   - **No passing through rafts:** boats now move in small swept steps, so they can't pass through rafts at speed.
4. **Arsenal:**
   - **38 weapons:** 15 melee, 19 ranged and 4 throwables. 21 of them are new. All names are fictional.
   - **Starter weapon:** a boat hook lies about 4 m from where a new game starts.
   - **In the world:** 9 weapons sit at landmarks, and each community has one owned weapon. Weapons glint, and once you've found them they're marked on the map.
   - **Vendors:** they have signs and weapon racks, and their prices follow your Standing.
   - **Throwables:**
     - A bottle stuns.
     - A noisemaker pulls a Hollow search to where it lands.
     - A smoke pot hides you from Hollows and boats.
5. **Sound** (procedural Web Audio, nothing downloaded; credits in CREDITS.md):
   - **Weapons:** gunshots are layered and echo differently in the open, under cover or indoors. Reloads, jams, dry clicks and swings each have a sound.
   - **Noise:** how far a noise carries depends on the weather (rain and wind cover it), and creatures and Hollows react to it.
   - **Positional sound** for the Hollows' mask breathing and radio chatter, the siren, the drone hum, and boat engines and wakes.
   - **Mixer:** separate sliders for effects, ambience and voices in Options.
   - **Voice cap:** at most 24 sounds at once, or 14 on Laptop. Looping sounds are never cut.
   - **Errors:** if the sound device fails, the game carries on without sound.

## Tests (all pass)

New this pass:

| Test | Result | What it covers |
|---|---|---|
| rename-check | clean | no trace of the old name left |
| hollows-test | 10/10 | ranks, squads, every Heat stage, informants, checkpoints, the three named Hollows |
| patrol-boats-test | 4/4 | 48 high-speed runs at rafts never ended inside one; no freeze (worst update 2.4 ms) |
| arsenal-test | 6/6 | 38 weapons all build; starter 3.9 m from the start; 15 world weapons all reachable; vendors stock 14, 13 and 10 weapons with signs; throwables work |
| audio-test | 6/6 | on Laptop the voice cap kept 14 sounds and dropped 66 |

Every older test was rerun, and all pass.

Fixed in the final run:

- **A crash that broke the raft-collision, freeze and interaction tests.** Once the voice cap was reached, a looping sound could be given a silent placeholder channel, and moving that sound then crashed. Looping sounds now bypass the cap.
- **A flaky pickpocket/lockpick check.** The target zone could land slightly off the end of the bar, so the check failed about 1 run in 12. It now always stays on the bar.

## Performance (Laptop preset, SwiftShader, so the numbers are relative only)

| Route step | Before (interaction pass) | After |
|---|---|---|
| standing | 293 calls / 163k tris | 299 / 166k |
| walking | — | 287 / 245k |
| boat | 270 / 195k | 311 / 195k |
| raft city | 327 / 139k | 330 / 182k |
| cask street | 367 / 208k | 298 / 185k |

- **Boat:** draw calls rose 15%, mostly from the checkpoints and the vendor signs. Each checkpoint was then merged from 8 draw calls to 2, which should take about 12 off the boat figure; that's an estimate, since the route wasn't rerun.
- **Raft city:** triangles rose because three masked Hollows now live on the dock. To offset that, Laptop now draws at most 10 detailed humans instead of 12.
- **Light preset** draw calls rose by at most 8.5%.
- **Triangles** stay under 250k on Laptop at every step. Draw calls sit near 300, as they did before this pass.
- **Worst frames** on this CPU renderer run 1–3 s and come from shader compiles and loading world chunks. They say nothing about a real GPU.

## Reverted

Nothing was reverted. The only trade-off was the Laptop human limit going from 12 to 10.

## Not judged (no GPU, no sound device here)

- **Sound:** I couldn't hear any of it. That covers the gunshots and their echoes, the breathing, chatter, siren, drone and engine sounds, and the mix. The tests only check that the audio graph is wired up, the voice cap holds and nothing throws an error.
- **Frame rate:** real fps on a laptop GPU. The screenshots render at about 1 fps.
- **Night look:** whether the light bar and searchlight read well at night, and how the masks look up close in motion.
- **Feel:** how pursuits, nets and rams feel with a controller.

## Check first

1. Get 3 stars near Portage at night. Do the boats feel fair, and do the loudspeaker lines carry?
2. Get 4 stars. Watch a squad board a deck. Do they flank sensibly, and can you lose them with a smoke pot?
3. Sail through the East Channel checkpoint with stolen goods, first with good Standing, then with bad.
4. Set the mix sliders to taste. Are the gunshots too loud next to the ambience? (Effects 1.0, ambience 0.85.)
5. Walk from the start and pick up the boat hook, then find Hook & Barb's rack on the Portage dock.
6. Play on a weak laptop through raft city and in a pursuit, and watch the frame time.
