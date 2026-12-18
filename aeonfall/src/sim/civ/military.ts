/**
 * Navies, air forces and armour. Every city builds up three branches beside its foot soldiers:
 *
 * - navy (harbour towns only): galleys → ships of the line → ironclads → battleships
 * - air force (from the Age of Steam): airships → propeller fighters → jets
 * - armour: siege engines → field cannon → steam tanks → main battle tanks
 *
 * Their look and punch follow the country's military era, which rises with research (a share of
 * each city's people and output, pooled per country). Branch strengths count in every war round
 * and in the rankings; a handful of visible machines per city stand for them on the map: ships
 * patrol the harbour and sail on the enemy's coast, aircraft circle their country and bomb the
 * enemy's streets, war machines patrol and shell besieged towns. Shots and bombs are queued on
 * civ.booms and drawn by the forces layer.
 */
import { PEOPLES, People, extra } from "../../content/peoples";
import { WARMACHINE_SPECIES, WARPLANE_SPECIES, WARSHIP_SPECIES } from "../../content/species";
import { Feature, Ground, isWater } from "../constants";
import { Cover } from "../seasons";
import type { Civ } from "./civ";
import { steer } from "./folk";
import { seaCost } from "./path";
import { MAX_CITIES, Role } from "./types";
import { sideOf, vorskGrowth } from "./war";
import { effects } from "./buildings";
import type { War } from "./war";
import { enemiesOf, nearestOf, strike, strikePoint } from "./battle";
import { isGloam, ringR } from "./gloam";
import { AIR_LEN, AIR_WID, FORT_LEN, FORT_WID, PIER, QUAY, airSlot, isResource, navyUV, fortSlot, landClear, landHeading, landRect, moorSlot, navyFits, navyHeading, navyLocal, runwayEnds } from "./bases";

export { ERA_NAMES, ERA_TECH, UNIT_NAMES } from "../../content/eras";
import { ERA_NAMES, ERA_TECH } from "../../content/eras";
import { releaseWoodcutters } from "./people";

/** How often unit counts are reconciled with branch strength (ticks). */
export const MUSTER_PERIOD = 150;
/** Most war machines alive at once (keeps the render and step cheap). */
export const MAX_FORCES = 360;
/** Visible units per city per branch at most (a great power adds up to GREAT more). */
/**
 * How much bigger militaries grow than the first design (strength and units on view): soldiers,
 * navies, air forces and armour all field twice the strength.
 */
export const MIL_SCALE = 2;
/**
 * Units on view per town grow with strength without any limit; past SOFT_UNITS of a kind each
 * new unit takes more strength (a square-root curve), so a vast military stays smooth on screen.
 */
export const SOFT_UNITS = 12;

/** Units on view for `n` units' worth of strength: n up to SOFT_UNITS, then slower, never capped. */
export function onView(n: number, soft = SOFT_UNITS): number {
  if (n <= soft) return Math.max(0, Math.round(n));
  return Math.round(soft + 3 * Math.sqrt(n - soft));
}

/**
 * How far a town's leader lets its military grow: a warlike ruler arms to the teeth (up to about
 * 2.6×), a peaceful one keeps a small guard (about 0.3×). The nation's military policy and its
 * great-power standing add to it. There is no other limit.
 */
export function leaderDrive(civ: Civ, c: number): number {
  const a = civ.leaderArch(c)?.aggression ?? 0.5;
  const pol = civ.politics.polityOf(c);
  const m = pol ? pol.policy.military : 0.5;
  return (0.5 + 1.5 * a) * (0.6 + 0.8 * m);
}
/** Stands on a base; units beyond them live at sea or in the air. */
const STANDS = { ship: 4, plane: 4, tank: 3 };
/** Strength one visible unit stands for. */
const PER = { ship: 2.5, plane: 2, tank: 2.5 };

/**
 * Which era's model a town's machines are (k: 0 warship, 1 warplane, 2 war machine). The Vorsk
 * build the Red Air, their jet, from the start: no balloons or airships for the north.
 */
export function modelEra(civ: Civ, c: number, k: number): number {
  return k === 1 && civ.ruler[c] === People.Vorsk ? 3 : civ.era[c];
}

/** Punch of a branch at an era. */
export const eraMul = (era: number) => 1 + 0.35 * era;

/** Booms: kind (0 shell, 1 bomb), source x, y, target x, y. */
export const BOOM_STRIDE = 5;

export function isForce(sp: number): boolean {
  return sp === WARSHIP_SPECIES || sp === WARPLANE_SPECIES || sp === WARMACHINE_SPECIES;
}

/** Research and branch growth, once per city period. */
export function growForces(civ: Civ, c: number, atWar: boolean): void {
  const P = PEOPLES[civ.ruler[c]];
  const pop = civ.pop[c];
  const era = civ.era[c];
  const em = eraMul(era);
  civ.tech[c] += pop * 0.01 * (1 + civ.tier[c] * 0.15) * (0.6 + 0.2 * (P.skills.smithing + P.skills.magic)) * extra(P, "research") * (1 + effects(civ, c).research);
  const war = P.skills.warfare;
  const g = 1 + 2.5 * civ.power[c];
  const navyT = openSea(civ, c) ? pop * 0.05 * (0.5 + 0.5 * P.skills.sailing) * em * g : 0;
  // Air-minded peoples (the Vorsk) fly airships even before steam, and field twice the planes.
  const air = extra(P, "air") * (civ.ruler[c] === People.Vorsk ? vorskGrowth(civ.tier[c]) : 1);
  const airT = (era >= 1 ? pop * 0.022 * era * (0.7 + 0.3 * war) : era === 0 && civ.tier[c] >= (air > 1 ? 2 : 4) ? pop * 0.008 * air : 0) * g * air;
  const armorT = pop * 0.03 * (0.5 + 0.5 * era) * war;
  const k = atWar ? 0.015 : 0.03;
  const d = MIL_SCALE * leaderDrive(civ, c);
  civ.navy[c] += (navyT * d - civ.navy[c]) * k;
  civ.air[c] += (airT * d - civ.air[c]) * k;
  civ.armor[c] += (armorT * d - civ.armor[c]) * k;
}

