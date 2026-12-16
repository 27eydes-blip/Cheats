/**
 * The Republic of the Dunes: a federal constitutional republic of all Dunewalker-ruled cities.
 *
 * Separation of powers (a Steward, a two-chamber legislature, a High Court), districts with
 * governors, fixed-term elections with primaries and an electoral college that can differ from the
 * popular vote, term limits, impeachment, judicial review and time-limited emergency powers.
 * Parties and their wings come from republic.json (all fictional). The dominant party wins most
 * elections, but angry voters can and do hand power to the small opposition.
 *
 * The democratic-backsliding pathway in gov.ts applies here exactly as to any other democracy.
 */
import repData from "../../content/republic.json";
import { personName } from "../../content/peoples";
import { TICKS_PER_SEASON, TICKS_PER_YEAR } from "../calendar";
import type { Rng } from "../rng";
import { FAC, FACTIONS, NFAC, POLICY_KEYS, Stage, pct, type Leader, type Policy, type Politics, type Polity } from "./gov";

// ---------------------------------------------------------------- content
export interface WingDef {
  key: string;
  name: string;
  policy: Policy;
  stance: string;
  factions: Record<string, number>;
}
export interface PartyDef {
  key: string;
  name: string;
  short: string;
  color: string;
  color2: string;
  symbol: string;
  base: number;
  platform: string;
  wings: WingDef[];
}
interface RepData {
  name: string;
  head: string;
  deputy: string;
  house: string;
  senate: string;
  court: string;
  governor: string;
  constitution: { articles: string[]; rights: string[] };
  parties: PartyDef[];
  debateLines: string[];
  scandalLines: string[];
}
export const REP = repData as unknown as RepData;
export const DOMINANT = REP.parties[0].key;
export const OPPOSITION = REP.parties[1].key;
export const partyDef = (k: string) => REP.parties.find((p) => p.key === k) ?? REP.parties[0];
export const wingDef = (party: string, wing: string) => partyDef(party).wings.find((w) => w.key === wing) ?? partyDef(party).wings[0];

/** The constitution's floor for rights; the High Court strikes down anything below it. */
export const RIGHTS_FLOOR = 0.55;
/** Establishing a state faith violates freedom of faith. */
export const RELIGION_CEILING = 0.82;
export const TERM_LIMIT = 2;
export const TERM_YEARS = 4;
export const EMERGENCY_MAX = TICKS_PER_YEAR;

