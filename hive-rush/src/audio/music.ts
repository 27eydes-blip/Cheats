/**
 * Original procedural chiptune: a 132 BPM step sequencer with four stems (drums, bass, arp,
 * lead), all synthesized with WebAudio oscillators and noise. No samples.
 *
 * Each space type has its own variation: key, mode, chord loop, drum feel, bass figure, arp
 * register and a seeded lead motif. A change of space is queued to the next bar line and the
 * two variations cross-fade over that bar. Stem levels are driven by the race (Flow adds the
 * arp and lead, Surge plays the full mix an octave up).
 */
export const BPM = 132;
export const STEP = 60 / BPM / 4;

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
} as const;

type Drums = 'four' | 'break' | 'half' | 'soft';
interface Variant {
  /** midi note of the bass root */
  root: number;
  scale: readonly number[];
  /** scale degree of each bar's chord (4-bar loop) */
  prog: number[];
  drums: Drums;
  /** 16 steps: 0 rest, 1 root, 2 octave, 3 fifth */
  bass: number[];
  /** arp octave above the bass root */
  arpOct: number;
  /** lead motif seed and octave */
  seed: number;
  leadOct: number;
  /** brightness 0..1: filter on the bass and arp */
  bright: number;
  /** minimum lead level even at low Flow (the Breakout opens the music up) */
  leadFloor: number;
}

const B1 = [1, 0, 0, 1, 0, 0, 1, 0, 2, 0, 0, 1, 0, 3, 0, 0];
const B2 = [1, 0, 1, 0, 2, 0, 1, 0, 1, 0, 1, 0, 3, 0, 2, 0];
const B3 = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0];
const B4 = [1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 2, 0, 3, 0];

export const VARIANTS: Record<string, Variant> = {
  title: { root: 48, scale: SCALES.lydian, prog: [0, 1, 4, 0], drums: 'soft', bass: B3, arpOct: 2, seed: 11, leadOct: 3, bright: 0.45, leadFloor: 0.5 },
  corridor: { root: 45, scale: SCALES.minor, prog: [0, 5, 2, 6], drums: 'break', bass: B1, arpOct: 2, seed: 3, leadOct: 3, bright: 0.5, leadFloor: 0 },
  chamber: { root: 48, scale: SCALES.major, prog: [0, 4, 5, 3], drums: 'break', bass: B2, arpOct: 2, seed: 7, leadOct: 3, bright: 0.6, leadFloor: 0.15 },
  river: { root: 50, scale: SCALES.dorian, prog: [0, 3, 0, 6], drums: 'break', bass: B1, arpOct: 2, seed: 19, leadOct: 3, bright: 0.55, leadFloor: 0 },
  drop: { root: 40, scale: SCALES.phrygian, prog: [0, 1, 0, 6], drums: 'half', bass: B3, arpOct: 3, seed: 23, leadOct: 3, bright: 0.4, leadFloor: 0.3 },
  nursery: { root: 53, scale: SCALES.major, prog: [0, 3, 4, 0], drums: 'soft', bass: B3, arpOct: 2, seed: 29, leadOct: 3, bright: 0.45, leadFloor: 0.2 },
  // out in the sunflower meadow the music opens up: bright mixolydian, four on the floor, the
  // arp an octave up and the lead always in
  outside: { root: 43, scale: SCALES.mixolydian, prog: [0, 6, 3, 0], drums: 'four', bass: B2, arpOct: 3, seed: 31, leadOct: 4, bright: 1, leadFloor: 0.75 },
  breach: { root: 47, scale: SCALES.minor, prog: [0, 0, 5, 6], drums: 'four', bass: B4, arpOct: 2, seed: 37, leadOct: 3, bright: 0.75, leadFloor: 0.2 },
  royal: { root: 51, scale: SCALES.major, prog: [0, 5, 3, 4], drums: 'break', bass: B2, arpOct: 2, seed: 41, leadOct: 3, bright: 0.65, leadFloor: 0.35 },
};

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** degree -> semitones in a scale (wrapping octaves) */
function deg(scale: readonly number[], d: number): number {
  const n = scale.length;
  const o = Math.floor(d / n);
  return scale[((d % n) + n) % n]! + 12 * o;
}

