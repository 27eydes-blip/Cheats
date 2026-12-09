/**
 * Profile storage. localStorage today (every access wrapped: private mode, quota and corrupt JSON
 * all fall back to a fresh profile and never throw), behind a tiny Store interface so a Supabase
 * store can replace it later without touching the rules in progress.ts.
 */
import { newProfile, sanitize, TRACK_ID, type Profile } from './progress';

export interface ProfileStore {
  load(): Profile;
  save(p: Profile): void;
}

const KEY = 'hive-rush.profile.v1';
/** Run 1-2 kept only the best time under this key */
const OLD_BEST_KEY = 'hive-rush.best.v1';

export class LocalProfileStore implements ProfileStore {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {}

  load(): Profile {
    try {
      const raw = this.storage?.getItem(KEY);
      if (raw) return sanitize(JSON.parse(raw));
      const p = newProfile();
      const old = Number(this.storage?.getItem(OLD_BEST_KEY));
      if (Number.isFinite(old) && old > 0) p.bests[TRACK_ID] = old;
      return p;
    } catch {
      return newProfile();
    }
  }

  save(p: Profile): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(p));
    } catch {
      /* quota or private mode: progress lives for this session only */
    }
  }
}
