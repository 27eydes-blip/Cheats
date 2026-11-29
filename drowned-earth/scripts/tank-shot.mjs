// node scripts/tank-shot.mjs out.png — the Portage water raft's tote, from a boat ~14 m off
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5294, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=medium&time=14&freeze=1&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const wait = (n) => page.evaluate((n) => new Promise((r) => { const g = window.__game, f0 = g.frame; const t = () => (g.frame - f0 > n ? r() : requestAnimationFrame(t)); t(); }), n);
await page.evaluate(() => { const c = window.__game.ctx, V = c.player.position.constructor, r = c.state.communities.portage.rafts.get('water'); const t = r.worldPoint(new V(-1.2, r.deck + 1, 0)); const P = t.clone().add(new V(9, 0, 7)); P.y = 1.2; c.arms.holster(); c.player.mode = 'boat'; c.boat.tied = null; c.boat.pos.set(P.x, 0, P.z); c.boat.vel.set(0, 0, 0); const e = P.clone().setY(1.9); c.player.yaw = Math.atan2(-(t.x - e.x), -(t.z - e.z)); c.player.pitch = Math.atan2(t.y - e.y, Math.hypot(t.x - e.x, t.z - e.z)); });
await wait(40); await page.screenshot({ path: process.argv[2] });
await browser.close(); await server.close();
