# People LOD — report

**Live:** https://drowned-earth.27eydes.workers.dev · tag `peoplelod-start` before this pass

## What a person was made of
A full-detail person in the Fermentary averages 29k triangles:
- **Body:** 16–17k. This is the biggest part, even with the skin under clothes removed.
- **Clothes:** 3–17k. One work suit alone is 16.7k.
- **Shoes:** about 3k.
- **Hair:** 2–8k.
- **Eyes:** 2k.

So the LODs cover the body too, not only clothing.

## What changed
- **LOD levels for every part of a person.** Body, clothes, shoes, eyes and hair each get cheaper versions (`src/humans/HumanLOD.js`). A lower level is a different triangle list over the same skinned vertices. There are no new assets and no new skeletons, and faces, expressions, wetness and materials are untouched. Switching level is a cached swap.
  - **Solid parts** are simplified by vertex clustering (2.4, 4.5 and 8 cm grids). Two sides of a texture seam never merge, so textures don't smear.
  - **Hair** keeps all its cards at medium, then half at low and 30% at far.

| Level | Distance (Laptop) | What's drawn | Average triangles | Draw calls per person |
|---|---|---|---|---|
| Full | under 3 m | everything, unchanged | 29.0k | 7.7 |
| Medium | 3–8 m | simplified body, clothes and shoes; all hair; brows kept; lashes and teeth dropped | 9.7k | 7.7 |
| Low | 8–20 m | the existing light body, plus all clothing and shoes merged into one mesh with one plain material | 5.3k | 5.7 |
| Far | beyond 20 m | coarser still, no eyes | 2.4k | 3.7 |

- **Distances on other presets:** Standard stretches them ×1.5 and Ultra ×2.5, so higher presets keep detail further out.
- **Laptop and Phone:** full detail for the 2 nearest people, medium for the next 4, low for everyone else, whatever the distance. The cap of 10 people drawn is unchanged.
- **Animation:** people at low detail update at 15 Hz (10 Hz on Laptop) and far people at 8 Hz (6 Hz on Laptop).
- **Laptop creatures:** none drawn beyond 35 m, the same limit people already had. A gullrat flock and its neighbours were up to about 80k triangles in the Brass Anchor view. They keep thinking and hunting when not drawn.
- **Seated hips:** on a bar's own stool, the body slides and lifts so the hips sit on the seat. In the Laptop table shot the woman now sits on the stool.
- **Awnings:** market stalls, rain catchers and tower canopies on the rafts now use plain canvas instead of the gingham. Sails, washing lines, beds and mattresses keep the original fabric.

## Numbers (Laptop)

**Per bar.** Standing inside at the busy hour, looking at the counter. Calls / triangles.

| Bar | Before | After |
|---|---|---|
| Brass Anchor | 364 / 444k | 334 / 250k |
| Fermentary | 299 / 425k | 283 / 252k |
| Hot Rivet | 427 / 418k | 424 / 275k |
| Quiet Cup | 194 / 321k | 195 / 206k |
| Drowned Rat | 199 / 438k | 181 / 247k |

All five are under the 300k test limit. Four are within 2k of the 250k target or under it; the Hot Rivet is the exception at 275k.

**Per route stretch.** Calls / triangles.

| Stretch | Before | After |
|---|---|---|
| Standing | 296 / 164k | 200 / 107k |
| Walking | 274 / **252k** | 248 / **186k** |
| Boat | 248 / 157k | 197 / 139k |
| Raft city | 314 / 131k | 234 / 155k |
| Cask Street | 266 / 172k | 305 / 169k |

- **Walking** was over 250k because of full-detail people along the way. It's now 186k; an earlier run of the same route measured 131k.
- **Raft city triangles and Cask Street calls went up** compared with the "before" run. This route swings from run to run with what has streamed in. Every stretch is now under 250k triangles.

## Asked for but not done, and why
- **Sharing skeletons between people.** Every person's bones have their own lengths (height and build), so one skeleton can't drive two bodies.
- **Merging clothing at full and medium.** Each garment has its own textures, and three.js draws each material separately, so merging there saves nothing. Clothing is merged at low and far, where one plain material does save draw calls.
- **Billboards for distant people.** The far level is a 2.4k-triangle simplified person (light body, coarse merged clothing, thinned hair) rather than a flat billboard or capsule. It's cheap enough, and keeps people moving and lit correctly.

## Bugs found on the way (fixed before deploy)
- **Scrambled hair and clothes.** I first shared each item's index set between everyone wearing it, including the full-detail one. But two people's fitted copies of the same item don't always have the same vertex order, so people after the first wearer had scrambled hair and clothes. The Laptop shots caught it. Full detail now always uses the person's own index, and the reduced levels are only shared when the layout really matches.
- **Patchy hair.** Thinning hair at medium (60% of cards) looked patchy at 2–3 m, so medium now keeps all of it.

## Tests
- **New `people-lod-test`:**
  - per-person triangles at each level (each level must really be cheaper)
  - the Laptop ranking (at most 2 at full, 4 at medium)
  - every bar's rendered triangles (fails over 300k)

  It passes.
- **Every other test passes**, apart from **creature-test**'s raid scenario, which has failed in every pass so far and isn't from this work.

## Not judged (no GPU here)
- **Level switches:** whether you notice a level change as people walk past, such as clothes changing from textured to plain colour at about 8 m on Laptop. I only have still frames.
- **Medium detail close up:** how the simplified body and clothes look at 3–8 m on a real screen. The CPU renderer at 960×540 can't show fine faceting.
- **Animation smoothness** at the lower update rates for distant people.
- **Real frame rate** in a full bar on a laptop GPU.

## Check first
1. **Fermentary at about 8 pm on Laptop.** Walk from the door to the counter and watch the people around you for visible changes in detail.
2. **Portage market at midday.** Look at people 8–20 m away: do the plain merged outfits look all right?
3. **Seated people at bar tables.** Are they on the stools?
4. **Awnings around the raft towns.** Plain canvas, no checks.
