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
import { forceAttack, forceDefense, onView, takeLosses } from "./military";
import { CityFlag, Factor, MAX_CITIES, NF, NR, RelTier, Res, Role } from "./types";
import { TOWN_R } from "./founding";
import { SHIP_SPECIES } from "../../content/species";
import { landAt, seaLane, townLand } from "./battle";
import { releaseWoodcutters } from "./people";

export interface War {
  id: number;
  /** The front: a is the attackers' staging town, b the enemy town under attack right now. */
  a: number;
  b: number;
  start: number;
  /** When the armies reach the current front. */
  arrive: number;
  /** Whether the Red Air's terror has been announced in this war. */
  dread?: boolean;
  /** War will of the attacking (ma) and defending (mb) nations. */
  ma: number;
  mb: number;
  /** Siege progress on the current front town (1 = it falls). */
  siege: number;
  reason: string;
  naval: boolean;
  incited: boolean;
  /** Sea path for naval wars (tile indices), else empty. */
  path: number[];
  /** The two nations (polity ids; -1 for a free town, which is then the side on its own). */
  pa: number;
  pb: number;
  /** The towns that started it (the sides of free towns). */
  ca: number;
  cb: number;
  /** Where the armies meet: just outside the front town, on the attackers' side. */
  fx: number;
  fy: number;
  /** Towns each side has lost so far. */
  lostA: number;
  lostB: number;
  /** Fighters fallen on each side (visible soldiers). */
  deadA: number;
  deadB: number;
}

export interface Raid {
  a: number;
  b: number;
  arrive: number;
  size: number;
  back: number;
}

/** Most visible soldiers one town keeps in the field during a war. */
/** Soldiers a town fields before each new one takes more strength (no limit; see onView). */
export const FIELD_SOFT = 24;
/** Soldiers a troop ship carries. */
export const TROOPS_PER_SHIP = 8;
/** A nation war is settled by strength after this long. */
const WAR_YEARS = 4;

/** Which side of war w town c is on: 1 the attackers, 2 the defenders, 0 neither. */
export function sideOf(civ: Civ, w: War, c: number): 0 | 1 | 2 {
  if (c < 0 || !civ.alive[c]) return 0;
  const pol = civ.politics.cityPol[c];
  if (w.pa >= 0 ? pol === w.pa : c === w.ca) return 1;
  if (w.pb >= 0 ? pol === w.pb : c === w.cb) return 2;
  return 0;
}

/** Every living town on one side of a war. */
export function sideTowns(civ: Civ, w: War, side: 1 | 2): number[] {
  const out: number[] = [];
  for (let c = 0; c < MAX_CITIES; c++) if (civ.alive[c] && sideOf(civ, w, c) === side) out.push(c);
  return out;
}

/** The war town c's nation is fighting, and which side c is on. */
export function warOf(civ: Civ, c: number): { w: War; side: 1 | 2 } | null {
  for (const w of civ.wars) {
    const s = sideOf(civ, w, c);
    if (s) return { w, side: s };
  }
  return null;
}

/** The name a side goes by: its nation's, or the free town's. */
export function sideName(civ: Civ, w: War, side: 1 | 2): string {
  const id = side === 1 ? w.pa : w.pb;
  const p = id >= 0 ? civ.politics.byId(id) : undefined;
  if (p) return p.name;
  const c = side === 1 ? w.ca : w.cb;
  return civ.name(c);
}

export function warBetween(civ: Civ, a: number, b: number): boolean {
  for (const w of civ.wars) {
    const sa = sideOf(civ, w, a);
    if (sa && sideOf(civ, w, b) === 3 - sa) return true;
  }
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
  m *= 1 + 0.5 * Math.max(0, extra(P, "fortress") - 1); // the Vorsk star forts: thick walls, a bastion at every corner
  if (civ.ruler[b] === People.Vorsk) m *= vorskGrowth(civ.tier[b]); // and they grow stronger as they grow
  return m;
}

/** Whether two towns belong to the same nation. */
export function sameNation(civ: Civ, a: number, b: number): boolean {
  const p = civ.politics.cityPol[a];
  return p >= 0 && p === civ.politics.cityPol[b];
}

