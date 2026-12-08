// Node micro-benchmark of the CPU tunnel path (no browser noise): build vs raster per frame.
// Usage: npx vite-node scripts/bench-node.ts
import { AttractPilot } from '../src/sim/attract';
import { Atmosphere } from '../src/render/atmosphere';
import { drawList } from '../src/render/backends/soft';
import { DisplayList } from '../src/render/displaylist';
import { viewFromPilot } from '../src/render/offline';
import { SoftRaster } from '../src/render/raster';
import { TunnelRenderer } from '../src/render/tunnel';

const W = 195;
const H = 422;
for (const start of [20, 450, 900, 1350, 1800, 2200]) {
  const pilot = new AttractPilot(3, { cruise: 16, boostSpeed: 23, start });
  const tunnel = new TunnelRenderer();
  tunnel.resize(W, H);
  const atmos = new Atmosphere();
  const lists = { main: new DisplayList(), decal: new DisplayList(), glow: new DisplayList() };
  const r = new SoftRaster(W, H);
  let tb = 0;
  let tr = 0;
  let tg = 0;
  const N = 400;
  for (let f = 0; f < N + 60; f++) {
    pilot.step();
    const v = viewFromPilot(pilot);
    const t0 = performance.now();
    lists.main.reset();
    lists.decal.reset();
    lists.glow.reset();
    tunnel.beginFrame(v);
    tunnel.build(lists, false);
    atmos.update(v);
    atmos.draw(tunnel, v, lists.glow, lists.decal, false);
    const t1 = performance.now();
    r.clear(0xff000000);
    drawList(r, lists.main);
    const tm = performance.now();
    drawList(r, lists.decal);
    drawList(r, lists.glow);
    const t2 = performance.now();
    if (f >= 60) {
      tb += t1 - t0;
      tr += t2 - t1;
      tg += t2 - tm;
    }
  }
  console.log(`s=${String(start).padStart(4)}  build ${(tb / N).toFixed(2)} ms  raster ${(tr / N).toFixed(2)} ms  (of which glow/decal ${(tg / N).toFixed(2)})  total ${((tb + tr) / N).toFixed(2)} ms  polys ${tunnel.stats.polys}`);
}
