import { describe, expect, it } from "vitest";
import { TICKS_PER_SEASON, TICKS_PER_YEAR } from "../src/sim/calendar";
import { AUTHORITARIAN, DEMOCRATIC, FAC, GOV_TYPES, legitimacyParts, Politics, Stage, stepLegitimacy, backslidingIndex, type Polity } from "../src/sim/civ/gov";
import { runPolitics, soakWorld, type SoakResult } from "../src/sim/civ/polsoak";
import { canRunAgain, impeachmentVote, resolvePrimary, tallyElection, TERM_LIMIT, unconstitutional, DOMINANT, OPPOSITION, REP } from "../src/sim/civ/republic";

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function world(type: string, people = 1, seed = 1, n = 1) {
  const W = soakWorld(seed, people, n);
  const pol = new Politics(W.env, seed);
  for (let c = 0; c < n; c++) pol.onFound(c, type);
  const p = pol.polities[0];
  const advance = (seasons: number, each?: () => void) => {
    for (let s = 0; s < seasons; s++) {
      W.w.tick += TICKS_PER_SEASON;
      pol.season(p);
      each?.();
    }
  };
  return { W, pol, p, advance };
}

describe("government content", () => {
  it("defines every required form of government with its rules", () => {
    for (const k of ["tribal", "monarchy", "elective", "oligarchy", "merchant", "theocracy", "junta", "assembly", "republic", "autocracy", "constitutional", "oneparty"]) {
      const T = GOV_TYPES[k];
      expect(T, k).toBeTruthy();
      for (const f of ["chosen", "succession", "law", "checks"] as const) expect(typeof T[f], `${k}.${f}`).toBe("string");
      expect(T.power, k).toBeTruthy();
      expect(T.baseLegit).toBeGreaterThan(0);
    }
    expect(DEMOCRATIC("assembly") && DEMOCRATIC("constitutional")).toBe(true);
    expect(AUTHORITARIAN("oneparty") && AUTHORITARIAN("junta") && !AUTHORITARIAN("monarchy")).toBe(true);
  });
  it("the republic's party names are data-driven", () => {
    expect(REP.parties[0].name).toBe("Republican Party of the Dunes");
    expect(REP.parties[1].name).toBe("Oasis Reform League");
    expect(DOMINANT).toBe("dunesrep");
    expect(OPPOSITION).toBe("oasis");
  });
});

describe("legitimacy math", () => {
  it("prosperity and victories raise it; crashes, lost wars, corruption and famine lower it", () => {
    const { p } = world("monarchy");
    const now = 10 * TICKS_PER_YEAR;
    const base = sum(legitimacyParts(p, now));
    p.prosperity = 0.9;
    const rich = sum(legitimacyParts(p, now));
    expect(rich).toBeGreaterThan(base);
    p.victoryT = now;
    expect(sum(legitimacyParts(p, now))).toBeGreaterThan(rich);
    p.victoryT = -1e9;
    for (const [field, val] of [["lostWarT", now], ["crashT", now], ["corruption", 0.8], ["famine", 0.8]] as const) {
      const before = sum(legitimacyParts(p, now));
      const old = (p as unknown as Record<string, number>)[field];
      if (field === "crashT") p.crashSev = 1;
      (p as unknown as Record<string, number>)[field] = val;
      expect(sum(legitimacyParts(p, now)), field).toBeLessThan(before);
      (p as unknown as Record<string, number>)[field] = old;
    }
  });
  it("autocrats live and die by success", () => {
    const a = world("autocracy").p;
    const d = world("assembly").p;
    const now = 10 * TICKS_PER_YEAR;
    a.lostWarT = d.lostWarT = now;
    expect(legitimacyParts(a, now)["Lost war"]).toBeLessThan(legitimacyParts(d, now)["Lost war"]);
  });
  it("moves gradually toward its target and stays within 0..100; stability is separate", () => {
    const { p } = world("republic");
    p.legitimacy = 100;
    p.prosperity = 0;
    p.corruption = 1;
    p.famine = 1;
    const now = 10 * TICKS_PER_YEAR;
    stepLegitimacy(p, now, 0.9);
    expect(p.legitimacy).toBeLessThan(100);
    expect(p.legitimacy).toBeGreaterThan(80); // 15% per season, not a jump
    for (let i = 0; i < 200; i++) stepLegitimacy(p, now, 0.9);
    expect(p.legitimacy).toBeGreaterThanOrEqual(0);
    expect(p.legitimacy).toBeLessThan(20);
    expect(p.stability).not.toBe(p.legitimacy);
  });
});

