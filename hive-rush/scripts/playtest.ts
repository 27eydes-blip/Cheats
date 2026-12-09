/**
 * Automated playtest: N races with a human-ish bot (reaction delay, aim noise, dodges hazards it
 * sees, chases pollen, boosts with meter). Reports results, per-hazard hit rates (a hazard that a
 * careful bot cannot dodge is unfair), and the longest stretches where nothing happens (boring).
 *   npx esbuild scripts/playtest.ts --bundle --platform=node --outfile=/tmp/pt.cjs && node /tmp/pt.cjs [races] [skill 0..1]
 */
import { Race } from '../src/sim/race';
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
  let aimX = 0;
  let aimY = 0;
  let react = 0;
  const wantsCut = rnd() < 0.5;
  for (let k = 0; k < 60 * 160 && r.phase !== 'finished'; k++) {
    const c = r.pilot.cur;
    const z = r.zipS;
    // re-plan every ~0.2-0.35 s (reaction time), with aim noise that shrinks with skill
    if (skill < 0) {
      r.step();
      r.events.length = 0;
      continue;
    }
    if (--react <= 0) {
      react = Math.round(12 + rnd() * 9 * (1.2 - skill));
      let tx = c.x;
      let ty = c.y;
      const ahead = ITEMS.filter((it) => it.s > z + 0.5 && it.s < z + 16 && !r.taken[it.id]);
      const haz = ahead.find((it) => isHaz(it) && Math.hypot(it.x - c.x, it.y - c.y) < 1.7);
      const cut = wantsCut ? ahead.find((it) => it.kind === ITEM.shortcut) : undefined;
      const want = ahead.find((it) => it.kind === ITEM.pollen || it.kind === ITEM.ring);
      if (haz && rnd() < skill) {
        // sidestep away from the hazard
        const dx = c.x - haz.x || 0.01;
        const dy = c.y - haz.y;
        const d = Math.hypot(dx, dy) || 1;
        tx = haz.x + (dx / d) * 1.9;
        ty = haz.y + (dy / d) * 1.9;
      } else if (cut) {
        tx = cut.x;
        ty = cut.y;
      } else if (want) {
        tx = want.x;
        ty = want.y;
      }
      aimX = tx + (rnd() - 0.5) * (1 - skill) * 1.2;
      aimY = ty + (rnd() - 0.5) * (1 - skill) * 1.2;
    }
    if (c.open > 0.5) {
      r.dragX += Math.max(-9, Math.min(9, (aimX - c.x) * 12));
      r.dragY += Math.max(-9, Math.min(9, -(aimY - c.y) * 12));
    } else {
      let d = Math.atan2(aimY, aimX) - Math.atan2(c.y, c.x);
      d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
      r.dragX += Math.max(-9, Math.min(9, d * 45));
      const rho = Math.hypot(aimX, aimY) / 0.95;
      r.dragY += Math.max(-4, Math.min(4, (rho - c.rho) * 60));
    }
    r.boostHeld = r.meter > 0.35 || (r.boostHeld && r.meter > 0.05);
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
  return { time: r.finishTime, place: r.place, pollen: r.pollen, hits: r.hits, closes: r.closes, shortcuts: r.shortcuts, hitIds, drafts: r.drafts, slings: r.slings, surges: r.surges, bumps: r.bumps, rivalHits: [...r.rivalHits], rivalCuts: [...r.rivalCuts], order: r.rivalOrder(), rt: [...r.rivalFinish], gaps };
}

const outs: Out[] = [];
for (let i = 0; i < N; i++) outs.push(race(i, SKILL));
const avg = (f: (o: Out) => number): string => (outs.reduce((a, o) => a + f(o), 0) / outs.length).toFixed(1);
console.log(`races ${N} skill ${SKILL}`);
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