/** Era of every city from its country's pooled research; logs advances. Called from rank(). */
export function updateEras(civ: Civ, countries: { name: string; cities: number[] }[]): void {
  for (const row of countries) {
    let t = 0;
    for (const c of row.cities) t += civ.tech[c];
    let era = 0;
    while (era < 3 && t >= ERA_TECH[era + 1]) era++;
    let was = 0;
    for (const c of row.cities) was = Math.max(was, civ.era[c]);
    for (const c of row.cities) civ.era[c] = Math.max(era, civ.era[c]);
    if (era > was) {
      const c = row.cities[0];
      const what = [
        "",
        "steam hammers ring in its yards: ships of the line, field cannon and its first airships",
        "engines roar over its fields: ironclads, steam tanks and propeller fighters",
        "its jets break the sound barrier over the capital; battleships and battle tanks follow",
      ][era];
      civ.log("era", `${row.name} enters the ${ERA_NAMES[era]}: ${what}.`, c);
    }
  }
}

/** Water tiles a harbour must reach for a navy (an oasis pond or a small lake will not do). */
const OPEN_SEA = 500;

/** Whether city c's harbour opens onto real sea. */
export function openSea(civ: Civ, c: number): boolean {
  return civ.harbor[c] >= 0 && openSeaAt(civ, civ.harbor[c]);
}

/** Whether a water tile belongs to real sea (cached per tile; not saved, rebuilt the same way). */
export function openSeaAt(civ: Civ, start: number): boolean {
  let ok = civ.seaOk.get(start);
  if (ok !== undefined) return ok;
  const { world } = civ;
  const seen = new Set<number>([start]);
  const queue = [start];
  for (let q = 0; q < queue.length && seen.size < OPEN_SEA; q++) {
    const t = queue[q];
    const x = t % world.w;
    const y = (t / world.w) | 0;
    for (const n of [x > 0 ? t - 1 : -1, x < world.w - 1 ? t + 1 : -1, y > 0 ? t - world.w : -1, y < world.h - 1 ? t + world.w : -1]) {
      if (n < 0 || seen.has(n) || !isWater(world.ground[n])) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  ok = seen.size >= OPEN_SEA;
  civ.seaOk.set(start, ok);
  if (civ.seaOk.size > 256) civ.seaOk.clear();
  return ok;
}

/** Extra attack strength of a's machines against city b. */
export function forceAttack(civ: Civ, a: number, b: number): number {
  const em = eraMul(civ.era[a]);
  const sea = openSea(civ, a) && civ.harbor[b] >= 0 ? civ.navy[a] * 1.3 : civ.navy[a] * 0.2;
  return (civ.armor[a] * 1.5 + civ.air[a] * 1.8 + sea) * em;
}

/** Extra defence of city b's machines. */
export function forceDefense(civ: Civ, b: number): number {
  return (civ.armor[b] * 1.2 + civ.air[b] * 1.5 + civ.navy[b] * 0.8) * eraMul(civ.era[b]);
}

/** Total military of a city for the rankings (soldiers plus machines). */
export function militaryOf(civ: Civ, c: number): number {
  return civ.army[c] + forceDefense(civ, c) * 1.1;
}

/** Spread a war round's loss over soldiers and machines by their share of the strength. */
export function takeLosses(civ: Civ, c: number, loss: number): void {
  const em = eraMul(civ.era[c]);
  const parts = [civ.army[c], civ.armor[c] * 1.3 * em, civ.air[c] * 1.6 * em, civ.navy[c] * em];
  const total = parts[0] + parts[1] + parts[2] + parts[3];
  if (total <= 0) return;
  const keep = Math.max(0, 1 - loss / total);
  civ.army[c] *= keep;
  civ.armor[c] *= keep;
  civ.air[c] *= keep;
  civ.navy[c] *= keep;
}

// ---------------------------------------------------------------- bases

/** Unit states (ents.state). Altitude of aircraft lives in ents.kills (0 ground … 3 cruising). */
export const enum St {
  Patrol = 0,
  Sortie = 1,
  /** On the way back to its base (taxiing to its stand, driving to the motor pool, to the mooring). */
  Home = 2,
  /** Parked at its base: on the apron, in the motor pool, moored at the pier. */
  Parked = 3,
  Taxi = 4,
  Takeoff = 5,
  Approach = 6,
  Landing = 7,
}

/** Footprints of every base already built (tiles), to keep new ones (and new towns) clear of them. */
export function baseRects(civ: Civ): [number, number, number, number][] {
  const W = civ.world.w;
  const out: [number, number, number, number][] = [];
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c]) continue;
    if (civ.airBase[c] >= 0) out.push(landRect(civ.airBase[c] % W, Math.floor(civ.airBase[c] / W), civ.baseDir[c] & 1, AIR_LEN, AIR_WID));
    if (civ.armyBase[c] >= 0) out.push(landRect(civ.armyBase[c] % W, Math.floor(civ.armyBase[c] / W), 0, FORT_LEN, FORT_WID));
    if (civ.navyBase[c] >= 0) {
      const x = civ.navyBase[c] % W;
      const y = Math.floor(civ.navyBase[c] / W);
      out.push([x - PIER - 4, y - PIER - 4, x + PIER + 4, y + PIER + 4]);
    }
  }
  return out;
}

/** A land site for a base of len × wid tiles in a ring around city c; returns [anchor, dir] or null. */
function landSite(civ: Civ, c: number, len: number, wid: number, dirs: number[], radii: number[]): [number, number] | null {
  const { world } = civ;
  const taken = baseRects(civ);
  for (const r of radii) {
    for (let k = 0; k < 48; k++) {
      const a = ((k * 11 + c * 5) % 48) * (Math.PI / 24);
      for (const dir of dirs) {
        const w = dir ? wid : len;
        const h = dir ? len : wid;
        const ax = Math.round(civ.x[c] + Math.cos(a) * r - w / 2);
        const ay = Math.round(civ.y[c] + Math.sin(a) * r - h / 2);
        const [x0, y0, x1, y1] = landRect(ax, ay, dir, len, wid);
        if (!landClear(world, x0, y0, x1, y1)) continue;
        // Out of every town, even fully grown, and clear of other bases.
        let ok = true;
        for (let o = 0; o < MAX_CITIES && ok; o++) {
          if (!civ.alive[o]) continue;
          const nx = Math.max(x0, Math.min(x1, civ.x[o]));
          const ny = Math.max(y0, Math.min(y1, civ.y[o]));
          if (Math.hypot(nx - civ.x[o], ny - civ.y[o]) < townReach(civ, o)) ok = false;
        }
        for (const t of taken) if (ok && x0 < t[2] + 1 && x1 > t[0] - 1 && y0 < t[3] + 1 && y1 > t[1] - 1) ok = false;
        if (ok) return [ay * world.w + ax, dir];
      }
    }
  }
  return null;
}