/** Allies of the defenders within reach lend a share of their armies (their own nation fights in full). */
function allyAid(civ: Civ, w: War, b: number): number {
  let aid = 0;
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c] || sideOf(civ, w, c)) continue;
    if (civ.tierBetween(c, b) === RelTier.Ally && civ.dist(c, b) <= 60 * DIST_SCALE) aid += civ.army[c] * 0.3;
  }
  return aid;
}

/** How well a town's army can reach the front (far towns send fewer, later). */
function supplyOf(civ: Civ, c: number, b: number): number {
  return Math.max(0.5, Math.min(1.1, 1.2 - civ.dist(c, b) / (100 * DIST_SCALE)));
}

/**
 * Pick the front: the defenders' town nearest to any attacking town, and the attacking town
 * nearest to it. Returns false when either side has no towns left.
 */
function pickFront(civ: Civ, w: War): boolean {
  const A = sideTowns(civ, w, 1);
  const B = sideTowns(civ, w, 2);
  if (!A.length || !B.length) return false;
  // The nearest pair the armies can walk between; failing that, the nearest by sea.
  let best = Infinity;
  for (let pass = 0; pass < 2 && best === Infinity; pass++) {
    for (const b of B) for (const a of A) {
      if (pass === 0 && townLand(civ, a) !== townLand(civ, b)) continue;
      const d = civ.dist(a, b);
      if (d < best) {
        best = d;
        w.a = a;
        w.b = b;
      }
    }
  }
  const { a, b } = w;
  w.naval = false;
  w.path = [];
  const overSea = townLand(civ, a) !== townLand(civ, b);
  if ((overSea || seafaring(civ.ruler[a])) && civ.harbor[a] >= 0 && civ.harbor[b] >= 0) {
    const p = civ.pathfinder.find(civ.harbor[a], civ.harbor[b], (i) => seaCost(civ.world, i), 1.8, 10000);
    if (p) {
      w.naval = true;
      w.path = Array.from(p);
    }
  }
  // The field just outside the town, toward the attackers: open ground both peoples can stand
  // on, tried at widening rings and turning away from the straight line if that is water.
  const dx = civ.x[a] - civ.x[b];
  const dy = civ.y[a] - civ.y[b];
  const d = Math.hypot(dx, dy) || 1;
  const base = Math.atan2(dy, dx);
  const R = TOWN_R[Math.max(1, Math.min(8, civ.tier[b]))];
  w.fx = civ.x[b] + (dx / d) * Math.min(d * 0.5, R + 4);
  w.fy = civ.y[b] + (dy / d) * Math.min(d * 0.5, R + 4);
  found: for (const r of [R + 4, R + 7, R + 2, R + 10]) {
    if (r > d * 0.7) continue;
    for (const t of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
      const x = civ.x[b] + Math.cos(base + t) * r;
      const y = civ.y[b] + Math.sin(base + t) * r;
      if (civ.passable(b, x, y) && civ.passable(a, x, y) && landAt(civ, x, y) === townLand(civ, b)) {
        w.fx = x;
        w.fy = y;
        break found;
      }
    }
  }
  const speed = w.naval ? 0.08 : PEOPLES[civ.ruler[a]].war.style === "mounted" ? 0.07 : 0.045;
  w.arrive = civ.tick + Math.round((w.naval ? w.path.length : civ.dist(a, b)) / speed);
  w.siege = 0;
  // Everyone already in the field turns toward the new front.
  const { ents } = civ;
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Soldier || ents.state[i] === 2 || ents.species[i] === SHIP_SPECIES) continue;
    if (!sideOf(civ, w, ents.home[i])) continue;
    ents.tx[i] = w.fx + civ.rng.range(-3, 3);
    ents.ty[i] = w.fy + civ.rng.range(-3, 3);
    civ.navOn[i] = 0;
  }
  return true;
}

