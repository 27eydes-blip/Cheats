// Crowd: keeps raft NPCs from walking into, standing in or sitting on each other. Cheap by design: no per-frame
// raycasts, no path graph. Three pieces:
//  1. Reservations. Before an NPC heads for a spot (a bar stool, a stall, a work spot) it claims it. A taken
//     seat sends it to the nearest free seat of the same family (bar:<id>:seatN), a taken counter/stall puts
//     it in a queue behind (spaced along the spot's facing), anything else to the nearest free ring point.
//  2. Separation. Once per frame, per raft near the player, a 1 m spatial hash of the visible NPCs; each one
//     looks at up to 6 neighbours within 2 m and is pushed out to a body radius (0.3 m each, more when two
//     are talking so a chat stands as a loose circle). People who have arrived and are sitting are anchors:
//     walkers get pushed off them, never the other way. Fixed props (tables, casks, the bargaining pit) are
//     anchors too. The player is a body as well: walkers step off you; if you walk into a seated one you
//     get nudged out instead, so you can't stand inside anybody.
//  3. Stuck handling (in NPC.update via crowd.progress): no progress toward the goal for 1 s → sidestep;
//     3 s → if the player isn't looking, slip to the nearest free spot; 5 s → re-claim (new route);
//     8 s → give up on that goal and take a free spot nearby (never more than ~10 s stuck). Each stuck NPC is noted in the F4 log.
// Laptop: separation only within 30 m of the player (45 m otherwise), and only on rafts with the player near.
import * as THREE from 'three';

