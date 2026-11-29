// node scripts/bar-perf.mjs [--quality=laptop] — for each bar: stand inside at its busy hour, look at the counter,
// and report the draw calls and triangles of that view (the renderer's own counters, averaged over a few frames).
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Q = (process.argv.find((a) => a.startsWith('--quality=')) || '--quality=laptop').split('=')[1];
const PORT = 5206 + Math.floor(Math.random() * 50);
const server = await createServer({ server: { port: PORT, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + `?skipintro&agegate=off&quality=${Q}&freeze=1&time=21&dynres=0&weather=clear`);
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const out = {};
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];
if (process.argv.includes('--diag')) await page.evaluate(() => { window.__diag = true; });
const ids = ONLY ? ONLY.split(',') : await page.evaluate(() => Object.keys(window.__game.ctx.nightlife.bars));
for (const id of ids) {
  const r = await page.evaluate(async (id) => {
    const g = window.__game, c = g.ctx, V = c.player.position.constructor, b = c.nightlife.bars[id];
    const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
    let raft = c.state.communities[b.community]?.rafts.get(b.platform);
    if (!raft) {
      const loc = Object.values(c.data.locations).flat().find((l) => l?.id === b.community);
      if (loc) { c.player.mode = 'foot'; c.player.teleport(new V(loc.pos[0], 3, loc.pos[1])); }
      for (let i = 0; i < 60 && !raft; i++) { await wait(5); raft = c.state.communities[b.community]?.rafts.get(b.platform); }
    }
    if (!raft) return { skipped: 'not loaded' };
    c.time.hour = b.busy;
    const a = c.nightlife.dressed.get(raft.id)?.anchors.find((x) => x.id === id);
    const P = raft.worldPoint(new V(a.x + 1.5, a.y + 0.05, a.front - 0.7)), T = raft.worldPoint(new V(a.x - 0.5, a.y + 1.4, a.z - a.D / 2 + 0.5));
    c.player.mode = 'foot'; c.player.teleport(P);
    const up = c.player.update.bind(c.player); c.player.update = (dt) => { up(dt); c.player.position.copy(P); c.player.velocity?.set(0, 0, 0); };
    const e = P.clone().setY(P.y + 1.6); c.player.yaw = Math.atan2(-(T.x - e.x), -(T.z - e.z)); c.player.pitch = Math.atan2(T.y - e.y, Math.hypot(T.x - e.x, T.z - e.z));
    await wait(60);
    let calls = 0, tris = 0, n = 0;
    const info = c.renderer.info; const old = info.autoReset;
    for (let i = 0; i < 6; i++) { await wait(1); const s = window.__perf?.last || null; calls += s?.calls ?? info.render.calls; tris += s?.tris ?? info.render.triangles; n++; }
    info.autoReset = old; c.player.update = up;
    if (window.__diag) {
      const T = await import('/node_modules/three/build/three.module.js'); const fr = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse));
      const by = {}; c.scene.traverseVisible((o) => { if (!(o.isMesh || o.isPoints) || !o.geometry) return; if (o.frustumCulled !== false && o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere(); const sp = o.geometry.boundingSphere ? o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld) : null; if (sp && o.frustumCulled !== false && !fr.intersectsSphere(sp)) return; const tri = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); let top = o; const path = []; while (top.parent && top.parent !== c.scene) { if (top.name) path.push(top.name); top = top.parent; } const k = (top.name || top.type) + ' > ' + (path.slice(-2).join('/') || o.name || o.type); by[k] = by[k] || { tris: 0, calls: 0 }; by[k].tris += tri; by[k].calls++; });
      return { calls: Math.round(calls / n), tris: Math.round(tris / n), top: Object.entries(by).sort((a, b) => b[1].calls - a[1].calls).slice(0, 18).map(([k, v]) => `${k}: ${Math.round(v.tris / 1000)}k tris, ${v.calls} calls`) };
    }
    return { calls: Math.round(calls / n), tris: Math.round(tris / n) };
  }, id);
  out[id] = r; console.error(id, JSON.stringify(r));
}
console.log(JSON.stringify({ quality: Q, bars: out, errors: errs.slice(0, 3) }, null, 1));
await browser.close(); await server.close();
