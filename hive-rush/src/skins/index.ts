/**
 * Skins: data-driven cosmetic manifests (manifests/*.json). A skin changes how Zip looks and the
 * look of his trail, boost, hit, finish celebration and Garage idle, never how he flies: nothing in
 * sim/ reads a skin. validateSkin() is what the unit test runs over every manifest.
 */
import type { BeeLook } from '../render/sprites';
import honey from './manifests/honey.json';
import bumble from './manifests/bumble.json';
import carpenter from './manifests/carpenter.json';
import hornet from './manifests/hornet.json';
import neon from './manifests/neon.json';
import ghost from './manifests/ghost.json';
import magma from './manifests/magma.json';
import royal from './manifests/royal.json';

export const RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];
export const RARITY_COLOR: Record<Rarity, string> = { common: '#e8dcc0', rare: '#3ab0ff', epic: '#c060ff', legendary: '#ffb020' };

export const WING_STYLES = ['round', 'long', 'swept', 'quad', 'crystal', 'ember'] as const;
export const PATTERNS = ['stripes', 'fuzzy', 'gloss', 'neon', 'cracks'] as const;
export const ACCESSORIES = ['scarf', 'goggles', 'visor', 'crown', 'horns', 'none'] as const;
export const TRAILS = ['ribbon', 'puffs', 'chips', 'embers', 'twin', 'wisp', 'fire', 'sparkle'] as const;
export const BOOSTS = ['flare', 'ring', 'fire', 'lightning'] as const;
export const HITS = ['splat', 'chips', 'shards', 'glitch', 'wisp', 'lava'] as const;
export const FINISHES = ['confetti', 'fireworks', 'wisps', 'embers', 'crowns'] as const;
export const IDLES = ['bob', 'bounce', 'spin', 'hover', 'pulse', 'float', 'smolder', 'regal'] as const;
export const UNLOCKS = ['default', 'rank', 'shop', 'firstWin'] as const;

export interface Skin {
  id: string;
  name: string;
  rarity: Rarity;
  blurb: string;
  palette: { body: [string, string, string, string]; stripe: string; accent: [string, string]; eyes: string; glow?: string };
  pattern: { style: (typeof PATTERNS)[number]; width: number };
  accessory: (typeof ACCESSORIES)[number];
  wasp: boolean;
  wings: { style: (typeof WING_STYLES)[number]; colors: [string, string, string] };
  trail: { style: (typeof TRAILS)[number]; colors: [string, string] };
  boost: { style: (typeof BOOSTS)[number]; colors: [string, string] };
  hit: { style: (typeof HITS)[number]; colors: [string, string] };
  finish: { style: (typeof FINISHES)[number]; colors: string[] };
  idle: { style: (typeof IDLES)[number] };
  unlock: { type: (typeof UNLOCKS)[number]; rank?: number; price?: number };
}

export const RAW_MANIFESTS: unknown[] = [honey, bumble, carpenter, hornet, neon, ghost, magma, royal];

const HEX = /^#[0-9a-f]{6}$/i;

