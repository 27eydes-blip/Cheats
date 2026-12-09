/**
 * Calibrate the training games: run each drill with the playtest bot at several skills and print
 * the score spread (grades S >= 0.9, A >= 0.7, B >= 0.45).
 *   npx esbuild scripts/drills.ts --bundle --platform=node --outfile=/tmp/dr.cjs && node /tmp/dr.cjs [runs]
 */
import { Race } from '../src/sim/race';
import { Bot } from '../src/sim/bot';
import { DEFAULT_FEEL } from '../src/sim/feel';
import { DRILLS, drillScore, drillStats } from '../src/career/drills';
import { GAMES } from '../src/career/career';

const N = Number(process.argv[2] ?? 8);
for (const g of GAMES) {
  const def = DRILLS[g];
  const row: string[] = [];
  for (const skill of [0.35, 0.65, 0.9]) {
    const sc: number[] = [];
    let ex = '';
    for (let i = 0; i < N; i++) {
      const r = new Race(100 + i, DEFAULT_FEEL, def.start, true);
      r.skipIntro();
      const bot = new Bot(skill, 7 + i * 13);
      while (r.phase !== 'finished' && r.t < def.limit) {
        if (r.phase === 'racing') bot.drive(r);
        r.step();
        r.events.length = 0;
      }
      const st = drillStats(r, def);
      sc.push(drillScore(g, st));
      if (i === 0) ex = JSON.stringify(st);
    }
    sc.sort((a, b) => a - b);
    row.push(`skill ${skill}: med ${sc[N >> 1]!.toFixed(2)} [${sc[0]!.toFixed(2)}..${sc[N - 1]!.toFixed(2)}]`);
    if (skill === 0.9) row.push(ex);
  }
  console.log(g.padEnd(10), row.join(' | '));
}
