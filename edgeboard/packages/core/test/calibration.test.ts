import { describe, expect, it } from "vitest";
import { computeWalletStats, scoreSignal } from "../src/calibration/score.js";
import { computeTrackRecord, judgeSignalTypes, MIN_SAMPLE } from "../src/calibration/trackRecord.js";
import { runBacktest } from "../src/calibration/backtest.js";
import { wilson } from "../src/calibration/stats.js";
import type { PriceSnapshot, Signal, SignalType } from "../src/types.js";
import { NOW, ev, mk } from "./helpers.js";

const sig = (over: Partial<Signal> = {}): Signal => ({
  id: Math.random().toString(36).slice(2),
  type: "NEWS_LAG",
  marketId: "m1",
  eventId: "e1",
  marketProb: 0.3,
  modelProb: 0.6,
  gap: 0.3,
  direction: "up",
  confidence: 0.7,
  rationale: "r",
  evidence: [],
  dedupeKey: "k",
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  status: "open",
  outcome: null,
  brier: null,
  marketBrier: null,
  realizedGap: null,
  expiredAt: null,
  ...over,
});

describe("scoring", () => {
  it("scores Brier for probability types against the market's own Brier", () => {
    const s = scoreSignal(sig(), mk({ status: "resolved", resolvedOutcomeIndex: 0 }))!;
    expect(s).toMatchObject({ outcome: 1, hit: true });
    expect(s.brier).toBeCloseTo(0.16, 6);
    expect(s.marketBrier).toBeCloseTo(0.49, 6);
    expect(s.realizedGap).toBeCloseTo(0.7, 6);
    const miss = scoreSignal(sig(), mk({ status: "resolved", resolvedOutcomeIndex: 1 }))!;
    expect(miss.hit).toBe(false);
    expect(miss.realizedGap).toBeCloseTo(-0.3, 6);
  });
  it("returns null until resolved; warnings get no accuracy score", () => {
    expect(scoreSignal(sig(), mk())).toBeNull();
    expect(scoreSignal(sig({ type: "BOOK_FRAGILITY", direction: "none" }), mk({ status: "resolved", resolvedOutcomeIndex: 0 }))).toMatchObject({ outcome: 1, hit: null, brier: null, realizedGap: null });
  });
  it("scores NEG_RISK_SUM on the whole set's payout", () => {
    const legs = [mk({ id: "a", status: "resolved", resolvedOutcomeIndex: 1 }), mk({ id: "b", status: "resolved", resolvedOutcomeIndex: 0 })];
    const s = scoreSignal(sig({ type: "NEG_RISK_SUM", marketProb: 0.93, modelProb: 1 }), legs[0]!, legs)!;
    expect(s.realizedGap).toBeCloseTo(0.07, 6);
    expect(scoreSignal(sig({ type: "NEG_RISK_SUM" }), legs[0]!, [legs[0]!, mk({ id: "c" })])).toBeNull();
  });
});

