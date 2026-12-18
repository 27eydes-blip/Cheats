/**
 * City-to-city attitudes. Each direction (a → b) is a sum of named factors, so the UI can show
 * exactly why a city likes or hates another. Some factors are recomputed from the world each time
 * (values, trade, borders, culture, leaders, respect); others are memories that accumulate from
 * events and decay slowly (history, recent events, grievances).
 */
import { TICKS_PER_YEAR } from "../calendar";
import { PEOPLES, People, extra, seafaring } from "../../content/peoples";
import { DIST_SCALE } from "./founding";
import type { Civ } from "./civ";
import { declareWar, redAirFear, sideOf, sideTowns, warBetween, warOf } from "./war";
import { effects } from "./buildings";
import { Factor, MAX_CITIES, NF, NR, RelTier, Res, tierWithHysteresis } from "./types";

/** Per rebuild: memories fade. History (wars, aid) fades slowest. */
export const DECAY = { history: 0.996, events: 0.98, grievance: 0.993 };

export function pairKey(a: number, b: number): number {
  return a < b ? a * MAX_CITIES + b : b * MAX_CITIES + a;
}

export function addFactor(civ: Civ, a: number, b: number, f: Factor, v: number, limit: number): void {
  const k = (a * MAX_CITIES + b) * NF + f;
  const n = civ.factors[k] + v;
  civ.factors[k] = limit < 0 ? Math.max(limit, Math.min(-limit, n)) : Math.min(limit, Math.max(-limit, n));
}

export function resetPair(civ: Civ, a: number, b: number): void {
  for (const [x, y] of [[a, b], [b, a]]) {
    const k = x * MAX_CITIES + y;
    civ.factors.fill(0, k * NF, k * NF + NF);
    civ.score[k] = 0;
    civ.pairTier[k] = 0;
    civ.tradeVol[k] = 0;
    civ.magicBought[k] = 0;
    civ.felled[k] = 0;
  }
}

/** Total military weight of a city (used for respect and war decisions). */
export function strength(civ: Civ, c: number): number {
  return civ.army[c] * PEOPLES[civ.ruler[c]].war.attack * (0.5 + civ.morale[c] * 0.5) + civ.tier[c] * 2 + wardGuard(civ, c) + effects(civ, c).defense;
}

/** Sky-monk temple wards: every monk at prayer holds the gate, soldiers or not. */
export function wardGuard(civ: Civ, c: number): number {
  const P = PEOPLES[civ.ruler[c]];
  return P.war.style === "ward" ? civ.pop[c] * 0.3 * extra(P, "ward") : 0;
}

/**
 * Goodwill between a and b from shared enemies. A common war counts most: one of them is at
 * war with a nation the other already counts a rival or a foe (the enemy of my enemy). A
 * common rival counts a little.
 */
export function commonCause(civ: Civ, a: number, b: number): number {
  if (warBetween(civ, a, b)) return 0;
  for (const [x, y] of [[a, b], [b, a]]) {
    const war = warOf(civ, x);
    if (!war || sideOf(civ, war.w, y)) continue; // y in the same war: friend or foe already
    for (const f of sideTowns(civ, war.w, war.side === 1 ? 2 : 1)) if (civ.tierBetween(y, f) <= RelTier.Rival) return 24;
  }
  let rivals = 0;
  for (let c = 0; c < MAX_CITIES; c++) {
    if (c === a || c === b || !civ.alive[c]) continue;
    if (civ.tierBetween(a, c) <= RelTier.Rival && civ.tierBetween(b, c) <= RelTier.Rival) rivals++;
  }
  return Math.min(12, rivals * 4);
}

