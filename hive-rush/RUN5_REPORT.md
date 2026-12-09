# Hive Rush: Run 5 report — Raise a Legend

Gleyde Technologies, LLC · Created by Sam Eyde III

Run 5 turned Hive Rush from a racing game into a career game: you hatch a bee, train it week by week, coach it on race day, and climb seven leagues to the Queen's Crown. Then it retires into the Hall of Legends and its legacy passes to the next egg.

The design log is `ART_LOG.md` (Rounds 29–38). **Play it:** https://claude.ai/artifact/WNgGKZrxvZoTUBQZ9rx7dN (same artifact, republished). Tap the title to open the career; the old arcade race is still under FREE RACE.

No real-time timers, no ads, no pay-to-win: every action resolves at once, the tournament results come with your next race day, and Pollen buys only cosmetics and hive upgrades you also earn by racing.

---

## Steps done: all 9

| Step | What | Where |
|---|---|---|
| 1 | **The bee:** pick one of 3 eggs, hatch it, name it. 6 stats on a hex chart, a personality (Hothead, Calm, Showoff, Clever, Scrappy), mood, bond, 4 growth stages. Hive Home. | `src/career/bee.ts`, `src/ui/career/home.ts` |
| 2 | **Training weeks:** 3 actions + race day. TRAIN (6 games that are the real race, PLAY IT or SIM IT), REST, FEED, PLAY, SPAR. Grades C–S, breakthroughs, fatigue and injuries. | `src/career/week.ts`, `drills.ts` |
| 3 | **Race day:** the bee races on its own from its stats. Broadcast cameras, announcer, 3 coach calls that freeze the race, a Cheer, Coach's Notes, a replay. | `src/career/raceday.ts`, `src/ui/career/raceday.ts` |
| 4 | **30 abilities** in 3 tiers + 5 personality uniques, 4 slots, rivals have abilities too. | `src/career/abilities.ts` |
| 5 | **Leagues, rivals, promotions:** 7 leagues, a ceremony with a trophy, a skin and an evolution, rivals who remember you. | `src/career/leagues.ts`, `src/ui/career/leagues.ts` |
| 6 | **15 story events,** mentors, VEX's challenge, RONIN's betrayal, the royal jelly thread. | `src/career/story.ts` |
| 7 | **Leagues 4–7 and the AURA finale:** strategy-switching rivals, rough racing in Wasp Wars, AURA on the line for the Crown. | `raceday.ts`, `leagues.ts` |
| 8 | **Legacy and the Hall of Legends:** retire, pass on one ability, a stat head start and colour; a gallery of framed portraits. | `src/ui/career/legacy.ts` |
| 9 | **Friend races and the Hive Tournament:** share codes, race a friend's bee, a weekly 8-bee bracket. | `src/career/friends.ts`, `src/ui/career/friends.ts` |

## Screenshots