/** Every problem with a manifest, as readable strings (empty = valid). */
export function validateSkin(m: unknown): string[] {
  const e: string[] = [];
  if (!m || typeof m !== 'object') return ['not an object'];
  const s = m as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const str = (k: string): void => void (typeof s[k] === 'string' && s[k].length ? 0 : e.push(`${k}: missing`));
  str('id');
  str('name');
  str('blurb');
  if (typeof s.id === 'string' && !/^[a-z]+$/.test(s.id)) e.push('id: lowercase letters only');
  if (!RARITIES.includes(s.rarity)) e.push(`rarity: ${s.rarity}`);
  const hexes = (path: string, v: unknown, n: number): void => {
    if (!Array.isArray(v) || v.length < n || !v.every((c) => typeof c === 'string' && HEX.test(c))) e.push(`${path}: need ${n}+ #rrggbb colours`);
  };
  const pal = s.palette ?? {};
  hexes('palette.body', pal.body, 4);
  if (Array.isArray(pal.body) && pal.body.length !== 4) e.push('palette.body: exactly 4 shades');
  hexes('palette.stripe', [pal.stripe], 1);
  hexes('palette.accent', pal.accent, 2);
  hexes('palette.eyes', [pal.eyes], 1);
  if (pal.glow !== undefined) hexes('palette.glow', [pal.glow], 1);
  if (!PATTERNS.includes(s.pattern?.style)) e.push(`pattern.style: ${s.pattern?.style}`);
  if (typeof s.pattern?.width !== 'number' || s.pattern.width < 0 || s.pattern.width > 0.8) e.push('pattern.width: 0..0.8');
  if (!ACCESSORIES.includes(s.accessory)) e.push(`accessory: ${s.accessory}`);
  if (typeof s.wasp !== 'boolean') e.push('wasp: boolean');
  const fx = (k: string, styles: readonly string[], n: number): void => {
    if (!styles.includes(s[k]?.style)) e.push(`${k}.style: ${s[k]?.style}`);
    hexes(`${k}.colors`, s[k]?.colors, n);
  };
  fx('wings', WING_STYLES, 3);
  fx('trail', TRAILS, 2);
  fx('boost', BOOSTS, 2);
  fx('hit', HITS, 2);
  fx('finish', FINISHES, 2);
  if (!IDLES.includes(s.idle?.style)) e.push(`idle.style: ${s.idle?.style}`);
  const u = s.unlock ?? {};
  if (!UNLOCKS.includes(u.type)) e.push(`unlock.type: ${u.type}`);
  if (u.type === 'rank' && !(Number.isInteger(u.rank) && u.rank >= 2 && u.rank <= 50)) e.push('unlock.rank: 2..50');
  if (u.type === 'shop' && !(Number.isInteger(u.price) && u.price > 0)) e.push('unlock.price: positive integer');
  if (u.price !== undefined && !(Number.isInteger(u.price) && u.price > 0)) e.push('unlock.price: positive integer');
  // cosmetic only: nothing that sounds like a stat
  for (const k of Object.keys(s)) if (/speed|boost(Power|Rate)|grip|armor|armour|stat|power|bonus/i.test(k)) e.push(`${k}: skins are cosmetic only`);
  return e;
}

export const SKINS: Skin[] = RAW_MANIFESTS.map((m) => {
  const errs = validateSkin(m);
  if (errs.length) throw new Error(`bad skin manifest ${(m as { id?: string }).id}: ${errs.join('; ')}`);
  return m as Skin;
});

const byId = new Map(SKINS.map((s) => [s.id, s]));
export function skin(id: string): Skin {
  return byId.get(id) ?? SKINS[0]!;
}

/** How to get it, for the Garage lock label. */
export function unlockText(s: Skin): string {
  const u = s.unlock;
  if (u.type === 'default') return 'STARTER';
  if (u.type === 'rank') return `REACH HIVE RANK ${u.rank}`;
  if (u.type === 'firstWin') return u.price ? `WIN A RACE OR ${u.price} POLLEN` : 'WIN YOUR FIRST RACE';
  return `${u.price} POLLEN`;
}

/** Shop price, or 0 if it can't be bought. */
export function priceOf(s: Skin): number {
  return s.unlock.price ?? 0;
}

const looks = new Map<string, BeeLook>();
/** The sprite look for a skin from one view. */
export function skinLook(s: Skin, view: BeeLook['view'] = 'face'): BeeLook {
  const key = `${s.id}:${view}`;
  let l = looks.get(key);
  if (!l) {
    const p = s.palette;
    l = {
      id: s.id,
      body: p.body,
      stripe: p.stripe,
      scarf: s.accessory === 'scarf' ? p.accent : undefined,
      view,
      wasp: s.wasp,
      eyes: p.eyes,
      glow: p.glow,
      pattern: s.pattern.style,
      stripeW: s.pattern.width,
      accessory: s.accessory,
      accent: p.accent,
      wing: s.wings.colors,
      wingStyle: s.wings.style,
    };
    looks.set(key, l);
  }
  return l;
}