// ---------------------------------------------------------------- state
export interface Candidate {
  party: string;
  wing: string;
  name: string;
  seed: number;
  charisma: number;
  incumbent: boolean;
  movement: boolean;
  poll: number;
}
export interface District {
  city: number;
  governor: { name: string; seed: number; party: string; wing: string };
  senators: [string, string];
  /** Seats in the House of Wells (by population). */
  seats: number;
  house: Record<string, number>;
  /** Party identification in this district. */
  id: Record<string, number>;
}
export interface ElectionResult {
  year: number;
  kind: "general" | "midterm";
  popular: Record<string, number>;
  electoral: Record<string, number>;
  winner: string;
  winnerName: string;
  popularWinner: string;
  turnout: number;
  differs: boolean;
  byDistrict: { city: number; winner: string; share: number }[];
  houseDecided: boolean;
}
export interface RepState {
  steward: Leader & { party: string; wing: string };
  vice: { name: string; seed: number };
  districts: District[];
  /** National party identification. */
  partyId: Record<string, number>;
  /** Support for each wing inside the dominant party (sums to 1). */
  wings: Record<string, number>;
  /** Voter anger at the party in power (0..1). */
  anger: number;
  nextGeneral: number;
  nextMidterm: number;
  campaign: { start: number; candidates: Candidate[]; nominee: Candidate | null; opp: Candidate | null; third: Candidate | null; debate: boolean; endorsements: string[] } | null;
  scandal: { who: string; severity: number; t: number; text: string } | null;
  stance: string;
  suspended: boolean;
  contested: boolean;
  stewardIsMovement: boolean;
  results: ElectionResult[];
  amendments: string[];
  lawsStruck: number;
  festivalUntil: number;
  yearsInPower: Record<string, number>;
  stats: {
    generals: number; domWins: number; oppWins: number; otherWins: number; ecSplit: number; peaceful: number; contested: number;
    impeachments: number; removals: number; struck: number; primaries: number; primaryUpsets: number; splits: number; governorResists: number; vetoesOverridden: number;
  };
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function newRepublic(pol: Politics, p: Polity): RepState {
  const now = pol.env.tick;
  const rng = pol.rng;
  const partyId: Record<string, number> = {};
  for (const party of REP.parties) partyId[party.key] = party.base;
  const wingKeys = partyDef(DOMINANT).wings.map((w) => w.key);
  const wings: Record<string, number> = {};
  for (const w of wingKeys) wings[w] = 1 / wingKeys.length;
  const wing = rng.pick(wingKeys);
  const st = pol.newLeaderObj(p.people, now);
  const rep: RepState = {
    steward: { ...st, party: DOMINANT, wing }, vice: newPerson(pol, p.people), districts: [], partyId, wings, anger: 0.1,
    nextGeneral: now + TERM_YEARS * TICKS_PER_YEAR, nextMidterm: now + 2 * TICKS_PER_YEAR, campaign: null, scandal: null,
    stance: wingDef(DOMINANT, wing).stance, suspended: false, contested: false, stewardIsMovement: false, results: [], amendments: [],
    lawsStruck: 0, festivalUntil: 0, yearsInPower: { [DOMINANT]: 0 },
    stats: { generals: 0, domWins: 0, oppWins: 0, otherWins: 0, ecSplit: 0, peaceful: 0, contested: 0, impeachments: 0, removals: 0, struck: 0, primaries: 0, primaryUpsets: 0, splits: 0, governorResists: 0, vetoesOverridden: 0 },
  };
  p.leader = rep.steward;
  return rep;
}

function newPerson(pol: Politics, people: number) {
  const seed = pol.rng.nextU32();
  return { name: personName(people, seed), seed };
}

function districtOf(pol: Politics, p: Polity, c: number): District {
  const rep = p.rep!;
  let d = rep.districts.find((x) => x.city === c);
  if (!d) {
    const lean = pol.env.blended(c) || pol.env.people(c) !== p.people ? 0.12 : 0;
    const id: Record<string, number> = {};
    for (const party of REP.parties) id[party.key] = rep.partyId[party.key];
    id[DOMINANT] -= lean;
    id[OPPOSITION] += lean;
    const person = newPerson(pol, p.people);
    d = {
      city: c, governor: { ...person, party: DOMINANT, wing: topWing(rep) }, senators: [DOMINANT, DOMINANT], seats: 1,
      house: { [DOMINANT]: 1 }, id,
    };
    rep.districts.push(d);
  }
  return d;
}

export function onRepublicConquest(pol: Politics, p: Polity, c: number): void {
  const d = districtOf(pol, p, c);
  // Newly joined districts lean toward the opposition for a generation.
  d.id[DOMINANT] = clamp(d.id[DOMINANT] - 0.1);
  d.id[OPPOSITION] = clamp(d.id[OPPOSITION] + 0.1);
}

function topWing(rep: RepState): string {
  return Object.entries(rep.wings).sort((a, b) => b[1] - a[1])[0][0];
}

// ---------------------------------------------------------------- pure rules (tested directly)
/** Electoral college: winner-take-all per district; a majority of electoral votes wins, else the House decides. */
export function tallyElection(
  districts: { votes: Record<string, number>; ev: number }[], houseSeats: Record<string, number>,
): { popular: Record<string, number>; electoral: Record<string, number>; winner: string; popularWinner: string; differs: boolean; houseDecided: boolean } {
  const popular: Record<string, number> = {};
  const electoral: Record<string, number> = {};
  let totalEv = 0;
  for (const d of districts) {
    let best = "";
    let bv = -1;
    for (const [k, v] of Object.entries(d.votes)) {
      popular[k] = (popular[k] ?? 0) + v;
      if (v > bv || (v === bv && k < best)) {
        bv = v;
        best = k;
      }
    }
    electoral[best] = (electoral[best] ?? 0) + d.ev;
    totalEv += d.ev;
  }
  const byPop = Object.entries(popular).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const byEv = Object.entries(electoral).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  let winner = byEv[0][0];
  let houseDecided = false;
  if (byEv[0][1] * 2 <= totalEv) {
    // No majority: the House of Wells chooses between the top two.
    const top = byEv.slice(0, 2).map((e) => e[0]);
    winner = top.sort((a, b) => (houseSeats[b] ?? 0) - (houseSeats[a] ?? 0))[0];
    houseDecided = true;
  }
  return { popular, electoral, winner, popularWinner: byPop[0][0], differs: byPop[0][0] !== winner, houseDecided };
}

/** Plurality primary among candidates, given each candidate's support. */
export function resolvePrimary(support: { key: string; votes: number }[]): { winner: string; share: number; runnerUp: string; runnerShare: number } {
  const total = support.reduce((s, c) => s + c.votes, 0) || 1;
  const sorted = [...support].sort((a, b) => b.votes - a.votes || (a.key < b.key ? -1 : 1));
  return { winner: sorted[0].key, share: sorted[0].votes / total, runnerUp: sorted[1]?.key ?? "", runnerShare: (sorted[1]?.votes ?? 0) / total };
}

export function canRunAgain(terms: number): boolean {
  return terms < TERM_LIMIT;
}

/** Impeachment: a House majority impeaches, two thirds of the Senate convict. */
export function impeachmentVote(house: Record<string, number>, senate: Record<string, number>, stewardParty: string, severity: number): { impeached: boolean; removed: boolean; houseYes: number; senateYes: number } {
  const vote = (ch: Record<string, number>, defect: number) => {
    let yes = 0;
    let all = 0;
    for (const [k, v] of Object.entries(ch)) {
      all += v;
      yes += k === stewardParty ? v * defect : v;
    }
    return all ? yes / all : 0;
  };
  const houseYes = vote(house, clamp((severity - 0.45) * 1.6));
  const senateYes = vote(senate, clamp((severity - 0.55) * 1.6));
  const impeached = houseYes > 0.5;
  return { impeached, removed: impeached && senateYes >= 2 / 3, houseYes, senateYes };
}

/** Judicial review: which parts of a policy set are unconstitutional (empty = all lawful). */
export function unconstitutional(pol: Policy, emergencyYears: number): string[] {
  const out: string[] = [];
  if (pol.rights < RIGHTS_FLOOR) out.push("rights");
  if (pol.religion > RELIGION_CEILING) out.push("religion");
  if (emergencyYears > 1) out.push("emergency");
  return out;
}

// ---------------------------------------------------------------- seasonal politics
export function republicSeason(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const { env, rng } = pol;
  const now = env.tick;
  // Districts follow the member cities.
  rep.districts = rep.districts.filter((d) => p.cities.includes(d.city));
  for (const c of p.cities) {
    const d = districtOf(pol, p, c);
    d.seats = Math.max(1, Math.round(env.pop(c) / 25));
  }
  if (rep.suspended) {
    p.leader = rep.steward;
    return;
  }
  const inPower = rep.steward.party;
  rep.yearsInPower[inPower] = (rep.yearsInPower[inPower] ?? 0) + 0.25;
  // ---- mood: voters punish the party in power for hard times, scandal, corruption and fatigue
  const scandal = rep.scandal ? rep.scandal.severity * clamp(1 - (now - rep.scandal.t) / (TICKS_PER_YEAR * 2)) : 0;
  const fatigue = Math.min(0.25, (rep.yearsInPower[inPower] ?? 0) * 0.012);
  const target = clamp(0.1 + (0.62 - p.prosperity) * 1.2 + p.corruption * 0.45 + scandal * 0.45 + fatigue + p.crisis * 0.35 + rng.range(-0.05, 0.05));
  rep.anger = lerp(rep.anger, target, 0.3);
  // ---- party identification drifts back toward the culture's long-run lean
  for (const party of REP.parties) rep.partyId[party.key] = lerp(rep.partyId[party.key], party.base, 0.015);
  for (const d of rep.districts) for (const party of REP.parties) d.id[party.key] = lerp(d.id[party.key], rep.partyId[party.key] + (party.key === OPPOSITION ? districtLean(pol, p, d.city) : party.key === DOMINANT ? -districtLean(pol, p, d.city) : 0), 0.05);
  // ---- wings inside the dominant party follow their factions' fortunes
  for (const w of partyDef(DOMINANT).wings) {
    let s = 0.1;
    for (const [f, wt] of Object.entries(w.factions)) {
      const F = p.factions[FAC[f]];
      s += wt * (F.influence * 3 + F.grievance * (w.key === "populists" ? 1.5 : 0.4) + F.wealth * (w.key === "freetraders" ? 0.6 : 0.2));
    }
    rep.wings[w.key] = lerp(rep.wings[w.key], s, 0.2);
  }
  const ws = Object.values(rep.wings).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(rep.wings)) rep.wings[k] /= ws;

