import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = process.argv[2];
const server = await createServer({ root: process.cwd(), server: { port: 5293, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=medium&time=12&freeze=1&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const wait = (n) => page.evaluate((n) => new Promise((r) => { const g = window.__game, f0 = g.frame; const t = () => (g.frame - f0 > n ? r() : requestAnimationFrame(t)); t(); }), n);
const info = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor;
  const r = c.state.communities.portage.rafts.get('market');
  c.player.mode = 'foot'; c.player.teleport(r.worldPoint(new V(0, r.deck + 0.05, 2)));
  return true;
});
for (let i = 0; i < 60; i++) { const ok = await page.evaluate(() => !!window.__game.ctx.state.communities.portage.npcs.find((n) => n.def.id === 'odile')?.rig?.human); if (ok) break; await wait(10); }
await page.evaluate(() => {
  const c = window.__game.ctx, V = c.player.position.constructor, n = c.state.communities.portage.npcs.find((x) => x.def.id === 'odile');
  c.arms.holster(); const tr = c.society.agents.get(n.def.id)?.traits; if (tr) { tr.courage = 0.4; }   // a frightened stallholder, for the picture
  window.__sr = c.ix.surrender(n); n.surrender += 1000;   // this machine draws ~0.4 fps: keep the 25 s surrender from running out mid-picture
  const p = n.worldPos(new V()), h = n.heading + (n.raft?.root.rotation.y || 0);
  const st = p.clone().add(new V(Math.sin(h) * 2.4, 0.05, Math.cos(h) * 2.4));
  c.player.teleport(st); const up = c.player.update.bind(c.player); c.player.update = (dt) => { up(dt); c.player.position.copy(st); };
  const e = st.clone().setY(st.y + 1.6), t = p.clone().setY(p.y + 0.95);
  c.player.yaw = Math.atan2(-(t.x - e.x), -(t.z - e.z)); c.player.pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z));
});
await wait(4); await page.screenshot({ path: OUT + '-in.png' });
await wait(12); console.log(await page.evaluate(() => { const c = window.__game.ctx, n = c.state.communities.portage.npcs.find((x) => x.def.id === 'odile'); return JSON.stringify({ r: window.__sr, layer: n.forcedLayer, w: n.rig?.gest?.w, want: n.rig?.gest?.want, act: n.activity, detail: n.rig?.detail, lod: n.rig?.human?.lod }); })); await page.screenshot({ path: OUT + '-held.png' });
await page.evaluate(() => { const c = window.__game.ctx, n = c.state.communities.portage.npcs.find((x) => x.def.id === 'odile'); n.surrender = 0; c.ix.endSurrender(n); c.ix.surrendered = null; });
await wait(6); await page.screenshot({ path: OUT + '-out.png' });
await browser.close(); await server.close();
