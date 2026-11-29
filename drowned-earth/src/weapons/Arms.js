import * as THREE from 'three';
import { buildWeapon, setWear } from './WeaponKit.js';

// Weapons in hand. Owned weapons are instances { id, cond, salt, mods, loaded };
// one is drawn at a time and shown as a first-person viewmodel.
// Mouse/keyboard: 1–4 draw owned weapons, 0 holster · LMB light attack / fire
// (hold for a heavy swing) · RMB block (melee) / aim down sights (ranged) ·
// T reload / clear a jam · Y shove · U throw a net · O inspect & mods.
// Gamepad hooks: `this.pad` exposes trigger-effect callbacks (setTrigger) so
// DualSense adaptive triggers can be wired later without touching combat.
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const WOUNDED = { siltwolf: 'flee_or_enrage', gullrat: 'flee', needlefish: 'frenzy', netweaver: 'enrage', listener: 'enrage', bloomwalker: 'recoil', tide_crab: 'enrage' };

export class Arms {
  constructor(ctx) {
    this.ctx = ctx;
    this.d = ctx.data.weapons;
    this.state = { owned: [], drawn: -1, confiscated: false, licence: false };
    this.stamina = 100;
    this.held = { lmb: false, rmb: false }; this.lmbT = 0;
    this.cool = 0; this.reloadT = 0; this.jammed = false; this.swing = 0; this.recoil = 0; this.ads = 0;
    this.pad = { setTrigger: (side, effect) => { this.padEffect = { side, effect }; }, rumble: (ms) => ctx.game.haptic?.(ms) }; // DualSense hook point
    if (!this.d) return;
    if (!ctx.camera.parent) ctx.scene.add(ctx.camera);
    this.vm = new THREE.Group(); this.vm.name = 'viewmodel'; ctx.camera.add(this.vm);
    this.vmLight = new THREE.PointLight(0xffe0c0, 0.25, 1.6); this.vmLight.position.set(0.3, 0.2, 0.2); this.vmLight.userData.pooled = true; ctx.camera.add(this.vmLight);
    this.def = (id) => this.d.melee[id] || this.d.ranged[id];
    this.kind = (id) => (this.d.melee[id] ? 'melee' : 'ranged');
    this.bindInput();
    this.addVendors();
    this.buildHud();
    if (ctx.params.has('armed')) { for (const id of ctx.params.get('armed').split(',')) this.give(id); this.draw(0); }
    else if (this.starterSync()) this.draw(0);   // a fresh start holds the Salt King (a save, when loaded, replaces this)
  }
  give(id) {
    const def = this.def(id); if (!def) return null;
    const mods = Object.fromEntries(Object.entries(def.slots).map(([k, v]) => [k, v[0]]));
    if (this.d.ranged[id]) mods.barrel = mods.barrel || 'stock';
    const w = { id, cond: 0.85, salt: 0.05, mods, loaded: this.d.ranged[id]?.mag || 0, kills: 0 };
    this.state.owned.push(w);
    this.ctx.events.emit('weapon:got', id);
    return w;
  }
  get cur() { return this.state.owned[this.state.drawn] || null; }
  get drawn() { return !!this.cur; }
  stat(w, key) {
    const def = this.def(w.id); let v = def[key];
    for (const m of Object.values(w.mods)) { const md = this.d.mods[m]; if (md && md[key] != null) v = key === 'adsZoom' ? v + md[key] : v * (1 + md[key]); }
    return v;
  }
  draw(i) {
    if (this.state.confiscated) { this.ctx.ui.toast('Your weapons are in the Club\'s cloakroom.'); return; }
    if (i === this.state.drawn || i < 0 || i >= this.state.owned.length) { this.holster(); return; }
    this.state.drawn = i; this.jammed = false; this.reloadT = 0; this.rebuildVM(); this.drawT = 0.35;
    this.ctx.events.emit('weapon:draw', this.cur.id);
    this.ctx.ui.toast(`${this.def(this.cur.id).name}${this.kind(this.cur.id) === 'ranged' ? (this.unlimited(this.cur) ? ' · ∞' : ` · ${this.cur.loaded}/${this.def(this.cur.id).mag} · ${this.ammoCount(this.cur)} spare`) : ''}`);
  }
  holster() {
    this.state.drawn = -1; this.vm.clear(); this.mesh = null;
    this.ads = 0; this.held.lmb = this.held.rmb = false; this.barT = 0;
    const cam = this.ctx.camera; if (cam && cam.fov !== 70) { cam.fov = 70; cam.updateProjectionMatrix(); }
    this.ctx.events.emit('weapon:holster');
  }
  // fresh state for a new story
  reset() { this.holster(); this.state = { owned: [], drawn: -1, confiscated: false, licence: false }; this.jammed = false; this.reloadT = 0; this.stamina = 100; this.cool = 0; if (this.starterSync()) this.draw(0); }
  // the starter Salt King (Options → "Unlimited ammo and starter hand cannon", on by default): in slot 1 when on,
  // added to saves that lack it; taken away when switched off. Returns true if the player has it.
  unlimited(w) { return !!w && !!this.d?.ranged[w.id]?.starter && this.ctx.settings?.unlimitedAmmo !== false; }
  starterSync() {
    if (!this.d?.ranged.salt_king) return false;
    const st = this.state, i = st.owned.findIndex((w) => (w.id || w) === 'salt_king');
    if (this.ctx.settings?.unlimitedAmmo === false) {
      if (i >= 0) { if (st.drawn === i) this.holster(); st.owned.splice(i, 1); if (st.drawn > i) st.drawn--; }
      return false;
    }
    if (i < 0) {
      const w = this.give('salt_king'); st.owned.pop(); st.owned.unshift(w); w.cond = 0.8; w.salt = 0.25;
      if (st.drawn >= 0) st.drawn++;
    }
    return true;
  }
  rebuildVM() {
    this.vm.clear();
    const w = this.cur; if (!w) return;
    const def = this.def(w.id);
    this.mesh = buildWeapon(w.id, def, w.mods, this.d.styles, this.kind(w.id));
    this.mesh.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
    setWear(this.mesh, w.cond, w.salt);
    this.vm.add(this.mesh);
  }
  ammoCount(w) { const def = this.d.ranged[w.id]; return def ? this.ctx.inventory.count(def.ammo) : 0; }

