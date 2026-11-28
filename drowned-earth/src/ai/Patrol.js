import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { prepGeometry, boxGeometry } from '../world/Builder.js';
import { mat } from '../world/Materials.js';
import { LAYER_FX } from '../render/Pipeline.js';
import { buildBoat } from '../vehicles/Hulls.js';
import { buildHollowBoat, VARIANTS } from '../vehicles/HollowBoats.js';

// Hollow patrol boat with a state machine:
//   patrol → suspicious (heard an engine / saw a lamp) → search → chase → stop (boarding)
// Detection uses the searchlight cone + line of sight, the player's boat noise,
// lamps, fog, and distance. Hide by cutting the engine (C), killing lights and
// putting a building between you and the beam. Standing decides how a stop goes.
const ROUTE = [[-620, 600], [620, 600], [640, -40], [600, -620], [-600, -640], [-640, 60]];
const FOG_ROUTE = [[180, 330], [250, 160], [380, 120], [440, 300], [300, 400]]; // fog-night run past Portage
const LINES = {
  suspicious: ['Engine noise, port side. Bring the light round.', 'Hold. Did you hear that?'],
  chase: ['Unregistered craft! Heave to and show your wrist!', 'Cut your engine and stand where we can see you!', 'Heave to! This is the Hollows!'],
  lost: ['Lost them in the wreck. Mark it.', "Probably a drifter. Let's go."],
  // by Heat: warnings at 1, halt orders at 2, threats from 3, then the hunt
  warn1: ['Vessel ahead, this is a Hollow patrol. Reduce speed and show your lights.', 'Small craft, you are in a patrolled channel. Identify yourself.'],
  halt2: ['Heave to. I will not ask again.', 'Engine off. Hands on the rail. Prepare to be boarded.'],
  threat3: ['You are refusing a lawful stop. We will ram.', 'All units: that boat does not reach the breakwater.'],
  hunt4: ['Net launcher armed. Last chance to cut your engine.', 'Close the channel. Box them in.'],
  hunt5: ['The Marshal wants them alive. Mostly.', 'Every boat on this channel is now a Hollow boat. Stop.'],
};