  // ---- governing: policy follows the Steward's wing, moderated by divided government
  governing(pol, p);
  // ---- scandals (more likely with corruption)
  if (!rep.scandal || now - rep.scandal.t > TICKS_PER_YEAR * 2) {
    if (rng.chance(0.015 + p.corruption * 0.06)) {
      const onSteward = rng.chance(0.5);
      const d = rng.pick(rep.districts);
      const who = onSteward ? `${REP.head} ${rep.steward.name}` : `${REP.governor} ${d.governor.name} of ${env.cityName(d.city)}`;
      const text = rng.pick(REP.scandalLines).replace("{who}", who).replace("{city}", env.cityName(d.city));
      rep.scandal = { who: onSteward ? rep.steward.name : d.governor.name, severity: 0.3 + rng.next() * 0.6 * (0.5 + p.corruption), t: now, text };
      pol.say(p, "scandal", `Scandal: ${text}`);
    }
  }
  // ---- impeachment
  if (rep.scandal && rep.scandal.who === rep.steward.name && rep.scandal.severity > 0.55 && now - rep.scandal.t < TICKS_PER_SEASON * 2 && !rep.campaign) {
    const v = impeachmentVote(houseTotals(rep), senateTotals(rep), rep.steward.party, rep.scandal.severity);
    if (v.impeached) {
      rep.stats.impeachments++;
      if (v.removed) {
        rep.stats.removals++;
        pol.say(p, "impeach", `The ${REP.house} impeached ${REP.head} ${rep.steward.name} (${pct(v.houseYes)}), and the ${REP.senate} convicted (${pct(v.senateYes)}). ${REP.deputy} ${rep.vice.name} takes the oath.`);
        succeed(pol, p);
      } else {
        pol.say(p, "impeach", `${REP.head} ${rep.steward.name} was impeached by the ${REP.house} (${pct(v.houseYes)}) but acquitted by the ${REP.senate} (${pct(v.senateYes)}).`);
      }
      rep.scandal.severity *= 0.5;
    }
  }
  // ---- emergencies are time-limited and reviewable
  if (p.emergencyUntil > now && !p.movement && rng.chance(p.courts * 0.4)) {
    p.emergencyUntil = now;
    pol.say(p, "court", `The ${REP.court} reviews the emergency decree and ends it: "the emergency has passed".`);
  }
  // ---- the Steward ages
  rep.steward.age += 0.25;
  if (rep.steward.age > rep.steward.life) {
    pol.say(p, "succession", `${REP.head} ${rep.steward.name} has died in office. ${REP.deputy} ${rep.vice.name} takes the oath; power passes peacefully.`);
    succeed(pol, p);
  }
  // ---- elections
  if (now >= rep.nextGeneral - TICKS_PER_SEASON * 3 && !rep.campaign) startCampaign(pol, p);
  if (rep.campaign) campaignSeason(pol, p);
  if (now >= rep.nextGeneral) generalElection(pol, p);
  else if (now >= rep.nextMidterm) midterm(pol, p);
  rep.stance = rep.stewardIsMovement ? "hawkish" : wingDef(rep.steward.party, rep.steward.wing).stance;
  p.leader = rep.steward;
  rep.contested = false;
}

