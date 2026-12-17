import { classify } from "./biome";
import type { Civ } from "./civ/civ";
import { MAX_CITIES } from "./civ/types";
import { Feature, Ground, SEA_LEVEL, isWater } from "./constants";
import type { Rng } from "./rng";
import { Cover } from "./seasons";
import type { EntityPool, World } from "./world";

/**
 * Forces of nature and ruin a god can call down: fire that spreads through woods and towns,
 * lightning, bombs, falling stars, quakes, storms that wander (rain, acid, blizzards,
 * twisters), visitors from the sky, plague and blessings. Deterministic: all chance comes
 * from the engine's brush RNG, all state lives here and is saved with the world.
 */
export type ForceId =
  | "fire" | "lightning" | "bomb" | "meteor" | "acid" | "quake" | "tornado" | "rain" | "seeds"
  | "blizzard" | "volcano" | "drought" | "plague" | "sinkhole" | "ufo" | "magnet" | "bloom";

/** Visual effect kinds sent to the renderer (index into Float32 stride FX_STRIDE). */
export const enum Fx {
  Flash = 1, Explosion = 2, Meteor = 3, Tornado = 4, Rain = 5, Acid = 6, Blizzard = 7,
  Quake = 8, Ufo = 9, Plague = 10, Sparkle = 11, Gloom = 12, Eruption = 13, Smoke = 14, Bloom = 15, Bolt = 16,
  /** A shell from a warship or war machine (sx, sy) bursting at (x, y). */
  Shell = 17,
  /** A bomb from an aircraft at (sx, sy) falling onto (x, y). */
  Bomb = 18,
}
/** kind, x, y, age, ttl, radius, sx, sy (bolt source) */
export const FX_STRIDE = 8;

interface Effect {
  k: Fx;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  ttl: number;
  r: number;
  /** Bolt source. */
  sx?: number;
  sy?: number;
}

/** Most tiles that may burn at once (keeps a forest fire from eating the tick budget). */
const MAX_FIRES = 6000;
/** Fire spreads, burns out and hurts what stands in it every this many ticks. */
const FIRE_STEP = 6;
/** Scorched ground grows back after this many ticks (two years). */
const REGROW_TICKS = 2400;

export class Forces {
  /** Remaining burn steps per tile (0 = not burning). */
  readonly burn: Uint8Array;
  private fires: number[] = [];
  private effects: Effect[] = [];
  /** Scorched tiles and when they burned (they grow back). */
  private scars: number[] = [];
  private scarT: number[] = [];
  private lastCityFire = new Int32Array(MAX_CITIES).fill(-99999);
  /** Bumped when fires change (so a frame only carries the list when it changed). */
  version = 0;

  constructor(readonly world: World, readonly ents: EntityPool, readonly civ: Civ) {
    this.burn = new Uint8Array(world.n);
  }

  // ------------------------------------------------------------------ casting

