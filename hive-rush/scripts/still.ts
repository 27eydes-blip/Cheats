// Quick node still at exact track positions (no post-FX): for checking events and props.
// npx esbuild scripts/still.ts --bundle --platform=node --outfile=<tmp>.cjs && node <tmp>.cjs <out.png-dir> s1 s2 ...
import { writeFileSync } from 'node:fs';
import { AttractPilot, EXPRS } from '../src/sim/attract';
import { drawList } from '../src/render/backends/soft';
import { DisplayList } from '../src/render/displaylist';
import { viewFromPilot } from '../src/render/offline';
import { SoftRaster } from '../src/render/raster';
import { World } from '../src/render/world';

const [out, ...ss] = process.argv.slice(2);
const W = 195;
const H = 422;
for (const sArg of ss) {
  const target = Number(sArg);
  const world = new World();
  world.resize(W, H);
  const lists = { main: new DisplayList(), decal: new DisplayList(), glow: new DisplayList(), fg: new DisplayList() };
  const p = new AttractPilot(7, { cruise: 18, boostSpeed: 25, start: target - 30 });
  while (p.cur.s < target) p.step();
  const v = viewFromPilot(p);
  world.frame(v, lists, false, EXPRS[p.cur.expr] ?? 'smile');
  const r = new SoftRaster(W, H);
  r.clear(world.clearColor(v.s));
  for (const l of [lists.main, lists.decal, lists.glow, lists.fg]) drawList(r, l);
  writeFileSync(`${out}/s${target}.raw`, Buffer.from(r.buf.buffer));
}
