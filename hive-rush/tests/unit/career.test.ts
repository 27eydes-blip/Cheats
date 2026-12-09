import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { bondTier, cleanName, hatch, rollEggs, STAGE_CAP, STATS } from '../../src/career/bee';
import { chooseEgg, endWeek, evolve, feed, newCareer, play, rest, stageFor, takeAction, train } from '../../src/career/career';
import { sanitizeCareer } from '../../src/career/store';

const none = (): string | null => null;

describe('the bee', () => {
  it('rolls three distinct eggs, deterministically, one in classic honey', () => {
    const a = rollEggs(42);
    expect(a).toEqual(rollEggs(42));
    expect(new Set(a.map((e) => e.personality)).size).toBe(3);
    expect(a[0]!.hue).toBe(40);
    expect(rollEggs(43)).not.toEqual(a);
  });

  it('hatches a larva with stats inside the larva cap, leaning to its personality', () => {
    const eggs = rollEggs(7);
    for (const egg of eggs) {
      const b = hatch(egg, 'zip');
      expect(b.name).toBe('ZIP');
      expect(b.stage).toBe(0);
      for (const s of STATS) {
        expect(b.stats[s]).toBeGreaterThanOrEqual(8);
        expect(b.stats[s]).toBeLessThanOrEqual(STAGE_CAP[0]!);
      }
      const lean = egg.lean.reduce((t, s) => t + b.stats[s], 0) / egg.lean.length;
      const rest = STATS.filter((s) => !egg.lean.includes(s)).reduce((t, s) => t + b.stats[s], 0) / (6 - egg.lean.length);
      expect(lean).toBeGreaterThan(rest);
    }
  });

  it('cleans names', () => {
    expect(cleanName('  bzz!<b>  ')).toMatch(/^[A-Z0-9 ]+$/);
    expect(hatch(rollEggs(1)[0]!, '').name).toBe('ZIP');
  });

  it('bond tiers', () => {
    expect(bondTier(0)).toBe(0);
    expect(bondTier(20)).toBe(1);
    expect(bondTier(95)).toBe(4);
  });
});

describe('the week', () => {
  const fresh = (): ReturnType<typeof newCareer> => {
    const c = newCareer(99);
    chooseEgg(c, 0, 'Zip');
    return c;
  };

  it('training raises the drilled stat, tires the bee and grades by score', () => {
    const c = fresh();
    const before = c.bee!.stats.speed;
    const r = train(c, 'sprint', 0.95, new Rng(1), none);
    expect(r.grade).toBe('S');
    expect(c.bee!.stats.speed).toBeGreaterThan(before);
    expect(r.gains.speed).toBeGreaterThan(0);
    expect(c.bee!.fatigue).toBe(17);
    expect(train(c, 'dodge', 0.3, new Rng(1), none).grade).toBe('C');
  });

  it('a tired bee trains worse, and rest restores it', () => {
    const c = fresh();
    c.bee!.fatigue = 95;
    const r = train(c, 'endurance', 0.95, new Rng(3), none);
    expect(r.grade).not.toBe('S');
    rest(c);
    expect(c.bee!.fatigue).toBeLessThan(80);
  });

  it('a perfect run is a breakthrough that can teach an ability', () => {
    let learned = 0;
    for (let i = 0; i < 20; i++) {
      const c = fresh();
      const r = train(c, 'forks', 1, new Rng(i), () => 'last-gasp');
      expect(r.breakthrough).toBe(true);
      if (r.learned) learned++;
    }
    expect(learned).toBeGreaterThan(3);
    expect(learned).toBeLessThan(17);
  });

  it('feeding costs Pollen; play raises mood and bond', () => {
    const c = fresh();
    const w = { pollen: 40 };
    expect(feed(c, 0, w, new Rng(1))).not.toBeNull();
    expect(w.pollen).toBe(10);
    expect(feed(c, 0, w, new Rng(1))).toBeNull();
    const bond = c.bee!.bond;
    c.bee!.mood = 1;
    play(c);
    expect(c.bee!.mood).toBe(2);
    expect(c.bee!.bond).toBeGreaterThan(bond);
  });

  it('three actions end the week; the first week grows a Young Bee with higher caps', () => {
    const c = fresh();
    expect(takeAction(c, rest(c))).toBe(false);
    expect(takeAction(c, play(c))).toBe(false);
    expect(takeAction(c, rest(c))).toBe(true);
    expect(stageFor(c)).toBe(1);
    const spd = c.bee!.stats.speed;
    expect(evolve(c)).toBe(1);
    expect(c.bee!.stats.speed).toBe(spd + 2);
    expect(evolve(c)).toBe(-1);
    endWeek(c);
    expect(c.week).toBe(1);
    expect(c.actions).toEqual([]);
  });

  it('stats never pass the stage cap', () => {
    const c = fresh();
    for (let i = 0; i < 40; i++) {
      train(c, 'sprint', 1, new Rng(i), none);
      rest(c);
    }
    expect(c.bee!.stats.speed).toBeLessThanOrEqual(STAGE_CAP[0]!);
  });

  it('the save round-trips and rejects junk', () => {
    const c = fresh();
    const back = sanitizeCareer(JSON.parse(JSON.stringify(c)));
    expect(back).toEqual(c);
    expect(sanitizeCareer({ v: 9 })).toBeNull();
    expect(sanitizeCareer('nope')).toBeNull();
  });
});

describe('training games', () => {
  it('every drill grades a real flight between 0 and 1, and a better flight scores higher', async () => {
    const { Race } = await import('../../src/sim/race');
    const { Bot } = await import('../../src/sim/bot');
    const { DEFAULT_FEEL } = await import('../../src/sim/feel');
    const { DRILLS, drillScore, drillStats } = await import('../../src/career/drills');
    for (const g of ['sprint', 'endurance'] as const) {
      const def = DRILLS[g];
      const run = (skill: number): number => {
        let t = 0;
        for (let i = 0; i < 3; i++) {
          const r = new Race(50 + i, DEFAULT_FEEL, def.start, true);
          r.skipIntro();
          const bot = skill ? new Bot(skill, 3 + i) : null;
          while (r.phase !== 'finished' && r.t < def.limit) {
            if (bot && r.phase === 'racing') bot.drive(r);
            r.step();
            r.events.length = 0;
          }
          const s = drillScore(g, drillStats(r, def));
          expect(s).toBeGreaterThanOrEqual(0);
          expect(s).toBeLessThanOrEqual(1);
          t += s;
        }
        return t;
      };
      expect(run(0.9)).toBeGreaterThan(run(0));
    }
  });

  it('rivals grow league by league', async () => {
    const { rivalStats } = await import('../../src/career/rivals');
    const { rating } = await import('../../src/career/bee');
    for (let l = 1; l < 7; l++) expect(rating(rivalStats('VEX', l))).toBeGreaterThan(rating(rivalStats('VEX', l - 1)));
    expect(rivalStats('TANK', 2)).toEqual(rivalStats('TANK', 2));
  });
});
