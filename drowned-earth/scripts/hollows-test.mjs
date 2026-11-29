// node scripts/hollows-test.mjs — the Hollows on foot and at checkpoints. Heat stages carry the right labels;
// at 4 stars on foot a squad deploys with a leader, goes to where you were LAST SEEN (not where you are) and
// spreads round it; losing a member calls one backup team; hands on you means an arrest; the Laptop cap holds;
// a witness reports you after a delay unless paid off; a checkpoint scan takes stolen goods and contraband,
// high Standing is waved through; Sergeant Merrow can be bribed, Brann warns you, Dace defects; team AI is cheap.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5196, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=low&agegate=off&time=12&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, H = c.hollowForce, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const tick = async (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { g.update(dt); g.frame++; if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  c.player.mode = 'foot'; c.player.teleport(new V(318, 1, 250)); await tick(20);
  const com = c.state.communities.portage, mk = com.rafts.get('market'), at = (r, x, z) => r.worldPoint(new V(x, r.deck + 0.1, z));
  // 1. heat stages
  const labels = c.heat.cfg.response.map((r) => r.label);
  out.stages = { pass: /patrol boat/i.test(labels[0]) && /pursuit/i.test(labels[1]) && /searchlights/i.test(labels[2]) && /squads/i.test(labels[3]) && /drones.*marshal/i.test(labels[4]) && c.heat.cfg.response[3].squads && c.heat.cfg.response[4].marshal, detail: labels.join(' · ') };
  // 2. a squad at 4 stars on foot: leader, last-seen not current position, spread
  await new Promise((r) => setTimeout(r, 0));
  c.player.teleport(at(mk, 0, 0)); await tick(3);
  c.heat.value = 70; H.disband(); H.lastSeen = at(mk, 4, 3); H.tickSquads(0.4); H.flush();
  const units = H.units.filter((u) => u.alive);
  const leader = units.find((u) => u.leader);
  // hide the player away from them so nobody sees them; the goals should ring the last-seen point
  c.player.teleport(at(mk, -6, -4)); c.input.held.crouch = true; c.time.hour = 0.5; await tick(2); H.tickSquads(0.4);
  const ls = H.lastSeen.clone(), goals = units.map((u) => u.goal.distanceTo(ls));
  const spread = new Set(units.map((u) => Math.round(Math.atan2(u.goal.z - ls.z, u.goal.x - ls.x) * 2))).size;
  out.squad = { pass: units.length >= 3 && !!leader && goals.every((d) => d < 12) && spread >= 2, detail: `${units.length} units (${units.map((u) => u.rk).join(', ')}), leader ${leader?.rk}; goals ${goals.map((d) => d.toFixed(1)).join('/')} m from the last-seen point, ${spread} directions` };
  // 3. backup when one goes down (once)
  const n0 = H.units.filter((u) => u.alive).length; H.hurt(units[units.length - 1], 999); H.tickSquads(0.4); H.flush(); const n1 = H.units.filter((u) => u.alive).length; H.hurt(H.units.find((u) => u.alive && !u.leader) || units[0], 999); H.tickSquads(0.4); H.flush();
  out.backup = { pass: H.state.backup === 1 && n1 >= n0 - 1, detail: `${n0} → one down → ${n1} alive after backup; backups called ${H.state.backup} (cap ${H.d.caps.backup})` };
  // 4. arrest: hands on you
  c.input.held.crouch = false; c.time.hour = 12; await tick(40);
  let caught = null; const orig = c.ix.crime.caught.bind(c.ix.crime); c.ix.crime.caught = (why) => { caught = why; return Promise.resolve('pay'); };
  const u0 = H.units.find((u) => u.alive); H.arrest(u0); await new Promise((r) => setTimeout(r, 10));
  out.arrest = { pass: !!caught && H.units.length === 0, detail: `arrest → caught(${caught}); squad stands down ${H.units.length === 0}` };
  c.ix.crime.caught = orig;
  // 5. the Laptop cap
  c.settings.quality = 'laptop'; c.heat.value = 90; H.disband(); H.deploy(5); H.flush(); H.deploy(5, true); H.flush(); const capped = H.units.length; c.settings.quality = 'low'; H.disband();
  out.cap = { pass: capped <= 4, detail: `${capped} units at 5 stars on Laptop (cap ${H.d.caps.unitsLaptop})` };
  // 6. informants: report after a delay unless paid off
  c.heat.value = 0; H.state.reports = [];
  const odile = com.npcs.find((n) => n.def.id === 'odile');
  H.state.reports.push({ who: 'odile', name: 'Odile', pos: at(mk, 0, 0).toArray(), due: performance.now() / 1000 - 1, weight: 1, done: false });
  H.tickReports(); const reported = c.heat.value;
  c.heat.value = 0; H.state.reports.push({ who: 'dela', name: 'Dela', pos: at(mk, 0, 0).toArray(), due: performance.now() / 1000 - 1, weight: 1, done: false });
  c.inventory.add('scrap', 20, true); H.silence('dela'); H.tickReports(); const silenced = c.heat.value;
  out.informant = { pass: reported > 0 && silenced === 0, detail: `a witness talks: Heat +${reported}; paid off: Heat +${silenced}` };
  // 7. checkpoint: scan takes stolen + contraband; high Standing waved
  c.heat.value = 0; c.ix.crime.state.bounty = 0;
  c.inventory.add('salt', 2, true, { stolen: true }); c.inventory.add('lockpick', 1, true);
  const r1 = H.inspectBoat('search');
  const tier = c.standing.tier; c.standing.tier = 2; const waved = H.stopAt(H.cps[0]); c.standing.tier = tier; c.ui.close?.();
  out.checkpoint = { pass: r1.seized.length >= 2 && !c.inventory.has('lockpick') && (c.inventory.stolen.salt || 0) === 0 && waved === 'waved', detail: `seized ${r1.seized.join(', ')}; fine ${r1.fine}; high Standing → ${waved}` };
  // 8. the three Hollows
  c.heat.value = 35; c.inventory.add('scrap', 40, true); const hv = c.heat.value;
  H.brann(); await new Promise((r) => setTimeout(r, 3000)); const afterBrann = c.heat.value;
  c.heat.value = 35; H.merrow(); await new Promise((r) => setTimeout(r, 3000)); const afterMerrow = c.heat.value;
  H.defect(); H.dace(); await new Promise((r) => setTimeout(r, 3000));
  const owned = c.arms.state.owned.map((w) => w.id || w);
  out.people = { pass: afterBrann < hv && afterMerrow < 35 && H.state.defected && owned.includes('hollow_carbine'), detail: `Brann: Heat ${hv.toFixed(0)} → ${afterBrann.toFixed(0)}; Merrow's bribe: 35 → ${afterMerrow.toFixed(0)}; Dace defected ${H.state.defected}, gave the carbine ${owned.includes('hollow_carbine')}` };
  const npcs = ['brann', 'merrow', 'dace'].map((id) => !!com.npcs.find((n) => n.def.id === id) && !!c.society.agents.get(id));
  out.living = { pass: npcs.every(Boolean), detail: `Brann/Merrow/Dace on the dock with Living-NPC lives: ${npcs.join('/')}` };
  // 9. cost of the team tick
  c.heat.value = 70; c.player.teleport(at(mk, 0, 0)); H.deploy(4); H.flush(); const t0 = performance.now(); for (let i = 0; i < 200; i++) H.tickSquads(0.4); const ms = (performance.now() - t0) / 200; H.disband();
  out.cost = { pass: ms < 3, detail: `${ms.toFixed(2)} ms per squad tick (every 0.4 s)` };
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