/**
 * Tiles from a town's centre that its buildings may cover once fully grown (the largest plan is
 * 14 tiles across its half-width); the Outer Rim's curtain wall and castaway camps reach further.
 */
function townReach(civ: Civ, o: number): number {
  return isGloam(civ, o) ? ringR(5) + 5 : 18;
}

/** A coastal site for a naval base near city c, facing open sea. */
function navySite(civ: Civ, c: number): [number, number] | null {
  const { world } = civ;
  const taken = baseRects(civ);
  for (let r = 15; r <= 30; r += 1.5) {
    for (let k = 0; k < 48; k++) {
      const a = ((k * 13 + c * 7) % 48) * (Math.PI / 24);
      const ax = Math.floor(civ.x[c] + Math.cos(a) * r);
      const ay = Math.floor(civ.y[c] + Math.sin(a) * r);
      if (ax < 3 || ay < 3 || ax >= world.w - 3 || ay >= world.h - 3 || isWater(world.ground[ay * world.w + ax])) continue;
      for (let dir = 0; dir < 4; dir++) {
        if (!navyFits(world, ax, ay, dir)) continue;
        const [px, py] = navyLocal(ax, ay, dir, PIER, 0);
        if (!openSeaAt(civ, Math.floor(py) * world.w + Math.floor(px))) continue;
        let ok = true;
        // The quay's centre sits QUAY/2 tiles inland of the anchor; keep it out of every town.
        const [qx, qy] = navyLocal(ax, ay, dir, -QUAY / 2, 0);
        for (let o = 0; o < MAX_CITIES && ok; o++) if (civ.alive[o] && Math.hypot(qx - civ.x[o], qy - civ.y[o]) < townReach(civ, o) + 2) ok = false;
        for (const t of taken) if (ok && ax > t[0] && ax < t[2] && ay > t[1] && ay < t[3]) ok = false;
        if (ok) return [ay * world.w + ax, dir];
      }
    }
  }
  return null;
}

/** Clear trees, shrubs and reeds from a base's ground so it reads as built land (resource nodes stay). */
function clearGround(civ: Civ, x0: number, y0: number, x1: number, y1: number): void {
  const { world } = civ;
  for (let y = Math.max(0, y0); y < Math.min(world.h, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(world.w, x1); x++) {
      const i = y * world.w + x;
      if (world.feature[i] !== Feature.None && !isResource(world.feature[i]) && !isWater(world.ground[i])) {
        world.feature[i] = Feature.None;
        world.markDirty(i);
      }
    }
  }
  releaseWoodcutters(civ, x0, y0, x1, y1);
}

/** Build the bases city c needs for the units it fields (a few tries a minute, cheap). */
function buildBases(civ: Civ, c: number): void {
  const W = civ.world.w;
  if (wanted(civ, c, 1) > 0 && civ.airBase[c] < 0) {
    const s = landSite(civ, c, AIR_LEN, AIR_WID, [0, 1], [18, 21, 24, 27, 30, 33, 36]);
    if (s) {
      civ.airBase[c] = s[0];
      civ.baseDir[c] = (civ.baseDir[c] & ~1) | s[1];
      const [x0, y0, x1, y1] = landRect(s[0] % W, Math.floor(s[0] / W), s[1], AIR_LEN, AIR_WID);
      clearGround(civ, x0, y0, x1, y1);
      civ.log("base", `${civ.name(c)} lays down an airfield.`, c);
    }
  }
  if (wanted(civ, c, 2) > 0 && civ.armyBase[c] < 0) {
    const s = landSite(civ, c, FORT_LEN, FORT_WID, [0], [17, 20, 23, 26, 29, 32]);
    if (s) {
      civ.armyBase[c] = s[0];
      const [x0, y0, x1, y1] = landRect(s[0] % W, Math.floor(s[0] / W), 0, FORT_LEN, FORT_WID);
      clearGround(civ, x0, y0, x1, y1);
      civ.log("base", `${civ.name(c)} raises an army fort.`, c);
    }
  }
  if (wanted(civ, c, 0) > 0 && civ.navyBase[c] < 0) {
    const s = navySite(civ, c);
    if (s) {
      civ.navyBase[c] = s[0];
      civ.baseDir[c] = (civ.baseDir[c] & 1) | (s[1] << 1);
      const ax = s[0] % W;
      const ay = Math.floor(s[0] / W);
      clearGround(civ, ax - QUAY - 1, ay - QUAY - 1, ax + QUAY + 2, ay + QUAY + 2);
      civ.log("base", `${civ.name(c)} builds a naval base.`, c);
    }
  }
  // Keep the bases built: trees and brush never take root on a runway, parade ground or quay.
  if (civ.airBase[c] >= 0) {
    const [x0, y0, x1, y1] = landRect(civ.airBase[c] % W, Math.floor(civ.airBase[c] / W), civ.baseDir[c] & 1, AIR_LEN, AIR_WID);
    clearGround(civ, x0, y0, x1, y1);
  }
  if (civ.armyBase[c] >= 0) {
    const [x0, y0, x1, y1] = landRect(civ.armyBase[c] % W, Math.floor(civ.armyBase[c] / W), 0, FORT_LEN, FORT_WID);
    clearGround(civ, x0, y0, x1, y1);
  }
}

/** Where unit i (kind k, slot s) of city c parks, and which way it faces; null without a base. */
function standOf(civ: Civ, c: number, k: number, s: number): [number, number, number] | null {
  if (s >= [STANDS.ship, STANDS.plane, STANDS.tank][k]) return null;
  const W = civ.world.w;
  if (k === 1 && civ.airBase[c] >= 0) {
    const d = civ.baseDir[c] & 1;
    const [x, y] = airSlot(civ.airBase[c] % W, Math.floor(civ.airBase[c] / W), d, s);
    return [x, y, landHeading(d)];
  }
  if (k === 2 && civ.armyBase[c] >= 0) {
    const [x, y] = fortSlot(civ.armyBase[c] % W, Math.floor(civ.armyBase[c] / W), s);
    return [x, y, 0];
  }
  if (k === 0 && civ.navyBase[c] >= 0) {
    const d = (civ.baseDir[c] >> 1) & 3;
    const [x, y] = moorSlot(civ.navyBase[c] % W, Math.floor(civ.navyBase[c] / W), d, s);
    return [x, y, navyHeading(d)];
  }
  return null;
}