/** Recompute a's attitude toward every other city, update pair tiers, and maybe go to war. */
export function updateRelationsRow(civ: Civ, a: number): void {
  const A = PEOPLES[civ.ruler[a]];
  const leaderA = civ.leaderArch(a);
  for (let b = 0; b < MAX_CITIES; b++) {
    if (b === a || !civ.alive[b]) continue;
    const ab = a * MAX_CITIES + b;
    const k = ab * NF;
    const F = civ.factors;
    const pa = civ.ruler[a];
    const pb = civ.ruler[b];
    F[k + Factor.Values] = civ.attitude[pa][pb];
    // Trade: steady exchange builds goodwill; the Ashborn warm to whoever buys their magic.
    let trade = Math.min(30, civ.tradeVol[ab] * 0.9) * (0.7 + 0.6 * A.values.greed) * (pa === People.Tidewrights ? 1.3 : 1);
    // Oath-keepers (the Stonekin) hold steady partners dear.
    if (A.values.honor >= 0.8) trade *= 1.25;
    if (pa === People.Ashborn) trade += Math.min(28, civ.magicBought[ab] * 2.5);
    // ...and those who come to depend on that magic learn to overlook the secrecy.
    else if (pb === People.Ashborn) trade += Math.min(22, civ.magicBought[b * MAX_CITIES + a] * 1.5);
    F[k + Factor.Trade] = Math.min(40, trade);
    // Borders: overlapping lands breed friction; desert folk resent anyone sitting on scarce water.
    const d = civ.dist(a, b);
    // Borders rub where the cities' lands (radius plus a 10-tile hinterland each way) meet.
    const reach = civ.radius(a) + civ.radius(b) + 10;
    let border = d < reach ? -Math.min(25, (reach - d) * 1.6) : 0;
    if (pa === People.Dunewalkers && pb !== People.Dunewalkers && d < 30 * DIST_SCALE) {
      const w = civ.world;
      const ia = Math.floor(civ.y[a]) * w.w + Math.floor(civ.x[a]);
      const ib = Math.floor(civ.y[b]) * w.w + Math.floor(civ.x[b]);
      if (w.riverDist[ib] <= 2 && w.riverDist[ia] >= 4) border -= 14;
    }
    F[k + Factor.Borders] = border;
    F[k + Factor.Culture] = civ.people[a] === civ.people[b] ? 25 : pa === pb ? 15 : civ.people[b] === pa ? 6 : 0;
    F[k + Factor.History] *= DECAY.history;
    // Old friends grow closer: years of peace between friendly towns slowly ripen into alliance.
    if (civ.pairTier[ab] >= RelTier.Friendly && !warBetween(civ, a, b)) F[k + Factor.History] += 0.2;
    F[k + Factor.Events] *= DECAY.events;
    F[k + Factor.Grievance] *= DECAY.grievance;
    // Leaders: diplomats smooth things over, warlords don't; generous neighbours are welcome
    // (doubly so among the Dunewalkers, who honour a generous host).
    const leaderB = civ.leaderArch(b);
    F[k + Factor.Leader] = (leaderA.diplomacy - 0.5) * 16 - (leaderA.aggression - 0.4) * 12
      + (leaderB.generosity - 0.4) * 10 * (pa === People.Dunewalkers ? 2 : 1);
    // Foreign policy of A's government (trade-minded, isolationist, hawkish) and its scapegoats.
    // The enemy of my enemy: towns fighting the same foe make common cause (less so mere rivals).
    F[k + Factor.Leader] += commonCause(civ, a, b);
    const gm = civ.politics.modsFor(a);
    if (gm) {
      F[k + Factor.Leader] += gm.stance;
      if (gm.scapegoat === pb) F[k + Factor.Leader] -= 15;
    }
    // Proud peoples respect strength and despise weakness.
    if (A.values.pride >= 0.8) {
      const ratio = strength(civ, b) / (strength(civ, a) + 1);
      F[k + Factor.Respect] = Math.max(-20, Math.min(20, (ratio - 0.7) * 25));
    } else {
      F[k + Factor.Respect] = 0;
    }
    let s = 0;
    for (let f = 0; f < NF; f++) s += F[k + f];
    civ.score[ab] = Math.max(-100, Math.min(100, s));

    // Pair tier (symmetric) with hysteresis; changes go to the chronicle.
    const ba = b * MAX_CITIES + a;
    const ps = (civ.score[ab] + civ.score[ba]) / 2;
    const cur = civ.pairTier[ab] as RelTier;
    const nt = tierWithHysteresis(ps, cur);
    if (nt !== cur) {
      civ.pairTier[ab] = civ.pairTier[ba] = nt;
      announceTier(civ, a, b, cur, nt);
    }
    // Allies feed each other in hard times.
    if (nt === RelTier.Ally && civ.surplus(a, Res.Food) > 3 && civ.deficit(b, Res.Food) > 1 && !warBetween(civ, a, b)) {
      const amt = Math.min(civ.surplus(a, Res.Food), civ.deficit(b, Res.Food) + 4);
      civ.res[a * NR + Res.Food] -= amt;
      civ.res[b * NR + Res.Food] += amt;
      addFactor(civ, b, a, Factor.History, 5, 60);
      civ.log("aid", `${civ.name(a)} sent grain to its ally ${civ.name(b)}.`, a, b);
    }
    // Rivals and feuding cities may come to blows.
    if (nt <= RelTier.Rival && !warBetween(civ, a, b)) maybeWar(civ, a, b, nt, ps);
  }
}

