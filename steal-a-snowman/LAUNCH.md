# Launch kit

Everything here is a draft to edit. No numbers below are measured; they are goals to check with Roblox's own analytics after launch.

## One-sentence pitch

Collect Christmas creatures, earn cash while you're away, and steal your friends' best ones before they steal yours.

## Title ideas

Roblox shows about 30 characters on a game tile, so the first words matter most.

| Title | Why |
| --- | --- |
| **Steal a Snowman ⛄** | says the verb and the season; rhymes with the genre people already search for |
| Steal a Snowman ⛄ [BLIZZARD NIGHT] | bracket the newest feature and change it with each update |
| Steal a Snowman 🎅 [KRAMPUS] | for the week Krampus content is the hook |
| Snowman Heist ❄️ | shorter, if "Steal a ..." names get crowded |
| Don't Steal My Snowman! | reads as a dare; good for thumbnails with a crying snowman |

Check the Roblox naming and intellectual-property rules before you pick: don't use another game's name in your title or description.

Description opener (first two lines show before "Read more"):

> ⛄ Buy creatures off Santa's conveyor. They earn Candy Cash even while you're OFFLINE.
> 🚨 Steal your friends' best ones... before they steal yours. 🔒 Lock up. 😈 Take revenge. ❄️ Survive Blizzard Night.

## Thumbnail concepts

Keep each one readable at phone size: one action, two or three big shapes, at most three words.

1. **The grab.** A grinning avatar sprinting with a Golden Santa over their head, a furious owner two steps behind, siren-red frame. Text: `STEAL IT!`
2. **The alarm.** Close-up of a shocked face lit red, an empty pedestal behind, a tiny thief running off in the distance. Text: `MY SNOWMAN?!`
3. **The flex.** A base packed with glowing Aurora and Golden creatures behind candy-cane lasers and a vault door, cash numbers floating up. Text: `+1M / SEC`
4. **Krampus.** Night, glowing red eyes over a small runner carrying a Reindeer. Text: `RUN.`
5. **The egg.** A cracked Golden Egg with light pouring out and a silhouette inside. Text: `???`

Icon: one chunky Snowman with a robber mask and a sack, on a red background. No text.

Rotate thumbnails and watch the click-through rate in the Creator Dashboard; keep the winner first.

## Trailer script (30 seconds, vertical-friendly)

Record at 60 fps on High graphics with two or three friends. Every shot is under 3 seconds. Music: an upbeat sleigh-bell loop that drops to a siren at 0:12.

| Time | Shot | On-screen text | Sound |
| --- | --- | --- | --- |
| 0:00 | Creatures rolling along the belt, camera sliding with them | `BUY CREATURES` | bells in |
| 0:03 | Tap Buy; a Snowman pops onto a pedestal; `+1/s` ticks | `THEY EARN CASH` | ding |
| 0:05 | Fast cut: base filling up, cash counter spinning | `EVEN OFFLINE 💤` | cash ticks |
| 0:08 | An egg cracks: `✨ GLITTER REINDEER!` callout | `HATCH MUTATIONS` | sting |
| 0:10 | A stranger's shadow enters the base | (none) | music cuts |
| 0:12 | Siren alert fills the screen: `YOUR SNOWMAN WAS STOLEN!` | (the game's own alert) | siren |
| 0:14 | Chase camera on the thief; owner sprints after them | `TAG THEM!` | drums |
| 0:17 | Owner collides with thief: `🛡️ TAGGED!` | (the game's own callout) | hit |
| 0:19 | Sky goes dark, snow goes sideways | `BLIZZARD NIGHT` | horn |
| 0:21 | Krampus red eyes, a carrier running | `KRAMPUS HUNTS THIEVES` | roar |
| 0:24 | Ice wall melts, glowing nest inside the cave | `FIND THE SECRETS` | chime |
| 0:26 | Vault door, lasers, dome snapping shut | `LOCK. YOUR. BASE.` | slam |
| 0:28 | Logo over a base full of glowing creatures | `STEAL A SNOWMAN ⛄ PLAY FREE` | bells out |

15-second cut for short video: 0:00, 0:03, 0:12, 0:14, 0:17, 0:21, 0:28.

## Clip-bait moments built into the game

- The steal callout names both players and the creature, so a clip explains itself with no caption.
- The victim's alert has a **REVENGE** button; revenge steals are faster and get their own callout.
- Legendary and Mythic belt spawns are announced to the whole server, which starts a race.
- Golden-or-better mutations get a server-wide callout.
- "A golden present is hidden somewhere..." gives no location.

## Launch checklist

- [ ] Run every section of `STUDIO_TEST_STEPS.md`, then again on a live server from a real phone.
- [ ] `Config.Debug.Enabled = false`.
- [ ] Create the passes and products, paste the IDs, buy each once to test.
- [ ] Fill at least: `MusicDay`, `Siren`, `PurchaseDing`, `StealSuccess`, `Tagged`, `NightHorn`, `Hatch`, `Click`.
- [ ] Game Settings: max players **8** (there are 8 bases), genre, age guidelines questionnaire.
- [ ] Set `Config.Event` dates if you want the event shop open at launch.
- [ ] Icon and 3 thumbnails uploaded.
- [ ] Soft launch with friends for a day; watch the Output/Error reports for `[SAS]` warnings, especially `moved impossibly fast` (false positives mean the anti-teleport budget is too tight).

## Update ideas (in the order they would help retention)

1. **Rebirth**: trade your base for a permanent multiplier and a new base look. Gives late-game cash a purpose.
2. Daily login gift and a 7-day streak egg.
3. New belt creatures each week, announced in the title bracket.
4. Badges for first steal, first tag, first Aurora mutation, finding the cave.
5. A second night threat (a Yeti that knocks over lasers).
