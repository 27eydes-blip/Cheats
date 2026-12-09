import { describe, expect, it } from 'vitest';
import { STATS } from '../../src/career/bee';
import { chooseEgg, legacyHead, newCareer, retire } from '../../src/career/career';

describe('legacy', () => {
  it('retiring hangs a portrait, passes an ability, a head start and colour; each generation is stronger', () => {
    const c = newCareer(11);
    const first = chooseEgg(c, 0, 'ZIP');
    const base = { ...first.stats };
    first.abilities.push('last-gasp', 'iron-wings');
    first.equipped.push('last-gasp');
    first.record.races = 20;
    first.record.trophies.push('LARVA CUP', "THE QUEEN'S CROWN");
    first.hue = 200;
    c.league = 6;
    c.flags['story-aura-1'] = 1;
    const head = legacyHead(c);
    expect(head).toBeGreaterThanOrEqual(10);
    const L = retire(c, 'iron-wings');
    expect(L.crown).toBe(true);
    expect(c.hall).toHaveLength(1);
    expect(c.bee).toBeNull();
    expect(c.eggs).toHaveLength(3);
    expect(c.flags.crowns).toBe(1);
    const egg = c.eggs![0]!;
    const hue0 = egg.hue;
    const kid = chooseEgg(c, 0, 'ZIP');
    expect(kid.gen).toBe(2);
    expect(kid.parent).toBe('ZIP');
    expect(kid.abilities).toEqual(['iron-wings']);
    expect(kid.equipped).toEqual(['iron-wings']);
    expect(kid.hue).toBe(Math.round(hue0 * 0.5 + 200 * 0.5));
    // a head start on every stat (larva cap 30 aside)
    expect(STATS.reduce((s, k) => s + kid.stats[k], 0)).toBeGreaterThan(STATS.reduce((s, k) => s + base[k], 0));
    // a fresh story and a fresh league
    expect(c.flags['story-aura-1']).toBeUndefined();
    expect(c.league).toBe(0);
    expect(c.flags.crowns).toBe(1);
  });

  it('an ability the bee never learned cannot be passed', () => {
    const c = newCareer(12);
    chooseEgg(c, 1, 'BUZZ');
    retire(c, 'royal-jelly');
    expect(c.legacy!.ability).toBe('');
  });
});