export function declareWar(civ: Civ, a: number, b: number, reason: string, incited = false): War | null {
  if (warBetween(civ, a, b) || !civ.alive[a] || !civ.alive[b]) return null;
  if (sameNation(civ, a, b)) return null; // a people never wars on itself
  // A nation fights one war at a time: all of its towns and all of its forces are in it.
  if (warOf(civ, a) || warOf(civ, b)) return null;

  const wasFriend = civ.tierBetween(a, b) >= RelTier.Friendly;
  const war: War = {
    id: civ.nextId++, a, b, start: civ.tick, arrive: civ.tick, ma: Math.max(0.6, civ.morale[a]), mb: Math.max(0.6, civ.morale[b]),
    siege: 0, reason, naval: false, incited, path: [],
    pa: civ.politics.cityPol[a], pb: civ.politics.cityPol[b], ca: a, cb: b, fx: civ.x[b], fy: civ.y[b],
    lostA: 0, lostB: 0, deadA: 0, deadB: 0,
  };
  civ.wars.push(war);
  pickFront(civ, war);
  const A = sideTowns(civ, war, 1);
  const B = sideTowns(civ, war, 2);
  for (const x of A) for (const y of B) {
    addFactor(civ, y, x, Factor.History, -12, -80);
    addFactor(civ, x, y, Factor.History, -5, -80);
  }
  civ.log("war", `WAR! ${cap(sideName(civ, war, 1))} declared war on ${sideName(civ, war, 2)}${reason ? ` over ${reason}` : ""}. Every town and every army of both nations is called to arms.`, a, b);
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
  muster(civ, war, 4);
  announceRedAir(civ, war);
  return war;
}

// ---------------------------------------------------------------- the Red Air

/**
 * How much a Vorsk town gains from its size: ×1 up to a city, then +10% for each size above it
 * (capital, great city, metropolis, Iron Capital: up to ×1.4). It multiplies the town's
 * defences and its air force.
 */
export function vorskGrowth(tier: number): number {
  return 1 + 0.1 * Math.max(0, Math.min(8, tier) - 4);
}

/** Air force of the nation town c belongs to (every town of it). */
export function nationAir(civ: Civ, c: number): number {
  let air = 0;
  for (let k = 0; k < MAX_CITIES; k++) if (civ.alive[k] && (k === c || sameNation(civ, k, c))) air += civ.air[k];
  return air;
}

/**
 * How much the enemies of the Vorsk fear the Red Air, the Vorsk air force: 0 (no Vorsk air
 * force) to 0.6. It grows with the Red Air against the other side's own air force.
 */
export function redAirFear(civ: Civ, vorsk: number, enemy: number): number {
  if (civ.ruler[vorsk] !== People.Vorsk || civ.ruler[enemy] === People.Vorsk) return 0;
  const ra = nationAir(civ, vorsk);
  if (ra < 1) return 0;
  const ea = nationAir(civ, enemy);
  return Math.min(0.6, (ra / (ra + ea + 8)) * (0.8 + 0.1 * civ.era[vorsk]));
}

/** Tell the world when the Red Air goes to war (once per war). */
function announceRedAir(civ: Civ, w: War): void {
  if (w.dread) return;
  const vs = civ.ruler[w.a] === People.Vorsk ? w.a : civ.ruler[w.b] === People.Vorsk ? w.b : -1;
  if (vs < 0) return;
  const foe = vs === w.a ? w.b : w.a;
  const f = redAirFear(civ, vs, foe);
  if (f < 0.15) return;
  w.dread = true;
  civ.log("dread", `The Red Air rises over ${civ.name(vs)}. In ${civ.name(foe)} people hide in cellars and watch the sky in dread.`, vs, foe);
  for (const c of sideTowns(civ, w, vs === w.a ? 2 : 1)) civ.morale[c] = Math.max(0, civ.morale[c] - 0.15 * f);
}

/**
 * Keep both nations' armies in the field: every town sends soldiers to the front (and the
 * defenders to the field outside the town under attack), a few per round, up to what its army
 * can stand for. Fallen soldiers are replaced while the town still has an army.
 */