function districtLean(pol: Politics, p: Polity, c: number): number {
  return pol.env.blended(c) || pol.env.people(c) !== p.people ? 0.12 : 0;
}

function succeed(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const now = pol.env.tick;
  const v = rep.vice;
  rep.steward = { ...pol.newLeaderObj(p.people, now), name: v.name, seed: v.seed, party: rep.steward.party, wing: rep.steward.wing, terms: 1 };
  rep.vice = newPerson(pol, p.people);
  rep.stewardIsMovement = false;
}

function governing(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const { env, rng } = pol;
  const now = env.tick;
  const platform = wingDef(rep.steward.party, rep.steward.wing).policy;
  const house = houseTotals(rep);
  const senate = senateTotals(rep);
  const hMaj = majority(house);
  const sMaj = majority(senate);
  const divided = hMaj !== rep.steward.party || sMaj !== rep.steward.party;
  const other = partyDef(rep.steward.party === DOMINANT ? OPPOSITION : DOMINANT).wings[0].policy;
  const target: Policy = { ...p.policy };
  for (const k of POLICY_KEYS) target[k] = divided ? lerp(platform[k], other[k], 0.4) : platform[k];
  // Most Stewards keep their programme within the constitution; a few push past it and meet the court.
  if (rep.steward.seed % 100 < 85 && !rep.stewardIsMovement) {
    target.rights = Math.max(target.rights, RIGHTS_FLOOR + 0.04);
    target.religion = Math.min(target.religion, RELIGION_CEILING - 0.04);
  }
  if (rep.stewardIsMovement || p.movement?.stage === Stage.Office) {
    target.rights = Math.min(target.rights, 0.3);
    target.military = 0.85;
    target.border = 0.9;
    target.federal = 0.9;
  }
  for (const k of POLICY_KEYS) p.policy[k] = clamp(lerp(p.policy[k], target[k], 0.2));
  // A named act passes now and then; the courts may strike it down.
  if (rng.chance(0.25)) {
    const k = rng.pick(POLICY_KEYS);
    const dir = Math.sign(target[k] - p.policy[k]) || (rng.chance(0.5) ? 1 : -1);
    p.policy[k] = clamp(p.policy[k] + dir * 0.06);
  }
  const bad = unconstitutional(p.policy, p.emergencyUntil > now ? (now - (p.emergencyUntil - EMERGENCY_MAX)) / TICKS_PER_YEAR : 0);
  if (bad.length && !p.movement?.purged.courts && rng.chance(0.3 + p.courts * 0.65)) {
    rep.lawsStruck++;
    rep.stats.struck++;
    const what = bad[0] === "rights" ? "an act restricting speech and assembly" : bad[0] === "religion" ? "an act establishing a state faith" : "the renewal of emergency powers";
    if (bad.includes("rights")) p.policy.rights = RIGHTS_FLOOR + 0.05;
    if (bad.includes("religion")) p.policy.religion = RELIGION_CEILING - 0.05;
    if (bad.includes("emergency")) p.emergencyUntil = now;
    pol.say(p, "court", `The ${REP.court} struck down ${what} as unconstitutional.`);
  }
  // Governors resist federal overreach.
  if (p.policy.federal > 0.7) {
    const rebels = rep.districts.filter((d) => d.governor.party !== rep.steward.party || d.governor.wing === "libertarians");
    if (rebels.length && rng.chance(0.3)) {
      const d = rng.pick(rebels);
      rep.stats.governorResists++;
      p.policy.federal = clamp(p.policy.federal - 0.08);
      pol.say(p, "federal", `${REP.governor} ${d.governor.name} of ${env.cityName(d.city)} refuses to enforce the new federal water decree.`);
    }
  }
}

