// node scripts/hl-shots.mjs [out] — four 960×540 shots: a Hollow squad on a deck (masks, coats, rank marks), the
// heavy cutter close up, a vendor's sign and rack, and a night pursuit (light bar, searchlight).
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = process.argv[2] || 'shots/hollows';
fs.mkdirSync(OUT, { recursive: true });
const server = await createServer({ server: { port: 5203, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=medium&freeze=1&time=12&dynres=0');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const settle = (n = 24) => page.evaluate((n) => new Promise((r) => { const g = window.__game; const f0 = g.frame; const t = () => (g.frame - f0 > n ? r() : requestAnimationFrame(t)); t(); }), n);
const shot = async (name) => { await settle(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 600000 }); console.log(name); };
const look = (p) => page.evaluate((p) => { const c = window.__game.ctx, pl = c.player, e = pl.position.clone().setY(pl.position.y + 1.6); const dx = p[0] - e.x, dy = p[1] - e.y, dz = p[2] - e.z; pl.yaw = Math.atan2(-dx, -dz); pl.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }, p);
// 1. a squad on the market raft, standing still, the player looking at them
let p = await page.evaluate(() => {
  const c = window.__game.ctx, V = c.player.position.constructor, r = c.state.communities.portage.rafts.get('market'), H = c.hollowForce;
  const at = (x, z) => r.worldPoint(new V(x, r.deck + 0.05, z));
  c.player.mode = 'foot'; c.player.teleport(at(-3, 3)); c.heat.value = 70; H.disband();
  ['sergeant', 'watcher', 'deckhand'].forEach((rk, i) => { const u = H.makeUnit(rk, at(0.5 + i * 0.9, -0.5 - (i % 2) * 0.6), i === 0, false, i); u.goal = u.pos.clone(); u.mode = 'engage'; H.units.push(u); });
  H.tickSquads = () => {};   // hold them still for the picture
  const t = at(1.4, -0.8); return [t.x, t.y + 1.4, t.z];
});
await settle(40); await look(p); await shot('1-squad');
await page.evaluate(() => { const c = window.__game.ctx; c.hollowForce.disband(); c.heat.value = 0; });
// 2. the heavy cutter, alongside
p = await page.evaluate(() => {
  const c = window.__game.ctx, V = c.player.position.constructor, H = c.hollows;
  c.heat.value = 90; const b = H.responder(); b.setVariant('cutter'); b.setState('blockade'); b.blockHeading = 0.6; b.heading = 0.6;
  c.player.mode = 'boat'; c.boat.pos.set(360, 0, 330); c.boat.tied = null; c.boat.vel.set(0, 0, 0);
  b.pos.set(372, 0, 318); b.update(1 / 30);
  return [b.pos.x, b.pos.y + 1.5, b.pos.z];
});
await settle(30); await look(p); await shot('2-cutter');
// 3. a vendor's sign and rack (Hook & Barb on the Portage dock)
p = await page.evaluate(() => {
  const c = window.__game.ctx, V = c.player.position.constructor, H = c.hollows; c.heat.value = 0; for (const b of H.boats) { b.engaged = false; b.group.visible = false; }
  const v = c.data.weapons.vendors.hook_barb, r = c.state.communities.portage.rafts.get(v.platform);
  c.arms.dressVendors(); const g = r.root.getObjectByName('vendor:hook_barb'); const wp = g.getWorldPosition(new V());
  c.player.mode = 'foot'; c.player.teleport(r.worldPoint(new V(v.at[0], r.deck + 0.05, v.at[1] + 1.6)));
  return [wp.x, wp.y + 0.8, wp.z];
});
await settle(30); await look(p); await shot('3-vendor');
// 4. night pursuit: a pursuit boat with the light bar going and the searchlight on you
p = await page.evaluate(() => {
  const c = window.__game.ctx, H = c.hollows; c.time.hour = 23.4;
  c.player.mode = 'boat'; c.boat.pos.set(360, 0, 330); c.boat.tied = null;
  c.heat.value = 50; const b = H.responder(); b.setVariant('pursuit'); b.pos.set(340, 0, 350); b.heading = Math.atan2(-(360 - 340), -(330 - 350)); b.setState('chase'); b.awareness = 1;
  b.update(1 / 30);
  return [b.pos.x, b.pos.y + 2, b.pos.z];
});
await settle(30); await look(p); await shot('4-night-pursuit');
if (errs.length) console.log('PAGE ERRORS:', errs.slice(0, 4).join(' | '));
await browser.close(); await server.close();
