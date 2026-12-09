/**
 * The game's sound: original procedural WebAudio only, no samples.
 *
 *   music stems -> music mix -> hit low-pass -> duck -> music volume --\
 *   sfx voices  ---------------------------------------> sfx volume ----> master -> limiter -> out
 *   beds (wind, wing buzz, draft hum) -----------------> sfx volume --/
 *
 * Music: see music.ts (132 BPM chiptune, a variation per space, stems layered by Flow).
 * SFX: wing buzz pitched with speed, pollen notes quantised to the music's 16th grid in its key,
 * boost whoomp, near-miss whoosh, hit thud (with a brief low-pass on the music), wasp warning
 * buzz, countdown beeps, overtake whoosh, finish cheer. Big moments duck the music.
 * The context starts on the first user gesture (browsers block audio before one).
 */
import { Music, type Stems } from './music';

export class Sfx {
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicVol: GainNode | null = null;
  private duck: GainNode | null = null;
  private musicLp: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private buzzOsc: OscillatorNode | null = null;
  private buzzGain: GainNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  music: Music | null = null;
  private stems: Stems | null = null;
  private vol = { music: 0.6, sfx: 0.75, muted: false };

  get muted(): boolean {
    return this.vol.muted;
  }

  /** Apply the Settings mix (0..1 each, plus mute). */
  setMix(music: number, sfx: number, muted: boolean): void {
    this.vol = { music, sfx, muted };
    const c = this.ctx;
    if (!c || !this.master || !this.musicVol || !this.sfxBus) return;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.7, c.currentTime, 0.03);
    this.musicVol.gain.setTargetAtTime(music * 0.55, c.currentTime, 0.03);
    this.sfxBus.gain.setTargetAtTime(sfx, c.currentTime, 0.03);
  }

  /** Call from a pointer/key handler. */
  /**
   * Call from a pointer/key handler. Nothing is created and nothing plays before this: iOS
   * (and every browser's autoplay policy) only lets audio start from a user gesture.
   */
  unlock(): void {
    if (this.ctx) {
      const live = this.ctx as AudioContext;
      // iOS also reports 'interrupted' (a call, Siri, another app's audio): any gesture resumes
      if (live.state !== 'running' && live.state !== 'closed' && live.resume) void live.resume();
      return;
    }
    const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.build(ctx, true);
      // iOS WebKit unlocks audio on a touchend/click gesture: play one silent sample from inside it
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      if (ctx.state !== 'running') void ctx.resume();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) void ctx.suspend();
        else void ctx.resume();
      });
    } catch {
      this.ctx = null;
    }
  }

  /** Build the graph on an OfflineAudioContext (scripts/audio-levels.mjs measures the mix). */
  attachOffline(ctx: OfflineAudioContext): void {
    this.build(ctx, false);
  }

  private build(ctx: BaseAudioContext, live: boolean): void {
    {
      this.ctx = ctx;
      // master limiter: nothing clips, however many voices stack up
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -4;
      lim.knee.value = 0;
      lim.ratio.value = 20;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      lim.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(lim);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicVol = ctx.createGain();
      this.musicVol.connect(this.master);
      this.duck = ctx.createGain();
      this.duck.connect(this.musicVol);
      this.musicLp = ctx.createBiquadFilter();
      this.musicLp.type = 'lowpass';
      this.musicLp.frequency.value = 18000;
      this.musicLp.connect(this.duck);
      const mk = (): GainNode => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(this.musicLp!);
        return g;
      };
      this.stems = { drums: mk(), bass: mk(), arp: mk(), lead: mk() };
      this.music = new Music(ctx, this.stems);
      if (live) this.music.start();
      this.setMix(this.vol.music, this.vol.sfx, this.vol.muted);
      this.layers(0, false, 'title');

      // noise for wind and one-shots
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let seed = 12345;
      let lp = 0;
      for (let i = 0; i < len; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const n = seed / 0x7fffffff - 0.5;
        lp = lp * 0.6 + n * 0.4;
        ch[i] = lp * 1.6;
      }
      this.noiseBuf = buf;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 500;
      this.windFilter.Q.value = 0.7;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0;
      src.connect(this.windFilter).connect(this.windGain).connect(this.sfxBus);
      src.start();

      // wing buzz: a sawtooth whose pitch follows speed, chopped by a wing-beat LFO
      this.buzzOsc = ctx.createOscillator();
      this.buzzOsc.type = 'sawtooth';
      this.buzzOsc.frequency.value = 180;
      const bf = ctx.createBiquadFilter();
      bf.type = 'bandpass';
      bf.frequency.value = 900;
      bf.Q.value = 1.2;
      const am = ctx.createGain();
      am.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 38;
      const lfoAmt = ctx.createGain();
      lfoAmt.gain.value = 0.5;
      lfo.connect(lfoAmt).connect(am.gain);
      this.buzzGain = ctx.createGain();
      this.buzzGain.gain.value = 0;
      this.buzzOsc.connect(bf).connect(am).connect(this.buzzGain).connect(this.sfxBus);
      this.buzzOsc.start();
      lfo.start();

      // slipstream hum: rises in pitch and level as the draft builds
      this.humOsc = ctx.createOscillator();
      this.humOsc.type = 'sine';
      this.humOsc.frequency.value = 160;
      this.humGain = ctx.createGain();
      this.humGain.gain.value = 0;
      this.humOsc.connect(this.humGain).connect(this.sfxBus);
      this.humOsc.start();
    }
  }

  // ------------------------------------------------------------------------------------------
  // continuous beds and music control

  /** Per frame: wind, wing buzz and draft hum follow speed (m/s), boost, openness and draft. */
  beds(speed: number, boost: number, open: number, draft: number): void {
    const c = this.ctx;
    if (!c || !this.windGain || !this.windFilter || !this.buzzOsc || !this.buzzGain || !this.humOsc || !this.humGain) return;
    const t = c.currentTime;
    const v = Math.max(0, Math.min(1, (speed - 6) / 26));
    this.windGain.gain.setTargetAtTime((0.05 + 0.32 * v * v + 0.12 * boost) * (0.75 + 0.35 * open), t, 0.08);
    this.windFilter.frequency.setTargetAtTime(320 + 1500 * v + 700 * boost, t, 0.1);
    this.buzzOsc.frequency.setTargetAtTime(120 + speed * 6 + boost * 40, t, 0.05);
    this.buzzGain.gain.setTargetAtTime(speed > 1 ? 0.05 + 0.05 * v : 0.02, t, 0.08);
    this.humOsc.frequency.setTargetAtTime(150 + draft * 260, t, 0.1);
    this.humGain.gain.setTargetAtTime(draft * 0.12, t, 0.1);
  }

  /** Space variation (crossfades at the next bar). */
  space(kind: string): void {
    this.music?.setVariant(kind);
  }

  /**
   * Stem levels: the title is chill; the countdown is just the arp; racing has drums and bass,
   * Flow (0..1) brings in the arp and lead; Surge is the full mix with the lead an octave up.
   */
  layers(flow: number, surge: boolean, phase: 'title' | 'countdown' | 'racing' | 'finished'): void {
    const c = this.ctx;
    const s = this.stems;
    if (!c || !s || !this.music) return;
    const t = c.currentTime;
    const floor = this.music.variant.leadFloor;
    const sm = (a: number, b: number, x: number): number => {
      const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return k * k * (3 - 2 * k);
    };
    let d = 1;
    let b = 1;
    let a = 0.35 + 0.65 * flow;
    let l = Math.max(floor, sm(0.35, 0.85, flow));
    if (phase === 'title') [d, b, a, l] = [0.55, 0.8, 0.6, 0.55];
    else if (phase === 'countdown') [d, b, a, l] = [0, 0.3, 0.6, 0];
    else if (phase === 'finished') [d, b, a, l] = [0.6, 0.9, 1, 1];
    if (surge) [d, b, a, l] = [1, 1, 1, 1];
    this.music.octaveUp = surge;
    s.drums.gain.setTargetAtTime(d, t, 0.15);
    s.bass.gain.setTargetAtTime(b, t, 0.15);
    s.arp.gain.setTargetAtTime(a, t, 0.25);
    s.lead.gain.setTargetAtTime(l, t, 0.4);
  }

  /** Duck the music under a big moment. */
  private duckMusic(depth = 0.35, hold = 0.5): void {
    const c = this.ctx;
    if (!c || !this.duck) return;
    const t = c.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(depth, t, 0.03);
    this.duck.gain.setTargetAtTime(1, t + hold, 0.25);
  }

  // ------------------------------------------------------------------------------------------
  // one-shots

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0, at = 0): void {
    const c = this.ctx;
    if (!c || !this.sfxBus) return;
    const t = (at || c.currentTime) + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, q: number, vol: number, slide = 1, delay = 0, pan = 0): void {
    const c = this.ctx;
    if (!c || !this.sfxBus || !this.noiseBuf) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.max(0.005, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      out = p;
    }
    src.connect(f).connect(g);
    out.connect(this.sfxBus);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.02);
  }

  /** Pollen: the next note up a pentatonic run in the music's key, landing on the 16th grid. */
  pollen(chain: number): void {
    const m = this.music;
    if (!m) return;
    const i = Math.min(chain - 1, 14);
    const midi = m.pentatonic(i);
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const at = m.nextGrid();
    this.tone(f, 0.14, 'square', 0.06, 0, 0, at);
    this.tone(f * 2, 0.1, 'sine', 0.05, 0, 0, at);
  }

  ring(): void {
    this.tone(320, 0.35, 'sawtooth', 0.09, 3.2);
    this.tone(640, 0.3, 'sine', 0.08, 2.5, 0.04);
  }

  /** Hit: a thud, and the music dips under a low-pass for a moment. */
  /** A hazard thud (k = 1) or a lighter rival bump (k < 1). */
  hit(k = 1): void {
    this.tone(140 / Math.max(0.5, k), 0.28 * k, 'square', 0.16 * k, 0.4);
    this.tone(70, 0.35 * k, 'sine', 0.22 * k, 0.5);
    const c = this.ctx;
    if (k < 1) return;
    if (c && this.musicLp) {
      const t = c.currentTime;
      this.musicLp.frequency.cancelScheduledValues(t);
      this.musicLp.frequency.setValueAtTime(420, t);
      this.musicLp.frequency.exponentialRampToValueAtTime(18000, t + 0.7);
    }
    this.duckMusic(0.6, 0.25);
  }

  /** Flow drained by a hit: a soft downward unwind. */
  unwind(): void {
    this.tone(620, 0.55, 'sine', 0.07, 0.25, 0.05);
    this.tone(930, 0.45, 'triangle', 0.03, 0.3, 0.08);
  }

  shortcut(): void {
    for (let i = 0; i < 4; i++) this.tone(523 * Math.pow(2, (i * 4) / 12), 0.12, 'triangle', 0.1, 1, i * 0.05);
    this.duckMusic(0.5, 0.3);
  }

  count(n: number): void {
    this.tone(n > 0 ? 440 : 880, n > 0 ? 0.16 : 0.45, 'square', 0.1);
  }

  pass(): void {
    this.tone(990, 0.09, 'triangle', 0.08);
    this.tone(1320, 0.12, 'triangle', 0.08, 1, 0.07);
  }

  // --- Run 4: power-ups, tricks, combos -------------------------------------------------------

  /** an item box: a sparkly up-arpeggio */
  box(got: boolean): void {
    const n = got ? 4 : 2;
    for (let i = 0; i < n; i++) this.tone(784 * Math.pow(2, (i * 5) / 12), 0.1, 'square', 0.05, 1, i * 0.045);
  }

  /** BONK: a cartoon boing, a low knock that springs back up */
  bonk(): void {
    this.tone(260, 0.12, 'square', 0.12, 0.45);
    this.tone(180, 0.32, 'triangle', 0.12, 2.2, 0.09);
    this.noise(0.08, 900, 2, 0.12);
  }

  /** the combo multiplier climbs: a chime that rises with it */
  combo(m: number): void {
    const base = m >= 5 ? 1047 : m >= 3 ? 880 : 659;
    for (let i = 0; i < 3; i++) this.tone(base * Math.pow(2, (i * 4) / 12), 0.16, 'triangle', 0.08, 1, i * 0.06);
    if (m >= 5) this.duckMusic(0.6, 0.25);
  }

  /** an item fired (1 dash .. 6 queen) */
  item(kind: number): void {
    switch (kind) {
      case 1:
        this.noise(0.35, 700, 3, 0.34, 4);
        this.tone(220, 0.3, 'sawtooth', 0.07, 3);
        break;
      case 2:
        this.noise(0.4, 500, 1.5, 0.4, 0.5);
        this.tone(110, 0.3, 'sine', 0.16, 0.6);
        break;
      case 3:
        for (let i = 0; i < 3; i++) this.tone(1175 * Math.pow(2, i / 12), 0.35, 'sine', 0.05, 1, i * 0.04);
        break;
      case 4:
        this.tone(160, 0.25, 'sine', 0.14, 0.5);
        this.noise(0.18, 400, 2, 0.1);
        break;
      case 5:
        this.warn(0);
        this.tone(330, 0.5, 'sawtooth', 0.04, 1.5);
        break;
      case 6:
        for (let i = 0; i < 4; i++) this.tone(523 * Math.pow(2, [0, 4, 7, 12][i]! / 12), 0.3, 'square', 0.06, 1, i * 0.09);
        this.duckMusic(0.5, 0.5);
        break;
      default:
        break;
    }
  }

  /** a rival knocked aside by you: a punchy zap */
  zap(): void {
    this.tone(880, 0.18, 'square', 0.08, 0.3);
    this.noise(0.15, 2000, 3, 0.12, 0.4);
  }

  /** a hit blocked by the shield: a glassy clink */
  block(): void {
    this.tone(1568, 0.25, 'sine', 0.09, 1);
    this.tone(2093, 0.2, 'triangle', 0.05, 1, 0.03);
  }

  /** a barrel roll: a corkscrew whoosh; landed clean, a bright ding */
  roll(): void {
    this.noise(0.45, 800, 4, 0.38, 3);
  }
  trick(): void {
    this.tone(1319, 0.2, 'triangle', 0.08);
    this.tone(1760, 0.25, 'triangle', 0.07, 1, 0.07);
  }

  /** near miss: a quick filtered-noise whoosh */
  close(): void {
    this.noise(0.22, 2400, 6, 0.22);
  }

  /** boost: a sub-bass whoomp with a rising hiss on top */
  whoomp(): void {
    this.tone(70, 0.45, 'sine', 0.35, 0.55);
    this.tone(140, 0.25, 'triangle', 0.12, 0.6);
    this.noise(0.35, 900, 3, 0.12, 3);
  }

  /** overtake: a fast pass-by whoosh and a bright blip */
  overtake(): void {
    this.noise(0.3, 1600, 4, 0.18, 0.5);
    this.pass();
  }

  /** slipstream released: a slingshot zip */
  slingshot(): void {
    this.noise(0.4, 600, 3, 0.16, 5);
    this.tone(300, 0.3, 'sawtooth', 0.05, 2.4);
  }

  /** a wasp about to strike: an angry buzz from its side, rising */
  warn(side: number): void {
    const c = this.ctx;
    if (!c || !this.sfxBus) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.8);
    const trem = c.createOscillator();
    trem.frequency.value = 31;
    const tg = c.createGain();
    tg.gain.value = 0.5;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    trem.connect(tg).connect(g.gain);
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) p.pan.value = Math.max(-0.8, Math.min(0.8, side * 0.7));
    o.connect(g);
    (p ? g.connect(p) : g).connect(this.sfxBus);
    o.start(t);
    trem.start(t);
    o.stop(t + 0.95);
    trem.stop(t + 0.95);
  }

  /** HONEY SURGE: a big rising swell and a major chord */
  surge(): void {
    this.noise(1.2, 300, 1.5, 0.25, 8);
    [0, 4, 7, 12].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), 0.9, 'square', 0.06, 1, i * 0.04));
    this.duckMusic(0.4, 0.4);
  }

  /** Finish: fanfare by place, a crowd-style cheer (many filtered-noise voices) and claps. */
  finish(place: number): void {
    const notes = place === 1 ? [0, 4, 7, 12, 16] : place <= 3 ? [0, 4, 7, 12] : [0, 3, 7];
    notes.forEach((s, i) => this.tone(523 * Math.pow(2, s / 12), 0.3, 'square', 0.09, 1, i * 0.11));
    this.duckMusic(0.35, 1.6);
    const n = place <= 3 ? 8 : 4;
    for (let i = 0; i < n; i++) this.noise(1.6 + Math.random(), 900 + Math.random() * 1600, 2.5, 0.07, 1.2, 0.1 + Math.random() * 0.4, Math.random() * 1.4 - 0.7);
    for (let i = 0; i < (place <= 3 ? 26 : 10); i++) this.noise(0.05, 2500, 1.2, 0.18, 1, 0.2 + Math.random() * 2, Math.random() * 1.6 - 0.8);
  }

  tap(): void {
    this.tone(880, 0.06, 'square', 0.06);
  }
}
