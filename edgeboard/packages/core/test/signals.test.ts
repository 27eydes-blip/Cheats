import { describe, expect, it } from "vitest";
import { detectNegRiskSum } from "../src/signals/negRiskSum.js";
import { detectLogicalInconsistencies, inferRelations, parseDeadline, parseThreshold } from "../src/signals/logical.js";
import { detectBookFragility } from "../src/signals/bookFragility.js";
import { detectResolutionRisk, scanRules } from "../src/signals/resolutionRisk.js";
import { detectFlowAnomaly } from "../src/signals/flow.js";
import { buildCalibrationTable, detectLongshot, longshotEnabled } from "../src/signals/longshot.js";
import { findBannedPhrase } from "../src/disclaimer.js";
import { finalize } from "../src/signals/common.js";
import type { BookSnapshot, PriceSnapshot, SignalDraft, TradeRecord, WalletStats } from "../src/types.js";
import { NOW, book, ev, mk } from "./helpers.js";

const ctxOf = (markets: ReturnType<typeof mk>[], books: BookSnapshot[] = []) => ({ now: NOW, markets, books: new Map(books.map((b) => [b.marketId, b])) });

function assertWellFormed(signals: SignalDraft[]) {
  for (const s of signals) {
    expect(findBannedPhrase(s.rationale)).toBeNull();
    expect(s.evidence.length).toBeGreaterThan(0);
    for (const e of s.evidence) expect(e.url).toMatch(/^https?:\/\//);
  }
}

describe("NEG_RISK_SUM", () => {
  const legs = [
    mk({ id: "a", groupItemTitle: "A", negRisk: true }),
    mk({ id: "b", groupItemTitle: "B", negRisk: true }),
    mk({ id: "o", groupItemTitle: "Other", negRisk: true }),
  ];
  const e = ev({ negRisk: true });

  it("flags asks summing below $1 using executable asks, not mids", () => {
    const books = [book("a", 0.38, 0.4), book("b", 0.28, 0.3), book("o", 0.18, 0.2)]; // asks 0.90
    const out = detectNegRiskSum(e, ctxOf(legs, books));
    expect(out).toHaveLength(1);
    expect(out[0]!.gap).toBeCloseTo(0.1, 6);
    expect(out[0]!.direction).toBe("up");
    expect(out[0]!.rationale).toContain("90.0%");
    expect(out[0]!.meta!.minAskShares).toBe(1000);
    assertWellFormed(out);
  });

  it("does not flag when mids are off but executable prices are not", () => {
    // mids sum to 0.9 but asks sum to 1.0 -> the spread eats it
    const books = [book("a", 0.3, 0.4), book("b", 0.2, 0.3), book("o", 0.2, 0.3)];
    expect(detectNegRiskSum(e, ctxOf(legs, books))).toHaveLength(0);
  });

  it("flags bids summing above $1", () => {
    const books = [book("a", 0.5, 0.52), book("b", 0.35, 0.37), book("o", 0.2, 0.22)]; // bids 1.05
    const out = detectNegRiskSum(e, ctxOf(legs, books));
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe("down");
    expect(out[0]!.gap).toBeCloseTo(-0.05, 6);
  });

  it("skips incomplete books and non-neg-risk events", () => {
    expect(detectNegRiskSum(e, ctxOf(legs, [book("a", 0.38, 0.4), book("b", 0.28, null), book("o", 0.18, 0.2)]))).toHaveLength(0);
    expect(detectNegRiskSum(ev({ negRisk: false }), ctxOf(legs, [book("a", 0.1, 0.1)]))).toHaveLength(0);
  });

  it("requires enough executable size", () => {
    const books = [book("a", 0.38, 0.4, { size: 10 }), book("b", 0.28, 0.3), book("o", 0.18, 0.2)];
    expect(detectNegRiskSum(e, ctxOf(legs, books))).toHaveLength(0);
  });

  it("lowers confidence without a catch-all outcome", () => {
    const noOther = legs.map((l) => (l.id === "o" ? { ...l, groupItemTitle: "C" } : l));
    const books = [book("a", 0.38, 0.4), book("b", 0.28, 0.3), book("o", 0.18, 0.2)];
    const out = detectNegRiskSum(e, ctxOf(noOther, books));
    expect(out[0]!.confidence).toBeLessThan(0.5);
    expect(out[0]!.rationale).toMatch(/No catch-all/);
  });
});

describe("LOGICAL_INCONSISTENCY", () => {
  it("parses thresholds and deadlines", () => {
    expect(parseThreshold("Will BTC be above $110,000 on Dec 31?")).toMatchObject({ dir: "above", value: 110000 });
    expect(parseThreshold("Will CPI be below 3.5%?")).toMatchObject({ dir: "below", value: 3.5 });
    expect(parseThreshold("Will X be above 2k?")!.value).toBe(2000);
    expect(parseDeadline("Will it launch by March 31?", 2027)!.deadline).toBe(Date.UTC(2027, 2, 31));
    expect(parseDeadline("Will it launch by June?", 2027)!.deadline).toBe(Date.UTC(2027, 5, 30));
    expect(parseDeadline("Will it happen by end of 2026?", 2027)!.deadline).toBe(Date.UTC(2026, 11, 31));
  });

  it("flags a higher threshold bid above a lower threshold ask", () => {
    const lo = mk({ id: "lo", question: "Will BTC be above $100,000 on December 31?" });
    const hi = mk({ id: "hi", question: "Will BTC be above $110,000 on December 31?" });
    const out = detectLogicalInconsistencies([ev()], ctxOf([lo, hi], [book("lo", 0.52, 0.54), book("hi", 0.57, 0.59)]));
    expect(out).toHaveLength(1);
    expect(out[0]!.marketId).toBe("hi");
    expect(out[0]!.gap).toBeCloseTo(-0.03, 6);
    assertWellFormed(out);
  });

  it("does not flag when only mids conflict", () => {
    const lo = mk({ id: "lo", question: "Will BTC be above $100,000 on December 31?" });
    const hi = mk({ id: "hi", question: "Will BTC be above $110,000 on December 31?" });
    expect(detectLogicalInconsistencies([ev()], ctxOf([lo, hi], [book("lo", 0.5, 0.6), book("hi", 0.52, 0.58)]))).toHaveLength(0);
  });

  it("flags an earlier deadline bid above a later deadline ask", () => {
    const early = mk({ id: "early", question: "Will the bill pass by March 31?" });
    const late = mk({ id: "late", question: "Will the bill pass by June 30?" });
    const out = detectLogicalInconsistencies([ev()], ctxOf([early, late], [book("early", 0.5, 0.52), book("late", 0.4, 0.45)]));
    expect(out).toHaveLength(1);
    expect(out[0]!.marketId).toBe("early");
  });

  it("flags general-election price above nomination price across events, with a caveat", () => {
    const nom = mk({ id: "nom", eventId: "e1", question: "Will Alex Rivera win the 2028 Party A presidential nomination?" });
    const gen = mk({ id: "gen", eventId: "e2", question: "Will Alex Rivera win the 2028 presidential election?" });
    const rels = inferRelations([ev(), ev({ id: "e2" })], [nom, gen]);
    expect(rels.map((r) => r.kind)).toContain("nomination_general");
    const out = detectLogicalInconsistencies([ev(), ev({ id: "e2" })], ctxOf([nom, gen], [book("nom", 0.28, 0.3), book("gen", 0.36, 0.38)]));
    expect(out).toHaveLength(1);
    expect(out[0]!.rationale).toMatch(/Edge case/);
    expect(out[0]!.confidence).toBeLessThan(0.75);
  });
});

describe("BOOK_FRAGILITY", () => {
  it("warns on wide spread, thin depth and stale quotes, with no gap", () => {
    const m = mk({ id: "r", yesPrice: 0.21 });
    const stale = new Date(NOW.getTime() - 6 * 3600_000).toISOString();
    const out = detectBookFragility(m, ctxOf([m], [book("r", 0.02, 0.4, { ts: stale, depth5: 50 })]));
    expect(out).toHaveLength(1);
    expect(out[0]!.gap).toBeNull();
    expect(out[0]!.modelProb).toBeNull();
    expect(out[0]!.rationale).toMatch(/not an edge/);
    expect(out[0]!.meta!.issues).toHaveLength(3);
    assertWellFormed(out);
  });
  it("flags a displayed price outside the tradable range", () => {
    const m = mk({ id: "x", yesPrice: 0.7 });
    const out = detectBookFragility(m, ctxOf([m], [book("x", 0.5, 0.52)]));
    expect(out[0]!.rationale).toMatch(/outside the tradable range/);
  });
  it("stays quiet on a healthy book and ignores dead markets", () => {
    const m = mk({ id: "ok" });
    expect(detectBookFragility(m, ctxOf([m], [book("ok", 0.49, 0.51)]))).toHaveLength(0);
    expect(detectBookFragility(mk({ volume24h: 0 }), ctxOf([]))).toHaveLength(0);
  });
});

describe("RESOLUTION_RISK", () => {
  it("scans rule text in plain English", () => {
    const flags = scanRules("Resolves Yes based on credible reporting. If substantially delayed, it may resolve 50-50 at the discretion of the resolver.");
    expect(flags.map((f) => f.id)).toEqual(expect.arrayContaining(["fifty_fifty", "discretion", "credible_reporting", "vague_qualifier", "postpone", "no_source"]));
    expect(flags.find((f) => f.id === "fifty_fifty")!.quote).toMatch(/50-50/);
  });
  it("flags a disputed UMA status even with clean rules", () => {
    const m = mk({ umaStatus: "disputed" });
    const out = detectResolutionRisk({ market: m, disputedHistory: [] });
    expect(out).toHaveLength(1);
    expect(out[0]!.rationale).toMatch(/disputed/);
    assertWellFormed(out);
  });
  it("cites similar past disputes", () => {
    const m = mk({ id: "now", umaStatus: "proposed", question: "Will the Springfield council pass Ordinance 14 by June 1?" });
    const past = mk({ id: "past", status: "resolved", question: "Will the Springfield council pass Ordinance 12 by December 10?" });
    const out = detectResolutionRisk({ market: m, disputedHistory: [past] });
    expect(out[0]!.evidence.some((e) => e.kind === "historical")).toBe(true);
  });
  it("stays quiet for clean rules and no UMA activity", () => {
    expect(detectResolutionRisk({ market: mk(), disputedHistory: [] })).toHaveLength(0);
  });
});

describe("FLOW_ANOMALY", () => {
  const m = mk({ id: "f" });
  const t = (minAgo: number, wallet: string, size: number, side: "BUY" | "SELL" = "BUY", outcomeIndex = 0): TradeRecord => ({
    marketId: "f",
    ts: new Date(NOW.getTime() - minAgo * 60_000).toISOString(),
    side,
    outcomeIndex,
    size,
    price: 0.5,
    walletHash: wallet,
    txHash: `${wallet}${minAgo}`,
  });
  const background = Array.from({ length: 48 }, (_, i) => t(90 + i * 30, `bg${i % 7}`, 100, i % 2 ? "BUY" : "SELL"));

  it("describes a cluster and a volume spike, without speculating about who", () => {
    const burst = Array.from({ length: 6 }, (_, i) => t(20 - i * 2, `w${i % 3}`, 6000));
    const out = detectFlowAnomaly({ market: m, trades: [...background, ...burst], walletStats: new Map(), recentNewsCount: 0 }, { now: NOW });
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe("up");
    expect(out[0]!.rationale).toMatch(/from 3 wallets/);
    expect(out[0]!.rationale).toMatch(/no matching story/);
    expect(out[0]!.rationale).not.toMatch(/insider/i);
    assertWellFormed(out);
  });

  it("treats buying NO as bearish", () => {
    const burst = Array.from({ length: 6 }, (_, i) => t(20 - i * 2, `w${i % 3}`, 6000, "BUY", 1));
    const out = detectFlowAnomaly({ market: m, trades: [...background, ...burst], walletStats: new Map(), recentNewsCount: 1 }, { now: NOW });
    expect(out[0]!.direction).toBe("down");
    expect(out[0]!.rationale).not.toMatch(/no matching story/);
  });

  it("notes one-sided flow from wallets with strong public records", () => {
    const strong: WalletStats[] = ["s1", "s2"].map((w) => ({ wallet: w, realizedPnl: 1, winRate: 0.72, marketsTraded: 40, firstSeen: "", notes: null }));
    const trades = [...background, t(10, "s1", 8000), t(5, "s2", 8000)];
    const out = detectFlowAnomaly({ market: m, trades, walletStats: new Map(strong.map((s) => [s.wallet, s])), recentNewsCount: 0 }, { now: NOW });
    expect(out[0]!.rationale).toMatch(/2 wallets whose resolved positions won 72%/);
  });

  it("is quiet for ordinary flow", () => {
    expect(detectFlowAnomaly({ market: m, trades: [...background, t(5, "x", 100)], walletStats: new Map(), recentNewsCount: 0 }, { now: NOW })).toHaveLength(0);
  });
});

describe("LONGSHOT_BIAS_NEAR_EXPIRY", () => {
  function history(n: number, price: number, yesRate: number) {
    const markets = [];
    const hist = new Map<string, PriceSnapshot[]>();
    for (let i = 0; i < n; i++) {
      const close = "2026-11-01T00:00:00Z";
      const id = `h${price}-${i}`;
      markets.push(mk({ id, status: "resolved", closeTime: close, resolvedOutcomeIndex: i < Math.round(n * yesRate) ? 0 : 1 }));
      hist.set(id, [{ marketId: id, ts: "2026-10-31T00:00:00Z", mid: price, bid: price, ask: price, volume: 0 }]);
    }
    return { markets, hist };
  }

  it("stays disabled without enough history", () => {
    const { markets, hist } = history(20, 0.04, 0);
    const table = buildCalibrationTable(markets, hist);
    expect(longshotEnabled(table)).toBe(false);
    const m = mk({ id: "live", closeTime: new Date(NOW.getTime() + 24 * 3600_000).toISOString() });
    expect(detectLongshot(m, table, ctxOf([m], [book("live", 0.03, 0.05)]), "https://edgeboard.example")).toHaveLength(0);
  });

  it("fires only for a miscalibrated bucket with enough samples", () => {
    // 300 markets priced ~4% near close resolved YES only 0.3% of the time
    const { markets, hist } = history(300, 0.045, 0.003);
    const table = buildCalibrationTable(markets, hist);
    expect(longshotEnabled(table)).toBe(true);
    const m = mk({ id: "live", closeTime: new Date(NOW.getTime() + 24 * 3600_000).toISOString() });
    const out = detectLongshot(m, table, ctxOf([m], [book("live", 0.04, 0.05)]), "https://edgeboard.example");
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe("down");
    expect(out[0]!.rationale).toMatch(/historical base rate/);
    // not near expiry -> nothing
    const far = mk({ id: "far", closeTime: "2027-06-01T00:00:00Z" });
    expect(detectLongshot(far, table, ctxOf([far], [book("far", 0.04, 0.05)]), "https://x")).toHaveLength(0);
  });
});

describe("wording guard", () => {
  it("rejects advice and insider language", () => {
    const base = { type: "BOOK_FRAGILITY" as const, marketId: "m", eventId: "e", marketProb: null, modelProb: null, gap: null, direction: "none" as const, confidence: 0.5, evidence: [{ kind: "market_data" as const, label: "x", url: "https://x" }], dedupeKey: "k" };
    expect(() => finalize({ ...base, rationale: "You should buy this." })).toThrow();
    expect(() => finalize({ ...base, rationale: "Looks like insider trading." })).toThrow();
    expect(() => finalize({ ...base, rationale: "Fine.", evidence: [] })).toThrow();
  });
});
