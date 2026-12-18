/**
 * Civilization core: cities (struct-of-arrays), economy, settler bands, trade routes, the
 * chronicle, divine actions, and the views sent to the UI. Relations live in relations.ts, war and
 * raids in war.ts, folk movement in folk.ts. Deterministic: all randomness from `rng`.
 */
import { PEOPLES, People, extra, placeName, rulerAge, rulerName, seafaring } from "../../content/peoples";
import { ANIMAL, ANIMAL_LIST, variantOf } from "../../content/animals";
import { habitatOk } from "../agents";
import { folkSpecies, CARAVAN_SPECIES, SHIP_SPECIES } from "../../content/species";
import { TICKS_PER_SEASON, TICKS_PER_YEAR, seasonOf } from "../calendar";
import { Feature, Ground } from "../constants";
import type { Rng } from "../rng";
import { Cover } from "../seasons";
import type { EntityPool, World } from "../world";
import { Job, newPerson, personInfo, pickJob, releaseWoodcutters, ST_INDOORS, ST_REST, walkerCap } from "./people";
import { checkSite, clearOf, cornerIsland, DIST_SCALE, MIN_CITY_DIST, SITE_SCALE, TOWN_R, searchSite, type CityPos } from "./founding";
import { areaYield, coastNear, fellsTrees, folkPassable, nearestLand, walkable } from "./land";
import { PathFinder, landCost, seaCost } from "./path";
import { cornerIslands } from "../worldgen";
import { pairKey, updateRelationsRow, addFactor, resetPair } from "./relations";
import {
  CityFlag, GOV_ACTS, type CityInfo, type GovInfo, type EntityInfo, type PolityView, type CityView, type CivEvent, type CivView, type RankRow, type DivineAct, Factor, FACTOR_NAMES,
  MAX_CITIES, NF, NR, RES_NAMES, Res, RelTier, Role, TIER_NAMES,
} from "./types";
import { COURT_PERIOD, tendCourts } from "./court";
import { declareWar, endWar, sideName, sideOf, stepRaids, stepWars, tryRaid, type Raid, type War, warBetween, warOf } from "./war";
import { stepFolk } from "./folk";
import { MIL_SCALE, MUSTER_PERIOD, leaderDrive, baseRects, growForces, militaryOf, muster, stepForces, updateEras } from "./military";
import { GLOAM_POP_MUL, citizenSpecies, gloamSeason, isGloam, stepTurrets, turretCount } from "./gloam";
import { AUTHORITARIAN, DEMOCRATIC, FACTIONS, GOV_TYPES, Politics, STAGE_NAMES, govTitle, type PolEnv } from "./gov";
import { REP, DOMINANT, partyDef, wingDef, houseTotals, senateTotals, citizenParty } from "./republic";
import { staticAttitude } from "../../content/peoples";
import { buildingInfo, clearBuildings, effects, stepBuild } from "./buildings";

/** Each city runs its economy once per this many ticks (staggered by slot). */
export const CITY_PERIOD = 30;
/** Each city's attitudes are rebuilt once per this many ticks. */
export const RELATION_PERIOD = 60;
export const MAX_ROUTES = 96;
export const MAX_ROUTES_PER_CITY = 3;
/** Food eaten per person per city update. */
export const FOOD_PER_POP = 0.012;
// Room to keep growing for a long time: births are a slow world-wide budget, so caps are rarely reached.
export const BASE_MAX_POP = 1260;
/** Growth speed past a town's comfortable size (a share of normal): towns never stop growing. */
export const OVERFLOW_ROOM = 0.12;
/** Size tiers past the capital: a great city (6) and a metropolis (7). */
export const GREAT_CITY_POP = 450;
export const METROPOLIS_POP = 850;
/** Past this a Vorsk metropolis becomes an Iron Capital (tier 8), the largest towns of all. */
export const IRON_CAPITAL_POP = 1500;
/** The Vorsk build their cities to twice the usual size. */
export const VORSK_POP_MUL = 2;
/** Births across the whole world: this many people per window (3 minutes at normal speed). */
export const BIRTHS_PER_WINDOW = 75;
export const BIRTH_WINDOW = 5400;
/** Extra births each window for the three best-ranked countries. */
export const RANK_BONUS = [15, 10, 9];
/** Country rankings are refreshed this often. */
export const RANK_PERIOD = 300;
const LAND_TRADE_RANGE = 60 * DIST_SCALE;
const SEA_TRADE_RANGE = 140 * DIST_SCALE;

export interface Route {
  id: number;
  a: number;
  b: number;
  sea: boolean;
  path: Int32Array;
  carrier: number;
  trips: number;
}

/** Voyagers set down within this many tiles of a town join it rather than found their own. */
export const JOIN_R = 26;
/** Ticks after which a wandering band joins the nearest town. */
export const BAND_GIVE_UP = TICKS_PER_YEAR * 1.5;

export interface Band {
  id: number;
  people: number;
  from: number;
  x: number;
  y: number;
  start: number;
  members: number;
}

export interface HistoryEntry {
  tick: number;
  text: string;
}

/** Species each people raises (from animals.json keptBy). */
const LIVESTOCK_BY_PEOPLE: number[][] = PEOPLES.map((p) => ANIMAL_LIST.filter((a) => a.keptBy?.includes(p.key)).map((a) => a.id));

export class Civ {
  readonly cap = MAX_CITIES;
  /** Fallen cities (drawn as ruins). */
  ruins: { x: number; y: number; people: number; tier: number; burned: boolean; tick: number; v: number }[] = [];
  // ---- cities (SoA) ----
  readonly alive = new Uint8Array(MAX_CITIES);
  /** Culture of the inhabitants (founding people). */
  readonly people = new Uint8Array(MAX_CITIES);
  /** People that rules the city (differs after conquest). */
  readonly ruler = new Uint8Array(MAX_CITIES);
  readonly blended = new Uint8Array(MAX_CITIES);
  readonly x = new Float32Array(MAX_CITIES);
  readonly y = new Float32Array(MAX_CITIES);
  /** Dunewalker camps: [home camp, seasonal camp] positions. */
  readonly campX = new Float32Array(MAX_CITIES * 2);
  readonly campY = new Float32Array(MAX_CITIES * 2);
  readonly pop = new Float32Array(MAX_CITIES);
  readonly happiness = new Float32Array(MAX_CITIES);
  readonly unrest = new Float32Array(MAX_CITIES);
  readonly army = new Float32Array(MAX_CITIES);
  readonly morale = new Float32Array(MAX_CITIES);
  readonly tier = new Uint8Array(MAX_CITIES);
  /** Finished buildings (one bit per BUILDINGS entry), the project under way (+1; 0 none) and its progress. */
  readonly built = new Uint32Array(MAX_CITIES);
  readonly buildKind = new Uint8Array(MAX_CITIES);
  readonly buildDone = new Float32Array(MAX_CITIES);
  readonly res = new Float32Array(MAX_CITIES * NR);
  readonly prod = new Float32Array(MAX_CITIES * NR);
  readonly leader = new Uint8Array(MAX_CITIES);
  readonly leaderAge = new Float32Array(MAX_CITIES);
  readonly leaderLife = new Float32Array(MAX_CITIES);
  readonly leaderSeed = new Uint32Array(MAX_CITIES);
  readonly nameSeed = new Uint32Array(MAX_CITIES);
  readonly founded = new Int32Array(MAX_CITIES);
  readonly blessT = new Int32Array(MAX_CITIES);
  readonly curseT = new Int32Array(MAX_CITIES);
  readonly raidedT = new Int32Array(MAX_CITIES).fill(-1e9);
  readonly expandT = new Int32Array(MAX_CITIES);
  readonly raidT = new Int32Array(MAX_CITIES);
  /** Castaways taken in (Gloamkin towns). */
  readonly castaways = new Float32Array(MAX_CITIES);
  /** How strongly each city is growing (room, food, safety); shares out the world's births. */
  readonly birthW = new Float32Array(MAX_CITIES);
  /** Countries ranked by GDP, population and military (refreshed every RANK_PERIOD ticks). */
  rankings: RankRow[] = [];
  /** People born since the world began (births only, not migrants). */
  born = 0;
  /** Prisoners the Vorsk have taken to their frost camps (sim/civ/war.ts cruelToPrisoners). */
  prisoners = 0;
  /** Walker navigation (folk.ts): progress toward the current target and a detour around obstacles. */
  readonly navStuck: Uint16Array;
  readonly navBest: Float32Array;
  readonly navTx: Float32Array;
  readonly navTy: Float32Array;
  readonly navDx: Float32Array;
  readonly navDy: Float32Array;
  readonly navOn: Uint8Array;
  readonly navIdle: Uint16Array;
  /** Hostile marchers shot by a town's turrets. */
  readonly turretKills = new Int32Array(MAX_CITIES);
  /** Turret bolts fired this tick (sx, sy, tx, ty)…, drained by the engine into effects. */
  shots: number[] = [];
  /** Shells and bombs this tick (kind, sx, sy, tx, ty)…, drained by the engine into effects. */
  booms: number[] = [];
  /** Navy, air force and armour strength, research and military era (sim/civ/military.ts). */
  readonly navy = new Float32Array(MAX_CITIES);
  readonly air = new Float32Array(MAX_CITIES);
  readonly armor = new Float32Array(MAX_CITIES);
  readonly tech = new Float32Array(MAX_CITIES);
  readonly era = new Uint8Array(MAX_CITIES);
  /** 0–1: how well the city's country is run for war (wealth, order, research, size, peace); great powers ≥ 0.5. */
  readonly power = new Float32Array(MAX_CITIES);
  /** Military bases (anchor tile or -1; sim/civ/bases.ts). baseDir: bit 0 runway along y, bits 1-2 pier direction. */
  readonly airBase = new Int32Array(MAX_CITIES).fill(-1);
  readonly armyBase = new Int32Array(MAX_CITIES).fill(-1);
  readonly navyBase = new Int32Array(MAX_CITIES).fill(-1);
  readonly baseDir = new Uint8Array(MAX_CITIES);
  /** Sea lanes between harbours for warships (rebuilt on demand; not saved). */
  readonly lanes = new Map<number, number[]>();
  /** Whether a harbour tile opens onto real sea (sim/civ/military.ts openSea; not saved). */
  readonly seaOk = new Map<number, boolean>();
  readonly harbor = new Int32Array(MAX_CITIES).fill(-1);
  readonly dir = new Uint8Array(MAX_CITIES);
  readonly flags = new Uint8Array(MAX_CITIES);
  readonly citizens = new Uint16Array(MAX_CITIES);
  // ---- relations (directional a→b) ----
  readonly factors = new Float32Array(MAX_CITIES * MAX_CITIES * NF);
  readonly score = new Float32Array(MAX_CITIES * MAX_CITIES);
  readonly pairTier = new Int8Array(MAX_CITIES * MAX_CITIES);
  /** Recent trade value between a and b (symmetric, decays each season). */
  readonly tradeVol = new Float32Array(MAX_CITIES * MAX_CITIES);
  /** Mana bought by b from Ashborn seller a. */
  readonly magicBought = new Float32Array(MAX_CITIES * MAX_CITIES);
  /** Trees felled by b near a's woods. */
  readonly felled = new Float32Array(MAX_CITIES * MAX_CITIES);
  // ---- lists ----
  wars: War[] = [];
  raids: Raid[] = [];
  routes: Route[] = [];
  bands: Band[] = [];
  history = new Map<number, HistoryEntry[]>();
  chronicle: CivEvent[] = [];
  private fresh: CivEvent[] = [];
  pathQueue: { a: number; b: number; sea: boolean }[] = [];
  nextId = 1;
  version = 0;
  tick = 0;
  /** Static attitudes between peoples (cached). */
  readonly attitude: number[][];
  private pf: PathFinder | null = null;
  private readonly tmp = new Float32Array(NR);