export const BODY_R = 0.3;
const CHAT_GAP = 1.0;      // two people talking stand about this far apart (centre to centre)
const MAX_N = 6;           // neighbours looked at per NPC
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Crowd {
  constructor(ctx) {
    this.ctx = ctx;
    this.claims = new Map();   // raft → Map(npc → {x, z, key})
    this.stuckLog = [];
    this.stats = { pushes: 0, overlaps: 0, ms: 0 };
  }
  // ---------------------------------------------------------------- reservations
  raftClaims(raft) { let m = this.claims.get(raft); if (!m) { m = new Map(); this.claims.set(raft, m); } return m; }
  release(npc) { this.claims.get(npc.raft)?.delete(npc); }
  // is (x, z) free of other people's claims (and fixed props)? `gap` = how close another claim may be
  isFree(raft, npc, x, z, gap = BODY_R * 2 + 0.1) {
    for (const [o, c] of this.raftClaims(raft)) if (o !== npc && o.root.visible !== false && Math.hypot(c.x - x, c.z - z) < gap) return false;
    for (const ob of raft.info?.obstacles || []) if (Math.hypot(ob.x - x, ob.z - z) < ob.r + BODY_R) return false;
    return true;
  }
  onDeck(raft, x, z, m = 0.4) { return raft.rects.some((q) => x > q.x0 + m && x < q.x1 - m && z > q.z0 + m && z < q.z1 - m); }
  // the nearest free point on rings around (x, z)
  freeNear(raft, npc, x, z, rMax = 2.4) {
    if (this.isFree(raft, npc, x, z) && this.onDeck(raft, x, z)) return { x, z };
    for (let r = 0.7; r <= rMax; r += 0.45) {
      const n = Math.max(6, Math.round(r * 8)), a0 = (npc.def.id.length * 0.7) % 6.28;
      for (let i = 0; i < n; i++) { const a = a0 + (i / n) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (this.onDeck(raft, px, pz) && this.isFree(raft, npc, px, pz)) return { x: px, z: pz }; }
    }
    return { x, z };
  }
  // claim where `npc` wants to go; returns the point it should actually walk to (and may change its facing)
  claim(npc, x, z, spot) {
    const raft = npc.raft, mine = this.raftClaims(raft);
    const key = spot?.kind || null;
    const taken = (k) => { for (const [o, c] of mine) if (o !== npc && o.root.visible !== false && c.key === k) return true; return false; };
    let p = { x, z }, face = null;
    if (key && taken(key)) {
      const fam = key.replace(/\d+$/, '');
      if (/seat$/.test(fam)) {
        // another free seat in the same bar, nearest first
        const alt = raft.info.spots.filter((s) => s.kind.startsWith(fam) && /\d+$/.test(s.kind) && !taken(s.kind)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
        if (alt) { mine.set(npc, { x: alt.x, z: alt.z, key: alt.kind }); return { x: alt.x, z: alt.z, face: alt.face ?? null, key: alt.kind }; }
      }
      if (/counter|stall|shop|sell|trade|bar$/.test(key)) {
        // a queue: stand behind the one being served, about a body and a half apart
        const f = spot.face ?? 0, bx = -Math.sin(f), bz = -Math.cos(f);
        for (let k = 1; k <= 5; k++) { const qx = x + bx * 0.95 * k + (k % 2 ? 0.12 : -0.12), qz = z + bz * 0.95 * k; if (this.onDeck(raft, qx, qz) && this.isFree(raft, npc, qx, qz)) { mine.set(npc, { x: qx, z: qz, key: key + ':q' + k }); npc.queued = { key, k }; return { x: qx, z: qz, face: f }; } }
      }
      p = this.freeNear(raft, npc, x, z);
    } else if (!this.isFree(raft, npc, x, z)) p = this.freeNear(raft, npc, x, z);
    const k2 = p.x === x && p.z === z ? key : null;
    mine.set(npc, { x: p.x, z: p.z, key: k2 });
    npc.queued = null;
    return { x: p.x, z: p.z, face, key: k2 };
  }
  // fixed props people walk around are raft.info.obstacles (raft-local circles {x, z, r}), pushed by BarKit

  // ---------------------------------------------------------------- stuck handling (called from NPC.update while walking)
  // returns 'side' | 'slip' | 'repath' | 'giveup' | null
  progress(npc, dist, dt) {
    const s = npc.stuck || (npc.stuck = { best: dist, t: 0, side: 0, n: 0 });
    if (dist < s.best - 0.15) { s.best = dist; s.t = 0; return null; }
    s.t += dt;
    if (s.t > 8) { s.t = 0; s.best = 1e9; this.note(npc, 'gave up on its goal'); return 'giveup'; }
    if (s.t > 5 && s.n < 2) { s.n = 2; this.note(npc, 're-routed'); return 'repath'; }
    if (s.t > 3 && s.n < 1) { s.n = 1; return this.unseen(npc) ? 'slip' : 'side'; }
    if (s.t > 1 && s.side <= 0) { s.side = 1.2; return 'side'; }
    return null;
  }
  arrived(npc) { if (npc.stuck) { npc.stuck.t = 0; npc.stuck.best = 1e9; npc.stuck.n = 0; } }
  unseen(npc) {
    const c = this.ctx, p = npc.worldPos(_v), cam = c.camera;
    if (!cam) return true;
    if (p.distanceTo(c.player.position) > 25) return true;
    cam.getWorldDirection(_w);
    return _w.dot(p.sub(cam.position).normalize()) < 0.35;   // well outside the view cone
  }
  note(npc, what) {
    const e = { t: +(performance.now() / 1000).toFixed(1), id: npc.def.id, raft: npc.raft.id, at: [+npc.local.x.toFixed(2), +npc.local.z.toFixed(2)], activity: npc.activity, what };
    this.stuckLog.push(e); if (this.stuckLog.length > 60) this.stuckLog.shift();
    this.ctx.perf?.act?.(`NPC stuck: ${e.id} on ${e.raft} at ${e.at.join(',')} (${e.activity}) — ${what}`);
  }

  // ---------------------------------------------------------------- separation (once per frame per community)
  separate(npcs, dt) {
    const t0 = performance.now(), c = this.ctx, pp = c.player.position;
    const reach = c.settings?.isLight ? 30 : 45;
    const byRaft = new Map();
    for (const n of npcs) {
      if (!n.root.visible || n.isBody || n.activity === 'away' || n.activity === 'sleep') continue;
      if (n.raft.root.position.distanceToSquared(pp) > (reach + 40) ** 2) continue;
      if (n.worldPos(_v).distanceToSquared(pp) > reach * reach) continue;   // far people skip avoidance
      let l = byRaft.get(n.raft); if (!l) byRaft.set(n.raft, (l = [])); l.push(n);
    }
    this.stats.pushes = 0; this.stats.overlaps = 0;
    for (const [raft, list] of byRaft) {
      const grid = new Map(), cell = (x, z) => ((Math.floor(x) + 512) << 10) | (Math.floor(z) + 512);
      for (const n of list) { const k = cell(n.local.x, n.local.z); let b = grid.get(k); if (!b) grid.set(k, (b = [])); b.push(n); }
      const obs = raft.info?.obstacles || [];
      // the player, in this raft's frame
      _w.copy(pp).applyMatrix4(_inv.copy(raft.root.matrixWorld).invert());
      const plx = _w.x, plz = _w.z, playerOn = Math.abs(_w.y - raft.deck) < 1.6;
      for (const n of list) {
        const anchored = n.settled && /sit|sitTalk|talk|sell|trade|work|cook|repair|mend/.test(n.activity || '');
        let px = 0, pz = 0, seen = 0;
        const cx = Math.floor(n.local.x), cz = Math.floor(n.local.z);
        for (let ix = -1; ix <= 1 && seen < MAX_N; ix++) for (let iz = -1; iz <= 1 && seen < MAX_N; iz++) {
          const b = grid.get(((cx + ix + 512) << 10) | (cz + iz + 512)); if (!b) continue;
          for (const o of b) {
            if (o === n || seen >= MAX_N) continue;
            const dx = n.local.x - o.local.x, dz = n.local.z - o.local.z, d = Math.hypot(dx, dz);
            if (d > 2) continue; seen++;
            const talking = (n.manners?.chat?.with === o) || (o.manners?.chat?.with === n);
            const want = talking ? CHAT_GAP : BODY_R * 2 + 0.05;
            if (d >= want) continue;
            if (d < BODY_R * 2 - 0.05) this.stats.overlaps++;
            // two settled people in one spot (a stale claim): the newer arrival finds somewhere else
            if (d < 0.45 && anchored && o.settled && !o.queued && o.def.id > n.def.id) { const p = this.claim(o, o.local.x, o.local.z, null); o.target.set(p.x, raft.deckAt(p.x, p.z), p.z); }
            const oAnch = o.settled && /sit|sitTalk|talk|sell|trade|work|cook|repair|mend/.test(o.activity || '');
            // who gives way: a walker to someone settled; two of a kind share it
            const share = anchored && !oAnch ? 0 : !anchored && oAnch ? 1 : 0.5;
            if (share === 0) continue;
            const ux = d > 1e-3 ? dx / d : Math.sin(n.def.id.length), uz = d > 1e-3 ? dz / d : Math.cos(n.def.id.length);
            px += ux * (want - d) * share; pz += uz * (want - d) * share;
          }
        }
        if (!anchored) for (const ob of obs) {
          const dx = n.local.x - ob.x, dz = n.local.z - ob.z, d = Math.hypot(dx, dz), want = ob.r + BODY_R;
          if (d < want && d > 1e-3) { px += (dx / d) * (want - d); pz += (dz / d) * (want - d); }
        }
        // the player: walkers step off you
        if (playerOn && !anchored) {
          const dx = n.local.x - plx, dz = n.local.z - plz, d = Math.hypot(dx, dz), want = 0.62;
          if (d < want && d > 1e-3) { px += (dx / d) * (want - d); pz += (dz / d) * (want - d); }
        }
        if (px || pz) {
          // ease out over a few frames (no snapping), never off the deck or through a wall line
          const k = Math.min(1, dt * 10), nx = n.local.x + px * k, nz = n.local.z + pz * k;
          if (this.onDeck(raft, nx, nz, 0.3)) { n.local.x = nx; n.local.z = nz; n.local.y = raft.deckAt(nx, nz); n.root.position.copy(n.local); this.stats.pushes++; }
        }
        // a seated person you walk into: you get nudged out instead (you can't stand inside anybody)
        if (playerOn && anchored) {
          const dx = plx - n.local.x, dz = plz - n.local.z, d = Math.hypot(dx, dz), want = 0.55;
          if (d < want && d > 1e-3) {
            _w.set(n.local.x + (dx / d) * want, _w.y, n.local.z + (dz / d) * want).applyMatrix4(raft.root.matrixWorld);
            const k = Math.min(1, dt * 8); pp.x += (_w.x - pp.x) * k; pp.z += (_w.z - pp.z) * k;
          }
        }
      }
    }
    this.stats.ms = performance.now() - t0;
  }
}
const _inv = new THREE.Matrix4();