// ---------------------------------------------------------------- campaigns and elections
function startCampaign(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const { rng, env } = pol;
  const cands: Candidate[] = [];
  const mk = (party: string, wing: string, incumbent = false, movement = false): Candidate => {
    if (incumbent) return { party, wing, name: rep.steward.name, seed: rep.steward.seed, charisma: rep.steward.charisma, incumbent, movement: rep.stewardIsMovement, poll: 0 };
    if (movement && p.movement) return { party, wing, name: p.movement.leader.name, seed: p.movement.leader.seed, charisma: p.movement.leader.charisma, incumbent, movement, poll: 0 };
    const x = newPerson(pol, p.people);
    return { party, wing, name: x.name, seed: x.seed, charisma: rng.next(), incumbent, movement, poll: 0 };
  };
  const incRuns = canRunAgain(rep.steward.terms);
  for (const w of partyDef(DOMINANT).wings) {
    if (incRuns && rep.steward.party === DOMINANT && w.key === rep.steward.wing) cands.push(mk(DOMINANT, w.key, true));
    else if (!(incRuns && rep.steward.party === DOMINANT) || rng.chance(0.35)) cands.push(mk(DOMINANT, w.key));
  }
  // A rising movement's leader runs in the dominant party's primary as a populist outsider.
  if (p.movement && p.movement.stage <= Stage.Rising && p.movement.support > 0.08) cands.push(mk(DOMINANT, "populists", false, true));
  rep.campaign = { start: env.tick, candidates: cands, nominee: null, opp: null, third: null, debate: false, endorsements: [] };
  rep.festivalUntil = rep.nextGeneral + TICKS_PER_SEASON;
  pol.say(p, "campaign", `The campaign for ${REP.head} begins across the Dunes: ${cands.length} hopefuls seek the ${partyDef(DOMINANT).short}' nomination.`);
}