| | |
|---|---|
| ![Hatching](docs/run5/01-hatch.png) Pick an egg | ![Hatched](docs/run5/02-hatched.png) It hatches |
| ![Hive Home](docs/run5/03-hive-home.png) Hive Home | ![Stat chart](docs/run5/04-stat-chart.png) The stat chart |
| ![The week](docs/run5/05-week.png) A week: 3 actions + race day | ![Training games](docs/run5/06-training-games.png) The 6 training games |
| ![Training result](docs/run5/07-training-result.png) A grade and the chart growing | ![Pre-race](docs/run5/08-pre-race.png) Pre-race: the field and your strategy |
| ![A coach call mid-race](docs/run5/10-coach-call.png) A coach call freezes the race | ![An ability fires](docs/run5/09-ability-fires.png) An ability fires |
| ![Post-race](docs/run5/11-post-race.png) The result | ![Coach's Notes](docs/run5/12-coachs-notes.png) Coach's Notes |
| ![Story event](docs/run5/13-story-event.png) A story event | ![Promotion](docs/run5/14-promotion.png) A promotion ceremony |
| ![Evolution](docs/run5/15-evolution.png) Evolution | ![Hall of Legends](docs/run5/16-hall-of-legends.png) The Hall of Legends |
| ![Friends](docs/run5/17-friends.png) Friends and share codes | ![Tournament](docs/run5/18-tournament.png) The Hive Tournament bracket |

## Balance: 1,000 simulated careers

Simulated with `scripts/balance.ts`: **1,000 careers with a good bot coach**, seeds 0–999. Every career runs from egg to the Crown through the real career rules: weeks, events, drills, sparring, feeding, upgrades, 148,100 race days on the real race sim, and coach calls. The good coach plays 75% of drills by hand at a skill-based grade and sims the rest. It rests before fatigue gets high, keeps the mood up, trains what Coach's Notes say, picks a strategy for its build and uses the smart call policy. Hours come from a time model: a hand-played drill costs its limit + 12 s, any other action 9 s, a story event 25 s, and a race day 45 s + the race + 4 s per call.

| Target | Result |
|---|---|
| Good player reaches the Crown in 8–12 h | **median 8.6 h** (p10 7.5, p90 9.8; min 5.7, max 11.8). 75% of careers land in 8–12 h, 25% a little under 8. 100% reach the Crown. Median 148 weeks. |
| Upsets in 15–25% of races | **22.2%** of races are won by a bee rated 5+ OVR below the best bee in the field (46.7% at a 3+ gap, 66% at 2+). |
| Good coach calls are worth +0.5–1 place | **+0.71 / +0.70 / +0.80 places** (smart vs random calls, 100 paired races, leagues 1 / 3 / 5). |
| No single stat dominates | +10 in one stat, in places: league 1: Speed .89, Boost .71, Agility .48, Smarts .42, Grit .13, Stamina −.02. League 3: Speed .70, Agility .69, Smarts .68, Boost .61, Stamina .30, Grit .06. League 5: Speed .86, Smarts .74, Agility .67, Boost .60, Stamina .47, Grit .38. Speed leads but is never more than ~0.2 places ahead of the next stat. Stamina grows with track length and Grit with rough racing (Grit is worth 0.67 places in Wasp Wars vs 0.21 in the Comb Cup, `scripts/grit.ts`): they matter where the brief says they should. |
| No single strategy dominates | Average place, a level bee: L1 Closer 3.31 · Brawler 3.39 · Drafter 3.73 · Front 3.89. L3 Closer 3.13 · Drafter 3.53 · Brawler 3.77 · Front 4.00. L5 Brawler 2.94 · Front 3.23 · Drafter 3.40 · Closer 3.43. The best strategy changes by league; the spread is 0.5–0.9 places. |
| No single ability dominates | Each ability alone, 180 paired races: from +0.76 (Royal Jelly, story-only) and +0.58 (Perfect Line, Legend's Heart) down to about 0 (Royal Presence, Pressure Proof, Spotlight). The best ability is worth less than +10 Speed. |
| Determinism | Same seed + bee + calls = the same race (unit test). |

**For contrast, a casual coach** (sims every drill, random calls, random strategy, ignores fatigue and mood), 59 careers: 85% reach the Crown within the 420-week cap, with a **median of 19.8 h**. Good coaching gets there about 2.3× faster.

Seasons per league (good coach): Larva 1.4, Meadow 2.1, Comb Cup 3.3, Honey Masters 5.1, Wasp Wars 4.2, Royal GP 6.2, Crown 5.6. Cumulative hours at each promotion: 0.2, 0.7, 1.8, 3.3, 4.6, 6.7, 8.6. The bee wins 16% of its races; average place 4.05 of 8.

## Determinism

Same seed + same bee + same calls = the same race (unit test in `tests/unit/raceday.test.ts`). The rough-racing shoves, story events (per career and week), tournament brackets (per ISO week and entries) and the replay all run on seeded streams. The replay re-runs the race from its script.

## Tests and CI

- 130 unit tests (vitest), including the career rules, abilities, rivalries, story, legacy, share codes (a forged "999 Speed" code becomes a capped bee) and the tournament (same week, same results).
- New e2e tests (all 3 browsers): a training week, hatching to Hive Home, race day with 3 coach calls and a Cheer, a promotion ceremony, a story event, retiring into the Hall, and friends + tournament.
- The 12 ms CPU gates are unchanged.

CI on the balance commit (`02f16dc`) is **green on Chromium, WebKit and Firefox**, plus the typecheck, unit, determinism and golden-image job. On the first attempt, Firefox failed the Run 3 frame-hitch test twice: 2 frames at 19–21 ms against an 18–20 ms limit, in the title and arcade race, which this commit doesn't touch. It passed locally and on a re-run of the failed job. That test can be flaky on a busy Firefox runner.

## Honest problems

- **OVR is a plain average, so "favourite" is a weak label.** Upsets judged by a 5+ OVR gap land in range, but the top-rated bee by OVR loses 81% of races, because pace depends on Speed, Smarts and Agility much more than Grit, and bees build lopsided. The pre-race screen should show a pace rating, not just OVR.
- **The time model is an estimate.** The "hours to the Crown" figure uses fixed costs per action (a hand-played drill = its time limit + 12 s, a race day = 45 s + the race + 4 s per call, an event 25 s). Real players will read slower at first and faster later. It needs a real playtest.
- **The Crown is a grind for weaker coaches.** The casual bot (sims every drill, random calls, ignores fatigue) takes much longer; 15% never get there within the 420-week cap. That's the intended gap between good and casual coaching, but the late leagues can feel long. A "hint of what to train" already exists in Coach's Notes; a catch-up mechanic may be needed.
- **Friends' bees in the field use only race-phase abilities.** Abilities that need the main racer's controls (shields, draft) only work when that bee is the main racer, which is why tournament matches have two legs.
- **Friend codes are local.** Sharing goes through `HiveService`, which is local today; a Supabase back end is the next step for a real hive-wide tournament.
- **Ability values have noise.** With 180 paired races per ability, the standard error is about ±0.15 places, so the ordering in the middle of the table isn't reliable. A few situational abilities (Bully, Underdog, Spotlight) sit near zero on average; they're good in the races where they fire.
- **Local frame-rate noise.** This machine measured 50–57 fps on the real-time test for both old and new builds; CI on the GitHub runners is the judge.

## What's next

1. A real playtest with the hours-to-Crown clock on, to replace the time model.
2. A pace rating on the pre-race screen, so favourites mean something.
3. Supabase for share codes and the weekly Hive Tournament (the service interface and pure bracket function are ready).
4. Sound for the career screens (ceremony fanfare, hatch, the announcer's sting).
5. More story events in the late leagues, and a second AURA arc for later generations.