  readonly politics: Politics;

  constructor(readonly world: World, readonly ents: EntityPool, readonly rng: Rng) {
    const n = ents.x.length;
    this.navStuck = new Uint16Array(n);
    this.navBest = new Float32Array(n);
    this.navTx = new Float32Array(n);
    this.navTy = new Float32Array(n);
    this.navDx = new Float32Array(n);
    this.navDy = new Float32Array(n);
    this.navOn = new Uint8Array(n);
    this.navIdle = new Uint16Array(n);
    this.attitude = PEOPLES.map((_, a) => PEOPLES.map((__, b) => staticAttitude(a, b).total));
    this.politics = new Politics(this.polEnv(), world.seed ^ 0x5eed);
  }

  /** The world as the politics system sees it. */
  private polEnv(): PolEnv {
    const civ = this;
    return {
      get tick() {
        return civ.tick;
      },
      alive: (c) => !!civ.alive[c],
      people: (c) => civ.people[c],
      ruler: (c) => civ.ruler[c],
      pop: (c) => civ.pop[c],
      maxPop: (c) => civ.maxPop(c),
      happiness: (c) => civ.happiness[c],
      unrest: (c) => civ.unrest[c],
      foodSecurity: (c) => Math.min(1, civ.res[c * NR + Res.Food] / (civ.pop[c] * 0.15 + 1)),
      wealth: (c) => Math.min(1, civ.res[c * NR + Res.Goods] / (civ.pop[c] * 1.5 + 10)),
      atWar: (c) => !!warOf(civ, c),
      starving: (c) => (civ.flags[c] & CityFlag.Starving) !== 0,
      blended: (c) => !!civ.blended[c],
      cityName: (c) => civ.name(c),
      log: (kind, text, a, b) => civ.log(kind, text, a, b),
      newLeader: (c, warlike) => civ.newLeader(c, false, warlike),
      leaderName: (c) => civ.leaderName(c),
      flee: (c, n) => civ.refugees(c, n),
      // People die only in war (and by the god's hand): a plague brings sickness and grief,
      // not deaths.
      plague: (c, frac) => {
        civ.happiness[c] = Math.max(0, civ.happiness[c] - frac);
        civ.unrest[c] = Math.min(1, civ.unrest[c] + frac * 0.5);
      },
    };
  }

  /** n people of city c would flee their state: they stay, and unrest rises (no one is lost outside war). */
  refugees(c: number, n: number): void {
    if (n <= 0) return;
    // A town's people are only ever lost in war: would-be refugees stay home, bitter.
    this.unrest[c] = Math.min(1, this.unrest[c] + Math.min(0.3, n / Math.max(10, this.pop[c])));
  }

  get pathfinder(): PathFinder {
    this.pf ??= new PathFinder(this.world);
    return this.pf;
  }

  // ------------------------------------------------------------------ helpers
  name(c: number): string {
    return placeName(this.people[c], this.nameSeed[c]);
  }

  /** "the Greenfolk of Elmwick" */
  label(c: number): string {
    return `the ${PEOPLES[this.ruler[c]].name} of ${this.name(c)}`;
  }

  /**
   * A new town's name seed. A people with chosen names (`phonemes.named`) gives the first one no
   * living town of theirs holds; after that a random seed (never one of the reserved low seeds).
   */
  freshNameSeed(people: number, c: number): number {
    const named = PEOPLES[people].phonemes.named;
    const seed = this.rng.nextU32();
    if (!named) return seed;
    for (let i = 0; i < named.length; i++) {
      let used = false;
      for (let k = 0; k < MAX_CITIES; k++) {
        if (k !== c && this.alive[k] && this.people[k] === people && this.nameSeed[k] === i) used = true;
      }
      if (!used) return i;
    }
    return Math.max(seed, named.length);
  }

  leaderName(c: number): string {
    return rulerName(this.ruler[c], this.leaderSeed[c]);
  }

  leaderArch(c: number) {
    const L = PEOPLES[this.ruler[c]].leaders;
    return L[this.leader[c] % L.length];
  }

  radius(c: number): number {
    return 3 + this.tier[c];
  }

  /**
   * A town's comfortable size. It is not a limit: towns grow past it (more slowly) and work
   * their land harder to feed everyone (see `intensity`).
   */
  maxPop(c: number): number {
    return BASE_MAX_POP * extra(PEOPLES[this.people[c]], "settlement") * (isGloam(this, c) ? GLOAM_POP_MUL : 1) * (this.people[c] === People.Vorsk ? VORSK_POP_MUL : 1);
  }

  /** How hard a town past its comfortable size works its land: greenhouses, terraces, more hands. */
  intensity(c: number): number {
    return Math.max(1, this.pop[c] / this.maxPop(c));
  }

  dist(a: number, b: number): number {
    return Math.hypot(this.x[a] - this.x[b], this.y[a] - this.y[b]);
  }

  cityCount(): number {
    let n = 0;
    for (let c = 0; c < MAX_CITIES; c++) n += this.alive[c];
    return n;
  }

  positions(except = -1): CityPos[] {
    const out: CityPos[] = [];
    for (let c = 0; c < MAX_CITIES; c++) if (this.alive[c] && c !== except) out.push({ x: this.x[c], y: this.y[c] });
    for (const b of this.bands) out.push({ x: b.x, y: b.y });
    for (const r of baseRects(this)) out.push({ x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2, rect: r });
    return out;
  }

  pairScore(a: number, b: number): number {
    return (this.score[a * MAX_CITIES + b] + this.score[b * MAX_CITIES + a]) / 2;
  }

  tierBetween(a: number, b: number): RelTier {
    return this.pairTier[a * MAX_CITIES + b] as RelTier;
  }

