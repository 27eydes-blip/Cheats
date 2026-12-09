import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { hatch, rollEggs, STATS } from '../../src/career/bee';
import { closeSeason, newCareer, recordRace } from '../../src/career/career';
import { LEAGUES, planRace, POINTS } from '../../src/career/leagues';
import { coachNotes, RaceDay, randomCoach, smartCoach } from '../../src/career/raceday';
import { resetField } from '../../src/sim/rivals';

function bee(level: number) {
  const b = hatch(rollEggs(5)[0]!, 'ZIP');
  b.stage = 2;
  for (const s of STATS) b.stats[s] = level;
  b.bond = 30;
  return b;
}

describe('race day', () => {
  const c = newCareer(321);
  const plan = planRace(c);

  it('plans a season race: five rivals, a length, weather', () => {
    expect(plan.field).toHaveLength(5);
    expect(plan.length).toBeGreaterThan(500);
    expect(plan.of).toBe(LEAGUES[0]!.races);
    expect(planRace(c)).toEqual(plan);
  });

  it('is deterministic: same seed, same bee, same calls = the same race, and a script replays it', () => {
    const a = new RaceDay(plan, bee(20), 'draft');
    a.runAll(smartCoach, 0.5);
    const b = new RaceDay(plan, bee(20), 'draft');
    b.runAll(smartCoach, 0.5);
    expect(b.race.place).toBe(a.race.place);
    expect(b.tick).toBe(a.tick);
    expect(b.race.zipS).toBe(a.race.zipS);
    expect(a.calls.length).toBe(3);
    // the replay: the recorded script re-runs it exactly
    const r = new RaceDay(plan, bee(20), 'draft', [], a.toScript());
    r.runAll(() => 'push');
    expect(r.race.place).toBe(a.race.place);
    expect(r.tick).toBe(a.tick);
    resetField();
  });

  it('Wasp Wars is rough: rivals shove, and the race still replays exactly', () => {
    const c4 = newCareer(99);
    c4.league = 4;
    const p4 = planRace(c4);
    expect(p4.rough).toBe(1);
    expect(planRace(newCareer(99)).rough).toBe(0);
    let shoves = 0;
    for (let i = 0; i < 4; i++) {
      c4.week = i;
      const pl = planRace(c4);
      const a = new RaceDay(pl, bee(62), 'draft');
      a.runAll(smartCoach);
      shoves += a.shoves;
      const r = new RaceDay(pl, bee(62), 'draft', [], a.toScript());
      r.runAll(() => 'push');
      expect(r.race.place).toBe(a.race.place);
      expect(r.shoves).toBe(a.shoves);
    }
    expect(shoves).toBeGreaterThan(0);
    resetField();
  });

  it('better stats finish higher on average', () => {
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 4; i++) {
      const c2 = newCareer(900 + i);
      const p = planRace(c2);
      const d1 = new RaceDay(p, bee(10), 'draft');
      d1.runAll(smartCoach);
      const d2 = new RaceDay(p, bee(40), 'draft');
      d2.runAll(smartCoach);
      lo += d1.race.place;
      hi += d2.race.place;
    }
    expect(hi).toBeLessThan(lo);
    resetField();
  });

  it('Coach\'s Notes explain the race and say what to train', () => {
    const d = new RaceDay(plan, bee(12), 'front');
    d.runAll(randomCoach(new Rng(3)));
    const n = coachNotes(d);
    expect(n.length).toBeGreaterThan(2);
    expect(n[n.length - 1]!.text).toMatch(/^Train next: /);
    expect(n.filter((x) => x.text.startsWith('Call ')).length).toBe(3);
    resetField();
  });

  it('the season: points, then promotion on a top-3 finale', () => {
    const c3 = newCareer(77);
    c3.bee = bee(20);
    const order = ['VEX', 'ZIP', 'TANK', 'JINX', 'RONIN', 'GLITCH'];
    let out = recordRace(c3, order, 50, 2, POINTS);
    expect(out.place).toBe(2);
    expect(out.seasonOver).toBe(false);
    out = recordRace(c3, order, 50, 2, POINTS);
    expect(out.seasonOver).toBe(true);
    expect(out.promoted).toBe(true);
    expect(c3.season.points!.ZIP).toBe(14);
    closeSeason(c3, true, 'LARVA CUP');
    expect(c3.league).toBe(1);
    expect(c3.bee!.record.trophies).toEqual(['LARVA CUP']);
  });

  it('rivalries: a close finish sours the rival, beaten rivals train harder', () => {
    const c4 = newCareer(78);
    c4.bee = bee(20);
    recordRace(c4, ['VEX', 'ZIP', 'TANK', 'JINX', 'RONIN', 'GLITCH'], 50, 4, POINTS);
    expect(c4.rivals.VEX!.rel).toBe(-3);
    expect(c4.rivals.TANK!.rel).toBe(-3);
    expect(c4.rivals.JINX!.rel).toBe(0);
    expect(c4.rivals.JINX!.boost).toBeGreaterThan(0);
    expect(c4.rivals.VEX!.boost).toBe(0);
  });
});