function announceTier(civ: Civ, a: number, b: number, from: RelTier, to: RelTier): void {
  // Kin warming to kin is not news; quarrels between kin are.
  const kin = civ.people[a] === civ.people[b] && civ.ruler[a] === civ.ruler[b];
  if (kin && to >= RelTier.Neutral) return;
  const why = mainReason(civ, a, b, to < from, true);
  const A = civ.label(a);
  const B = civ.label(b);
  let text: string;
  switch (to) {
    case RelTier.Ally:
      text = `${cap(A)} and ${B} swore an alliance${why ? ` (${why})` : ""}.`;
      break;
    case RelTier.Feud:
      text = `${cap(A)} declared a feud on ${B}${why ? ` over ${why}` : ""}.`;
      break;
    case RelTier.Rival:
      text = from < to ? `${cap(A)} and ${B} have eased into a cold rivalry.` : `${cap(A)} now count ${B} as rivals${why ? `, over ${why}` : ""}.`;
      break;
    case RelTier.Friendly:
      text = from > to ? `The alliance of ${A} and ${B} has cooled to friendship.` : `${cap(A)} and ${B} have grown friendly${why ? ` (${why})` : ""}.`;
      break;
    default:
      // Drifting back to neutral is not news; it is only kept in the pair's own history.
      civ.addHistory(a, b, `${cap(A)} and ${B} drifted back to neutral terms.`);
      return;
  }
  civ.log(to >= RelTier.Friendly ? "friend" : to <= RelTier.Rival ? "rival" : "neutral", text, a, b);
}

const REASON_TEXT: Record<number, [string, string]> = {
  [Factor.Values]: ["old prejudices", "kindred customs"],
  [Factor.Trade]: ["trade", "thriving trade"],
  [Factor.Borders]: ["border lands", "open borders"],
  [Factor.Culture]: ["foreign ways", "shared blood"],
  [Factor.History]: ["old wars", "past aid"],
  [Factor.Leader]: ["their rulers' pride", "wise rulers"],
  [Factor.Events]: ["insults and rumours", "recent kindness"],
  [Factor.Grievance]: ["felled timber", "respect for the woods"],
  [Factor.Respect]: ["contempt for weakness", "respect for their strength"],
};