// ---------------------------------------------------------------- visible units

function boom(civ: Civ, kind: 0 | 1, sx: number, sy: number, x: number, y: number): void {
  if (civ.booms.length > BOOM_STRIDE * 64) return;
  civ.booms.push(kind, sx, sy, x, y);
}

function waterAt(civ: Civ, x: number, y: number): boolean {
  const { world } = civ;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 1 || ty < 1 || tx >= world.w - 1 || ty >= world.h - 1) return false;
  const i = ty * world.w + tx;
  return isWater(world.ground[i]) && world.cover[i] !== Cover.Ice;
}

/** Reconcile visible units with branch strength and build bases, every MUSTER_PERIOD ticks. */
export function muster(civ: Civ): void {
  const { ents } = civ;
  for (let c = 0; c < MAX_CITIES; c++) if (civ.alive[c] && (Math.floor(civ.tick / MUSTER_PERIOD) + c) % 4 === 0) buildBases(civ, c);
  const have = new Int16Array(MAX_CITIES * 3);
  let total = 0;
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Force) continue;
    const c = ents.home[i];
    if (c < 0 || !civ.alive[c]) {
      boom(civ, 1, ents.x[i], ents.y[i], ents.x[i], ents.y[i]);
      ents.kill(i);
      continue;
    }
    const k = ents.species[i] - WARSHIP_SPECIES;
    const want = wanted(civ, c, k);
    // Peace keeps one spare so a strength hovering at a boundary does not blink a ship in and out.
    const war = civ.atWar(c);
    if (have[c * 3 + k] >= want + (war ? 0 : 1)) {
      // Lost in battle (or decommissioned in peace): wrecks only go up in smoke during a war.
      if (war) boom(civ, 1, ents.x[i], ents.y[i], ents.x[i], ents.y[i]);
      ents.kill(i);
      continue;
    }
    ents.born[i] = have[c * 3 + k]; // its stand at the base
    have[c * 3 + k]++;
    total++;
    ents.carry[i] = modelEra(civ, c, k); // refits to the newest model
  }
  for (let c = 0; c < MAX_CITIES && total < MAX_FORCES; c++) {
    if (!civ.alive[c]) continue;
    for (let k = 0; k < 3; k++) {
      const n = have[c * 3 + k];
      if (n >= wanted(civ, c, k)) continue;
      const sp = WARSHIP_SPECIES + k;
      // New machines roll out of their base; until it is built, the strength stays on paper.
      const own = standOf(civ, c, k, n);
      // A great power's extra machines roll out of the same base and live at sea or in the air.
      const stand = own ?? standOf(civ, c, k, 0);
      if (!stand) continue;
      const at = { x: stand[0], y: stand[1] };
      const id = ents.spawn(sp, at.x, at.y);
      if (id < 0) return;
      ents.role[id] = Role.Force;
      ents.home[id] = c;
      ents.carry[id] = modelEra(civ, c, k);
      ents.energy[id] = 0;
      ents.state[id] = own ? St.Parked : St.Patrol;
      ents.timer[id] = 60 + ((id * 97) % 400);
      ents.kills[id] = own || k !== 1 ? 0 : 3;
      ents.job[id] = 4;
      ents.foe[id] = -1;
      ents.hp[id] = 0;
      ents.born[id] = n;
      const h = stand ? stand[2] : 0;
      ents.vx[id] = Math.fround(Math.cos(h));
      ents.vy[id] = Math.fround(Math.sin(h));
      civ.navOn[id] = 0;
      total++;
    }
  }
}

export function wanted(civ: Civ, c: number, k: number): number {
  // No limit: the strength decides (onView keeps a vast force smooth on screen).
  if (k === 0) return openSea(civ, c) ? onView(civ.navy[c] / PER.ship) : 0;
  if (k === 1) return onView(civ.air[c] / PER.plane);
  return onView(civ.armor[c] / PER.tank);
}

/** Where each city's planes and guns aim in its war this tick, and for which war and side. */
interface Aim {
  x: number;
  y: number;
  w: War;
  side: 1 | 2;
}
let aims: (Aim | null)[] = [];

/** A bomb or shell lands at (x, y): it may kill enemy soldiers there (sim/civ/battle.ts). */
function hit(civ: Civ, c: number, x: number, y: number, r: number, p: number): void {
  const a = aims[c];
  if (a) strike(civ, a.w, a.side, x, y, r, p, 1);
}

/** Move every unit one tick. */
export function stepForces(civ: Civ): void {
  const { ents } = civ;
  // Who each city fights: attackers go for the defender; defenders' ships and planes strike back.
  const foe = new Int16Array(MAX_CITIES).fill(-1);
  const marching = new Uint8Array(MAX_CITIES);
  // Whole nations: every town of the attackers strikes the front town; every town of the
  // defenders strikes back at the attackers' staging town. All armour rolls out.
  aims = new Array(MAX_CITIES).fill(null);
  for (const w of civ.wars) {
    if (!civ.alive[w.a] || !civ.alive[w.b]) continue;
    // Planes and guns go for the enemy soldiers nearest the front, else the enemy town.
    const pt = [strikePoint(civ, w, 1), strikePoint(civ, w, 2)];
    for (let c = 0; c < MAX_CITIES; c++) {
      const s = sideOf(civ, w, c);
      if (!s) continue;
      foe[c] = s === 1 ? w.b : w.a;
      marching[c] = 1;
      aims[c] = { x: pt[s - 1].x, y: pt[s - 1].y, w, side: s };
    }
  }
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Force) continue;
    const c = ents.home[i];
    if (c < 0 || !civ.alive[c]) continue; // muster removes it
    if (ents.energy[i] > 0) ents.energy[i] = Math.max(0, ents.energy[i] - 1);
    const sp = ents.species[i];
    if (sp === WARPLANE_SPECIES) stepPlane(civ, i, c, foe[c]);
    else if (sp === WARSHIP_SPECIES) stepShip(civ, i, c, foe[c]);
    else stepTank(civ, i, c, marching[c] ? foe[c] : -1);
  }
  if (civ.tick % 2 === 0) separate(civ);
}

