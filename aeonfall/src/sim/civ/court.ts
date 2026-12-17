/**
 * Each nation's ruler walks the streets of its capital as a person of their own, dressed in
 * their people's regalia and attended by two guards. They are ordinary entities (role Citizen)
 * marked by their job, so they live in saves without new fields. They are not counted among
 * the town's citizens (civ.citizens), so the court never crowds out townsfolk or births:
 *
 * - Job.Ruler: holds court around the heart of the capital; in war, goes to the edge of town
 *   facing the front and stands there with a raised war banner, rallying the troops.
 * - Job.Guard: keeps one step behind the ruler, spear in hand, and fights anyone who attacks.
 *
 * Who they are comes from the polity: the name, title and age shown when inspected are the
 * nation leader's (sim/civ/gov.ts). If the capital falls the ruler falls with it; the court
 * is set up again in the new capital.
 */
import { PEOPLES } from "../../content/peoples";
import type { Civ } from "./civ";
import { citizenSpecies } from "./gloam";
import { TOWN_R } from "./founding";
import { walkable } from "./land";
import { Job, ST_RALLY, ST_REST, ST_STROLL, newPerson } from "./people";
import { govTitle } from "./gov";
import { MAX_CITIES, Role } from "./types";
import { warOf } from "./war";

/** How often the court is checked (ticks). */
export const COURT_PERIOD = 150;
/** Guards per ruler. */
export const GUARDS = 2;

/** Ruler entity per city (only capitals have one); -1 none. Rebuilt from the entities each check. */
export function findCourt(civ: Civ): { ruler: Int32Array; guards: Int32Array[] } {
  const { ents } = civ;
  const ruler = new Int32Array(MAX_CITIES).fill(-1);
  const guards: Int32Array[] = [];
  for (let c = 0; c < MAX_CITIES; c++) guards.push(new Int32Array(GUARDS).fill(-1));
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Citizen) continue;
    const c = ents.home[i];
    if (c < 0 || c >= MAX_CITIES) continue;
    if (ents.job[i] === Job.Ruler) {
      if (ruler[c] >= 0) ents.kill(i); // one ruler per court
      else ruler[c] = i;
    } else if (ents.job[i] === Job.Guard) {
      const g = guards[c];
      const k = g.indexOf(-1);
      if (k < 0) ents.kill(i);
      else g[k] = i;
    }
  }
  return { ruler, guards };
}

function spawnCourtier(civ: Civ, c: number, job: Job, x: number, y: number): number {
  for (let k = 0; k < 10; k++) {
    const sx = x + (k ? civ.rng.range(-2, 2) : 0);
    const sy = y + (k ? civ.rng.range(-2, 2) : 0);
    if (!walkable(civ.world, sx, sy) || !civ.passable(c, sx, sy)) continue;
    const id = civ.ents.spawn(citizenSpecies(civ, c), sx, sy);
    if (id < 0) return -1;
    civ.ents.role[id] = Role.Citizen;
    civ.ents.home[id] = c;
    newPerson(civ, id, Role.Citizen, c);
    civ.ents.job[id] = job;
    civ.ents.state[id] = ST_REST;
    civ.ents.timer[id] = 30;
    civ.ents.hp[id] = job === Job.Guard ? 16 : 10;
    return id;
  }
  return -1;
}

/** Every nation has its ruler and guards in its capital; anyone of the court elsewhere goes. */
export function tendCourts(civ: Civ): void {
  const { ents } = civ;
  const { ruler, guards } = findCourt(civ);
  const capitals = new Set<number>();
  for (const p of civ.politics.polities) if (p.cities.length && civ.alive[p.capital]) capitals.add(p.capital);
  for (let c = 0; c < MAX_CITIES; c++) {
    if (capitals.has(c) && civ.alive[c]) continue;
    // Not a capital (any more): its courtiers become ordinary townsfolk.
    if (ruler[c] >= 0) ents.job[ruler[c]] = Job.Town;
    for (const g of guards[c]) if (g >= 0) ents.job[g] = Job.Town;
  }
  for (const c of capitals) {
    let r = ruler[c];
    if (r < 0) {
      r = spawnCourtier(civ, c, Job.Ruler, civ.x[c], civ.y[c]);
      if (r < 0) continue;
      const p = civ.politics.polityOf(c);
      if (p && civ.tick > 0) civ.log("court", `${p.leader.name}, ${govTitle(p)} of the ${PEOPLES[p.people]?.name ?? p.name}, holds court in ${civ.name(c)}.`, c);
    }
    for (const g of guards[c]) if (g < 0) spawnCourtier(civ, c, Job.Guard, ents.x[r], ents.y[r]);
  }
}