function muster(civ: Civ, w: War, perRound = 3): void {
  const { ents } = civ;
  const have = new Uint32Array(MAX_CITIES);
  const ships = new Uint8Array(MAX_CITIES);
  for (let i = 0; i < ents.hi; i++) {
    if (!ents.alive[i] || ents.role[i] !== Role.Soldier || ents.state[i] === 2) continue;
    const h = ents.home[i];
    if (h < 0 || h >= MAX_CITIES) continue;
    if (ents.species[i] === SHIP_SPECIES) {
      // A troop ship under way: its soldiers are already on their way.
      ships[h] = 1;
      have[h] = have[h] + ents.carry[i];
    } else have[h]++;
  }
  const front = landAt(civ, w.fx, w.fy, 3);
  for (let c = 0; c < MAX_CITIES; c++) {
    const side = sideOf(civ, w, c);
    if (!side) continue;
    // Every town fields a company; bigger armies field more (army strength is a few per town).
    const want = civ.army[c] < 0.5 ? 0 : onView(4 + civ.army[c] * 1.2, FIELD_SOFT);
    const n = Math.min(perRound, want - have[c]);
    if (n <= 0) continue;
    // A town on the front's land marches; one across the water sends a troop ship.
    if (townLand(civ, c) === front) {
      civ.spawnTroops(c, Role.Soldier, w.fx, w.fy, n, w.id);
      continue;
    }
    if (ships[c]) continue;
    const lane = seaLane(civ, w, c);
    if (!lane) continue;
    const W = civ.world.w;
    const id = ents.spawn(SHIP_SPECIES, (lane[0] % W) + 0.5, Math.floor(lane[0] / W) + 0.5);
    if (id < 0) continue;
    ents.role[id] = Role.Soldier;
    ents.home[id] = c;
    ents.tx[id] = w.id;
    ents.ty[id] = w.b;
    ents.carry[id] = Math.min(TROOPS_PER_SHIP, want - have[c]);
  }
}

export function endWar(civ: Civ, w: War, how: "conquest" | "exhaustion" | "treaty" | "ruin"): void {
  const i = civ.wars.indexOf(w);
  if (i < 0) return;
  civ.wars.splice(i, 1);
  // Everyone in the field goes home.
  for (let c = 0; c < MAX_CITIES; c++) if (civ.alive[c] && sideOf(civ, w, c)) civ.recallTroops(c, Role.Soldier);
  const { a, b } = w;
  if (how === "ruin" || !civ.alive[a] || !civ.alive[b]) return;
  if (how === "exhaustion") {
    civ.log("peace", `Exhausted, ${sideName(civ, w, 1)} and ${sideName(civ, w, 2)} laid down their arms.`, a, b);
    addFactor(civ, a, b, Factor.Events, 10, 80);
    addFactor(civ, b, a, Factor.Events, 10, 80);
    civ.politics.onWarEnd(a, b, how, -1);
  } else if (how === "treaty") {
    civ.log("peace", `${cap(sideName(civ, w, 1))} and ${sideName(civ, w, 2)} signed a treaty.`, a, b);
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
  if (victor === People.Vorsk) cruelToPrisoners(civ, a, b);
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

/** A town falls: razed and looted; the survivors flee to the victor's streets. */
function fallTown(civ: Civ, winner: number, loser: number): void {
  for (const r of [Res.Food, Res.Timber, Res.Ore, Res.Tools, Res.Goods]) {
    civ.res[winner * NR + r] += civ.res[loser * NR + r] * 0.6;
  }
  const camps = civ.ruler[winner] === People.Vorsk;
  // The Vorsk take no refugees, only prisoners, and work them in the frost camps.
  civ.pop[winner] += civ.pop[loser] * (camps ? 0.08 : 0.15);
  if (camps) {
    civ.prisoners += Math.round(civ.pop[loser] * 0.3);
    civ.log("cruelty", `The Vorsk marched the survivors of ${civ.name(loser)} north in chains; few will see the spring.`, winner, loser);
    shunCruelty(civ, winner);
  }
  civ.flags[loser] |= CityFlag.AtWar;
  const oldRuler = civ.ruler[loser];
  civ.destroyCity(loser);
  // The beaten nation mourns and remembers.
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c] || civ.ruler[c] !== oldRuler) continue;
    addFactor(civ, c, winner, Factor.History, -20, -80);
    civ.morale[c] = Math.max(0.2, civ.morale[c] - 0.1);
  }
  civ.morale[winner] = Math.min(1, civ.morale[winner] + 0.3);
}

/**
 * The town at the front falls to the side that won the round there. The war goes on to the
 * next town while the losers still have the will; when they break, the war is won.
 */
