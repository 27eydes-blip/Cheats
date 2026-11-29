// The Hollows on foot, at checkpoints, and through informants — on top of the boat response in Hollows.js.
//   squads      at Heat 3+ (on a deck or a street) a team goes out: a leader and members of set ranks. They go
//               to where you were LAST SEEN — not where you are — spread around it to flank, sweep, call one
//               backup team if they lose someone, engage when they actually see you, and arrest you if they get
//               hands on you. A Marshal leads at 5 stars. Team AI runs on a slow tick; units are capped.
//   look        grey-black coats, blank faceless masks, a rank mark on the shoulder, glowing lenses on night
//               units, a filtered breath when they're close
//   informants  people who saw a crime report it after a while unless paid to keep quiet (or silenced);
//               a report raises Heat and sends the Hollows to the place, as a tip
//   checkpoints boat stops on key routes: a scan, a short inspection (stolen goods and contraband taken,
//               warrants checked), fines, bribes — Standing decides the tone
//   people      Brann (a raft-born conscript who quietly helps), Sergeant Merrow (bribable), Dace (defects later)
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Person } from '../humans/Person.js';
import { personFor } from '../humans/Roster.js';
import { figure } from '../killers/Lairs.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const inSmoke = (c, p) => (c.smokes || []).some((s) => s.until > performance.now() / 1000 && s.pos.distanceTo(p) < s.r);

let MAT = null;
function mats() {
  return MAT || (MAT = {
    mask: new THREE.MeshStandardMaterial({ color: 0xc9c7c0, roughness: 0.55, metalness: 0.05 }),
    lens: new THREE.MeshBasicMaterial({ color: 0x7fe6ff, toneMapped: false }),
    coat: new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.85 }),
  });
}
// the mask, rank mark and lenses, on any human rig (or a silhouette)
export function dressHollow(root, bones, rank, night) {
  const m = mats();
  const head = bones?.head || root;
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), m.mask);
  mask.scale.set(0.95, 1.18, 0.62); mask.rotation.x = Math.PI / 2; mask.position.set(0, 0.07, 0.07); head.add(mask);
  const lenses = [];
  for (const sx of [-0.035, 0.035]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.014, 10), m.lens); l.position.set(sx, 0.095, 0.142); head.add(l); lenses.push(l); l.visible = !!night; }
  const sh = bones?.['clavicle.R'] || root;
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.06), new THREE.MeshStandardMaterial({ color: new THREE.Color(rank?.mark || '#888'), roughness: 0.6, metalness: 0.4 }));
  mark.position.set(-0.12, 0.05, 0); sh.add(mark);
  return { mask, lenses, mark };
}

export class HollowForce {
  constructor(ctx) {
    this.ctx = ctx;
    this.d = ctx.data.hollows || { ranks: {}, squad: {}, caps: { units: 6, unitsLaptop: 4 }, checkpoints: [], lines: {}, informant: { delay: [30, 60], heat: 8, silence: 8 } };
    this.units = []; this.state = { reports: [], silenced: {}, defected: false, helped: {}, bribed: {}, backup: 0, lastStop: {} };
    this.acc = 0; this.lastSeen = null; this.searchT = 0;
    // stages: the brief's labels on the Heat meter's star responses
    for (const s of this.d.stages || []) { const r = ctx.heat?.cfg.response[s.star - 1]; if (r) { r.label = s.label; if (s.star >= 3) r.loudspeaker = true; if (s.star >= 4) r.squads = true; if (s.star === 5) r.marshal = true; } }
    ctx.events.on('crime', (e) => this.onCrime(e));
    ctx.events.on('people:violence', (e) => { if (e.seen) this.queueReports(this.ctx.player.position.clone(), e.what === 'murder' ? 2 : 1); });
    // a shot is heard: any Hollow (on foot or in a boat) within earshot comes to look — earshot shrinks in rain and wind
    ctx.events.on('weapon:fire', (e) => { const p = ctx.player.position, w = ctx.weather?.cur || {}, R = Math.min(140, (e?.noise || 40) * 1.4) * Math.max(0.4, 1 - (w.rain || 0) * 0.4 - (w.wind || 0) * 0.25); const near = this.units.some((u) => u.alive && u.pos.distanceTo(p) < R) || (ctx.hollows?.boats || []).some((b) => b.engaged && b.pos.distanceTo(p) < R) || (ctx.patrol?.active && ctx.patrol.pos.distanceTo(p) < R); if (near) { this.tip(p); this.heardShot = (this.heardShot || 0) + 1; } });
    this.buildCheckpoints();
    this.registerPeople();
  }
  get cap() { return this.ctx.settings.quality === 'laptop' ? this.d.caps.unitsLaptop : this.d.caps.units; }
  line(kind) { return pick(this.d.lines[kind] || ['…']); }