  // ---------------------------------------------------------------- input
  bindInput() {
    const c = this.ctx.renderer?.domElement || document.querySelector('canvas');
    addEventListener('mousedown', (e) => { if (!this.ctx.input.pointerLocked || this.ctx.ui.panel) return; if (e.button === 0) { this.held.lmb = true; this.lmbT = 0; } if (e.button === 2) this.held.rmb = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0 && this.held.lmb) { this.held.lmb = false; if (this.ctx.input.pointerLocked && !this.ctx.ui.panel) this.release(); } if (e.button === 2) this.held.rmb = false; });
    addEventListener('blur', () => { this.held.lmb = this.held.rmb = false; this.vDown = 0; });
    // V on foot: a quick tap shoves, holding it (¼ s or more) kicks (the boat camera keeps V afloat)
    addEventListener('keyup', (e) => { if (e.code !== 'KeyV' || !this.vDown) return; const held = (performance.now() - this.vDown) / 1000; this.vDown = 0; if (this.ctx.mode !== 'play' || this.ctx.ui.panel || this.ctx.player.mode !== 'foot') return; if (held >= 0.25) this.kick(); else this.shove(); });
    c?.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      if (this.ctx.mode !== 'play' || this.ctx.ui.panel || e.repeat || this.ctx.injury?.dead) return;
      if (/^Digit[1-4]$/.test(e.code)) this.draw(+e.code.slice(5) - 1);
      if (e.code === 'Digit0') this.holster();
      if (e.code === 'KeyT') this.reload();
      if (e.code === 'KeyY') this.shove();
      if (e.code === 'KeyV' && this.ctx.player.mode === 'foot') this.vDown = performance.now();
      if (e.code === 'KeyU') this.throwNet();
      if (e.code === 'KeyO') this.inspect();
    });
  }
  release() {
    const w = this.cur; if (this.cool > 0 || this.ctx.injury?.dead) return;
    if (!w) { if (this.canFist()) this.punch(this.lmbT > 0.35); return; }
    if (this.kind(w.id) === 'melee') this.swingAttack(this.lmbT > 0.35);
    else this.fire();
  }

  // ---------------------------------------------------------------- unarmed: jab (tap), hook (hold), kick, shove
  canFist() { const c = this.ctx; return !this.cur && c.mode === 'play' && !c.ui.panel && c.player.mode === 'foot' && !this.state.confiscatedHands; }
  punch(heavy) {
    if (!this.canFist() || this.cool > 0) return;
    const cost = heavy ? 9 : 4, tired = this.stamina < cost;
    this.stamina = Math.max(0, this.stamina - cost);
    this.cool = (heavy ? 0.75 : 0.38) * (tired ? 1.5 : 1);
    this.fistAnim(heavy ? 'hook' : 'jab');
    this.ctx.audio?.started && this.ctx.audio.synth.swing(this.ctx.audio.busFx, heavy);
    this.noise(4);
    setTimeout(() => this.resolveHit({ dmg: (heavy ? 15 : 7) * (tired ? 0.6 : 1), reach: 0.85, stun: heavy ? 0.3 : 0.08, material: 'fist', heavy }), heavy ? 150 : 90);
    this.ctx.events.emit('weapon:punch', heavy ? 'hook' : 'jab');
  }
  kick() {
    if (this.cur) { this.shove(); return; }   // with a weapon out, V stays a shove
    if (!this.canFist() || this.cool > 0 || this.stamina < 8) return;
    this.stamina = Math.max(0, this.stamina - 14); this.cool = 0.9;
    this.fistAnim('kick');
    this.ctx.audio?.started && this.ctx.audio.synth.swing(this.ctx.audio.busFx, true);
    this.noise(5);
    setTimeout(() => this.resolveHit({ dmg: 13, reach: 1.15, stun: 0.45, material: 'boot', heavy: true }), 180);
    this.ctx.events.emit('weapon:punch', 'kick');
  }
  // bare fists (and a boot for the kick) on the camera: jab straight, hook round, kick from below
  fistAnim(kind) {
    if (!this.fists) {
      const skin = new THREE.MeshStandardMaterial({ color: 0x9a7058, roughness: 0.7 }), cuff = new THREE.MeshStandardMaterial({ color: 0x3a3630, roughness: 0.9 });
      const fist = () => { const g = new THREE.Group(); const k = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.08), skin); const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.28, 8).rotateX(Math.PI / 2).translate(0, -0.005, 0.17), cuff); g.add(k, fore); g.traverse((o) => { o.renderOrder = 10; }); return g; };
      this.fists = { L: fist(), R: fist(), boot: new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.26), cuff) };
      this.fists.boot.renderOrder = 10;
    }
    const F = this.fists; this.vm.add(F.L, F.R, F.boot); F.kind = kind; F.t = 0; F.L.visible = F.R.visible = kind !== 'kick'; F.boot.visible = kind === 'kick';
  }
  fistUpdate(dt) {
    const F = this.fists; if (!F || F.t == null) return;
    F.t += dt; const dur = F.kind === 'hook' ? 0.5 : F.kind === 'kick' ? 0.55 : 0.3, u = Math.min(1, F.t / dur), p = Math.sin(u * Math.PI);
    F.L.position.set(-0.17, -0.2, -0.32); F.L.rotation.set(0, 0, 0.2);
    if (F.kind === 'jab') { F.R.position.set(0.14 - p * 0.1, -0.18 + p * 0.06, -0.3 - p * 0.32); F.R.rotation.set(0, 0, -0.2); }
    if (F.kind === 'hook') { F.R.position.set(0.24 - p * 0.3, -0.15 + p * 0.05, -0.32 - p * 0.18); F.R.rotation.set(0, p * 1.1, -0.2 - p * 0.9); }
    if (F.kind === 'kick') { F.boot.position.set(0.05, -0.75 + p * 0.45, -0.25 - p * 0.45); F.boot.rotation.set(-0.6 + p * 0.4, 0, 0); }
    if (u >= 1 || this.cur) { F.t = null; this.vm.remove(F.L, F.R, F.boot); }
  }
  isChild(n) { const a = this.ctx.society?.agents.get(n.def?.id); const age = a?.age ?? n.def?.age; return (age != null && age < 16) || /child|kid/.test(n.def?.role || ''); }

  // ---------------------------------------------------------------- melee
  swingAttack(heavy) {
    const w = this.cur, def = this.def(w.id);
    const weight = this.stat(w, 'weight'), cost = this.stat(w, 'stamina') * (heavy ? 2 : 1);
    const tired = this.stamina < cost;
    this.stamina = Math.max(0, this.stamina - cost);
    this.cool = (1 / this.stat(w, 'speed')) * (heavy ? 1.6 : 1) * (1 + weight * 0.08) * (tired ? 1.5 : 1);
    this.swing = 1; this.swingHeavy = heavy;
    this.ctx.audio?.started && this.ctx.audio.synth.swing(this.ctx.audio.busFx, heavy);
    const dmg = this.stat(w, 'dmg') * (heavy ? def.heavy : 1) * (0.6 + 0.4 * w.cond) * (tired ? 0.6 : 1);
    this.noise(this.stat(w, 'noise'));
    setTimeout(() => this.resolveHit({ dmg, reach: this.stat(w, 'reach'), stun: this.stat(w, 'stun') * (heavy ? 1.5 : 1), material: def.material, heavy }), 120);
    this.wearOut(w, def.wear * (heavy ? 1.5 : 1));
  }
  targets(range, cosTol) {
    const ctx = this.ctx, eye = ctx.camera.getWorldPosition(new THREE.Vector3()), fwd = ctx.camera.getWorldDirection(new THREE.Vector3());
    const out = [];
    const test = (pos, obj, type) => { const d = _v.copy(pos).sub(eye); const L = d.length(); if (L > range) return; if (d.normalize().dot(fwd) < cosTol) return; if (ctx.collision.raycast(eye, d, L) < L - 0.6) return; out.push({ obj, type, d: L, pos: pos.clone() }); };
    // people are a standing body, not a point: the aim ray against a capsule from the feet to the top of the head
    // (it used to test one point at chest height inside a ~2° cone, so head and leg shots missed the person and
    // could hit whoever stood behind them). The cone still adds its slack (wide for fists, tight for rifles).
    const slackK = Math.tan(Math.acos(Math.min(0.9999, Math.max(-1, cosTol))));
    const testBody = (base, obj, type, height = 1.75, radius = 0.3) => {
      // closest points between the ray eye + fwd*t and the segment base..base+height (vertical)
      const wx = eye.x - base.x, wz = eye.z - base.z, wy = eye.y - base.y;
      const fh = Math.hypot(fwd.x, fwd.z);
      // along the ray to the point nearest the body's vertical axis (horizontal approach)
      const t = fh > 1e-4 ? -(wx * fwd.x + wz * fwd.z) / (fh * fh) : 0;
      if (t < 0 || t > range) return;
      const px = eye.x + fwd.x * t, py = eye.y + fwd.y * t, pz = eye.z + fwd.z * t;
      const yOnBody = Math.min(height, Math.max(0.05, py - base.y));
      const dist = Math.hypot(px - base.x, py - (base.y + yOnBody), pz - base.z);
      if (dist > radius + t * slackK) return;
      const hit = _w.set(base.x, base.y + yOnBody, base.z), toHit = _v.copy(hit).sub(eye), L = toHit.length();
      if (ctx.collision.raycast(eye, toHit.normalize(), L) < L - 0.6) return;
      void wy;
      out.push({ obj, type, d: t, pos: hit.clone(), hitY: yOnBody, lateral: Math.hypot(px - base.x, pz - base.z) });
    };
    for (const c of ctx.creatures?.list || []) if (c.active && (c.health > 0)) test(c.body?.focus ? c.body.focus().clone() : _w.copy(c.pos).setY(c.pos.y + 0.6), c, 'creature');
    for (const a of ctx.society?.actors || []) if (a.alive) testBody(a.pos.clone(), a, 'actor');
    for (const a of ctx.killers?.hittable() || []) testBody(a.pos.clone(), a, 'actor');
    for (const a of ctx.hollowForce?.hittable() || []) testBody(a.pos.clone(), a, 'actor');
    // the dead and the downed-for-good are bodies now: shots pass over them to whoever's behind
    for (const com of Object.values(ctx.state.communities || {})) for (const n of com.npcs || []) if (n.root.visible && !n.dead && !n.isBody && !this.isChild(n)) testBody(n.worldPos(new THREE.Vector3()), n, 'npc');
    return out.sort((a, b) => a.d - b.d);
  }
  resolveHit(h) {
    const t = this.targets(h.reach + 0.6, 0.72)[0];
    if (!t) { this.ctx.audio?.started && this.ctx.audio.synth.creak?.(this.ctx.audio.master, false); return; }
    this.feel(h.material, t.type === 'creature' && t.obj.kind === 'tide_crab' ? 'shell' : 'flesh', h.heavy);
    this.hitTarget(t, h.dmg, h.stun, h.heavy);
  }
  // hit-stop, a camera nudge, a sound that matches what met what
  feel(material, surface, heavy) {
    this.ctx.hitStop = heavy ? 0.09 : 0.05;
    this.ctx.events.emit('shake', heavy ? 0.35 : 0.18);
    this.pad.rumble(heavy ? 70 : 35);
    const a = this.ctx.audio; if (!a?.started) return;
    const s = a.synth;
    if (surface === 'shell' || material === 'iron' || material === 'steel') s.thud(a.master, heavy ? 1.1 : 0.7);
    if (material === 'steel' || material === 'iron') s.click(a.master, surface === 'shell' ? 1800 : 900);
    if (material === 'glass') s.click(a.master, 3200);
    if (material === 'wood') s.thud(a.master, 0.5);
    if (material === 'fist' || material === 'boot') { s.thud(a.master, heavy ? 0.75 : 0.45); s.click?.(a.master, material === 'boot' ? 260 : 340); }
  }
  hitTarget(t, dmg, stun, heavy) {
    const ctx = this.ctx;
    if (t.type === 'creature') {
      const c = t.obj, before = c.health;
      c.takeDamage(dmg); c.prey = null;
      ctx.events.emit('weapon:hit', { kind: 'creature', id: c.id, dmg });
      // wounded animals react by species: flee, enrage, frenzy
      const r = WOUNDED[c.kind] || 'enrage';
      if (c.health <= 0) return;
      if (r === 'flee' || (r === 'flee_or_enrage' && c.health < (c.spec.health || 60) * 0.5) || r === 'recoil') c.setState('return', 'wounded');
      else if (c.state !== 'attack') c.setState('attack', 'wounded');
      if (r === 'frenzy') c.threat = 1;
      void before;
    } else if (t.type === 'actor') { t.obj.hit(dmg, { source: 'player' }); }
    else if (t.type === 'npc') this.hitNPC(t.obj, dmg, stun, heavy, t.hitY != null ? { y: t.hitY, lateral: t.lateral } : null);
  }
  // people: a blunt heavy hit usually knocks them down; a killing blow has a long tail
  hitNPC(npc, dmg, stun) {
    const ctx = this.ctx, soc = ctx.society, a = soc?.agents.get(npc.def.id);
    ctx.heat?.crime('assault_hollow', `Attacked ${npc.def.name}`);
    ctx.events.emit('weapon:hit', { kind: 'npc', id: npc.def.id, dmg });
    if (!a) { ctx.ui.subtitle(`${npc.def.name}: Hey! HEY!`, 2.5, 'speech'); return; }
    a.hp = (a.hp ?? 100) - dmg;
    a.attitude -= 3; a.memory.push({ day: ctx.time.day, type: 'attacked by you' });
    if (a.hp > 0 && Math.random() < stun) { a.memory.push({ day: ctx.time.day, type: 'subdued' }); npc.override = { from: 0, to: 24, do: 'pray' }; setTimeout(() => { npc.override = null; }, 45000); /* down on the deck, crouched — not standing */ ctx.ui.subtitle(`${a.name} goes down hard and stays down, groaning.`, 3, 'speech'); ctx.events.emit('people:subdued', { who: a.id }); return; }
    if (a.hp <= 0) {
      soc.death(a, { creature: 'you' }, 'you', 'raft');
      for (const k of Object.keys(ctx.crews?.state.standing || {})) ctx.crews.bump(k, -10);
      ctx.crews?.report('villain', `${a.name} was killed on Portage. Everyone saw who did it.`);
      ctx.heat?.add(40, 'murder');
      return;
    }
    this.npcReact(npc, a, true);
  }
  // a drawn weapon near people: fear, anger, a call for help, running
  npcReact(npc, a, struck) {
    const ctx = this.ctx, t = a.traits;
    const r = t.courage > 0.7 && t.temper > 0.5 ? 'anger' : t.courage < 0.4 ? 'run' : t.warmth > 0.6 ? 'help' : 'fear';
    const line = { anger: 'Put it down or I\'ll put you down.', run: 'No— no, please—', help: 'Help! Somebody! They\'ve got a weapon!', fear: 'Easy. Easy. I don\'t want trouble.' }[r];
    ctx.ui.subtitle(`${a.name}: ${line}`, 3, 'speech');
    a.memory.push({ day: ctx.time.day, type: struck ? 'hit' : 'threatened' }); a.attitude -= struck ? 0 : 1;
    if (r === 'run') { npc.override = { from: 0, to: 24, do: 'walk', pos: [npc.local.x + 6 * Math.sign(npc.local.x || 1), npc.local.z] }; npc.fleeing = true; setTimeout(() => { npc.override = null; npc.fleeing = false; }, 20000); }   // a real threat: they run
    if (r === 'help') ctx.heat?.add(4, 'Someone called for help');
    ctx.events.emit('people:weapon', { who: a.id, reaction: r });
    return r;
  }
  shove() {
    if (this.stamina < 10) return;
    this.stamina -= 10; this.swing = 0.7;
    const t = this.targets(2.2, 0.7)[0]; if (!t) return;
    this.feel('wood', 'flesh', false);
    if (t.type === 'creature') { const c = t.obj; c.pos.addScaledVector(_v.copy(c.pos).sub(this.ctx.player.position).setY(0).normalize(), 1.5); if (c.state === 'warning' && Math.random() < 0.5) c.setState('return', 'shoved off'); }
    if (t.type === 'npc') { const a = this.ctx.society?.agents.get(t.obj.def.id); if (a) { a.attitude -= 1; this.ctx.ui.subtitle(`${a.name}: Watch it!`, 2, 'speech'); } }
    this.ctx.events.emit('weapon:shove', t.type);
  }
  // any throwable from the pack: the net (as before), a bottle, a noisemaker, a smoke pot
  throwItem(id) {
    if (id === 'throw_net') return this.throwNet();
    const c = this.ctx, d = this.d.throwables[id], inv = c.inventory; if (!d || !inv.has(id)) return false;
    inv.remove(id, 1);
    const eye = c.camera.getWorldPosition(new THREE.Vector3()), fwd = c.camera.getWorldDirection(new THREE.Vector3());
    const hitD = Math.min(d.range, c.collision.raycast(eye, fwd, d.range)), land = eye.clone().addScaledVector(fwd, hitD);
    const g = c.collision.groundAt(land.x, land.z, land.y + 1); land.y = Number.isFinite(g) && g > -50 ? g : (c.waves?.height(land.x, land.z) ?? 0);
    this.noise(1);
    setTimeout(() => {
      c.events.emit('noise', { pos: land.clone(), level: Math.min(1, (d.noise || 3) / 9) });
      if (id === 'throw_bottle') { c.audio?.started && c.audio.synth.glass?.(c.audio.world); const t = this.targets(d.range, 0.9)[0]; if (t?.type === 'creature') { t.obj.stunT = d.stun; } }
      if (id === 'noisemaker' || id === 'throw_bottle') { c.hollowForce?.tip?.(land); for (const b of c.hollows?.boats || []) if (b.engaged && b.pos.distanceTo(land) < 120) { b.target.copy(land); b.setState('search'); } }
      if (id === 'smoke_pot') { (c.smokes ||= []).push({ pos: land.clone(), r: 6, until: performance.now() / 1000 + 25 }); for (let i = 0; i < 6; i++) setTimeout(() => c.fx?.burst?.(land.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.5, (Math.random() - 0.5) * 3)), 8), i * 1500); }
      c.events.emit('weapon:thrown', { id, pos: land });
    }, 600);
    return true;
  }
  throwNet() {
    const inv = this.ctx.inventory; if (!inv.has('throw_net')) { this.ctx.ui.toast('No net.'); return; }
    const t = this.targets(this.d.throwables.throw_net.range, 0.85)[0];
    inv.remove('throw_net', 1); this.noise(2);
    if (!t) { this.ctx.ui.toast('The net lands in the water, empty.'); return; }
    if (t.type === 'creature') { const c = t.obj; c.stunT = this.d.throwables.throw_net.stun; c.cool = c.stunT; c.setState('return', 'netted'); this.ctx.ui.whisper(`The net wraps the ${c.spec.name.toLowerCase().replace(/s$/, '')}. It thrashes, tangled, then backs away dragging it.`); }
    if (t.type === 'npc' || t.type === 'actor') this.ctx.ui.whisper('The net drops over them. Nobody dies of a net. They will be very cross.');
    this.ctx.events.emit('weapon:net', t.type);
  }

  // ---------------------------------------------------------------- ranged
  fire() {
    const w = this.cur, def = this.d.ranged[w.id];
    if (this.reloadT > 0) return;
    if (this.ctx.atmosphere.underwater && !def.underwater) { this.ctx.ui.toast('It won\'t fire underwater.'); return; }
    if (this.jammed) { this.ctx.ui.toast('Jammed — T to clear it.'); this.ctx.audio?.started && this.ctx.audio.synth.click(this.ctx.audio.master, 400); return; }
    const inf = this.unlimited(w);
    if (inf) { this.jammed = false; w.loaded = def.mag; w.cond = Math.max(w.cond, 0.8); }   // always loaded, never jams or wears
    if (w.loaded <= 0) { this.ctx.audio?.started && this.ctx.audio.synth.click(this.ctx.audio.busFx, 1100); this.ctx.ui.toast(this.ammoCount(w) ? 'Empty — T to reload.' : `No ${this.d.ammo[def.ammo].name.toLowerCase()}.`); return; }
    // jams and fouling: salt and wear make it worse
    if (!inf && Math.random() < def.jam + w.salt * 0.15 + (1 - w.cond) * 0.12) { this.jammed = true; this.ctx.audio?.started && this.ctx.audio.synth.jam(this.ctx.audio.busFx); this.ctx.ui.toast('Click. Jammed.'); this.ctx.events.emit('weapon:jam', w.id); return; }
    if (!inf) w.loaded--; this.cool = def.rate; this.recoil = 1 + (def.kick ? 0.6 : 0);
    if (def.kick) { this.ctx.player.pitch = Math.min(1.4, this.ctx.player.pitch + def.kick); this.ctx.events.emit('shake', 0.28); }
    this.muzzleFlash(def.flash || 1);
    this.noise(this.stat(w, 'noise'));
    this.ctx.audio?.gunshot?.(this.ctx.player.position, def);
    this.pad.setTrigger('R2', { type: 'weapon', start: 3, end: 6, strength: Math.min(8, def.dmg / 8) });
    const spread = this.stat(w, 'spread') * (1 - this.ads * 0.7) * (1 + this.ctx.survival.swayAmount()) * Math.PI / 180;
    const n = def.pellets || 1;
    for (let k = 0; k < n; k++) {
      const t = this.targets(this.stat(w, 'range'), Math.cos(Math.max(0.035, spread * 1.2)))[0];
      // a flare in the face burns: people (not creatures, which have their own flare reaction) take its damage too
      if (def.projectile === 'flare') { this.flare(t); if (t && t.type !== 'creature') this.hitTarget(t, def.dmg * (0.7 + 0.3 * w.cond), 0, false); continue; }
      if (t) { this.feel('steel', t.type === 'creature' && t.obj.kind === 'tide_crab' ? 'shell' : 'flesh', false); this.hitTarget(t, def.dmg * (0.7 + 0.3 * w.cond), 0, false); }
    }
    this.tracer(def.projectile);
    if (!inf) this.wearOut(w, def.wear);
    this.ctx.events.emit('weapon:fire', { id: w.id, noise: this.stat(w, 'noise') });
  }
  flare(t) {
    const c = this.ctx.creatures; if (!c) return;
    const eye = this.ctx.camera.getWorldPosition(new THREE.Vector3()), fwd = this.ctx.camera.getWorldDirection(new THREE.Vector3());
    const pos = t ? t.pos.clone() : eye.addScaledVector(fwd, 30);
    if (!t) pos.y = Math.max(pos.y, this.ctx.waves.height(pos.x, pos.z));
    const light = new THREE.PointLight(0xff3a1a, 8, 28, 2); light.position.copy(pos); light.layers.set(31); this.ctx.scene.add(light); if (this.ctx.lightPool) this.ctx.lightPool.refreshT = 0;   // pooled, never a new light count
    const f = { kind: 'flare', pos, t: 30, light }; c.flares.push(f);
    const tick = setInterval(() => { light.intensity = f.t > 0 ? 6 + Math.random() * 3 : 0; if (f.t <= 0) { clearInterval(tick); this.ctx.scene.remove(light); } }, 60);
    if (t?.type === 'creature' && (t.obj.spec.senses.light || 0) < 0) t.obj.setState('return', 'flare in the face');
  }
  // a short flash at the muzzle (bigger for the hand cannon), and the viewmodel light flares with it
  muzzleFlash(size) {
    if (!this.mesh) return;
    if (!this.flashS) { const m = (this.ctx.fx?.glowMaterial || new THREE.SpriteMaterial()).clone(); m.color = new THREE.Color(1, 0.75, 0.4); m.depthTest = false; m.toneMapped = false; this.flashS = new THREE.Sprite(m); this.flashS.renderOrder = 12; }
    const tip = this.mesh.userData.tip || new THREE.Vector3(0, 0.06, -0.5);
    this.mesh.add(this.flashS); this.flashS.position.copy(tip).add(new THREE.Vector3(0, 0, -0.04)); this.flashS.scale.setScalar(0.14 * size); this.flashS.visible = true;
    this.vmLight.intensity = 3 * size; clearTimeout(this.flashT);
    this.flashT = setTimeout(() => { if (this.flashS) this.flashS.visible = false; this.vmLight.intensity = 0.25; }, 55);
  }
  tracer(kind) {
    const eye = this.ctx.camera.getWorldPosition(new THREE.Vector3()), fwd = this.ctx.camera.getWorldDirection(new THREE.Vector3());
    const geo = new THREE.BufferGeometry().setFromPoints([eye.clone().addScaledVector(fwd, 0.8), eye.clone().addScaledVector(fwd, 40)]);
    const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: kind === 'flare' ? 0xff6030 : 0xffe0a0, transparent: true, opacity: kind === 'bolt' || kind === 'stone' ? 0.25 : 0.6 }));
    this.ctx.scene.add(l); setTimeout(() => { this.ctx.scene.remove(l); geo.dispose(); }, 70);
  }
  reload() {
    const w = this.cur; if (!w || this.kind(w.id) !== 'ranged' || this.reloadT > 0) return;
    if (this.unlimited(w)) { this.jammed = false; this.ctx.ui.toast('Always loaded.'); return; }
    const def = this.d.ranged[w.id];
    if (this.jammed) { this.reloadT = 1.0; this.jammed = false; this.ctx.ui.toast('You work the action until it frees.'); return; }
    const need = def.mag - w.loaded, have = this.ammoCount(w);
    if (need > 0 && have > 0) this.ctx.audio?.started && this.ctx.audio.synth.reload(this.ctx.audio.busFx, def.reload / 2.5);
    if (!need || !have) { this.ctx.ui.toast(have ? 'Already loaded.' : 'No ammo.'); return; }
    this.reloadT = def.reload * (this.ctx.injury?.broken === 'arm' ? 1.6 : 1);
    setTimeout(() => { const k = Math.min(need, this.ammoCount(w)); this.ctx.inventory.remove(def.ammo, k); w.loaded += k; }, this.reloadT * 1000);
  }

  // ---------------------------------------------------------------- noise, wear, law
  noise(radius) {
    const ctx = this.ctx, p = ctx.player.position;
    ctx.events.emit('noise', { level: Math.min(1, radius / 60), pos: p.clone() });
    // loud near the Hollows, or in Highmark waters, is a crime
    const law = this.d.law, hm = ctx.data.locations.farLandmarks?.[0]?.pos || law.highmark;
    const inHighmark = Math.hypot(p.x - hm[0], p.z - hm[1]) < law.highmarkRadius;
    const hollowsNear = [ctx.patrol, ...(ctx.hollows?.boats || [])].some((b) => b?.active && b.pos.distanceTo(p) < Math.max(law.hollowsRadius, radius));
    if (radius >= 30 && (inHighmark || hollowsNear)) ctx.heat?.add(law.shotHeat, 'Gunfire');
  }
  wearOut(w, k) { w.cond = Math.max(0.05, w.cond - k); if (this.mesh) setWear(this.mesh, w.cond, w.salt); }
  maintain(w) {
    const cost = Math.ceil((1 - w.cond) * 10 + w.salt * 5);
    if (!this.ctx.inventory.has('scrap', cost)) { this.ctx.ui.toast(`Needs ${cost} scrap in parts.`); return false; }
    this.ctx.inventory.remove('scrap', cost); w.cond = Math.min(1, w.cond + 0.6); w.salt = 0; this.jammed = false;
    if (this.mesh && w === this.cur) setWear(this.mesh, w.cond, w.salt);
    this.ctx.events.emit('weapon:maintain', w.id); return true;
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    this.vendT = (this.vendT || 0) - dt; if (this.vendT <= 0) { this.vendT = 2; this.dressVendors(); }
    if (!this.d) return;
    const ctx = this.ctx, w = this.cur;
    this.cool = Math.max(0, this.cool - dt); this.reloadT = Math.max(0, this.reloadT - dt);
    if (this.held.lmb) this.lmbT += dt;
    const heavyW = w ? this.stat(w, 'weight') : 0;
    this.stamina = Math.min(100, this.stamina + dt * (14 - heavyW * 1.5) * (ctx.input.held.sprint ? 0.3 : 1));
    // salt water gets into everything you carry
    if (w && ctx.player.mode === 'swim') w.salt = Math.min(1, w.salt + dt * 0.01);
    // blocking: halves what gets through
    ctx.injury && (ctx.injury.guard = w && this.kind(w.id) === 'melee' && this.held.rmb && this.stamina > 5 ? 0.5 : 1);
    this.lawCheck(dt);
    this.hud(w);
    this.fistUpdate(dt);
    if (!w || !this.mesh) return;
    // viewmodel: rest pose, ADS, swing, recoil, sway that worsens when tired or hurt
    const ranged = this.kind(w.id) === 'ranged';
    const wantAds = ranged && this.held.rmb ? 1 : 0;
    this.ads += (wantAds - this.ads) * Math.min(1, dt * 10);
    const zoom = ranged ? this.stat(w, 'adsZoom') : 1;
    ctx.camera.fov = 70 / (1 + (zoom - 1) * this.ads); ctx.camera.updateProjectionMatrix();
    const tired = 1 - this.stamina / 100, hurt = ctx.survival.swayAmount() + (ctx.injury ? (100 - ctx.injury.health) / 200 : 0);
    const t = performance.now() / 1000, sw = (0.004 + tired * 0.01 + hurt * 0.012) * (1 + heavyW * 0.1);
    this.swing = Math.max(0, this.swing - dt * 3.2); this.recoil = Math.max(0, this.recoil - dt * 6);
    this.drawT = Math.max(0, (this.drawT || 0) - dt);
    // ranged guns carry a stock behind the grip, so they rest further out; ADS lines the sight up under the eye
    // a weapon can set its own hold (def.vm): a pistol sits closer and higher than a long gun, and its ADS height puts
    // its own sights on the eye line
    const vm = this.def(w.id).vm || {};
    const restX = vm.x ?? (ranged ? 0.17 : 0.24), restY = vm.y ?? (ranged ? -0.17 : -0.22), restZ = vm.z ?? (ranged ? -0.46 : -0.36);
    const adsY = vm.adsY ?? -0.082, adsZ = vm.adsZ ?? -0.52, a = ranged ? this.ads : 0;
    const x = restX * (1 - a) + Math.sin(t * 1.3) * sw, y = restY + (adsY - restY) * a + Math.sin(t * 2.1) * sw * 0.7 - this.drawT * 0.6;
    this.mesh.position.set(x, y, restZ + (adsZ - restZ) * a + this.recoil * 0.06);
    const sweep = Math.sin(this.swing * Math.PI) * (this.swingHeavy ? 1.3 : 0.9);
    this.mesh.rotation.set(ranged ? this.recoil * 0.15 + 0.03 * (1 - a) : -0.3 + sweep * 1.2, ranged ? 0.05 * (1 - a) : -0.2 - sweep * 0.9, ranged ? 0 : 0.35 - sweep * 0.6);
    if (!ranged) this.mesh.rotation.x += 1.2; // melee held angled up and forward
    if (this.held.rmb && !ranged) this.mesh.rotation.z = 1.2; // a guard across the body
  }
  // drawn weapons around people, bars, the Hollows
  lawCheck(dt) {
    const ctx = this.ctx, w = this.cur;
    this.lawT = (this.lawT || 0) - dt;
    if (!w) { this.barT = 0; return; }
    if (this.lawT > 0) return;
    this.lawT = 1;
    const p = ctx.player.position;
    // bars: the bouncer has a hook and a long memory
    const bar = ctx.nightlife?.nearestBar?.(9);
    if (bar && ctx.nightlife.isOpen(bar.bar)) {
      this.barT = (this.barT || 0) + 1;
      if (this.barT === 1) ctx.ui.subtitle(`Bouncer at ${bar.bar.name}: ${this.d.law.barRule} Put it away.`, 4, 'speech');
      if (this.barT > 6) { this.barT = 0; this.holster(); ctx.heat?.add(3, 'Thrown out of a bar'); ctx.ui.whisper('A hand like a cargo hook closes on your collar. You are on the dock before you finish the thought. "Come back without it."'); ctx.player.teleport(p.clone().add(new THREE.Vector3(0, 0, 8))); ctx.events.emit('weapon:ejected', bar.bar.id); }
    } else this.barT = 0;
    // people nearby react to it, once a minute each
    const com = ctx.state.communities?.portage;
    if (com && ctx.society) for (const n of com.npcs) {
      const a = ctx.society.agents.get(n.def.id); if (!a || a.dead || !n.root.visible) continue;
      if (n.worldPos(_v).distanceTo(p) < 5 && (!a._wpn || ctx.time.day * 24 + ctx.time.hour - a._wpn > 1)) { a._wpn = ctx.time.day * 24 + ctx.time.hour; this.npcReact(n, a, false); break; }
    }
    // the Hollows tolerate licensed weapons only, and only in Highmark waters does it ask
    const def = this.def(w.id);
    if (!def.licensed && ctx.hollows?.seen) { const hm = ctx.data.locations.farLandmarks?.[0]?.pos || this.d.law.highmark; if (Math.hypot(p.x - hm[0], p.z - hm[1]) < this.d.law.highmarkRadius || ctx.heat.stars > 0) ctx.heat.add(this.d.law.armedHeat / 10, 'Armed (unlicensed)'); }
  }

  // ---------------------------------------------------------------- vendors
  addVendors() {
    for (const [vid, v] of Object.entries(this.d.vendors)) {
      const pos = (out) => { const r = this.ctx.state.communities?.[v.community]?.rafts.get(v.platform); return r ? r.worldPoint(_w.set(v.at[0], r.deckAt(v.at[0], v.at[1]) + 1.2, v.at[1]), out) : out.set(0, -999, 0); };
      this.ctx.interact.add({ kind: 'shop', mode: 'foot', radius: 2.6, requireLook: false, pos, prompt: `${v.name} — ${v.keeper}`, onUse: () => this.shop(vid) });
    }
  }
  // a painted sign and a short rack of what they sell, on the vendor's raft (Laptop: the sign only)
  dressVendors() {
    for (const [vid, v] of Object.entries(this.d.vendors)) {
      const r = this.ctx.state.communities?.[v.community]?.rafts.get(v.platform); if (!r || r.root.getObjectByName('vendor:' + vid)) continue;
      const g = new THREE.Group(); g.name = 'vendor:' + vid;
      const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d');
      x.fillStyle = '#231d17'; x.fillRect(0, 0, 256, 96); x.strokeStyle = '#b89a5a'; x.lineWidth = 4; x.strokeRect(4, 4, 248, 88);
      x.fillStyle = '#e8d6aa'; x.font = 'bold 30px Georgia'; x.textAlign = 'center'; x.fillText(v.name.toUpperCase(), 128, 44); x.font = '18px Georgia'; x.fillStyle = '#d9a060'; x.fillText('ARMS · AMMUNITION · REPAIRS', 128, 74);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide })); sign.position.set(0, 1.25, 0); g.add(sign);
      if (this.ctx.settings.quality !== 'laptop') {
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.05), new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 0.9 })); board.position.set(0, 0.45, -0.05); g.add(board);
        const stock = [...Object.entries(this.d.melee), ...Object.entries(this.d.ranged)].filter(([, d]) => d.sold?.includes(vid)).slice(0, 3);
        stock.forEach(([id, d], i) => { const kind = this.d.melee[id] ? 'melee' : 'ranged'; const m = buildWeapon(id, d, Object.fromEntries(Object.entries(d.slots || {}).map(([k, o]) => [k, o[0]])), this.d.styles, kind); m.rotation.set(0, Math.PI / 2, Math.PI / 2); m.position.set(-0.45 + i * 0.45, 0.45, 0.02); m.scale.setScalar(0.8); g.add(m); });
      }
      g.position.set(v.at[0], r.deckAt(v.at[0], v.at[1]) + 0.2, v.at[1] - 0.9); r.root.add(g);
    }
  }
  reluctance() { const rep = this.ctx.crews?.reputation; const stars = this.ctx.heat?.stars || 0; return stars >= 2 ? 'refuse' : rep === 'villain' ? 1.4 : 1; }
  shop(vid) {
    const v = this.d.vendors[vid], ui = this.ctx.ui, inv = this.ctx.inventory, rel = this.reluctance();
    if (rel === 'refuse') { ui.showNote(v.name, `${v.keeper} looks past you at the water, where the searchlights are. "Not today. Come back when you're not news."`); return; }
    const items = [...Object.entries(this.d.melee), ...Object.entries(this.d.ranged), ...Object.entries(this.d.throwables)].filter(([, d]) => d.sold?.includes(vid));
    const ammo = Object.entries(this.d.ammo).filter(([id, a]) => a.price && items.some(([, d]) => d.ammo === id));
    const price = (p) => Math.ceil(p * rel * (this.ctx.standing?.priceMod?.() ?? 1));   // Standing changes the price too
    const render = () => `<button class="btn close" data-close>Leave</button><h2>${esc(v.name)}</h2><div class="sub">${esc(v.keeper)} · ${esc(v.sells)}${rel > 1 ? ' · <span style="color:#d99">your name makes them nervous (×' + rel + ')</span>' : ''}</div>
      <div class="row"><div class="name hand">“${esc(v.line)}”</div></div><h3>${inv.count('scrap')} scrap</h3>
      ${items.map(([id, d]) => `<div class="row"><div class="name">${esc(d.name)}${d.licensed ? ' <span style="color:#9c9;font-size:11px">Hollows-licensed</span>' : ''}<small>${d.dmg ? `dmg ${d.dmg} · noise ${d.noise} m${d.mag ? ` · ${d.mag}-shot` : ''}` : esc(d.desc || '')}</small></div><button class="btn" data-b="${id}" ${inv.has('scrap', price(d.price)) ? '' : 'disabled'}>${price(d.price)} scrap</button></div>`).join('')}
      ${ammo.map(([id, a]) => `<div class="row"><div class="name">${esc(a.name)} ×3</div><button class="btn" data-a="${id}" ${inv.has('scrap', price(a.price * 3)) ? '' : 'disabled'}>${price(a.price * 3)} scrap</button></div>`).join('')}
      <div class="row"><div class="name">Maintenance (your drawn weapon)</div><button class="btn" data-m ${this.cur ? '' : 'disabled'}>Clean & fix</button></div>`;
    const bind = (el) => {
      el.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.b, d = this.def(id) || this.d.throwables[id]; inv.remove('scrap', price(d.price)); if (this.d.throwables[id]) inv.add(id, 1, true); else { this.give(id); ui.toast(`${d.name}. Press ${this.state.owned.length} to draw it.`); } el.innerHTML = render(); bind(el); }));
      el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => { const a = this.d.ammo[b.dataset.a]; inv.remove('scrap', price(a.price * 3)); inv.add(b.dataset.a, 3, true); el.innerHTML = render(); bind(el); }));
      el.querySelector('[data-m]')?.addEventListener('click', () => { if (this.maintain(this.cur)) ui.toast('Cleaned, oiled, the salt picked out.'); el.innerHTML = render(); bind(el); });
      el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => ui.close()));
    };
    ui.openPanel('shop', render(), bind);
  }

  // ---------------------------------------------------------------- inspect & mods
  inspect(index = this.state.drawn >= 0 ? this.state.drawn : 0) {
    const ui = this.ctx.ui, w = this.state.owned[index];
    if (!w) { ui.toast('You don\'t own a weapon.'); return; }
    const def = this.def(w.id), kind = this.kind(w.id), S = this.d.styles[def.style];
    const atBench = this.nearBench();
    const html = `<button class="btn close" data-close>Close</button><h2>${esc(def.name)}</h2><div class="sub">${esc(S.desc)}</div>
      <div style="display:flex;gap:14px;flex-wrap:wrap"><canvas class="wv" width="460" height="300" style="width:460px;max-width:100%;height:300px;background:radial-gradient(#3a3530,#111);cursor:grab;pointer-events:auto"></canvas>
      <div style="flex:1;min-width:200px">${this.state.owned.map((o, i) => `<button class="btn ${i === index ? 'on' : ''}" data-w="${i}">${esc(this.def(o.id).name)}</button>`).join(' ')}
      <h3>Condition</h3><div class="row"><div class="name">wear ${Math.round(w.cond * 100)}% · salt ${Math.round(w.salt * 100)}%${this.jammed && index === this.state.drawn ? ' · JAMMED' : ''}</div><button class="btn" data-fix ${atBench ? '' : 'disabled'}>${atBench ? 'Maintain' : 'Needs a bench'}</button></div>
      <h3>Stats</h3><div class="sub" style="font-style:normal">${kind === 'melee' ? `damage ${this.stat(w, 'dmg').toFixed(0)} (heavy ×${def.heavy}) · ${this.stat(w, 'speed').toFixed(2)} swings/s · reach ${def.reach} m · stun ${Math.round(this.stat(w, 'stun') * 100)}%` : `damage ${def.dmg}${def.pellets ? '×' + def.pellets : ''} · ${def.mag}-shot · reload ${def.reload}s · range ${this.stat(w, 'range').toFixed(0)} m · zoom ×${this.stat(w, 'adsZoom').toFixed(1)}`} · weight ${this.stat(w, 'weight').toFixed(1)} kg · noise ${this.stat(w, 'noise').toFixed(0)} m · ${def.licensed ? 'Hollows-licensed' : 'unlicensed'}</div>
      <h3>Mods</h3>${Object.entries(def.slots).map(([slot, opts]) => `<div class="row"><div class="name">${slot}</div>${opts.map((o) => `<button class="btn ${w.mods[slot] === o ? 'on' : ''}" data-mod="${slot}:${o}">${o.replace(/_/g, ' ')}</button>`).join('')}</div>`).join('')}
      <div class="sub">Swapping a mod costs 2 scrap. Drag the weapon to turn it.</div></div></div>`;
    const p = ui.openPanel('inspect', html, (el) => {
      el.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => this.inspect(+b.dataset.w)));
      el.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', () => { const [slot, o] = b.dataset.mod.split(':'); if (w.mods[slot] === o) return; if (!this.ctx.inventory.has('scrap', 2)) { ui.toast('2 scrap per mod.'); return; } this.ctx.inventory.remove('scrap', 2); w.mods[slot] = o; if (index === this.state.drawn) this.rebuildVM(); this.ctx.events.emit('weapon:mod', { id: w.id, slot, mod: o }); this.inspect(index); }));
      el.querySelector('[data-fix]')?.addEventListener('click', () => { if (this.maintain(w)) this.inspect(index); });
    });
    this.viewer(p.querySelector('.wv'), w);
  }
  nearBench() { const p = this.ctx.player.position; for (const com of Object.values(this.ctx.state.communities || {})) for (const r of com.rafts?.values?.() || []) if (r.info?.workbench && r.worldPoint(_v.copy(r.info.workbench)).distanceTo(p) < 4) return true; return false; }
  // a little turntable with its own renderer, lit like a workbench lamp
  viewer(canvas, w) {
    if (this.vr) { this.vr.forceContextLoss(); this.vr.dispose(); this.vr = null; }
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); r.setPixelRatio(Math.min(2, devicePixelRatio)); r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
    this.vr = r;
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.01, 20);
    sc.environment = this.ctx.scene.environment || null;
    sc.add(new THREE.HemisphereLight(0xdfe8ff, 0x302820, 1.2));
    const key = new THREE.DirectionalLight(0xffe2c0, 2.6); key.position.set(1, 2, 1.5); sc.add(key);
    const rim = new THREE.DirectionalLight(0x9fc0ff, 1.6); rim.position.set(-1.5, 0.5, -1); sc.add(rim);
    const def = this.def(w.id), m = buildWeapon(w.id, def, w.mods, this.d.styles, this.kind(w.id)); setWear(m, w.cond, w.salt);
    const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
    m.position.sub(c); const pivot = new THREE.Group(); pivot.add(m); sc.add(pivot);
    cam.position.set(0, size * 0.25, size * 1.25); cam.lookAt(0, 0, 0);
    let rotY = 0.9, rotX = 0.25, drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; rotY += (e.clientX - drag[0]) * 0.01; rotX += (e.clientY - drag[1]) * 0.01; drag = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', () => (drag = null));
    const loop = () => { if (!document.body.contains(canvas)) { if (this.vr === r) { r.forceContextLoss(); r.dispose(); this.vr = null; } return; } if (!drag) rotY += 0.004; pivot.rotation.set(rotX, rotY, 0); r.render(sc, cam); requestAnimationFrame(loop); };
    loop();
  }

  // ---------------------------------------------------------------- HUD
  buildHud() {
    const el = document.createElement('div'); el.className = 'weapon-hud';
    el.style.cssText = 'position:fixed;right:18px;bottom:64px;z-index:20;pointer-events:none;font:13px ui-monospace,monospace;color:#efe6d4;text-shadow:0 1px 3px #000;text-align:right';
    document.body.appendChild(el); this.hudEl = el;
  }
  hud(w) {
    if (!w || this.ctx.mode !== 'play') { if (this.hudEl.textContent) this.hudEl.textContent = ''; return; }
    const def = this.def(w.id);
    const ammo = this.kind(w.id) === 'ranged' ? this.unlimited(w) ? '∞' : `${w.loaded}/${def.mag} · ${this.ammoCount(w)} spare${this.jammed ? ' · JAMMED' : ''}${this.reloadT > 0 ? ' · reloading' : ''}` : (this.held.rmb ? 'guard' : '');
    const s = `${def.name}${ammo ? ' — ' + ammo : ''} · stamina ${Math.round(this.stamina)}`;
    if (s !== this._hud) { this._hud = s; this.hudEl.textContent = s; }
  }
  toJSON() { return this.state; }
  load(o) { this.holster(); this.jammed = false; this.reloadT = 0; this.cool = 0; if (o) { this.state = { ...this.state, ...o, drawn: -1 }; } this.starterSync(); }
}
