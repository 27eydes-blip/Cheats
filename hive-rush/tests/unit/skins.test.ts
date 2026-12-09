import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { priceOf, RAW_MANIFESTS, SKINS, skin, skinLook, validateSkin } from '../../src/skins';
import { DEFAULT_SKIN, FIRST_WIN_SKIN, RANK_SKINS } from '../../src/meta/progress';
import { bee, beeTurn } from '../../src/render/sprites';

const dir = join(__dirname, '../../src/skins/manifests');

describe('skin manifests', () => {
  it('every manifest file is registered and valid', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBe(RAW_MANIFESTS.length);
    for (const f of files) {
      const m = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      expect(validateSkin(m), f).toEqual([]);
      expect(`${m.id}.json`).toBe(f);
    }
  });

  it('the first eight skins, unique ids, every rarity', () => {
    expect(SKINS.map((s) => s.id)).toEqual(['honey', 'bumble', 'carpenter', 'hornet', 'neon', 'ghost', 'magma', 'royal']);
    expect(new Set(SKINS.map((s) => s.id)).size).toBe(SKINS.length);
    expect(new Set(SKINS.map((s) => s.rarity))).toEqual(new Set(['common', 'rare', 'epic', 'legendary']));
  });

  it('every skin can be unlocked, and the unlock data agrees with the progression rules', () => {
    expect(skin(DEFAULT_SKIN).unlock.type).toBe('default');
    for (const s of SKINS) {
      if (s.unlock.type === 'rank') expect(RANK_SKINS[s.unlock.rank!], s.id).toBe(s.id);
      if (s.unlock.type === 'shop') expect(priceOf(s)).toBeGreaterThan(0);
      if (s.unlock.type === 'firstWin') expect(s.id).toBe(FIRST_WIN_SKIN);
    }
    for (const [, id] of Object.entries(RANK_SKINS)) expect(skin(id).unlock.type).toBe('rank');
    expect(skin(FIRST_WIN_SKIN).rarity).toBe('rare');
  });

  it('cosmetic only: no stats, and nothing in the simulation reads a skin', () => {
    for (const s of SKINS) expect(JSON.stringify(s)).not.toMatch(/"(speed|grip|armou?r|power|bonus|stat)/i);
    const simDir = join(__dirname, '../../src/sim');
    for (const f of readdirSync(simDir)) expect(readFileSync(join(simDir, f), 'utf8'), f).not.toMatch(/skins/);
  });

  it('the validator catches broken manifests', () => {
    const good = JSON.parse(JSON.stringify(RAW_MANIFESTS[0]));
    expect(validateSkin(good)).toEqual([]);
    expect(validateSkin({ ...good, rarity: 'mythic' }).join()).toMatch(/rarity/);
    expect(validateSkin({ ...good, palette: { ...good.palette, body: ['#fff'] } }).join()).toMatch(/palette.body/);
    expect(validateSkin({ ...good, trail: { style: 'rainbow', colors: ['#ffffff', '#000000'] } }).join()).toMatch(/trail.style/);
    expect(validateSkin({ ...good, unlock: { type: 'shop' } }).join()).toMatch(/price/);
    expect(validateSkin({ ...good, speedBonus: 1.1 }).join()).toMatch(/cosmetic/);
    expect(validateSkin(null)).toEqual(['not an object']);
  });

  it('all eight look clearly different (sprites differ in most pixels)', () => {
    const sprites = SKINS.map((s) => bee(skinLook(s, 'face'), 48, 1, 'smile'));
    for (let a = 0; a < sprites.length; a++) {
      for (let b = a + 1; b < sprites.length; b++) {
        const A = sprites[a]!;
        const B = sprites[b]!;
        let diff = 0;
        let n = 0;
        for (let i = 0; i < Math.min(A.data.length, B.data.length); i++) {
          if (A.data[i]! >>> 24 || B.data[i]! >>> 24) {
            n++;
            if (A.data[i] !== B.data[i]) diff++;
          }
        }
        expect(diff / n, `${SKINS[a]!.id} vs ${SKINS[b]!.id}`).toBeGreaterThan(0.25);
      }
    }
  });

  it('the turntable has a pose for every angle', () => {
    for (const s of SKINS) for (let a = 0; a < Math.PI * 2; a += 0.5) expect(beeTurn((v) => skinLook(s, v), 40, 0, a).data.length).toBeGreaterThan(0);
  });
});
