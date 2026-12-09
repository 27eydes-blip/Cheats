/**
 * Calibrate rival pace per league: bisect a multiplier so a bee exactly at the league's level
 * (smart coach, draft) averages 3.5th of 6. Prints the LEAGUE_PACE array.
 *   npx esbuild scripts/calibrate.ts --bundle --platform=node --outfile=/tmp/cal.cjs && STAT_K=1.5 node /tmp/cal.cjs [races]
 */
import { hatch, rollEggs, STATS } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { hooksFor } from '../src/career/abilities';
import { planRace } from '../src/career/leagues';
import { LEAGUE_PACE, RaceDay, smartCoach } from '../src/career/raceday';
import { LEAGUE_LEVEL } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 40);
const TARGET = Number(process.env.TARGET ?? 3.5);
function avgPlace(lg: number): number {
  let p = 0;
  for (let i = 0; i < N; i++) {
    const c = newCareer(3100 + i * 29);
    c.league = lg;
    c.week = i;
    c.season.race = i % 4;
    const plan = planRace(c);
    const b = hatch(rollEggs(i + 50)[0]!, 'ZIP');
    b.stage = 4;
    b.mood = 2;
    b.bond = 30;
    for (const s of STATS) b.stats[s] = LEAGUE_LEVEL[lg]!;
    const d = new RaceDay(plan, b, (['draft', 'front', 'closer', 'brawler'] as const)[i % 4], hooksFor(b));
    d.runAll(smartCoach);
    p += d.race.place / N;
  }
  return p;
}
for (let lg = 0; lg < 7; lg++) {
  let lo = 0.85;
  let hi = 1.12;
  for (let it = 0; it < 7; it++) {
    const m = (lo + hi) / 2;
    LEAGUE_PACE[lg] = m;
    if (avgPlace(lg) > TARGET) hi = m;
    else lo = m;
  }
  LEAGUE_PACE[lg] = Number(((lo + hi) / 2).toFixed(3));
  console.error(`league ${lg}: ${LEAGUE_PACE[lg]} -> ${avgPlace(lg).toFixed(2)}`);
}
console.log(LEAGUE_PACE.join(','));
