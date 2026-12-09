/**
 * Progression rules: pure functions over a Profile, no storage and no DOM, so they can be unit
 * tested and later run on a server (Supabase) unchanged.
 *
 *   every race pays Pollen (placement, pollen collected, overtakes, close calls, Surges; never zero)
 *   and XP; XP fills Hive Rank 1..50 with a reward at every level; three daily missions pay extra;
 *   a personal best per track; the first win gives a free Rare skin.
 */

export const MAX_RANK = 50;
export const TRACK_ID = 'hive-2400';
/** the Rare skin the first win gives */
export const FIRST_WIN_SKIN = 'hornet';
export const DEFAULT_SKIN = 'honey';

export interface MissionState {
  id: string;
  progress: number;
  done: boolean;
}

/**
 * Everything the game remembers. Plain JSON, versioned, one object per player: it maps onto a
 * single Supabase row (`profiles.data jsonb`) when accounts arrive.
 */
export interface Profile {
  v: 1;
  /** soft currency */
  pollen: number;
  /** lifetime pollen earned (stats) */
  pollenEarned: number;
  xp: number;
  races: number;
  wins: number;
  owned: string[];
  equipped: string;
  /** personal best finish time per track id, seconds */
  bests: Record<string, number>;
  daily: { day: string; missions: MissionState[] };
  /** skin ids the player has been shown as new in the Garage */
  seen: string[];
}

export function newProfile(): Profile {
  return { v: 1, pollen: 0, pollenEarned: 0, xp: 0, races: 0, wins: 0, owned: [DEFAULT_SKIN], equipped: DEFAULT_SKIN, bests: {}, daily: { day: '', missions: [] }, seen: [DEFAULT_SKIN] };
}

/** Repair anything missing or wrong in a loaded profile (old saves, hand edits, corrupt data). */
export function sanitize(raw: unknown): Profile {
  const p = newProfile();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Partial<Profile>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  p.pollen = Math.floor(num(r.pollen, 0));
  p.pollenEarned = Math.floor(num(r.pollenEarned, p.pollen));
  p.xp = Math.floor(num(r.xp, 0));
  p.races = Math.floor(num(r.races, 0));
  p.wins = Math.floor(num(r.wins, 0));
  if (Array.isArray(r.owned)) p.owned = [...new Set([DEFAULT_SKIN, ...r.owned.filter((s): s is string => typeof s === 'string')])];
  if (Array.isArray(r.seen)) p.seen = [...new Set([DEFAULT_SKIN, ...r.seen.filter((s): s is string => typeof s === 'string')])];
  p.equipped = typeof r.equipped === 'string' && p.owned.includes(r.equipped) ? r.equipped : DEFAULT_SKIN;
  if (r.bests && typeof r.bests === 'object') for (const [k, v] of Object.entries(r.bests)) if (num(v, 0) > 0) p.bests[k] = v as number;
  if (r.daily && typeof r.daily.day === 'string' && Array.isArray(r.daily.missions)) {
    p.daily = { day: r.daily.day, missions: r.daily.missions.filter((m) => m && MISSIONS[m.id]).map((m) => ({ id: m.id, progress: num(m.progress, 0), done: !!m.done })) };
  }
  return p;
}

// ---------------------------------------------------------------------------------------------
// ranks

/** XP to go from `rank` to `rank + 1`. */
export function xpToNext(rank: number): number {
  return 200 + 40 * (rank - 1);
}

/** Total XP needed to reach `rank`. */
export function xpForRank(rank: number): number {
  let t = 0;
  for (let r = 1; r < rank; r++) t += xpToNext(r);
  return t;
}

export interface RankInfo {
  rank: number;
  /** XP into the current rank and the size of the rank */
  into: number;
  need: number;
}

export function rankOf(xp: number): RankInfo {
  let rank = 1;
  let left = xp;
  while (rank < MAX_RANK && left >= xpToNext(rank)) {
    left -= xpToNext(rank);
    rank++;
  }
  return rank >= MAX_RANK ? { rank: MAX_RANK, into: 1, need: 1 } : { rank, into: left, need: xpToNext(rank) };
}

export interface Reward {
  pollen: number;
  skin?: string;
}

/** Skins earned by Hive Rank; every other level pays Pollen. */
export const RANK_SKINS: Record<number, string> = { 3: 'bumble', 12: 'ghost', 25: 'royal' };

