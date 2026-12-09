import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { ABILITIES, hooksFor, learnable } from '../../src/career/abilities';
import { hatch, rollEggs, STATS } from '../../src/career/bee';
import { newCareer } from '../../src/career/career';
import { planRace } from '../../src/career/leagues';
import { RaceDay, smartCoach } from '../../src/career/raceday';
import { resetField } from '../../src/sim/rivals';

describe('abilities', () => {
  it('30 abilities in three tiers, unique ids, one unique to each personality', () => {
    expect(ABILITIES).toHaveLength(30);
    expect(new Set(ABILITIES.map((a) => a.id)).size).toBe(30);
    for (const t of ['common', 'rare', 'legendary']) expect(ABILITIES.some((a) => a.tier === t)).toBe(true);
    expect(new Set(ABILITIES.filter((a) => a.only).map((a) => a.only)).size).toBe(5);
  });

  it('every ability runs in a race, and most fire with a callout', () => {
    const c = newCareer(55);
    c.league = 3;
    const plan = planRace(c);
    let firedAny = 0;
    for (const a of ABILITIES) {
      const b = hatch(rollEggs(9)[0]!, 'ZIP');
      b.stage = 3;
      for (const s of STATS) b.stats[s] = 50;
      b.personality = a.only ?? b.personality;
      b.abilities = [a.id];
      b.equipped = [a.id];
      const d = new RaceDay(plan, b, 'draft', hooksFor(b));
      d.runAll(smartCoach);
      expect(d.done).toBe(true);
      if (d.fired.some((f) => f.id === a.id)) firedAny++;
    }
    expect(firedAny).toBeGreaterThanOrEqual(20);
    resetField();
  }, 30_000);

  it('breakthroughs teach new abilities only, by tier and personality', () => {
    const b = hatch(rollEggs(3)[0]!, 'ZIP');
    const rng = new Rng(1);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = learnable(b, rng)!;
      const a = ABILITIES.find((x) => x.id === id)!;
      expect(a.story).toBeFalsy();
      if (a.only) expect(a.only).toBe(b.personality);
      seen.add(id);
    }
    expect(seen.size).toBeGreaterThan(12);
    b.abilities = ABILITIES.map((a) => a.id);
    expect(learnable(b, rng)).toBeNull();
  });
});