export class Patrol {
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    this.response = !!opts.response;
    const parts = [];
    const add = (g, c, x, y, z) => { g.translate(x, y, z); parts.push(prepGeometry(g, c)); };
    add(boxGeometry(3, 1.6, 10), [0.16, 0.18, 0.24], 0, 0.3, 0);
    add(boxGeometry(2.2, 1.6, 3.5), [0.22, 0.24, 0.3], 0, 1.9, 0.8);
    add(boxGeometry(0.12, 2.5, 0.12), [0.3, 0.3, 0.3], 0, 3.6, 1.5);
    add(boxGeometry(3.1, 0.25, 10.1), [0.82, 0.82, 0.78], 0, 1.0, 0);
    add(boxGeometry(0.6, 0.5, 0.8), [0.12, 0.12, 0.14], 0, 2.9, -1.2);
    this.group = new THREE.Group();
    // the interceptor: a lofted Hollows hull (falls back to the old box boat without data)
    // a real Hollow boat: skiff / pursuit boat / heavy cutter (vehicles/HollowBoats.js)
    this.setVariant(opts.variant || 'skiff');
    this.red = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    this.red.position.set(0, 4.9, 1.5);
    this.group.add(this.red);
    this.spot = new THREE.SpotLight(0xe8f2ff, 0, 170, 0.13, 0.4, 1.0);
    this.spot.position.set(0, (this.hull?.userData.roofY ?? 3) + 0.15, (this.hull?.userData.hz ?? 0) - (this.hull?.userData.hl ?? 3) * 0.3);
    this.spot.layers.enableAll();
    this.spotTarget = new THREE.Object3D();
    this.spot.target = this.spotTarget;
    this.group.add(this.spot);
    const cg = new THREE.ConeGeometry(9, 70, 16, 1, true); cg.translate(0, -35, 0); cg.rotateX(-Math.PI / 2);
    // volumetric-looking beam: additive, brightest near the lamp, fading with
    // distance, and soft at the cone's silhouette (no hard wedge edges)
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { opacity: { value: 0 }, color: { value: new THREE.Color(0xcfe4ff) } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float opacity; uniform vec3 color; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float along = pow(vUv.y, 1.6);                       // 1 at the lamp, 0 at the far end
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.8); // fade where the cone is seen edge-on
          gl_FragColor = vec4(color * opacity * along * edge * 2.2, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    Object.defineProperty(beamMat, 'opacity', { get() { return this.uniforms.opacity.value; }, set(v) { if (this.uniforms) this.uniforms.opacity.value = v; } });
    this.beam = new THREE.Mesh(cg, beamMat);
    this.beam.layers.set(LAYER_FX);
    this.group.add(this.beam);
    ctx.scene.add(this.group, this.spotTarget);
    this.route = ROUTE; this.seg = 0; this.u = 0;
    this.pos = new THREE.Vector3(ROUTE[0][0], 0, ROUTE[0][1]);
    this.heading = 0;
    this.state = 'patrol';
    this.stateT = 0;
    this.target = new THREE.Vector3();
    this.lastSeen = new THREE.Vector3();
    this.sweep = 0;
    this.awareness = 0;   // 0..1 build-up before a sighting counts
    this.cooldown = 0;
    this.emitter = null;
    this.forceActive = false;
    this.lineT = 0;
  }
  get active() {
    if (this.response) return this.engaged || this.leaving;
    if (this.ctx.settings.difficulty === 'calm') return false;
    const h = this.ctx.time.hour;
    return this.forceActive || h >= 21 || h < 4.5 || this.ctx.heat.hunted || this.ctx.params.has('patrol');
  }
  setVariant(v) {
    if (this.variant === v && this.hull) return;
    if (this.hull) this.group.remove(this.hull);
    this.variant = v; this.hull = buildHollowBoat(v); this.group.add(this.hull); this.bar = this.hull.userData.lights;
    this.vdef = VARIANTS[v]; this.len = this.vdef.hull.length;
    if (this.spot) this.spot.position.set(0, this.hull.userData.roofY + 0.15, this.hull.userData.hz - this.hull.userData.hl * 0.3);
  }
  setState(s) { if (this.state !== s) { this.state = s; this.stateT = 0; this.ctx.events.emit('patrol:state', s); } }
  say(kind) {
    if (this.lineT > 0) return;
    this.lineT = 7;
    // the loudspeaker escalates with Heat
    const stars = this.ctx.heat?.stars || 0;
    if (kind === 'chase') kind = stars >= 5 ? 'hunt5' : stars >= 4 ? 'hunt4' : stars >= 3 ? 'threat3' : stars >= 2 ? 'halt2' : 'chase';
    if (kind === 'suspicious' && stars >= 1) kind = 'warn1';
    const l = LINES[kind] || LINES.chase; const text = l[Math.floor(Math.random() * l.length)];
    if (this.pos.distanceTo(this.ctx.player.position) < 160) { this.ctx.ui.subtitle(`Loudspeaker: ${text}`, 4, 'radio'); this.ctx.audio?.loudspeaker(this.pos, 3.5); }
  }
  // Fog-bound night: a patrol sweeps past Portage on the first night.
  startFogRun() { this.route = FOG_ROUTE; this.seg = 0; this.u = 0; this.pos.set(FOG_ROUTE[0][0], 0, FOG_ROUTE[0][1]); this.forceActive = true; this.fogRun = true; }
  moveToward(p, speed, dt) {
    const d = new THREE.Vector3(p.x - this.pos.x, 0, p.z - this.pos.z);
    const len = d.length();
    if (len < 0.5) return len;
    d.divideScalar(len);
    const want = Math.atan2(-d.x, -d.z);
    let diff = want - this.heading; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
    this.heading += Math.max(-1.2 * dt, Math.min(1.2 * dt, diff));
    const f = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading)), v = f.clone().multiplyScalar(speed);
    // swept in ≤0.3 m steps, three circles along the keel: never through a raft, however long the frame
    const n = Math.min(8, Math.max(1, Math.ceil((speed * dt) / 0.3))), half = (this.len || 9) * 0.32, r = (this.vdef?.hull.beam || 2.8) * 0.5, col = this.ctx.collision, c = this._hc || (this._hc = new THREE.Vector3());
    for (let k = 0; k < n; k++) {
      this.pos.addScaledVector(v, dt / n);
      for (const off of [half, 0, -half]) { c.set(this.pos.x + f.x * off, 0, this.pos.z + f.z * off); const px = c.x, pz = c.z; col.resolveHull(c, off === 0 ? r : r * 0.8, v); this.pos.x += c.x - px; this.pos.z += c.z - pz; }
    }
    if (!Number.isFinite(this.pos.x + this.pos.z)) this.pos.set(this.lastGoodX ?? 0, 0, this.lastGoodZ ?? 0); else { this.lastGoodX = this.pos.x; this.lastGoodZ = this.pos.z; }
    this.speed = speed;
    return len;
  }
  // 0..1 how visible the player is to this patrol right now
  visibility(dir) {
    const { player, boat, weather, collision, atmosphere } = this.ctx;
    if (player.headUnder) return 0;
    if ((this.ctx.smokes || []).some((s) => s.until > performance.now() / 1000 && s.pos.distanceTo(player.position) < s.r)) return 0;   // smoke
    const sp = this.spot.getWorldPosition(new THREE.Vector3());
    const toP = player.eye.clone().sub(sp);
    const d = toP.length();
    const fog = Math.exp(-Math.pow(atmosphere.fog.near * d * 1.3, 2));
    let v = 0;
    const inBeam = d < 150 && toP.clone().normalize().dot(dir) > Math.cos(0.16);
    if (inBeam) v = 1;
    else if (d < 30) v = 0.35;
    const lit = (boat.lantern || boat.spotOn || player.flashlight) ? 1 : 0;
    if (lit && d < 220) v = Math.max(v, 0.6);
    if (v > 0 && collision.raycast(sp, toP.normalize(), d) < d - 1.5) v = 0; // occluded
    return v * fog * (1 - weather.cur.rain * 0.3);
  }
  update(dt) {
    const { waves, player, boat, heat, ui } = this.ctx;
    const on = this.active;
    this.group.visible = on;
    if (!on) { this.spot.intensity = 0; this.setState('patrol'); return; }
    this.stateT += dt; this.cooldown = Math.max(0, this.cooldown - dt); this.lineT = Math.max(0, this.lineT - dt);
    this.speed = (this.speed || 0) * Math.pow(0.1, dt);   // set again by moveToward while under way
    const fwd = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    // beam aim
    this.sweep += dt * (this.state === 'patrol' ? 0.35 : 0.9);
    let dir;
    if (this.state === 'chase' || this.state === 'stop') dir = player.eye.clone().sub(this.pos).setY(0).normalize().setY(-0.08).normalize();
    else if (this.state === 'suspicious' || this.state === 'search') { const toT = this.target.clone().sub(this.pos).setY(0).normalize(); const a = Math.sin(this.sweep) * 0.5; dir = toT.applyAxisAngle(new THREE.Vector3(0, 1, 0), a).setY(-0.1).normalize(); }
    else { const a = Math.sin(this.sweep) * 1.1; dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).setY(-0.12).normalize(); }
    const vis = this.visibility(dir);
    const noise = player.mode === 'boat' ? boat.noise() : player.mode === 'swim' ? 6 : 0;
    const d = this.pos.distanceTo(player.position);
    const heard = d < noise * (1 - this.ctx.weather.cur.rain * 0.4);
    this.awareness = Math.max(0, Math.min(1, this.awareness + (vis > 0.2 ? vis * dt * 1.4 : -dt * 0.25)));
    const seen = this.awareness > 0.6;
    if (seen) this.lastSeen.copy(player.position);
    switch (this.state) {
      case 'patrol': {
        const r = this.route, a = r[this.seg], b = r[(this.seg + 1) % r.length];
        const len = this.moveToward({ x: b[0], z: b[1] }, 7, dt);
        if (len < 6) { this.seg = (this.seg + 1) % r.length; if (this.fogRun && this.seg === 0) { this.fogRun = false; this.forceActive = false; this.route = ROUTE; } }
        if (this.cooldown <= 0 && (seen || (heated(heat) && vis > 0.1))) { this.setState('chase'); this.say('chase'); }
        else if (this.cooldown <= 0 && (heard || vis > 0.1)) { this.target.copy(player.position); this.setState('suspicious'); this.say('suspicious'); }
        break;
      }
      case 'suspicious':
        this.moveToward(this.target, 4, dt);
        if (seen) { this.setState('chase'); this.say('chase'); }
        else if (heard) this.target.lerp(player.position, dt * 0.5);
        else if (this.stateT > 12) this.setState('search');
        break;
      case 'search':
        this.moveToward(this.target.clone().add(new THREE.Vector3(Math.cos(this.stateT * 0.3) * 25, 0, Math.sin(this.stateT * 0.3) * 25)), 5, dt);
        if (seen) { this.setState('chase'); this.say('chase'); }
        else if (heard) { this.target.copy(player.position); this.setState('suspicious'); }
        else if (this.stateT > 22) { this.say('lost'); this.setState('patrol'); this.cooldown = 20; this.ctx.events.emit('patrol:evaded'); }
        break;
      case 'chase': {
        this.moveToward(seen ? player.position : this.lastSeen, this.vdef?.speed || 11, dt);
        // the bow net launcher, at 4+ stars: the net fouls your prop for a few seconds
        if (stars0(heat) >= 4 && this.vdef?.net && d < 24 && player.mode === 'boat' && (this.netT = (this.netT || 0) - dt) <= 0) { this.netT = 9; this.netting = 3; this.ctx.ui.subtitle('A thump from their bow — a weighted net arcs out and wraps your stern.', 3); this.ctx.events.emit('noise', { pos: this.pos.clone(), level: 0.8 }); this.ctx.events.emit('hollows:net'); }
        if (heat.stars < 1) heat.add(dt * 2.2, null);
        this.say('chase');
        if (!seen && this.awareness < 0.3) { this.target.copy(this.lastSeen); this.setState('search'); }
        const stars = heat.stars;
        if (d < 16 && player.mode === 'boat' && boat.speed < (stars >= 3 ? 4.5 : 2.5)) this.startStop();
        // boarding crews ram: a shove and a crunch
        if (stars >= 3 && d < 6.5 && player.mode === 'boat' && (this.ramT = (this.ramT || 0) - dt) <= 0) {
          this.ramT = 2.5;
          const push = boat.pos.clone().sub(this.pos).setY(0).normalize().multiplyScalar(3.5);
          boat.vel.add(push); boat.hull = Math.max(0, boat.hull - 6 * 100 / (boat.type?.stats.hull || 100));
          this.ctx.events.emit('boat:impact', { speed: 6, pos: boat.pos.clone() }); this.ctx.events.emit('shake', 0.9);
          if (boat.type?.stats.ram && boat.speed > 4) heat.crime('ram_hollow', 'Rammed a Hollow boat');
        }
        if (d < 16 && player.mode !== 'boat' && !player.headUnder && this.stateT > 4) { ui.whisper('The searchlight pins you. A voice: "We know that boat. We\'ll find it." They leave a buoy marker and move on.'); heat.add(15, 'seen on foot'); this.setState('patrol'); this.cooldown = 60; }
        break;
      }
      case 'blockade':
        // hold the line broadside; anything that comes close gets chased
        this.heading += ((this.blockHeading ?? this.heading) - this.heading) * Math.min(1, dt);
        if (seen && d < 70) { this.setState('chase'); this.say('chase'); }
        break;
      case 'stop':
        boat.vel.multiplyScalar(0.9);
        if (player.mode === 'boat' && boat.speed > 3.5 && this.stateT > 1.5 && !ui.open) { heat.add(30, 'fled an inspection'); ui.whisper('You open the throttle. Shouts behind you, then the searchlight swings after you.'); this.setState('chase'); }
        break;
      default: break;
    }
    if (this.netting > 0) { this.netting -= dt; boat.vel.multiplyScalar(Math.pow(0.2, dt)); }
    // visuals: real buoyancy — sit on the waves, pitch and roll with them, lift the bow at speed
    const f2 = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading)), s2 = new THREE.Vector3(-f2.z, 0, f2.x), Lh = (this.len || 9) * 0.4, Bh = (this.vdef?.hull.beam || 2.8) * 0.4;
    const hb = waves.height(this.pos.x + f2.x * Lh, this.pos.z + f2.z * Lh), hs = waves.height(this.pos.x - f2.x * Lh, this.pos.z - f2.z * Lh);
    const hp = waves.height(this.pos.x + s2.x * Bh, this.pos.z + s2.z * Bh), hq = waves.height(this.pos.x - s2.x * Bh, this.pos.z - s2.z * Bh);
    const spd = this.speed || 0, lift = Math.min(0.09, spd * 0.007);
    this.pos.y = (hb + hs + hp + hq) / 4 - 0.15;
    this.pitchA = (this.pitchA || 0) + ((Math.atan2(hb - hs, Lh * 2) + lift) - (this.pitchA || 0)) * Math.min(1, dt * 3);
    this.rollA = (this.rollA || 0) + (Math.atan2(hp - hq, Bh * 2) - (this.rollA || 0)) * Math.min(1, dt * 3);
    this.group.position.copy(this.pos);
    this.group.rotation.set(0, 0, 0); this.group.rotateY(this.heading); this.group.rotateX(this.pitchA); this.group.rotateZ(-this.rollA);
    this.group.updateMatrixWorld();
    // far away: just the hull (the detail kit and crew are for close looks)
    const camD = this.ctx.camera.position.distanceTo(this.pos);
    if (this.hull?.userData.detail) this.hull.userData.detail.visible = camD < 220;
    // a V-wake and bow spray on the water, like the player's boat
    this.wakeT = (this.wakeT || 0) - dt;
    if (spd > 2 && camD < 160 && this.wakeT <= 0) { this.wakeT = 0.3; const st = this.pos.clone().addScaledVector(f2, -Lh * 1.1); this.ctx.water.ripple(st.x, st.z, Math.min(1.4, spd * 0.12), 1.3 + spd * 0.12); this.ctx.water.ripple(this.pos.x + f2.x * Lh * 1.2, this.pos.z + f2.z * Lh * 1.2, Math.min(1, spd * 0.08), 1.6); }
    const sp = this.spot.getWorldPosition(new THREE.Vector3());
    this.spotTarget.position.copy(sp).addScaledVector(dir, 40); this.spotTarget.updateMatrixWorld();
    this.spot.intensity = 1100;
    const localDir = dir.clone().applyQuaternion(this.group.quaternion.clone().invert());
    this.beam.position.copy(this.spot.position);
    this.beam.lookAt(this.beam.position.clone().add(localDir)); this.beam.rotateY(Math.PI);
    const camIn = this.ctx.camera.position.distanceTo(this.pos) < 75 ? 0.35 : 1;
    this.beam.material.opacity = Math.min(0.09, 0.03 + this.ctx.atmosphere.fog.near * 6 + this.ctx.weather.cur.rain * 0.03) * camIn;
    this.red.visible = !this.bar && Math.sin(waves.time * 3) > 0;
    if (this.bar?.red) { const f = Math.sin(waves.time * 9) > 0; const hot = this.state === 'chase' || this.state === 'blockade'; this.bar.red.material.color.setHex(hot && f ? 0xff2020 : 0x330808); this.bar.blue.material.color.setHex(hot && !f ? 0x2050ff : 0x080818); }
    if (!this.emitter && this.ctx.audio?.started) this.emitter = this.ctx.audio.addEmitter({ type: 'patrolEngine', pos: (v) => v.copy(this.pos) });
    if (this.ctx.audio?.started) this.ctx.audio.danger = this.state === 'chase' ? 1 : this.state === 'search' || this.state === 'suspicious' ? 0.5 : 0;
  }
  startStop() {
    if (this.state === 'stop') return;
    this.setState('stop');
    this.ctx.events.emit('patrol:stop');
    this.ctx.ui.openInspection(this);
  }
  endStop(outcome) {
    this.setState('patrol');
    this.cooldown = 90;
    this.awareness = 0;
    this.ctx.events.emit('patrol:stopEnded', outcome);
  }
  // The boarding search: Standing decides the tone; contraband is seized.
  inspect() {
    const { standing, inventory, heat, data } = this.ctx;
    const out = { lines: [], seized: [], fine: 0, forged: false };
    const mode = standing.info().patrol;
    out.forged = standing.inspect();
    if (out.forged) out.lines.push('"This is Sal\'s work." The Hollow snaps your yellow tag in half and writes your boat\'s name in a ledger.');
    const searched = mode === 'search' || mode === 'seize' || out.forged || heat.value > 40;
    if (!searched) { out.lines.push('A Hollow glances at your wrist, nods, and waves you on. "Safe waters."'); return out; }
    for (const [id, n] of Object.entries(inventory.items)) {
      const d = data.items.items[id];
      if (!d) continue;
      let contraband = d.tags.includes('contraband') || (mode === 'seize' && d.tags.includes('sealed') && id !== 'seal');
      // a smuggler's hidden hold: they usually walk right over it
      if (contraband && this.ctx.boat.type?.stats.hiddenHold && Math.random() < 0.8) { out.hidden = (out.hidden || 0) + 1; contraband = false; }
      if (contraband) { inventory.remove(id, n); out.seized.push(`${d.name}${n > 1 ? ' ×' + n : ''}`); }
    }
    if (out.hidden) out.lines.push('A Hollow stands on the false deck for a full minute, talking about his sister\'s wedding. He never looks down.');
    if (out.seized.length) { heat.crime('contraband_found', 'Contraband found'); out.fine = Math.min(inventory.count('scrap'), 5 + Math.round(heat.value / 10)); if (out.fine) inventory.remove('scrap', out.fine); }
    out.lines.push(mode === 'seize' ? 'They search the boat like it owes them something. A conscript deckhand opens your locker, sees the dive tally on your sleeve, and quietly closes it again.' : 'They search the boat, unhurried, thorough.');
    if (out.seized.length) out.lines.push(`Seized: ${out.seized.join(', ')}.${out.fine ? ` Fined ${out.fine} scrap.` : ''}`);
    else out.lines.push('They find nothing worth taking. That is almost a disappointment to them.');
    return out;
  }
}
const heated = (heat) => heat.value > 55;
const stars0 = (heat) => heat?.stars || 0;