  // ---------------------------------------------------------------- per frame / slow tick
  update(dt) {
    const c = this.ctx; if (c.mode !== 'play') return;
    // squad members arrive one a frame, never on a frame a townsperson is being built either (shared budget)
    if (this.pending?.length && c.humanBuildFrame !== c.game.frame) {
      const p = this.pending.shift(); c.humanBuildFrame = c.game.frame;
      const u = this.makeUnit(p.rk, p.spawn, p.leader, p.night, p.i); this.units.push(u);
      if (p.announce) this.say(u, 'squadOut');
    }
    for (const u of this.units) this.animate(u, dt);
    this.acc += dt; if (this.acc < 0.4) return; const T = this.acc; this.acc = 0;
    this.tickReports(T);
    this.tickCheckpoints(T);
    this.tickSquads(T);
  }

  // ---------------------------------------------------------------- squads
  onFoot() { const p = this.ctx.player; return p.mode === 'foot' || p.mode === 'climb'; }
  tickSquads(T) {
    const c = this.ctx, stars = c.heat?.stars || 0, p = c.player.position;
    const want = stars >= 3 && this.onFoot() && !c.atmosphere?.underwater;
    // the force's idea of where you are: updated only when someone actually sees you (or a tip comes in)
    const seers = this.units.filter((u) => u.alive && this.sees(u));
    if (seers.length) { this.lastSeen = p.clone(); this.searchT = 0; if (!this.contact) { this.contact = true; this.say(seers[0], 'spotted'); } c.heat?.add(T * 1.5, null); if (c.hollows) { c.hollows.seen = true; c.hollows.seenT = 0; } }
    else if (this.contact) { this.contact = false; const l = this.units.find((u) => u.alive && u.leader) || this.units.find((u) => u.alive); if (l) this.say(l, 'lost'); }
    if (want && !this.units.some((u) => u.alive)) this.deploy(stars);
    if (!want && this.units.length) { this.searchT += T; if (this.searchT > 25 || stars < 3) this.disband(); }
    // backup, once, when a member goes down
    if (want && this.units.some((u) => !u.alive) && this.state.backup < this.d.caps.backup && this.units.filter((u) => u.alive).length < this.cap) { this.state.backup++; const l = this.units.find((u) => u.alive); if (l) this.say(l, 'backup'); this.deploy(stars, true); }
    // orders: flank around the last-seen point; engage on sight; arrest when hands are on you
    const alive = this.units.filter((u) => u.alive);
    alive.forEach((u, i) => {
      const seen = seers.includes(u);
      const ring = this.lastSeen || p;
      if (seen) { u.goal = p.clone().add(_v.set(Math.cos(u.slot) * 3, 0, Math.sin(u.slot) * 3)); u.mode = 'engage'; }
      else { const a = u.slot + this.searchT * 0.15, r = 4 + (i % 3) * 3; u.goal = ring.clone().add(_v.set(Math.cos(a) * r, 0, Math.sin(a) * r)); u.mode = 'search'; this.searchT += 0; }
      u.fireT -= T;
      const d = u.pos.distanceTo(p);
      if (seen && d < u.rank.range && u.fireT <= 0) this.fire(u, d);
      if (d < 1.6 && seen) { u.grab = (u.grab || 0) + T; if (u.grab > 1.2) this.arrest(u); } else u.grab = 0;
    });
    this.searchT += seers.length ? 0 : T;
  }
  sees(u) {
    const c = this.ctx, p = c.player, eye = _v.copy(u.pos).setY(u.pos.y + 1.6), to = _d.copy(p.eye).sub(eye), L = to.length();
    const night = (c.time.out?.night ?? 0) > 0.5, crouch = c.input.held.crouch;
    const R = (night && !p.flashlight ? (u.night ? 26 : 14) : 34) * (crouch ? 0.7 : 1) * (1 - (c.weather?.cur.rain || 0) * 0.25);
    if (L > R) return false;
    if (inSmoke(c, p.position) || inSmoke(c, u.pos)) return false;   // a smoke pot: they can't see through it
    to.normalize();
    if (to.x * Math.sin(u.heading) + to.z * Math.cos(u.heading) < 0.1 && L > 4) return false;
    return c.collision.raycast(eye, to, L) >= L - 0.6;
  }
  deploy(stars, backup = false) {
    const c = this.ctx, ranks = this.d.squad[String(Math.min(5, Math.max(3, stars)))] || ['sergeant', 'deckhand'];
    const centre = (this.lastSeen || c.player.position).clone();
    const room = this.cap - this.units.filter((u) => u.alive).length - (this.pending?.length || 0);
    const list = (backup ? ranks.slice(1, 3) : ranks).slice(0, room);
    const night = (c.time.out?.night ?? 0) > 0.5;
    list.forEach((rk, i) => {
      // come in from 25–35 m away, on something solid
      let spawn = null;
      for (let k = 0; k < 14 && !spawn; k++) { const a = Math.random() * 6.28, r = 25 + Math.random() * 10; const x = centre.x + Math.cos(a) * r, z = centre.z + Math.sin(a) * r; const g = c.collision.groundAt(x, z, centre.y + 6); if (Number.isFinite(g) && g > -2) spawn = new THREE.Vector3(x, g, z); }
      if (!spawn) spawn = centre.clone().add(new THREE.Vector3(20, 0, 0));
      // built one per frame in update() (a full person is tens of ms: a whole squad at once froze the frame)
      (this.pending ||= []).push({ rk, spawn, leader: i === 0 && !backup, night, i, announce: i === 0 && !backup });
    });
    if (!backup) { if (stars >= 5) c.ui.subtitle('Loudspeaker: A Marshal has been assigned. Surrender is still an option. It will not be later.', 4, 'radio'); }
    c.events.emit('hollows:squad', { n: list.length, stars, backup });
  }
  makeUnit(rk, pos, leader, night, i) {
    const c = this.ctx, rank = this.d.ranks[rk] || { hp: 80, dmg: 8, range: 25, acc: 0.5, mark: '#888' };
    let root, person = null, bones = null;
    if (c.humans && !c.params.has('nohumans')) {
      person = new Person(c, c.humans, { ...personFor(`hollow:${rk}:${Math.random().toString(36).slice(2, 7)}`, { presents: Math.random() < 0.35 ? 'f' : 'm', role: 'hollow', palette: 'hollow' }), clothTints: [[0.13, 0.14, 0.16], [0.1, 0.1, 0.11]], hair: null });
      root = person.root; bones = person.human.bone;
    } else { root = figure('hollow'); }
    const dress = dressHollow(root, bones, rank, night);
    root.position.copy(pos); c.scene.add(root);
    const u = { rk, rank, root, person, dress, pos: root.position, heading: 0, hp: rank.hp, alive: true, leader, night, slot: i * 1.7 + Math.random(), fireT: 1 + Math.random(), goal: pos.clone(), mode: 'search', breathT: Math.random() * 3 };
    u.hit = (dmg) => this.hurt(u, dmg);
    return u;
  }
  animate(u, dt) {
    if (!u.alive) return;
    const c = this.ctx, to = _w.copy(u.goal).sub(u.pos).setY(0), d = to.length();
    const speed = u.mode === 'engage' ? 2.6 : 1.8;
    if (d > 0.6) {
      to.normalize(); u.heading = Math.atan2(to.x, to.z);
      const step = Math.min(d, speed * dt), nx = u.pos.x + to.x * step, nz = u.pos.z + to.z * step;
      const g = c.collision.groundAt(nx, nz, u.pos.y + 1.2);
      if (Number.isFinite(g) && Math.abs(g - u.pos.y) < 1.2) { u.pos.x = nx; u.pos.z = nz; u.pos.y += (g - u.pos.y) * Math.min(1, dt * 10); }
    } else if (u.mode === 'engage') { const p = c.player.position; u.heading = Math.atan2(p.x - u.pos.x, p.z - u.pos.z); }
    u.root.rotation.y = u.heading;
    if (u.person) { u.person.doing(d > 0.6 ? (u.mode === 'engage' ? 'run' : 'walk') : 'idle', d > 0.6, u.mode === 'engage' && d <= 0.6 ? 'give' : null); u.person.setSpeed(d > 0.6 ? speed : 0); if (u.pos.distanceTo(c.player.position) < 40) u.person.update(dt, u.mode === 'engage' ? c.camera.position : null); }
    // radio chatter from the squad leader now and then
    if (u.leader) { u.chatT = (u.chatT ?? 4) - dt; if (u.chatT <= 0) { u.chatT = 6 + Math.random() * 6; if (c.audio?.started && u.pos.distanceTo(c.player.position) < 30) c.audio.chatter(u.pos); } }
    // the filtered breath, close up
    u.breathT -= dt; if (u.breathT <= 0) { u.breathT = 2.4 + Math.random(); if (c.audio?.started && u.pos.distanceTo(c.player.position) < 9) c.audio.hollowBreath?.(u.pos); }
  }
  fire(u, d) {
    const c = this.ctx, r = u.rank;
    u.fireT = 1.1 + Math.random() * 0.8;
    const moving = c.player.velocity.length() > 2;
    const hitP = Math.max(0.05, r.acc * (10 / Math.max(10, d)) * (moving ? 0.6 : 1) * (c.input.held.crouch ? 0.8 : 1));
    c.audio?.gunshot?.(u.pos, r.weapon);
    c.events.emit('noise', { pos: u.pos.clone(), level: 1 });
    if (Math.random() < hitP) { c.injury?.hit?.(r.dmg, { source: 'hollow' }); c.events.emit('shake', 0.35); }
  }
  hurt(u, dmg) {
    const c = this.ctx; if (!u.alive) return;
    u.hp -= dmg; this.lastSeen = c.player.position.clone();
    if (u.hp > 0) { u.mode = 'engage'; return; }
    u.alive = false;
    if (u.root) { u.root.rotation.x = -Math.PI / 2; u.root.position.y += 0.15; }
    c.heat?.crime('assault_hollow', `Took down a Hollow ${u.rank.name}`);
    c.heat?.add(20, null);
    if (c.ix?.crime) c.ix.crime.state.bounty += u.rk === 'marshal' ? 200 : 40;
    c.events.emit('hollows:down', { rank: u.rk });
    // what they carried: a baton, and from the sergeants up sometimes the carbine
    if (c.ix?.items) { c.ix.items.drop(['sergeant', 'captain', 'marshal'].includes(u.rk) && Math.random() < 0.35 ? 'hollow_carbine' : 'hollow_baton', 1, u.pos.clone().setY(u.pos.y + 0.1), { owner: 'crew:hollows' }); c.ix.items.drop('round', 3, u.pos.clone().add(new THREE.Vector3(0.4, 0.1, 0.2)), { owner: 'crew:hollows' }); }
    setTimeout(() => { u.root?.removeFromParent(); this.units = this.units.filter((x) => x !== u); }, 20000);
  }
  arrest(u) {
    const c = this.ctx; if (this.arresting) return;
    this.arresting = true; this.say(u, 'arrest');
    const done = () => { this.arresting = false; this.disband(); };
    const p = c.ix?.crime?.caught(c.ix.crime.state.bounty > 0 ? 'murder' : 'arrest');
    if (p?.then) p.then(done); else done();
  }
  // build every waiting squad member now (tests; and the arrest/stand-down paths that need the whole squad)
  flush() { while (this.pending?.length) { const p = this.pending.shift(); const u = this.makeUnit(p.rk, p.spawn, p.leader, p.night, p.i); this.units.push(u); if (p.announce) this.say(u, 'squadOut'); } }
  disband() { for (const u of this.units) u.root?.removeFromParent(); this.units = []; this.pending = []; this.state.backup = 0; this.lastSeen = null; this.contact = false; }
  hittable() { return this.units.filter((u) => u.alive).map((u) => ({ pos: u.pos, alive: true, hit: (d) => this.hurt(u, d) })); }
  say(u, kind) { const t = this.line(kind); this.ctx.ui.subtitle(`${u.rank.name}: ${t}`, 3, 'radio'); this.ctx.audio?.speak?.(u.pos, 1.3, 1, u.rank.pitch); }
  tip(pos) { this.lastSeen = pos.clone(); if (this.ctx.hollows) { this.ctx.hollows.lastKnown.copy(pos); } }

