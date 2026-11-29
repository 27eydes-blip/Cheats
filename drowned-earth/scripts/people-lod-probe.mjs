// node scripts/people-lod-probe.mjs — what a person's triangles are made of (per mesh), in the Fermentary on Laptop
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5261, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=laptop&freeze=1&time=20&dynres=0&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
const r = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, b = c.nightlife.bars.fermentary;
  const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
  const loc = Object.values(c.data.locations).flat().find((l) => l?.id === b.community);
  c.player.mode = 'foot'; c.player.teleport(new V(loc.pos[0], 3, loc.pos[1]));
  let raft; for (let i = 0; i < 60 && !(raft = c.state.communities[b.community]?.rafts.get(b.platform)); i++) await wait(5);
  await wait(10); raft.root.updateMatrixWorld(true);
  c.player.mode = 'foot'; c.player.teleport(raft.worldPoint(new V(0, raft.deck + 0.05, 2))); const P0 = c.player.position.clone(); const up0 = c.player.update.bind(c.player); c.player.update = (dt) => { up0(dt); c.player.position.copy(P0); c.player.velocity?.set(0, 0, 0); };
  await wait(30);
  for (let i = 0; i < 120 && c.state.communities[b.community].npcs.filter((n) => n.raft === raft && n.rig?.human).length < 7; i++) await wait(10);
  const out = [{ npcs: c.state.communities[b.community].npcs.length, onRaft: c.state.communities[b.community].npcs.filter((n) => n.raft === raft).length, rigs: c.state.communities[b.community].npcs.filter((n) => n.rig).length, humans: !!c.humans, frame: g.frame, sample: c.state.communities[b.community].npcs.slice(0, 4).map((n) => ({ id: n.def.id, wants: n.wantsHuman, rig: typeof n.rig, vis: n.root.visible, act: n.activity, d: +n.worldPos(new V()).distanceTo(c.player.position).toFixed(1) })) }];
  for (const n of c.state.communities[b.community].npcs) {
    if (!n.rig?.human || n.raft !== raft) continue;
    const o = {}; n.rig.root.traverse((m) => { if ((m.isMesh || m.isPoints) && m.geometry) { const t = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; const k = (m.name || m.type) + (m.visible ? '' : '(hidden)'); o[k] = (o[k] || 0) + Math.round(t); } });
    out.push({ id: n.def.id, d: +n.worldPos(new V()).distanceTo(c.player.position).toFixed(1), lod: n.rig.human.lod, meshes: o });
  }
  return out;
});
console.log(JSON.stringify(r, null, 1));
await browser.close(); await server.close();
