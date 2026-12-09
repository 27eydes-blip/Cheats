/**
 * Automated playtest: N races with a human-ish bot (reaction delay, aim noise, dodges hazards it
 * sees, chases pollen, boosts with meter). Reports results, per-hazard hit rates (a hazard that a
 * careful bot cannot dodge is unfair), and the longest stretches where nothing happens (boring).
 *   npx esbuild scripts/playtest.ts --bundle --platform=node --outfile=/tmp/pt.cjs && node /tmp/pt.cjs [races] [skill 0..1]
 */
import { Race } from '../src/sim/race';
import { Bot } from '../src/sim/bot';
import { DEFAULT_FEEL } from '../src/sim/feel';
import { HAZARD_KINDS, ITEM, ITEMS, type Item } from '../src/world/items';
import { segmentAt } from '../src/world/track';

const N = Number(process.argv[2] ?? 20);
const SKILL = Number(process.argv[3] ?? 0.8);
const KIND_NAME: Record<number, string> = { [ITEM.drip]: 'drip', [ITEM.geyser]: 'geyser', [ITEM.waspDive]: 'waspDive', [ITEM.chunk]: 'chunk', [ITEM.knock]: 'knock' };
const isHaz = (it: Item): boolean => HAZARD_KINDS.has(it.kind) || it.kind === ITEM.knock;

let seed = 1;
const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);

interface Out {
  pos: number;
  items: number;
  zaps: number;
  tricks: number;
  combo: number;
  score: number;
  boxes: number;
  strips: number;
  time: number;
  place: number;
  pollen: number;
  hits: number;
  closes: number;
  shortcuts: number;
  hitIds: number[];
  drafts: number;
  slings: number;
  surges: number;
  bumps: number;
  rivalHits: number[];
  rivalCuts: number[];
  order: number[];
  rt: number[];
  gaps: { s: number; len: number }[];
}

function race(i: number, skill: number): Out {
  seed = 1000 + i * 77;
  const r = new Race(100 + i, { ...DEFAULT_FEEL }, 0);
  const hitIds: number[] = [];
  let lastEventT = 0;
  const gaps: { s: number; len: number }[] = [];
  const bot = new Bot(skill, seed);
  for (let k = 0; k < 60 * 160 && r.phase !== 'finished'; k++) {
    const z = r.zipS;
    if (skill < 0) {
      r.step();
      r.events.length = 0;
      continue;
    }
    bot.drive(r);
    r.step();
    for (const e of r.events) {
      if (e.type === 'hit') {
        const hit = ITEMS.filter((it) => isHaz(it) && Math.abs(it.s - z) < 3).sort((a, b) => Math.abs(a.s - z) - Math.abs(b.s - z))[0];
        if (hit) hitIds.push(hit.id);
      }
      if (e.type !== 'count' && e.type !== 'boost') {
        if (r.t - lastEventT > 3 && r.phase === 'racing') gaps.push({ s: z, len: r.t - lastEventT });
        lastEventT = r.t;
      }
    }
    r.events.length = 0;
  }
  for (let k = 0; k < 60 * 40 && [...r.rivalFinish].some((t) => !t); k++) r.step();
  return { time: r.finishTime, place: r.place, pollen: r.pollen, hits: r.hits, closes: r.closes, shortcuts: r.shortcuts, hitIds, drafts: r.drafts, slings: r.slings, surges: r.surges, bumps: r.bumps, rivalHits: [...r.rivalHits], rivalCuts: [...r.rivalCuts], pos: r.posChanges, items: r.itemsUsed, zaps: r.zaps, tricks: r.tricks, combo: r.comboBest, score: r.score, boxes: r.boxes, strips: r.stripRides, order: r.rivalOrder(), rt: [...r.rivalFinish], gaps };
}

const outs: Out[] = [];
for (let i = 0; i < N; i++) outs.push(race(i, SKILL));
const avg = (f: (o: Out) => number): string => (outs.reduce((a, o) => a + f(o), 0) / outs.length).toFixed(1);
console.log(`races ${N} skill ${SKILL}`);
console.log(`posChanges ${avg((o) => o.pos)}  items ${avg((o) => o.items)}  boxes ${avg((o) => o.boxes)}  zaps ${avg((o) => o.zaps)}  tricks ${avg((o) => o.tricks)}  strips ${avg((o) => o.strips)}  comboBest ${avg((o) => o.combo)}  score ${avg((o) => o.score)}`);
console.log(`time ${avg((o) => o.time)}s  place ${avg((o) => o.place)}  pollen ${avg((o) => o.pollen)}  hits ${avg((o) => o.hits)}  closes ${avg((o) => o.closes)}  shortcuts ${avg((o) => o.shortcuts)}`);
const places = [0, 0, 0, 0, 0, 0];
for (const o of outs) places[o.place - 1]!++;
console.log(`places 1..6: ${places.join(' ')}`);
console.log(`drafts ${avg((o) => o.drafts)}  slings ${avg((o) => o.slings)}  surges ${avg((o) => o.surges)}  bumps ${avg((o) => o.bumps)}`);
const NAMES = ['VEX', 'TANK', 'JINX', 'RONIN', 'GLITCH'];
const spreads = outs.map((o) => Math.max(...o.rt) - Math.min(...o.rt)).sort((a, b) => a - b);
console.log(`rival finish spread (first to last rival): median ${spreads[Math.floor(N / 2)]!.toFixed(1)} s, range ${spreads[0]!.toFixed(1)}-${spreads[N - 1]!.toFixed(1)} s`);
console.log('rival times', NAMES.map((n, i) => `${n} ${(outs.reduce((a, o) => a + o.rt[i]!, 0) / N).toFixed(1)}`).join(' '));
console.log(
  'rivals (avg rival rank, hazard hits, shortcuts):',
  NAMES.map((n, i) => `${n} ${(outs.reduce((a, o) => a + o.order.indexOf(i) + 1, 0) / N).toFixed(1)}/${(outs.reduce((a, o) => a + o.rivalHits[i]!, 0) / N).toFixed(1)}/${(outs.reduce((a, o) => a + o.rivalCuts[i]!, 0) / N).toFixed(1)}`).join('  '),
);
const byId = new Map<number, number>();
for (const o of outs) for (const id of o.hitIds) byId.set(id, (byId.get(id) ?? 0) + 1);
console.log('hazards hit most (id kind s seg: hits/races):');
for (const [id, n] of [...byId].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
  const it = ITEMS[id]!;
  console.log(`  ${id} ${KIND_NAME[it.kind]} s=${it.s.toFixed(0)} ${segmentAt(it.s).kind}: ${n}/${N}`);
}
const gaps = outs.flatMap((o) => o.gaps).sort((a, b) => b.len - a.len);
console.log('quiet stretches > 3 s (s, seconds):', gaps.slice(0, 10).map((g) => `${g.s.toFixed(0)}m ${g.len.toFixed(1)}s ${segmentAt(g.s).kind}`).join(' | '));