  /** Cast a force at (x, y). Returns false if nothing happened. */
  cast(f: ForceId, x: number, y: number, radius: number, rng: Rng, tick: number): boolean {
    const r = Math.max(1, radius);
    switch (f) {
      case "fire":
        return this.igniteArea(x, y, Math.max(1, r * 0.6), rng, 0.8) > 0;
      case "lightning":
        this.lightning(x, y, rng);
        return true;
      case "bomb":
        this.blast(x, y, 3.5, 0.05, rng, tick);
        this.fx(Fx.Explosion, x, y, 30, 4);
        return true;
      case "meteor":
        // Falls for a second and a half, then lands (see step).
        this.effects.push({ k: Fx.Meteor, x, y, vx: 0, vy: 0, age: 0, ttl: 45, r: 7 });
        return true;
      case "acid":
        this.effects.push({ k: Fx.Acid, x, y, vx: rng.range(-0.02, 0.02), vy: rng.range(-0.02, 0.02), age: 0, ttl: 420, r: Math.max(3, r) });
        return true;
      case "rain":
        this.effects.push({ k: Fx.Rain, x, y, vx: rng.range(-0.025, 0.025), vy: rng.range(-0.015, 0.015), age: 0, ttl: 480, r: Math.max(4, r + 1) });
        return true;
      case "blizzard":
        this.effects.push({ k: Fx.Blizzard, x, y, vx: rng.range(-0.03, 0.03), vy: rng.range(-0.02, 0.02), age: 0, ttl: 420, r: Math.max(5, r + 2) });
        return true;
      case "tornado": {
        const a = rng.range(0, Math.PI * 2);
        this.effects.push({ k: Fx.Tornado, x, y, vx: Math.cos(a) * 0.07, vy: Math.sin(a) * 0.07, age: 0, ttl: 660, r: 2.2 });
        return true;
      }
      case "ufo":
        this.effects.push({ k: Fx.Ufo, x, y, vx: 0.04, vy: 0, age: 0, ttl: 540, r: 1.8 });
        this.civ.log("disaster", `A strange craft hums over the land${this.near(x, y)}.`);
        return true;
      case "quake":
        this.quake(x, y, rng, tick);
        return true;
      case "volcano":
        this.volcano(x, y, rng, tick);
        return true;
      case "sinkhole":
        this.sinkhole(x, y, Math.max(2, r * 0.7), rng);
        return true;
      case "drought":
        this.drought(x, y, Math.max(4, r + 3));
        return true;
      case "seeds":
        this.seeds(x, y, Math.max(3, r + 1), rng);
        return true;
      case "bloom":
        this.seeds(x, y, Math.max(3, r + 1), rng, true);
        return true;
      case "plague":
        return this.plague(x, y);
      case "magnet":
        this.magnet(x, y, Math.max(3, r + 2));
        return true;
    }
    return false;
  }

  /** A turret bolt from (sx, sy) to (x, y), with a small burst where it lands. */
  bolt(sx: number, sy: number, x: number, y: number): void {
    this.effects.push({ k: Fx.Bolt, x, y, vx: 0, vy: 0, age: 0, ttl: 9, r: 1, sx, sy });
    if (this.effects.length > 200) this.effects.shift();
  }

  /** A shell (kind 0) or bomb (kind 1) from (sx, sy) onto (x, y): visual only, the war round decides the damage. */
  warBlast(kind: number, sx: number, sy: number, x: number, y: number): void {
    this.effects.push({ k: kind ? Fx.Bomb : Fx.Shell, x, y, vx: 0, vy: 0, age: 0, ttl: kind ? 20 : 16, r: kind ? 1.6 : 1.1, sx, sy });
    if (this.effects.length > 200) this.effects.shift();
  }

  private fx(k: Fx, x: number, y: number, ttl: number, r: number) {
    this.effects.push({ k, x, y, vx: 0, vy: 0, age: 0, ttl, r });
    if (this.effects.length > 200) this.effects.shift();
  }

  private near(x: number, y: number): string {
    const c = this.civ.cityAt(x, y, 30);
    return c >= 0 ? ` near ${this.civ.name(c)}` : "";
  }

  // ------------------------------------------------------------------ fire

  flammable(i: number): number {
    const w = this.world;
    const g = w.ground[i];
    if (isWater(g) || g === Ground.Lava || g === Ground.Ash || g === Ground.Obsidian || g === Ground.Ice) return 0;
    if (w.river[i] >= 2 || w.cover[i] === Cover.Snow || w.cover[i] === Cover.Flood || w.cover[i] === Cover.Ice) return 0;
    const f = w.feature[i];
    let p = f === Feature.Tree ? 0.42 : f === Feature.Bush || f === Feature.Reeds ? 0.3 : f === Feature.Cactus ? 0.1 : 0;
    if (g === Ground.Grass || g === Ground.Savanna || g === Ground.Autumn || g === Ground.Soil) p += 0.06;
    else if (g === Ground.Jungle || g === Ground.Taiga) p += 0.04;
    if (w.cover[i] === Cover.Dry) p *= 1.8;
    if (w.road[i]) p += 0.08; // a town street: thatch and timber
    return p;
  }

