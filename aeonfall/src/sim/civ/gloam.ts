/**
 * The Gloamkin: the rim nation. They never start a war or a raid, but every one of their
 * towns is ringed by watchtower turrets that shoot hostile soldiers and raiders, their
 * watchers see every raid coming, unrest is smothered by surveillance, and their walls take
 * in castaways from the unhappiest towns of the world.
 */
import { PEOPLES, People } from "../../content/peoples";
import { folkSpecies } from "../../content/species";
import { TICKS_PER_YEAR } from "../calendar";
import type { Civ } from "./civ";
import { MAX_CITIES, Role } from "./types";
import { countFallen, warBetween } from "./war";

/** Turrets fire every this many ticks. */
export const TURRET_PERIOD = 10;
/** Turrets reach this many tiles past their ring. */
export const TURRET_REACH = 7;
/** Radius (tiles) of the turret ring: on the town's drawn curtain wall (its watchtowers). */
export function ringR(tier: number): number {
  return 8.1 + tier * 1.6;
}
/** Max population multiplier: the castaway camps outside the walls. */
export const GLOAM_POP_MUL = 2.5;
/** Unrest never rises above this under the Watch. */
export const WATCHED_UNREST = 0.2;

export function isGloam(civ: Civ, c: number): boolean {
  return civ.ruler[c] === People.Gloamkin;
}

/** Number of turrets around a town (towers on its ring). */
export function turretCount(tier: number): number {
  return 4 + tier * 2;
}

/** Turret k of town slot c at (cx, cy) of a tier, on a ring around it (tile coords). Pure: the renderer uses it too. */
export function turretXY(cx: number, cy: number, tier: number, c: number, k: number): [number, number] {
  const n = turretCount(tier);
  const a = (k / n) * Math.PI * 2 + c * 0.37;
  const r = ringR(tier);
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8];
}

export function turretPos(civ: Civ, c: number, k: number): [number, number] {
  return turretXY(civ.x[c], civ.y[c], civ.tier[c], c, k);
}

/** Is city h (an armed walker's home) an enemy of Gloamkin city g right now? */
function hostile(civ: Civ, g: number, h: number): boolean {
  if (h < 0 || h >= MAX_CITIES || !civ.alive[h] || h === g || civ.ruler[h] === People.Gloamkin) return false;
  if (warBetween(civ, g, h)) return true;
  for (const r of civ.raids) if (r.a === h && r.b === g) return true;
  return false;
}

/**
 * Turrets shoot hostile soldiers and raiders within reach. Each shot is a bolt from a tower
 * (pushed to civ.shots for the renderer) and takes 7 hp; most marchers fall to two.
 */