/** The reward for reaching `rank` (2..50). Every level gives something. */
export function rankReward(rank: number): Reward {
  const pollen = 60 + 15 * rank + (rank % 5 === 0 ? 150 : 0) + (rank === MAX_RANK ? 1000 : 0);
  const skin = RANK_SKINS[rank];
  return skin ? { pollen: Math.round(pollen / 2), skin } : { pollen };
}

// ---------------------------------------------------------------------------------------------
// the race result

export interface RaceResult {
  place: number;
  /** field size including Zip */
  field: number;
  time: number;
  pollen: number;
  overtakes: number;
  closes: number;
  surges: number;
  shortcuts: number;
  hits: number;
  draftTime: number;
  /** the race's combo score (Run 4; older callers leave it out) */
  score?: number;
}

const PLACE_POLLEN = [60, 45, 35, 26, 20, 15];

/** Pollen from one race, as labelled lines (never zero in total). */
export function racePollen(r: RaceResult): [string, number][] {
  const lines: [string, number][] = [['PLACE', PLACE_POLLEN[Math.min(PLACE_POLLEN.length, Math.max(1, r.place)) - 1]!]];
  const coll = Math.floor(r.pollen / 4);
  if (coll > 0) lines.push(['COLLECTED', coll]);
  if (r.overtakes > 0) lines.push(['OVERTAKES', Math.min(10, r.overtakes) * 4]);
  if (r.closes > 0) lines.push(['CLOSE CALLS', Math.min(15, r.closes) * 3]);
  if (r.surges > 0) lines.push(['SURGES', r.surges * 20]);
  const combo = Math.min(60, Math.floor((r.score ?? 0) / 400));
  if (combo > 0) lines.push(['COMBO SCORE', combo]);
  return lines;
}

export function raceXp(r: RaceResult): number {
  return 80 + (r.field - Math.max(1, r.place)) * 20 + Math.min(15, r.closes) * 4 + r.surges * 25 + Math.min(10, r.overtakes) * 5 + (r.hits === 0 ? 30 : 0);
}

// ---------------------------------------------------------------------------------------------
// daily missions

export interface MissionDef {
  label: string;
  target: number;
  pollen: number;
  xp: number;
  /** this race's contribution to the progress */
  measure: (r: RaceResult) => number;
  /** 'sum': progress adds up over the day's races; 'once': one race must reach the target */
  mode: 'sum' | 'once';
}

export const MISSIONS: Record<string, MissionDef> = {
  draft: { label: 'DRAFT FOR 10 S', target: 10, pollen: 120, xp: 120, mode: 'sum', measure: (r) => r.draftTime },
  top3: { label: 'FINISH TOP 3', target: 1, pollen: 100, xp: 100, mode: 'sum', measure: (r) => (r.place <= 3 ? 1 : 0) },
  pollen: { label: 'COLLECT 120 POLLEN', target: 120, pollen: 100, xp: 100, mode: 'sum', measure: (r) => r.pollen },
  closes: { label: '8 CLOSE CALLS', target: 8, pollen: 120, xp: 120, mode: 'sum', measure: (r) => r.closes },
  surge: { label: 'HIT A HONEY SURGE', target: 1, pollen: 150, xp: 150, mode: 'sum', measure: (r) => r.surges },
  overtake: { label: 'OVERTAKE 6 RIVALS', target: 6, pollen: 120, xp: 120, mode: 'sum', measure: (r) => r.overtakes },
  cuts: { label: 'TAKE 3 SHORTCUTS', target: 3, pollen: 120, xp: 120, mode: 'sum', measure: (r) => r.shortcuts },
  win: { label: 'WIN A RACE', target: 1, pollen: 200, xp: 200, mode: 'sum', measure: (r) => (r.place === 1 ? 1 : 0) },
  clean: { label: 'FINISH WITHOUT A HIT', target: 1, pollen: 150, xp: 150, mode: 'sum', measure: (r) => (r.hits === 0 ? 1 : 0) },
  races: { label: 'RACE 3 TIMES', target: 3, pollen: 100, xp: 100, mode: 'sum', measure: () => 1 },
  under: { label: 'FINISH UNDER 0:53', target: 1, pollen: 150, xp: 150, mode: 'once', measure: (r) => (r.time > 0 && r.time < 53 ? 1 : 0) },
};

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day's three missions: the same for everyone on that date (a hash of the date picks them). */
export function missionsFor(day: string): string[] {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 16777619) >>> 0;
  const ids = Object.keys(MISSIONS);
  const out: string[] = [];
  // an easy one first (races / top3 / pollen), then two from the rest
  const easy = ['races', 'top3', 'pollen'];
  out.push(easy[h % easy.length]!);
  const rest = ids.filter((i) => !easy.includes(i));
  while (out.length < 3) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const pick = rest[h % rest.length]!;
    if (!out.includes(pick)) out.push(pick);
  }
  return out;
}