type Steer = (i: number, tx: number, ty: number, speed: number) => number;

/**
 * One tick of a ruler: slow walks between spots near the heart of the capital, long pauses;
 * at war, out to the edge of town toward the front, where they stand rallying the troops.
 */
export function stepRuler(civ: Civ, i: number, c: number, base: number, steer: Steer): void {
  const { ents, rng } = civ;
  const R = TOWN_R[Math.max(1, Math.min(5, civ.tier[c]))];
  if (ents.timer[i] > 0) ents.timer[i]--;
  const war = warOf(civ, c);
  if (war) {
    // The rallying spot: the edge of town, toward the front.
    const dx = war.w.fx - civ.x[c];
    const dy = war.w.fy - civ.y[c];
    const d = Math.hypot(dx, dy) || 1;
    const r = Math.min(d, R * 0.75);
    let tx = civ.x[c] + (dx / d) * r;
    let ty = civ.y[c] + (dy / d) * r;
    if (!walkable(civ.world, tx, ty)) {
      tx = civ.x[c];
      ty = civ.y[c];
    }
    const left = steer(i, tx, ty, base * 0.55);
    if (left < 1) {
      ents.vx[i] = dx >= 0 ? 0.001 : -0.001;
      ents.vy[i] = 0;
      ents.state[i] = ST_RALLY;
    } else ents.state[i] = ST_STROLL;
    return;
  }
  if (ents.state[i] === ST_RALLY) ents.state[i] = ST_REST;
  if (ents.state[i] === ST_REST) {
    if (ents.timer[i] > 0) return;
    for (let k = 0; k < 6; k++) {
      const a = rng.next() * Math.PI * 2;
      const rr = rng.next() * R * 0.35;
      const tx = civ.x[c] + Math.cos(a) * rr;
      const ty = civ.y[c] + Math.sin(a) * rr * 0.8;
      if (!walkable(civ.world, tx, ty)) continue;
      ents.tx[i] = tx;
      ents.ty[i] = ty;
      ents.state[i] = ST_STROLL;
      return;
    }
    ents.timer[i] = 60;
    return;
  }
  // A stately pace.
  if (steer(i, ents.tx[i], ents.ty[i], base * 0.4) < 0.6) {
    ents.state[i] = ST_REST;
    ents.timer[i] = 150 + rng.int(240);
    ents.vx[i] = 0;
    ents.vy[i] = 0;
  }
}

/** One tick of a guard: a step behind the ruler, on their side; still when the ruler is. */
export function stepGuard(civ: Civ, i: number, c: number, base: number, steer: Steer, ruler: number): void {
  const { ents } = civ;
  if (ruler < 0 || !ents.alive[ruler]) {
    // No one to guard yet: stand by the town's heart.
    if (steer(i, civ.x[c], civ.y[c], base * 0.5) < 1.5) {
      ents.vx[i] = 0;
      ents.vy[i] = 0;
    }
    return;
  }
  // Left or right of the ruler and a little behind, by the guard's slot.
  const side = i % 2 === 0 ? -1 : 1;
  const tx = ents.x[ruler] + side * 1.3;
  const ty = ents.y[ruler] + 0.5;
  const d = Math.hypot(tx - ents.x[i], ty - ents.y[i]);
  if (d > 0.35) {
    ents.state[i] = ST_STROLL;
    steer(i, tx, ty, base * (d > 3 ? 0.8 : 0.45));
  } else {
    // At post: face the way the ruler faces.
    ents.vx[i] = ents.vx[ruler] >= 0 ? 0 : -0.0001;
    ents.vy[i] = 0;
    ents.state[i] = ST_REST;
  }
}
