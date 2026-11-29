// node scripts/firefight-perf.mjs — a firefight on the Laptop preset, with full people: Heat climbs to 4 stars on the
// Portage market (patrol boats, then armed squads on foot), the player fires the Salt King every shot it allows and
// throws punches in between, for 40 game-seconds. Logic only is timed (this machine has no GPU), per frame and per
// system. Fails if any single frame's game logic takes over 50 ms, or on any page error, NaN position or a person
// stuck (no progress) for over 10 s.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5295, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = [], warns = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await page.goto(server.resolvedUrls.local[0] + '?skipintro&agegate=off&quality=laptop&time=12&freeze=1&weather=clear');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 400000 });
// get to the market and let its people build (they're built one a frame as you come near)
await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, r = c.state.communities.portage.rafts.get('market');
  c.player.mode = 'foot'; c.player.teleport(r.worldPoint(new V(0, r.deck + 0.05, 1)));
  const wait = (n) => new Promise((res) => { const f0 = g.frame; const t = () => (g.frame - f0 > n ? res() : requestAnimationFrame(t)); t(); });
  for (let i = 0; i < 40 && c.state.communities.portage.npcs.filter((n) => n.raft === r && n.rig?.human).length < 4; i++) await wait(10);
});
const res = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, A = c.arms, V = c.player.position.constructor;
  c.renderer.setAnimationLoop(null);
  const per = [], sys = {}, events = [];
  c.events.on('hollows:deploy', () => events.push('deploy@' + per.length));
  const sk = A.state.owned.findIndex((w) => w.id === 'salt_king'); if (A.state.drawn !== sk) A.draw(sk);
  const ppl = () => c.state.communities.portage.npcs.filter((n) => n.root.visible && !n.dead);
  const stuck = new Map(); let worstStuck = 0, worstWho = '';
  const dt = 1 / 30, N = 40 * 30;
  for (let f = 0; f < N; f++) {
    // Heat climbs ~2.5/s to 4 stars and stays there
    c.heat.value = Math.min(80, (c.heat.value || 0) + 2.5 * dt * 30 / 30);
    // aim at the nearest person and fire whenever the gun is ready; a punch now and then with the gun away
    const t = ppl().sort((a, b) => a.worldPos(new V()).distanceTo(c.player.position) - b.worldPos(new V()).distanceTo(c.player.position))[0];
    if (t) { const e = c.camera.getWorldPosition(new V()), p = t.worldPos(new V()).setY(t.worldPos(new V()).y + 1.2); c.player.yaw = Math.atan2(-(p.x - e.x), -(p.z - e.z)); c.player.pitch = Math.atan2(p.y - e.y, Math.hypot(p.x - e.x, p.z - e.z)); }
    if (f % 90 === 60) { A.holster(); A.cool = 0; A.punch(f % 180 === 60); }
    else if (f % 90 === 75) { A.draw(A.state.owned.findIndex((w) => w.id === 'salt_king')); }
    else if (A.cur && A.cool <= 0) A.fire();
    const t0 = performance.now(); g.update(dt); g.frame++; const ms = performance.now() - t0;
    per.push(ms);
    for (const [k, v] of Object.entries(c.perf?.sysMs || {})) sys[k] = Math.max(sys[k] || 0, v);
    if (f % 30 === 0) {
      for (const n of ppl()) { const d = Math.hypot(n.target.x - n.local.x, n.target.z - n.local.z); const s = stuck.get(n) || { best: d, t: 0, tx: n.target.x }; if (s.tx !== n.target.x || d < 0.3 || d < s.best - 0.15) { s.best = d; s.t = 0; s.tx = n.target.x; } else s.t += 1; stuck.set(n, s); if (s.t > worstStuck && !n.down && !(n.surrender > 0) && n.activity !== 'away') { worstStuck = s.t; worstWho = `${n.def.id} (${n.activity})`; } }
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const sorted = [...per].sort((a, b) => b - a);
  const nan = [...Object.values(c.state.communities)].flatMap((C) => C.npcs).filter((n) => !Number.isFinite(n.local.x + n.local.z)).length
    + (c.hollowForce?.units || []).filter((u) => !Number.isFinite(u.pos.x + u.pos.z)).length;
  const slowFrames = per.map((ms, i) => [ms, i]).filter(([ms]) => ms > 50).slice(0, 8);
  return { avg: per.reduce((a, b) => a + b, 0) / per.length, worst: sorted[0], p99: sorted[Math.floor(per.length / 100)], over50: per.filter((x) => x > 50).length, slowFrames, sys: Object.entries(sys).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v.toFixed(1)}`), stars: c.heat.stars, units: c.hollowForce?.units?.length || 0, boats: (c.hollows?.boats || []).filter((b) => b.engaged).length, nan, worstStuck, worstWho, events };
});
console.log(JSON.stringify(res));
const ok = res.over50 === 0 && !errs.length && res.nan === 0 && res.worstStuck <= 10;
console.log(`${ok ? 'PASS' : 'FAIL'} firefight: ${res.stars}★, ${res.units} Hollows on foot, ${res.boats} boats; logic avg ${res.avg.toFixed(2)} ms, p99 ${res.p99.toFixed(1)}, worst ${res.worst.toFixed(1)} ms, frames over 50 ms ${res.over50}; slowest systems ${res.sys.join(', ')}; NaN ${res.nan}; longest stuck ${res.worstStuck} s ${res.worstWho}`);
if (errs.length) console.log('ERRORS:', errs.slice(0, 5).join(' | '));
await browser.close(); await server.close();
process.exit(ok ? 0 : 1);