/** Drive on the ground (or the water) straight toward (tx, ty); returns the distance left. */
function drive(civ: Civ, i: number, tx: number, ty: number, speed: number): number {
  const { ents } = civ;
  const dx = tx - ents.x[i];
  const dy = ty - ents.y[i];
  const d = Math.hypot(dx, dy);
  if (d < 1e-4) return 0;
  const s = Math.min(speed, d);
  ents.x[i] = Math.fround(ents.x[i] + (dx / d) * s);
  ents.y[i] = Math.fround(ents.y[i] + (dy / d) * s);
  ents.vx[i] = Math.fround(dx / d);
  ents.vy[i] = Math.fround(dy / d);
  return d - s;
}

/** Settle on a stand: exactly on the spot, facing the base's way. */
function park(civ: Civ, i: number, stand: [number, number, number], rest: number): void {
  const { ents } = civ;
  ents.x[i] = Math.fround(stand[0]);
  ents.y[i] = Math.fround(stand[1]);
  ents.vx[i] = Math.fround(Math.cos(stand[2]));
  ents.vy[i] = Math.fround(Math.sin(stand[2]));
  ents.state[i] = St.Parked;
  ents.timer[i] = rest;
}

function stepPlane(civ: Civ, i: number, c: number, e: number): void {
  const { ents } = civ;
  const era = ents.carry[i];
  const speed = era <= 1 ? 0.07 : 0.13 + 0.05 * era;
  const turn = era <= 1 ? 0.03 : 0.06;
  const ammo = era >= 3 ? 6 : 4;
  const stand = standOf(civ, c, 1, ents.born[i]);
  const W = civ.world.w;
  const ab = civ.airBase[c];
  const st = ents.state[i];
  if (stand && ab >= 0) {
    const d = civ.baseDir[c] & 1;
    const [r0, r1] = runwayEnds(ab % W, Math.floor(ab / W), d);
    const ux = r1[0] - r0[0];
    const uy = r1[1] - r0[1];
    const len = Math.hypot(ux, uy);
    const ax = ux / len;
    const ay = uy / len;
    switch (st) {
      case St.Parked:
        ents.kills[i] = 0;
        if (--ents.timer[i] <= 0 || (e >= 0 && ents.job[i] > 0)) ents.state[i] = St.Taxi;
        return;
      case St.Taxi:
        ents.kills[i] = 0;
        if (drive(civ, i, r0[0], r0[1], 0.035) < 0.05) {
          ents.state[i] = St.Takeoff;
          ents.vx[i] = Math.fround(ax);
          ents.vy[i] = Math.fround(ay);
        }
        return;
      case St.Takeoff: {
        // Rolling down the runway, faster and faster, then up.
        const p = ((ents.x[i] - r0[0]) * ax + (ents.y[i] - r0[1]) * ay) / len;
        drive(civ, i, r0[0] + ax * (len + 6), r0[1] + ay * (len + 6), 0.03 + Math.max(0, p) * speed * 1.2);
        ents.kills[i] = p < 0.55 ? 0 : p < 0.75 ? 1 : p < 0.95 ? 2 : 3;
        if (p >= 1.15) {
          ents.kills[i] = 3;
          ents.state[i] = St.Patrol;
          ents.timer[i] = 0;
        }
        return;
      }
      case St.Approach: {
        // Line up behind the runway's threshold.
        ents.kills[i] = 3;
        const fx = r0[0] - ax * 9;
        const fy = r0[1] - ay * 9;
        const dd = fly(civ, i, fx, fy, speed * 0.8, turn * 1.4);
        if (dd < 1.6) {
          ents.state[i] = St.Landing;
          ents.vx[i] = Math.fround(ax);
          ents.vy[i] = Math.fround(ay);
        }
        return;
      }
      case St.Landing: {
        const p = (ents.x[i] - r0[0]) * ax + (ents.y[i] - r0[1]) * ay;
        ents.kills[i] = p < -5 ? 2 : p < -0.5 ? 1 : 0;
        // Glide down the centreline, touch down, brake to the end of the runway.
        const left = len - 2 - p;
        const v = p < 0 ? speed * 0.6 : Math.max(0.035, speed * 0.6 * Math.min(1, left / len));
        const px = r0[0] + ax * p;
        const py = r0[1] + ay * p;
        ents.x[i] = Math.fround(px + ax * v);
        ents.y[i] = Math.fround(py + ay * v);
        ents.vx[i] = Math.fround(ax);
        ents.vy[i] = Math.fround(ay);
        if (left <= 0) {
          ents.state[i] = St.Home;
          ents.job[i] = ammo; // rearmed and refuelled on the apron
        }
        return;
      }
      case St.Home:
        ents.kills[i] = 0;
        if (drive(civ, i, stand[0], stand[1], 0.035) < 0.05) park(civ, i, stand, 500 + ((i * 131 + civ.tick) % 900));
        return;
    }
  }
  ents.kills[i] = 3;
  if (e >= 0 && ents.job[i] > 0) {
    // Bombing run: circle over the enemy's soldiers (or town), dropping a bomb every so often.
    const tx = aims[c]?.x ?? civ.x[e];
    const ty = aims[c]?.y ?? civ.y[e];
    const a = (civ.tick * 0.03 + i) % (Math.PI * 2);
    const d = fly(civ, i, tx + Math.cos(a) * 3, ty + Math.sin(a) * 3, speed, turn);
    ents.state[i] = St.Sortie;
    if (d < 5 && (civ.tick + i) % 24 === 0) {
      const bx = tx + civ.rng.range(-1.5, 1.5);
      const by = ty + civ.rng.range(-1.5, 1.5);
      boom(civ, 1, ents.x[i], ents.y[i], bx, by);
      hit(civ, c, bx, by, 1.8, 0.3);
      ents.energy[i] = 4;
      ents.job[i]--;
      if (!ents.job[i] && stand) {
        ents.state[i] = St.Approach;
      }
    }
    return;
  }
  // Patrol: a wide loop over home, then back to the airfield.
  ents.state[i] = St.Patrol;
  const r = 9 + (i % 3) * 3;
  const a = (civ.tick * (0.004 + 0.002 * era) + i * 1.7) % (Math.PI * 2);
  const d = fly(civ, i, civ.x[c] + Math.cos(a) * r, civ.y[c] + Math.sin(a) * r * 0.8, speed, turn);
  if (stand) {
    if (++ents.timer[i] > 700 + (i % 5) * 160 || (e >= 0 && ents.job[i] === 0)) ents.state[i] = St.Approach;
  } else if (d < r + 3 && ents.job[i] < ammo && Math.hypot(ents.x[i] - civ.x[c], ents.y[i] - civ.y[c]) < r + 2) {
    ents.job[i] = ammo;
  }
}