/** seeded 2-bar lead motif: [step, degree offset, length] */
function motif(seed: number): [number, number, number][] {
  let s = seed * 9301 + 49297;
  const r = (): number => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const out: [number, number, number][] = [];
  let step = 0;
  let d = 2;
  while (step < 32) {
    if (r() < 0.32) {
      step += 1 + Math.floor(r() * 2);
      continue;
    }
    const len = r() < 0.6 ? 2 : r() < 0.5 ? 1 : 3;
    d += Math.round((r() - 0.5) * 4);
    d = Math.max(-2, Math.min(7, d));
    out.push([step, d, len]);
    step += len;
  }
  return out;
}
const MOTIFS = new Map<number, [number, number, number][]>();
const motifFor = (seed: number): [number, number, number][] => {
  let m = MOTIFS.get(seed);
  if (!m) MOTIFS.set(seed, (m = motif(seed)));
  return m;
};

export interface Stems {
  drums: GainNode;
  bass: GainNode;
  arp: GainNode;
  lead: GainNode;
}

export class Music {
  private step = 0;
  private nextT = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private cur = 'title';
  private prev: string | null = null;
  private pending: string | null = null;
  private fadeStep = 0;
  /** play the lead an octave up (Surge) */
  octaveUp = false;
  private noise: AudioBuffer;

  constructor(
    private readonly ctx: BaseAudioContext,
    readonly stems: Stems,
  ) {
    const n = Math.floor(ctx.sampleRate * 0.5);
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let s = 4242;
    for (let i = 0; i < n; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      d[i] = s / 0x7fffffff - 0.5;
    }
  }

  get variant(): Variant {
    return VARIANTS[this.cur] ?? VARIANTS.corridor!;
  }