  ignite(i: number, rng: Rng): boolean {
    if (this.burn[i] || this.fires.length >= MAX_FIRES) return false;
    const w = this.world;
    const g = w.ground[i];
    if (isWater(g) || g === Ground.Lava || g === Ground.Ice || w.river[i] >= 2) return false;
    this.burn[i] = 4 + rng.int(6) + (w.feature[i] === Feature.Tree ? 4 : 0);
    this.fires.push(i);
    this.version++;
    return true;
  }

  private igniteArea(cx: number, cy: number, r: number, rng: Rng, chance: number): number {
    let n = 0;
    this.forDisc(cx, cy, r, (i) => {
      if (rng.chance(chance) && (this.flammable(i) > 0 || rng.chance(0.4)) && this.ignite(i, rng)) n++;
    });
    return n;
  }

  get fireCount(): number {
    return this.fires.length;
  }

  /** Burning tile indices (for the renderer). */
  fireList(): Int32Array {
    return Int32Array.from(this.fires);
  }

  private stepFires(rng: Rng, tick: number) {
    const w = this.world;
    const W = w.w;
    const next: number[] = [];
    const civ = this.civ;
    const startLen = this.fires.length;
    for (let k = 0; k < startLen; k++) {
      const i = this.fires[k];
      const b = this.burn[i];
      if (!b) continue;
      // Rain and snow put fires out.
      if (w.cover[i] === Cover.Snow || w.cover[i] === Cover.Flood || isWater(w.ground[i])) {
        this.burn[i] = 0;
        continue;
      }
      const x = i % W;
      const y = (i / W) | 0;
      // Spread to the four neighbours.
      for (let d = 0; d < 4; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= w.h) continue;
        const j = ny * W + nx;
        if (this.burn[j]) continue;
        const p = this.flammable(j);
        if (p > 0 && rng.chance(p) && this.fires.length < MAX_FIRES) {
          this.burn[j] = 4 + rng.int(6) + (w.feature[j] === Feature.Tree ? 4 : 0);
          this.fires.push(j);
        }
      }
      // Towns in the flames suffer.
      if (w.road[i] && (k & 3) === 0) {
        const c = civ.cityAt(x + 0.5, y + 0.5, 16);
        if (c >= 0) {
          civ.pop[c] = Math.max(0, civ.pop[c] - 0.25);
          civ.happiness[c] = Math.max(0, civ.happiness[c] - 0.01);
          if (tick - this.lastCityFire[c] > 1200) {
            this.lastCityFire[c] = tick;
            civ.log("disaster", `Fire! ${civ.name(c)} is burning.`, c);
          }
        }
      }
      if (b <= 1) {
        this.burn[i] = 0;
        this.scorch(i, tick);
      } else {
        this.burn[i] = b - 1;
        next.push(i);
      }
    }
    for (let k = startLen; k < this.fires.length; k++) next.push(this.fires[k]);
    if (next.length !== this.fires.length || startLen) this.version++;
    this.fires = next;
    // Creatures and people caught in flames.
    if (this.fires.length) {
      const e = this.ents;
      for (let id = 0; id < e.hi; id++) {
        if (!e.alive[id]) continue;
        const tx = e.x[id] | 0;
        const ty = e.y[id] | 0;
        if (this.burn[ty * W + tx] && rng.chance(0.3)) e.kill(id);
      }
    }
  }

  private scorch(i: number, tick: number) {
    const w = this.world;
    const f = w.feature[i];
    if (f === Feature.Tree || f === Feature.Bush || f === Feature.Reeds || f === Feature.Flowers || f === Feature.Herbs || f === Feature.Cactus) w.feature[i] = Feature.None;
    const g = w.ground[i];
    if (g !== Ground.Ash && g !== Ground.Desert && g !== Ground.Sand && g !== Ground.Snow && g < Ground.Hills) {
      w.ground[i] = Ground.Ash;
      this.scars.push(i);
      this.scarT.push(tick);
    }
    w.markDirty(i);
  }

  /** Ash grows back to what the climate makes of the tile. */
  private regrow(tick: number) {
    const w = this.world;
    let k = 0;
    while (k < this.scars.length && tick - this.scarT[k] > REGROW_TICKS) k++;
    if (!k) return;
    for (let j = 0; j < k; j++) {
      const i = this.scars[j];
      if (w.ground[i] !== Ground.Ash || this.burn[i]) continue;
      w.ground[i] = classify(w.height[i], w.moisture[i], w.temp[i]);
      w.markDirty(i);
    }
    this.scars.splice(0, k);
    this.scarT.splice(0, k);
  }

  // ------------------------------------------------------------------ strikes

  private lightning(x: number, y: number, rng: Rng) {
    this.fx(Fx.Flash, x, y, 14, 1.5);
    this.killNear(x, y, 1.4, 1, rng);
    const i = this.tile(x, y);
    if (i >= 0) this.ignite(i, rng);
    this.igniteArea(x, y, 1.6, rng, 0.35);
    const c = this.civ.cityAt(x, y, 6);
    if (c >= 0) this.civ.pop[c] = Math.max(0, this.civ.pop[c] - 1);
  }

  /** Explosion: a crater, everyone in reach dies, the edges catch fire, towns lose people. */
  private blast(x: number, y: number, r: number, depth: number, rng: Rng, tick: number) {
    const w = this.world;
    this.forDisc(x, y, r, (i, f) => {
      w.height[i] = Math.max(0, w.height[i] - depth * f);
      w.ground[i] = classify(w.height[i], w.moisture[i], w.temp[i]);
      if (!isWater(w.ground[i])) {
        if (f > 0.45) {
          w.ground[i] = Ground.Ash;
          this.scars.push(i);
          this.scarT.push(tick);
        }
      }
      w.feature[i] = f > 0.3 ? Feature.None : w.feature[i];
      w.markDirty(i);
    });
    this.terrainEdited = true;
    this.killNear(x, y, r + 0.8, 1, rng);
    this.igniteArea(x, y, r + 1.5, rng, 0.25);
    this.hurtCities(x, y, r + 3, 0.35, "blast", tick);
  }

  /** Set when forces changed heights (rivers must be re-derived). */
  terrainEdited = false;

  private killNear(x: number, y: number, r: number, chance: number, rng: Rng): number {
    const e = this.ents;
    const r2 = r * r;
    let n = 0;
    for (let id = 0; id < e.hi; id++) {
      if (!e.alive[id]) continue;
      const dx = e.x[id] - x;
      const dy = e.y[id] - y;
      if (dx * dx + dy * dy <= r2 && rng.chance(chance)) {
        e.kill(id);
        n++;
      }
    }
    return n;
  }

  /** Cities within `reach` lose `frac` of their people (scaled by distance). */
  private hurtCities(x: number, y: number, reach: number, frac: number, what: string, tick: number) {
    const civ = this.civ;
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!civ.alive[c]) continue;
      const d = Math.hypot(civ.x[c] - x, civ.y[c] - y);
      const R = reach + civ.radius(c);
      if (d > R) continue;
      const k = frac * (1 - d / (R + 1));
      civ.pop[c] = Math.max(0, civ.pop[c] * (1 - k));
      civ.happiness[c] = Math.max(0, civ.happiness[c] - k * 0.5);
      civ.unrest[c] = Math.min(1, civ.unrest[c] + k * 0.3);
      if (tick - this.lastCityFire[c] > 60) {
        this.lastCityFire[c] = tick;
        const msg: Record<string, string> = {
          blast: `An explosion rocks ${civ.name(c)}.`,
          meteor: `A star fell on ${civ.name(c)}. Many are lost.`,
          quake: `The earth shook ${civ.name(c)}; houses fell.`,
          volcano: `A mountain of fire woke beside ${civ.name(c)}.`,
          tornado: `A whirlwind tore through ${civ.name(c)}.`,
          acid: `Sour rain falls on ${civ.name(c)}.`,
          sinkhole: `The ground opened under ${civ.name(c)}.`,
        };
        civ.log("disaster", msg[what] ?? `Disaster strikes ${civ.name(c)}.`, c);
      }
    }
  }

  private impact(x: number, y: number, r: number, rng: Rng, tick: number) {
    const w = this.world;
    this.forDisc(x, y, r, (i, f) => {
      w.height[i] = Math.max(0, w.height[i] - 0.09 * f);
      w.ground[i] = classify(w.height[i], w.moisture[i], w.temp[i]);
      w.feature[i] = Feature.None;
      if (!isWater(w.ground[i])) {
        if (f > 0.82) w.ground[i] = Ground.Lava;
        else if (f > 0.65) w.ground[i] = Ground.Obsidian;
        else if (f > 0.25) {
          w.ground[i] = Ground.Ash;
          this.scars.push(i);
          this.scarT.push(tick);
        }
      }
      w.markDirty(i);
    });
    this.terrainEdited = true;
    this.killNear(x, y, r + 1, 1, rng);
    this.igniteArea(x, y, r + 3, rng, 0.3);
    this.hurtCities(x, y, r + 4, 0.65, "meteor", tick);
    this.fx(Fx.Explosion, x, y, 50, r + 2);
    this.fx(Fx.Smoke, x, y, 240, r);
  }

  private quake(x: number, y: number, rng: Rng, tick: number) {
    const w = this.world;
    this.fx(Fx.Quake, x, y, 90, 14);
    // A crack runs through the land.
    let a = rng.range(0, Math.PI * 2);
    let cx = x, cy = y;
    for (let s = 0; s < 26; s++) {
      a += rng.range(-0.5, 0.5);
      cx += Math.cos(a);
      cy += Math.sin(a);
      const i = this.tile(cx, cy);
      if (i < 0) break;
      if (isWater(w.ground[i])) continue;
      w.height[i] = Math.max(SEA_LEVEL + 0.004, w.height[i] - 0.02);
      w.feature[i] = rng.chance(0.4) ? Feature.Rock : Feature.None;
      w.ground[i] = w.ground[i] === Ground.Snow ? Ground.Snow : Ground.Hills;
      w.markDirty(i);
    }
    this.terrainEdited = true;
    this.killNear(x, y, 10, 0.25, rng);
    this.hurtCities(x, y, 14, 0.25, "quake", tick);
  }

  private volcano(x: number, y: number, rng: Rng, tick: number) {
    const w = this.world;
    this.forDisc(x, y, 6, (i, f) => {
      w.height[i] = Math.min(1, Math.max(w.height[i], SEA_LEVEL + 0.02) + 0.12 * f * f);
      w.ground[i] = f > 0.75 ? Ground.Lava : f > 0.45 ? Ground.Obsidian : classify(w.height[i], w.moisture[i], w.temp[i]);
      if (f > 0.45) w.feature[i] = f < 0.6 && rng.chance(0.15) ? Feature.Vent : Feature.None;
      w.markDirty(i);
    });
    this.terrainEdited = true;
    this.killNear(x, y, 5, 1, rng);
    this.igniteArea(x, y, 9, rng, 0.2);
    this.hurtCities(x, y, 8, 0.3, "volcano", tick);
    this.fx(Fx.Eruption, x, y, 300, 6);
    this.fx(Fx.Smoke, x, y, 600, 6);
  }

  private sinkhole(x: number, y: number, r: number, rng: Rng) {
    const w = this.world;
    this.forDisc(x, y, r, (i, f) => {
      w.height[i] = Math.min(w.height[i], SEA_LEVEL - 0.03 - 0.05 * f);
      w.ground[i] = classify(w.height[i], w.moisture[i], w.temp[i]);
      w.feature[i] = Feature.None;
      w.road[i] = 0;
      w.markDirty(i);
    });
    this.terrainEdited = true;
    this.killNear(x, y, r, 0.9, rng);
    this.hurtCities(x, y, r + 2, 0.3, "sinkhole", this.civ.tick);
    this.fx(Fx.Smoke, x, y, 90, r);
  }

  private drought(x: number, y: number, r: number) {
    const w = this.world;
    this.forDisc(x, y, r, (i) => {
      if (isWater(w.ground[i]) || w.cover[i] === Cover.Snow) return;
      w.cover[i] = Cover.Dry;
      w.moisture[i] = Math.max(0, w.moisture[i] - 0.15);
      w.markDirty(i);
    });
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.civ.alive[c] || Math.hypot(this.civ.x[c] - x, this.civ.y[c] - y) > r + 6) continue;
      this.civ.res[c * 7] *= 0.5;
      this.civ.log("disaster", `Drought parches the fields of ${this.civ.name(c)}.`, c);
    }
    this.fx(Fx.Gloom, x, y, 120, r);
  }

  private seeds(x: number, y: number, r: number, rng: Rng, flowers = false) {
    const w = this.world;
    this.forDisc(x, y, r, (i) => {
      const g = w.ground[i];
      if (isWater(g) || g === Ground.Lava || g === Ground.Peak || g === Ground.Mountain || w.road[i]) return;
      if (g === Ground.Ash) {
        w.ground[i] = classify(w.height[i], w.moisture[i], w.temp[i]);
        w.markDirty(i);
      }
      if (w.feature[i] === Feature.None && rng.chance(flowers ? 0.35 : 0.22)) {
        w.feature[i] = flowers ? (rng.chance(0.3) ? Feature.Herbs : Feature.Flowers) : g === Ground.Desert ? Feature.Cactus : rng.chance(0.25) ? Feature.Bush : Feature.Tree;
        w.markDirty(i);
      }
      if (w.cover[i] === Cover.Dry) {
        w.cover[i] = Cover.None;
        w.markDirty(i);
      }
    });
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.civ.alive[c] || Math.hypot(this.civ.x[c] - x, this.civ.y[c] - y) > r + 8) continue;
      this.civ.res[c * 7] += flowers ? 10 : 40;
      if (flowers) this.civ.res[c * 7 + 4] += 15;
      this.civ.happiness[c] = Math.min(1, this.civ.happiness[c] + 0.08);
    }
    this.fx(flowers ? Fx.Bloom : Fx.Sparkle, x, y, 90, r);
  }

  private plague(x: number, y: number): boolean {
    const civ = this.civ;
    const c = civ.cityAt(x, y, 18);
    if (c < 0) return false;
    civ.pop[c] = Math.max(0, civ.pop[c] * 0.72);
    civ.happiness[c] = Math.max(0, civ.happiness[c] - 0.25);
    civ.unrest[c] = Math.min(1, civ.unrest[c] + 0.15);
    civ.log("disaster", `A grey cough spreads through ${civ.name(c)}.`, c);
    // Kill some of the townsfolk you can see.
    const e = this.ents;
    let k = 0;
    for (let id = 0; id < e.hi; id++) if (e.alive[id] && e.home[id] === c && e.role[id] === 1 && (k++ & 1) === 0) e.kill(id);
    this.fx(Fx.Plague, civ.x[c], civ.y[c], 240, civ.radius(c) + 2);
    return true;
  }

  /** Lodestone Hand: draw every creature and person within reach toward the point. */
  private magnet(x: number, y: number, r: number) {
    const e = this.ents;
    const r2 = r * r;
    for (let id = 0; id < e.hi; id++) {
      if (!e.alive[id]) continue;
      const dx = x - e.x[id];
      const dy = y - e.y[id];
      const d2 = dx * dx + dy * dy;
      if (d2 > r2 || d2 < 0.25) continue;
      e.x[id] += dx * 0.25;
      e.y[id] += dy * 0.25;
    }
    this.fx(Fx.Sparkle, x, y, 20, r);
  }

  // ------------------------------------------------------------------ step

  step(tick: number, rng: Rng): void {
    if (this.fires.length && tick % FIRE_STEP === 0) this.stepFires(rng, tick);
    if (tick % 60 === 0) this.regrow(tick);
    if (!this.effects.length) return;
    const w = this.world;
    const keep: Effect[] = [];
    for (const f of this.effects) {
      f.age++;
      f.x = Math.min(w.w - 1, Math.max(1, f.x + f.vx));
      f.y = Math.min(w.h - 1, Math.max(1, f.y + f.vy));
      switch (f.k) {
        case Fx.Meteor:
          if (f.age === f.ttl) this.impact(f.x, f.y, f.r, rng, tick);
          break;
        case Fx.Rain:
          if (f.age % 10 === 0) this.rainOn(f.x, f.y, f.r);
          break;
        case Fx.Acid:
          if (f.age % 12 === 0) this.acidOn(f.x, f.y, f.r, rng, tick);
          break;
        case Fx.Blizzard:
          if (f.age % 10 === 0) this.snowOn(f.x, f.y, f.r, rng);
          break;
        case Fx.Tornado:
          this.twist(f, rng, tick);
          break;
        case Fx.Ufo:
          this.hover(f, rng);
          break;
        case Fx.Eruption:
          if (f.age % 20 === 0 && f.age < 240) this.igniteArea(f.x + rng.range(-6, 6), f.y + rng.range(-6, 6), 1.2, rng, 0.6);
          break;
      }
      if (f.age < f.ttl) keep.push(f);
    }
    this.effects = keep;
  }

  private rainOn(x: number, y: number, r: number) {
    const w = this.world;
    this.forDisc(x, y, r, (i) => {
      if (this.burn[i]) this.burn[i] = 0;
      if (w.cover[i] === Cover.Dry) {
        w.cover[i] = Cover.None;
        w.markDirty(i);
      }
      w.moisture[i] = Math.min(1, w.moisture[i] + 0.002);
    });
    for (let c = 0; c < MAX_CITIES; c++) {
      if (this.civ.alive[c] && Math.hypot(this.civ.x[c] - x, this.civ.y[c] - y) < r + 4) this.civ.res[c * 7] += 0.4;
    }
  }

  private snowOn(x: number, y: number, r: number, rng: Rng) {
    const w = this.world;
    this.forDisc(x, y, r, (i) => {
      if (this.burn[i]) this.burn[i] = 0;
      if (isWater(w.ground[i]) || w.ground[i] === Ground.Lava) return;
      if (w.cover[i] !== Cover.Snow && rng.chance(0.3)) {
        w.cover[i] = Cover.Snow;
        w.markDirty(i);
      }
    });
    this.killNear(x, y, r, 0.004, rng);
  }

  private acidOn(x: number, y: number, r: number, rng: Rng, tick: number) {
    const w = this.world;
    this.forDisc(x, y, r, (i) => {
      const f = w.feature[i];
      if ((f === Feature.Tree || f === Feature.Bush || f === Feature.Flowers || f === Feature.Herbs || f === Feature.Reeds) && rng.chance(0.2)) {
        w.feature[i] = Feature.None;
        w.markDirty(i);
      }
      if (!isWater(w.ground[i]) && w.cover[i] !== Cover.Snow && rng.chance(0.1)) {
        w.cover[i] = Cover.Dry;
        w.markDirty(i);
      }
    });
    this.killNear(x, y, r, 0.12, rng);
    if (tick % 120 === 0) this.hurtCities(x, y, r, 0.04, "acid", tick);
  }

  private twist(f: Effect, rng: Rng, tick: number) {
    // Wanders: a slow random turn, bouncing off the map edge.
    const sp = Math.hypot(f.vx, f.vy) || 0.07;
    let a = Math.atan2(f.vy, f.vx) + rng.range(-0.12, 0.12);
    if (f.x < 3 || f.x > this.world.w - 4 || f.y < 3 || f.y > this.world.h - 4) a += Math.PI;
    f.vx = Math.cos(a) * sp;
    f.vy = Math.sin(a) * sp;
    if (f.age % 4) return;
    const w = this.world;
    this.forDisc(f.x, f.y, f.r, (i) => {
      if (w.feature[i] === Feature.Tree || w.feature[i] === Feature.Bush) {
        if (rng.chance(0.35)) {
          w.feature[i] = Feature.None;
          w.markDirty(i);
        }
      }
    });
    // Creatures in reach are flung aside; some do not get up.
    const e = this.ents;
    const r2 = (f.r + 0.6) ** 2;
    for (let id = 0; id < e.hi; id++) {
      if (!e.alive[id]) continue;
      const dx = e.x[id] - f.x;
      const dy = e.y[id] - f.y;
      if (dx * dx + dy * dy > r2) continue;
      if (rng.chance(0.15)) {
        e.kill(id);
        continue;
      }
      const a2 = rng.range(0, Math.PI * 2);
      e.x[id] = Math.min(w.w - 0.5, Math.max(0.5, e.x[id] + Math.cos(a2) * 4));
      e.y[id] = Math.min(w.h - 0.5, Math.max(0.5, e.y[id] + Math.sin(a2) * 4));
    }
    if (f.age % 30 === 0) this.hurtCities(f.x, f.y, 1, 0.03, "tornado", tick);
  }

  private hover(f: Effect, rng: Rng) {
    if (f.age % 50 === 0) {
      const a = rng.range(0, Math.PI * 2);
      f.vx = Math.cos(a) * 0.05;
      f.vy = Math.sin(a) * 0.05;
    }
    if (f.age % 25 !== 0) return;
    // The beam takes one creature or person at a time.
    const e = this.ents;
    let best = -1;
    let bd = f.r * f.r;
    for (let id = 0; id < e.hi; id++) {
      if (!e.alive[id]) continue;
      const d = (e.x[id] - f.x) ** 2 + (e.y[id] - f.y) ** 2;
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    if (best >= 0) {
      e.kill(best);
      this.fx(Fx.Flash, f.x, f.y, 8, 0.8);
    }
  }

  /** Active effects as a flat array for the renderer: kind, x, y, age, ttl, radius. */
  fxList(): Float32Array {
    const out = new Float32Array(this.effects.length * FX_STRIDE);
    let k = 0;
    for (const f of this.effects) {
      out[k++] = f.k;
      out[k++] = f.x;
      out[k++] = f.y;
      out[k++] = f.age;
      out[k++] = f.ttl;
      out[k++] = f.r;
      out[k++] = f.sx ?? 0;
      out[k++] = f.sy ?? 0;
    }
    return out;
  }

  get busy(): boolean {
    return this.effects.length > 0 || this.fires.length > 0;
  }

  // ------------------------------------------------------------------ helpers

  private tile(x: number, y: number): number {
    const w = this.world;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return -1;
    return ty * w.w + tx;
  }

  private forDisc(cx: number, cy: number, r: number, fn: (i: number, falloff: number) => void) {
    const w = this.world;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(w.w - 1, Math.floor(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(w.h - 1, Math.floor(cy + r));
    const r2 = (r + 0.5) * (r + 0.5);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        fn(y * w.w + x, Math.max(0, 1 - Math.sqrt(d2) / (r + 0.5)));
      }
    }
  }

  // ------------------------------------------------------------------ save

  toJSON() {
    return {
      fires: this.fires.slice(),
      burn: this.fires.map((i) => this.burn[i]),
      effects: this.effects.map((f) => ({ ...f })),
      scars: this.scars.slice(),
      scarT: this.scarT.slice(),
    };
  }

  restoreJSON(j: ReturnType<Forces["toJSON"]>): void {
    this.burn.fill(0);
    this.fires = j.fires.slice();
    j.fires.forEach((i, k) => (this.burn[i] = j.burn[k]));
    this.effects = j.effects.map((f) => ({ ...f }));
    this.scars = j.scars.slice();
    this.scarT = j.scarT.slice();
    this.version++;
  }
}