/** Machines of one kind ease apart so a fleet or column never piles onto one spot. */
function separate(civ: Civ): void {
  const { ents } = civ;
  const list: number[] = [];
  for (let i = 0; i < ents.hi; i++) if (ents.alive[i] && ents.role[i] === Role.Force && ents.species[i] !== WARPLANE_SPECIES && ents.state[i] !== St.Parked) list.push(i);
  for (let p = 0; p < list.length; p++) {
    const i = list[p];
    const ship = ents.species[i] === WARSHIP_SPECIES;
    const R = ship ? 2.4 : 1.8;
    for (let q = p + 1; q < list.length; q++) {
      const j = list[q];
      if (ents.species[j] !== ents.species[i]) continue;
      let dx = ents.x[j] - ents.x[i];
      let dy = ents.y[j] - ents.y[i];
      const d = Math.hypot(dx, dy);
      if (d >= R) continue;
      if (d < 1e-4) {
        // Exactly stacked: split along a direction fixed by the pair.
        const a = ((i * 7 + j * 13) % 16) * (Math.PI / 8);
        dx = Math.cos(a);
        dy = Math.sin(a);
      } else {
        dx /= d;
        dy /= d;
      }
      const push = Math.min(0.06, (R - d) * 0.1);
      nudge(civ, i, -dx * push, -dy * push, ship);
      nudge(civ, j, dx * push, dy * push, ship);
    }
  }
}

function nudge(civ: Civ, i: number, dx: number, dy: number, ship: boolean): void {
  const { ents } = civ;
  // Under way: eased aside, never shoved back against its own heading (that made ships and
  // tanks judder back and forth when two closed on the same spot).
  if (ents.state[i] !== St.Parked) {
    const hx = ents.vx[i];
    const hy = ents.vy[i];
    const h = Math.hypot(hx, hy);
    if (h > 0.3) {
      const along = (dx * hx + dy * hy) / h;
      if (along < 0) {
        dx -= (along * hx) / h;
        dy -= (along * hy) / h;
      }
      dx *= 0.5;
      dy *= 0.5;
    }
  }
  const nx = ents.x[i] + dx;
  const ny = ents.y[i] + dy;
  const ok = ship ? waterAt(civ, nx, ny) : civ.passable(ents.home[i] >= 0 ? ents.home[i] : 0, nx, ny);
  if (!ok) return;
  ents.x[i] = Math.fround(nx);
  ents.y[i] = Math.fround(ny);
}

/** Move straight toward (tx, ty), turning at most `turn` radians a tick (aircraft bank). */
function fly(civ: Civ, i: number, tx: number, ty: number, speed: number, turn: number): number {
  const { ents } = civ;
  const dx = tx - ents.x[i];
  const dy = ty - ents.y[i];
  const d = Math.hypot(dx, dy);
  let h = Math.atan2(ents.vy[i], ents.vx[i]);
  let want = Math.atan2(dy, dx) - h;
  while (want > Math.PI) want -= Math.PI * 2;
  while (want < -Math.PI) want += Math.PI * 2;
  h += Math.max(-turn, Math.min(turn, want));
  const { w, h: H } = civ.world;
  ents.vx[i] = Math.fround(Math.cos(h));
  ents.vy[i] = Math.fround(Math.sin(h));
  ents.x[i] = Math.fround(Math.max(1, Math.min(w - 1, ents.x[i] + ents.vx[i] * speed)));
  ents.y[i] = Math.fround(Math.max(1, Math.min(H - 1, ents.y[i] + ents.vy[i] * speed)));
  return d;
}

/** Sea lane from c's harbour to e's (tile indices), cached per pair; empty if there is none. */
function lane(civ: Civ, c: number, e: number): readonly number[] {
  const key = c * MAX_CITIES + e;
  let p = civ.lanes.get(key);
  if (!p) {
    const found = civ.harbor[c] >= 0 && civ.harbor[e] >= 0 ? civ.pathfinder.find(civ.harbor[c], civ.harbor[e], (t) => seaCost(civ.world, t), 1.8, 12000) : null;
    p = found ? Array.from(found) : [];
    civ.lanes.set(key, p);
    if (civ.lanes.size > 128) civ.lanes.delete(civ.lanes.keys().next().value!);
  }
  return p;
}

/** One step for a ship toward (tx, ty), sliding along the shore when the way is blocked. */
function sail(civ: Civ, i: number, tx: number, ty: number, speed: number): boolean {
  const { ents } = civ;
  const dx = tx - ents.x[i];
  const dy = ty - ents.y[i];
  const d = Math.hypot(dx, dy);
  if (d < 0.05) return true;
  const base = Math.atan2(dy, dx);
  const step = Math.min(speed, d);
  for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
    const a = base + off;
    const nx = ents.x[i] + Math.cos(a) * step;
    const ny = ents.y[i] + Math.sin(a) * step;
    if (!waterAt(civ, nx, ny)) continue;
    // Turn the hull gradually so the bow does not snap around.
    ents.vx[i] = Math.fround(ents.vx[i] * 0.8 + Math.cos(a) * 0.2);
    ents.vy[i] = Math.fround(ents.vy[i] * 0.8 + Math.sin(a) * 0.2);
    ents.x[i] = Math.fround(nx);
    ents.y[i] = Math.fround(ny);
    return true;
  }
  return false;
}

/** Follow a sea lane forward (to the enemy) or back (home). Returns true at the far end. */
function followLane(civ: Civ, i: number, p: readonly number[], speed: number, fwd: boolean): boolean {
  const { ents, world } = civ;
  // ents.timer: the lane index reached so far (forward); the ship always works from its nearest point.
  let k = Math.min(ents.timer[i], p.length - 1);
  const at = (q: number) => [(p[q] % world.w) + 0.5, Math.floor(p[q] / world.w) + 0.5];
  let [tx, ty] = at(k);
  if (Math.hypot(tx - ents.x[i], ty - ents.y[i]) < 0.8) {
    if (fwd ? k >= p.length - 1 : k <= 0) return true;
    k += fwd ? 1 : -1;
    ents.timer[i] = k;
    [tx, ty] = at(k);
  }
  if (!sail(civ, i, tx, ty, speed)) {
    // Ice or a new island on the lane: jump to the nearest lane point that is open water.
    let best = k;
    let bd = 1e9;
    for (let q = 0; q < p.length; q += 2) {
      const [x, y] = at(q);
      const d = Math.hypot(x - ents.x[i], y - ents.y[i]);
      if (d < bd && d > 0.5) {
        bd = d;
        best = q;
      }
    }
    ents.timer[i] = best;
  }
  return false;
}

