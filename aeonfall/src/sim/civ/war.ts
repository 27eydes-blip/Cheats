/**
 * Wars and raids. Combat is resolved at city level every 30 ticks with simple morale and supply;
 * soldiers, raiders and warships are visible agents marching between the cities. Each people
 * fights its own way: Stonekin walls, Tidewright sea strikes, Greenfolk ambushes in the woods,
 * Dunewalker riders on open ground, Ashborn fire magic (which burns the land).
 */
import { PEOPLES, People, extra, seafaring } from "../../content/peoples";
import { DIST_SCALE } from "./founding";
import { TICKS_PER_YEAR } from "../calendar";
import { Feature, Ground } from "../constants";
import type { Civ } from "./civ";
import { seaCost } from "./path";
import { answerStrike, turretSiegeLoss, watchRaidMul } from "./gloam";
import { addFactor, strength, wardGuard } from "./relations";
import { forceAttack, forceDefense, takeLosses } from "./military";
import { CityFlag, Factor, MAX_CITIES, NF, NR, RelTier, Res, Role } from "./types";

export interface War {
  id: number;
  a: number;
  b: number;
  start: number;
  arrive: number;
  ma: number;
  mb: number;
  siege: number;
  reason: string;
  naval: boolean;
  incited: boolean;
  /** Sea path for naval wars (tile indices), else empty. */
  path: number[];
}

export interface Raid {
  a: number;
  b: number;
  arrive: number;
  size: number;
  back: number;
}

export function warBetween(civ: Civ, a: number, b: number): boolean {
  for (const w of civ.wars) if ((w.a === a && w.b === b) || (w.a === b && w.b === a)) return true;
  return false;
}

function forestAround(civ: Civ, c: number, r: number): number {
  const { world } = civ;
  let n = 0;
  let t = 0;
  for (let y = Math.floor(civ.y[c] - r); y <= civ.y[c] + r; y++) {
    for (let x = Math.floor(civ.x[c] - r); x <= civ.x[c] + r; x++) {
      if (x < 0 || y < 0 || x >= world.w || y >= world.h) continue;
      t++;
      if (world.feature[y * world.w + x] === Feature.Tree) n++;
    }
  }
  return t ? n / t : 0;
}

function openAround(civ: Civ, c: number): boolean {
  const g = civ.world.ground[Math.floor(civ.y[c]) * civ.world.w + Math.floor(civ.x[c])];
  return g === Ground.Desert || g === Ground.Savanna || g === Ground.Grass || g === Ground.Sand || g === Ground.Tundra;
}

/** Attack multiplier of a's armies against city b. */
export function attackMul(civ: Civ, a: number, b: number, naval: boolean): number {
  const P = PEOPLES[civ.ruler[a]];
  let m = P.war.attack;
  switch (P.war.style) {
    case "naval":
      m *= naval ? 1.6 : 0.6;
      break;
    case "mounted":
      m *= openAround(civ, b) ? 1.35 : 0.9;
      break;
    case "fire":
      m *= 1 + Math.min(0.6, civ.res[a * NR + Res.Mana] / 40);
      break;
    case "ambush":
      m *= forestAround(civ, b, 4) > 0.25 ? 1.2 : 0.9;
      break;
    case "engines":
      m *= 1 + 0.2 * civ.era[a]; // their inventions: rockets, steam rams, then guided shells
      break;
  }
  return m;
}

/** Defence multiplier of city b. */
export function defenseMul(civ: Civ, b: number): number {
  const P = PEOPLES[civ.ruler[b]];
  let m = P.war.defense * (1 + civ.tier[b] * 0.06);
  if (P.war.style === "walls") m *= 1 + 0.2 * civ.tier[b]; // terraced walls and gatehouses
  if (P.war.style === "ambush" && forestAround(civ, b, 5) > 0.2) m *= 1.6; // archers in the trees
  m *= 1 + 0.6 * Math.max(0, extra(P, "wealth") - 1); // gold buys bastions and mercenary garrisons
  if (P.war.style === "ward") m *= 1 + 0.08 * civ.tier[b] + 0.15 * (extra(P, "ward") - 1); // shimmering temple wards
  return m;
}