export function decide(civ: Civ, w: War, winner: number, loser: number): void {
  const lw = sideOf(civ, w, loser) as 1 | 2;
  if (!lw) {
    endWar(civ, w, "ruin");
    return;
  }
  const pol = civ.politics.polityOf(loser);
  const wpol = civ.politics.polityOf(winner);
  if (pol && pol === wpol) {
    endWar(civ, w, "ruin");
    conquer(civ, { ...w, a: winner, b: loser });
    return;
  }
  const loserName = sideName(civ, w, lw);
  const winnerName = sideName(civ, w, (3 - lw) as 1 | 2);
  const fallen = civ.name(loser);
  fallTown(civ, winner, loser);
  if (lw === 1) w.lostA++;
  else w.lostB++;
  // The beaten side's will takes the blow; a failed offensive breaks it at once.
  if (lw === 1) w.ma = 0;
  else w.mb -= 0.22;
  const left = sideTowns(civ, w, lw);
  const broken = lw === 1 || w.mb < 0.3 || !left.length;
  if (!broken && pickFront(civ, w)) {
    civ.log("conquest", `${fallen} has fallen to ${winnerName}! The armies of ${winnerName} march on ${civ.name(w.b)}.`, winner, w.b);
    return;
  }
  endWar(civ, w, "ruin");
  if (pol && left.length) pol.lostWarT = civ.tick;
  if (wpol) wpol.victoryT = civ.tick;
  const lost = lw === 1 ? w.lostA : w.lostB;
  civ.log(
    "conquest",
    left.length
      ? `${cap(winnerName)} won the war! ${fallen} lies in ashes; ${loserName} lost ${lost} town${lost > 1 ? "s" : ""} and sues for peace with ${left.length} left.`
      : `${cap(winnerName)} won the war! ${fallen} lies in ashes and ${loserName} is no more.`,
    winner,
    loser,
  );
}

/** Old saves: wars were between two towns. */
function migrate(civ: Civ, w: War): void {
  if (w.pa !== undefined) return;
  w.ca = w.a;
  w.cb = w.b;
  w.pa = civ.politics.cityPol[w.a] ?? -1;
  w.pb = civ.politics.cityPol[w.b] ?? -1;
  w.fx = civ.x[w.b];
  w.fy = civ.y[w.b];
  w.lostA = w.lostB = w.deadA = w.deadB = 0;
}

