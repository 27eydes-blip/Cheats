import * as THREE from 'three';
import { LAYER_FX } from '../render/Pipeline.js';

// What each raft town does that the shared raft code doesn't (data: towns.json, made by scripts/gen-towns.py):
//  - hidden things: stashes (containers, some locked), notes, the Vigil's confession booth and its clue;
//  - the Vigil's wrongness: at certain hours every resident stops and slowly turns to face the water; Brother
//    Bede rings the drowned bell; people there remember what you did on other rafts; the Keeper knows more than she
//    should. Dread, never gore; nobody there raises a hand to you unless you start it;
//  - Rusthold's sparks at the anvils, Lowlight's signal lamp blinking codes into the fog.
// All of it is driven from the community's own update (RaftCommunity calls tick), so far towns cost nothing.
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
const pick = (a) => a[Math.floor(Math.random() * a.length)];
// the hours the Vigil turns to the water (start, minutes)
const TURN = [[21, 15], [3, 15], [6, 6], [12, 4]];
// Lowlight's lamp: short-short-long (come in), long-long (patrol), long-short-long (Hollows in the fog)
const CODE = [0.25, 0.25, 0.25, 0.25, 0.9, 1.2, 0.9, 0.3, 0.9, 1.2, 0.9, 0.3, 0.25, 0.3, 0.9, 2.5];

export class Towns {
  constructor(ctx) {
    this.ctx = ctx;
    this.d = ctx.data.towns?.towns || {};
    this.setUp = new Set();
    this.state = { memory: [], confessed: 0, found: {} };
    // what you did, and where: the Vigil hears of it
    const where = () => this.nearestTown();
    ctx.events.on('crime', (e) => this.remember(`${e?.id === 'pickpocket' ? 'lifted a purse' : 'took what wasn\'t yours'}`, where()));
    ctx.events.on('people:subdued', (e) => this.remember(e?.ko ? 'put someone to sleep with a blow from behind' : 'put someone on the deck', where()));
    ctx.events.on('weapon:hit', (e) => { if (e?.kind === 'npc') this.remember('raised your hand to someone', where()); });
    ctx.events.on('killers:solved', () => this.remember('found what was in the dark', where()));
    ctx.events.on('weapon:fire', () => { this.shots = (this.shots || 0) + 1; if (this.shots % 10 === 1) this.remember('fired a gun near people', where()); });
  }
  remember(what, town) { const m = this.state.memory; if (m.length && m[m.length - 1].what === what && m[m.length - 1].town === town) return; m.push({ what, town, day: this.ctx.time.day }); if (m.length > 20) m.shift(); }
  nearestTown() {
    const p = this.ctx.player.position; let best = null, bd = 1e9;
    for (const l of this.ctx.data.locations.landmarks || []) { if (l.kind !== 'raft_community') continue; const d = Math.hypot(p.x - l.pos[0], p.z - l.pos[1]); if (d < bd) { bd = d; best = l; } }
    return bd < 200 ? best?.name || best?.id : 'out on the water';
  }
  townOf(npc) { return npc?.def?.town || null; }

