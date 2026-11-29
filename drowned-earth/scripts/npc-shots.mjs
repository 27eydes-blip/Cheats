// node scripts/npc-shots.mjs [out] — four 960×540 shots for the NPC-collision + bar-look pass:
// 1. The Fermentary at its busy hour, several people spread through the room
// 2. its counter and bottle shelves close up
// 3. the Portage market at midday (a crowd)
// 4. a table with two people chatting
import { createServer } from 'vite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = process.argv[2] || 'shots/npcfix';
fs.mkdirSync(OUT, { recursive: true });
const server = await createServer({ server: { port: 5204, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=' + (process.env.Q || 'medium') + '&freeze=1&time=20.2&dynres=0&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const settle = (n = 24) => page.evaluate((n) => new Promise((r) => { const g = window.__game; const f0 = g.frame; const t = () => (g.frame - f0 > n ? r() : requestAnimationFrame(t)); t(); }), n);
const shot = async (name) => { await settle(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 600000 }); console.log(name); };
// stand at a raft-local point and look at another; the player is pinned there while the world runs
const stand = (raftSel, from, to) => page.evaluate(({ raftSel, from, to }) => {
  const c = window.__game.ctx, V = c.player.position.constructor;
  const r = raftSel.bar ? (() => { const b = c.nightlife.bars[raftSel.bar]; return c.state.communities[b.community]?.rafts.get(b.platform); })() : c.state.communities[raftSel.comm].rafts.get(raftSel.raft);
  const a = raftSel.bar ? c.nightlife.dressed.get(r.id)?.anchors.find((x) => x.id === raftSel.bar) : null;
  const L = (p) => (a && p.rel ? new V(a.x + p.rel[0], a.y + p.rel[1], (p.front ? a.front : a.z) + p.rel[2]) : new V(p[0], r.deck + p[1], p[2]));
  const P = r.worldPoint(L(from)), T = r.worldPoint(L(to));
  c.player.mode = 'foot'; c.player.teleport(P);
  if (!window.__pin) { const up = c.player.update.bind(c.player); c.player.update = (dt) => { up(dt); if (window.__pin) { c.player.position.copy(window.__pin); c.player.velocity?.set(0, 0, 0); c.player.mode = 'foot'; } }; }
  window.__pin = P.clone();
  const e = P.clone().setY(P.y + 1.6), dx = T.x - e.x, dy = T.y - e.y, dz = T.z - e.z;
  c.player.yaw = Math.atan2(-dx, -dz); c.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return !!r;
}, { raftSel, from, to });
// go to the Greentide barge first so its rafts (and the Fermentary) are built
await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, b = c.nightlife.bars.fermentary;
  const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
  const loc = Object.values(c.data.locations).flat().find((l) => l?.id === b.community);
  c.player.mode = 'foot'; c.player.teleport(new V(loc.pos[0], 3, loc.pos[1]));
  let r; for (let i = 0; i < 80 && !(r = c.state.communities[b.community]?.rafts.get(b.platform)); i++) await wait(5);
  await wait(10); r.root.updateMatrixWorld(true);
});
await settle(40);
// 1. the room, from just inside the front opening, looking back toward the counter
await stand({ bar: 'fermentary' }, { rel: [2.6, 0.05, -0.6], front: true }, { rel: [-1.5, 1.3, -1.2] });
await settle(50); await shot('1-bar-room');
if (process.env.DBG) { console.log(await page.evaluate(async () => { const c = window.__game.ctx, { NPC } = await import('/src/ai/NPC.js'); const V = c.player.position.constructor; const out = []; for (const C of Object.values(c.state.communities)) for (const n of C.npcs) if (n.rig?.human && n.rig.root.visible) out.push([n.def.id, n.rig.human.lod, +n.worldPos(new V()).distanceTo(c.player.position).toFixed(1), n.rig.human.outfit?.visible ?? null]); return JSON.stringify({ R: { t2: NPC.rank.t2, t6: NPC.rank.t6 }, cam: c.camera.position.distanceTo(c.player.position).toFixed(1), out }); })); process.exit(0); }
// 2. counter and shelves close up
await stand({ bar: 'fermentary' }, { rel: [0.6, 0.05, -1.2] }, { rel: [-0.4, 1.4, -2.9] });
await shot('2-counter-shelves');
// 4. a table with two people chatting (before the market, while we're here)
const tbl = await page.evaluate(() => {
  const c = window.__game.ctx, b = c.nightlife.bars.fermentary, r = c.state.communities[b.community].rafts.get(b.platform);
  const a = c.nightlife.dressed.get(r.id).anchors.find((x) => x.id === 'fermentary'), tb = a.tables[1];
  return { rel: [tb.x - a.x + 1.9, 0.05, tb.z - a.z + 1.4], to: { rel: [tb.x - a.x, 0.9, tb.z - a.z] } };
});
await stand({ bar: 'fermentary' }, { rel: tbl.rel }, tbl.to);
await shot('4-table-chat');
// 3. the Portage market at midday
await page.evaluate(() => { const c = window.__game.ctx; c.time.hour = 12.2; const r = c.state.communities.portage.rafts.get('market'); c.player.teleport(r.worldPoint(new c.player.position.constructor(0, r.deck + 1, 0))); });
await settle(60);
await stand({ comm: 'portage', raft: 'market' }, [-6, 0.05, 6], [1, 1.2, -1]);
await settle(50); await shot('3-market-crowd');
if (errs.length) console.log('PAGE ERRORS:', errs.slice(0, 4).join(' | '));
await browser.close(); await server.close();