/** One round of every war: both whole nations, every town's soldiers and machines. */
export function stepWars(civ: Civ): void {
  for (const w of [...civ.wars]) {
    migrate(civ, w);
    // The front town gone (destroyed by a god, plague, or another war): find the next one.
    if (sideOf(civ, w, w.b) !== 2 || sideOf(civ, w, w.a) !== 1) {
      // A front town that emptied or burned while besieged counts as lost.
      if (!civ.alive[w.b] && civ.tick >= w.arrive) {
        w.lostB++;
        w.mb -= 0.15;
      } else if (!civ.alive[w.a]) w.lostA++;
      if (!pickFront(civ, w)) {
        const A = sideTowns(civ, w, 1).length;
        endWar(civ, w, "ruin");
        if (A || sideTowns(civ, w, 2).length) civ.log("peace", `With no towns left to fight over, the war of ${sideName(civ, w, A ? 1 : 2)} is over.`, A ? w.a : w.b);
        continue;
      }
    }
    const A = sideTowns(civ, w, 1);
    const B = sideTowns(civ, w, 2);
    muster(civ, w);
    const { a, b } = w;
    if (civ.tick < w.arrive) {
      w.ma -= 0.001;
      continue;
    }
    // The whole of both militaries: foot soldiers plus navies, air forces and armour.
    let atk = 0;
    const share = new Float32Array(A.length);
    A.forEach((c, k) => {
      const s = (civ.army[c] * attackMul(civ, c, b, w.naval && c === a) + forceAttack(civ, c, b)) * supplyOf(civ, c, b);
      share[k] = s;
      atk += s;
    });
    atk *= Math.max(0.1, w.ma);
    const dm = defenseMul(civ, b);
    let defRaw = allyAid(civ, w, b) + wardGuard(civ, b);
    const dshare = new Float32Array(B.length);
    B.forEach((c, k) => {
      const s = (civ.army[c] + forceDefense(civ, c)) * (c === b ? 1 : supplyOf(civ, c, b) * 0.8);
      dshare[k] = s;
      defRaw += s;
    });
    const def = defRaw * dm * Math.max(0.1, w.mb) + 1;
    const lossA = def * 0.035 + turretSiegeLoss(civ, b);
    const lossB = (atk * 0.035) / Math.max(1, dm * 0.6); // walls and woods shelter the defenders
    const sumA = share.reduce((x, y) => x + y, 0) || 1;
    const sumB = dshare.reduce((x, y) => x + y, 0) || 1;
    A.forEach((c, k) => takeLosses(civ, c, lossA * (share[k] / sumA)));
    B.forEach((c, k) => takeLosses(civ, c, lossB * (dshare[k] / sumB)));
    civ.pop[b] = Math.max(0.5, civ.pop[b] - Math.min(lossB * 0.5, civ.pop[b] * 0.01));
    let totA = 5;
    for (const c of A) totA += civ.army[c] + forceDefense(civ, c);
    let totB = 5 + wardGuard(civ, b);
    for (const c of B) totB += civ.army[c] + forceDefense(civ, c);
    // A battle takes a minute or two to decide (a round is one second).
    w.ma -= Math.min(0.009, 0.0025 + (lossA / totA) * 0.12);
    w.mb -= Math.min(0.009, 0.0025 + (lossB / totB) * 0.12);
    // The Red Air: the enemies of the Vorsk lose heart under its bombers.
    if (civ.ruler[a] === People.Vorsk) w.mb -= 0.004 * redAirFear(civ, a, b);
    else if (civ.ruler[b] === People.Vorsk) w.ma -= 0.004 * redAirFear(civ, b, a);
    announceRedAir(civ, w);
    w.siege += Math.min(0.012, Math.max(0, (atk - def) / def) * 0.012);
    for (const c of A) civ.morale[c] = Math.max(0, Math.min(civ.morale[c], w.ma + 0.2));
    for (const c of B) civ.morale[c] = Math.max(0, Math.min(civ.morale[c], w.mb + 0.2));
    if (PEOPLES[civ.ruler[a]].war.style === "fire") burn(civ, a, b);
    const old = civ.tick - w.start > TICKS_PER_YEAR * WAR_YEARS;
    if (w.siege >= 1) decide(civ, w, a, b);
    else if (w.mb < 0.2 && w.mb <= w.ma) {
      w.mb = Math.min(w.mb, 0.25);
      decide(civ, w, a, b);
    } else if (w.ma < 0.2) decide(civ, w, b, a);
    else if (old) {
      // A long war is settled by whoever still has the stronger hand.
      const sa = sumA * w.ma * (1 + w.siege);
      const sb = sumB * w.mb * dm;
      if (sa > sb) {
        w.mb = 0;
        decide(civ, w, a, b);
      } else decide(civ, w, b, a);
    }
  }
}

/** A soldier fell in battle: count it for the war it was fighting. */
export function countFallen(civ: Civ, home: number): void {
  const r = warOf(civ, home);
  if (!r) return;
  if (r.side === 1) r.w.deadA++;
  else r.w.deadB++;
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
    releaseWoodcutters(civ, x, y, x + 1, y + 1);
    civ.feltNear(a, x, y, 1.5);
    return;
  }
}

/** Hungry warlike cities (and Dunewalker riders) raid weak neighbours. */
export function tryRaid(civ: Civ, a: number, starving: boolean): void {
  if (civ.tick < civ.raidT[a] || civ.pop[a] < 15 || civ.ruler[a] === People.Gloamkin || civ.ruler[a] === People.Xyl) return;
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

/**
 * The Vorsk are cruel to their prisoners: a conquered town loses its soldiers and many of its
 * men to the frost camps, its streets seethe, and every other nation thinks the worse of them.
 */
export function cruelToPrisoners(civ: Civ, a: number, b: number): void {
  const taken = Math.round(civ.pop[b] * 0.15);
  civ.pop[b] -= taken;
  civ.prisoners += taken;
  civ.unrest[b] = Math.min(1, civ.unrest[b] + 0.2);
  civ.happiness[b] = Math.max(0, civ.happiness[b] - 0.25);
  civ.log("cruelty", `In ${civ.name(b)} the Vorsk hanged the garrison and sent ${taken} prisoners to the frost camps.`, a, b);
  shunCruelty(civ, a);
}

/** News of Vorsk cruelty spreads: every other people sours on them a little. */
function shunCruelty(civ: Civ, a: number): void {
  for (let c = 0; c < MAX_CITIES; c++) {
    if (!civ.alive[c] || civ.ruler[c] === People.Vorsk) continue;
    addFactor(civ, c, a, Factor.Events, -10, -60);
  }
}

