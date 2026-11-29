// node scripts/towns-test.mjs [--only=perf] — the five raft towns on Laptop:
//  1. residents: each town has 12+ named people (Living NPCs: Society agents) — Portage, Greentide, Rusthold, the
//     Vigil, Lowlight
//  2. budget: standing on each town's main deck at dusk, looking across it, what the renderer drew (calls and
//     triangles, averaged over 6 frames). Fails over 275 calls or 275k triangles ("about 250").
//  3. no overlaps: 40 s of the town's day, no two people closer than 0.45 m for more than 2 s
//  4. boats: a boat at top speed into two rafts of each town from four sides never ends up inside a deck
//  5. no page errors entering any town
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '';
const server = await createServer({ server: { port: 5281, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=laptop&freeze=1&time=19.5&dynres=0&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const TOWNS = (process.argv.find((a) => a.startsWith('--towns=')) || '').split('=')[1]?.split(',') || ['portage', 'greentide_barge', 'rusthold_tender', 'vigil', 'lowlight'];
const out = {};
const perTown = {};
for (const id of TOWNS) {
  const e0 = errs.length;
  perTown[id] = await page.evaluate(async ({ id, ONLY }) => {
    const g = window.__game, c = g.ctx, V = c.player.position.constructor;
    const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
    const loc = c.data.locations.landmarks.find((l) => l.id === id);
    c.time.hour = 19.5; c.player.mode = 'swim'; c.player.teleport(new V(loc.pos[0] + 30, 1, loc.pos[1] + 30));
    let C; for (let i = 0; i < 120 && !(C = c.state.communities[id]); i++) await wait(5);
    if (!C) return { loaded: false };
    await wait(10);
    const def = c.data.rafts.communities[id];
    const main = C.rafts.get((def.platforms.find((p) => p.mooring) || def.platforms[0]).id); main.root.updateMatrixWorld(true);
    // stand on the main deck, a little in from its edge, looking across the town
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of main.rects) { x0 = Math.min(x0, q.x0); x1 = Math.max(x1, q.x1); z0 = Math.min(z0, q.z0); z1 = Math.max(z1, q.z1); }
    const P = main.worldPoint(new V(x0 + 1.2, main.deck + 0.05, (z0 + z1) / 2));
    const T = new V(loc.pos[0], 2, loc.pos[1]);
    c.player.mode = 'foot'; c.player.teleport(P);
    if (!window.__pinUp) { const up = c.player.update.bind(c.player); window.__pinUp = true; c.player.update = (dt) => { up(dt); if (window.__pin) { c.player.position.copy(window.__pin); c.player.velocity?.set(0, 0, 0); } }; }
    window.__pin = P.clone();
    const e = P.clone().setY(P.y + 1.6); c.player.yaw = Math.atan2(-(T.x - e.x), -(T.z - e.z)); c.player.pitch = Math.atan2(T.y - e.y, Math.hypot(T.x - e.x, T.z - e.z)) - 0.05;
    await wait(90);
    const info = c.renderer.info; let calls = 0, tris = 0; for (let i = 0; i < 6; i++) { await wait(1); calls += info.render.calls; tris += info.render.triangles; }
    const residents = C.npcs.length, agents = C.npcs.filter((n) => c.society?.agents.has(n.def.id)).length;
    const r = { loaded: true, calls: Math.round(calls / 6), tris: Math.round(tris / 6), residents, agents };
    if (ONLY === 'diag') {
      const T3 = await import('/node_modules/three/build/three.module.js'); const fr = new T3.Frustum().setFromProjectionMatrix(new T3.Matrix4().multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse));
      const by = {}; c.scene.traverseVisible((o) => { if (!(o.isMesh || o.isPoints || o.isSprite || o.isLine) || !o.geometry) return; if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere(); const sp = o.geometry.boundingSphere?.clone().applyMatrix4(o.matrixWorld); if (sp && o.frustumCulled !== false && !fr.intersectsSphere(sp)) return; let top = o; const path = []; while (top.parent && top.parent !== c.scene) { if (top.name) path.push(top.name); top = top.parent; } const k = (top.name || top.type) + ' > ' + (/^npc:/.test(path[path.length - 2] || '') ? 'npc' : (path.slice(-2, -1).join('/') || o.type)); const t = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position?.count || 0) / 3 * (o.isInstancedMesh ? o.count : 1); by[k] = by[k] || { tris: 0, calls: 0, ex: [] }; if (by[k].ex.length < 4 && /^(Group|community:portage) > (Mesh|Sprite|LineSegments)$/.test(k)) by[k].ex.push(`${o.name || '-'}/${o.parent?.name || '-'}/${o.parent?.parent?.name || '-'}/${o.material?.type}@${Math.round(o.getWorldPosition(new V()).distanceTo(c.player.position))}`); by[k].tris += t; by[k].calls += Array.isArray(o.material) ? o.geometry.groups.length || 1 : 1; });
      const cg = c.scene.getObjectByName('creatures'); r.crit2 = (c.creatures?.list || []).filter((x) => x.body?.group?.visible).map((x) => { let n = 0; x.body.group.traverseVisible((m) => { if (m.isMesh) n++; }); return `${x.kind}/${x.id}:${n}@${Math.round(x.pos.distanceTo(c.player.position))}m`; }); r.crit = cg ? cg.children.filter((o) => o.visible).map((o) => { let n = 0; o.traverseVisible((m) => { if (m.isMesh) n++; }); return `${o.name || o.type}:${n}@${Math.round(o.getWorldPosition(new V()).distanceTo(c.player.position))}m`; }).slice(0, 30) : [];
      r.top = Object.entries(by).sort((a, b) => b[1].calls - a[1].calls).slice(0, 16).map(([k, v]) => `${k}: ${v.calls} calls ${Math.round(v.tris / 1000)}k ${v.ex?.join(' ') || ''}`);
      window.__pin = null; return r;
    }
    if (ONLY === 'perf') { window.__pin = null; return r; }
    // overlaps over 40 s of the town's day (driven directly, fast)
    window.__pin = null; c.time.hour = 11;
    const ov = new Map(); let worst = 0, worstPair = '';
    for (let f = 0; f < 40 * 20; f++) {
      g.update(1 / 20); g.frame++;
      const ppl = C.npcs.filter((n) => n.root.visible && !n.isBody && n.activity !== 'away' && n.activity !== 'sleep');
      for (let a = 0; a < ppl.length; a++) for (let b = a + 1; b < ppl.length; b++) {
        const A = ppl[a], B = ppl[b]; if (A.raft !== B.raft) continue;
        const k = A.def.id + '|' + B.def.id, d = Math.hypot(A.local.x - B.local.x, A.local.z - B.local.z);
        if (d < 0.45) { const v = (ov.get(k) || 0) + 1 / 20; ov.set(k, v); if (v > worst) { worst = v; worstPair = `${A.def.id}/${B.def.id} on ${A.raft.id}`; } } else ov.delete(k);
      }
      if (f % 20 === 0) await new Promise((res) => setTimeout(res, 0));
    }
    r.overlap = +worst.toFixed(1); r.overlapPair = worstPair;
    // boats: the biggest and the smallest raft, four sides, top speed
    const B = c.boat, top = B.type?.stats?.top ?? 12;
    const rafts = [...C.rafts.values()].map((rf) => { let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const q of rf.rects) { a0 = Math.min(a0, q.x0); a1 = Math.max(a1, q.x1); b0 = Math.min(b0, q.z0); b1 = Math.max(b1, q.z1); } return { rf, a0, a1, b0, b1, area: (a1 - a0) * (b1 - b0) }; }).sort((p, q) => q.area - p.area);
    const pickR = [rafts[0], rafts[rafts.length - 1]].filter((x, i, arr) => x && arr.indexOf(x) === i);
    let runs = 0, through = [];
    for (const { rf, a0, a1, b0, b1 } of pickR) for (let k = 0; k < 4; k++) {
      rf.root.updateMatrixWorld(true);
      const centre = rf.worldPoint(new V((a0 + a1) / 2, 0, (b0 + b1) / 2)), a = (k / 4) * Math.PI * 2 + 0.3, dir = new V(Math.cos(a), 0, Math.sin(a));
      const start = centre.clone().addScaledVector(dir, -(Math.min(a1 - a0, b1 - b0) / 2 + 14));
      B.tied = null; c.player.mode = 'boat'; B.engineOff = false; B.pos.set(start.x, B.pos.y, start.z); B.heading = Math.atan2(-dir.x, -dir.z); B.vel.copy(dir).multiplyScalar(top); B.yawRate = 0; B.hull = 100;
      let inside = false;
      for (let i = 0; i < 75; i++) {
        c.input.move.y = 1; c.input.move.x = 0; g.update(1 / 30);
        const inv = rf.root.matrixWorld.clone().invert(), l = B.pos.clone().applyMatrix4(inv);
        if (rf.rects.some((q) => l.x > q.x0 + 0.3 && l.x < q.x1 - 0.3 && l.z > q.z0 + 0.3 && l.z < q.z1 - 0.3)) inside = true;
        if (i % 25 === 0) await new Promise((res) => setTimeout(res, 0));
      }
      runs++; if (inside) through.push(`${rf.id}@${k * 90}°`);
    }
    c.input.move.y = 0; c.player.mode = 'swim';
    r.boatRuns = runs; r.through = through;
    return r;
  }, { id, ONLY });
  perTown[id].errors = errs.slice(e0).length;
  console.error(id, JSON.stringify(perTown[id]));
}
const T = Object.entries(perTown);
out.residents = { pass: T.every(([, r]) => r.loaded && r.residents >= 12 && r.agents >= 12), detail: T.map(([k, r]) => `${k} ${r.residents ?? 0} people (${r.agents ?? 0} living)`).join('; ') };
out.budget = { pass: T.every(([, r]) => r.loaded && r.calls <= 275 && r.tris <= 275000), detail: T.map(([k, r]) => `${k} ${r.calls} calls / ${Math.round((r.tris || 0) / 1000)}k tris`).join('; ') };
if (ONLY !== 'perf') {
  out.overlap = { pass: T.every(([, r]) => r.overlap <= 2), detail: T.map(([k, r]) => `${k} ${r.overlap} s${r.overlap > 2 ? ' (' + r.overlapPair + ')' : ''}`).join('; ') };
  out.boats = { pass: T.every(([, r]) => r.boatRuns > 0 && !r.through.length), detail: T.map(([k, r]) => `${k} ${r.boatRuns} runs${r.through?.length ? ' THROUGH ' + r.through.join(',') : ''}`).join('; ') };
}
out.errors = { pass: T.every(([, r]) => !r.errors), detail: T.map(([k, r]) => `${k} ${r.errors}`).join('; ') + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : '') };
let fails = 0;
for (const [k, r] of Object.entries(out)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
