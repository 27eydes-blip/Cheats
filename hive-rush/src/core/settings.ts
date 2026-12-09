/** Player-facing toggles (persisted) plus dev URL switches. */
export type Backend = 'soft' | 'canvas' | 'graphics';

export interface Settings {
  bloom: boolean;
  dither: boolean;
  vignette: boolean;
  chroma: boolean;
  grain: boolean;
  shimmer: boolean;
  /** reduced-effects mode for low-end devices: skips bloom, grain, rays, halves motes */
  reducedEffects: boolean;
  reducedMotion: boolean;
  /** audio mix, 0..1 */
  music: number;
  sfx: number;
  muted: boolean;
  haptics: boolean;
}

const KEY = 'hive-rush.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  bloom: true,
  dither: true,
  vignette: true,
  chroma: true,
  grain: true,
  shimmer: true,
  reducedEffects: false,
  reducedMotion: false,
  music: 0.6,
  sfx: 0.75,
  muted: false,
  haptics: true,
};

export function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* private mode or corrupt: defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export interface DevFlags {
  backend: Backend;
  perf: boolean;
  /** manual clock: the page only advances when a test calls __hive.advance() */
  capture: boolean;
  /** start distance along the 2,400 m track */
  at: number;
  /** attract-mode cruise speed override (m/s) */
  speed: number | null;
  seed: number;
  noTitle: boolean;
  noPost: boolean;
  /** pin the adaptive quality level (0 full, 1, 2 reduced); null = adaptive */
  quality: number | null;
  /** start straight into a race (skips the title) */
  race: boolean;
  /** show the Feel Lab sliders */
  feel: boolean;
  /** the classic pixel look: no smoothed GPU upscale, nearest-neighbour CSS scaling */
  pixel: boolean;
  /** force the large GPU presentation (out > 1) even on a slow or software GPU */
  hiOut: boolean;
}

export function readDevFlags(search: string = globalThis.location?.search ?? ''): DevFlags {
  const q = new URLSearchParams(search);
  const backend = q.get('backend');
  const num = (k: string, d: number): number => {
    const v = q.get(k);
    const n = v === null ? NaN : Number(v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    backend: backend === 'canvas' || backend === 'graphics' ? backend : 'soft',
    perf: q.has('perf') || (globalThis.location?.hash ?? '').includes('perf'),
    capture: q.has('capture'),
    at: num('at', 0),
    speed: q.has('speed') ? num('speed', 14) : null,
    seed: num('seed', 0x48495645),
    noTitle: q.has('notitle'),
    noPost: q.has('nopost'),
    quality: q.has('q') ? Math.max(0, Math.min(2, Math.round(num('q', 0)))) : null,
    race: q.has('race'),
    feel: q.has('feel'),
    pixel: q.has('pixel'),
    hiOut: q.has('hiout'),
  };
}