function stepShip(civ: Civ, i: number, c: number, e: number): void {
  const { ents } = civ;
  const era = ents.carry[i];
  const speed = 0.04 + 0.012 * era;
  if (!waterAt(civ, ents.x[i], ents.y[i])) {
    // Beached by a flood's end or a frozen bay: wait it out, or scuttle if the sea is gone for good.
    if (++ents.hp[i] > 200) ents.kill(i);
    return;
  }
  ents.hp[i] = 0;
  const stand = standOf(civ, c, 0, ents.born[i]);
  const target = e >= 0 && civ.harbor[e] >= 0 ? e : -1;
  // Off to war along the sea lane, or home along it once the war is over.
  if (target >= 0 && (ents.foe[i] === target || ents.foe[i] < 0)) {
    const p = lane(civ, c, target);
    if (p.length) {
      if (ents.foe[i] !== target) {
        // Setting out: join the lane at its nearest point.
        let best = 0;
        let bd = 1e9;
        for (let q = 0; q < p.length; q++) {
          const d = Math.hypot((p[q] % civ.world.w) + 0.5 - ents.x[i], Math.floor(p[q] / civ.world.w) + 0.5 - ents.y[i]);
          if (d < bd) {
            bd = d;
            best = q;
          }
        }
        ents.timer[i] = best;
      }
      ents.foe[i] = target;
      ents.state[i] = St.Sortie;
      const dist = Math.hypot(civ.x[target] - ents.x[i], civ.y[target] - ents.y[i]);
      if (dist < 8 + (i % 4) * 1.6) {
        // On station: hold off the coast and shell the enemy's soldiers in range, else the town.
        if ((civ.tick + i * 7) % (50 - era * 6) === 0) {
          const a = aims[c];
          const j = a ? nearestOf(civ, enemiesOf(civ, a.w, a.side), ents.x[i], ents.y[i], 16) : -1;
          const bx = (j >= 0 ? ents.x[j] : civ.x[target]) + civ.rng.range(-1.5, 1.5);
          const by = (j >= 0 ? ents.y[j] : civ.y[target]) + civ.rng.range(-1.5, 1.5);
          boom(civ, 0, ents.x[i], ents.y[i], bx, by);
          if (j >= 0) hit(civ, c, bx, by, 1.6, 0.35);
          ents.energy[i] = 5;
        }
        return;
      }
      followLane(civ, i, p, speed, true);
      return;
    }
  }
  if (ents.foe[i] >= 0) {
    // War over (or the enemy changed): sail back down the lane, then on to the mooring.
    const p = civ.lanes.get(c * MAX_CITIES + ents.foe[i]);
    if (!p || !p.length || followLane(civ, i, p, speed, false)) {
      ents.foe[i] = -1;
      ents.timer[i] = 0;
      ents.state[i] = St.Home;
    }
    return;
  }
  if (stand) {
    const base = berth(civ, c, stand);
    if (ents.state[i] === St.Parked) {
      if (--ents.timer[i] <= 0) {
        ents.state[i] = St.Patrol;
        ents.job[i] = 0;
        ents.timer[i] = 0;
        // Back straight out of the berth, clear of the pier and the other ships.
        const out = base ? base.at(PIER + 3, base.v) : stand;
        ents.tx[i] = out[0];
        ents.ty[i] = out[1];
      }
      return;
    }
    if (ents.state[i] === St.Home || ents.state[i] === St.Sortie) {
      ents.state[i] = St.Home;
      let [wx, wy] = [stand[0], stand[1]];
      if (base) {
        // Come in along the ship's own side of the pier: round the pier head first if needed,
        // then line up off the berth and sail straight in.
        const [u, v] = base.uv(ents.x[i], ents.y[i]);
        const side = Math.sign(base.v);
        if (v * side < 1.4 || u > PIER + 3.5) {
          [wx, wy] = u < PIER + 2 && v * side < 1.4 ? base.at(PIER + 3, v >= 0 ? 2.4 : -2.4) : base.at(PIER + 3, base.v);
        }
      }
      if (Math.hypot(stand[0] - ents.x[i], stand[1] - ents.y[i]) < 0.5) park(civ, i, stand, 700 + ((i * 53 + civ.tick) % 1200));
      else if (!sail(civ, i, wx, wy, speed * 0.6) && ++ents.hp[i] > 120) park(civ, i, stand, 700);
      return;
    }
    if (civ.tick % 8 === 0 && ++ents.job[i] > 110) {
      ents.state[i] = St.Home;
      return;
    }
  }
  // Patrol the home waters (off the naval base's pier head, or the harbour).
  ents.state[i] = St.Patrol;
  // A great power's ships beyond the moorings keep the sea off their own naval base.
  const home = stand ?? standOf(civ, c, 0, 0);
  const extra = !stand && !!home;
  const base = home ? berth(civ, c, home) : null;
  const [hx, hy] = base ? base.at(PIER + 9, 0) : home ? [home[0], home[1]] : [civ.harborX(c), civ.harborY(c)];
  const tx = ents.tx[i];
  const ty = ents.ty[i];
  // A target behind the pier head (set before the base was built) would cross the berths.
  const far = Math.hypot(tx - hx, ty - hy) > (extra ? 24 : 18) || (base !== null && base.uv(tx, ty)[0] <= PIER + 2);
  if (far || ++ents.timer[i] > 900 || Math.hypot(tx - ents.x[i], ty - ents.y[i]) < 0.6 || !sail(civ, i, tx, ty, speed * 0.7)) {
    ents.timer[i] = 0;
    for (let k = 0; k < 16; k++) {
      const a = civ.rng.range(0, Math.PI * 2);
      const r = civ.rng.range(base ? 3 : 5, extra ? 16 : base ? 9 : 16);
      const x = hx + Math.cos(a) * r;
      const y = hy + Math.sin(a) * r;
      // Never through the berths: patrol points lie beyond the pier head.
      if (waterAt(civ, x, y) && (!base || base.uv(x, y)[0] > PIER + 2)) {
        ents.tx[i] = x;
        ents.ty[i] = y;
        break;
      }
    }
  }
}