/** Whether two towns belong to the same nation. */
export function sameNation(civ: Civ, a: number, b: number): boolean {
  const p = civ.politics.cityPol[a];
  return p >= 0 && p === civ.politics.cityPol[b];
}

/** Allies within reach lend a share of their armies to a city under attack. */
function allyAid(civ: Civ, b: number, attacker: number): number {
  let aid = 0;
  for (let c = 0; c < MAX_CITIES; c++) {
    if (c === b || c === attacker || !civ.alive[c]) continue;
    // Towns of the same nation march to each other's aid; allies lend a share.
    if (sameNation(civ, c, b) && civ.dist(c, b) <= 90 * DIST_SCALE) aid += civ.army[c] * 0.4;
    else if (civ.tierBetween(c, b) === RelTier.Ally && civ.dist(c, b) <= 60 * DIST_SCALE) aid += civ.army[c] * 0.3;
  }
  return aid;
}

export function declareWar(civ: Civ, a: number, b: number, reason: string, incited = false): War | null {
  if (warBetween(civ, a, b) || !civ.alive[a] || !civ.alive[b]) return null;
  if (sameNation(civ, a, b)) return null; // a people never wars on itself

  const wasFriend = civ.tierBetween(a, b) >= RelTier.Friendly;
  let naval = false;
  let path: number[] = [];
  if (seafaring(civ.ruler[a]) && civ.canSail(a, b)) {
    const p = civ.pathfinder.find(civ.harbor[a], civ.harbor[b], (i) => seaCost(civ.world, i), 1.8, 10000);
    if (p) {
      naval = true;
      path = Array.from(p);
    }
  }
  const speed = naval ? 0.08 : PEOPLES[civ.ruler[a]].war.style === "mounted" ? 0.07 : 0.045;
  const len = naval ? path.length : civ.dist(a, b);
  const war: War = {
    id: civ.nextId++, a, b, start: civ.tick, arrive: civ.tick + Math.round(len / speed), ma: civ.morale[a], mb: civ.morale[b],
    siege: 0, reason, naval, incited, path,
  };
  civ.wars.push(war);
  addFactor(civ, b, a, Factor.History, -12, -80);
  addFactor(civ, a, b, Factor.History, -5, -80);
  civ.log("war", `${cap(civ.label(a))} declared war on ${civ.label(b)}${reason ? ` over ${reason}` : ""}.`, a, b);
  if (civ.ruler[b] === People.Gloamkin && civ.ruler[a] !== People.Gloamkin) {
    civ.log("gloam", `The red lenses of ${civ.name(b)} turned toward ${civ.name(a)}. The towers are awake.`, b, a);
  }
  // Breaking faith with a friend: the honourable remember.
  if (wasFriend) {
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!civ.alive[c] || c === a || PEOPLES[civ.ruler[c]].values.honor < 0.8) continue;
      addFactor(civ, c, a, Factor.History, -15, -80);
    }
    civ.log("oath", `Oath-keepers everywhere name ${civ.name(a)} an oathbreaker.`, a, b);
  }
  const n = Math.max(2, Math.min(8, Math.round(civ.army[a] / 5)));
  civ.spawnTroops(a, Role.Soldier, civ.x[b], civ.y[b], naval ? Math.min(3, n) : n, war.id, naval);
  return war;
}

export function endWar(civ: Civ, w: War, how: "conquest" | "exhaustion" | "treaty" | "ruin"): void {
  const i = civ.wars.indexOf(w);
  if (i < 0) return;
  civ.wars.splice(i, 1);
  civ.recallTroops(w.a, Role.Soldier, w.id);
  const { a, b } = w;
  if (how === "ruin" || !civ.alive[a] || !civ.alive[b]) return;
  if (how === "exhaustion") {
    civ.log("peace", `Exhausted, ${civ.name(a)} and ${civ.name(b)} laid down their arms.`, a, b);
    addFactor(civ, a, b, Factor.Events, 10, 80);
    addFactor(civ, b, a, Factor.Events, 10, 80);
    civ.politics.onWarEnd(a, b, how, -1);
  } else if (how === "treaty") {
    civ.log("peace", `${civ.name(a)} and ${civ.name(b)} signed a treaty.`, a, b);
    addFactor(civ, a, b, Factor.Events, 20, 80);
    addFactor(civ, b, a, Factor.Events, 15, 80);
  }
}