  // ---------------------------------------------------------------- first time a town is built
  setup(id, C) {
    this.setUp.add(id);
    const c = this.ctx, T = this.d[id];
    if (!T) return;
    for (const h of T.hidden || []) {
      const r = C.rafts.get(h.raft); if (!r) continue;
      const at = (v) => r.worldPoint(v.set(h.x, r.deckAt(h.x, h.z) + 0.6, h.z), v);
      if (h.kind === 'stash' && c.ix?.items) {
        const L = c.ix.items.addContainer({ id: 'town:' + h.id, kind: 'stash', label: h.name, owner: null, lock: h.locked ? { kind: 'pick', level: h.locked } : null, items: { ...(h.loot || {}) }, rolled: true });
        c.interact.add({ id: 'town:' + h.id, kind: 'container', mode: 'any', radius: 2.2, pos: at, prompt: () => (L.lock && !L.unlocked ? `Pick the lock: ${h.name}` : `Search ${h.name}`),
          onUse: () => { const first = !this.state.found[h.id]; this.state.found[h.id] = true; c.ix.openContainer(L); if (first && h.onOpen && (!L.lock || L.unlocked)) setTimeout(() => c.ui.whisper(h.onOpen), 600); c.events.emit('town:found', { id: h.id, town: id }); return true; } });
      } else if (h.kind === 'note' || h.kind === 'clue') {
        c.interact.add({ id: 'town:' + h.id, kind: 'log', mode: 'any', radius: 2.2, pos: at, prompt: () => `Read ${h.name}`,
          onUse: () => {
            c.ui.whisper(h.text);
            if (!this.state.found[h.id]) { this.state.found[h.id] = true; c.journal?.note?.(h.text); c.events.emit('town:found', { id: h.id, town: id });
              if (h.flag) c.story?.setFlag(h.flag);
              if (h.kind === 'clue') { const K = c.killers, k = K?.k?.netmaker; if (k?.d) K.giveClue(k, k.d.clues.find((x) => x.kind === 'tide'), { text: h.text }); } }
            return true;
          } });
      } else if (h.kind === 'confession') {
        c.interact.add({ id: 'town:' + h.id, kind: 'npc', mode: 'any', radius: 2.0, pos: at, prompt: () => 'Kneel at the confession booth', onUse: () => { this.confess(); if (!this.state.found[h.id]) { this.state.found[h.id] = true; c.events.emit('town:found', { id: h.id, town: id }); } return true; } });
      }
    }
    // signal lamps (Lowlight): one small point cloud, blinked by the code
    const sig = []; for (const r of C.rafts.values()) for (const s of r.info.signals || []) sig.push({ r, s });
    if (sig.length) {
      const pos = new Float32Array(sig.length * 3), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const m = new THREE.PointsMaterial({ map: c.fx.glowMaterial.map, color: 0xffa040, size: 2.6, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.layers.set(LAYER_FX); c.scene.add(pts);
      this.signals = { sig, pos, geo, m, pts, i: 0, t: 0 };
    }
    // sparks (Rusthold): one point cloud fed from the anvils and the furnace mouth
    const src = []; for (const r of C.rafts.values()) for (const s of r.info.spots) if (s.kind === 'hammer') src.push({ r, x: s.x + 0.9, y: r.deck + 0.8, z: s.z });
    if (src.length) {
      const N = 70, pos = new Float32Array(N * 3).fill(-9999), vel = new Float32Array(N * 3), life = new Float32Array(N);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffa040, size: 0.06, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      pts.frustumCulled = false; pts.layers.set(LAYER_FX); c.scene.add(pts);
      this.sparks = { src, N, pos, vel, life, geo, pts };
    }
    // slow, robed walkers on the Vigil
    for (const n of C.npcs) if (n.def.slow) n.slowK = 0.6;
  }

  // ---------------------------------------------------------------- every frame, from the community's update
  tick(id, C, dt, night, t) {
    if (!C) return;
    if (!this.setUp.has(id)) this.setup(id, C);
    const c = this.ctx, near = C.rafts.values().next().value?.root.position.distanceTo(c.player.position) < 140;
    if (id === 'vigil') this.vigil(C, dt, near);
    if (id === 'rusthold_tender' && this.sparks) this.spark(dt, near);
    if (id === 'lowlight' && this.signals) this.blink(dt, night);
  }
  vigil(C, dt, near) {
    const c = this.ctx, h = c.time.hour;
    const turning = TURN.some(([s, m]) => h >= s && h < s + m / 60);
    if (turning !== this.turning) {
      this.turning = turning;
      for (const n of C.npcs) {
        if (n.def.town !== 'vigil' || !n.root.visible || n.isBody) continue;
        if (turning) {
          // stop, and face out to the water: away from the raft's middle, toward the nearest edge
          n._preTurn = n.override; n._preFace = n.face;
          let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of n.raft.rects) { x0 = Math.min(x0, q.x0); x1 = Math.max(x1, q.x1); z0 = Math.min(z0, q.z0); z1 = Math.max(z1, q.z1); }
          const dx = [n.local.x - x0, x1 - n.local.x], dz = [n.local.z - z0, z1 - n.local.z], m = Math.min(...dx, ...dz);
          const face = m === dx[0] ? -Math.PI / 2 : m === dx[1] ? Math.PI / 2 : m === dz[0] ? Math.PI : 0;
          n.override = { from: 0, to: 24, do: 'watch', pos: [n.local.x, n.local.z] }; n.task = null; n.face = face; n.turnFace = face;
        } else { n.override = n._preTurn || null; n.task = null; n.turnFace = null; }
      }
      if (turning && near) { c.audio?.started && c.audio.synth.bell?.(c.audio.panner(C.rafts.get('vg_bell')?.root.position.clone().setY(18) || c.player.position.clone(), 12, 0.6), 78, 1.4); if (c.player.position.distanceTo(C.rafts.get('vg_cup')?.root.position || c.player.position) < 60) c.ui.whisper(pick(['Everyone on the deck has stopped. They are all looking at the water.', 'The talking stops. Every face turns to the sea, slowly, together.', 'Nobody moves. They are watching the water. You look too. There is nothing there. Probably.'])); }
    }
    // keep them facing out while it lasts (their routine would turn them back)
    if (this.turning) for (const n of C.npcs) if (n.turnFace != null) { n.face = n.turnFace; n.chatFace = null; }
  }
  spark(dt, near) {
    const S = this.sparks; S.pts.visible = near; if (!near) return;
    const h = this.ctx.time.hour, working = h > 6 && h < 21;
    for (let i = 0; i < S.N; i++) {
      S.life[i] -= dt;
      if (S.life[i] <= 0) {
        if (!working || Math.random() < 0.6) { S.pos[i * 3 + 1] = -9999; S.life[i] = 0.2 + Math.random() * 0.5; continue; }
        const s = S.src[i % S.src.length], w = s.r.worldPoint(_v.set(s.x, s.y, s.z), _w);
        S.pos.set([w.x, w.y, w.z], i * 3); S.vel.set([(Math.random() - 0.5) * 2.6, 1 + Math.random() * 1.8, (Math.random() - 0.5) * 2.6], i * 3); S.life[i] = 0.3 + Math.random() * 0.6;
      }
      if (S.pos[i * 3 + 1] < -9000) continue;
      S.vel[i * 3 + 1] -= 9.8 * dt;
      for (let k = 0; k < 3; k++) S.pos[i * 3 + k] += S.vel[i * 3 + k] * dt;
    }
    S.geo.attributes.position.needsUpdate = true;
  }
  blink(dt, night) {
    const S = this.signals; S.t -= dt;
    if (S.t <= 0) { S.i = (S.i + 1) % CODE.length; S.t = CODE[S.i]; }
    const on = S.i % 2 === 0;
    S.sig.forEach((g, k) => { const w = g.r.worldPoint(_v.set(g.s.x, g.s.y, g.s.z), _w); S.pos.set([w.x, on ? w.y : -9999, w.z], k * 3); });
    S.geo.attributes.position.needsUpdate = true;
    S.m.opacity = 0.35 + night * 0.65;
  }

  // ---------------------------------------------------------------- what Vigil people say (Dialogue asks first)
  lineFor(npc) {
    const town = this.townOf(npc); if (town !== 'vigil') return null;
    const c = this.ctx, mem = this.state.memory.filter((m) => m.town !== 'The Vigil'), last = mem[mem.length - 1];
    const keeper = npc.def.id === 'vg_keeper';
    const killersSolved = Object.keys(c.killers?.state?.solved || {}).length;
    const pool = [];
    if (last) pool.push(keeper ? `On ${last.town}, you ${last.what}. The water told me. The water tells me most things.` : `They say you ${last.what}. On ${last.town}. Did it feel like you thought it would?`);
    if (c.ix?.crime?.state.bounty > 0) pool.push(keeper ? `There is a price on you. I could tell them where you are. I won't. Sit down.` : 'Someone is looking for you. They have your face wrong. Not by much.');
    if (killersSolved) pool.push(keeper ? 'You went into the dark place and came back out. Not everyone does. Not everyone should.' : 'You found him. The one who took them. We rang the bell for each of them, you know. Every one.');
    if (c.state.flags?.vigil_killer_clue) pool.push(keeper ? 'You found the rubbing. Good. I left it where someone who looks at the ground would find it.' : 'The spiral points somewhere. Everyone here knows where. Nobody says.');
    pool.push(...(keeper ? ['You came by water. Everyone does, in the end.', 'Your mother — no. I\'m thinking of someone else. Or I\'m not.', 'Have some tea. You will be cold for the rest of the night. That is not a threat. It is the weather.', 'Count the candles on the rail. Count them again on your way out.']
      : ['Do you dream of the water? You will.', 'Have you eaten? Have you slept? Have you counted your fingers today?', 'How many people do you know who have drowned? Take your time.', 'Tea? The cup is warm. Hold it. Hold it longer.', 'Don\'t sit in that chair. Anywhere else. Not that one.', 'Do you hear the humming? No? Good. Good.', 'You walk like someone who has been followed.']));
    return pick(pool);
  }
  confess() {
    const c = this.ctx, mem = this.state.memory, n = ++this.state.confessed;
    const said = mem.length ? mem[Math.floor(Math.random() * mem.length)] : null;
    const answers = said
      ? [`A voice behind the screen, very close: "You ${said.what}. On ${said.town}. Say it out loud." You didn't say anything. It knows anyway.`, `"We forgive you," says the voice, "for ${said.what}." It sounds like more than one person. It sounds like it is smiling.`, `Through the screen, something breathes for a long time. Then: "On ${said.town}. Yes. We saw."`]
      : ['A voice behind the screen: "You haven\'t done anything yet. That\'s all right. You will."', '"Nothing to confess?" Something taps the screen, twice. "Come back when there is."', 'You kneel. Nobody speaks. After a while, very softly, someone on the other side starts to hum.'];
    c.ui.whisper(answers[(n - 1) % answers.length]);
    c.audio?.started && c.audio.synth.breath(c.audio.master);
  }
  toJSON() { return this.state; }
  load(o) { this.state = { memory: [], confessed: 0, found: {}, ...(o || {}) }; }
}