/** A naval base's frame for a ship whose mooring is `stand`: local↔world and the berth's v. */
function berth(civ: Civ, c: number, stand: [number, number, number]) {
  const b = civ.navyBase[c];
  if (b < 0) return null;
  const W = civ.world.w;
  const ax = b % W;
  const ay = Math.floor(b / W);
  const dir = (civ.baseDir[c] >> 1) & 3;
  const uv = (x: number, y: number) => navyUV(ax, ay, dir, x, y);
  return { uv, at: (u: number, v: number) => navyLocal(ax, ay, dir, u, v), v: uv(stand[0], stand[1])[1] };
}

function stepTank(civ: Civ, i: number, c: number, e: number): void {
  const { ents, world } = civ;
  const era = ents.carry[i];
  const speed = 0.022 + 0.006 * era;
  const t = Math.floor(ents.y[i]) * world.w + Math.floor(ents.x[i]);
  if (world.ground[t] === Ground.Lava) {
    boom(civ, 1, ents.x[i], ents.y[i], ents.x[i], ents.y[i]);
    ents.kill(i);
    return;
  }
  const people = civ.people[c];
  const stand = standOf(civ, c, 2, ents.born[i]);
  const x0 = ents.x[i];
  const y0 = ents.y[i];
  if (e >= 0) {
    ents.state[i] = St.Sortie;
    // Roll out to the enemy's soldiers (or town) and shell them from range.
    const tx = aims[c]?.x ?? civ.x[e];
    const ty = aims[c]?.y ?? civ.y[e];
    const d = Math.hypot(tx - ents.x[i], ty - ents.y[i]);
    if (d < 8) {
      if ((civ.tick + i * 5) % (60 - era * 8) === 0) {
        const bx = tx + civ.rng.range(-1.5, 1.5);
        const by = ty + civ.rng.range(-1.5, 1.5);
        boom(civ, 0, ents.x[i], ents.y[i], bx, by);
        hit(civ, c, bx, by, 1.6, 0.35);
        ents.energy[i] = 5;
        aim(ents, i, bx, by);
      }
      return;
    }
    steer(civ, i, tx, ty, people, speed);
    ents.state[i] = St.Sortie; // steering resets it for non-citizens
  } else if (stand && ents.state[i] === St.Parked) {
    // In the motor pool; out on exercise now and then.
    if (--ents.timer[i] <= 0) {
      ents.state[i] = St.Patrol;
      ents.job[i] = 0;
      ents.timer[i] = 601;
    }
    return;
  } else if (stand && (ents.state[i] === St.Home || ents.state[i] === St.Sortie)) {
    const d = Math.hypot(stand[0] - ents.x[i], stand[1] - ents.y[i]);
    if (d < 0.5) {
      park(civ, i, stand, 600 + ((i * 71 + civ.tick) % 1400));
      return;
    }
    // Inside the fort's gate the way is clear: drive straight to the stand.
    if (d < 4) drive(civ, i, stand[0], stand[1], speed * 0.7);
    else steer(civ, i, stand[0], stand[1], people, speed * 0.8);
    ents.state[i] = St.Home;
  } else {
    if (stand && civ.tick % 8 === 0 && ++ents.job[i] > 100) {
      ents.state[i] = St.Home;
      return;
    }
    // Exercise ground: around the fort, or a ring outside the town; never through any town.
    const fort = civ.armyBase[c];
    const W = civ.world.w;
    const [cx, cy, r0, r1] = fort >= 0 ? [(fort % W) + FORT_LEN / 2, Math.floor(fort / W) + FORT_WID / 2, 6, 13] : [civ.x[c], civ.y[c], townReach(civ, c) + 1, townReach(civ, c) + 7];
    if (++ents.timer[i] > 600 || Math.hypot(ents.tx[i] - ents.x[i], ents.ty[i] - ents.y[i]) < 0.8 || Math.hypot(ents.tx[i] - cx, ents.ty[i] - cy) > r1 + 2) {
      ents.timer[i] = 0;
      let found = false;
      for (let k = 0; k < 12 && !found; k++) {
        const a = civ.rng.range(0, Math.PI * 2);
        const r = civ.rng.range(r0, r1);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (civ.passable(c, x, y) && clearOfTowns(civ, ents.x[i], ents.y[i], x, y)) {
          ents.tx[i] = x;
          ents.ty[i] = y;
          found = true;
        }
      }
      // No clear way from here (inside a town, in an old save): back to the motor pool.
      ents.state[i] = found || !stand ? St.Patrol : St.Home;
      return;
    }
    steer(civ, i, ents.tx[i], ents.ty[i], people, speed * 0.7);
    ents.state[i] = St.Patrol;
  }
  // Point the hull where it went (steer moves x/y but the heading is ours).
  const dx = ents.x[i] - x0;
  const dy = ents.y[i] - y0;
  if (dx || dy) aim(ents, i, ents.x[i] + dx, ents.y[i] + dy);
}

/** Whether the straight drive from (x0, y0) to (x1, y1) stays out of every town. */
function clearOfTowns(civ: Civ, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let o = 0; o < MAX_CITIES; o++) {
    if (!civ.alive[o]) continue;
    const reach = townReach(civ, o) - 2;
    // Already in this town (just mustered, or an old save): any way out will do.
    if (Math.hypot(x0 - civ.x[o], y0 - civ.y[o]) < reach) {
      if (Math.hypot(x1 - civ.x[o], y1 - civ.y[o]) < reach) return false;
      continue;
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((civ.x[o] - x0) * dx + (civ.y[o] - y0) * dy) / L)) : 0;
    if (Math.hypot(x0 + dx * t - civ.x[o], y0 + dy * t - civ.y[o]) < reach) return false;
  }
  return true;
}

function aim(ents: Civ["ents"], i: number, x: number, y: number): void {
  const dx = x - ents.x[i];
  const dy = y - ents.y[i];
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return;
  ents.vx[i] = Math.fround(dx / d);
  ents.vy[i] = Math.fround(dy / d);
}