  // ---------------------------------------------------------------- informants
  onCrime(e) {
    if (!e) return;
    if (e.id === 'theft_seen' || e.id === 'robbery' || e.id === 'robbery_shop') this.queueReports(this.ctx.player.position.clone(), e.id.startsWith('robbery') ? 2 : 1);
  }
  queueReports(pos, weight = 1) {
    const c = this.ctx, ws = c.ix?.crime?.witnesses(pos, { range: 22 }).filter((w) => !w.friend) || [];
    const [a, b] = this.d.informant.delay;
    for (const w of ws.slice(0, 3)) {
      if (this.state.reports.some((r) => r.who === w.npc.def.id && !r.done)) continue;
      const loyal = (w.agent?.traits.honesty ?? 0.5) > 0.35 || (w.agent?.attitude ?? 0) < 0;
      if (!loyal) continue;
      this.state.reports.push({ who: w.npc.def.id, name: w.npc.def.name, pos: pos.toArray(), due: performance.now() / 1000 + a + Math.random() * (b - a), weight, done: false });
    }
  }
  tickReports() {
    const c = this.ctx, now = performance.now() / 1000;
    for (const r of this.state.reports) {
      if (r.done || now < r.due) continue;
      r.done = true;
      const npc = c.ix?.crime?.allNPCs().find((n) => n.def.id === r.who);
      if (this.state.silenced[r.who] || !npc || npc.dead) { r.outcome = 'silent'; continue; }
      r.outcome = 'reported';
      c.heat?.add(this.d.informant.heat * r.weight, `${r.name} talked to the Hollows`);
      this.tip(new THREE.Vector3(...r.pos));
      if (c.player.position.distanceTo(new THREE.Vector3(...r.pos)) < 80) c.ui.whisper(`You see ${r.name} at the rail, talking low to a masked figure, and pointing.`);
      c.events.emit('hollows:tip', { who: r.who });
    }
    this.state.reports = this.state.reports.filter((r) => !r.done || now - r.due < 300);
  }
  // pay a witness to keep quiet (from the prompt on them)
  silence(npcId) {
    const c = this.ctx, cost = this.d.informant.silence;
    if (!c.inventory.has('scrap', cost)) { c.ui.toast(`They want ${cost} scrap to forget it.`); return false; }
    c.inventory.remove('scrap', cost); this.state.silenced[npcId] = true;
    c.ui.toast('They pocket it and look at the water. They didn\'t see anything.');
    return true;
  }
  pendingWitness() { const p = this.ctx.player.position; return this.state.reports.find((r) => !r.done && !this.state.silenced[r.who] && this.ctx.ix?.crime?.allNPCs().some((n) => n.def.id === r.who && n.worldPos(_v).distanceTo(p) < 2.6)); }

