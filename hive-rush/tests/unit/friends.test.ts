import { describe, expect, it } from 'vitest';
import { STATS } from '../../src/career/bee';
import { chooseEgg, newCareer } from '../../src/career/career';
import { hooksFor } from '../../src/career/abilities';
import { cardOf, decodeCard, duel, encodeCard, friendPlan, hiveBee, runBracket, weekKey } from '../../src/career/friends';
import { RaceDay, smartCoach } from '../../src/career/raceday';
import { resetField } from '../../src/sim/rivals';

function myCard(seed: number, level: number) {
  const c = newCareer(seed);
  const b = chooseEgg(c, 0, 'ZIP');
  b.stage = 3;
  for (const s of STATS) b.stats[s] = level;
  b.abilities.push('last-gasp', 'iron-wings');
  b.equipped.push('last-gasp', 'iron-wings');
  c.league = 3;
  return { c, card: cardOf(c, 'closer') };
}

describe('friends and the Hive Tournament', () => {
  it('a share code round-trips and catches typos and tampering', () => {
    const { card } = myCard(1, 55);
    const code = encodeCard(card);
    expect(code).toMatch(/^HIVE-[A-Za-z0-9_-]+-[0-9A-F]{4}$/);
    expect(decodeCard(code)).toEqual(card);
    expect(decodeCard(` ${code}\n`)).toEqual(card);
    const body = code.split('-')[1]!;
    const typo = code.replace(body, body.slice(0, 5) + (body[5] === 'A' ? 'B' : 'A') + body.slice(6));
    expect(decodeCard(typo)).toBeNull();
    expect(decodeCard('HIVE-nope-0000')).toBeNull();
    expect(decodeCard('')).toBeNull();
  });

  it('a forged code cannot exceed the stage cap or carry unknown abilities', () => {
    const { card } = myCard(2, 55);
    const forged = encodeCard({ ...card, stage: 1, stats: { ...card.stats, speed: 999 }, abilities: ['last-gasp', 'god-mode', 'x', 'y', 'z'] });
    const d = decodeCard(forged)!;
    expect(d.stats.speed).toBe(50);
    expect(d.abilities).toEqual(['last-gasp']);
  });

  it('a friendly is deterministic and the friend races in the field', () => {
    const { c, card } = myCard(3, 55);
    const friend = { ...card, name: 'BUDDY', hue: 120 };
    const plan = friendPlan(friend, 3, 42, 'ZIP');
    expect(plan.field[0]!.name).toBe('BUDDY');
    expect(plan.field).toHaveLength(5);
    const run = () => {
      const d = new RaceDay(plan, c.bee!, 'closer', hooksFor(c.bee!));
      d.runAll(smartCoach);
      return d.finishNames();
    };
    expect(run()).toEqual(run());
    expect(run()).toContain('BUDDY');
    resetField();
  });

  it('the better bee wins the duel more often', () => {
    let wins = 0;
    for (let i = 0; i < 6; i++) {
      const strong = { ...myCard(10 + i, 70).card, name: 'STRONG' };
      const weak = { ...myCard(20 + i, 45).card, name: 'WEAK' };
      if (duel(strong, weak, 100 + i, hooksFor).winner === 'STRONG') wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
    resetField();
  });

  it('the weekly bracket: 8 bees, 3 rounds, the same every time for the same week', () => {
    expect(weekKey(new Date(Date.UTC(2026, 11, 9)))).toBe('2026-W50');
    expect(weekKey(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
    const { card } = myCard(4, 50);
    const friend = { ...hiveBee('x', 1, 50), name: 'PAL' };
    const a = runBracket('2026-W50', card, [friend], hooksFor);
    expect(a.entrants).toHaveLength(8);
    expect(a.entrants.map((e) => e.name)).toContain('PAL');
    expect(a.rounds.map((r) => r.length)).toEqual([4, 2, 1]);
    expect(new Set(a.entrants.map((e) => e.name)).size).toBe(8);
    const b = runBracket('2026-W50', card, [friend], hooksFor);
    expect(b.champion).toBe(a.champion);
    expect(b.rounds).toEqual(a.rounds);
    resetField();
  }, 30_000);
});
