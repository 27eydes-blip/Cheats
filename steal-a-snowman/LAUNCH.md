# Launch kit

## One-sentence pitch

**Collect Christmas creatures, earn cash while you're away, and steal your friends' best ones before they steal yours.**

## Title ideas

1. **Steal a Snowman** (the main pick: short, searchable, and it names the verb)
2. Steal a Snowman 🎄 [CHRISTMAS]
3. Steal a Snowman: Krampus Night!
4. Snowman Heist
5. Steal Santa's Creatures
6. Rob the North Pole
7. Grab a Gingerbread
8. Christmas Creature Heist
9. Steal a Reindeer
10. Frosty Thieves

Update tags to rotate: `[🌙 BLIZZARD NIGHT]`, `[🥚 NEW EGGS]`, `[✨ AURORA MUTATION]`, `[🎁 EVENT]`.

## Description (store page)

> Buy Christmas creatures off the conveyor belt, and they earn Candy Cash every second, even while you're offline!
> Sneak into other bases and STEAL their best creatures. Run them home before you get tagged!
> 🥚 Plant Snow Eggs in your nursery. The egg shop restocks every 5 minutes!
> ✨ Hunt for Frozen, Candy, Glitter, Golden and AURORA mutations (up to 10x cash!)
> 🌙 Survive Blizzard Nights: everything pays 2x... but KRAMPUS hunts thieves.
> 🔍 Find the secrets: a golden present, a hidden cave...
> 🔒 Lock your base, fire the laser candy-cane fence, upgrade your vault door.

## Thumbnail concepts

1. **The steal**: a kid avatar sprints toward the camera with a giant **Golden Snowman** on their head. Behind them a furious friend reaches out, red siren light washes the scene, and big text reads **"STOLEN!"** Bright snowy daylight with a high-contrast red rim light.
2. **Krampus night**: a dark blue blizzard with a huge Krampus silhouette with glowing red eyes looming over a tiny thief clutching an Ice Fairy. Text: **"DON'T GET CAUGHT"**.
3. **Mutation flex**: a wall of creatures in all 5 mutation colours, with the Aurora one glowing in the middle and **"10x CASH"** in chunky gold letters. Works well as an icon crop.
4. **Before/after**: split screen. Left: "MY BASE" full of creatures. Right: "AFTER MY FRIEND" with one sad Snowman left. Big arrow.
5. **Icon**: a single Snowman with a burglar mask and a sack of Candy Cash, on a red background with a white outline. It reads well at 150 px.

Keep a red-and-white candy-cane border on all of them for brand recognition. Use the in-game Golden Santa or Golden Snowman as the hero object.

## Trailer script (30 s, vertical-friendly 9:16 and 16:9)

| Time | Shot | On-screen text / VO |
|---|---|---|
| 0:00 to 0:02 | Close-up of a Snowman riding the belt; a hand taps BUY | **"Buy a Snowman..."** |
| 0:02 to 0:05 | Quick cuts: the base fills up, cash numbers fly up | **"...it earns cash every second."** |
| 0:05 to 0:07 | "WHILE YOU WERE AWAY +$48K" popup | **"Even while you sleep."** |
| 0:07 to 0:10 | A sneaky walk into a friend's base; the STEAL bar fills | **"Then..."** (music drops) |
| 0:10 to 0:13 | SIREN. Red screen. **"YOUR SNOWMAN WAS STOLEN!"** Slow-mo chase cam on the thief | (siren SFX) |
| 0:13 to 0:16 | The chase across the belt; the owner dives and **TAGS** them; "SAVED!" | **"Tag them before they get home!"** |
| 0:16 to 0:19 | An egg hatches with a **GOLDEN REINDEER!** callout | **"Hatch rare mutations"** |
| 0:19 to 0:24 | The sky goes dark: BLIZZARD NIGHT. Krampus stomps after a thief and grabs them | **"Survive Blizzard Night... Krampus hunts thieves."** |
| 0:24 to 0:27 | Fast montage: laser fence zap, lock dome, the secret golden present on the giant tree | **"Lock. Zap. Explore."** |
| 0:27 to 0:30 | Logo, then the store button | **"STEAL A SNOWMAN. Play free."** |

Capture tips: turn on Debug (`/night`, `/give GoldenSanta Aurora`, `/stealtest`), set Graphics to High, and play with 2 to 4 friends for real reactions. The chase cam and callouts are made to clip well. Record at 60 fps and keep the HUD visible.

## Social / creator hooks

* **Clip moments:** the siren and chase cam, Krampus catches, Aurora hatches, and revenge steals.
* **Invite bonus:** friends who join from your invite give you $500 and 5 Snowflakes (once each), and every friend in the server gives +10% income (max 3).
* **Richest base beacon:** a gold beam marks the richest base in every server. That makes "protect the beacon" and "rob the beacon" streams.
* **Global board:** the richest bases across all servers.

## Launch checklist

- [ ] `Config.Debug.Enabled = false`
- [ ] `tools/check.sh` prints ALL CHECKS PASSED
- [ ] Game pass and product ids filled in (`TODO(ID)` in Config.Monetization)
- [ ] Sound ids filled in (Config.Sounds) or left silent on purpose
- [ ] `Config.Event.EndsAt` set for the limited-time shop
- [ ] Thumbnails (3+) and icon uploaded, and the description pasted
- [ ] Public server tested with 6+ players on phones (part counts, FPS)
- [ ] DataStore API on in the live game, and saving checked by rejoining
