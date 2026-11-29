// node scripts/unarmed-test.mjs — fists and the starter hand cannon:
//  1. a jab on a Portage NPC does damage; hooks/kicks knock them down; a bystander sees it; Heat goes up
//  2. children are never targets
//  3. a new game starts holding the Salt King in slot 1; it never runs dry, never jams, the HUD shows ∞;
//     switching the Options toggle off takes it away, on again gives it back
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5271, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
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
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await tick(5);
  // 3 first: a fresh game holds the hand cannon
  const first = A.state.owned[0], drawnAtStart = A.cur?.id;
  const def = c.data.weapons.ranged.salt_king;
  if (A.state.drawn !== 0) A.draw(0); await tick(2);
  let jams = 0; c.events.on('weapon:jam', () => jams++);
  for (let i = 0; i < 40; i++) { A.cool = 0; A.fire(); }
  const loaded = A.cur.loaded, hud = A.hudEl.textContent, condOk = A.cur.cond >= 0.8;
  A.reload(); const stillOk = A.reloadT === 0;
  c.settings.unlimitedAmmo = false; A.starterSync(); const gone = !A.state.owned.some((w) => w.id === 'salt_king');
  c.settings.unlimitedAmmo = true; A.starterSync(); const back = A.state.owned[0]?.id === 'salt_king';
  out.starter = { pass: first?.id === 'salt_king' && drawnAtStart === 'salt_king' && loaded === def.mag && !jams && /∞/.test(hud) && condOk && stillOk && gone && back && !/glock|colt|beretta|desert eagle|smith/i.test(def.name + def.desc), detail: `slot 1 ${first?.id}, held at start ${drawnAtStart}; after 40 shots loaded ${loaded}/${def.mag}, jams ${jams}, HUD "${hud}", condition kept ${condOk}, reload needed ${!stillOk}; toggle off removes it ${gone}, on gives it back ${back}` };
  A.holster(); await tick(2);
  // 1: fists on a Portage NPC with a bystander nearby
  const C = c.state.communities.portage, ppl = C.npcs.filter((n) => n.root.visible && !n.isBody && c.society?.agents.get(n.def.id) && !A.isChild(n));
  // the target: someone with another person within 8 m
  let target = null, by = null;
  for (const n of ppl) { const w = n.worldPos(new V()); const o = ppl.find((m) => m !== n && m.raft === n.raft && m.worldPos(new V()).distanceTo(w) < 8); if (o) { target = n; by = o; break; } }
  if (!target) return { ...out, punch: { pass: false, detail: 'no NPC with a bystander found' } };
  const aim = () => { const p = target.worldPos(new V()); const h = target.heading + (target.raft?.root.rotation.y || 0); const st = p.clone().add(new V(Math.sin(h) * 0.75, 0.05, Math.cos(h) * 0.75)); c.player.mode = 'foot'; c.player.teleport(st); const e = st.clone().setY(st.y + 1.6), t = p.clone().setY(p.y + 1.2); c.player.yaw = Math.atan2(-(t.x - e.x), -(t.z - e.z)); c.player.pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z)); };
  target.override = { from: 0, to: 24, do: 'idle', pos: [target.local.x, target.local.z] };
  aim(); await tick(3); aim(); await tick(2);
  const hits = []; c.events.on('weapon:hit', (h) => hits.push(h));
  const heat0 = c.heat.value, hp0 = target.hp ?? 100;
  c.mode = 'play'; c.ui.panel = null;
  A.stamina = 100; A.cool = 0; A.punch(false); await sleep(200); await tick(2);
  const hp1 = target.hp ?? 100;
  const seen = c.ix.crime.witnesses(c.player.position, { exclude: target }).filter((w) => !w.friend).length;
  let downed = false, tries = 0;
  while (!downed && tries < 12 && !(target.dead)) { tries++; aim(); await tick(1); A.stamina = 100; A.cool = 0; if (tries % 2) A.punch(true); else A.kick(); await sleep(260); await tick(2); downed = target.down > performance.now() / 1000 || target.dead; }
  out.punch = { pass: hits.length > 0 && hp1 < hp0 && downed && seen > 0 && c.heat.value > heat0, detail: `jab: hp ${hp0} → ${Math.round(hp1)} (${hits[0]?.zone || 'no hit'}); knocked down after ${tries} hooks/kicks ${downed}; witnesses ${seen}; Heat ${heat0.toFixed(0)} → ${c.heat.value.toFixed(0)}; hits ${hits.length}` };
  // 2: children
  const kids = C.npcs.filter((n) => A.isChild(n));
  const asTargets = kids.length ? A.targets(50, -1).filter((t) => kids.includes(t.obj)).length : 0;
  out.children = { pass: asTargets === 0, detail: `${kids.length} children in Portage; any of them targetable: ${asTargets}` };
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) fails++; }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