function campaignSeason(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const cp = rep.campaign!;
  const { rng, env } = pol;
  const city = env.cityName(rng.pick(p.cities));
  if (!cp.nominee) {
    // Primaries.
    rep.stats.primaries++;
    const support = cp.candidates.map((c) => ({
      key: c.name,
      votes: (c.movement ? Math.min(0.9, (p.movement?.support ?? 0) * 2.2) : rep.wings[c.wing]) * (0.6 + c.charisma * 0.8) * (c.incumbent ? 1.8 : 1) * (0.85 + rng.next() * 0.3),
    }));
    const r = resolvePrimary(support);
    const nominee = cp.candidates.find((c) => c.name === r.winner)!;
    cp.nominee = nominee;
    const fav = cp.candidates.slice().sort((a, b) => (rep.wings[b.wing] ?? 0) - (rep.wings[a.wing] ?? 0))[0];
    if (fav.name !== nominee.name && !nominee.incumbent) rep.stats.primaryUpsets++;
    pol.say(p, "primary", `${nominee.name} (${wingDef(DOMINANT, nominee.wing).name}) wins the ${partyDef(DOMINANT).short}' primary with ${pct(r.share)}${r.runnerUp ? `, ahead of ${r.runnerUp} (${pct(r.runnerShare)})` : ""}.`);
    // A bitter, close primary can split the party.
    const runner = cp.candidates.find((c) => c.name === r.runnerUp);
    if (runner && r.share < 0.42 && r.runnerShare > 0.3 && rng.chance(0.15)) {
      cp.third = { ...runner, party: "independent" };
      rep.stats.splits++;
      pol.say(p, "primary", `Furious, ${runner.name}'s ${wingDef(DOMINANT, runner.wing).name.toLowerCase()} walk out and run ${runner.name} as an independent. The ${partyDef(DOMINANT).short} split.`);
    }
    if (nominee.movement && p.movement) p.movement.support = clamp(p.movement.support + 0.05);
    const oppInc = rep.steward.party === OPPOSITION && canRunAgain(rep.steward.terms);
    cp.opp = oppInc
      ? { party: OPPOSITION, wing: rep.steward.wing, name: rep.steward.name, seed: rep.steward.seed, charisma: rep.steward.charisma, incumbent: true, movement: false, poll: 0 }
      : { party: OPPOSITION, wing: partyDef(OPPOSITION).wings[0].key, ...newPerson(pol, p.people), charisma: rng.next(), incumbent: false, movement: false, poll: 0 };
    // Factions endorse.
    for (let f = 0; f < NFAC; f++) {
      if (p.factions[f].loyalty > 0.6 && rng.chance(0.3)) {
        const w = wingDef(DOMINANT, nominee.wing);
        const who = (w.factions[FACTIONS[f].key] ?? 0) > 0.1 ? nominee.name : cp.opp.name;
        cp.endorsements.push(`${FACTIONS[f].name} for ${who}`);
      }
    }
    if (cp.endorsements.length) pol.say(p, "campaign", `Endorsements: ${cp.endorsements.slice(0, 3).join("; ")}.`);
    return;
  }
  if (!cp.debate) {
    cp.debate = true;
    const a = cp.nominee;
    const b = cp.opp!;
    const line = rng.pick(REP.debateLines).replace("{a}", a.name).replace("{b}", b.name).replace("{city}", city);
    const swing = (a.charisma - b.charisma) * 0.04 + rng.range(-0.03, 0.03);
    a.charisma = clamp(a.charisma + swing);
    b.charisma = clamp(b.charisma - swing);
    pol.say(p, "debate", `Debate: ${line}`);
  }
  // Polling.
  const poll = projectVote(pol, p, true);
  const total = Object.values(poll).reduce((x, y) => x + y, 0) || 1;
  const dom = (poll[DOMINANT] ?? 0) / total;
  const opp = (poll[OPPOSITION] ?? 0) / total;
  pol.say(p, "poll", `Poll: ${cp.nominee.name} (${partyDef(DOMINANT).short}) ${pct(dom)}, ${cp.opp!.name} (${partyDef(OPPOSITION).short}) ${pct(opp)}.`);
}

/** Votes per party per district (pure given the rng). */
function districtVotes(pol: Politics, p: Polity, d: District, noise: boolean): Record<string, number> {
  const rep = p.rep!;
  const { env, rng } = pol;
  const cp = rep.campaign;
  const n = Math.max(1, env.pop(d.city));
  const inc = rep.steward.party;
  const anger = clamp(rep.anger + (noise ? rng.range(-0.05, 0.05) : 0) + (env.happiness(d.city) < 0.4 ? 0.08 : 0));
  const dom = cp?.nominee;
  const opp = cp?.opp;
  const charm = (dom?.charisma ?? 0.5) - (opp?.charisma ?? 0.5);
  // Identifiers of the party in power defect when angry; the other side's identifiers stay loyal.
  const idDom = d.id[DOMINANT];
  const idOpp = d.id[OPPOSITION];
  const idMin = 1 - idDom - idOpp;
  const votes: Record<string, number> = {};
  let domV: number;
  let oppV: number;
  if (inc === DOMINANT) {
    const defect = clamp(0.03 + Math.max(0, anger - 0.2) * 1.25 - charm * 0.12);
    domV = idDom * (1 - defect) * (0.55 + 0.3 * (1 - anger));
    oppV = idOpp * 0.8 + idDom * defect * 0.75;
    votes.freewells = idMin * 0.7 + idDom * defect * 0.1;
  } else {
    const defect = clamp(0.15 + anger * 0.6 + charm * 0.15);
    domV = idDom * 0.75 * (1 - Math.max(0, 0.35 - anger) * 0.8);
    oppV = idOpp * (1 - defect) * 0.8 + idDom * Math.max(0, 0.35 - anger) * 0.6;
    votes.freewells = idMin * 0.7;
  }
  votes[DOMINANT] = domV;
  votes[OPPOSITION] = oppV;
  if (cp?.third) {
    const t = domV * 0.3;
    votes[DOMINANT] -= t;
    votes.independent = t;
  }
  for (const k of Object.keys(votes)) votes[k] = Math.max(0, votes[k]) * n;
  return votes;
}

