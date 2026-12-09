/**
 * Ability balance: average place with each ability equipped alone vs none (league 3, level bee).
 *   npx esbuild scripts/abilities.ts --bundle --platform=node --outfile=/tmp/ab.cjs && node /tmp/ab.cjs [races]
 */
import { ABILITIES, hooksFor } from '../src/career/abilities';
import { hatch, rollEggs, STATS } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { planRace } from '../src/career/leagues';
import { RaceDay, smartCoach } from '../src/career/raceday';
import { LEAGUE_LEVEL } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 30);
const LG = Number(process.argv[3] ?? 3);
function avg(ids: string[], only?: string): number {
  let t = 0;
  for (let i = 0; i < N; i++) {
    const c = newCareer(4000 + i * 31);
    c.league = LG;
    c.week = i;
    const b = hatch(rollEggs(i)[0]!, 'ZIP');
    b.stage = 3;
    for (const s of STATS) b.stats[s] = LEAGUE_LEVEL[LG]! + 4;
    if (only) b.personality = only as typeof b.personality;
    b.bond = 40;
    b.abilities = ids;
    b.equipped = ids;
    const d = new RaceDay(planRace(c), b, 'draft', hooksFor(b));
    d.runAll(smartCoach);
    t += d.race.place;
  }
  return t / N;
}
const base = avg([]);
console.log(`none ${base.toFixed(2)}`);
const rows = ABILITIES.map((a) => ({ id: a.id, tier: a.tier, d: base - avg([a.id], a.only) }));
rows.sort((x, y) => y.d - x.d);
for (const r of rows) console.log(`${r.id.padEnd(18)} ${r.tier.padEnd(10)} ${r.d >= 0 ? '+' : ''}${r.d.toFixed(2)} places`);
