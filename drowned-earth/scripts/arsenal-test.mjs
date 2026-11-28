// node scripts/arsenal-test.mjs — 30–40 weapons, every one builds (fictional names, no real brands), a starter
// weapon within reach of where a new game starts, every world weapon lies somewhere reachable, vendors in
// Portage and Rusthold have signs and stock, picking a weapon up arms you, and throwables do their jobs
// (a noisemaker pulls a Hollow search to where it lands; smoke hides you).
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5201, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=low&agegate=off&time=12&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, W = c.data.weapons, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { g.update(1 / 30); g.frame++; if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  const start = c.player.position.clone();
  await tick(10);
  // 1. count + builds + names
  const all = [...Object.entries(W.melee), ...Object.entries(W.ranged), ...Object.entries(W.throwables)];
  const { buildWeapon } = await import('/src/weapons/WeaponKit.js');
  let built = 0, failed = [];
  for (const [id, d] of [...Object.entries(W.melee).map((x) => [...x, 'melee']), ...Object.entries(W.ranged).map((x) => [...x, 'ranged'])]) { try { const m = buildWeapon(x0(id), d, Object.fromEntries(Object.entries(d.slots || {}).map(([k, o]) => [k, o[0]])), W.styles, x2(id)); if (m.children.length) built++; } catch (e) { failed.push(id + ': ' + e.message); } }
  function x0(id) { return id; } function x2(id) { return W.melee[id] ? 'melee' : 'ranged'; }
  const brands = /\b(glock|beretta|colt|remington|winchester|mossberg|ruger|smith|wesson|sig|kalash|ak-?47|ar-?15|m16|uzi|browning|benelli|walther|h&k|heckler)\b/i;
  const branded = all.filter(([, d]) => brands.test(d.name + ' ' + (d.desc || '')));
  out.count = { pass: all.length >= 30 && all.length <= 40 && built === Object.keys(W.melee).length + Object.keys(W.ranged).length && !failed.length && !branded.length, detail: `${all.length} weapons (${Object.keys(W.melee).length} melee, ${Object.keys(W.ranged).length} ranged, ${Object.keys(W.throwables).length} throwables); ${built} built; failures ${failed.length}; real brand names ${branded.length}` };
  // 2. a starter near the start
  const items = c.ix.items.loose.filter((it) => c.ix.items.def(it.id)?.cat === 'weapon');
  const starter = items.find((it) => it.sid === 'wpn:starter');
  const dStart = starter ? Math.hypot(starter.x - start.x, starter.z - start.z) : 1e9;
  out.starter = { pass: !!starter && dStart < 25, detail: starter ? `${c.ix.items.def(starter.id).name} ${dStart.toFixed(1)} m from where a new game starts` : 'none' };
  // 3. every world weapon is somewhere you can reach: on a floor or a deck (not floating in mid-air, not under the seabed)
  const bad = [];
  for (const it of items) { const gy = c.collision.groundAt(it.x, it.z, it.y + 1); const water = c.waves.height(it.x, it.z); const ok = (Number.isFinite(gy) && Math.abs(gy - it.y) < 1.2) || it.rl || Math.abs(it.y - water) < 1.2; if (!ok) bad.push(`${it.id}@${it.x.toFixed(0)},${it.z.toFixed(0)} y${it.y.toFixed(1)}`); }
  out.placement = { pass: items.length >= 10 && !bad.length, detail: `${items.length} weapons lying in the world; unreachable: ${bad.join(', ') || 'none'}` };
  // 4. vendors: stock and signs
  c.player.teleport(new V(318, 1, 250)); await tick(80);
  const vend = Object.entries(W.vendors).map(([vid, v]) => { const stock = all.filter(([, d]) => d.sold?.includes(vid)).length; const r = c.state.communities?.[v.community]?.rafts.get(v.platform); return { vid, stock, sign: !!r?.root.getObjectByName('vendor:' + vid), loaded: !!r }; });
  out.vendors = { pass: vend.filter((x) => x.loaded).every((x) => x.stock >= 3 && x.sign) && vend.some((x) => x.vid === 'hook_barb' && x.sign), detail: vend.map((x) => `${x.vid}: ${x.stock} for sale${x.loaded ? `, sign ${x.sign}` : ' (raft not loaded here)'}`).join('; ') };
  // 5. picking one up arms you
  const n0 = c.arms.state.owned.length; const it = c.ix.items.drop('gaff_hook', 1, c.player.position.clone().add(new V(0.5, 0, 0))); await tick(3); c.ix.pickup(it);
  out.pickup = { pass: c.arms.state.owned.length === n0 + 1 && c.arms.state.owned.some((w) => (w.id || w) === 'gaff_hook'), detail: `arms ${n0} → ${c.arms.state.owned.length}` };
  // 6. throwables: a noisemaker pulls the search; smoke hides you
  c.inventory.add('noisemaker', 1, true); c.inventory.add('smoke_pot', 1, true);
  c.hollowForce.lastSeen = null; c.arms.throwItem('noisemaker'); await new Promise((r) => setTimeout(r, 800));
  const pulled = !!c.hollowForce.lastSeen;
  c.arms.throwItem('smoke_pot'); await new Promise((r) => setTimeout(r, 800));
  const sm = (c.smokes || [])[0]; if (sm) c.player.teleport(sm.pos.clone().setY(sm.pos.y + 0.5));
  const { inSmoke } = await import('/src/crime/HollowForce.js');
  out.throwables = { pass: pulled && !!sm && inSmoke(c, c.player.position), detail: `noisemaker set the search point ${pulled}; smoke cloud ${!!sm}, standing in it hides you ${sm ? inSmoke(c, c.player.position) : false}` };
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