function conquer(civ: Civ, w: War): void {
  const { a, b } = w;
  const oldRuler = civ.ruler[b];
  const victor = civ.ruler[a];
  civ.log("conquest", `${cap(civ.label(a))} conquered ${civ.name(b)}${civ.people[b] !== victor ? `; its ${PEOPLES[civ.people[b]].name} folk now bow to the ${PEOPLES[victor].name}` : ""}.`, a, b);
  // Loot.
  for (const r of [Res.Food, Res.Goods, Res.Tools]) {
    const amt = civ.res[b * NR + r] * 0.5;
    civ.res[b * NR + r] -= amt;
    civ.res[a * NR + r] += amt;
  }
  civ.ruler[b] = victor;
  civ.politics.onConquest(b, a);
  civ.blended[b] = civ.people[b] !== victor ? 1 : 0;
  civ.pop[b] *= 0.8;
  civ.army[b] = civ.pop[b] * 0.03;
  civ.navy[b] *= 0.3;
  civ.air[b] *= 0.3;
  civ.armor[b] *= 0.3;
  civ.morale[b] = 0.5;
  civ.unrest[b] = Math.min(1, civ.unrest[b] + 0.3);
  civ.newLeader(b);
  // Everyone of the defeated people remembers.
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c] || c === b || civ.ruler[c] !== oldRuler) continue;
    addFactor(civ, c, b, Factor.History, -25, -80);
    addFactor(civ, c, a, Factor.History, -25, -80);
  }
  for (const o of [...civ.wars]) if (o === w || o.a === b || o.b === b) endWar(civ, o, "ruin");
  // Leftover troops of the old ruler simply go home.
  civ.recallTroops(b, Role.Soldier);
}

/**
 * The war is decided. The town that lost is razed; its nation fights on with its other towns and
 * is destroyed only when it has lost its last one.
 */
export function decide(civ: Civ, w: War, winner: number, loser: number): void {
  endWar(civ, w, "ruin");
  const pol = civ.politics.polityOf(loser);
  const wpol = civ.politics.polityOf(winner);
  if (pol && pol === wpol) {
    conquer(civ, { ...w, a: winner, b: loser });
    return;
  }
  const nation = pol ? pol.name : civ.name(loser);
  const fallen = civ.name(loser);
  const lands = pol ? pol.cities.filter((c) => c !== loser && civ.alive[c]) : [];
  const victor = cap(wpol ? wpol.name : civ.name(winner));
  // Spoils, and the survivors who flee to the victor's streets.
  for (const r of [Res.Food, Res.Timber, Res.Ore, Res.Tools, Res.Goods]) {
    civ.res[winner * NR + r] += civ.res[loser * NR + r] * 0.6;
  }
  civ.pop[winner] += civ.pop[loser] * 0.15;
  civ.flags[loser] |= CityFlag.AtWar;
  const oldRuler = civ.ruler[loser];
  civ.destroyCity(loser);
  // The beaten nation mourns and remembers.
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c] || civ.ruler[c] !== oldRuler) continue;
    addFactor(civ, c, winner, Factor.History, -20, -80);
    if (lands.includes(c)) civ.morale[c] = Math.max(0.2, civ.morale[c] - 0.2);
  }
  if (pol && lands.length) pol.lostWarT = civ.tick;
  civ.morale[winner] = Math.min(1, civ.morale[winner] + 0.3);
  if (wpol) wpol.victoryT = civ.tick;
  civ.log(
    "conquest",
    lands.length
      ? `${victor} won the war. ${fallen} lies in ashes; ${nation} fights on with ${lands.length} town${lands.length > 1 ? "s" : ""}.`
      : `${victor} won the war. ${fallen} lies in ashes and ${nation} is no more.`,
    winner,
    loser,
  );
}