  cityAt(x: number, y: number, maxD: number): number {
    let best = -1;
    let bd = maxD;
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c]) continue;
      const d = Math.hypot(this.x[c] - x, this.y[c] - y);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /** Record an event in the chronicle, the UI feed and (for pairs) the pair history. */
  log(kind: string, text: string, a?: number, b?: number): void {
    const ev: CivEvent = { tick: this.tick, kind, text, a, b };
    if (a !== undefined) {
      ev.x = this.x[a];
      ev.y = this.y[a];
    }
    this.chronicle.push(ev);
    if (this.chronicle.length > 400) this.chronicle.splice(0, this.chronicle.length - 400);
    this.fresh.push(ev);
    if (this.fresh.length > 60) this.fresh.shift();
    if (a !== undefined && b !== undefined) this.addHistory(a, b, text);
    this.version++;
  }

  addHistory(a: number, b: number, text: string): void {
    const k = pairKey(a, b);
    let h = this.history.get(k);
    if (!h) {
      h = [];
      this.history.set(k, h);
    }
    h.push({ tick: this.tick, text });
    if (h.length > 10) h.shift();
  }

  drainEvents(): CivEvent[] {
    const f = this.fresh;
    this.fresh = [];
    return f;
  }

  // ------------------------------------------------------------------ founding
  /** Found a city now. Returns its slot or -1. */
  foundCity(people: number, x: number, y: number, pop: number, from = -1): number {
    let c = -1;
    for (let k = 0; k < MAX_CITIES; k++) {
      if (!this.alive[k]) {
        c = k;
        break;
      }
    }
    if (c < 0) return -1;
    const { world } = this;
    this.alive[c] = 1;
    this.people[c] = people;
    this.ruler[c] = people;
    this.blended[c] = 0;
    this.x[c] = Math.floor(x) + 0.5;
    this.y[c] = Math.floor(y) + 0.5;
    this.pop[c] = pop;
    this.happiness[c] = 0.6;
    this.unrest[c] = 0;
    this.army[c] = pop * 0.1 * MIL_SCALE;
    this.navy[c] = this.air[c] = this.armor[c] = this.tech[c] = 0;
    this.era[c] = 0;
    this.power[c] = 0;
    this.airBase[c] = this.armyBase[c] = this.navyBase[c] = -1;
    this.baseDir[c] = 0;
    this.morale[c] = 1;
    this.tier[c] = 1;
    clearBuildings(this, c);
    this.res.fill(0, c * NR, c * NR + NR);
    this.prod.fill(0, c * NR, c * NR + NR);
    this.res[c * NR + Res.Food] = pop * 0.3 + 6;
    this.res[c * NR + Res.Timber] = 4;
    this.nameSeed[c] = this.freshNameSeed(people, c);
    this.newLeader(c, false);
    this.founded[c] = this.tick;
    this.blessT[c] = 0;
    this.curseT[c] = 0;
    this.raidedT[c] = -1e9;
    this.castaways[c] = 0;
    this.turretKills[c] = 0;
    this.expandT[c] = this.tick + TICKS_PER_YEAR * 2;
    this.raidT[c] = this.tick + TICKS_PER_YEAR;
    this.citizens[c] = 0;
    const coast = coastNear(world, Math.floor(x), Math.floor(y), 6);
    this.harbor[c] = coast.d <= 6 ? coast.idx : -1;
    this.dir[c] = coast.d <= 6 ? coast.dir : 0;
    this.campX[c * 2] = this.x[c];
    this.campY[c * 2] = this.y[c];
    this.campX[c * 2 + 1] = this.x[c];
    this.campY[c * 2 + 1] = this.y[c];
    if (people === People.Dunewalkers) {
      // A second, seasonal camp a short ride away (by the nearest good water).
      const alt = searchSite(world, [], people, x, y, 4, 9, true, 1);
      if (alt) {
        this.campX[c * 2 + 1] = alt.x;
        this.campY[c * 2 + 1] = alt.y;
      }
    }
    for (let k = 0; k < MAX_CITIES; k++) resetPair(this, c, k);
    for (const key of [...this.history.keys()]) {
      if (Math.floor(key / MAX_CITIES) === c || key % MAX_CITIES === c) this.history.delete(key);
    }
    this.updateTier(c);
    this.politics.onFound(c);
    // Building on a ruin clears it.
    this.ruins = this.ruins.filter((r) => Math.hypot(r.x - x, r.y - y) > 4);
    this.log("found", from >= 0
      ? `Settlers from ${this.name(from)} founded ${this.name(c)}, a new ${PEOPLES[people].name} ${TIER_NAMES[1].toLowerCase()}.`
      : `The ${PEOPLES[people].name} founded ${this.name(c)}.`, c);
    return c;
  }

  newLeader(c: number, announce = true, warlike = -1): void {
    const P = PEOPLES[this.ruler[c]];
    if (warlike >= 0) {
      // Pick the archetype closest to the requested temperament (regimes shape their rulers).
      let best = 0;
      for (let i = 1; i < P.leaders.length; i++) if (Math.abs(P.leaders[i].aggression - warlike) < Math.abs(P.leaders[best].aggression - warlike)) best = i;
      this.leader[c] = best;
      this.rng.next();
    } else this.leader[c] = this.rng.int(P.leaders.length);
    this.leaderSeed[c] = this.rng.nextU32();
    this.leaderAge[c] = this.ruler[c] === People.Vorsk ? rulerAge(People.Vorsk, this.rng.int(8)) : 25 + this.rng.int(20);
    this.leaderLife[c] = 55 + this.rng.int(30);
    if (announce) this.log("leader", `${this.leaderName(c)} became ${this.leaderArch(c).title} of ${this.name(c)}.`, c);
  }

  /** Place one band per people at its best site on a fresh world. */
  seedPeoples(bandPop = 14): void {
    const { world } = this;
    const step = Math.max(2, Math.round(world.w / 64));
    for (let p = 0; p < PEOPLES.length; p++) {
      const all = this.positions();
      let site = searchSite(world, all, p, world.w / 2, world.h / 2, 0, world.w, false, step);
      site ??= searchSite(world, all, p, world.w / 2, world.h / 2, 0, world.w, true, step);
      if (!site) continue;
      const c = this.foundCity(p, site.x, site.y, bandPop);
      if (c >= 0) for (let k = 0; k < 4; k++) this.spawnCitizen(c);
    }
  }

  /**
   * A settler band of `people` appears at (x, y) and looks for a home. Voyagers set down inside
   * an established nation (near one of its towns) join that town at once and take up a trade.
   */
  spawnBand(people: number, x: number, y: number, members = 5, from = -1): number[] {
    const { world } = this;
    if (people === People.Xyl) [x, y] = this.xylLanding(x, y, from);
    const host = from < 0 ? this.nearestCity(x, y, JOIN_R) : -1;
    let site = searchSite(world, this.positions(), people, x, y, 0, 26 * SITE_SCALE, false, 3);
    site ??= searchSite(world, this.positions(), people, x, y, 0, 40 * SITE_SCALE, false, 4);
    site ??= searchSite(world, this.positions(), people, x, y, 0, 18 * SITE_SCALE, true, 3);
    const band: Band = {
      id: this.nextId++, people, from, x: site ? site.x : x, y: site ? site.y : y, start: this.tick, members,
    };
    this.bands.push(band);
    const ids: number[] = [];
    for (let k = 0; k < members * 4 && ids.length < members; k++) {
      const sx = x + this.rng.range(-1.2, 1.2);
      const sy = y + this.rng.range(-1.2, 1.2);
      if (!folkPassable(world, people, sx, sy)) continue;
      const id = this.ents.spawn(folkSpecies(people), sx, sy);
      if (id < 0) break;
      this.ents.role[id] = Role.Settler;
      newPerson(this, id, Role.Settler, -1);
      this.ents.home[id] = band.id;
      this.ents.tx[id] = band.x;
      this.ents.ty[id] = band.y;
      ids.push(id);
    }
    band.members = ids.length;
    if (!ids.length) this.bands.pop();
    else if (host >= 0 || !site) {
      // In a nation's lands, or nowhere left to found a town: join the nearest town instead.
      const c = host >= 0 ? host : this.nearestCity(x, y, Infinity);
      if (c >= 0) this.joinBand(band, c);
    }
    this.version++;
    return ids;
  }

  /**
   * Where a Xyl band comes down: on the corner island they were sent to or set down nearest,
   * else (no room left there) on the nearest corner island that still has room. They arrive
   * from the sky, so the sea between is no barrier.
   */
  private xylLanding(x: number, y: number, from: number): [number, number] {
    // A band from a Xyl town looks first on its own island (the nearest), then the others.
    const { world } = this;
    const isles = cornerIslands(world.w, world.h);
    const here = cornerIsland(world, x, y);
    const order = isles.map((_, k) => k).sort((a, b) => Math.hypot(isles[a].x - x, isles[a].y - y) - Math.hypot(isles[b].x - x, isles[b].y - y));
    if (here >= 0 && from < 0) return [x, y];
    for (const k of order) {
      const s = searchSite(world, this.positions(), People.Xyl, isles[k].x, isles[k].y, 0, isles[k].r * 1.3, false, 2);
      if (s) return [s.x, s.y];
    }
    return [isles[order[0]].x, isles[order[0]].y];
  }

  /** The living city nearest (x, y) within `r` tiles, or -1. */
  nearestCity(x: number, y: number, r: number): number {
    let best = -1;
    let bd = r;
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c]) continue;
      const d = Math.hypot(this.x[c] - x, this.y[c] - y);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  /** A band gives up founding its own town and joins city c: every member becomes a townsperson with a trade. */
  joinBand(band: Band, c: number): void {
    const k = this.bands.indexOf(band);
    if (k >= 0) this.bands.splice(k, 1);
    const { ents } = this;
    let n = 0;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i] !== Role.Settler || ents.home[i] !== band.id) continue;
      ents.role[i] = Role.Citizen;
      ents.home[i] = c;
      ents.foe[i] = -1;
      ents.job[i] = pickJob(this, c, i);
      ents.state[i] = ST_REST;
      ents.timer[i] = 0;
      n++;
    }
    if (n) {
      this.pop[c] += n;
      const who = PEOPLES[band.people].name;
      this.log("migrate", band.people === this.people[c] ? `${n} ${who} settlers join ${this.name(c)}.` : `${n} ${who} voyagers settle in ${this.name(c)} and take up its trades.`, c);
    }
    this.version++;
  }

  bandById(id: number): Band | undefined {
    return this.bands.find((b) => b.id === id);
  }

  /** A band member reached the target: found the city if the site still holds, else look again. */
  arriveBand(band: Band, ex: number, ey: number): void {
    const desperate = this.tick - band.start > TICKS_PER_YEAR * 2;
    const others = this.positions().filter((p) => p.x !== band.x || p.y !== band.y);
    const check = checkSite(this.world, others, band.people, band.x, band.y, desperate);
    if (!check.ok) {
      const site = searchSite(this.world, others, band.people, ex, ey, 0, 24 * SITE_SCALE, desperate, 3);
      if (site) {
        band.x = site.x;
        band.y = site.y;
      } else if (this.tick - band.start > TICKS_PER_YEAR / 2) {
        // No free land left within reach: rather than wander for ever, join the nearest town.
        const c = this.nearestCity(ex, ey, Infinity);
        if (c >= 0) {
          this.joinBand(band, c);
          return;
        }
      } else {
        band.x = Math.max(2, Math.min(this.world.w - 3, ex + this.rng.range(-15, 15) * SITE_SCALE));
        band.y = Math.max(2, Math.min(this.world.h - 3, ey + this.rng.range(-15, 15) * SITE_SCALE));
      }
      this.retargetBand(band);
      return;
    }
    this.bands.splice(this.bands.indexOf(band), 1);
    const c = this.foundCity(band.people, band.x, band.y, band.members * 2 + 4, band.from);
    if (c < 0) return;
    const { ents } = this;
    for (let i = 0; i < ents.hi; i++) {
      if (ents.alive[i] && ents.role[i] === Role.Settler && ents.home[i] === band.id) {
        ents.role[i] = Role.Citizen;
        ents.home[i] = c;
        ents.timer[i] = 0;
      }
    }
  }

  retargetBand(band: Band): void {
    const { ents } = this;
    for (let i = 0; i < ents.hi; i++) {
      if (ents.alive[i] && ents.role[i] === Role.Settler && ents.home[i] === band.id) {
        ents.tx[i] = band.x;
        ents.ty[i] = band.y;
      }
    }
  }

  spawnCitizen(c: number): number {
    const { world } = this;
    const R = TOWN_R[Math.max(1, Math.min(8, this.tier[c]))] * 0.7;
    for (let k = 0; k < 8; k++) {
      const sx = this.x[c] + this.rng.range(-R, R);
      const sy = this.y[c] + this.rng.range(-R, R) * 0.8;
      if (!folkPassable(world, this.people[c], sx, sy)) continue;
      const id = this.ents.spawn(citizenSpecies(this, c), sx, sy);
      if (id < 0) return -1;
      this.ents.role[id] = Role.Citizen;
      this.ents.home[id] = c;
      newPerson(this, id, Role.Citizen, c);
      this.citizens[c]++;
      return id;
    }
    return -1;
  }

  /** Spawn soldiers or raiders from city a heading to (tx, ty). */
  spawnTroops(a: number, role: Role, tx: number, ty: number, n: number, warId = 0, ship = false, from?: { x: number; y: number }): void {
    for (let k = 0; k < n * 4 && n > 0; k++) {
      // From the town (or, landing from a troop ship, from the beach).
      const sx = (from ? from.x : this.x[a]) + this.rng.range(-2, 2);
      const sy = (from ? from.y : this.y[a]) + this.rng.range(-2, 2);
      const sp = ship ? SHIP_SPECIES : folkSpecies(this.people[a]);
      if (!ship && !folkPassable(this.world, this.people[a], sx, sy)) continue;
      const id = this.ents.spawn(sp, ship ? this.harborX(a) : sx, ship ? this.harborY(a) : sy);
      if (id < 0) return;
      this.ents.role[id] = role;
      this.ents.home[id] = a;
      if (!ship) newPerson(this, id, role, a);
      this.ents.tx[id] = ship ? warId : tx + this.rng.range(-2, 2);
      this.ents.ty[id] = ship ? -1 : ty + this.rng.range(-2, 2);
      n--;
    }
  }

  /** Whether someone of city c's people can stand at (x, y). */
  passable(c: number, x: number, y: number): boolean {
    return folkPassable(this.world, this.people[c], x, y);
  }

  /** Living towns on one side of a war (for the view). */
  sideList(w: War, side: 1 | 2): number[] {
    const out: number[] = [];
    for (let c = 0; c < MAX_CITIES; c++) if (this.alive[c] && sideOf(this, w, c) === side) out.push(c);
    return out;
  }

  atWar(c: number): boolean {
    return !!warOf(this, c);
  }

  harborX(c: number): number {
    return this.harbor[c] >= 0 ? (this.harbor[c] % this.world.w) + 0.5 : this.x[c];
  }

  harborY(c: number): number {
    return this.harbor[c] >= 0 ? Math.floor(this.harbor[c] / this.world.w) + 0.5 : this.y[c];
  }

  /** Send all troops of city `a` with `role` home (they despawn on arrival). */
  recallTroops(a: number, role: Role, warId = -1): void {
    const { ents } = this;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i] !== role || ents.home[i] !== a) continue;
      if (warId >= 0 && ents.species[i] === SHIP_SPECIES && ents.tx[i] !== warId) continue;
      ents.state[i] = 2; // returning
      if (ents.species[i] !== SHIP_SPECIES) {
        ents.tx[i] = this.x[a];
        ents.ty[i] = this.y[a];
      }
    }
  }

  // ------------------------------------------------------------------ main step
  step(tick: number): void {
    this.tick = tick;
    if (tick % CITY_PERIOD === 0) {
      this.recount();
      this.births();
    }
    if (tick % RANK_PERIOD === 45) this.rank();
    if (tick > 0 && tick % BIRTH_WINDOW === 0) this.rankBonus();
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c]) continue;
      if ((tick + c) % CITY_PERIOD === 0) this.updateCity(c);
      if ((tick + c * 3) % RELATION_PERIOD === 0) updateRelationsRow(this, c);
      if ((tick + c * 13) % TICKS_PER_SEASON === 0) this.seekTrade(c);
    }
    if (tick % CITY_PERIOD === 15) {
      stepWars(this);
      stepRaids(this);
    }
    stepTurrets(this);
    if (tick % TICKS_PER_SEASON === 0) {
      this.seasonal();
      gloamSeason(this);
    }
    if (tick % TICKS_PER_SEASON === 150) this.tendLivestock();
    if (tick % COURT_PERIOD === 100) tendCourts(this);
    this.politics.step(tick);
    if (this.pathQueue.length) this.buildRoute(this.pathQueue.shift()!);
    stepFolk(this);
    stepForces(this);
    if (tick % MUSTER_PERIOD === 75) muster(this);
  }

  /** The world's births for one city period, shared among growing cities. */
  births(): void {
    const q = (BIRTHS_PER_WINDOW * CITY_PERIOD) / BIRTH_WINDOW;
    let sum = 0;
    for (let c = 0; c < MAX_CITIES; c++) if (this.alive[c]) sum += this.birthW[c];
    if (sum <= 0) return;
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c] || this.birthW[c] <= 0) continue;
      const n = (q * this.birthW[c]) / sum;
      // No ceiling: a nation can grow without limit (maxPop is a town's comfortable size).
      this.pop[c] += n;
      this.born += n;
    }
  }

  /** Rank countries (a state with its cities, or a free city) by GDP, population and army. */
  rank(): void {
    const by = new Map<number, RankRow>();
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c]) continue;
      const pol = this.politics.cityPol[c];
      const key = pol >= 0 ? 1000 + pol : c;
      let row = by.get(key);
      if (!row) {
        const p = pol >= 0 ? this.politics.polities.find((q) => q.id === pol) : undefined;
        row = { key, name: p ? p.name : this.name(c), people: this.ruler[c], cities: [], pop: 0, gdp: 0, army: 0, soldiers: 0, navy: 0, air: 0, armor: 0, era: 0, score: 0, rank: 0, power: 0, great: false };
        by.set(key, row);
      }
      row.cities.push(c);
      row.pop += this.pop[c];
      row.army += militaryOf(this, c) + (isGloam(this, c) ? turretCount(this.tier[c]) * 4 : 0);
      row.soldiers += this.army[c];
      row.navy += this.navy[c];
      row.air += this.air[c];
      row.armor += this.armor[c];
      let v = 0;
      for (let r = 0; r < NR; r++) v += this.prod[c * NR + r] * worth(r);
      // What its output fetches: the Gildborn sell everything dear, the Mirefolk barter for little.
      row.gdp += ((v * TICKS_PER_YEAR) / CITY_PERIOD) * extra(PEOPLES[this.people[c]], "wealth") ** 1.6;
    }
    const rows = [...by.values()];
    updateEras(this, rows);
    for (const r of rows) r.era = Math.max(...r.cities.map((c) => this.era[c]));
    this.doctrine(rows);
    const mx = (f: (r: RankRow) => number) => Math.max(1e-6, ...rows.map(f));
    const mg = mx((r) => r.gdp);
    const mp = mx((r) => r.pop);
    const ma = mx((r) => r.army);
    for (const r of rows) {
      r.score = Math.round((100 * (r.gdp / mg + r.pop / mp + r.army / ma)) / 3);
      r.gdp = Math.round(r.gdp);
      r.pop = Math.round(r.pop);
      r.army = Math.round(r.army);
      r.soldiers = Math.round(r.soldiers);
      r.navy = Math.round(r.navy);
      r.air = Math.round(r.air);
      r.armor = Math.round(r.armor);
    }
    rows.sort((a, b) => b.score - a.score || b.pop - a.pop || a.key - b.key);
    rows.forEach((r, i) => (r.rank = i + 1));
    this.rankings = rows;
    this.version++;
  }

  /**
   * Great powers: a rich, orderly, advanced and large country at peace builds a huge navy and air
   * force (military.ts growForces and wanted read civ.power).
   */
  private doctrine(rows: RankRow[]): void {
    let gdp = 0;
    let pop = 0;
    for (const r of rows) {
      gdp += r.gdp;
      pop += r.pop;
    }
    const meanPc = gdp / Math.max(1, pop);
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    for (const r of rows) {
      const n = r.cities.length;
      let unrest = 0;
      let war = 0;
      for (const c of r.cities) {
        unrest += this.unrest[c];
        if (this.atWar(c)) war++;
      }
      const prosper = clamp(r.gdp / Math.max(1, r.pop) / Math.max(1e-6, meanPc * 1.5));
      const size = Math.min(1, Math.max(n / 4, r.pop / 240));
      const d = 0.3 * prosper + 0.2 * (1 - unrest / n) + 0.2 * (r.era / 3) + 0.2 * size + 0.1 * (1 - war / n);
      // Only a country past the age of sail, of several towns or one great city, can become one.
      const g = r.era >= 1 && (n >= 2 || r.pop >= 100) ? clamp((d - 0.62) / 0.25) : 0;
      const was = r.cities.some((c) => this.power[c] >= 0.5);
      for (const c of r.cities) this.power[c] += (g - this.power[c]) * 0.5;
      const now = r.cities.some((c) => this.power[c] >= 0.5);
      r.power = Math.round(100 * Math.max(...r.cities.map((c) => this.power[c])));
      r.great = now;
      if (now && !was) this.log("era", `${r.name} rises as a great power: its shipyards and airfields work day and night.`, r.cities[0]);
    }
  }

  /** Every birth window the three leading countries get extra children (15, 10, 9). */
  rankBonus(): void {
    this.rank();
    for (let i = 0; i < RANK_BONUS.length && i < this.rankings.length; i++) {
      const row = this.rankings[i];
      const n = RANK_BONUS[i];
      let sum = 0;
      for (const c of row.cities) sum += Math.max(0.05, 1 - this.pop[c] / this.maxPop(c));
      for (const c of row.cities) {
        const add = (n * Math.max(0.05, 1 - this.pop[c] / this.maxPop(c))) / sum;
        this.pop[c] += add;
        this.born += add;
      }
      this.log("rank", `${row.name} stands ${["first", "second", "third"][i]} among the nations: ${n} extra children are born.`, row.cities[0]);
    }
  }

  /** Count citizens per city and members per band; drop empty bands. */
  private recount(): void {
    const { ents } = this;
    this.citizens.fill(0);
    for (const b of this.bands) b.members = 0;
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i]) continue;
      const r = ents.role[i];
      if (r === Role.Citizen) {
        const c = ents.home[i];
        if (c < 0 || !this.alive[c]) ents.kill(i);
        else if (ents.job[i] !== Job.Ruler && ents.job[i] !== Job.Guard && ents.state[i] !== ST_INDOORS) this.citizens[c]++; // the court is extra (sim/civ/court.ts)
      } else if (r === Role.Settler) {
        const b = this.bandById(ents.home[i]);
        if (b) b.members++;
        else ents.kill(i);
      }
    }
    this.bands = this.bands.filter((b) => b.members > 0);
    // A band still on the road after a year and a half (lost, or walled in by terrain) gives up
    // and joins the nearest town.
    for (const b of [...this.bands]) {
      if (this.tick - b.start <= BAND_GIVE_UP) continue;
      const c = this.nearestCity(b.x, b.y, Infinity);
      if (c >= 0) this.joinBand(b, c);
    }
  }

  /**
   * Once a year, the Day of the Iron North: every Vorsk capital (or bigger) holds a parade of
   * soldiers, tanks and the Red Air before the ruler. The Vorsk towns of that nation swell with
   * pride (happiness and war will up).
   */
  dayOfTheIronNorth(c: number): void {
    const t = this.tick;
    if (this.tier[c] < 5 || this.ruler[c] !== People.Vorsk) return;
    if (Math.floor(t / TICKS_PER_YEAR) === Math.floor((t - CITY_PERIOD) / TICKS_PER_YEAR)) return;
    if (t < TICKS_PER_YEAR) return;
    this.log("parade", `The Day of the Iron North! Soldiers, tanks and the Red Air parade through ${this.name(c)} before ${this.leaderName(c)}. The north roars with pride.`, c);
    for (let k = 0; k < MAX_CITIES; k++) {
      if (!this.alive[k] || this.ruler[k] !== People.Vorsk || !(k === c || this.politics.cityPol[k] === this.politics.cityPol[c])) continue;
      this.happiness[k] = Math.min(1, this.happiness[k] + 0.1);
      this.morale[k] = Math.min(1.2, this.morale[k] + 0.1);
    }
  }

  updateTier(c: number): void {
    const p = this.pop[c];
    // Hamlet, village, town, city; the largest city of a people is its capital; past 450 souls a
    // town is a great city and past 850 a metropolis, whoever rules there. Only the Vorsk build
    // past 1500, into an Iron Capital.
    let t = p < 15 ? 1 : p < 40 ? 2 : p < 100 ? 3 : p < GREAT_CITY_POP ? 4 : p < METROPOLIS_POP ? 6 : p >= IRON_CAPITAL_POP && this.people[c] === People.Vorsk ? 8 : 7;
    if (t === 4 && p >= 150) {
      // The largest city of a people with 150+ souls is its capital.
      let largest = true;
      for (let k = 0; k < MAX_CITIES; k++) {
        if (k !== c && this.alive[k] && this.ruler[k] === this.ruler[c] && this.pop[k] > p) largest = false;
      }
      if (largest) t = 5;
    }
    if (t !== this.tier[c] && this.tier[c] !== 0 && t > this.tier[c] && t >= 3) {
      this.log("grow", `${this.name(c)} has grown into a ${TIER_NAMES[t].toLowerCase()}.`, c);
    }
    this.tier[c] = t;
  }

  /** One economic step for city c: produce, consume, grow or starve, raise armies, expand. */
  updateCity(c: number): void {
    const { world, tmp } = this;
    const k = c * NR;
    const res = this.res;
    const p = this.people[c];
    if (p === People.Vorsk) this.dayOfTheIronNorth(c);
    const P = PEOPLES[p];
    const S = P.skills;
    const pop = this.pop[c];
    const tick = this.tick;
    const R = this.radius(c);
    const area = areaYield(world, p, this.x[c], this.y[c], R, tick, tmp);
    const labor = pop / (pop + 20);
    const mood = (this.blessT[c] > tick ? 1.3 : 1) * (this.curseT[c] > tick ? 0.6 : 1) * (0.75 + 0.5 * this.happiness[c]);
    const atWar = !!warOf(this, c);
    const gm = this.politics.modsFor(c);
    const pm = gm ? gm.prodMul : 1;
    const bx = effects(this, c);
    const grow = this.intensity(c);
    for (let r = 0; r < NR; r++) {
      this.prod[k + r] = tmp[r] * labor * mood * pm * grow * (1 + bx.prod + (r === Res.Food ? bx.food : 0));
      res[k + r] += this.prod[k + r];
    }
    // Smiths turn ore into tools; Ashborn alchemists also burn mana for it.
    const conv = Math.min(res[k + Res.Ore], 0.25 * labor * S.smithing);
    if (conv > 0) {
      res[k + Res.Ore] -= conv;
      const made = conv * 0.8 * S.smithing * (p === People.Ashborn ? 1 + 0.2 * Math.min(1, res[k + Res.Mana] / 10) : 1);
      res[k + Res.Tools] += made;
      this.prod[k + Res.Tools] += made;
      if (conv > 0.05) this.smelted(c, conv);
    }
    res[k + Res.Goods] += 0.03 * labor * S.trade * (gm ? Math.max(0.2, gm.goodsMul) : 1) * (1 + bx.goods);
    // Felling: cities that need timber cut down trees around them, visibly thinning the forest.
    if (fellsTrees(p) && res[k + Res.Timber] < pop * 0.3 && this.rng.chance(0.5)) this.fellTree(c, R);

    // Consumption.
    const need = pop * FOOD_PER_POP;
    // The rich buy grain abroad with their gold: the Gildborn import over half their bread.
    const rich = extra(P, "wealth") - 1;
    if (rich > 0) {
      const bought = need * 0.6 * rich;
      res[k + Res.Food] += bought;
      this.prod[k + Res.Food] += bought;
    }
    const foodProd = this.prod[k + Res.Food];
    res[k + Res.Food] -= need;
    let starving = false;
    if (res[k + Res.Food] < 0) {
      // Out of food: people die and unrest grows. Allies may send grain (relations.ts).
      const lack = -res[k + Res.Food];
      res[k + Res.Food] = 0;
      // Hunger stops growth and stirs unrest, but kills no one: people die only in war.
      void lack;
      this.unrest[c] = Math.min(1, this.unrest[c] + 0.04);
      starving = true;
    }
    res[k + Res.Tools] = Math.max(0, res[k + Res.Tools] - pop * 0.0004);
    res[k + Res.Herbs] = Math.max(0, res[k + Res.Herbs] - pop * 0.0002);
    if (p === People.Ashborn) res[k + Res.Mana] = Math.max(0, res[k + Res.Mana] - pop * 0.0008);
    // Growth: food surplus, housing room and safety.
    const surplus = foodProd - need;
    // Past its comfortable size a town still grows, more slowly (OVERFLOW_ROOM): no limit.
    const room = Math.max(OVERFLOW_ROOM, 1 - this.pop[c] / this.maxPop(c));
    const safety = atWar ? 0.3 : tick - this.raidedT[c] < TICKS_PER_YEAR ? 0.6 : 1;
    // Births are shared out world-wide (births()); this city's share follows its room, food and safety.
    let bw = 0;
    if (!starving && surplus > 0 && res[k + Res.Food] > need * 2 && room > 0) {
      bw = room * safety * (Math.sqrt(this.pop[c]) + 2) * (0.5 + 0.5 * Math.min(1, surplus / Math.max(0.05, need)));
      if (res[k + Res.Herbs] > 1) bw *= 1 + 0.1 * extra(P, "healing");
      if (res[k + Res.Timber] < 1) bw *= 0.5;
      // Mirefolk raise huge families; the Gildborn have few children.
      bw *= extra(P, "fertility");
      bw *= 1 + bx.growth;
    }
    this.birthW[c] = bw;
    // Storage limits.
    const cap = (20 + this.pop[c]) * (1 + bx.store);
    res[k + Res.Food] = Math.min(res[k + Res.Food], (this.pop[c] * 0.25 + 12) * (1 + bx.store));
    for (let r = 1; r < NR; r++) res[k + r] = Math.min(res[k + r], r === Res.Goods ? cap * 3 : cap);

    // Seasonal hardship around the city, felt differently by each people.
    const snowF = area.snow / Math.max(1, area.tiles);
    const floodF = area.flood / Math.max(1, area.tiles);
    const homeF = area.homeland / Math.max(1, area.tiles);
    let cold = 0;
    if (snowF > 0.2) cold = snowF * (p === People.Ashborn ? 0.45 : p === People.Dunewalkers ? 0.35 : p === People.Stonekin ? 0.05 : 0.15);
    if (p === People.Vorsk) {
      // The Vorsk are happiest in deep snow and miserable in the heat.
      const warm = world.temp[Math.floor(this.y[c]) * world.w + Math.floor(this.x[c])];
      cold = -snowF * 0.15 + Math.max(0, warm - 0.55) * 0.5;
    }
    const cityTile = Math.floor(this.y[c]) * world.w + Math.floor(this.x[c]);
    const flooded = world.cover[cityTile] === Cover.Flood || floodF > 0.25;
    if (flooded && !seafaring(p)) res[k + Res.Food] *= 0.9; // stores spoil in the flood
    const frozen = this.harbor[c] >= 0 && world.cover[this.harbor[c]] === Cover.Ice;
    // Happiness and unrest.
    const target = 0.5 + (starving ? -0.3 : 0.12) + homeF * 0.15 + Math.min(0.1, res[k + Res.Goods] / (this.pop[c] * 4 + 10))
      + (this.blessT[c] > tick ? 0.2 : 0) - (this.curseT[c] > tick ? 0.25 : 0) - (atWar ? 0.12 : 0) - cold
      - (flooded && !seafaring(p) ? 0.08 : 0) - (p === People.Ashborn && res[k + Res.Mana] < 1 ? 0.08 : 0)
      - (this.blended[c] ? 0.08 : 0) + (gm ? gm.happy : 0)
      // Contentment: the Mirefolk are cheerful with almost nothing.
      + (extra(P, "content") - 1) * 0.4
      + bx.happy;
    this.happiness[c] += (Math.max(0, Math.min(1, target)) - this.happiness[c]) * 0.12;
    const du = (0.45 - this.happiness[c]) * 0.04;
    this.unrest[c] = Math.max(0, Math.min(1, this.unrest[c] + (du > 0 && gm ? du * gm.unrestMul : du)));
    // Armies follow population, warfare skill and the tools to arm them.
    const armed = 0.7 + 0.6 * Math.min(1, res[k + Res.Tools] / (this.pop[c] * 0.1 + 1));
    // Rich peoples hire soldiers with their gold (the Gildborn field half again as many).
    const hired = 1 + 0.5 * Math.max(0, extra(PEOPLES[this.ruler[c]], "wealth") - 1);
    const armyTarget = this.pop[c] * 0.12 * MIL_SCALE * leaderDrive(this, c) * PEOPLES[this.ruler[c]].skills.warfare * armed * hired * (gm ? gm.armyMul : 1) * (1 + bx.army);
    this.army[c] += (armyTarget - this.army[c]) * (atWar ? 0.02 : 0.05);
    growForces(this, c, atWar);
    stepBuild(this, c, atWar);
    if (!atWar) this.morale[c] = Math.min(1, this.morale[c] + 0.03);
    // Leaders age and die; heirs take their place.
    this.leaderAge[c] += TICKS_PER_YEAR > 0 ? CITY_PERIOD / TICKS_PER_YEAR : 0;
    // Vorsk towns, too, are run by young Zarovin blood: at thirty a governor makes way for an heir.
    if (this.ruler[c] === People.Vorsk && this.leaderAge[c] >= 30) this.newLeader(c, false, PEOPLES[People.Vorsk].leaders[this.leader[c]].aggression);
    if (this.leaderAge[c] > this.leaderLife[c] && !this.politics.onLeaderDied(c)) {
      this.log("leader", `${this.leaderName(c)}, ${this.leaderArch(c).title} of ${this.name(c)}, has died.`, c);
      this.newLeader(c);
    }
    let fl = 0;
    if (atWar) fl |= CityFlag.AtWar;
    if (starving) fl |= CityFlag.Starving;
    if (flooded) fl |= CityFlag.Flooded;
    if (this.blessT[c] > tick) fl |= CityFlag.Blessed;
    if (this.curseT[c] > tick) fl |= CityFlag.Cursed;
    if (frozen || snowF > 0.4) fl |= CityFlag.Frozen;
    if (this.harbor[c] >= 0) fl |= CityFlag.Coastal;
    if (tick - this.raidedT[c] < TICKS_PER_SEASON) fl |= CityFlag.Raided;
    this.flags[c] = fl;
    this.updateTier(c);

    // Abandonment.
    if (this.pop[c] < 1) {
      this.log("abandon", `${this.name(c)} has been abandoned.`, c);
      this.destroyCity(c);
      return;
    }
    // Visible citizens follow population.
    if (this.citizens[c] < walkerCap(this, c)) this.spawnCitizen(c);
    // Pressure: crowded or unhappy cities send settlers; hungry warlike ones raid.
    // Births are slow (a world-wide budget), so towns send settlers once they are a sizeable town, not near-full.
    const crowded = this.pop[c] > Math.min(this.maxPop(c) * 0.55, 55);
    if ((crowded || (this.unrest[c] > 0.55 && this.pop[c] > 25)) && tick >= this.expandT[c] && res[k + Res.Food] > need * 3) {
      this.expandT[c] = tick + TICKS_PER_YEAR * 2;
      if (this.cityCount() + this.bands.length < MAX_CITIES) {
        const site = searchSite(world, this.positions(), p, this.x[c], this.y[c], MIN_CITY_DIST + 1, 40 * SITE_SCALE, false, 4);
        if (site) {
          this.pop[c] -= 8;
          res[k + Res.Food] -= need * 2;
          const ids = this.spawnBand(p, this.x[c], this.y[c], 4, c);
          if (ids.length) this.log("expand", `Settlers set out from ${this.name(c)}${crowded ? " to find room" : ", fleeing unrest"}.`, c);
        }
      }
    }
    tryRaid(this, c, starving);
    this.version++;
  }

  /** Each city keeps a few animals of the kinds its people raise (they stay near the city). */
  tendLivestock(): void {
    const { ents, world } = this;
    const have = new Int16Array(MAX_CITIES);
    for (let i = 0; i < ents.hi; i++) {
      if (!ents.alive[i] || ents.role[i]) continue;
      const a = ANIMAL[ents.species[i]];
      if (a?.cls === "livestock" && ents.home[i] >= 0) have[ents.home[i]]++;
    }
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c] || this.tier[c] < 1) continue;
      const kinds = LIVESTOCK_BY_PEOPLE[this.people[c]];
      if (!kinds.length) continue;
      const want = Math.min(4, this.tier[c]);
      // The herd grazes a pasture just outside the town (never among the houses).
      const R = TOWN_R[Math.max(1, Math.min(8, this.tier[c]))] + 4;
      const pa = ((c * 2.399) % (Math.PI * 2));
      const px = this.x[c] + Math.cos(pa) * R;
      const py = this.y[c] + Math.sin(pa) * R * 0.8;
      for (let k = have[c]; k < want; k++) {
        const sp = kinds[this.rng.int(kinds.length)];
        const sx = px + this.rng.range(-2, 2);
        const sy = py + this.rng.range(-2, 2);
        if (!habitatOk(world, sp, sx, sy)) continue;
        const id = ents.spawn(sp, sx, sy);
        if (id < 0) return;
        ents.home[id] = c;
        ents.tx[id] = px;
        ents.ty[id] = py;
      }
    }
  }

  destroyCity(c: number): void {
    // Leave a ruin behind (scorched if it fell in war or to raids); gardens take it back over the years.
    this.ruins.push({ x: this.x[c], y: this.y[c], people: this.people[c], tier: Math.max(1, this.tier[c]), burned: (this.flags[c] & (CityFlag.AtWar | CityFlag.Raided)) !== 0, tick: this.tick, v: c % 3 });
    if (this.ruins.length > 24) this.ruins.shift();
    this.politics.onDestroy(c);
    // A nation's war goes on without this town: the next round picks a new front (or ends it).
    this.raids = this.raids.filter((r) => r.a !== c && r.b !== c);
    for (const r of [...this.routes]) if (r.a === c || r.b === c) this.removeRoute(r);
    this.alive[c] = 0;
    const { ents } = this;
    for (let i = 0; i < ents.hi; i++) {
      // Livestock of a fallen city go feral.
      if (ents.alive[i] && ents.home[i] === c && !ents.role[i] && ANIMAL[ents.species[i]]?.cls === "livestock") ents.home[i] = -1;
      if (ents.alive[i] && ents.home[i] === c && ents.role[i] >= Role.Citizen && ents.role[i] <= Role.Raider && ents.role[i] !== Role.Settler) ents.kill(i);
    }
    this.version++;
  }

  /** Smelting near the woods offends the Greenfolk. */
  private smelted(c: number, amount: number): void {
    for (let g = 0; g < MAX_CITIES; g++) {
      if (!this.alive[g] || g === c || this.ruler[g] !== People.Greenfolk || this.ruler[c] === People.Greenfolk) continue;
      if (this.dist(g, c) > 24) continue;
      addFactor(this, g, c, Factor.Grievance, -Math.min(1.2, amount * 2), -45);
    }
  }

  /** Cut one tree near city c; Greenfolk nearby take it badly. */
  private fellTree(c: number, R: number): void {
    const { world } = this;
    for (let k = 0; k < 8; k++) {
      const tx = Math.floor(this.x[c] + this.rng.range(-R, R));
      const ty = Math.floor(this.y[c] + this.rng.range(-R, R));
      if (tx < 0 || ty < 0 || tx >= world.w || ty >= world.h) continue;
      const i = ty * world.w + tx;
      if (world.feature[i] !== Feature.Tree) continue;
      world.feature[i] = Feature.None;
      world.markDirty(i);
      releaseWoodcutters(this, tx, ty, tx + 1, ty + 1);
      this.res[c * NR + Res.Timber] += 3;
      this.feltNear(c, tx, ty);
      return;
    }
  }

  /** Report a felled tree (by city c at tile x, y) to nearby Greenfolk cities. */
  feltNear(c: number, x: number, y: number, weight = 1): void {
    for (let g = 0; g < MAX_CITIES; g++) {
      if (!this.alive[g] || g === c || this.ruler[g] !== People.Greenfolk || this.ruler[c] === People.Greenfolk) continue;
      if (Math.hypot(this.x[g] - x, this.y[g] - y) > this.radius(g) + 14) continue;
      const before = this.factors[(g * MAX_CITIES + c) * NF + Factor.Grievance];
      addFactor(this, g, c, Factor.Grievance, -3 * weight, -50);
      this.felled[g * MAX_CITIES + c] += weight;
      if (before > -15 && before - 3 * weight <= -15) {
        this.log("grievance", `The Greenfolk of ${this.name(g)} are angered by trees felled by ${this.name(c)} near their woods.`, g, c);
      }
    }
  }

  /** Dunewalker camps move with the seasons; trade memories fade. */
  private seasonal(): void {
    const season = seasonOf(this.tick);
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c] || this.people[c] !== People.Dunewalkers) continue;
      // Dry seasons (summer, autumn) at the water camp; wet seasons at home.
      const k = season === 1 || season === 2 ? 1 : 0;
      const nx = this.campX[c * 2 + k];
      const ny = this.campY[c * 2 + k];
      if (nx !== this.x[c] || ny !== this.y[c]) {
        const others = this.positions(c);
        // Keep the full city spacing at the camp too, so towns never draw over each other.
        if (others.every((o) => clearOf(o, nx, ny))) {
          this.x[c] = nx;
          this.y[c] = ny;
          const coast = coastNear(this.world, Math.floor(nx), Math.floor(ny), 6);
          this.harbor[c] = coast.d <= 6 ? coast.idx : -1;
          this.dir[c] = coast.d <= 6 ? coast.dir : 0;
          this.version++;
        }
      }
    }
    for (let i = 0; i < this.tradeVol.length; i++) {
      this.tradeVol[i] *= 0.8;
      this.magicBought[i] *= 0.9;
    }
  }

  // ------------------------------------------------------------------ trade
  surplus(c: number, r: number): number {
    return Math.max(0, this.res[c * NR + r] - this.desired(c, r) * 1.5);
  }

  deficit(c: number, r: number): number {
    return Math.max(0, this.desired(c, r) - this.res[c * NR + r]);
  }

  desired(c: number, r: number): number {
    const pop = this.pop[c];
    const p = this.people[c];
    switch (r) {
      case Res.Food: return pop * 0.12;
      case Res.Timber: return pop * 0.15;
      case Res.Ore: return PEOPLES[p].skills.smithing > 1.2 ? pop * 0.1 : 0;
      case Res.Tools: return pop * 0.12;
      case Res.Herbs: return pop * 0.05;
      case Res.Mana: return p === People.Ashborn ? pop * 0.15 : pop * 0.04;
      default: return 0;
    }
  }

  complement(a: number, b: number): number {
    let s = 0;
    for (let r = 0; r < Res.Goods; r++) s += Math.min(this.surplus(a, r), this.deficit(b, r)) + Math.min(this.surplus(b, r), this.deficit(a, r));
    return s;
  }

  routesOf(c: number): number {
    let n = 0;
    for (const r of this.routes) if (r.a === c || r.b === c) n++;
    return n;
  }

  routeBetween(a: number, b: number): Route | undefined {
    return this.routes.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  }

  canSail(a: number, b: number): boolean {
    if (this.harbor[a] < 0 || this.harbor[b] < 0) return false;
    const s = Math.max(PEOPLES[this.people[a]].skills.sailing, PEOPLES[this.people[b]].skills.sailing);
    return s >= 1.5;
  }

  /** Once a season each city looks for a new trading partner. */
  private seekTrade(a: number): void {
    if (this.routesOf(a) >= MAX_ROUTES_PER_CITY || this.routes.length >= MAX_ROUTES) return;
    if (this.pathQueue.some((q) => q.a === a || q.b === a)) return;
    let best = -1;
    let bestS = 0.4;
    let bestSea = false;
    for (let b = 0; b < MAX_CITIES; b++) {
      if (b === a || !this.alive[b] || this.routeBetween(a, b)) continue;
      if (this.routesOf(b) >= MAX_ROUTES_PER_CITY + 1) continue;
      if (this.pairScore(a, b) < -15 || warBetween(this, a, b)) continue;
      // The Xyl trade with no one but themselves.
      if ((this.ruler[a] === People.Xyl) !== (this.ruler[b] === People.Xyl)) continue;
      const d = this.dist(a, b);
      const sea = this.canSail(a, b) && d <= SEA_TRADE_RANGE;
      if (d > LAND_TRADE_RANGE && !sea) continue;
      const appetite = 0.5 + PEOPLES[this.ruler[a]].values.greed + PEOPLES[this.ruler[a]].values.curiosity * 0.5;
      const s = ((this.complement(a, b) + 0.6) * appetite * (1 + Math.max(0, this.pairScore(a, b)) / 50)) / (1 + d / (30 * DIST_SCALE));
      if (s > bestS) {
        bestS = s;
        best = b;
        bestSea = sea && (d > LAND_TRADE_RANGE * 0.6 || seafaring(this.people[a]) || seafaring(this.people[b]));
      }
    }
    if (best >= 0) this.pathQueue.push({ a, b: best, sea: bestSea });
  }

  /** Pathfind a queued route (one per tick) and lay its road. */
  private buildRoute(q: { a: number; b: number; sea: boolean }): void {
    const { a, b } = q;
    if (!this.alive[a] || !this.alive[b] || this.routeBetween(a, b)) return;
    const { world } = this;
    const w = world.w;
    let path: Int32Array | null = null;
    let sea = q.sea;
    if (sea) path = this.pathfinder.find(this.harbor[a], this.harbor[b], (i) => seaCost(world, i), 1.8, 10000);
    if (!path) {
      sea = false;
      if (this.dist(a, b) > LAND_TRADE_RANGE) return;
      const from = Math.floor(this.y[a]) * w + Math.floor(this.x[a]);
      const to = Math.floor(this.y[b]) * w + Math.floor(this.x[b]);
      // Weighted heuristic (1.0 per tile while roads cost 0.35): near-optimal roads, far fewer nodes.
      path = this.pathfinder.find(from, to, (i) => landCost(world, i), 2, 8000);
    }
    if (!path) return;
    const route: Route = { id: this.nextId++, a, b, sea, path, carrier: -1, trips: 0 };
    this.routes.push(route);
    if (!sea) {
      for (let k = 0; k < path.length; k++) {
        const i = path[k];
        const want = world.river[i] >= 2 ? 2 : 1;
        if (world.road[i] !== want && world.ground[i] > Ground.Shallow) {
          world.road[i] = want;
          world.markDirty(i);
        }
      }
    }
    this.log("route", sea
      ? `A sea lane now links ${this.name(a)} and ${this.name(b)}.`
      : `A road now joins ${this.name(a)} and ${this.name(b)}.`, a, b);
  }

  removeRoute(r: Route): void {
    const i = this.routes.indexOf(r);
    if (i >= 0) this.routes.splice(i, 1);
    if (r.carrier >= 0 && this.ents.alive[r.carrier] && this.ents.home[r.carrier] === r.id) this.ents.kill(r.carrier);
    this.version++;
  }

  /** Spawn the caravan or ship that plies a route. */
  spawnCarrier(r: Route): void {
    const { world } = this;
    const i = r.path[0];
    let sx = (i % world.w) + 0.5;
    let sy = Math.floor(i / world.w) + 0.5;
    if (!r.sea && !walkable(world, sx, sy)) {
      // A caravan never starts in the water: the nearest dry ground, or none until it drains.
      const land = nearestLand(world, sx, sy, 6);
      if (!land) return;
      sx = land.x;
      sy = land.y;
    }
    const id = this.ents.spawn(r.sea ? SHIP_SPECIES : CARAVAN_SPECIES, sx, sy);
    if (id < 0) return;
    this.ents.role[id] = r.sea ? Role.Ship : Role.Caravan;
    this.ents.home[id] = r.id;
    this.ents.timer[id] = 0;
    this.ents.state[id] = 0;
    r.carrier = id;
  }

  routeById(id: number): Route | undefined {
    return this.routes.find((r) => r.id === id);
  }

  /** A carrier reached one end of its route: goods change hands both ways. */
  exchange(r: Route): void {
    const { a, b } = r;
    if (!this.alive[a] || !this.alive[b]) return;
    r.trips++;
    const ally = this.tierBetween(a, b) === RelTier.Ally ? 1.5 : 1;
    // A long road means fewer, bigger caravans: each trip carries (and earns goodwill) in
    // proportion to its length, so distant partners are not starved of trade.
    const haul = Math.max(1, Math.min(6, r.path.length / 24));
    let value = 0;
    const move = (from: number, to: number) => {
      for (let res = 0; res < Res.Goods; res++) {
        const amt = Math.min(this.surplus(from, res), this.deficit(to, res), 12 * haul) * ally;
        if (amt <= 0.01) continue;
        this.res[from * NR + res] -= amt;
        this.res[to * NR + res] += amt;
        const v = amt * (res === Res.Mana || res === Res.Tools ? 2 : 1);
        value += v;
        this.res[from * NR + Res.Goods] += v * 0.5 * PEOPLES[this.people[from]].skills.trade;
        if (res === Res.Mana && this.ruler[from] === People.Ashborn) this.magicBought[from * MAX_CITIES + to] += amt;
      }
    };
    move(a, b);
    move(b, a);
    // Even with nothing to swap, traders bring curiosities and news.
    value += 0.5 * haul;
    this.res[a * NR + Res.Goods] += 0.3 * haul * PEOPLES[this.people[a]].skills.trade;
    this.res[b * NR + Res.Goods] += 0.3 * haul * PEOPLES[this.people[b]].skills.trade;
    this.tradeVol[a * MAX_CITIES + b] += value;
    this.tradeVol[b * MAX_CITIES + a] += value;
    // Years of fair dealing are remembered long after the caravans stop. A long
    // road is travelled less often, so each arrival is remembered for longer.
    if (value > 2) {
      addFactor(this, a, b, Factor.History, 0.35 * haul, 30);
      addFactor(this, b, a, Factor.History, 0.35 * haul, 30);
    }
  }

  // ------------------------------------------------------------------ divine actions
  divine(act: DivineAct, a: number, b = -1): boolean {
    if (a < 0 || a >= MAX_CITIES || !this.alive[a]) return false;
    if (GOV_ACTS.includes(act)) {
      const ok = this.politics.divine(act, a) !== null;
      this.version++;
      return ok;
    }
    const two = act === "rumor" || act === "marriage" || act === "incite" || act === "peace";
    if (two && (b < 0 || b >= MAX_CITIES || !this.alive[b] || b === a)) return false;
    const k = a * NR;
    switch (act) {
      case "gift":
        this.res[k + Res.Food] += 30;
        this.res[k + Res.Goods] += 20;
        this.happiness[a] = Math.min(1, this.happiness[a] + 0.15);
        this.log("divine", `Gifts rained from the heavens on ${this.name(a)}.`, a);
        break;
      case "bless":
        this.blessT[a] = this.tick + TICKS_PER_YEAR;
        this.curseT[a] = 0;
        this.log("divine", `${this.name(a)} has been blessed: fields swell and hearts lift.`, a);
        break;
      case "curse":
        this.curseT[a] = this.tick + TICKS_PER_YEAR;
        this.blessT[a] = 0;
        this.unrest[a] = Math.min(1, this.unrest[a] + 0.2);
        this.log("divine", `A curse has fallen on ${this.name(a)}.`, a);
        break;
      case "rumor":
        addFactor(this, a, b, Factor.Events, -30, -80);
        addFactor(this, b, a, Factor.Events, -30, -80);
        this.log("rumor", `Whispers spread in ${this.name(a)} that ${this.name(b)} plots against them.`, a, b);
        break;
      case "marriage":
        addFactor(this, a, b, Factor.Events, 35, 80);
        addFactor(this, b, a, Factor.Events, 35, 80);
        addFactor(this, a, b, Factor.History, 10, 60);
        addFactor(this, b, a, Factor.History, 10, 60);
        this.log("marriage", `A marriage binds the houses of ${this.name(a)} and ${this.name(b)}.`, a, b);
        for (const w of [...this.wars]) if (sideOf(this, w, a) && sideOf(this, w, b) === 3 - sideOf(this, w, a)) endWar(this, w, "treaty");
        break;
      case "incite":
        addFactor(this, a, b, Factor.Events, -40, -80);
        addFactor(this, b, a, Factor.Events, -25, -80);
        if (!warBetween(this, a, b)) declareWar(this, a, b, "a dark omen", true);
        break;
      case "peace": {
        let ended = false;
        for (const w of [...this.wars]) {
          if (sideOf(this, w, a) && sideOf(this, w, b) === 3 - sideOf(this, w, a)) {
            endWar(this, w, "treaty");
            ended = true;
          }
        }
        addFactor(this, a, b, Factor.Events, 20, 80);
        addFactor(this, b, a, Factor.Events, 20, 80);
        if (!ended) this.log("divine", `A sign in the sky urges ${this.name(a)} and ${this.name(b)} toward friendship.`, a, b);
        break;
      }
    }
    this.version++;
    return true;
  }

  // ------------------------------------------------------------------ views
  view(): CivView {
    const cities: CityView[] = [];
    for (let c = 0; c < MAX_CITIES; c++) {
      if (!this.alive[c]) continue;
      cities.push({
        id: c, name: this.name(c), people: this.people[c], ruler: this.ruler[c], x: this.x[c], y: this.y[c],
        pop: Math.round(this.pop[c]), tier: this.tier[c], built: this.built[c], happiness: this.happiness[c], food: this.res[c * NR],
        army: this.army[c], flags: this.flags[c], dir: this.dir[c], pol: this.politics.cityPol[c],
        age: (this.tick - this.founded[c]) / TICKS_PER_YEAR,
        era: this.era[c], airBase: this.airBase[c], armyBase: this.armyBase[c], navyBase: this.navyBase[c], baseDir: this.baseDir[c],
      });
    }
    const pairs = new Int8Array(MAX_CITIES * MAX_CITIES);
    for (let a = 0; a < MAX_CITIES; a++) {
      if (!this.alive[a]) continue;
      for (let b = a + 1; b < MAX_CITIES; b++) {
        if (!this.alive[b]) continue;
        const s = Math.round(this.pairScore(a, b));
        pairs[a * MAX_CITIES + b] = pairs[b * MAX_CITIES + a] = Math.max(-100, Math.min(100, s));
      }
    }
    return {
      version: this.version + this.politics.version, cities, pairs, polities: this.polityViews(),
      wars: this.wars.map((w) => ({
        a: w.a, b: w.b, id: w.id, fx: w.fx, fy: w.fy, naval: w.naval, started: w.start, arrive: w.arrive,
        nameA: sideName(this, w, 1), nameB: sideName(this, w, 2), ma: w.ma, mb: w.mb, siege: w.siege,
        lostA: w.lostA, lostB: w.lostB, deadA: w.deadA, deadB: w.deadB, reason: w.reason,
        townsA: this.sideList(w, 1), townsB: this.sideList(w, 2),
      })),
      routes: this.routes.map((r) => ({ a: r.a, b: r.b, sea: r.sea })),
      ruins: this.ruins.map((r) => ({ x: r.x, y: r.y, people: r.people, tier: r.tier, burned: r.burned, age: (this.tick - r.tick) / TICKS_PER_YEAR, v: r.v })),
      rankings: this.rankings.map((r) => ({ ...r, cities: r.cities.slice() })), born: Math.round(this.born),
    };
  }

  cityInfo(c: number): CityInfo | null {
    if (c < 0 || c >= MAX_CITIES || !this.alive[c]) return null;
    const L = this.leaderArch(c);
    const k = c * NR;
    const res = Array.from(this.res.subarray(k, k + NR), (v) => Math.round(v * 10) / 10);
    const prod = Array.from(this.prod.subarray(k, k + NR), (v) => Math.round(v * 100) / 100);
    let spec = 1;
    for (let r = 1; r < Res.Goods; r++) if (this.prod[k + r] * worth(r) > this.prod[k + spec] * worth(spec)) spec = r;
    const needs: string[] = [];
    for (let r = 0; r < Res.Goods; r++) if (this.deficit(c, r) > 1) needs.push(RES_NAMES[r]);
    const relations = [];
    for (let b = 0; b < MAX_CITIES; b++) {
      if (!this.alive[b] || b === c) continue;
      const to = Array.from(this.factors.subarray((c * MAX_CITIES + b) * NF, (c * MAX_CITIES + b) * NF + NF), (v) => Math.round(v));
      const from = Array.from(this.factors.subarray((b * MAX_CITIES + c) * NF, (b * MAX_CITIES + c) * NF + NF), (v) => Math.round(v));
      const reasons = [
        ...staticAttitude(this.ruler[c], this.ruler[b]).parts.map((p) => `${this.name(c)}: ${p.why} (${p.v > 0 ? "+" : ""}${p.v})`),
        ...staticAttitude(this.ruler[b], this.ruler[c]).parts.map((p) => `${this.name(b)}: ${p.why} (${p.v > 0 ? "+" : ""}${p.v})`),
      ];
      const felled = this.felled[c * MAX_CITIES + b];
      if (felled >= 1) reasons.push(`${this.name(b)} felled ${Math.round(felled)} trees near ${this.name(c)}'s woods`);
      const felled2 = this.felled[b * MAX_CITIES + c];
      if (felled2 >= 1) reasons.push(`${this.name(c)} felled ${Math.round(felled2)} trees near ${this.name(b)}'s woods`);
      const magic = this.magicBought[c * MAX_CITIES + b] + this.magicBought[b * MAX_CITIES + c];
      if (magic >= 1) reasons.push(`Magic sold between them: ${Math.round(magic)}`);
      relations.push({
        id: b, name: this.name(b), people: this.ruler[b], score: Math.round(this.pairScore(c, b)),
        tier: this.tierBetween(c, b), atWar: warBetween(this, c, b), toThem: to, fromThem: from, reasons,
        history: this.history.get(pairKey(c, b)) ?? [],
      });
    }
    relations.sort((p, q) => q.score - p.score);
    return {
      id: c, name: this.name(c), people: this.people[c], ruler: this.ruler[c], blended: !!this.blended[c],
      tier: this.tier[c], pop: Math.round(this.pop[c]), maxPop: Math.round(this.maxPop(c)),
      castaways: Math.round(this.castaways[c]), turretKills: this.turretKills[c],
      happiness: this.happiness[c], unrest: this.unrest[c], res, prod, army: Math.round(this.army[c]),
      morale: this.morale[c], specialty: RES_NAMES[spec], founded: this.founded[c], flags: this.flags[c], needs,
      leader: {
        title: L.title, name: this.leaderName(c), age: Math.floor(this.leaderAge[c]),
        aggression: L.aggression, generosity: L.generosity, diplomacy: L.diplomacy,
      },
      relations,
      wars: this.wars.filter((w) => sideOf(this, w, c)).map((w) => {
        const mine = sideOf(this, w, c);
        const o = mine === 1 ? w.b : w.a;
        return { with: o, name: sideName(this, w, (3 - mine) as 1 | 2), attacker: mine === 1, siege: w.siege, morale: mine === 1 ? w.ma : w.mb, reason: w.reason };
      }),
      gov: this.govInfo(c),
      buildings: buildingInfo(this, c),
    };
  }

  polityViews(): PolityView[] {
    const tick = this.tick;
    return this.politics.polities.map((p) => {
      const rep = p.rep;
      const last = rep?.results[rep.results.length - 1];
      const partyKey = rep ? rep.steward.party : p.parties[p.rulingParty]?.key;
      const color = rep ? partyDef(partyKey ?? DOMINANT).color : p.parties[p.rulingParty]?.color ?? "#888888";
      return {
        id: p.id, name: p.name, type: p.type, typeName: GOV_TYPES[p.type].name, people: p.people, cities: p.cities, capital: p.capital,
        legitimacy: p.legitimacy, stability: p.stability, backsliding: p.backsliding, stage: p.movement?.stage ?? 0,
        democratic: DEMOCRATIC(p.type), festival: !!rep && (rep.festivalUntil > tick || !!rep.campaign), leader: p.leader.name, title: govTitle(p),
        partyColor: DEMOCRATIC(p.type) ? color : AUTHORITARIAN(p.type) ? (p.movement?.banner[0] ?? "#3a2a2a") : "#8a7a60",
        movement: p.movement ? { name: p.movement.name, banner: p.movement.banner } : null, civilWar: !!p.civilWar,
        election: last && tick - last.year * TICKS_PER_YEAR < TICKS_PER_YEAR * 2 ? { year: last.year, winner: last.winnerName, color: partyDef(last.winner === "independent" ? DOMINANT : last.winner).color, differs: last.differs } : null,
      };
    });
  }

  /** The nearest entity to (tx, ty) within `r` tiles, with home city and, for republic citizens, party. */
  entityInfo(tx: number, ty: number, r: number): EntityInfo | null {
    const e = this.ents;
    let best = -1;
    let bd = r * r;
    for (let i = 0; i < e.hi; i++) {
      if (!e.alive[i]) continue;
      const dx = e.x[i] - tx;
      const dy = e.y[i] - ty;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return null;
    const an = ANIMAL[e.species[best]];
    const home = an ? (an.cls === "livestock" ? e.home[best] : -1) : e.role[best] && e.role[best] < Role.Caravan ? e.home[best] : -1;
    const info: EntityInfo = { id: best, species: e.species[best], role: e.role[best], home, homeName: home >= 0 && this.alive[home] ? this.name(home) : "" };
    const p = home >= 0 ? this.politics.polityOf(home) : undefined;
    if (p?.rep && !p.rep.suspended && e.species[best] === folkSpecies(p.people)) {
      // A stable per-person hash, so the same citizen keeps the same party until the district shifts.
      const hash = (n: number) => (((Math.imul(n | 0, 2246822519) ^ (n >>> 13)) >>> 0) % 100000) / 100000;
      const cp = citizenParty(p.rep, home, best, hash);
      const d = partyDef(cp.party);
      info.party = { key: cp.party, name: d.name, short: d.short, color: d.color, wing: wingDef(cp.party, cp.wing).name };
    }
    if (!an && e.role[best] >= Role.Citizen && e.role[best] <= Role.Raider && e.species[best] !== SHIP_SPECIES) info.person = personInfo(this, best);
    if (an) {
      const winter = seasonOf(this.tick) === 3;
      const st = e.state[best];
      const moving = Math.abs(e.vx[best]) + Math.abs(e.vy[best]) > 0.001;
      const state = st === 2 ? "fleeing" : st === 3 ? "hunting" : st === 4 ? (winter && an.winter === "hibernate" ? "hibernating" : "sleeping")
        : st === 5 ? "away for the winter" : an.cls === "livestock" && home >= 0 ? (moving ? "wandering the pasture" : "grazing near town")
        : an.move === "air" ? (moving ? "flying" : "perched") : an.move === "water" || an.move === "sea" || an.move === "deep" ? "swimming"
        : moving ? (an.diet === "predator" ? "prowling" : "roaming") : an.diet === "predator" ? "resting" : "grazing";
      // Group size: animals of the same species that follow the same leader.
      const leader = best;
      let group = 0;
      for (let i = 0; i < e.hi; i++) {
        if (!e.alive[i] || e.species[i] !== e.species[best]) continue;
        const dx = e.x[i] - e.x[leader];
        const dy = e.y[i] - e.y[leader];
        if (dx * dx + dy * dy < 36) group++;
      }
      info.animal = { state, variant: variantOf(best, e.species[best]), energy: e.energy[best], age: e.age[best] / TICKS_PER_YEAR, kept: home >= 0, group };
    }
    return info;
  }

  govInfo(c: number): GovInfo | null {
    const p = this.politics.polityOf(c);
    if (!p) return null;
    const T = GOV_TYPES[p.type];
    const rep = p.rep;
    const r1 = (v: number) => Math.round(v * 100) / 100;
    const ent = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => [k, Math.round(v * 10) / 10] as [string, number]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const house = rep ? houseTotals(rep) : {};
    const senate = rep ? senateTotals(rep) : {};
    const partyKey = rep ? rep.steward.party : p.parties[p.rulingParty]?.key ?? "";
    const parties = rep
      ? REP.parties.map((x) => ({ key: x.key, name: x.name, short: x.short, color: x.color, share: (rep.partyId[x.key] ?? 0) / Math.max(1e-6, REP.parties.reduce((t, q) => t + (rep.partyId[q.key] ?? 0), 0)), house: house[x.key] ?? 0, senate: senate[x.key] ?? 0 }))
      : p.parties.map((x) => ({ key: x.key, name: x.name, short: x.name, color: x.color, share: x.share, house: 0, senate: 0 }));
    const mv = p.movement;
    return {
      id: p.id, name: p.name, type: p.type, typeName: T.name, chosen: T.chosen, succession: T.succession, power: T.power, law: T.law, checks: T.checks,
      termYears: T.termYears, termLimit: T.termLimit, democratic: T.democratic,
      legitimacy: Math.round(p.legitimacy), stability: Math.round(p.stability), legitParts: ent(p.legitParts), stabParts: ent(p.stabParts),
      instability: Math.round(p.instability), backsliding: Math.round(p.backsliding), stage: mv?.stage ?? 0, stageName: STAGE_NAMES[mv?.stage ?? 0],
      courts: r1(p.courts), press: r1(p.press), armyLoyalty: r1(p.armyLoyalty), oppUnity: r1(p.oppUnity), corruption: r1(p.corruption),
      inequality: r1(p.inequality), polarization: r1(p.polarization), prosperity: r1(p.prosperity), unemployment: r1(p.unemployment), crisis: r1(p.crisis),
      policy: Object.fromEntries(Object.entries(p.policy).map(([k, v]) => [k, r1(v)])),
      factions: p.factions.map((f, i) => ({ key: FACTIONS[i].key, name: FACTIONS[i].name, wealth: r1(f.wealth), loyalty: r1(f.loyalty), grievance: r1(f.grievance), influence: r1(f.influence) })),
      leader: {
        title: govTitle(p), name: p.leader.name, age: Math.floor(p.leader.age), charisma: r1(p.leader.charisma), competence: r1(p.leader.competence), terms: p.leader.terms,
        party: rep ? partyDef(partyKey).name : p.parties.find((x) => x.key === partyKey)?.name ?? "", partyColor: rep ? partyDef(partyKey).color : p.parties.find((x) => x.key === partyKey)?.color ?? "#888",
        wing: rep ? wingDef(rep.steward.party, rep.steward.wing).name : "",
      },
      movement: mv ? {
        name: mv.name, symbol: mv.symbol, banner: mv.banner, leader: mv.leader.name, support: r1(mv.support), militia: r1(mv.militia), stage: mv.stage,
        scapegoat: mv.scapegoat, elitePact: mv.elitePact, purged: (["courts", "press", "parties"] as const).filter((k) => mv.purged[k]),
      } : null,
      civilWar: p.civilWar ? p.civilWar.cause : null,
      reactions: p.reactions,
      cities: p.cities.map((k) => {
        const d = rep?.districts.find((x) => x.city === k);
        return { id: k, name: this.name(k), governor: d?.governor.name, party: d ? partyDef(d.governor.party).short : undefined, partyColor: d ? partyDef(d.governor.party).color : undefined };
      }),
      history: p.history.slice().reverse(),
      stance: this.politics.modsFor(c)?.stanceName ?? "neutral",
      nextElectionYear: Math.floor((rep ? rep.nextGeneral : p.nextElection) / TICKS_PER_YEAR) + 1,
      parties,
      republic: rep ? {
        head: REP.head, house: REP.house, senate: REP.senate, court: REP.court, vice: rep.vice.name, anger: r1(rep.anger),
        wings: Object.entries(rep.wings).map(([k, v]) => [wingDef(DOMINANT, k).name, r1(v)] as [string, number]),
        articles: REP.constitution.articles, rights: REP.constitution.rights, amendments: rep.amendments,
        campaign: rep.campaign ? {
          phase: rep.campaign.nominee ? "general" : "primary",
          candidates: rep.campaign.candidates.map((x) => ({ name: x.name, wing: wingDef(x.party, x.wing).name, party: partyDef(x.party).short, incumbent: x.incumbent, movement: x.movement })),
          nominee: rep.campaign.nominee?.name ?? "", opp: rep.campaign.opp?.name ?? "",
        } : null,
        results: rep.results.slice().reverse().map((r) => ({
          year: r.year, kind: r.kind, winner: r.winner, winnerName: r.winnerName, popularWinner: r.popularWinner, turnout: r1(r.turnout), differs: r.differs,
          popular: Object.entries(r.popular).map(([k, v]) => [k, Math.round(v)] as [string, number]),
          electoral: Object.entries(r.electoral) as [string, number][],
          byDistrict: r.byDistrict.map((d) => ({ ...d, name: this.alive[d.city] ? this.name(d.city) : "(lost)" })),
        })),
        scandal: rep.scandal?.text ?? null,
        stats: rep.stats,
      } : null,
    };
  }

  /** Counts used by stats and tests. */
  summary() {
    let pop = 0;
    let allies = 0;
    let feuds = 0;
    for (let c = 0; c < MAX_CITIES; c++) if (this.alive[c]) pop += this.pop[c];
    for (let a = 0; a < MAX_CITIES; a++) {
      for (let b = a + 1; b < MAX_CITIES; b++) {
        if (!this.alive[a] || !this.alive[b]) continue;
        const t = this.tierBetween(a, b);
        if (t === RelTier.Ally) allies++;
        if (t === RelTier.Feud) feuds++;
      }
    }
    return { cities: this.cityCount(), pop: Math.round(pop), wars: this.wars.length, allies, feuds, routes: this.routes.length };
  }

  // ------------------------------------------------------------------ persistence
  arrays(): Record<string, Float32Array | Uint8Array | Int8Array | Int32Array | Uint32Array | Uint16Array> {
    return {
      alive: this.alive, people: this.people, ruler: this.ruler, blended: this.blended, x: this.x, y: this.y,
      campX: this.campX, campY: this.campY, pop: this.pop, happiness: this.happiness, unrest: this.unrest,
      army: this.army, morale: this.morale, tier: this.tier, built: this.built, buildKind: this.buildKind, buildDone: this.buildDone, res: this.res, prod: this.prod, leader: this.leader,
      leaderAge: this.leaderAge, leaderLife: this.leaderLife, leaderSeed: this.leaderSeed, nameSeed: this.nameSeed,
      founded: this.founded, blessT: this.blessT, curseT: this.curseT, raidedT: this.raidedT, expandT: this.expandT,
      raidT: this.raidT, castaways: this.castaways, turretKills: this.turretKills, harbor: this.harbor, dir: this.dir, flags: this.flags, citizens: this.citizens,
      factors: this.factors, score: this.score, pairTier: this.pairTier, tradeVol: this.tradeVol,
      magicBought: this.magicBought, felled: this.felled, birthW: this.birthW,
      navy: this.navy, air: this.air, armor: this.armor, tech: this.tech, era: this.era, power: this.power,
      airBase: this.airBase, armyBase: this.armyBase, navyBase: this.navyBase, baseDir: this.baseDir,
      navStuck: this.navStuck, navBest: this.navBest, navTx: this.navTx, navTy: this.navTy, navDx: this.navDx, navDy: this.navDy, navOn: this.navOn, navIdle: this.navIdle,
    };
  }

  /** Non-array state as JSON-safe data. */
  toJSON() {
    return {
      wars: this.wars, raids: this.raids, bands: this.bands, pathQueue: this.pathQueue, nextId: this.nextId,
      version: this.version, tick: this.tick,
      routes: this.routes.map((r) => ({ ...r, path: Array.from(r.path) })),
      history: [...this.history.entries()],
      chronicle: this.chronicle,
      rng: this.rng.getState(),
      gov: this.politics.toJSON(),
      ruins: this.ruins,
      born: this.born,
      prisoners: this.prisoners,
      rankings: this.rankings,
    };
  }

  restoreJSON(j: ReturnType<Civ["toJSON"]>): void {
    this.wars = j.wars;
    this.raids = j.raids;
    this.bands = j.bands;
    this.pathQueue = j.pathQueue;
    this.nextId = j.nextId;
    this.version = j.version;
    this.tick = j.tick;
    this.routes = j.routes.map((r) => ({ ...r, path: Int32Array.from(r.path) }));
    this.history = new Map(j.history);
    this.chronicle = j.chronicle;
    this.rng.setState(j.rng);
    this.ruins = j.ruins ?? [];
    this.born = j.born ?? 0;
    this.prisoners = j.prisoners ?? 0;
    this.rankings = j.rankings ?? [];
    if (j.gov) this.politics.restoreJSON(j.gov);
    else for (let c = 0; c < MAX_CITIES; c++) if (this.alive[c]) this.politics.onFound(c); // older saves
    this.politics.unite(); // one nation per people, for saves from before that rule
  }
}

/** Rough value weights for picking a city's specialty. */
function worth(r: number): number {
  return r === Res.Mana || r === Res.Tools ? 2 : r === Res.Herbs ? 1.5 : 1;
}

export { FACTOR_NAMES };
