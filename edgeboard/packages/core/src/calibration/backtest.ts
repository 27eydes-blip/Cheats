import type { EventRecord, MarketRecord, PriceSnapshot, Signal, SignalDraft, SignalType } from "../types.js";
import { detectNegRiskSum } from "../signals/negRiskSum.js";
import { detectLogicalInconsistencies } from "../signals/logical.js";
import { detectLongshot, type CalibrationBucket } from "../signals/longshot.js";
import { planSignals } from "../signals/engine.js";
import { scoreSignal } from "./score.js";
import { computeTrackRecord, type TrackRecord } from "./trackRecord.js";

export interface BacktestInput {
  events: EventRecord[];
  /** Final market state, including resolutions. */
  markets: MarketRecord[];
  /** Stored snapshots, any order. */
  snapshots: PriceSnapshot[];
  /**
   * Longshot table built ONLY from markets resolved before the replay window,
   * otherwise the backtest peeks at its own answers. Omit to skip LONGSHOT.
   */
  longshotTable?: { buckets: CalibrationBucket[]; samples: number };
  appUrl?: string;
  /** Snapshot timestamps are grouped into steps of this many minutes. */
  stepMinutes?: number;
}

export interface BacktestResult {
  steps: number;
  signals: Signal[];
  trackRecord: TrackRecord;
  evaluatedTypes: SignalType[];
  notes: string[];
}

/**
 * Replay stored snapshots through the snapshot-based detectors (NEG_RISK_SUM,
 * LOGICAL_INCONSISTENCY, LONGSHOT) and the real engine, then score against
 * known resolutions. Book depth isn't replayed (only top of book), so
 * size-dependent confidence is lower than live. NEWS_LAG and FLOW_ANOMALY need
 * news/trade replays and are not backtested here (stated in `notes`).
 */
export function runBacktest(input: BacktestInput): BacktestResult {
  const step = (input.stepMinutes ?? 10) * 60_000;
  const groups = new Map<number, PriceSnapshot[]>();
  for (const s of input.snapshots) {
    const k = Math.floor(Date.parse(s.ts) / step) * step;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const times = [...groups.keys()].sort((a, b) => a - b);
  const finalById = new Map(input.markets.map((m) => [m.id, m]));
  const state = new Map<string, MarketRecord>();
  let open: Signal[] = [];
  const closed: Signal[] = [];
  const all = new Map<string, Signal>();
  const evaluated = new Set<SignalType>(["NEG_RISK_SUM", "LOGICAL_INCONSISTENCY"]);
  if (input.longshotTable) evaluated.add("LONGSHOT_BIAS_NEAR_EXPIRY");

  for (const t of times) {
    const now = new Date(t);
    for (const s of groups.get(t)!) {
      const f = finalById.get(s.marketId);
      if (!f) continue;
      state.set(s.marketId, { ...f, bestBid: s.bid, bestAsk: s.ask, yesPrice: s.mid, status: "active", resolvedOutcomeIndex: null, updatedAt: s.ts });
    }
    // Markets past their close time at this step are no longer active.
    const live = [...state.values()].map((m) => (m.closeTime && Date.parse(m.closeTime) <= t ? { ...m, status: "closed" as const } : m));
    const active = live.filter((m) => m.status === "active");
    const ctx = { now, markets: active, books: new Map() };
    const events = input.events.map((e) => ({ ...e, status: "active" as const }));
    const drafts: SignalDraft[] = [
      ...events.flatMap((e) => detectNegRiskSum(e, ctx, { minGap: 0.02, minExecutableUsd: 0 })),
      ...detectLogicalInconsistencies(events, ctx),
      ...(input.longshotTable ? active.flatMap((m) => detectLongshot(m, input.longshotTable!, ctx, input.appUrl ?? "https://edgeboard.local")) : []),
    ];
    const actions = planSignals({ now, open, recentClosed: closed, drafts, evaluatedTypes: evaluated, disabledTypes: new Set(), markets: new Map(live.map((m) => [m.id, m])) });
    for (const a of actions) {
      if (a.kind === "create") {
        open.push(a.signal);
        all.set(a.signal.id, a.signal);
      } else if (a.kind === "update") {
        const s = all.get(a.id)!;
        Object.assign(s, a.patch);
      } else if (a.kind === "expire") {
        const s = all.get(a.id)!;
        s.status = "expired";
        s.expiredAt = now.toISOString();
        open = open.filter((x) => x.id !== a.id);
        closed.push(s);
      }
    }
  }

  // Score against final resolutions.
  for (const s of all.values()) {
    const m = finalById.get(s.marketId);
    if (!m) continue;
    const legs = s.type === "NEG_RISK_SUM" ? input.markets.filter((x) => x.eventId === s.eventId) : [];
    const sc = scoreSignal(s, m, legs);
    if (sc) Object.assign(s, { outcome: sc.outcome, brier: sc.brier, marketBrier: sc.marketBrier, realizedGap: sc.realizedGap, status: "resolved" });
  }
  const signals = [...all.values()];
  const end = times.length ? new Date(times[times.length - 1]!) : new Date();
  return {
    steps: times.length,
    signals,
    trackRecord: computeTrackRecord(signals, end),
    evaluatedTypes: [...evaluated],
    notes: [
      "Only top-of-book prices are replayed; executable size is not known, so NEG_RISK_SUM's size filter is off in backtests.",
      "NEWS_LAG and FLOW_ANOMALY are not backtested (they need news and trade replays).",
      input.longshotTable ? "LONGSHOT used a table supplied by the caller; it must be built only from markets resolved before this window." : "LONGSHOT skipped: no out-of-sample calibration table supplied.",
    ],
  };
}
