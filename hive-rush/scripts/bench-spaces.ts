// Per-space CPU cost of a frame (world build + software raster), 195x422, in Node.
// npx esbuild scripts/bench-spaces.ts --bundle --platform=node --outfile=<tmp>.cjs && node <tmp>.cjs
import { AttractPilot, EXPRS } from '../src/sim/attract';
import { drawList } from '../src/render/backends/soft';
import { DisplayList } from '../src/render/displaylist';
import { viewFromPilot } from '../src/render/offline';
import { SoftRaster } from '../src/render/raster';
import { World } from '../src/render/world';
import { SEGMENTS } from '../src/world/track';

const W = 195;
const H = 422;
const world = new World();
world.resize(W, H);
const lists = { main: new DisplayList(), decal: new DisplayList(), glow: new DisplayList(), fg: new DisplayList() };
const r = new SoftRaster(W, H);
const rows: string[] = [];
for (const seg of SEGMENTS) {
  const p = new AttractPilot(7, { cruise: 18, boostSpeed: 25, start: seg.start - 5 });
  const build: number[] = [];
  const rast: number[] = [];
  let cmds = 0;
  for (let f = 0; f < Math.round((seg.len / 18) * 60); f++) {
    p.step();
    const v = viewFromPilot(p);
    for (const l of Object.values(lists)) l.reset();
    const t0 = performance.now();
    world.frame(v, lists, false, EXPRS[p.cur.expr] ?? 'smile');
    const t1 = performance.now();
    r.clear(world.clearColor(v.s));
    for (const l of Object.values(lists)) drawList(r, l);
    const t2 = performance.now();
    if (f > 20) {
      build.push(t1 - t0);
      rast.push(t2 - t1);
      cmds = Math.max(cmds, lists.main.nCmd + lists.glow.nCmd + lists.fg.nCmd + lists.decal.nCmd);
    }
  }
  const q = (a: number[], k: number): string => [...a].sort((x, y) => x - y)[Math.floor(a.length * k)]!.toFixed(2);
  rows.push(`${String(seg.index).padStart(2)} ${seg.kind.padEnd(9)} build p50 ${q(build, 0.5)} p95 ${q(build, 0.95)} | raster p50 ${q(rast, 0.5)} p95 ${q(rast, 0.95)} | cmds ${cmds}`);
}
console.log(rows.join('\n'));
