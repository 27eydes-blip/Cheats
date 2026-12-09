/**
 * Nothing should dominate: what +10 in one stat, each strategy, each ability, and good coach calls
 * are worth in places, over paired races (same seeds) in leagues 1, 3 and 5.
 *   npx esbuild scripts/dominance.ts --bundle --platform=node --outfile=/tmp/dom.cjs && node /tmp/dom.cjs [races] [part]
 * part: stats | strategy | coach | abilities | all
 */
import { Rng } from '../src/core/rng';
import { ABILITIES, hooksFor } from '../src/career/abilities';
import { hatch, rollEggs, STATS, type Bee, type Stat } from '../src/career/bee';
import { newCareer } from '../src/career/career';
import { planRace } from '../src/career/leagues';
import { RaceDay, randomCoach, smartCoach, STRATEGY_IDS, type CallCard, type CallId } from '../src/career/raceday';
import { LEAGUE_LEVEL, type Strategy } from '../src/career/rivals';

const N = Number(process.argv[2] ?? 60);
const PART = process.argv[3] ?? 'all';
const LGS = [1, 3, 5];

interface Opts {
  bump?: Stat;
  strategy?: Strategy;
  coach?: 'smart' | 'random';
  ability?: string;
  personality?: Bee['personality'];
}
function avgPlace(lg: number, o: Opts): number {
  let t = 0;
  for (let i = 0; i < N; i++) {
    const c = newCareer(7000 + i * 37 + lg);
    c.league = lg;
    c.week = i;
    c.season.race = i % 4;
    const b: Bee = hatch(rollEggs(i + 9)[0]!, 'ZIP');
    b.stage = 4;
    b.mood = 2;
    b.bond = 40;
    for (const s of STATS) b.stats[s] = LEAGUE_LEVEL[lg]! + (o.bump === s ? 10 : 0);
    if (o.personality) b.personality = o.personality;
    if (o.ability) {
      const def = ABILITIES.find((a) => a.id === o.ability)!;
      if (def.only) b.personality = def.only;
      b.abilities = [o.ability];
      b.equipped = [o.ability];
    }
    const st = o.strategy ?? (['draft', 'front', 'closer', 'brawler'] as Strategy[])[i % 4]!;
    const d = new RaceDay(planRace(c), b, st, hooksFor(b));
    const coach: (c: CallCard) => CallId = (o.coach ?? process.env.COACH) === 'random' ? randomCoach(new Rng(i * 3 + 1)) : smartCoach;
    d.runAll(coach);
    t += d.race.place;
  }
  return t / N;
}
const f = (x: number): string => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`;

if (PART === 'all' || PART === 'stats') {
  console.log('## +10 in one stat (places gained vs a flat bee)');
  for (const lg of LGS) {
    const base = avgPlace(lg, {});
    console.log(`league ${lg} (flat ${base.toFixed(2)}): ${STATS.map((s) => `${s} ${f(base - avgPlace(lg, { bump: s }))}`).join('  ')}`);
  }
}
if (PART === 'all' || PART === 'strategy') {
  console.log('## strategies (average place, level bee)');
  for (const lg of LGS) console.log(`league ${lg}: ${STRATEGY_IDS.map((s) => `${s} ${avgPlace(lg, { strategy: s as Strategy }).toFixed(2)}`).join('  ')}`);
}
if (PART === 'all' || PART === 'coach') {
  console.log('## coach calls (smart vs random)');
  for (const lg of LGS) {
    const sm = avgPlace(lg, { coach: 'smart' });
    const rn = avgPlace(lg, { coach: 'random' });
    console.log(`league ${lg}: smart ${sm.toFixed(2)}  random ${rn.toFixed(2)}  worth ${f(rn - sm)} places`);
  }
}
if (PART === 'all' || PART === 'abilities') {
  console.log('## each ability alone (places gained vs none, leagues 1/3/5 pooled)');
  const base = LGS.map((lg) => avgPlace(lg, {}));
  // a personality's unique is measured against a bee of that same personality
  const rows = ABILITIES.map((a) => ({ id: a.id, tier: a.tier, d: LGS.reduce((s, lg, k) => s + ((a.only ? avgPlace(lg, { personality: a.only }) : base[k]!) - avgPlace(lg, { ability: a.id })), 0) / LGS.length }));
  rows.sort((x, y) => y.d - x.d);
  for (const r of rows) console.log(`${r.id.padEnd(18)} ${r.tier.padEnd(10)} ${f(r.d)}`);
}
