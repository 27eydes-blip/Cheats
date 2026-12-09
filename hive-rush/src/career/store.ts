/**
 * Career save: localStorage today, behind the same tiny store shape as the profile so a Supabase
 * store (accounts, leaderboards, tournaments) can replace it later. Every access is wrapped:
 * private mode, quota and corrupt JSON fall back to a fresh career and never throw.
 */
import { newCareer, type Career } from './career';
import { STATS } from './bee';

const KEY = 'hive-rush.career.v1';

export interface CareerStore {
  load(): Career;
  save(c: Career): void;
}

export class LocalCareerStore implements CareerStore {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {}

  load(): Career {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) {
        const c = sanitizeCareer(JSON.parse(raw));
        if (c) return c;
      }
    } catch {
      /* fall through */
    }
    return newCareer((Date.now() ^ 0x9e3779b9) >>> 0);
  }

  save(c: Career): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(c));
    } catch {
      /* quota or private mode: this session only */
    }
  }
}

/** Accept a saved career only if its shape is sound; fill fields added since it was saved. */
export function sanitizeCareer(x: unknown): Career | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Career;
  if (c.v !== 1 || typeof c.seed !== 'number') return null;
  const base = newCareer(c.seed);
  const out: Career = { ...base, ...c, home: { ...base.home, ...(c.home ?? {}) }, stats: { ...base.stats, ...(c.stats ?? {}) }, flags: { ...(c.flags ?? {}) }, rivals: { ...(c.rivals ?? {}) }, hall: Array.isArray(c.hall) ? c.hall : [], friends: Array.isArray(c.friends) ? c.friends.slice(0, 12) : [] };
  if (out.bee) {
    const b = out.bee;
    if (!b.stats || STATS.some((s) => typeof b.stats[s] !== 'number')) return null;
    b.abilities = Array.isArray(b.abilities) ? b.abilities : [];
    b.equipped = Array.isArray(b.equipped) ? b.equipped.filter((a) => b.abilities.includes(a)).slice(0, 4) : [];
    b.record = Object.assign({ races: 0, wins: 0, podiums: 0, trophies: [] as string[], seasons: 0 }, b.record ?? {});
  } else if (!out.eggs) return base;
  if (!Array.isArray(out.actions)) out.actions = [];
  return out;
}