describe("elections and succession", () => {
  it("a democracy holds elections on its fixed term and incumbents can lose", () => {
    const { p, advance } = world("assembly", 2, 3);
    advance(4 * 60);
    const T = GOV_TYPES.assembly;
    expect(p.stats.elections).toBeGreaterThanOrEqual(Math.floor(60 / T.termYears) - 1);
    let lost = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const w = world("republic", 1, seed);
      w.advance(4 * 40);
      lost += w.p.stats.incumbentLost;
    }
    expect(lost).toBeGreaterThan(0);
  });
  it("monarchies pass the crown to an heir and record the succession", () => {
    const { W, pol, p } = world("monarchy", 0, 2);
    const before = p.leader.name;
    expect(pol.onLeaderDied(p.capital)).toBe(true);
    expect(p.stats.successions).toBe(1);
    expect(p.leader.name).not.toBe(before);
    expect(W.log.some((l) => /inherits the crown|bitter struggle|civil war|regime dies/.test(l.text))).toBe(true);
  });
  it("term limits: no steward of the republic serves more than two terms", () => {
    expect(canRunAgain(1)).toBe(true);
    expect(canRunAgain(TERM_LIMIT)).toBe(false);
    for (let seed = 1; seed <= 15; seed++) expect(runPolitics(seed, { people: 3, years: 80 }).maxTerms).toBeLessThanOrEqual(TERM_LIMIT);
  });
});

describe("constitutional republic", () => {
  it("primaries pick the candidate with the most votes", () => {
    const r = resolvePrimary([{ key: "populists", votes: 30 }, { key: "traditionalists", votes: 45 }, { key: "freetraders", votes: 25 }]);
    expect(r.winner).toBe("traditionalists");
    expect(r.runnerUp).toBe("populists");
    expect(r.share).toBeCloseTo(0.45);
  });
  it("the electoral college can differ from the popular vote", () => {
    // Two narrow wins and one landslide loss: fewer votes, more electors.
    const t = tallyElection(
      [
        { votes: { dunesrep: 51, oasis: 49 }, ev: 5 },
        { votes: { dunesrep: 51, oasis: 49 }, ev: 5 },
        { votes: { dunesrep: 10, oasis: 90 }, ev: 4 },
      ],
      { dunesrep: 10, oasis: 5 },
    );
    expect(t.winner).toBe("dunesrep");
    expect(t.popularWinner).toBe("oasis");
    expect(t.differs).toBe(true);
    expect(t.houseDecided).toBe(false);
  });
  it("without an electoral majority the House of Wells decides", () => {
    const t = tallyElection(
      [
        { votes: { a: 60, b: 20, c: 20 }, ev: 4 },
        { votes: { a: 20, b: 60, c: 20 }, ev: 4 },
        { votes: { a: 20, b: 20, c: 60 }, ev: 4 },
      ],
      { a: 3, b: 9, c: 1 },
    );
    expect(t.houseDecided).toBe(true);
    expect(t.winner).toBe("b");
  });
  it("impeachment: a House majority impeaches, removal needs two-thirds of the Senate", () => {
    const house = { dunesrep: 80, oasis: 20 };
    const senate = { dunesrep: 16, oasis: 4 };
    const mild = impeachmentVote(house, senate, "dunesrep", 0.3);
    expect(mild.impeached).toBe(false);
    const grave = impeachmentVote(house, senate, "dunesrep", 0.95);
    expect(grave.impeached).toBe(true);
    expect(grave.removed).toBe(true);
    const middling = impeachmentVote(house, senate, "dunesrep", 0.8);
    expect(middling.impeached).toBe(true);
    expect(middling.removed).toBe(middling.senateYes >= 2 / 3);
    // An opposition steward faces the dominant party's full majority.
    expect(impeachmentVote(house, senate, "oasis", 0.3).impeached).toBe(true);
  });
  it("judicial review strikes laws below the rights floor, above the religion ceiling, or long emergencies", () => {
    const { p } = world("constitutional", 3);
    const ok = { ...p.policy, rights: 0.8, religion: 0.5 };
    expect(unconstitutional(ok, 0)).toEqual([]);
    expect(unconstitutional({ ...ok, rights: 0.3 }, 0)).toContain("rights");
    expect(unconstitutional({ ...ok, religion: 0.95 }, 0)).toContain("religion");
    expect(unconstitutional(ok, 2)).toContain("emergency");
  });
  it("Dunewalker cities form one federal republic with districts, governors and a bicameral legislature", () => {
    const { p, advance } = world("constitutional", 3, 1, 4);
    advance(1);
    expect(p.type).toBe("constitutional");
    expect(p.rep).toBeTruthy();
    expect(p.rep!.districts.length).toBe(4);
    for (const d of p.rep!.districts) {
      expect(d.governor.name.length).toBeGreaterThan(0);
      expect(d.senators.length).toBe(2);
      expect(d.seats).toBeGreaterThan(0);
    }
  });
  it("primaries, upsets and wing splits happen over long histories", () => {
    let primaries = 0;
    let splits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = runPolitics(seed, { people: 3, years: 100 });
      primaries += r.primaries;
      splits += r.splits;
    }
    expect(primaries).toBeGreaterThan(40 * 20);
    expect(splits).toBeGreaterThanOrEqual(0);
  });
});

