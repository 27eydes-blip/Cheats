# 🚀 Launch Pack: Santa's Workshop Wars

## 1. Title ideas
Roblox titles are searched word by word, so keep the important words early.

| # | Title | Why |
|---|---|---|
| 1 | **Santa's Workshop Wars 🎄** | The working title. Clear, festive, says "battle" |
| 2 | **Christmas Tycoon Wars 🎅** | "Christmas" + "Tycoon" are the two biggest December search terms |
| 3 | **Elf Army Tycoon ❄️** | Hooks the army fantasy, short |
| 4 | **Krampus vs Elves: Toy Tycoon** | Character-led, stands out in a list of cosy tycoons |
| 5 | **Frozen Star Wars: Christmas Tycoon** | Names the king-of-the-hill goal |
| 6 | **North Pole Battle Tycoon** | "North Pole" is a strong seasonal keyword |

**Recommendation:** "Santa's Workshop Wars 🎄 [CHRISTMAS]". The `[CHRISTMAS]` / `[EVENT]` tag in brackets is a common Roblox convention that lifts click-through during the season. Remove it in January.

## 2. Game description (with keywords)

> 🎄 **HO HO HO! Build Santa's toy factory, raise an army of naughty elves and capture the Frozen Star!** 🎄
>
> 🏭 **TYCOON:** Build a Christmas workshop: candy conveyors, toy makers, present wrappers, cookie ovens, reindeer stables and the Naughty List Vault. Collect Jingle Cash and upgrade everything!
>
> ⚔️ **ARMY BATTLES:** Recruit Naughty Elves, Snowman Brutes, Nutcracker Soldiers, Gingerbread Archers, Ice Witches, Reindeer Riders and the mighty KRAMPUS. They march to the center of the map and fight for the **Frozen Star Plaza**.
>
> ⭐ **KING OF THE HILL:** Have the most units in the plaza to earn points. Most points after 10 minutes wins the crown!
>
> ❄️ **WINTER WONDERLAND:** Northern lights, snowfall, blizzards, Santa's sleigh dropping gifts, fireworks and twinkling lights everywhere.
>
> 🎁 Daily login gifts • Daily quests • Rebirths • Christmas event shop • Hats, scarves and trails • Play with friends!
>
> 📱 Works great on phone, tablet, PC and console.
>
> 👍 Like and ⭐ Favorite for Christmas updates!
>
> *Keywords: christmas, tycoon, santa, elves, army, battle, king of the hill, winter, snow, krampus, holiday, xmas, presents, multiplayer, strategy, tower, defense, simulator*

**Genre:** Strategy (secondary: Town and City / Tycoon). **Max players:** 8.

## 3. Icon concepts (512×512)
1. **Krampus vs Elf:** a huge grinning Krampus (glowing orange eyes, chains, bells) on the left, and a tiny furious Naughty Elf with a candy-cane sword on the right. A gold star glows behind them on a deep purple night sky. A big snowy title badge reads "WORKSHOP WARS". *Recommended first test.*
2. **The Frozen Star:** the giant center tree with its star blazing, seen from below, with a wave of colored armies charging up. Simple and readable at small size.
3. **Santa thumbs up:** Santa holding a present that's bursting open into tiny elf soldiers. Cute, broad appeal.

Rules: high contrast, at most 2–3 words, a thick outline on characters, and no Robux symbols or misleading "FREE" text (that breaks Roblox guidelines).

## 4. Thumbnail concepts (1920×1080)
1. **The battle:** a wide shot of the plaza at night. Five armies clash under the glowing tree, with aurora overhead and fireworks. Text: "CAPTURE THE STAR!"
2. **The tycoon:** a cozy workshop with a glowing chimney. Conveyor presents flow into a golden collector showing "+🍬 5,000". Text: "BUILD SANTA'S FACTORY".
3. **The boss:** a close-up of Krampus slamming a group of elves, with damage numbers flying. Text: "RECRUIT KRAMPUS!"
4. **The event:** Frost Crown and Snow Globe Trail cosmetics on an avatar, with a "LIMITED" ribbon. Text: "FROSTY FESTIVAL".

