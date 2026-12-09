import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { STATS } from '../../src/career/bee';
import { chooseEgg, claimGoal, forage, goalMet, newCareer, study, takeAction, weeklyGoal, type ActionResult } from '../../src/career/career';

function career(seed = 5) {
  const c = newCareer(seed);
  chooseEgg(c, 0, 'ZIP');
  c.week = 3;
  return c;
}

describe('forage, study and the weekly challenge', () => {
  it('forage pays Pollen, tires a little, and is deterministic', () => {
    const a = career();
    const b = career();
    const wa = { pollen: 0 };
    const wb = { pollen: 0 };
    const f0 = a.bee!.fatigue;
    const ra = forage(a, wa, new Rng(9));
    const rb = forage(b, wb, new Rng(9));
    expect(ra).toEqual(rb);
    expect(wa.pollen).toBe(ra.pollen);
    expect(ra.pollen!).toBeGreaterThan(10);
    expect(a.bee!.fatigue).toBe(Math.min(100, f0 + 8));
  });

  it('study raises Smarts (and the focus stat) and rests the bee a little', () => {
    const c = career();
    c.bee!.fatigue = 30;
    const s0 = c.bee!.stats.smarts;
    const sp0 = c.bee!.stats.speed;
    const r = study(c, 'speed');
    expect(c.bee!.stats.smarts + (c.bee!.frac?.smarts ?? 0)).toBeGreaterThan(s0);
    expect(c.bee!.stats.speed + (c.bee!.frac?.speed ?? 0)).toBeGreaterThan(sp0);
    expect(c.bee!.fatigue).toBe(26);
    expect(r.kind).toBe('study');
  });

  it('a weekly challenge every week but the first, the same for the same week', () => {
    const c = career();
    c.week = 0;
    expect(weeklyGoal(c)).toBeNull();
    const kinds = new Set<string>();
    for (let w = 1; w < 60; w++) {
      c.week = w;
      const g = weeklyGoal(c)!;
      expect(g).toEqual(weeklyGoal(c));
      expect(g.reward).toBeGreaterThan(0);
      kinds.add(g.kind);
    }
    expect(kinds.size).toBeGreaterThanOrEqual(4);
  });

  it('pays the challenge once a week, only when it is met', () => {
    const c = career();
    let w = 1;
    while (weeklyGoal(c)!.kind !== 'study') c.week = ++w;
    const wallet = { pollen: 0 };
    const miss: ActionResult = { kind: 'rest', gains: {}, mood: 2, bond: 0, fatigue: 0, line: '' };
    expect(goalMet(weeklyGoal(c)!, miss)).toBe(false);
    expect(claimGoal(c, miss, wallet)).toBe(0);
    const r = study(c, 'grit');
    takeAction(c, r);
    const paid = claimGoal(c, r, wallet);
    expect(paid).toBe(weeklyGoal(c)!.reward);
    expect(wallet.pollen).toBe(paid);
    expect(claimGoal(c, study(c, 'grit'), wallet)).toBe(0);
    expect(STATS.length).toBe(6);
  });
});

describe('cross-training', () => {
  it('works the two weakest stats', async () => {
    const { crossTrain } = await import('../../src/career/career');
    const c = career(11);
    const b = c.bee!;
    const weak = [...STATS].sort((x, y) => b.stats[x] - b.stats[y]).slice(0, 2);
    const r = crossTrain(c);
    expect(Object.keys(r.gains).sort()).toEqual([...weak].sort());
    expect(b.fatigue).toBeGreaterThanOrEqual(12);
  });
});