describe("track record", () => {
  it("reports not enough data honestly", () => {
    const tr = computeTrackRecord([sig()], NOW);
    expect(tr.enoughData).toBe(false);
    expect(tr.byType.find((t) => t.type === "NEWS_LAG")).toMatchObject({ total: 1, open: 1, scored: 0, hitRate: null });
  });
  it("aggregates bad numbers too, and windows by date", () => {
    const mkScored = (hit: boolean, days = 1, type: SignalType = "NEWS_LAG") =>
      sig({ type, status: "resolved", outcome: hit ? 1 : 0, brier: hit ? 0.16 : 0.36, marketBrier: hit ? 0.49 : 0.09, realizedGap: hit ? 0.7 : -0.3, createdAt: new Date(NOW.getTime() - days * 86_400_000).toISOString() });
    const signals = [...Array.from({ length: 10 }, () => mkScored(true)), ...Array.from({ length: 20 }, () => mkScored(false)), mkScored(true, 60)];
    const all = computeTrackRecord(signals, NOW);
    const nl = all.byType.find((t) => t.type === "NEWS_LAG")!;
    expect(nl.scored).toBe(31);
    expect(nl.hitRate).toBeCloseTo(11 / 31, 6);
    expect(nl.meanBrier!).toBeGreaterThan(nl.meanMarketBrier!); // worse than the market: shown, not hidden
    expect(computeTrackRecord(signals, NOW, 30).byType.find((t) => t.type === "NEWS_LAG")!.scored).toBe(30);
    expect(all.calibration.length).toBeGreaterThan(0);
    expect(all.enoughData).toBe(all.totals.scored >= MIN_SAMPLE);
    const verdicts = judgeSignalTypes(all);
    expect(verdicts.find((v) => v.type === "NEWS_LAG")).toMatchObject({ disable: true });
    expect(verdicts.find((v) => v.type === "NEG_RISK_SUM")).toMatchObject({ disable: false });
    expect(verdicts.some((v) => v.type === "BOOK_FRAGILITY")).toBe(false);
  });
  it("wilson interval sanity", () => {
    const w = wilson(50, 100);
    expect(w.low).toBeCloseTo(0.404, 2);
    expect(w.high).toBeCloseTo(0.596, 2);
  });
});

describe("wallet stats", () => {
  it("computes realized pnl and win rate per wallet hash from resolved markets only", () => {
    const resolved = new Map([["m1", mk({ id: "m1", status: "resolved", resolvedOutcomeIndex: 0 })]]);
    const t = (w: string, side: "BUY" | "SELL", oi: number, size: number, price: number, marketId = "m1") => ({ marketId, ts: NOW.toISOString(), side, outcomeIndex: oi, size, price, walletHash: w, txHash: "x" });
    const stats = computeWalletStats([t("w1", "BUY", 0, 100, 0.4), t("w2", "BUY", 1, 100, 0.6), t("w1", "BUY", 0, 5, 0.5, "open-market")], resolved);
    const w1 = stats.find((s) => s.wallet === "w1")!;
    expect(w1).toMatchObject({ realizedPnl: 60, winRate: 1, marketsTraded: 1 });
    expect(stats.find((s) => s.wallet === "w2")).toMatchObject({ realizedPnl: -60, winRate: 0 });
  });
});

describe("backtest", () => {
  it("replays snapshots through the engine and scores against resolutions", () => {
    const e = ev({ id: "e1", negRisk: true });
    const legs = [
      mk({ id: "a", groupItemTitle: "A", negRisk: true, status: "resolved", resolvedOutcomeIndex: 0, closeTime: "2026-12-20T00:00:00Z" }),
      mk({ id: "b", groupItemTitle: "Other", negRisk: true, status: "resolved", resolvedOutcomeIndex: 1, closeTime: "2026-12-20T00:00:00Z" }),
    ];
    const snaps: PriceSnapshot[] = [];
    for (let i = 0; i < 6; i++) {
      const ts = new Date(Date.parse("2026-12-01T00:00:00Z") + i * 600_000).toISOString();
      const under = i < 3; // first 3 steps: asks sum to 0.9; then 1.0
      snaps.push({ marketId: "a", ts, bid: 0.58, ask: under ? 0.6 : 0.65, mid: 0.6, volume: 0 });
      snaps.push({ marketId: "b", ts, bid: 0.28, ask: under ? 0.3 : 0.35, mid: 0.3, volume: 0 });
    }
    const r = runBacktest({ events: [e], markets: legs, snapshots: snaps });
    expect(r.steps).toBe(6);
    expect(r.signals).toHaveLength(1);
    expect(r.signals[0]).toMatchObject({ type: "NEG_RISK_SUM", status: "resolved" });
    expect(r.signals[0]!.realizedGap).toBeCloseTo(0.1, 6);
    expect(r.notes.join(" ")).toMatch(/not backtested/);
  });
});
