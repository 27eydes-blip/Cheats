import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { comboMult, PU, rollPowerUp } from '../../src/sim/powerups';
import { Race } from '../../src/sim/race';
import { DEFAULT_FEEL } from '../../src/sim/feel';
import { Bot } from '../../src/sim/bot';

describe('power-ups', () => {
  it("Queen's Call only for last place; the back of the pack gets better items", () => {
    const rng = new Rng(9);
    const count = (place: number, k: number): number => {
      let n = 0;
      for (let i = 0; i < 2000; i++) if (rollPowerUp(place, rng) === k) n++;
      return n;
    };
    for (let p = 1; p <= 5; p++) expect(count(p, PU.queen)).toBe(0);
    expect(count(6, PU.queen)).toBeGreaterThan(0);
    expect(count(6, PU.swarm)).toBeGreaterThan(count(1, PU.swarm));
  });

  it('the combo multiplier climbs x1, x2, x3, x5', () => {
    expect(comboMult(0)).toBe(1);
    expect(comboMult(5)).toBe(2);
    expect(comboMult(12)).toBe(3);
    expect(comboMult(25)).toBe(5);
  });

  it('a wax shield eats one hit', () => {
    const r = new Race(4, { ...DEFAULT_FEEL }, 0);
    while (r.phase !== 'racing') r.step();
    r.item = PU.shield;
    r.useItem = true;
    r.step();
    let blocked = 0;
    let hits = 0;
    for (let i = 0; i < 60 * 30 && hits === 0; i++) {
      r.step();
      for (const e of r.events) {
        if (e.type === 'block') blocked++;
        if (e.type === 'hit') hits++;
      }
      r.events.length = 0;
    }
    expect(blocked).toBeGreaterThanOrEqual(1);
  });

  it('barrel rolls can be done again and again (not just once a race)', () => {
    const r = new Race(101, { ...DEFAULT_FEEL }, 0);
    while (r.phase !== 'racing') r.step();
    for (let k = 0; k < 60 * 12; k++) {
      if (k % 90 === 0) r.rollReq = 1;
      r.step();
      r.events.length = 0;
    }
    expect(r.tricks).toBeGreaterThanOrEqual(3);
  });

  it('a skilled bot race has items, tricks, combos and a shifting pack', () => {
    let pos = 0;
    let items = 0;
    let tricks = 0;
    let combo = 0;
    for (let k = 0; k < 4; k++) {
      const r = new Race(100 + k, { ...DEFAULT_FEEL }, 0);
      const bot = new Bot(0.8, 1000 + k * 77);
      for (let i = 0; i < 60 * 160 && r.phase !== 'finished'; i++) {
        bot.drive(r);
        r.step();
        r.events.length = 0;
      }
      expect(r.phase).toBe('finished');
      expect(r.finishTime).toBeGreaterThan(55);
      expect(r.finishTime).toBeLessThan(90);
      pos += r.posChanges;
      items += r.itemsUsed;
      tricks += r.tricks;
      combo = Math.max(combo, r.comboBest);
    }
    expect(pos / 4).toBeGreaterThanOrEqual(6);
    expect(items / 4).toBeGreaterThanOrEqual(3);
    expect(tricks).toBeGreaterThan(0);
    expect(combo).toBeGreaterThanOrEqual(12);
  });
});