function projectVote(pol: Politics, p: Polity, noise: boolean): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of p.rep!.districts) for (const [k, v] of Object.entries(districtVotes(pol, p, d, noise))) out[k] = (out[k] ?? 0) + v;
  return out;
}

function generalElection(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const { env, rng } = pol;
  const now = env.tick;
  if (!rep.campaign) startCampaign(pol, p);
  while (!rep.campaign!.nominee) campaignSeason(pol, p);
  const cp = rep.campaign!;
  rep.stats.generals++;
  p.stats.elections++;
  const dvotes = rep.districts.map((d) => ({ d, votes: districtVotes(pol, p, d, true), ev: d.seats + 2 }));
  const t = tallyElection(dvotes.map((x) => ({ votes: x.votes, ev: x.ev })), houseTotals(rep));
  const pops = Object.values(t.popular).reduce((a, b) => a + b, 0);
  const electorate = rep.districts.reduce((s, d) => s + Math.max(1, env.pop(d.city)), 0);
  const turnout = clamp(pops / electorate);
  const cand = t.winner === DOMINANT ? cp.nominee! : t.winner === OPPOSITION ? cp.opp! : t.winner === "independent" && cp.third ? cp.third : cp.opp!;
  const year = Math.floor(now / TICKS_PER_YEAR) + 1;
  const res: ElectionResult = {
    year, kind: "general", popular: t.popular, electoral: t.electoral, winner: t.winner, winnerName: cand.name, popularWinner: t.popularWinner,
    turnout, differs: t.differs, byDistrict: dvotes.map((x) => ({ city: x.d.city, winner: Object.entries(x.votes).sort((a, b) => b[1] - a[1])[0][0], share: shareOf(x.votes) })),
    houseDecided: t.houseDecided,
  };
  rep.results.push(res);
  if (rep.results.length > 12) rep.results.shift();
  if (t.winner === DOMINANT) rep.stats.domWins++;
  else if (t.winner === OPPOSITION) rep.stats.oppWins++;
  else rep.stats.otherWins++;
  if (t.differs) rep.stats.ecSplit++;
  const prevParty = rep.steward.party;
  const incumbentLost = prevParty !== t.winner || (cp.nominee && !cp.nominee.incumbent && t.winner === DOMINANT && prevParty === DOMINANT && false);
  const evTot = Object.values(t.electoral).reduce((a, b) => a + b, 0);
  const pname = (k: string) => (k === "independent" ? "independent" : partyDef(k).short);
  let line = `Election night: ${cand.name} (${pname(t.winner)}) is elected ${REP.head} with ${t.electoral[t.winner] ?? 0} of ${evTot} electoral votes and ${pct((t.popular[t.winner] ?? 0) / pops)} of the popular vote; turnout ${pct(turnout)}.`;
  if (t.differs) line += ` ${pname(t.popularWinner)} won more votes but lost the electoral college.`;
  if (t.houseDecided) line += ` No majority — the ${REP.house} decided.`;
  // Transfer of power.
  const movementIncumbent = rep.stewardIsMovement && prevParty !== t.winner;
  if (movementIncumbent && p.armyLoyalty < 0.5 && p.courts < 0.4) {
    rep.contested = true;
    rep.stats.contested++;
    pol.say(p, "election", `${line} ${rep.steward.name} refuses to concede.`);
  } else {
    if (incumbentLost) {
      rep.stats.peaceful++;
      p.stats.incumbentLost++;
      line += ` ${rep.steward.name} concedes; power passes peacefully.`;
    }
    pol.say(p, "election", line);
    if (cand.name === rep.steward.name && cand.party === prevParty) {
      rep.steward.terms++;
    } else {
      rep.steward = { ...pol.newLeaderObj(p.people, now), name: cand.name, seed: cand.seed, charisma: cand.charisma, party: t.winner === "independent" ? DOMINANT : t.winner, wing: cand.wing, terms: 1 };
      rep.vice = newPerson(pol, p.people);
      rep.stewardIsMovement = cand.movement;
      if (prevParty !== rep.steward.party) rep.yearsInPower = { [rep.steward.party]: 0 };
      if (cand.movement && p.movement) {
        p.movement.stage = Stage.Office;
        p.movement.stageT = now;
        pol.say(p, "movement", `The ${p.movement.name} has won the Republic's highest office by the ballot.`);
      }
    }
  }
  // Defectors who voted against their party drift a little (switching).
  if (t.winner !== prevParty) {
    rep.partyId[t.winner === "independent" ? DOMINANT : t.winner] = clamp((rep.partyId[t.winner] ?? 0) + 0.02);
  }
  congress(pol, p, dvotes.map((x) => ({ d: x.d, votes: x.votes })), true);
  rep.nextGeneral = now + TERM_YEARS * TICKS_PER_YEAR;
  rep.nextMidterm = now + 2 * TICKS_PER_YEAR;
  rep.campaign = null;
  rep.scandal = null;
  void rng;
}

