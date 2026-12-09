/**
 * The stat curve: a bee d points above (or below) its league's level in every stat, vs that
 * league's field. Win rate and average place by league and d. Good racing: about 1 in 6 at
 * d = 0, most races at d = +10.
 *   npx esbuild scripts/curve.ts --bundle --platform=node --outfile=/tmp/curve.cjs && node /tmp/curve.cjs [races]
 */
import { hatch, rollEggs, STATS } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { hooksFor } from '../src/career/abilities';
import { planRace } from '../src/career/leagues';
import { RaceDay, smartCoach } from '../src/career/raceday';
import { LEAGUE_LEVEL } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 30);
const LGS = (process.argv[3] ?? '0,3,6').split(',').map(Number);
for (const lg of LGS) {
  const out: string[] = [];
  for (const d of [-10, -5, 0, 5, 10]) {
    let place = 0;
    let wins = 0;
    let fieldOvr = 0;
    for (let i = 0; i < N; i++) {
      const c = newCareer(900 + i * 13);
      c.league = lg;
      c.week = i;
      c.season.race = i % 3;
      const plan = planRace(c);
      if (process.env.NO_AB) for (const e of plan.field) e.abilities = [];
      const b = hatch(rollEggs(i)[0]!, 'ZIP');
      b.stage = 4;
      b.mood = 2;
      b.bond = 30;
      for (const s of STATS) b.stats[s] = Math.min(100, LEAGUE_LEVEL[lg]! + d);
      const day = new RaceDay(plan, b, 'draft', hooksFor(b));
      day.runAll(smartCoach);
      place += day.race.place / N;
      if (day.race.place === 1) wins++;
      fieldOvr += plan.field.reduce((s, e) => s + STATS.reduce((t, k) => t + e.stats[k], 0) / 6, 0) / plan.field.length / N;
    }
    out.push(`d${d >= 0 ? '+' : ''}${d}: ${place.toFixed(2)} (${Math.round((wins / N) * 100)}%)`);
    if (d === 0) out.push(`[field ${fieldOvr.toFixed(0)} vs ${LEAGUE_LEVEL[lg]}]`);
  }
  console.log(`league ${lg}  ${out.join('  ')}`);
}
