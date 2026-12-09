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

  it('rivals race to their personalities: JINX takes forks, RONIN never does and rarely hits', () => {
    let jinxCuts = 0;
    let roninCuts = 0;
    let roninHits = 0;
    let tankHits = 0;
    for (const seed of [1, 2, 3, 4]) {
      const r = run(seed);
      jinxCuts += r.rivalCuts[2]!;
      roninCuts += r.rivalCuts[3]!;
      roninHits += r.rivalHits[3]!;
      tankHits += r.rivalHits[1]!;
    }
    expect(jinxCuts).toBeGreaterThan(2);
    expect(roninCuts).toBe(0);
    expect(roninHits).toBeLessThan(tankHits);
  });

  it('rivals move across the tube, not along one rail', () => {
    const r = new Race(5, { ...DEFAULT_FEEL }, 0);
    const xs: number[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      r.step();
      r.events.length = 0;
      xs.push(r.rivalX[0]!);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1);
  });

  it('sitting in a wake drafts, and full Flow + boost fires a Honey Surge that phases hazards', () => {
    const r = new Race(9, { ...DEFAULT_FEEL }, 0);
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 150 && r.phase !== 'finished'; i++) {
      // follow the nearest rival ahead, and top the Flow up halfway round
      const c = r.pilot.cur;
      let best = -1;
      let bd = 99;
      for (let k = 0; k < 5; k++) {
        const dz = r.rivalS[k]! - r.zipS;
        if (dz > 0.5 && dz < bd) [best, bd] = [k, dz];
      }
      if (best >= 0 && c.open > 0.5) {
        r.dragX += Math.max(-8, Math.min(8, (r.rivalX[best]! - c.x) * 10));
        r.dragY += Math.max(-8, Math.min(8, -(r.rivalY[best]! - c.y) * 10));
      }
      if (r.t > 20 && r.t < 21) r.flow = 1;
      r.boostHeld = r.t > 21 && r.t < 22;
      r.step();
      for (const e of r.events) seen.add(e.type);
      r.events.length = 0;
    }
    expect(seen.has('draft')).toBe(true);
    expect(seen.has('surge')).toBe(true);
    expect(seen.has('surgeEnd')).toBe(true);
    expect(r.surges).toBe(1);
  });

  it('a hit drains Flow with an unwind; Flow holds at full until used', () => {
    const r = new Race(4, { ...DEFAULT_FEEL }, 0);
    while (r.phase !== 'racing') r.step();
    r.flow = 1;
    // a second clear of hits (rivals' items can land on Zip from about 1.5 s in)
    for (let i = 0; i < 60; i++) r.step();
    expect(r.flow).toBe(1);
    r.events.length = 0;
    // hands off until the first hit
    let unwound = false;
    for (let i = 0; i < 60 * 60 && !unwound; i++) {
      r.step();
      unwound = r.events.some((e) => e.type === 'unwind');
      r.events.length = 0;
    }
    expect(unwound).toBe(true);
    expect(r.flow).toBeLessThan(0.6);
  });

  it('the post-race line comes from the roster: respect when you win, a taunt when you lose', () => {
    const lazy = run(6);
    const q = lazy.quip();
    expect(lazy.place).toBeGreaterThan(1);
    expect(q.respect).toBe(false);
    expect(q.text.length).toBeGreaterThan(3);
  });
});


describe('race intro (Run 3)', () => {
  const ticksToGo = (r: Race): number => {
    let n = 0;
    while (r.phase === 'countdown' && n < 1000) {
      r.step();
      n++;
    }
    return n;
  };
  it('the first race keeps the full 4.4 s intro; repeat races reach GO in under 3 s', () => {
    expect(ticksToGo(new Race(7, DEFAULT_FEEL, 0))).toBeGreaterThanOrEqual(263);
    const quick = ticksToGo(new Race(7, DEFAULT_FEEL, 0, true));
    expect(quick / 60).toBeLessThan(3);
  });
  it('a tap skips the intro cards to the countdown, once', () => {
    const r = new Race(7, DEFAULT_FEEL, 0);
    for (let i = 0; i < 10; i++) r.step();
    expect(r.skipIntro()).toBe(true);
    expect(r.skipIntro()).toBe(false);
    // the 3-2-1 beeps still fire after a skip
    const counts: number[] = [];
    while (r.phase === 'countdown') {
      r.step();
      for (const e of r.events) if (e.type === 'count') counts.push(e.a);
      r.events.length = 0;
    }
    expect(counts).toEqual([3, 2, 1]);
  });
});
