/**
 * Does Grit matter more in the rough leagues? A bee at league level with +12 Grit
 * vs a flat bee, in the Comb Cup (2) and Wasp Wars (4).
 *   npx esbuild scripts/grit.ts --bundle --platform=node --outfile=/tmp/grit.cjs && node /tmp/grit.cjs [races]
 */
import { hatch, rollEggs, STATS } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { planRace } from '../src/career/leagues';
import { RaceDay, smartCoach } from '../src/career/raceday';
import { LEAGUE_LEVEL } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 60);
for (const lg of [2, 4]) {
  const avg = { flat: 0, grit: 0, shoves: 0 };
  for (let i = 0; i < N; i++) {
    const c = newCareer(500 + i * 31);
    c.league = lg;
    c.week = i;
    c.season.race = i % 4;
    const plan = planRace(c);
    for (const k of ['flat', 'grit'] as const) {
      const b = hatch(rollEggs(i)[0]!, 'ZIP');
      b.stage = 4;
      b.mood = 2;
      b.bond = 30;
      for (const s of STATS) b.stats[s] = LEAGUE_LEVEL[lg]! + (k === 'grit' && s === 'grit' ? 12 : 0);
      const d = new RaceDay(plan, b, 'draft');
      d.runAll(smartCoach);
      avg[k] += d.race.place / N;
      if (k === 'flat') avg.shoves += d.shoves / N;
    }
  }
  console.log(`league ${lg}: flat ${avg.flat.toFixed(2)}  grit+12 ${avg.grit.toFixed(2)}  (Δ ${(avg.flat - avg.grit).toFixed(2)} places)  shoves/race ${avg.shoves.toFixed(1)}`);
}
