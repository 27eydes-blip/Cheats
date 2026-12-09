import { describe, expect, it } from 'vitest';
import { hatch, rollEggs, STATS } from '../../src/career/bee';
import { newCareer } from '../../src/career/career';
import { answerEvent, EVENTS, mentorOf, rollEvent, settleDuel } from '../../src/career/story';

function career(seed: number, league = 2) {
  const c = newCareer(seed);
  c.bee = hatch(rollEggs(seed)[0]!, 'ZIP');
  c.bee.stage = 2;
  for (const s of STATS) c.bee.stats[s] = 40;
  c.bee.record.races = 5;
  c.league = league;
  return c;
}

describe('story events', () => {
  it('about one a week, never in week 1, deterministic', () => {
    let n = 0;
    const seen = new Set<string>();
    for (let s = 0; s < 200; s++) {
      const c = career(s);
      c.week = 0;
      expect(rollEvent(c)).toBeNull();
      c.week = 3;
      const e = rollEvent(c);
      // rolling again the same week gives nothing new, and keeps the pending event
      expect(rollEvent(c)).toBeNull();
      expect(c.event).toBe(e?.id ?? null);
      const again = career(s);
      again.week = 3;
      expect(rollEvent(again)?.id).toBe(e?.id);
      if (e) {
        n++;
        seen.add(e.id);
      }
    }
    expect(n / 200).toBeGreaterThan(0.75);
    expect(n / 200).toBeLessThan(0.95);
    expect(seen.size).toBeGreaterThan(8);
  });

  it('every choice of every event resolves with a consequence', () => {
    for (const e of EVENTS) {
      const c0 = career(1, 5);
      c0.flags['story-aura-1'] = 1;
      c0.flags['story-aura-2'] = 1;
      c0.rivals.RONIN = { rel: 50, boost: 0 };
      if (!e.can(c0)) continue;
      e.choices(c0).forEach((_, i) => {
        const c = career(1, 5);
        c.flags['story-aura-1'] = 1;
        c.flags['story-aura-2'] = 1;
        c.rivals.RONIN = { rel: 50, boost: 0 };
        c.event = e.id;
        const out = answerEvent(c, i)!;
        expect(out.text.length).toBeGreaterThan(5);
        expect(c.event).toBeNull();
        if (e.once) expect(c.flags[`story-${e.id}`]).toBe(1);
      });
    }
  });

  it('a rival at 40+ becomes a mentor and teaches its ability once', () => {
    const c = career(9);
    expect(mentorOf(c)).toBeNull();
    c.rivals.TANK = { rel: 45, boost: 0 };
    expect(mentorOf(c)).toBe('TANK');
    c.event = 'mentor';
    const out = answerEvent(c, 0)!;
    expect(out.learned).toBe('iron-wings');
    expect(c.bee!.abilities).toContain('iron-wings');
    expect(mentorOf(c)).toBeNull();
  });

  it('the royal jelly thread runs in order and ends with the ability', () => {
    const c = career(4, 5);
    const aura = (id: string) => EVENTS.find((e) => e.id === id)!;
    expect(aura('aura-2').can(c)).toBe(false);
    c.event = 'aura-1';
    answerEvent(c, 0);
    expect(aura('aura-2').can(c)).toBe(true);
    c.event = 'aura-2';
    answerEvent(c, 1);
    c.event = 'aura-3';
    expect(answerEvent(c, 0)!.learned).toBe('royal-jelly');
  });

  it("VEX's challenge settles on race day", () => {
    const c = career(2);
    c.flags.vexDuel = 1;
    const mood = c.bee!.mood;
    expect(settleDuel(c, ['ZIP', 'VEX', 'TANK'])).toMatch(/Beat VEX/);
    expect(c.bee!.mood).toBeGreaterThanOrEqual(mood);
    expect(settleDuel(c, ['VEX', 'ZIP'])).toBeNull();
  });
});
