import * as THREE from 'three';
import { Band } from './Band.js';
import { Synth } from './Synth.js';
import { Music } from './Music.js';

// All sound is synthesized with WebAudio: ambience beds driven by weather and
// depth, spatial emitters streamed by distance, one-shots, NPC murmur voices
// and the radio. Underwater everything passes through a closing low-pass.
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3();

export class AudioEngine {
  constructor(game) {
    this.game = game;
    this.ctx = null;
    this.emitters = new Map();
    this.nextId = 1;
    this.started = false;
    this.gullSilence = 0;
  }
  get g() { return this.game.ctx; }
  // must be called from a user gesture
  start() {
    if (this.started) { try { this.ac.resume(); } catch { /* resumes on the next gesture */ } return; }
    // never let audio take the game down: a failed context just means silence
    try { this.startInner(); } catch (e) { console.warn('[audio] could not start:', e?.message || e); this.started = false; }
  }
  startInner() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = (this.ac = new AC({ latencyHint: 'interactive' }));
    ac.onstatechange = () => { if (ac.state === 'suspended' || ac.state === 'interrupted') { const r = () => { try { ac.resume(); } catch { /**/ } }; addEventListener('pointerdown', r, { once: true }); addEventListener('keydown', r, { once: true }); } };
    this.started = true;
    this.master = ac.createGain(); this.master.gain.value = this.g.settings.volume;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ac.destination);
    this.world = ac.createGain();
    // mix buses (Options: effects, ambience, voices; music has its own) — all into the world chain
    const st = this.g.settings;
    this.busFx = ac.createGain(); this.busFx.gain.value = st.sfxVolume ?? 1; this.busFx.connect(this.world);
    this.busAmb = ac.createGain(); this.busAmb.gain.value = st.ambVolume ?? 1; this.busAmb.connect(this.world);
    this.busVoice = ac.createGain(); this.busVoice.gain.value = st.voiceVolume ?? 1; this.busVoice.connect(this.world);
    this.under = ac.createBiquadFilter(); this.under.type = 'lowpass'; this.under.frequency.value = 20000; this.under.Q.value = 0.7;
    this.world.connect(this.under).connect(this.master);
    this.reverb = ac.createConvolver();
    this.reverb.buffer = this.impulse(3.2, 2.2);
    this.reverbSend = ac.createGain(); this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(this.reverb).connect(this.under);
    this.ui = ac.createGain(); this.ui.gain.value = 0.5; this.ui.connect(this.master);
    this.radio = ac.createGain(); this.radio.gain.value = 0;
    const rbp = ac.createBiquadFilter(); rbp.type = 'bandpass'; rbp.frequency.value = 1400; rbp.Q.value = 0.7;
    this.radio.connect(rbp).connect(this.master);
    this.radioIn = ac.createGain(); this.radioIn.connect(this.radio);
    this.synth = new Synth(ac);
    this.listener = ac.listener;
    this.hrtf = !this.g.settings.isLight;
    this.beds();
    this.music = new Music(this);
  }
  impulse(sec, decay) {
    const ac = this.ac, len = ac.sampleRate * sec;
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }
  noiseSrc(type = 'white') {
    const s = this.ac.createBufferSource();
    s.buffer = this.synth.noise(type); s.loop = true; s.start(this.ac.currentTime, Math.random() * 4);
    return s;
  }
  // ---- ambience beds ----
  beds() {
    const ac = this.ac;
    const mk = (type, filt, f, q, gain = 0, dest = this.busAmb) => {
      const src = this.noiseSrc(type);
      const fl = ac.createBiquadFilter(); fl.type = filt; fl.frequency.value = f; fl.Q.value = q;
      const g = ac.createGain(); g.gain.value = gain;
      src.connect(fl).connect(g).connect(dest);
      return { src, fl, g };
    };
    this.windBed = mk('brown', 'bandpass', 500, 0.6);
    this.windHigh = mk('pink', 'bandpass', 1800, 3);
    this.seaBed = mk('pink', 'lowpass', 420, 0.5);
    this.rainBed = mk('white', 'highpass', 1600, 0.4);
    this.rainLow = mk('pink', 'lowpass', 900, 0.5);
    this.underBed = mk('brown', 'lowpass', 180, 0.7, 0, this.master);
    // deep drone: two low sines beating
    this.drone = ac.createGain(); this.drone.gain.value = 0; this.drone.connect(this.master);
    for (const f of [31, 31.7, 46.5]) { const o = ac.createOscillator(); o.frequency.value = f; o.connect(this.drone); o.start(); }
    // boat engine
    this.engine = this.synth.engine(); this.engine.out.connect(this.busFx);
    // wake hiss: filtered noise that rises with boat speed
    this.wakeHiss = mk('pink', 'bandpass', 1800, 0.6, 0, this.busFx);
    // radio static bed
    this.radioStatic = mk('white', 'bandpass', 2500, 0.5, 0, this.radioIn);
    this.timers = { foghorn: 25, moan: 60, gull: 4, drops: 0 };
    // the Hollows' siren (a slow two-tone wail) and the drone's whine: one each, moved to the nearest source
    const mkLoop = (setup) => { const p = this.ac.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 12; p.rolloffFactor = 1; p.maxDistance = 500; const g = ac.createGain(); g.gain.value = 0; setup(g); g.connect(p).connect(this.busFx); return { p, g }; };
    this.siren = mkLoop((g) => { const o = ac.createOscillator(); o.type = 'sawtooth'; const lfo = ac.createOscillator(); lfo.frequency.value = 0.5; const lg = ac.createGain(); lg.gain.value = 220; lfo.connect(lg).connect(o.frequency); o.frequency.value = 760; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2; o.connect(f).connect(g); o.start(); lfo.start(); });
    this.hum = mkLoop((g) => { for (const fq of [180, 181.5, 362]) { const o = ac.createOscillator(); o.frequency.value = fq; o.type = 'triangle'; o.connect(g); o.start(); } });
  }
  setVolume(v) { if (this.master) this.master.gain.value = v; }

  // ---- spatial emitters (streamed by distance) ----
  addEmitter(def) { const id = this.nextId++; this.emitters.set(id, { def, node: null, timer: Math.random() * 3 }); return id; }
  removeEmitter(id) { const e = this.emitters.get(id); if (e?.node) this.killNode(e.node); this.emitters.delete(id); }
  posOf(def) { if (typeof def.pos === 'function') return def.pos(_v); return Array.isArray(def.pos) ? _v.fromArray(def.pos) : _v.copy(def.pos); }
  // voice cap: at most CAP one-shot sounds started in any 1.2 s (Laptop fewer); over that, new ones are silent
  allow() {
    const now = this.ac.currentTime, cap = this.g.settings.quality === 'laptop' ? 14 : 24;
    this.recent = (this.recent || []).filter((t) => now - t < 1.2);
    if (this.recent.length >= cap) { this.dropped = (this.dropped || 0) + 1; return false; }
    this.recent.push(now); return true;
  }
  panner(pos, ref = 4, rolloff = 1.2, bus = 'fx', always = false) {
    if (!always && !this.allow()) return this.ac.createGain();   // looping emitters (always) are never capped   // a dead end: nothing reaches the speakers
    const p = this.ac.createPanner();
    p.panningModel = this.hrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = 400;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    p.connect(bus === 'voice' ? this.busVoice : bus === 'amb' ? this.busAmb : this.busFx);
    const send = this.ac.createGain(); send.gain.value = 0.25; p.connect(send).connect(this.reverbSend);
    return p;
  }
  killNode(n) { try { n.stop?.(); n.disconnect?.(); n.parts?.forEach((x) => { try { x.stop?.(); } catch { /**/ } x.disconnect?.(); }); } catch { /**/ } }
  continuousNode(def, pos) {
    const ac = this.ac, s = this.synth;
    const p = this.panner(pos, def.type === 'crowd' ? 6 : 3, def.type === 'deepHum' ? 0.6 : 1.3, 'amb', true);
    const parts = [];
    const out = ac.createGain(); out.connect(p); out.gain.value = 0;
    const add = (n) => { parts.push(n); return n; };
    switch (def.type) {
      case 'whistle': { const src = add(this.noiseSrc('pink')); const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + (def.seed % 900); f.Q.value = 25; src.connect(f).connect(out); out.base = 0.9; out.windK = true; break; }
      case 'hum': { for (const h of [1, 2, 3]) { const o = add(ac.createOscillator()); o.frequency.value = (def.freq || 50) * h; const g = ac.createGain(); g.gain.value = 0.06 / h; o.connect(g).connect(out); o.start(); } out.base = 0.5; break; }
      case 'deepHum': { const o = add(ac.createOscillator()); o.frequency.value = 38; const o2 = add(ac.createOscillator()); o2.frequency.value = 57.3; const g = ac.createGain(); g.gain.value = 0.5; o.connect(g); o2.connect(g); g.connect(out); o.start(); o2.start(); out.base = (def.gain || 1) * 0.8; break; }
      case 'generator': { const n = s.chug(add); n.connect(out); out.base = 0.35; break; }
      case 'patrolEngine': { const n = s.chug(add, 22, 6); n.connect(out); out.base = 0.9; break; }
      case 'crowd': { const n = s.murmur(add, 5); n.connect(out); out.base = 0.5 * (def.gain ?? 1); out.dayOnly = true; break; }
      case 'fire': { const src = add(this.noiseSrc('brown')); const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; src.connect(f).connect(out); out.base = 0.25; out.crackle = true; break; }
      case 'band': { const band = new Band(ac, out, def.style, def.seed || 1); out.band = band; parts.push({ stop: () => band.stop(), disconnect() {} }); out.base = 0.55; out.fn = def.gainFn; break; }
      case 'barCrowd': { const n = s.murmur(add, 7); n.connect(out); out.base = 0.6; out.fn = def.gainFn; break; }
      // a choir nobody can find: three low voices on a slow chord, only at night
      case 'choir': { for (const [f, gv] of [[110, 0.05], [138.6, 0.035], [165, 0.03], [220, 0.015]]) { const o = add(ac.createOscillator()); o.type = 'triangle'; o.frequency.value = f; const v = add(ac.createOscillator()); v.frequency.value = 0.2 + Math.random() * 0.2; const vg = ac.createGain(); vg.gain.value = 1.5; v.connect(vg).connect(o.frequency); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; const g = ac.createGain(); g.gain.value = gv; o.connect(lp).connect(g).connect(out); o.start(); v.start(); } out.base = def.gain ?? 0.8; out.nightOnly = true; break; }
      case 'insects': { const src = add(this.noiseSrc('white')); const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 4200 + (def.seed || 0) % 800; f.Q.value = 9; const am = add(ac.createOscillator()); am.frequency.value = 7; const ag = ac.createGain(); ag.gain.value = 0.5; const g = ac.createGain(); g.gain.value = 0.5; am.connect(ag).connect(g.gain); src.connect(f).connect(g).connect(out); am.start(); out.base = 0.25; break; }
      case 'lap': { const src = add(this.noiseSrc('pink')); const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 1.2; src.connect(f).connect(out); out.base = 0.0; out.lap = true; break; }
      default: out.base = 0;
    }
    return { out, panner: p, parts, stop() {}, disconnect() { p.disconnect(); out.disconnect(); } };
  }
  updateEmitters(dt, cam) {
    const t = this.ac.currentTime;
    const night = this.g.time.out.night, wind = this.g.weather.cur.wind;
    for (const e of this.emitters.values()) {
      const def = e.def;
      const pos = this.posOf(def);
      const d = pos.distanceTo(cam);
      const range = def.type === 'choir' ? 120 : def.type === 'bell' ? 220 : def.type === 'band' || def.type === 'barCrowd' ? 70 : def.type === 'deepHum' ? 160 : def.type === 'crowd' ? 140 : def.type === 'patrolEngine' ? 260 : 90;
      const isOneShotType = ['creak', 'drip', 'ropes', 'chimes', 'gulls', 'hammer', 'bell', 'steam', 'whisper', 'handbells'].includes(def.type);
      if (isOneShotType) {
        if (d > range) continue;
        e.timer -= dt;
        if (e.timer <= 0) {
          if (def.type === 'creak') { e.timer = 7 + Math.random() * 16; this.synth.creak(this.panner(pos.clone(), 6, 1), def.heavy); this.cap('creak', d); }
          else if (def.type === 'drip') { e.timer = 0.7 + Math.random() * 2.5; this.synth.drip(this.panner(pos.clone(), 2, 1.5)); }
          else if (def.type === 'ropes') { e.timer = 1.5 + Math.random() * 4; const off = new THREE.Vector3((Math.random() - 0.5) * 60, 1, (Math.random() - 0.5) * 60).add(pos); this.synth.ropeCreak(this.panner(off, 3, 1.4)); }
          // the towns: gulls over Portage, hammering and steam in Rusthold, the Vigil's bells and whispering
          else if (def.type === 'gulls') { e.timer = 4 + Math.random() * 10; if (night < 0.6) this.synth.gull(this.panner(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 8, (Math.random() - 0.5) * 30)), 6, 1)); }
          else if (def.type === 'hammer') { e.timer = (def.rate || 0.6) + Math.random() * 0.5 + (Math.random() < 0.15 ? 3 : 0); if (night < 0.85 || def.always) { const p = this.panner(pos.clone(), 4, 1.2); this.synth.thud(p, 0.5); this.synth.click(p, 1700 + Math.random() * 600); } }
          else if (def.type === 'steam') { e.timer = 3 + Math.random() * 7; this.synth.hiss(this.panner(pos.clone(), 4, 1.2), 0.6 + Math.random() * 1.2); }
          else if (def.type === 'bell') { e.timer = (def.rate || 14) + Math.random() * (def.rate || 14); this.synth.bell(this.panner(pos.clone(), 12, 0.6), def.freq || 120, def.k || 1); }
          else if (def.type === 'handbells') { e.timer = 1.2 + Math.random() * 4 - wind * 1; if (Math.random() < 0.25 + wind * 0.6) this.synth.bell(this.panner(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 1, (Math.random() - 0.5) * 14)), 3, 1.4), 900 + Math.random() * 500, 0.35); }
          else if (def.type === 'whisper') { e.timer = 6 + Math.random() * 12; if (night > 0.3 || def.always) this.synth.breath(this.panner(pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 10, 1.2, (Math.random() - 0.5) * 10)), 2, 1.6)); }
          else if (def.type === 'chimes') { e.timer = 0.4 + Math.random() * (3 - wind * 2.5); if (Math.random() < 0.3 + wind) this.synth.chime(this.panner(pos.clone(), 3, 1.3)); }
        }
        continue;
      }
      if (d > range + 10) { if (e.node) { this.killNode(e.node); e.node.parts.forEach((x) => { try { x.stop(); } catch { /**/ } }); e.node = null; } continue; }
      if (!e.node && d < range) { e.node = this.continuousNode(def, pos); this.cap(def.type, d); }
      if (!e.node) continue;
      const n = e.node;
      if (!n.panner.positionX) continue;
      n.panner.positionX.setTargetAtTime(pos.x, t, 0.05); n.panner.positionY.setTargetAtTime(pos.y, t, 0.05); n.panner.positionZ.setTargetAtTime(pos.z, t, 0.05);
      let g = n.out.base;
      if (n.out.windK) g *= Math.max(0, wind - 0.2) * 1.5;
      if (n.out.dayOnly) g *= 1 - night * 0.8;
      if (n.out.nightOnly) g *= Math.max(0, night - 0.3) * 1.4;
      if (n.out.crackle) g *= 0.7 + Math.random() * 0.6;
      if (n.out.fn) g *= n.out.fn();
      if (n.out.band) { if (g > 0.01) n.out.band.tick(); }
      if (n.out.lap) g = 0.12 + Math.max(0, Math.sin(t * 1.3 + pos.x)) * 0.25 * (0.4 + wind);
      n.out.gain.setTargetAtTime(g, t, 0.15);
    }
  }
  // ---- per-frame ----
  update(dt) {
    if (!this.started) return;
    const g = this.g, ac = this.ac, t = ac.currentTime;
    const cam = g.camera;
    cam.getWorldDirection(_f); _u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const L = this.listener;
    if (L.positionX && Number.isFinite(cam.position.x + cam.position.y + cam.position.z + _f.x + _f.y + _f.z)) {
      L.positionX.setTargetAtTime(cam.position.x, t, 0.02); L.positionY.setTargetAtTime(cam.position.y, t, 0.02); L.positionZ.setTargetAtTime(cam.position.z, t, 0.02);
      L.forwardX.setTargetAtTime(_f.x, t, 0.02); L.forwardY.setTargetAtTime(_f.y, t, 0.02); L.forwardZ.setTargetAtTime(_f.z, t, 0.02);
      L.upX.setTargetAtTime(_u.x, t, 0.02); L.upY.setTargetAtTime(_u.y, t, 0.02); L.upZ.setTargetAtTime(_u.z, t, 0.02);
    } else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z); }
    // siren from the nearest chasing Hollow boat at 3+ stars; the drone's hum wherever the drone is
    try {
      const chase = (g.hollows?.boats || []).filter((b) => b.engaged && b.state === 'chase').sort((a, b) => a.pos.distanceTo(cam.position) - b.pos.distanceTo(cam.position))[0];
      const on = chase && (g.heat?.stars || 0) >= 3;
      if (on) { this.siren.p.positionX.value = chase.pos.x; this.siren.p.positionY.value = chase.pos.y + 3; this.siren.p.positionZ.value = chase.pos.z; }
      this.siren.g.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.4);
      const dr = g.hollows?.drone; const hon = !!dr?.active;
      if (hon) { this.hum.p.positionX.value = dr.pos.x; this.hum.p.positionY.value = dr.pos.y; this.hum.p.positionZ.value = dr.pos.z; }
      this.hum.g.gain.setTargetAtTime(hon ? 0.04 : 0, t, 0.5);
    } catch { /* never let a sound stop the frame */ }
    const w = g.weather.cur;
    const under = g.atmosphere.underwater;
    const depth = Math.max(0, -cam.position.y);
    const height = Math.max(0, cam.position.y);
    const indoor = g.atmosphere.indoor;
    const set = (param, v, tc = 0.3) => param.setTargetAtTime(v, t, tc);
    set(this.under.frequency, under ? Math.max(180, 700 - depth * 12) : 20000, under ? 0.08 : 0.25);
    set(this.windBed.g.gain, (0.05 + w.wind * 0.35 + height * 0.003) * (1 - indoor * 0.6));
    set(this.windBed.fl.frequency, 300 + w.wind * 500 + Math.sin(t * 0.21) * 120 + Math.sin(t * 0.07) * 160, 0.5);
    set(this.windHigh.g.gain, Math.max(0, w.wind - 0.35) * 0.08 * (1 + Math.sin(t * 0.33)) * (1 - indoor));
    set(this.seaBed.g.gain, (0.08 + w.waves * 0.12) * (0.7 + 0.3 * Math.sin(t * 0.4)) * (1 - indoor * 0.5) * (1 / (1 + height * 0.03)));
    set(this.rainBed.g.gain, w.rain * 0.22 * (1 - indoor * 0.7));
    set(this.rainLow.g.gain, w.rain * 0.18);
    set(this.underBed.g.gain, under ? 0.35 + depth * 0.004 : 0, 0.1);
    const nearSounding = Math.hypot(cam.position.x - 96, cam.position.z + 128);
    const droneK = (under ? 0.25 + depth * 0.008 : 0.04 * g.time.out.night) + Math.max(0, 1 - nearSounding / 120) * 0.25 + (g.story.finale ? 0.5 : 0);
    set(this.drone.gain, droneK, 0.8);
    // engine
    const boat = g.boat, piloting = g.player.mode === 'boat';
    const rpm = piloting && !boat.paddling && !boat.engineOff ? 0.2 + Math.abs(boat.throttle) : 0;
    // the engine strains under boost and when the throttle is on but the hull hasn't caught up yet
    const strain = piloting && !boat.paddling && !boat.engineOff ? (boat.boosting ? 0.3 : 0) + Math.max(0, Math.abs(boat.throttle) - boat.speed / 12) * 0.25 : 0;
    this.engine.setRpm(rpm + strain, boat.pos.distanceTo(cam.position));
    // wake hiss rising with speed; water slapping the hull, faster in waves
    set(this.wakeHiss.g.gain, piloting ? Math.min(0.22, boat.speed * 0.022) : 0, 0.4);
    if (piloting) {
      this.slapT = (this.slapT || 0) - dt * (0.6 + Math.abs(boat.pitch) * 8 + boat.speed * 0.08 + g.weather.cur.wind * 0.8);
      if (this.slapT <= 0) { this.slapT = 0.7 + Math.random() * 1.1; this.synth.splash(this.panner(boat.pos.clone().add(_v.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 3)), 2, 1.5), 0.12 + Math.random() * 0.12); }
    }
    if (piloting && (boat.paddling || boat.engineOff) && Math.abs(boat.throttle) > 0.2) { this.paddleT = (this.paddleT || 0) - dt; if (this.paddleT <= 0) { this.paddleT = 1.1; this.synth.splash(this.panner(boat.pos.clone(), 2, 1), 0.3); } }
    // the hull creaks harder the faster you push it
    if (piloting && boat.speed > 2.5) { this.hullT = (this.hullT || 0) - dt * boat.speed * 0.15; if (this.hullT <= 0) { this.hullT = 2 + Math.random() * 3; this.synth.ropeCreak(this.panner(boat.pos.clone(), 2, 1.5)); } }
    // occasional far sounds
    const T = this.timers;
    T.foghorn -= dt; T.moan -= dt; T.gull -= dt;
    this.gullSilence = Math.max(0, this.gullSilence - dt);
    if (T.foghorn <= 0) { T.foghorn = 70 + Math.random() * 90; this.cap('foghorn'); const a = Math.random() * 6.28; this.synth.foghorn(this.panner(cam.position.clone().add(new THREE.Vector3(Math.cos(a) * 600, 10, Math.sin(a) * 600)), 200, 0.3)); }
    if (T.moan <= 0) { T.moan = (under ? 25 : 70) + Math.random() * 80; if (under || g.time.out.night > 0.5 || Math.random() < 0.3) this.play('deepMoan'); }
    if (T.gull <= 0) {
      T.gull = 2 + Math.random() * 7;
      if (!under && this.gullSilence <= 0 && g.time.out.night < 0.5 && w.rain < 0.5) {
        const p = g.birds?.randomBirdPos() || cam.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 120, 30, (Math.random() - 0.5) * 120));
        this.synth.gull(this.panner(p, 12, 1)); if (Math.random() < 0.3) this.cap('gull');
      }
    }
    // rain drops on surfaces
    if (w.rain > 0.1 && !under) { T.drops -= dt; if (T.drops <= 0) { T.drops = 0.05 / w.rain; this.synth.tick(this.world, 0.03 * w.rain); } }
    // radio static level
    if (this.radioOn) set(this.radioStatic.g.gain, this.radioVoice === 'static' ? 0.2 : this.radioVoice === 'numbers' ? 0.07 + (1 - g.time.out.night) * 0.06 : 0.025);
    this.updateEmitters(dt, cam.position);
    this.music?.update(dt);
    // your own breathing underwater; ear pressure at depth thresholds
    if (under) { this.br = (this.br || 0) - dt; if (this.br <= 0) { this.br = 3.4; this.synth.breath(this.master); } }
    const band = Math.floor(depth / 10);
    if (under && band > (this.lastBand ?? 0)) this.play('earPop');
    this.lastBand = under ? band : 0;
    // heartbeat on low oxygen
    const s = g.survival;
    if (s && g.player.headUnder && s.oxygen < 35) { this.hb = (this.hb || 0) - dt; if (this.hb <= 0) { this.hb = 0.5 + s.oxygen / 60; this.synth.heartbeat(this.master); } }
  }
  cap(type, d = 0) {
    const C = { creak: '[metal groans]', crowd: '[voices, bargaining]', generator: '[a generator chugs]', patrolEngine: '[a patrol engine, somewhere]', deepHum: '[a low hum from below]', fire: '[a fire crackles]', whistle: '[wind through broken glass]', gull: '[gulls]', foghorn: '[a distant foghorn]', moan: '[something vast, far below]', thunder: '[thunder]', tone: '[a deep tone shakes the water]', loudspeaker: '[a loudspeaker]', heartbeat: '[your heartbeat]' };
    if (C[type] && d < 120) this.game.ctx.events.emit('caption', C[type]);
  }
  loudspeaker(pos, dur) { if (this.started) { this.synth.voice(this.panner(pos.clone().setY(3), 30, 0.6), dur, 0.75, true); this.cap('loudspeaker'); } }
  // Drop everything but the deepest sounds for a moment before something big.
  silence(sec = 3) {
    if (!this.started) return;
    const t = this.ac.currentTime;
    this.world.gain.cancelScheduledValues(t);
    this.world.gain.setTargetAtTime(0.08, t, 0.4);
    this.world.gain.setTargetAtTime(1, t + sec, 1.5);
  }
  // ---- one-shots ----
  play(name, opts = {}) {
    if (!this.started) return;
    const s = this.synth, g = this.g, cam = g.camera.position;
    switch (name) {
      case 'answerTone': s.deepTone(this.master, 8, 0.35); this.cap('tone'); break;
      case 'ropeSnap': s.thud(this.world, 3); s.creak(this.world, true); break;
      case 'chimeSwell': for (let i = 0; i < 5; i++) setTimeout(() => s.chime(this.ui), i * 380); break;
      case 'ping': s.click(this.master, 2400); s.click(this.master, 2400, 0.9); s.click(this.master, 2400, 1.7); break;
      case 'earPop': s.thud(this.master, 0.6); break;
      case 'breath': s.breath(this.master); break;
      case 'deepMoan': this.cap('moan'); s.moan(this.panner(cam.clone().add(new THREE.Vector3((Math.random() - 0.5) * 200, -80, (Math.random() - 0.5) * 200)), 60, 0.4)); break;
      case 'deepTone': s.deepTone(this.master, 22); this.cap('tone'); break;
      case 'hydrophone': s.clicks(this.master, 9); break;
      case 'thunder': s.thunder(this.world, opts.dist || 1000); break;
      case 'pickup': s.click(this.ui, 900); s.click(this.ui, 1300, 0.06); break;
      case 'page': s.page(this.ui); break;
      case 'ui': s.click(this.ui, 700); break;
      case 'bubbles': s.bubbles(this.master, opts.n || 6); break;
      default: break;
    }
  }
  footstep(e) {
    if (!this.started) return;
    this.synth.step(this.panner(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), 1.5, 2), e.surface, e.speed);
  }
  splash(pos, k) { if (this.started) this.synth.splash(this.panner(pos.clone(), 3, 1.2), k); }
  impact(pos, k) { if (this.started) { this.synth.thud(this.panner(pos.clone(), 4, 1), k); this.synth.creak(this.panner(pos.clone(), 4, 1), true); } }
  // pitch: the speaker's own voice pitch (Roster.voicePitch); without one, bigger people sound lower
  speak(pos, dur, scale = 1, pitch) { if (this.started) this.synth.voice(this.panner(pos.clone().setY(pos.y + 1.6), 2, 1.6, 'voice'), dur, pitch ?? 1 / scale); }
  setMix(k, v) { const b = { sfx: this.busFx, amb: this.busAmb, voice: this.busVoice }[k]; if (b) b.gain.value = v; }
  // where a shot happens shapes its tail: indoors, over water, in the open
  envAt(pos) { const g = this.g; if (g.atmosphere.indoor > 0.5) return 'indoor'; const gy = g.collision.groundAt(pos.x, pos.z, pos.y + 1); return (g.player.mode === 'boat' || !Number.isFinite(gy) || gy < (g.waves?.height(pos.x, pos.z) ?? 0) - 0.5) ? 'water' : 'open'; }
  gunKind(def) { if (!def) return 'rifle'; const p = def.projectile; if (p === 'flare') return 'flare'; if (p === 'bolt' || p === 'stone') return 'bow'; if (def.pellets || /shotgun|pipe|fowler/.test(def.name.toLowerCase())) return 'shotgun'; if (/nail/.test(def.name.toLowerCase())) return 'nail'; if (/pistol|revolver|holdout/.test(def.name.toLowerCase())) return 'pistol'; return 'rifle'; }
  gunshot(pos, def) {
    if (!this.started) return;
    const kind = typeof def === 'string' ? (/carbine|rifle/.test(def) ? 'rifle' : 'pistol') : this.gunKind(def);
    const d = pos.distanceTo(this.g.camera.position);
    const p = this.panner(pos.clone().setY(pos.y + 1.3), 8, 0.9);
    // far shots lose their top end
    let dest = p; if (d > 60) { const lp = this.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(500, 6000 - d * 18); lp.connect(p); dest = lp; }
    this.synth.gunshot(dest, kind, this.envAt(pos));
  }
  hollowBreath(pos) { if (this.started) this.synth.maskBreath(this.panner(pos.clone().setY(pos.y + 1.6), 1.5, 2, 'voice')); }
  chatter(pos) { if (this.started) { const p = this.panner(pos.clone().setY(pos.y + 1.5), 3, 1.4, 'voice'); this.synth.click(p, 1800); this.synth.voice(p, 1.2 + Math.random(), 0.9, true); } }
  radioTune(voice) {
    if (!this.started) return;
    this.radioOn = !!voice; this.radioVoice = voice;
    const t = this.ac.currentTime;
    this.radio.gain.setTargetAtTime(voice ? 0.9 : 0, t, 0.05);
    this.radioStatic.g.gain.setTargetAtTime(voice ? 0.2 : 0, t, 0.02);
    if (voice) this.radioStatic.g.gain.setTargetAtTime(0.03, t + 0.6, 0.2);
  }
  radioSpeak(voice, dur, text, pitch = 0.85) {
    if (!this.started || !this.radioOn) return;
    if (voice === 'numbers') this.synth.numbersVoice(this.radioIn, dur);
    else if (voice === 'song') this.synth.sing(this.radioIn, dur);
    else if (voice === 'hymn') { this.synth.sing(this.radioIn, dur, 0.8); this.synth.sing(this.radioIn, dur, 1.2); }
    else this.synth.voice(this.radioIn, dur, pitch, true);
  }
}