Make the in-game screenshots with Graphics set to High and `Lighting.Technology = Future`, at 1080p or higher.

## 5. Trailer script (30 seconds, vertical-friendly)

| Time | Shot | On-screen text / VO | Audio |
|---|---|---|---|
| 0–3 s | Black → snow falls → the camera pans down from the aurora to the glowing star (use the round-start pan) | "HO HO HO!" | Sleigh bells, music starts |
| 3–7 s | A player steps on the Conveyor button; confetti pops, cash counts up | "BUILD Santa's workshop" | Ding, cash jingle |
| 7–11 s | Quick cuts of machines rising out of the snow (pop-in), the collector paying out | "EARN Jingle Cash" | Whoosh, coins |
| 11–15 s | The Barracks panel; units march out of the gate with sleigh bells | "RAISE an army" | Marching drums |
| 15–21 s | Plaza fight: Krampus slam with screen shake, archers' darts, damage numbers, a Rider charge | "FIGHT for the Frozen Star" | Battle music |
| 21–25 s | The star turns the player's color; "MERRY CAPTURE!" banner; points tick up | "HOLD the plaza to WIN" | Capture chime |
| 25–28 s | Victory cutscene orbit, fireworks, crown | "Become the Christmas champion!" | Fanfare |
| 28–30 s | Logo over the snowy night; "PLAY FREE NOW" | Title + "Like & Favorite!" | Bells sting |

Capture tips: record in a private server with 4+ friends or alts. Set `Config.Round.Intermission = 5` while recording. Hide the HUD for B-roll (toggle the gui in StarterGui).

## 6. Pre-launch checklist

### Must do in Studio / on the website
- [ ] Replace every `TODO(ID)` in `Config.luau` (6 game passes, 3 developer products) and create them on the Creator Dashboard. Prices are suggested in the comments.
- [ ] Fill in every `Config.Sounds` ID (19 sounds) with audio you're allowed to use.
- [ ] Game Settings: Security → Enable Studio Access to API Services (for testing), and **Allow HTTP requests: not needed**.
- [ ] `Workspace.StreamingEnabled = false` and `Lighting.Technology = Future`.
- [ ] Max players 8. Server fill: "Roblox optimized".
- [ ] `Config.Round.MinPlayers = 2` for live servers (1 is only for testing).
- [ ] Set `Config.RunTestsInStudio = false` if the test output gets noisy (the tests never run in live servers).
- [ ] Set the event dates in `Config.Event` and check them against the current date.
- [ ] Complete the Experience Questionnaire (maturity rating) and set the genre.
- [ ] Upload the icon, 3+ thumbnails and the trailer.
- [ ] Turn on the Roblox "Private servers" option (optional revenue, good for friend groups).

### Test passes (use the README testing checklist for detail)
- [ ] Output shows `TestHarness: all N tests passed` in Studio.
- [ ] Solo playthrough: tutorial → first unit in < 30 s → first capture.
- [ ] 4-player local server (Test → Clients and Servers): capture swaps, ties, rewards, results screen, Play Again skip.
- [ ] Device emulation: iPhone SE, iPhone 14, iPad, a 720p laptop and a 4K monitor. The HUD fits and nothing overlaps.
- [ ] A real phone: Low quality holds ~60 FPS on the plaza with 60+ units; Auto steps down if not.
- [ ] Leave mid-round, rejoin quickly in another server: data is intact (session lock).
- [ ] Publish to a private test place and buy each pass and product with a test account (Roblox lets you test purchases in Studio for free).
- [ ] Spam every button and remote (see the README exploit checks); no errors and no duplicates.
- [ ] A server running 3+ hours: no memory growth (Developer Console → Memory), no rising part count.

### Launch day
- [ ] Post an update log in the description and on the group wall.
- [ ] Turn on Sponsored ads / Ads Manager with thumbnail #1. Run a small A/B test of icons 1 and 2.
- [ ] Watch the Developer Console error log and the Creator Dashboard (retention D1/D7, session length, conversion) for the first 48 h.
- [ ] Plan the first update (new unit or new event cosmetics) for the week before Christmas.