export function stepTurrets(civ: Civ): void {
  if (civ.tick % TURRET_PERIOD !== 0) return;
  // Cheap gate: only when some Gloamkin town is at war or being raided.
  let any = false;
  for (const w of civ.wars) if (isGloam(civ, w.a) || isGloam(civ, w.b)) any = true;
  for (const r of civ.raids) if (isGloam(civ, r.b)) any = true;
  if (!any) return;
  const { ents } = civ;
  for (let g = 0; g < MAX_CITIES; g++) {
    if (!civ.alive[g] || !isGloam(civ, g)) continue;
    const reach = ringR(civ.tier[g]) + TURRET_REACH;
    let shots = 1 + civ.tier[g];
    for (let i = 0; i < ents.hi && shots > 0; i++) {
      if (!ents.alive[i]) continue;
      const role = ents.role[i];
      if (role !== Role.Soldier && role !== Role.Raider) continue;
      if (!hostile(civ, g, ents.home[i])) continue;
      const dx = ents.x[i] - civ.x[g];
      const dy = ents.y[i] - civ.y[g];
      if (dx * dx + dy * dy > reach * reach) continue;
      // The nearest tower takes the shot.
      let best = 0;
      let bd = Infinity;
      for (let k = 0; k < turretCount(civ.tier[g]); k++) {
        const [tx, ty] = turretPos(civ, g, k);
        const d = Math.hypot(tx - ents.x[i], ty - ents.y[i]);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      const [sx, sy] = turretPos(civ, g, best);
      civ.shots.push(sx, sy, ents.x[i], ents.y[i]);
      shots--;
      const hp = ents.hp[i];
      if (hp <= 7) {
        const home = ents.home[i];
        ents.kill(i);
        civ.turretKills[g]++;
        if (role === Role.Soldier) countFallen(civ, home);
      } else ents.hp[i] = hp - 7;
    }
  }
}

/** Siege losses the towers add to an army attacking Gloamkin town b (per war round). */
export function turretSiegeLoss(civ: Civ, b: number): number {
  return isGloam(civ, b) ? 0.6 + civ.tier[b] * 0.35 : 0;
}

/** The Watch sees raids coming: defence multiplier against raiders. */
export function watchRaidMul(civ: Civ, b: number): number {
  return isGloam(civ, b) ? 1.8 : 1;
}

/**
 * A Gloamkin town that was struck answers. They never strike first, but once attacked they
 * declare war in return (the caller passes declareWar to avoid an import cycle).
 */
export function answerStrike(civ: Civ, g: number, attacker: number, declare: (a: number, b: number, why: string) => unknown): void {
  if (!isGloam(civ, g) || !civ.alive[attacker] || isGloam(civ, attacker) || warBetween(civ, g, attacker)) return;
  civ.log("gloam", `The towers of ${civ.name(g)} marked ${civ.name(attacker)}. The Watch does not forgive.`, g, attacker);
  declare(g, attacker, `the strike on ${civ.name(g)}`);
}

/** Seasonal: smother unrest, take in castaways from the unhappiest town, now and then a chronicle line. */
export function gloamSeason(civ: Civ): void {
  for (let g = 0; g < MAX_CITIES; g++) {
    if (!civ.alive[g] || !isGloam(civ, g)) continue;
    if (civ.unrest[g] > WATCHED_UNREST) civ.unrest[g] = WATCHED_UNREST;
    // Castaways: drifters from the two most miserable towns elsewhere find the rim. (The towns
    // they come from do not shrink: people are only ever lost in war.)
    let room = civ.maxPop(g) - civ.pop[g];
    const taken: number[] = [];
    for (let pass = 0; pass < 2 && room >= 3; pass++) {
      let worst = -1;
      let wu = 0.12;
      for (let c = 0; c < MAX_CITIES; c++) {
        if (!civ.alive[c] || isGloam(civ, c) || civ.pop[c] < 20 || taken.includes(c)) continue;
        const misery = civ.unrest[c] + (1 - civ.happiness[c]) * 0.3 + (civ.tick - civ.raidedT[c] < TICKS_PER_YEAR ? 0.2 : 0);
        if (misery > wu) {
          wu = misery;
          worst = c;
        }
      }
      if (worst < 0) break;
      taken.push(worst);
      const n = Math.min(room, Math.max(3, civ.pop[worst] * 0.08));
      civ.pop[g] += n;
      civ.castaways[g] += n;
      room -= n;
      if (civ.rng.chance(0.3)) {
        civ.log("castaways", `${Math.round(n)} castaways slipped away from ${civ.name(worst)} and were let in at the gates of ${civ.name(g)}.`, worst, g);
      }
    }
  }
  if (civ.rng.chance(0.18)) {
    const towns: number[] = [];
    for (let g = 0; g < MAX_CITIES; g++) if (civ.alive[g] && isGloam(civ, g)) towns.push(g);
    if (!towns.length) return;
    const g = towns[civ.rng.int(towns.length)];
    const who = `${civ.leaderName(g)}, ${civ.leaderArch(g).title}`;
    const lines = [
      `${who}, ordered a new ring of towers raised around ${civ.name(g)}.`,
      `In ${civ.name(g)} every door was numbered and every lamp counted.`,
      `${who}, spoke from the Eye Spire of ${civ.name(g)}; nobody in the square looked away.`,
      `Travellers on the rim roads report the feeling of being watched near ${civ.name(g)}.`,
      `The red lenses of ${civ.name(g)} burned all night. No one knows what they saw.`,
      `${who}, had the names of all castaways in ${civ.name(g)} written into the Ledger of the Eye.`,
    ];
    civ.log("gloam", lines[civ.rng.int(lines.length)], g);
  }
}

/** Species for a new citizen of town c: Gloamkin towns are full of castaways of every people. */
export function citizenSpecies(civ: Civ, c: number): number {
  if (!isGloam(civ, c) || civ.castaways[c] < 1 || !civ.rng.chance(0.4)) return folkSpecies(civ.people[c]);
  const others: number[] = [];
  for (let p = 0; p < PEOPLES.length; p++) if (p !== People.Gloamkin && p !== People.Xyl) others.push(p); // the Xyl never leave their islands
  return folkSpecies(others[civ.rng.int(others.length)]);
}