/** Resolve one round of every war whose armies have arrived. */
export function stepWars(civ: Civ): void {
  for (const w of [...civ.wars]) {
    const { a, b } = w;
    if (!civ.alive[a] || !civ.alive[b]) {
      endWar(civ, w, "ruin");
      continue;
    }
    if (civ.tick < w.arrive) {
      w.ma -= 0.002;
      continue;
    }
    const d = civ.dist(a, b);
    const supply = Math.max(0.5, Math.min(1.1, 1.2 - d / (100 * DIST_SCALE)));
    // Foot soldiers plus the navy, air force and armour (sim/civ/military.ts).
    const atk = (civ.army[a] * attackMul(civ, a, b, w.naval) + forceAttack(civ, a, b)) * Math.max(0.1, w.ma) * supply;
    const dm = defenseMul(civ, b);
    const def = (civ.army[b] + forceDefense(civ, b) + allyAid(civ, b, a) + wardGuard(civ, b)) * dm * Math.max(0.1, w.mb) + 1;
    const lossA = def * 0.05 + turretSiegeLoss(civ, b);
    const lossB = (atk * 0.05) / Math.max(1, dm * 0.6); // walls and woods shelter the defenders
    takeLosses(civ, a, lossA);
    takeLosses(civ, b, lossB);
    civ.pop[a] = Math.max(0.5, civ.pop[a] - lossA * 0.4);
    civ.pop[b] = Math.max(0.5, civ.pop[b] - lossB * 0.6);
    w.ma -= 0.01 + (lossA / (civ.army[a] + forceDefense(civ, a) + 5)) * 0.4 + (d > 50 * DIST_SCALE ? 0.008 : 0);
    w.mb -= 0.01 + (lossB / (civ.army[b] + forceDefense(civ, b) + wardGuard(civ, b) + 5)) * 0.4;
    w.siege += Math.max(0, (atk - def) / def) * 0.1;
    civ.morale[a] = Math.max(0, w.ma);
    civ.morale[b] = Math.max(0, w.mb);
    if (PEOPLES[civ.ruler[a]].war.style === "fire") burn(civ, a, b);
    // Every war ends with a winner, and the losing nation is destroyed.
    const old = civ.tick - w.start > TICKS_PER_YEAR * 2;
    if (w.siege >= 1) decide(civ, w, a, b);
    else if (w.mb < 0.2 && w.mb <= w.ma) decide(civ, w, a, b);
    else if (w.ma < 0.2) decide(civ, w, b, a);
    else if (old) {
      // A long war is settled by whoever still has the stronger hand.
      const sa = (civ.army[a] + forceDefense(civ, a) + 1) * w.ma * (1 + w.siege);
      const sb = (civ.army[b] + forceDefense(civ, b) + wardGuard(civ, b) + 1) * w.mb * dm;
      if (sa > sb) decide(civ, w, a, b);
      else decide(civ, w, b, a);
    }
  }
}

/** Ashborn fire magic scorches the land around a besieged city. */
function burn(civ: Civ, a: number, b: number): void {
  const { world } = civ;
  civ.res[a * NR + Res.Mana] = Math.max(0, civ.res[a * NR + Res.Mana] - 0.5);
  for (let k = 0; k < 6; k++) {
    const x = Math.floor(civ.x[b] + civ.rng.range(-6, 6));
    const y = Math.floor(civ.y[b] + civ.rng.range(-6, 6));
    if (x < 0 || y < 0 || x >= world.w || y >= world.h) continue;
    const i = y * world.w + x;
    if (world.feature[i] !== Feature.Tree) continue;
    world.feature[i] = Feature.None;
    const g = world.ground[i];
    if (g === Ground.Grass || g === Ground.Autumn || g === Ground.Jungle || g === Ground.Taiga || g === Ground.Savanna) world.ground[i] = Ground.Ash;
    world.markDirty(i);
    civ.feltNear(a, x, y, 1.5);
    return;
  }
}