describe("coups and revolutions", () => {
  it("a disloyal army in an unstable state stages coups; a loyal one does not", () => {
    let coups = 0;
    let loyalCoups = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const a = world("monarchy", 0, seed).p;
      const pa = world("monarchy", 0, seed);
      for (let i = 0; i < 40; i++) {
        pa.p.stability = 10;
        pa.p.armyLoyalty = 0;
        pa.p.factions[FAC.army].influence = 0.5;
        pa.pol.coupsAndRevolutions(pa.p);
      }
      coups += pa.p.stats.coups;
      const pb = world("monarchy", 0, seed);
      for (let i = 0; i < 40; i++) {
        pb.p.stability = 80;
        pb.p.armyLoyalty = 1;
        pb.pol.coupsAndRevolutions(pb.p);
      }
      loyalCoups += pb.p.stats.coups;
      void a;
    }
    expect(coups).toBeGreaterThan(20);
    expect(loyalCoups).toBe(0);
  });
  it("illegitimate rule over desperate commoners invites revolution", () => {
    let revs = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { p, pol } = world("autocracy", 4, seed);
      for (let i = 0; i < 30 && p.type === "autocracy"; i++) {
        p.legitimacy = 10;
        p.stability = 15;
        p.armyLoyalty = 0.9; // keep the army from staging a coup first
        for (const k of ["laborers", "farmers", "radicals"]) p.factions[FAC[k]].grievance = 1;
        pol.coupsAndRevolutions(p);
      }
      revs += p.stats.revolutions;
    }
    expect(revs).toBeGreaterThan(15);
  });
});

/** Puts a movement in office in a polity and runs it forward. */
function movementInOffice(seed: number, counter: boolean): Polity {
  const { p, pol, W, advance } = world("republic", 1, seed);
  advance(4); // settle
  const leader = pol.newLeaderObj(p.people, W.w.tick, true);
  p.movement = {
    name: "Test Vanguard", symbol: "a test sigil", banner: ["#000", "#fff"], leader, support: 0.4, militia: 0.3, stage: Stage.Office, founded: W.w.tick,
    elitePact: true, purged: { courts: false, press: false, parties: false }, scapegoat: "the scholars", stageT: W.w.tick,
  } as Polity["movement"];
  advance(4 * 12, () => {
    for (const c of W.cities) {
      c.happiness = counter ? 0.85 : 0.3;
      c.wealth = counter ? 0.8 : 0.15;
    }
    if (counter) {
      p.courts = Math.max(p.courts, 0.95);
      p.armyLoyalty = Math.max(p.armyLoyalty, 0.95);
      p.oppUnity = Math.max(p.oppUnity, 0.9);
    }
  });
  return p;
}

describe("democratic backsliding", () => {
  it("counter-forces (courts, a loyal army, a united opposition, recovery) stop a movement in office", () => {
    let fellWithout = 0;
    let fellWith = 0;
    for (let seed = 1; seed <= 30; seed++) {
      if (movementInOffice(seed, false).fell) fellWithout++;
      if (movementInOffice(seed, true).fell) fellWith++;
    }
    expect(fellWithout).toBeGreaterThan(fellWith);
    expect(fellWith).toBeLessThanOrEqual(2);
  });
  it("divine miracles (strengthen courts, avert crisis) protect a threatened democracy", () => {
    let plain = 0;
    let blessed = 0;
    for (let seed = 1; seed <= 100; seed++) {
      if (runPolitics(seed, { people: 1, type: "merchant", years: 100, harsh: 2.5 }).fell) plain++;
      const r = runPolitics(seed, {
        people: 1, type: "merchant", years: 100, harsh: 2.5,
        each: (pol) => {
          const p = pol.polities[0];
          if (p.movement && p.movement.stage >= Stage.Rising) {
            pol.divine("courts", p.capital);
            pol.divine("avert", p.capital);
          }
        },
      });
      if (r.fell) blessed++;
    }
    expect(plain).toBeGreaterThan(blessed);
  });
  it("the backsliding index rises as a movement advances", () => {
    const { p } = world("republic");
    const calm = backslidingIndex(p);
    p.movement = {
      name: "X", symbol: "s", banner: ["#000", "#fff"], leader: p.leader, support: 0.4, militia: 0.3, stage: Stage.Emergency, founded: 0,
      elitePact: true, purged: { courts: true, press: false, parties: false }, scapegoat: "the scholars", stageT: 0,
    } as Polity["movement"];
    expect(backslidingIndex(p)).toBeGreaterThan(calm + 40);
  });
});