/** The dominant factor behind a change, as a short phrase. */
export function mainReason(civ: Civ, a: number, b: number, negative: boolean, dynamicOnly = false): string {
  let best = -1;
  let bv = 0;
  for (let f = 0; f < NF; f++) {
    // Fixed prejudices never change, so they rarely explain why something just did.
    if (dynamicOnly && (f === Factor.Values || f === Factor.Culture)) continue;
    const v = civ.factors[(a * MAX_CITIES + b) * NF + f] + civ.factors[(b * MAX_CITIES + a) * NF + f];
    if (negative ? v < bv : v > bv) {
      bv = v;
      best = f;
    }
  }
  if (best < 0) return dynamicOnly ? mainReason(civ, a, b, negative) : "";
  if (best === Factor.Grievance && negative) {
    // Grievances are felled timber unless the Ashborn burned the woods.
    if (civ.ruler[a] === People.Ashborn || civ.ruler[b] === People.Ashborn) return civ.felled[a * MAX_CITIES + b] + civ.felled[b * MAX_CITIES + a] > 2 ? "felled timber" : "smelter smoke";
    if (civ.felled[a * MAX_CITIES + b] + civ.felled[b * MAX_CITIES + a] < 1) return "smelter smoke";
  }
  return REASON_TEXT[best][negative ? 0 : 1];
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function maybeWar(civ: Civ, a: number, b: number, tier: RelTier, ps: number): void {
  if (civ.ruler[a] === People.Gloamkin) return; // the rim never strikes first
  if (PEOPLES[civ.ruler[a]].war.style === "ward") return; // nor do the sky monks
  const L = civ.leaderArch(a);
  // A nation fights one war at a time, with everything it has.
  if (warOf(civ, a) || warOf(civ, b) || civ.wars.length >= 8) return;
  const d = civ.dist(a, b);
  const naval = seafaring(civ.ruler[a]) && civ.canSail(a, b);
  if (d > (naval ? 110 : 70) * DIST_SCALE) return;
  const sa = strength(civ, a);
  const sb = strength(civ, b);
  if (civ.ruler[a] === People.Vorsk) {
    // The Vorsk mind their own business until they want more land or feel threatened.
    const v = vorskMotive(civ, a, b, sa, sb);
    if (!v) return;
    if (civ.pop[a] < 25 || civ.tick - civ.founded[b] < TICKS_PER_YEAR * 3) return;
    if (civ.rng.chance(v.p)) declareWar(civ, a, b, v.why);
    return;
  }
  // Every war ends with one nation destroyed: only start one you expect to win. Against the
  // Vorsk, fear of the Red Air asks for a much bigger edge, and still most leaders hold back.
  const dread = redAirFear(civ, b, a);
  if (sa < sb * ((tier === RelTier.Feud ? 1.0 : 1.3) + 2.5 * dread)) return;
  if (dread > 0 && civ.rng.chance(Math.min(0.9, dread * 1.5))) return;
  if (civ.pop[a] < 25) return;
  // Fledgling towns are left to find their feet.
  if (civ.tick - civ.founded[a] < TICKS_PER_YEAR * 3 || civ.tick - civ.founded[b] < TICKS_PER_YEAR * 3) return;
  const base = tier === RelTier.Feud ? 0.04 : 0.006;
  const gm = civ.politics.modsFor(a);
  const p = base * (0.4 + L.aggression * 1.4) * (1 + civ.unrest[a] * 0.5) * (ps < -80 ? 1.5 : 1) * (1 + (gm ? gm.aggression : 0));
  if (civ.rng.chance(p)) declareWar(civ, a, b, mainReason(civ, a, b, true, true) || "old hatreds");
}

/**
 * Why the Vorsk would march on town b, or null. They want land when their own towns are
 * crowded (and b is weaker), and strike first when a strong army stands close to their border.
 */
export function vorskMotive(civ: Civ, a: number, b: number, sa: number, sb: number): { why: string; p: number } | null {
  const d = civ.dist(a, b);
  const threat = d < 55 * DIST_SCALE && sb > sa * 0.6 && civ.army[b] > 8;
  const crowded = civ.pop[a] >= 70 && sa >= sb * 1.2;
  if (threat && sa >= sb * 0.7) return { why: "a threat on the northern border", p: 0.03 };
  if (crowded) return { why: "living space for the north", p: 0.012 };
  return null;
}

