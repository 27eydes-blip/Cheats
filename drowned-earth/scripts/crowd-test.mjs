// node scripts/crowd-test.mjs — 20 extra NPCs packed into a small bar (the Fermentary: 11 seats, a counter) and
// then 20 into the Portage market, 5 simulated minutes each. Every 20–40 s each one picks a new spot across the
// room, so they cross paths, queue and fight over seats. Fails if any two people overlap (closer than 0.45 m,
// i.e. bodies inside each other) for more than 2 s at a time, if anyone stays stuck (not at their goal, no
// progress) for more than 10 s, or if two people end up claiming the same seat. Reports the crowd's frame cost.
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const server = await createServer({ server: { port: 5205, hmr: false, watch: { ignored: ['**/*'] } }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(server.resolvedUrls.local[0] + '?skipintro&noassets&nohumans&quality=laptop&agegate=off&time=20&freeze=1');
await page.waitForFunction(() => window.__game?.worldLoaded, null, { timeout: 200000 });
const results = await page.evaluate(async () => {
  const g = window.__game, c = g.ctx, V = c.player.position.constructor, out = {};
  c.renderer.setAnimationLoop(null);
  const { NPC } = await import('/src/ai/NPC.js');
  const tick = async (n, dt = 1 / 20, each) => { for (let i = 0; i < n; i++) { g.update(dt); g.frame++; each?.(i * dt); if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0)); } };
  async function run(label, comm, raftId, pickSpots, hour) {
    c.time.hour = hour;
    const C = c.state.communities[comm] || null;
    let r = C?.rafts.get(raftId);
    if (!r) { // walk over so the community is built
      const b = Object.values(c.nightlife.bars).find((x) => x.platform === raftId);
      return { pass: false, detail: `raft ${raftId} not loaded (${b ? b.community : comm})` };
    }
    c.player.mode = 'foot'; c.player.teleport(r.worldPoint(new V(0, r.deck + 0.05, 0)).add(new V(0, 0, 0)));
    await tick(40);
    const spots = pickSpots(r);
    const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    const mk = [];
    for (let i = 0; i < 20; i++) {
      const s0 = spots[i % spots.length];
      const def = { id: `crowdtest_${label}_${i}`, name: 'Test ' + i, raft: raftId, role: 'patron', spawn: [s0.x + (rng() - 0.5) * 0.4, s0.z + (rng() - 0.5) * 0.4], schedule: [{ from: 0, to: 24, do: i % 3 ? 'talk' : 'sit', at: s0.kind }] };
      const n = new NPC(c, def, r); C.npcs.push(n); mk.push(n);
    }
    const everyone = () => C.npcs.filter((n) => n.raft === r && n.root.visible && n.activity !== 'away' && n.activity !== 'sleep' && !n.isBody);
    const overlapT = new Map(); let worstOverlap = 0, worstPair = '';
    const stuckT = new Map(); let worstStuck = 0, worstWho = '', worstNpc = null;
    let crowdMs = 0, crowdMax = 0, frames = 0, upd = 0;
    const nextMove = new Map(mk.map((n, i) => [n, 20 + (i % 7) * 3]));
    const dt = 1 / 20, N = 5 * 60 * 20;
    for (let f = 0; f < N; f++) {
      const t = f * dt;
      // re-target: a new spot across the room (through the normal path: a task change → claim)
      for (const n of mk) if (t > nextMove.get(n)) { nextMove.set(n, t + 20 + rng() * 20); const s = spots[Math.floor(rng() * spots.length)]; n.def.schedule = [{ from: 0, to: 24, do: rng() < 0.4 ? 'sit' : 'talk', at: s.kind }]; n.task = null; }
      const t0 = performance.now(); g.update(dt); g.frame++; upd += performance.now() - t0;
      crowdMs += c.crowd.stats.ms; crowdMax = Math.max(crowdMax, c.crowd.stats.ms); frames++;
      const ppl = everyone();
      for (let a = 0; a < ppl.length; a++) for (let b = a + 1; b < ppl.length; b++) {
        const A = ppl[a], B = ppl[b], k = A.def.id + '|' + B.def.id;
        const d = Math.hypot(A.local.x - B.local.x, A.local.z - B.local.z);
        if (d < 0.45) { const v = (overlapT.get(k) || 0) + dt; overlapT.set(k, v); if (v > worstOverlap) { worstOverlap = v; worstPair = `${A.def.id} / ${B.def.id} (${A.activity}/${B.activity}) at ${A.local.x.toFixed(1)},${A.local.z.toFixed(1)}`; } }
        else overlapT.delete(k);
      }
      for (const n of ppl) {
        const d = Math.hypot(n.target.x - n.local.x, n.target.z - n.local.z);
        const s = stuckT.get(n) || { best: d, t: 0, tx: n.target.x, tz: n.target.z };
        if (s.tx !== n.target.x || s.tz !== n.target.z || d < 0.2 || d < s.best - 0.15) { s.best = d; s.t = 0; s.tx = n.target.x; s.tz = n.target.z; } else s.t += dt;
        stuckT.set(n, s); if (s.t > worstStuck) { worstStuck = s.t; worstNpc = n; worstWho = `${n.def.id} (${n.activity}) at ${n.local.x.toFixed(1)},${n.local.z.toFixed(1)}, ${d.toFixed(1)} m from goal`; }
      }
      if (f % 20 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    // one person per seat: no two claims on the same key
    const keys = [...(c.crowd.claims.get(r) || new Map()).entries()].filter(([n, cl]) => cl.key && n.root.visible).map(([, cl]) => cl.key);
    const dupSeats = keys.filter((k, i) => keys.indexOf(k) !== i);
    for (const n of mk) { n.raft.root.remove(n.root); C.npcs.splice(C.npcs.indexOf(n), 1); c.crowd.release(n); }
    return { pass: worstOverlap <= 2 && worstStuck <= 10 && !dupSeats.length, detail: `${everyone().length + 20} people for 5 min; longest overlap ${worstOverlap.toFixed(1)} s${worstOverlap > 2 ? ' — ' + worstPair : ''}; longest stuck ${worstStuck.toFixed(1)} s${worstStuck > 10 ? ' — ' + worstWho : ''}; double-booked seats ${dupSeats.length}; crowd cost avg ${(crowdMs / frames).toFixed(3)} ms, max ${crowdMax.toFixed(2)} ms; whole update avg ${(upd / frames).toFixed(2)} ms; stuck notes ${c.crowd.stuckLog.length}`, stuckLog: c.crowd.stuckLog.slice(-5), dbg: worstNpc && worstStuck > 10 ? JSON.stringify({ backoff: worstNpc.backoff, yieldT: worstNpc.yieldT, stuck: worstNpc.stuck, settled: worstNpc.settled, goal: !!worstNpc.manners?.goal, task: worstNpc.task, target: worstNpc.target, local: worstNpc.local, pl: c.player.position, raftPl: worstNpc.raft.root.worldToLocal(c.player.position.clone()), claim: c.crowd.claims.get(worstNpc.raft)?.get(worstNpc) }) : '' };
  }
  // the Fermentary: its seats and counter, plus a few points on the floor
  const fb = c.nightlife.bars.fermentary;
  if (!c.state.communities[fb.community]?.rafts.get(fb.platform)) {   // go to the Greentide barge so it's built
    const loc = c.data.locations.locations?.find?.((l) => l.id === fb.community) || Object.values(c.data.locations).flat().find((l) => l?.id === fb.community);
    c.player.mode = 'foot'; c.player.teleport(new V(loc.pos[0], 3, loc.pos[1]));
    for (let i = 0; i < 400 && !c.state.communities[fb.community]?.rafts.get(fb.platform); i++) await tick(5);
  }
  out.bar = await run('bar', fb.community, fb.platform, (r) => r.info.spots.filter((s) => s.kind.startsWith('bar:fermentary:')).map((s) => ({ ...s })), fb.busy);
  out.market = await run('mkt', 'portage', 'market', (r) => { const s = r.info.spots.filter((x) => !/^bar:/.test(x.kind)); const extra = []; for (let i = 0; i < 12; i++) extra.push({ x: (i % 4 - 1.5) * 2.2, z: (Math.floor(i / 4) - 1) * 2.2, kind: null }); return [...s, ...extra]; }, 12);
  return out;
});
let fails = 0;
for (const [k, r] of Object.entries(results)) { console.log(`${r.pass ? 'PASS' : 'FAIL'} ${k}: ${r.detail}`); if (!r.pass) { fails++; if (r.stuckLog?.length) console.log('  stuck log:', JSON.stringify(r.stuckLog)); if (r.dbg) console.log('  worst:', r.dbg); } }
if (errs.length) { console.log('PAGE ERRORS:', errs.slice(0, 5).join(' | ')); fails++; }
await browser.close(); await server.close();
process.exit(fails ? 1 : 0);