  // ---------------------------------------------------------------- checkpoints
  buildCheckpoints() {
    const c = this.ctx;
    this.cps = (this.d.checkpoints || []).map((cp) => {
      const g = new THREE.Group(); g.position.set(cp.pos[0], 0, cp.pos[1]); g.rotation.y = cp.heading || 0;
      const buoyM = new THREE.MeshStandardMaterial({ color: 0xc23a2a, roughness: 0.6 }), postM = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7 });
      // merged: one mesh for the buoy line, one for the sign and its pole (2 draw calls per checkpoint)
      const buoys = []; for (let i = -3; i <= 3; i++) { if (i === 0) continue; buoys.push(new THREE.SphereGeometry(0.35, 8, 6).translate(i * 4, 0.1, 0)); }
      g.add(new THREE.Mesh(mergeGeometries(buoys), buoyM));
      g.add(new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(1.6, 0.9, 0.08).translate(-14, 1.6, 0), new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(-14, 0.6, 0)]), postM));
      c.scene.add(g);
      // a Hollow locker on the checkpoint float: locked hard, and very much theirs
      const lockerAt = new THREE.Vector3(-14, 0.6, 1.2).applyMatrix4(g.updateMatrixWorld() || g.matrixWorld);
      if (c.ix?.items) {
        const L = c.ix.items.addContainer({ id: 'hollow_locker:' + cp.id, kind: 'locker', label: 'Hollow locker', owner: 'crew:hollows', lock: { kind: 'pick', level: 0.75 }, items: { hollow_baton: 1, round: 6, bandage: 2 }, rolled: true });
        if (cp.id === 'east_channel') L.items.hollow_carbine = 1;
        c.interact.add({ id: 'ix:c:' + L.id, kind: 'container', mode: 'any', radius: 3, pos: (v) => v.copy(lockerAt), prompt: () => (L.unlocked ? 'Hollow locker' : 'Pick the Hollow locker (theirs)'), onUse: () => { c.ix.openContainer(L); return true; } });
      }
      return { ...cp, g, center: new THREE.Vector3(cp.pos[0], 0, cp.pos[1]) };
    });
  }
  tickCheckpoints() {
    const c = this.ctx; if (c.player.mode !== 'boat' || c.ui.open) return;
    const p = c.boat.pos, now = performance.now() / 1000;
    for (const cp of this.cps) {
      if (cp.center.distanceTo(p) > 28 || (this.state.lastStop[cp.id] || 0) > now - 240) continue;
      this.state.lastStop[cp.id] = now;
      this.stopAt(cp);
    }
  }
  // the stop: Standing decides whether they bother; warrants (Heat, a bounty) turn it into an arrest
  stopAt(cp) {
    const c = this.ctx, st = c.standing, mode = st?.info().patrol;
    c.events.emit('hollows:checkpoint', { id: cp.id });
    if ((st?.shown ?? 7) <= 3 && !(c.ix?.crime?.state.bounty > 0)) { c.ui.subtitle('Loudspeaker: Proceed. Safe waters.', 3, 'radio'); return 'waved'; }
    if ((c.ix?.crime?.state.bounty || 0) > 0 || (c.heat?.stars || 0) >= 3) { c.ui.subtitle('Loudspeaker: That boat is on the list. Cut your engine. Hands on the rail.', 4, 'radio'); c.boat.vel.multiplyScalar(0.2); return c.ix?.crime?.caught('arrest') || 'arrest'; }
    c.boat.vel.multiplyScalar(0.2);
    const sergeant = cp.sergeant && c.data.npcs.npcs.find((n) => n.id === cp.sergeant);
    const insp = { inspect: () => this.inspectBoat(mode), endStop: () => {}, checkpoint: cp, sergeant };
    c.ui.subtitle(`Loudspeaker: ${cp.name}. Engine off. Wrist up. This is a routine scan.`, 4, 'radio');
    c.audio?.play?.('ping');
    if (c.ui.openInspection) c.ui.openInspection(insp);
    return 'inspect';
  }
  // the scan: contraband and stolen goods come off the boat; a fine if anything did
  inspectBoat(mode) {
    const c = this.ctx, inv = c.inventory, hold = c.boatStorage, out = { lines: [], seized: [], fine: 0 };
    const take = (box, label) => { for (const [id, n] of Object.entries(box.items)) { const d = c.data.items.items[id]; if (!d) continue; const stolen = box.stolen?.[id] || 0; const contra = (d.tags || []).includes('contraband') || d.legal === 'contraband'; const k = contra ? n : stolen; if (k > 0) { box.remove(id, k, { stolen: !contra }); out.seized.push(`${d.name}${k > 1 ? ' ×' + k : ''}${label}`); } } };
    take(inv, ''); if (hold) take(hold, ' (hold)');
    if (out.seized.length) { c.heat?.crime('contraband_found', 'Goods seized at a checkpoint'); out.fine = Math.min(inv.count('scrap'), 6 + Math.round((c.heat?.value || 0) / 8)); if (out.fine) inv.remove('scrap', out.fine); }
    out.lines.push(mode === 'seize' ? 'They go through the boat with hooks and lamps. The scanner wand clicks over every box.' : 'A masked Watcher sweeps the scanner wand over the hold, then over you. It clicks twice.');
    out.lines.push(out.seized.length ? `Seized: ${out.seized.join(', ')}.${out.fine ? ` Fined ${out.fine} scrap.` : ''}` : 'Nothing. They wave you on without looking at you.');
    return out;
  }

  // ---------------------------------------------------------------- Brann, Merrow, Dace
  registerPeople() {
    const c = this.ctx;
    c.events.on('talk', (e) => {
      const id = e?.npc;
      if (id === 'brann') this.brann();
      if (id === 'merrow') this.merrow();
      if (id === 'dace') this.dace();
    });
    // a witness who might talk: pay them off
    c.interact.add({ id: 'hl:silence', kind: 'talk', mode: 'foot', radius: 2.6, requireLook: false, priority: 2,
      pos: (v) => { const r = this.pendingWitness(); const n = r && c.ix?.crime?.allNPCs().find((x) => x.def.id === r.who); return n ? n.worldPos(v).setY(n.worldPos(_w).y + 1.2) : v.set(0, -999, 0); },
      enabled: () => !!this.pendingWitness(), prompt: () => { const r = this.pendingWitness(); return r ? `Pay ${r.name} to forget it (${this.d.informant.silence} scrap)` : ''; },
      onUse: () => { const r = this.pendingWitness(); if (r) this.silence(r.who); return true; } });
    c.events.on('killers:solved', () => this.defect());
    c.events.on('fame', (e) => { if (e?.kind === 'legend' && /found out who was behind/.test(e.text || '')) this.defect(); });
  }
  // the conscript: raft-born, hates the mask, tells you where they're sweeping
  brann() {
    const c = this.ctx, day = c.time.day;
    if ((c.heat?.stars || 0) === 0 || this.state.helped[day]) return;
    this.state.helped[day] = true;
    setTimeout(() => { c.ui.subtitle('Brann, very quietly: They\'re sweeping east. Go under the old bridges, west. You didn\'t hear it from me.', 5, 'speech'); c.heat?.add(-Math.min(c.heat.value, 12), null); }, 2800);
  }
  // the sergeant who can be bought — cheaper than a stop, and only once a day
  merrow() {
    const c = this.ctx, day = c.time.day, stars = c.heat?.stars || 0;
    if (!stars || this.state.bribed[day]) return;
    const cost = 8 * stars;
    setTimeout(() => {
      if (!c.inventory.has('scrap', cost)) { c.ui.subtitle(`Sergeant Merrow: Come back with ${cost} scrap and a worse memory.`, 4, 'speech'); return; }
      c.inventory.remove('scrap', cost); this.state.bribed[day] = true; c.heat?.bribe?.(Math.min(3, stars));
      c.ui.subtitle(`Sergeant Merrow pockets ${cost} scrap without looking at it. "Your boat was never on my list. Neither were you."`, 5, 'speech');
    }, 2800);
  }
  // Dace leaves the force after the dock disappearances or the lights on the water are solved
  defect() {
    if (this.state.defected) return; this.state.defected = true;
    const c = this.ctx;
    c.economy?.rumours?.unshift({ day: c.time.day, text: 'A Hollow — Dace, the one who walked the dock every morning — took off the mask in front of the whole market and threw it in the water. He says he is done.' });
    c.events.emit('hollows:defected', { who: 'dace' });
  }
  dace() {
    const c = this.ctx;
    if (!this.state.defected) return;
    if (this.state.daceGift) { setTimeout(() => c.ui.subtitle('Dace: They\'ll be looking for me too, now. We should both keep our heads down.', 4, 'speech'), 2800); return; }
    this.state.daceGift = true;
    setTimeout(() => { c.ui.subtitle('Dace: Here. Their carbine — I signed it out and never signed it back. And their sweep pattern: they always go clockwise.', 5, 'speech'); c.arms?.give?.('hollow_carbine'); if (c.heat?.cfg) c.heat.cfg.drain *= 1.2; }, 2800);
  }
  toJSON() { return { ...this.state, reports: [] }; }
  load(o) { this.state = { reports: [], silenced: {}, defected: false, helped: {}, bribed: {}, backup: 0, lastStop: {}, ...(o || {}) }; this.disband(); }
  reset() { this.load(null); }
}