  start(): void {
    if (this.timer) return;
    this.nextT = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Queue a change of variation at the next bar line (cross-fades over one bar). */
  setVariant(name: string): void {
    if (!VARIANTS[name]) name = 'corridor';
    if (name === this.cur && !this.pending) return;
    if (name === this.pending) return;
    this.pending = name === this.cur ? null : name;
  }

  /** Time of the next 16th-note grid line (for beat-quantised sound effects). */
  nextGrid(): number {
    if (!this.timer) return this.ctx.currentTime;
    let t = this.nextT - STEP;
    while (t < this.ctx.currentTime + 0.005) t += STEP;
    return t;
  }

  /** Scale degree -> midi in the current key, high register (for pollen notes). */
  pentatonic(i: number): number {
    const v = this.variant;
    const minor = v.scale[2] === 3;
    const P = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    return v.root + 24 + 12 * Math.floor(i / 5) + P[i % 5]!;
  }

  /** Offline analysis: schedule everything up to `seconds` from now in one go. */
  prime(seconds: number): void {
    this.nextT = this.ctx.currentTime + 0.08;
    this.schedule(seconds);
  }

  private schedule(ahead = 0.12): void {
    const c = this.ctx;
    while (this.nextT < c.currentTime + ahead) {
      const st = this.step;
      if (st % 16 === 0) {
        // bar line: finish a cross-fade, start a pending one
        if (this.prev && this.fadeStep >= 16) this.prev = null;
        if (this.pending) {
          this.prev = this.cur;
          this.cur = this.pending;
          this.pending = null;
          this.fadeStep = 0;
        }
      }
      const w = this.prev ? Math.min(1, this.fadeStep / 16) : 1;
      this.playStep(this.cur, st, this.nextT, w);
      if (this.prev) this.playStep(this.prev, st, this.nextT, 1 - w);
      this.fadeStep++;
      this.step++;
      this.nextT += STEP;
    }
  }

  private playStep(name: string, st: number, t: number, w: number): void {
    if (w < 0.02) return;
    const v = VARIANTS[name]!;
    const s16 = st % 16;
    const bar = Math.floor(st / 16) % 4;
    const chord = v.prog[bar]!;
    // --- drums
    const d = v.drums;
    const kick = d === 'four' ? s16 % 4 === 0 : d === 'half' ? s16 === 0 || s16 === 10 : d === 'soft' ? s16 === 0 || s16 === 8 : s16 === 0 || s16 === 7 || s16 === 10;
    const snare = d === 'half' ? s16 === 8 : d === 'soft' ? false : s16 === 4 || s16 === 12;
    const hat = d === 'soft' ? s16 % 4 === 2 : d === 'four' ? s16 % 2 === 1 || s16 % 4 === 2 : s16 % 2 === 0;
    if (kick) this.kick(t, w);
    if (snare) this.snare(t, w);
    if (hat) this.hat(t, w * (s16 % 4 === 2 ? 1 : 0.6));
    // --- bass
    const b = v.bass[s16]!;
    if (b) {
      const semi = deg(v.scale, chord) + (b === 2 ? 12 : b === 3 ? deg(v.scale, chord + 4) - deg(v.scale, chord) : 0);
      this.bass(mtof(v.root + semi), t, w, v.bright);
    }
    // --- arp: chord tones up and down in 16ths
    const pat = [0, 2, 4, 7, 4, 2, 0, 2, 4, 7, 9, 7, 4, 2, 4, 7];
    const ad = chord + pat[s16]!;
    this.arp(mtof(v.root + 12 * v.arpOct + deg(v.scale, ad)), t, w, v.bright);
    // --- lead: the seeded motif, chord-relative, over 2 bars
    const m = motifFor(v.seed);
    const pos = st % 32;
    for (const [ms, md, ml] of m) {
      if (ms !== pos) continue;
      const midi = v.root + 12 * (v.leadOct + (this.octaveUp ? 1 : 0)) + deg(v.scale, chord + md);
      this.lead(mtof(midi), t, ml * STEP * 0.95, w);
    }
  }

  // --- instruments -------------------------------------------------------------------------
  private env(g: GainNode, t: number, peak: number, dur: number, attack = 0.004): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  private kick(t: number, w: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, 0.9 * w, 0.22, 0.002);
    o.connect(g).connect(this.stems.drums);
    o.start(t);
    o.stop(t + 0.25);
  }

  private noiseHit(t: number, dur: number, type: BiquadFilterType, f: number, vol: number): void {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const flt = c.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    const g = c.createGain();
    this.env(g, t, vol, dur, 0.001);
    src.connect(flt).connect(g).connect(this.stems.drums);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.01);
  }

  private snare(t: number, w: number): void {
    this.noiseHit(t, 0.16, 'bandpass', 1900, 0.45 * w);
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    this.env(g, t, 0.25 * w, 0.1, 0.001);
    o.connect(g).connect(this.stems.drums);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, w: number): void {
    this.noiseHit(t, 0.045, 'highpass', 7500, 0.18 * w);
  }

  private bass(f: number, t: number, w: number, bright: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const flt = c.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(300 + bright * 900, t);
    flt.frequency.exponentialRampToValueAtTime(160 + bright * 200, t + 0.2);
    flt.Q.value = 6;
    const g = c.createGain();
    this.env(g, t, 0.32 * w, STEP * 1.8);
    o.connect(flt).connect(g).connect(this.stems.bass);
    o.start(t);
    o.stop(t + STEP * 2);
  }

  private arp(f: number, t: number, w: number, bright: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const flt = c.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 1400 + bright * 4000;
    const g = c.createGain();
    this.env(g, t, 0.07 * w, STEP * 0.9);
    o.connect(flt).connect(g).connect(this.stems.arp);
    o.start(t);
    o.stop(t + STEP);
  }

  private lead(f: number, t: number, dur: number, w: number): void {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.14 * w, t + 0.01);
    g.gain.setValueAtTime(0.12 * w, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [type, mul, det] of [['triangle', 1, 0], ['square', 0.35, 7]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = mul;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    g.connect(this.stems.lead);
  }
}
