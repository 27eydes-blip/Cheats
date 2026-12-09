import { describe, expect, it } from 'vitest';
import { Race } from '../../src/sim/race';
import { DEFAULT_FEEL } from '../../src/sim/feel';
import { ITEMS, ITEM } from '../../src/world/items';

function run(seed: number, steer: (r: Race, tick: number) => void = () => {}): Race {
  const r = new Race(seed, { ...DEFAULT_FEEL }, 0);
  for (let i = 0; i < 60 * 150 && r.phase !== 'finished'; i++) {
    steer(r, i);
    r.step();
    r.events.length = 0;
  }
  return r;
}

describe('race', () => {
  it('counts down, races one lap and finishes with a place and a time', () => {
    const r = run(7);
    expect(r.phase).toBe('finished');
    expect(r.finishTime).toBeGreaterThan(40);
    expect(r.finishTime).toBeLessThan(110);
    expect(r.place).toBeGreaterThanOrEqual(1);
    expect(r.place).toBeLessThanOrEqual(6);
  });

  it('is deterministic for a seed', () => {
    const a = run(3);
    const b = run(3);
    expect(a.finishTime).toBe(b.finishTime);
    expect(a.pollen).toBe(b.pollen);
    expect(a.place).toBe(b.place);
  });

  it('collects pollen and boosting gets you there sooner', () => {
    const lazy = run(5);
    const fast = run(5, (r) => (r.boostHeld = true));
    expect(lazy.pollen).toBeGreaterThan(5);
    expect(fast.finishTime).toBeLessThan(lazy.finishTime);
  });

  const chaser = (r: Race): void => {
    // steer toward the next pollen, ring or shortcut ahead: a crude stand-in for a player
    const c = r.pilot.cur;
    const z = r.zipS;
    const it = ITEMS.find((i) => i.s > z + 1 && i.s < z + 10 && (i.kind === ITEM.pollen || i.kind === ITEM.ring || i.kind === ITEM.shortcut));
    if (!it) return;
    if (c.open > 0.5) {
      r.dragX += Math.max(-8, Math.min(8, (it.x - c.x) * 10));
      r.dragY += Math.max(-8, Math.min(8, -(it.y - c.y) * 10));
    } else {
      let d = Math.atan2(it.y, it.x) - Math.atan2(c.y, c.x);
      d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
      r.dragX += Math.max(-8, Math.min(8, d * 40));
    }
  };

  it('steering pays: a chaser collects far more pollen than hands-off', () => {
    const chase = run(11, chaser);
    const lazy = run(11);
    expect(chase.phase).toBe('finished');
    expect(chase.pollen).toBeGreaterThan(lazy.pollen * 1.4);
  });

  it('fork shortcuts can be taken and save time', () => {
    let taken = 0;
    const r = new Race(11, { ...DEFAULT_FEEL }, 0);
    const cuts = ITEMS.filter((i) => i.kind === ITEM.shortcut);
    for (let i = 0; i < 60 * 150 && r.phase !== 'finished'; i++) {
      const c = r.pilot.cur;
      const it = cuts.find((s) => s.s > r.zipS && s.s < r.zipS + 40);
      if (it && c.open > 0.5) {
        r.dragX += Math.max(-8, Math.min(8, (it.x - c.x) * 10));
        r.dragY += Math.max(-8, Math.min(8, -(it.y - c.y) * 10));
      }
      r.step();
      for (const e of r.events) if (e.type === 'shortcut') taken++;
      r.events.length = 0;
    }
    expect(taken).toBe(cuts.length);
    expect(r.finishTime).toBeLessThan(run(11).finishTime);
  });

  it('hazards slow Zip but never stop the race', () => {
    let hits = 0;
    const r = new Race(2, { ...DEFAULT_FEEL }, 0);
    let minSpeed = 99;
    for (let i = 0; i < 60 * 150 && r.phase !== 'finished'; i++) {
      r.step();
      if (r.phase === 'racing' && r.t > 2) minSpeed = Math.min(minSpeed, r.pilot.cur.speed);
      for (const e of r.events) if (e.type === 'hit') hits++;
      r.events.length = 0;
    }
    expect(hits).toBeGreaterThan(0);
    expect(minSpeed).toBeGreaterThan(8);
    expect(r.phase).toBe('finished');
  });
});