/** Hungry warlike cities (and Dunewalker riders) raid weak neighbours. */
export function tryRaid(civ: Civ, a: number, starving: boolean): void {
  if (civ.tick < civ.raidT[a] || civ.pop[a] < 15 || civ.ruler[a] === People.Gloamkin) return;
  const R = PEOPLES[civ.ruler[a]];
  const raiders = extra(R, "raiding") > 1;
  if (!raiders && !(starving && R.skills.warfare >= 1.1)) return;
  if (civ.raids.some((r) => r.a === a)) return;
  const sa = strength(civ, a);
  let best = -1;
  let bestS = Infinity;
  for (let b = 0; b < MAX_CITIES; b++) {
    if (b === a || !civ.alive[b] || civ.ruler[b] === civ.ruler[a]) continue;
    if (civ.dist(a, b) > 50 * DIST_SCALE || civ.tierBetween(a, b) >= RelTier.Friendly || warBetween(civ, a, b)) continue;
    const sb = strength(civ, b);
    if (sb > sa * 0.6) continue; // only the weak
    if (civ.ruler[a] === People.Dunewalkers) {
      // Dunewalkers never raid a strong rival, nor a generous host.
      const k = (a * MAX_CITIES + b) * NF;
      const kindness = civ.factors[k + Factor.History] + civ.factors[k + Factor.Events] + civ.factors[k + Factor.Leader];
      if (kindness >= 10) continue;
    }
    if (sb < bestS) {
      bestS = sb;
      best = b;
    }
  }
  civ.raidT[a] = civ.tick + (raiders ? TICKS_PER_YEAR : TICKS_PER_YEAR * 2);
  if (best < 0) return;
  const speed = R.war.style === "mounted" ? 0.08 : 0.05;
  civ.raids.push({ a, b: best, arrive: civ.tick + Math.round(civ.dist(a, best) / speed), size: civ.army[a] * 0.35, back: 0 });
  civ.spawnTroops(a, Role.Raider, civ.x[best], civ.y[best], 3);
}

export function stepRaids(civ: Civ): void {
  for (const r of [...civ.raids]) {
    const { a, b } = r;
    if (!civ.alive[a] || !civ.alive[b]) {
      civ.raids.splice(civ.raids.indexOf(r), 1);
      continue;
    }
    if (civ.tick < r.arrive) continue;
    civ.raids.splice(civ.raids.indexOf(r), 1);
    const atk = r.size * attackMul(civ, a, b, false) * (PEOPLES[civ.ruler[a]].war.style === "mounted" ? 1.3 : 1);
    const def = civ.army[b] * defenseMul(civ, b) * 0.8 * watchRaidMul(civ, b) + 1;
    if (atk > def) {
      let loot = 0;
      for (const res of [Res.Food, Res.Goods]) {
        const amt = civ.res[b * NR + res] * 0.35;
        civ.res[b * NR + res] -= amt;
        civ.res[a * NR + res] += amt;
        loot += amt;
      }
      civ.raidedT[b] = civ.tick;
      civ.army[b] *= 0.85;
      addFactor(civ, b, a, Factor.History, -12, -80);
      addFactor(civ, b, a, Factor.Events, -15, -80);
      civ.log("raid", `${PEOPLES[civ.ruler[a]].name} raiders from ${civ.name(a)} struck ${civ.name(b)} and carried off ${loot > 15 ? "much" : "some"} of its grain and goods.`, a, b);
    } else {
      civ.army[a] = Math.max(0, civ.army[a] - r.size * 0.3);
      addFactor(civ, b, a, Factor.History, -6, -80);
      civ.log("raid", `Raiders from ${civ.name(a)} were driven off by ${civ.name(b)}.`, a, b);
    }
    civ.recallTroops(a, Role.Raider);
    answerStrike(civ, b, a, (x, y, why) => declareWar(civ, x, y, why));
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
