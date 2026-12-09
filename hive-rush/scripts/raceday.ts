/**
 * Race-day calibration: a bee at the league's level vs that league's field, by strategy and coach.
 *   npx esbuild scripts/raceday.ts --bundle --platform=node --outfile=/tmp/rd.cjs && node /tmp/rd.cjs [races]
 */
import { Rng } from '../src/core/rng';
import { hatch, rollEggs, STATS, type Bee } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { planRace } from '../src/career/leagues';
import { RaceDay, randomCoach, smartCoach, STRATEGY_IDS } from '../src/career/raceday';
import { LEAGUE_LEVEL, type Strategy } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 20);
const LEAGUE = process.argv[3] === undefined ? -1 : Number(process.argv[3]);
const OFFSET = Number(process.argv[4] ?? 0);

function beeAt(level: number, seed: number): Bee {
  const b = hatch(rollEggs(seed)[0]!, 'ZIP');
  b.stage = 4;
  for (const s of STATS) b.stats[s] = level;
  b.mood = 2;
  b.bond = 30;
  return b;
}

for (let lg = 0; lg < 7; lg++) {
  if (LEAGUE >= 0 && lg !== LEAGUE) continue;
  const row: string[] = [];
  const t0 = Date.now();
  for (const coach of ['smart', 'random'] as const) {
    for (const st of (coach === 'smart' ? STRATEGY_IDS : ['draft']) as Strategy[]) {
      let sum = 0;
      let wins = 0;
      for (let i = 0; i < N; i++) {
        const c = newCareer(1000 + i * 17);
        c.league = lg;
        c.week = i;
        c.season.race = i % 4;
        const plan = planRace(c);
        const d = new RaceDay(plan, beeAt(LEAGUE_LEVEL[lg]! + OFFSET, i), st);
        d.runAll(coach === 'smart' ? smartCoach : randomCoach(new Rng(i)));
        sum += d.race.place;
        if (d.race.place === 1) wins++;
      }
      row.push(`${coach[0]}:${st} ${(sum / N).toFixed(2)} (${wins}w)`);
    }
  }
  console.log(`league ${lg}  ${row.join('  ')}  ${((Date.now() - t0) / (N * 5)).toFixed(0)} ms/race`);
}
