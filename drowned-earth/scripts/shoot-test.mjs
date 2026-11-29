// node scripts/shoot-test.mjs — shooting people:
//  1. every ranged weapon (Salt King included) damages the person it hits (the target, or whoever stands in the line of fire)
//  2. zones: a head shot does more than a torso shot, a leg shot less (and staggers)
//  3. the Salt King kills: death, a short ragdoll fall (the body ends lying down, not snapped), items dropped beside
//     the body, the body stays and can be searched, witnesses react, Heat rises, a bounty if seen
//  4. no page errors, no NaN in NPC positions
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5291, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=low&agegate=off&time=12&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, A = c.arms, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const tick = async (n = 1) => { for (let i = 0; i < n; i++) { g.update(1 / 30); g.frame++; if (i % 15 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  await tick(5);
  const C = c.state.communities.portage;
  const adults = C.npcs.filter((n) => n.root.visible && !n.isBody && !A.isChild(n) && c.society?.agents.get(n.def.id));
  // pick targets that have a bystander within 9 m on the same raft
  const withBystander = adults.filter((n) => adults.some((m) => m !== n && m.raft === n.raft && m.worldPos(new V()).distanceTo(n.worldPos(new V())) < 9));
  const pool = withBystander.length >= 2 ? withBystander : adults;
  const aimAt = (n, height, dist = 2.5) => {
    const p = n.worldPos(new V()); const h = n.heading + (n.raft?.root.rotation.y || 0);
    const st = p.clone().add(new V(Math.sin(h) * dist, 0.05, Math.cos(h) * dist));
    c.player.mode = 'foot'; c.player.teleport(st);
    const e = st.clone().setY(st.y + 1.6), t = p.clone().setY(p.y + height);
    c.player.yaw = Math.atan2(-(t.x - e.x), -(t.z - e.z)); c.player.pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z));
  };
  const hold = (n) => { n.override = { from: 0, to: 24, do: 'idle', pos: [n.local.x, n.local.z] }; n.task = null; };
  // aim from where the camera really ended up (the controller can nudge the player off the spot it was put on)
  const settleAim = async (n, h) => {
    for (let i = 0; i < 3; i++) { aimAt(n, h); await tick(1); }
    for (let i = 0; i < 2; i++) { c.camera.updateMatrixWorld(true); const e = c.camera.getWorldPosition(new V()), t = n.worldPos(new V()); t.y += h; c.player.yaw = Math.atan2(-(t.x - e.x), -(t.z - e.z)); c.player.pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z)); await tick(1); }
    c.camera.updateMatrixWorld(true);
  };
  // a jam (every gun but the Salt King has a small chance) just clicks: clear it and pull again, up to 3 times
  const shoot = (id) => { for (let k = 0; k < 3; k++) { const w = A.cur; A.cool = 0; A.reloadT = 0; A.jammed = false; if (w && w.id === id) { w.loaded = Math.max(w.loaded, 1); w.cond = 1; w.salt = 0; } A.fire(); if (!A.jammed) return; } };
  // 1. every ranged weapon damages (one shot each, torso, at a fresh-hp target)
  const W = c.data.weapons.ranged, target = pool[0]; hold(target);
  // checks 1–2: nobody else in the line of fire (hidden people aren't targets); they come back for the kill check
  const hidden = C.npcs.filter((n) => n !== target && n.root.visible); for (const n of hidden) n.root.visible = false;
  const per = [];
  c.settings.unlimitedAmmo = true; A.starterSync();
  for (const id of Object.keys(W)) {
    if (!A.state.owned.some((w) => w.id === id)) A.give(id);
    const idx = A.state.owned.findIndex((w) => w.id === id);
    if (A.state.drawn !== idx) A.draw(idx);
    await settleAim(target, 1.2);
    target.hp = 1000; target.down = 0; target.stagger = 0; hold(target);
    const hits = []; const off = c.events.on('weapon:hit', (h) => { if (h.kind === 'npc') hits.push(h); });
    shoot(id); await tick(2); off?.();
    per.push({ id, dmg: Math.round(Math.max(1000 - (target.hp ?? 1000), hits.reduce((m, h) => Math.max(m, h.dmg || 0), 0))), zone: (hits[0]?.zone || '-') + (hits[0] && hits[0].id !== target.def.id ? '@' + hits[0].id : '') + (hits.length > 1 ? 'x' + hits.length : '') });
  }
  const noDmg = per.filter((p) => !(p.dmg > 0));
  out.everyWeapon = { pass: !noDmg.length, detail: per.map((p) => `${p.id} ${p.dmg} (${p.zone})`).join(', ') };
  // 2. zones with the Salt King
  const sk = A.state.owned.findIndex((w) => w.id === 'salt_king'); if (A.state.drawn !== sk) A.draw(sk);
  const zoneDmg = {};
  for (const [zone, h] of [['head', 1.62], ['torso', 1.15], ['leg', 0.45]]) {
    target.hp = 1000; target.down = 0; target.stagger = 0; hold(target);
    await settleAim(target, h);
    const hits = []; const off = c.events.on('weapon:hit', (x) => { if (x.kind === 'npc') hits.push(x); });
    shoot('salt_king'); await tick(2); off?.();
    zoneDmg[zone] = { dmg: Math.round(1000 - target.hp), got: (hits[0]?.zone || '-') + (hits[0] && hits[0].id !== target.def.id ? '@' + hits[0].id : ''), stagger: target.stagger > performance.now() / 1000 - 1 || target.down > 0 };
  }
  out.zones = { pass: zoneDmg.head.dmg > zoneDmg.torso.dmg && zoneDmg.torso.dmg > zoneDmg.leg.dmg && zoneDmg.leg.dmg > 0 && zoneDmg.head.got === 'head' && zoneDmg.leg.got === 'leg' && zoneDmg.leg.stagger, detail: Object.entries(zoneDmg).map(([k, v]) => `${k}: ${v.dmg} hp (hit ${v.got}${v.stagger ? ', staggered' : ''})`).join('; ') };
  for (const n of hidden) n.root.visible = true; await tick(2);
  // 3. a kill, start to finish (a different person, with someone watching)
  const victim = pool.find((n) => n !== target && !n.dead && !n.isBody) || adults.find((n) => n !== target && !n.dead); hold(victim);
  c.heat.value = 0; const heat0 = c.heat.value, bounty0 = c.ix.crime.state.bounty, items0 = c.ix.items.loose.length;
  let shots = 0; victim.hp = 100;
  while (!victim.dead && shots < 12) { await settleAim(victim, 1.15); shoot('salt_king'); shots++; await tick(3); }
  const deadAt = victim.dead;
  const rotStart = victim.rig?.root?.rotation.x ?? victim.root.children[0]?.rotation.x ?? 0;
  await tick(45);   // 1.5 s: the fall finishes
  const lying = Math.abs((victim.ragdoll?.pitch ?? 0)) > 1.2;
  const fellOverTime = victim.ragdoll && victim.ragdoll.t > 0.3;
  const dropped = c.ix.items.loose.length - items0;
  const body = c.ix.state.bodies[victim.def.id];
  const cont = body ? c.ix.bodyContainer({ npc: victim }) : null;
  const agent = c.society.agents.get(victim.def.id);
  const reacted = [...c.society.agents.values()].filter((x) => x.memory.some((m) => m.type === 'saw you kill' && m.about === victim.def.id)).length;
  out.kill = { pass: deadAt && shots <= 4 && !!victim.ragdoll && lying && fellOverTime && dropped > 0 && !!body && !!cont && victim.root.visible && agent?.dead && c.heat.value > heat0 && reacted > 0, detail: `dead after ${shots} torso shot(s) ${deadAt}; ragdoll ${!!victim.ragdoll} (lying ${lying}, fell over ${victim.ragdoll?.t?.toFixed(2)} s, started at ${rotStart.toFixed(2)}); items dropped ${dropped}; body kept ${!!body} and searchable ${!!cont}; Living-NPC dead ${agent?.dead}; Heat ${heat0.toFixed(0)} → ${c.heat.value.toFixed(0)}; bounty ${bounty0} → ${c.ix.crime.state.bounty}; bystanders reacting ${reacted}` };
  // 4. no NaN anywhere among Portage people
  const nan = C.npcs.filter((n) => !Number.isFinite(n.local.x + n.local.z) || !Number.isFinite(n.root.position.x));
  out.noNaN = { pass: !nan.length, detail: `${nan.length} people with NaN positions` };
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
