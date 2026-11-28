// node scripts/patrol-boats-test.mjs — Hollow boats: the three variants build (with the detail kit, crew and
// emissive lights, a handful of draw calls each); driven at chase speed into rafts from several angles with
// 200 ms frames they never end up inside a raft and never take more than 20 ms of logic a frame; at most 3 are
// ever out; the right variant for the Heat; far boats drop the detail.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5198, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=low&agegate=off&time=22&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const tick = async (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.update(dt); g.frame++; if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  c.player.mode = 'foot'; c.player.teleport(new V(318, 1, 250)); await tick(20);
  const H = c.hollows;
  // 1. variants build
  const info = {};
  for (const [stars, v] of [[1, 'skiff'], [3, 'pursuit'], [5, 'cutter']]) {
    c.heat.value = c.heat.cfg.stars[stars - 1] + 1; const b = H.responder();
    let meshes = 0, crew = false, emissive = 0; b.hull.traverse((o) => { if (o.isMesh) { meshes++; if (o.material?.isMeshBasicMaterial) emissive++; if (o.material === b.hull.userData.detail.children.find((m) => m.material?.color?.getHex?.() === 0x1a1b1e)?.material) crew = true; } });
    info[v] = { got: b.variant, meshes, emissive, len: b.len }; b.engaged = false; b.group.visible = false;
  }
  out.variants = { pass: info.skiff.got === 'skiff' && info.pursuit.got === 'pursuit' && info.cutter.got === 'cutter' && Object.values(info).every((x) => x.meshes <= 22 && x.emissive >= 3), detail: Object.entries(info).map(([k, x]) => `${k}: ${x.got}, ${x.meshes} meshes (${x.emissive} emissive), ${x.len} m`).join('; ') };
  // 2. into rafts at chase speed with 200 ms frames
  const com = c.state.communities.portage, rafts = ['sleep1', 'water', 'market', 'dock'].map((id) => com.rafts.get(id)).filter(Boolean);
  const b = H.boats[0]; b.engaged = true; b.group.visible = true;
  let inside = 0, worst = 0, runs = 0;
  for (const v of ['skiff', 'pursuit', 'cutter']) {
    b.setVariant(v);
    for (const r of rafts) for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2, ctr = r.root.getWorldPosition(new V());
      b.pos.set(ctr.x + Math.cos(a) * 30, 0, ctr.z + Math.sin(a) * 30); b.heading = Math.atan2(-(ctr.x - b.pos.x), -(ctr.z - b.pos.z)); runs++;
      for (let i = 0; i < 25; i++) {
        const t0 = performance.now(); b.moveToward(ctr, b.vdef.speed, 0.2); worst = Math.max(worst, performance.now() - t0);
        if (c.collision.hullBlocked(b.pos.x, b.pos.z, b.vdef.hull.beam * 0.35)) inside++;
      }
      if (runs % 6 === 0) await new Promise((r2) => setTimeout(r2, 0));
    }
  }
  out.rafts = { pass: inside === 0 && worst < 20, detail: `${runs} runs, 3 variants × 4 rafts × 4 angles at chase speed, 200 ms frames: inside a raft ${inside} frames; worst ${worst.toFixed(1)} ms of logic` };
  // 3. never more than 3 out
  c.heat.value = 99; c.player.mode = 'boat'; for (let i = 0; i < 300; i++) { g.update(1 / 10); g.frame++; if (i % 30 === 0) await new Promise((r2) => setTimeout(r2, 0)); }
  const active = H.boats.filter((x) => x.engaged).length + (c.patrol?.active ? 1 : 0);
  out.cap = { pass: active <= 3, detail: `${active} Hollow boats out at 5 stars` };
  // 4. far boats drop the detail
  const far = H.boats.find((x) => x.engaged) || b; far.pos.copy(c.camera.position).add(new V(400, 0, 0)); far.update(1 / 30);
  out.lod = { pass: far.hull.userData.detail.visible === false, detail: `detail drawn at 400 m: ${far.hull.userData.detail.visible}` };
  c.heat.value = 0;
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