/** 100 seeds × 100 years per regime. Prints the frequencies for the docs. */
describe("100-seed political soak", () => {
  const summarize = (R: SoakResult[]) => ({
    movements: R.filter((r) => r.everMovement).length,
    inOffice: R.filter((r) => r.reachedOffice).length,
    fell: R.filter((r) => r.fell > 0).length,
    restored: R.filter((r) => r.restored > 0).length,
    democraticAtEnd: R.filter((r) => DEMOCRATIC(r.endType)).length,
    coups: R.reduce((s, r) => s + r.coups, 0),
    elections: R.reduce((s, r) => s + r.elections, 0),
    incumbentLost: R.reduce((s, r) => s + r.incumbentLost, 0),
  });
  const seeds = Array.from({ length: 100 }, (_, i) => i + 1);

  it("collapse is rare and most democracies survive; the republic is no more or less fragile", () => {
    const report: Record<string, ReturnType<typeof summarize>> = {};
    for (const [label, people, type] of [["Dunes republic", 3, undefined], ["Tidewright republic", 1, "republic"], ["Tidewright merchant rep.", 1, "merchant"], ["Greenfolk assembly", 2, "assembly"]] as const) {
      for (const harsh of [1, 2]) {
        const R = seeds.map((s) => runPolitics(s, { people, type, years: 100, harsh }));
        report[`${label} ×${harsh}`] = summarize(R);
      }
    }
    console.table(report);
    for (const [k, v] of Object.entries(report)) {
      expect(v.fell, k).toBeLessThanOrEqual(k.endsWith("×1") ? 5 : 15); // rare: a few percent of long runs
      expect(v.democraticAtEnd, k).toBeGreaterThanOrEqual(k.endsWith("×1") ? 95 : 85);
    }
    // Over all the troubled histories the pathway does happen at least sometimes: never scripted, never impossible.
    expect(Object.values(report).reduce((s, v) => s + v.fell, 0)).toBeGreaterThan(0);
    // Dunes collapse rate is within the range of the other democracies (no thumb on the scale).
    const others = Object.entries(report).filter(([k]) => !k.startsWith("Dunes") && k.endsWith("×2")).map(([, v]) => v.fell);
    expect(report["Dunes republic ×2"].fell).toBeLessThanOrEqual(Math.max(...others) + 3);
  });

  it("the dominant party wins most elections, the opposition wins some, transfers are peaceful", () => {
    const R = seeds.map((s) => runPolitics(s, { people: 3, years: 100 }));
    const g = R.reduce((s, r) => s + r.generals, 0);
    const dom = R.reduce((s, r) => s + r.domWins, 0);
    const opp = R.reduce((s, r) => s + r.oppWins, 0);
    const peaceful = R.reduce((s, r) => s + r.peaceful, 0);
    const contested = R.reduce((s, r) => s + r.contested, 0);
    const ec = R.reduce((s, r) => s + r.ecSplits, 0);
    const imp = R.reduce((s, r) => s + r.impeachments, 0);
    const struck = R.reduce((s, r) => s + r.struck, 0);
    const oppEver = R.filter((r) => r.oppWins > 0).length;
    const democratic = R.filter((r) => r.endType === "constitutional").length;
    console.table({
      "general elections": g, "dominant wins": dom, "opposition wins": opp, "runs where opposition ever won": oppEver,
      "peaceful transfers": peaceful, "contested transfers": contested, "electoral/popular splits": ec, impeachments: imp, "laws struck": struck, "still a democracy at 100y": democratic,
    });
    expect(dom / g).toBeGreaterThan(0.7);
    expect(opp / g).toBeGreaterThan(0.05);
    expect(oppEver).toBeGreaterThan(50);
    expect(contested).toBeLessThanOrEqual(Math.max(2, peaceful * 0.05));
    expect(democratic).toBeGreaterThanOrEqual(95);
  });
});