/** Roll the missions over when the day changes. */
export function refreshDaily(p: Profile, day: string): void {
  if (p.daily.day === day && p.daily.missions.length === 3) return;
  p.daily = { day, missions: missionsFor(day).map((id) => ({ id, progress: 0, done: false })) };
}

// ---------------------------------------------------------------------------------------------
// applying a race

export interface RaceOutcome {
  pollenLines: [string, number][];
  /** race pollen only (missions and rank rewards are listed separately) */
  pollenRace: number;
  /** everything credited to the wallet by this race */
  pollenTotal: number;
  xp: number;
  rankBefore: RankInfo;
  rankAfter: RankInfo;
  xpBefore: number;
  /** each level gained, with its reward */
  levels: { rank: number; reward: Reward }[];
  missions: { id: string; label: string; pollen: number; xp: number }[];
  /** skins newly owned (rank rewards, first win) */
  skins: string[];
  newBest: boolean;
  /** best before this race (0 = none) */
  prevBest: number;
  /** this time minus the best before it (negative = faster) */
  delta: number;
  firstWin: boolean;
}

/** Credit one finished race to the profile (mutates it) and describe what happened. */
export function applyRace(p: Profile, r: RaceResult, day: string, track = TRACK_ID): RaceOutcome {
  refreshDaily(p, day);
  const pollenLines = racePollen(r);
  const pollenRace = pollenLines.reduce((a, [, v]) => a + v, 0);
  let xp = raceXp(r);
  let pollenTotal = pollenRace;
  const missions: RaceOutcome['missions'] = [];
  for (const m of p.daily.missions) {
    if (m.done) continue;
    const def = MISSIONS[m.id]!;
    const got = def.measure(r);
    m.progress = def.mode === 'once' ? Math.max(m.progress, got) : m.progress + got;
    if (m.progress >= def.target) {
      m.progress = def.target;
      m.done = true;
      missions.push({ id: m.id, label: def.label, pollen: def.pollen, xp: def.xp });
      pollenTotal += def.pollen;
      xp += def.xp;
    }
  }
  const xpBefore = p.xp;
  const rankBefore = rankOf(p.xp);
  p.xp += xp;
  const rankAfter = rankOf(p.xp);
  const levels: RaceOutcome['levels'] = [];
  const skins: string[] = [];
  for (let k = rankBefore.rank + 1; k <= rankAfter.rank; k++) {
    const reward = rankReward(k);
    levels.push({ rank: k, reward });
    pollenTotal += reward.pollen;
    if (reward.skin && !p.owned.includes(reward.skin)) {
      p.owned.push(reward.skin);
      skins.push(reward.skin);
    }
  }
  const firstWin = r.place === 1 && p.wins === 0;
  if (firstWin && !p.owned.includes(FIRST_WIN_SKIN)) {
    p.owned.push(FIRST_WIN_SKIN);
    skins.push(FIRST_WIN_SKIN);
  }
  p.races++;
  if (r.place === 1) p.wins++;
  p.pollen += pollenTotal;
  p.pollenEarned += pollenTotal;
  const prevBest = p.bests[track] ?? 0;
  const newBest = r.time > 0 && (!prevBest || r.time < prevBest);
  if (newBest) p.bests[track] = r.time;
  return { pollenLines, pollenRace, pollenTotal, xp, rankBefore, rankAfter, xpBefore, levels, missions, skins, newBest, prevBest, delta: prevBest ? r.time - prevBest : 0, firstWin };
}

/** Buy a skin from the shop; false if not affordable or already owned. */
export function buySkin(p: Profile, id: string, price: number): boolean {
  if (p.owned.includes(id) || p.pollen < price) return false;
  p.pollen -= price;
  p.owned.push(id);
  return true;
}

export function equipSkin(p: Profile, id: string): boolean {
  if (!p.owned.includes(id)) return false;
  p.equipped = id;
  return true;
}
