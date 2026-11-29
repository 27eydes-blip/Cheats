// node scripts/people-lod-test.mjs — people LOD on Laptop:
//  1. per person, the triangles at each level (0 full, 1 medium, 2 low, 3 far) for everyone in the Fermentary;
//     each level must really be cheaper (medium ≤ 60 % of full, low ≤ 25 %, far ≤ 15 %)
//  2. the Laptop ranking: full detail for at most 2 people, medium for at most 4 more
//  3. every bar, at its busy hour, standing inside looking at the counter: what the renderer drew (draw calls and
//     triangles, averaged over 6 frames). Fails if any bar is over 300k triangles.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5262, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=laptop&freeze=1&time=21&dynres=0&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const out = {};
// go to a bar, stand inside at the front looking at the counter; returns the raft and anchor
const goBar = (id) => page.evaluate(async (id) => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, b = c.nightlife.bars[id];
  const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
  let raft = c.state.communities[b.community]?.rafts.get(b.platform);
  if (!raft) {
    const loc = Object.values(c.data.locations).flat().find((l) => l?.id === b.community);
    c.player.mode = 'foot'; c.player.teleport(new V(loc.pos[0], 3, loc.pos[1]));
    for (let i = 0; i < 80 && !(raft = c.state.communities[b.community]?.rafts.get(b.platform)); i++) await wait(5);
  }
  if (!raft) return false;
  await wait(10); raft.root.updateMatrixWorld(true);
  c.time.hour = b.busy;
  const a = c.nightlife.dressed.get(raft.id)?.anchors.find((x) => x.id === id);
  const P = raft.worldPoint(new V(a.x + 1.5, a.y + 0.05, a.front - 0.7)), T = raft.worldPoint(new V(a.x - 0.5, a.y + 1.4, a.z - a.D / 2 + 0.5));
  c.player.mode = 'foot'; c.player.teleport(P);
  if (!window.__pinUp) { const up = c.player.update.bind(c.player); window.__pinUp = true; c.player.update = (dt) => { up(dt); if (window.__pin) { c.player.position.copy(window.__pin); c.player.velocity?.set(0, 0, 0); } }; }
  window.__pin = P.clone();
  const e = P.clone().setY(P.y + 1.6); c.player.yaw = Math.atan2(-(T.x - e.x), -(T.z - e.z)); c.player.pitch = Math.atan2(T.y - e.y, Math.hypot(T.x - e.x, T.z - e.z));
  // wait for the people here to be built
  const C = c.state.communities[b.community];
  for (let i = 0; i < 120 && C.npcs.filter((n) => n.raft === raft && n.root.visible && n.rig?.human).length < C.npcs.filter((n) => n.raft === raft && n.root.visible).length - 1; i++) await wait(10);
  await wait(40);
  return true;
}, id);
// 1 + 2: per-person triangles at each level, and the live ranking
await goBar('fermentary');
const per = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, b = c.nightlife.bars.fermentary, raft = c.state.communities[b.community].rafts.get(b.platform);
  const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
  const ppl = c.state.communities[b.community].npcs.filter((n) => n.raft === raft && n.rig?.human && n.root.visible);
  const live = ppl.filter((n) => n.rig.root.visible).map((n) => n.rig.human.lod);   // only people actually drawn (Laptop draws at most 10)
  const { NPC } = await import('/src/ai/NPC.js'); const V = c.player.position.constructor;
  window.__lodDbg = { R: { t2: NPC.rank.t2, t6: NPC.rank.t6, n: NPC.rank.cur.length }, d: ppl.map((n) => [n.def.id, n.rig.human.lod, +n.worldPos(new V()).distanceToSquared(c.player.position).toFixed(1)]) };
  const tris = (h) => { let t = 0; h.root.traverse((m) => { if (m.isMesh && m.visible && m.geometry) { let o = m, vis = true; while (o) { if (!o.visible) { vis = false; break; } o = o.parent; } if (vis) t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; } }); return t; };
  const calls = (h) => { let n = 0; h.root.traverse((m) => { if (m.isMesh && m.visible) n += Array.isArray(m.material) ? Math.max(1, m.geometry.groups.length) : 1; }); return n; };
  const rows = [];
  for (const n of ppl) {
    const h = n.rig.human, keep = h.lod, row = { id: n.def.id, tris: [], calls: [] };
    for (let l = 0; l < 4; l++) { h.lod = -1; h.setLod(l); row.tris.push(Math.round(tris(h))); row.calls.push(calls(h)); }
    h.lod = -1; h.setLod(keep); rows.push(row);
  }
  await wait(2);
  return { rows, live };
});
const avg = (k) => Math.round(per.rows.reduce((s, r) => s + r.tris[k], 0) / per.rows.length);
const A = [0, 1, 2, 3].map(avg), C = [0, 1, 2, 3].map((k) => +(per.rows.reduce((s, r) => s + r.calls[k], 0) / per.rows.length).toFixed(1));
const ratiosOk = per.rows.every((r) => r.tris[1] <= r.tris[0] * 0.6 && r.tris[2] <= r.tris[0] * 0.25 && r.tris[3] <= r.tris[0] * 0.15);
out.levels = { pass: per.rows.length >= 5 && ratiosOk, detail: `${per.rows.length} people; average triangles full ${A[0]}, medium ${A[1]}, low ${A[2]}, far ${A[3]}; draw calls per person ${C.join(' / ')}${ratiosOk ? '' : ' — ' + per.rows.filter((r) => !(r.tris[1] <= r.tris[0] * 0.6 && r.tris[2] <= r.tris[0] * 0.25 && r.tris[3] <= r.tris[0] * 0.15)).map((r) => r.id + ' ' + r.tris.join('/')).join('; ')}` };
const nFull = per.live.filter((l) => l === 0).length, nMed = per.live.filter((l) => l === 1).length;
const dbg = await page.evaluate(() => JSON.stringify(window.__lodDbg));
out.ranking = { pass: nFull <= 2 && nMed <= 4, detail: (nFull > 2 || nMed > 4 ? dbg + ' ' : '') + `live levels in the Fermentary: ${per.live.join(',')} → full ${nFull} (≤ 2), medium ${nMed} (≤ 4)` };
// 3: every bar
const bars = await page.evaluate(() => Object.keys(window.__game.ctx.nightlife.bars));
const res = {};
for (const id of bars) {
  if (!(await goBar(id))) { res[id] = { skipped: true }; continue; }
  res[id] = await page.evaluate(async () => {
    const g = window.__game, c = g.ctx, info = c.renderer.info;
    const wait = (n) => new Promise((r) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? r() : requestAnimationFrame(t)); t(); });
    let calls = 0, tris = 0; for (let i = 0; i < 6; i++) { await wait(1); calls += info.render.calls; tris += info.render.triangles; }
    return { calls: Math.round(calls / 6), tris: Math.round(tris / 6) };
  });
}
const over = Object.entries(res).filter(([, r]) => r.tris > 300000);
out.bars = { pass: !over.length && Object.values(res).every((r) => !r.skipped), detail: Object.entries(res).map(([k, r]) => `${k} ${r.skipped ? 'not loaded' : `${r.calls} calls / ${Math.round(r.tris / 1000)}k tris`}`).join('; ') };
let fails = 0;
for (const [k, r] of Object.entries(out)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