function midterm(pol: Politics, p: Polity): void {
  const rep = p.rep!;
  const now = pol.env.tick;
  const dvotes = rep.districts.map((d) => ({ d, votes: districtVotes(pol, p, d, true) }));
  congress(pol, p, dvotes, false);
  rep.nextMidterm = now + TERM_YEARS * TICKS_PER_YEAR;
  const h = houseTotals(rep);
  const s = senateTotals(rep);
  pol.say(p, "election", `Midterms: the ${REP.house} is now ${fmtSeats(h)}; the ${REP.senate} ${fmtSeats(s)}.`);
}

/** House seats, senators (one seat per district each cycle) and governors (at midterms). */
function congress(pol: Politics, p: Polity, dv: { d: District; votes: Record<string, number> }[], general: boolean): void {
  const { rng } = pol;
  for (const { d, votes } of dv) {
    const tot = Object.values(votes).reduce((a, b) => a + b, 0) || 1;
    d.house = {};
    for (let s = 0; s < d.seats; s++) {
      // Each seat is a smaller constituency: local swings let the minority win some.
      let best = DOMINANT;
      let bv = -1;
      for (const [k, v] of Object.entries(votes)) {
        const sh = v / tot + rng.range(-0.18, 0.18);
        if (sh > bv) {
          bv = sh;
          best = k === "independent" ? DOMINANT : k;
        }
      }
      d.house[best] = (d.house[best] ?? 0) + 1;
    }
    const win = Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
    const w = win === "independent" ? DOMINANT : win;
    d.senators[general ? 0 : 1] = w;
    if (!general) {
      d.governor = { ...newPerson(pol, p.people), party: w, wing: w === DOMINANT ? topWing(p.rep!) : partyDef(w).wings[0].key };
    }
  }
}

export function houseTotals(rep: RepState): Record<string, number> {
  const t: Record<string, number> = {};
  for (const d of rep.districts) for (const [k, v] of Object.entries(d.house)) t[k] = (t[k] ?? 0) + v;
  return t;
}

export function senateTotals(rep: RepState): Record<string, number> {
  const t: Record<string, number> = {};
  for (const d of rep.districts) for (const k of d.senators) t[k] = (t[k] ?? 0) + 1;
  return t;
}

function majority(t: Record<string, number>): string {
  return Object.entries(t).sort((a, b) => b[1] - a[1])[0]?.[0] ?? DOMINANT;
}

function fmtSeats(t: Record<string, number>): string {
  return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${partyDef(k).short}`).join(", ");
}

function shareOf(v: Record<string, number>): number {
  const tot = Object.values(v).reduce((a, b) => a + b, 0) || 1;
  return Math.max(...Object.values(v)) / tot;
}

// ---------------------------------------------------------------- citizens
/** A Dunewalker citizen's party (deterministic from the entity id and the district's leanings). */
export function citizenParty(rep: RepState, city: number, entity: number, rngLike: (n: number) => number): { party: string; wing: string } {
  const d = rep.districts.find((x) => x.city === city);
  const id = d?.id ?? rep.partyId;
  let r = rngLike(entity * 2654435761);
  let party = DOMINANT;
  for (const pdef of REP.parties) {
    r -= id[pdef.key] ?? 0;
    if (r <= 0) {
      party = pdef.key;
      break;
    }
  }
  let wing = partyDef(party).wings[0].key;
  if (party === DOMINANT) {
    let q = rngLike(entity * 40503 + 17);
    for (const [k, v] of Object.entries(rep.wings)) {
      q -= v;
      if (q <= 0) {
        wing = k;
        break;
      }
    }
  }
  return { party, wing };
}

// ---------------------------------------------------------------- divine actions specific to the republic
export function republicDivine(pol: Politics, p: Polity, act: string): string | null {
  const rep = p.rep!;
  if (act === "festival") {
    rep.festivalUntil = pol.env.tick + TICKS_PER_YEAR;
    return act;
  }
  return null;
}

export type { Rng };
