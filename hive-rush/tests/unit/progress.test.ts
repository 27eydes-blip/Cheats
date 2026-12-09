import { describe, expect, it } from 'vitest';
import { applyRace, buySkin, dayKey, equipSkin, FIRST_WIN_SKIN, MAX_RANK, MISSIONS, missionsFor, newProfile, racePollen, rankOf, rankReward, sanitize, TRACK_ID, xpForRank, type RaceResult } from '../../src/meta/progress';
import { LocalProfileStore } from '../../src/meta/profile';

const res = (o: Partial<RaceResult> = {}): RaceResult => ({ place: 4, field: 6, time: 55, pollen: 100, overtakes: 2, closes: 3, surges: 0, shortcuts: 1, hits: 1, draftTime: 4, ...o });

describe('progression', () => {
  it('every race pays pollen, even the worst one', () => {
    const worst = res({ place: 6, pollen: 0, overtakes: 0, closes: 0, surges: 0 });
    const total = racePollen(worst).reduce((a, [, v]) => a + v, 0);
    expect(total).toBeGreaterThan(0);
    const p = newProfile();
    const o = applyRace(p, worst, '2026-12-09');
    expect(o.pollenTotal).toBeGreaterThan(0);
    expect(o.xp).toBeGreaterThan(0);
    expect(p.pollen).toBe(o.pollenTotal);
  });

  it('better races pay more', () => {
    const sum = (r: RaceResult): number => racePollen(r).reduce((a, [, v]) => a + v, 0);
    expect(sum(res({ place: 1 }))).toBeGreaterThan(sum(res({ place: 6 })));
    expect(sum(res({ surges: 1 }))).toBeGreaterThan(sum(res()));
  });

  it('ranks run 1..50 with a reward at every level', () => {
    expect(rankOf(0).rank).toBe(1);
    expect(rankOf(xpForRank(2)).rank).toBe(2);
    expect(rankOf(xpForRank(2) - 1).rank).toBe(1);
    expect(rankOf(1e9).rank).toBe(MAX_RANK);
    for (let r = 2; r <= MAX_RANK; r++) expect(rankReward(r).pollen).toBeGreaterThan(0);
  });

  it('a level-up credits its reward and reports it', () => {
    const p = newProfile();
    p.xp = xpForRank(3) - 10;
    const o = applyRace(p, res(), '2026-12-09');
    expect(o.levels.map((l) => l.rank)).toContain(3);
    expect(o.skins).toContain('bumble');
    expect(p.owned).toContain('bumble');
  });

  it('the first win gives the free Rare skin once', () => {
    const p = newProfile();
    const a = applyRace(p, res({ place: 1 }), '2026-12-09');
    expect(a.firstWin).toBe(true);
    expect(p.owned).toContain(FIRST_WIN_SKIN);
    const b = applyRace(p, res({ place: 1 }), '2026-12-09');
    expect(b.firstWin).toBe(false);
    expect(b.skins).not.toContain(FIRST_WIN_SKIN);
  });

  it('personal bests and the delta to them', () => {
    const p = newProfile();
    const a = applyRace(p, res({ time: 55 }), '2026-12-09');
    expect(a.newBest).toBe(true);
    const b = applyRace(p, res({ time: 55.4 }), '2026-12-09');
    expect(b.newBest).toBe(false);
    expect(b.delta).toBeCloseTo(0.4, 5);
    const c = applyRace(p, res({ time: 54 }), '2026-12-09');
    expect(c.newBest).toBe(true);
    expect(p.bests[TRACK_ID]).toBe(54);
  });

  it('three daily missions per day, stable for a date, different across dates', () => {
    const a = missionsFor('2026-12-09');
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3);
    expect(missionsFor('2026-12-09')).toEqual(a);
    const days = new Set<string>();
    for (let d = 1; d <= 28; d++) days.add(missionsFor(`2026-02-${String(d).padStart(2, '0')}`).join());
    expect(days.size).toBeGreaterThan(10);
    for (const id of a) expect(MISSIONS[id]).toBeDefined();
  });

  it('missions progress over the day, pay once, and roll over', () => {
    const p = newProfile();
    const day = '2026-12-09';
    applyRace(p, res(), day);
    const ids = p.daily.missions.map((m) => m.id);
    let paid = 0;
    for (let i = 0; i < 12; i++) paid += applyRace(p, res({ place: 1, hits: 0, surges: 1, closes: 9, overtakes: 6, shortcuts: 3, draftTime: 12, pollen: 130, time: 50 }), day).missions.length;
    expect(paid + 0).toBeLessThanOrEqual(3);
    expect(p.daily.missions.every((m) => m.done)).toBe(true);
    applyRace(p, res(), '2026-12-10');
    expect(p.daily.day).toBe('2026-12-10');
    expect(p.daily.missions.some((m) => !m.done) || p.daily.missions.map((m) => m.id).join() !== ids.join()).toBe(true);
  });

  it('shop and equip', () => {
    const p = newProfile();
    expect(buySkin(p, 'neon', 100)).toBe(false);
    p.pollen = 150;
    expect(buySkin(p, 'neon', 100)).toBe(true);
    expect(p.pollen).toBe(50);
    expect(buySkin(p, 'neon', 10)).toBe(false);
    expect(equipSkin(p, 'magma')).toBe(false);
    expect(equipSkin(p, 'neon')).toBe(true);
    expect(p.equipped).toBe('neon');
  });

  it('sanitize repairs bad saves and never throws', () => {
    expect(sanitize(null).equipped).toBe('honey');
    const s = sanitize({ pollen: -5, xp: 'x', owned: ['neon', 3], equipped: 'magma', bests: { a: -1, b: 50 }, daily: { day: 'd', missions: [{ id: 'nope' }, { id: 'win', progress: 0, done: false }] } });
    expect(s.pollen).toBe(0);
    expect(s.xp).toBe(0);
    expect(s.owned).toEqual(['honey', 'neon']);
    expect(s.equipped).toBe('honey');
    expect(s.bests).toEqual({ b: 50 });
    expect(s.daily.missions.map((m) => m.id)).toEqual(['win']);
  });

  it('storage survives a throwing or corrupt localStorage and migrates the old best', () => {
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
    const st = new LocalProfileStore(throwing);
    const p = st.load();
    expect(p.pollen).toBe(0);
    expect(() => st.save(p)).not.toThrow();
    const mem = new Map<string, string>([['hive-rush.profile.v1', '{not json']]);
    const m = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(new LocalProfileStore(m).load().v).toBe(1);
    mem.clear();
    mem.set('hive-rush.best.v1', '52.5');
    const q = new LocalProfileStore(m).load();
    expect(q.bests[TRACK_ID]).toBe(52.5);
    q.pollen = 77;
    new LocalProfileStore(m).save(q);
    expect(new LocalProfileStore(m).load().pollen).toBe(77);
  });

  it('dayKey is local YYYY-MM-DD', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
