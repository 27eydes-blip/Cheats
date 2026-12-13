import { SIGNAL_TYPES, type Signal, type SignalType } from "../types.js";
import { BRIER_TYPES, WARNING_TYPES } from "./score.js";
import { mean, wilson } from "./stats.js";

export const MIN_SAMPLE = 20;

export interface TypeStats {
  type: SignalType;
  kind: "probability" | "directional" | "structural" | "warning";
  total: number;
  open: number;
  resolved: number;
  scored: number;
  hits: number;
  hitRate: number | null;
  hitRateCi: [number, number] | null;
  meanBrier: number | null;
  meanMarketBrier: number | null;
  meanRealizedGap: number | null;
  enoughData: boolean;
}

export interface CalibrationPoint {
  bin: [number, number];
  n: number;
  meanPredicted: number;
  observed: number;
}

export interface TrackRecord {
  generatedAt: string;
  windowDays: number | null;
  totals: { signals: number; open: number; resolved: number; scored: number };
  byType: TypeStats[];
  calibration: CalibrationPoint[];
  overallBrier: number | null;
  overallMarketBrier: number | null;
  enoughData: boolean;
}

function kindOf(t: SignalType): TypeStats["kind"] {
  if (BRIER_TYPES.includes(t)) return "probability";
  if (WARNING_TYPES.includes(t)) return "warning";
  if (t === "NEG_RISK_SUM" || t === "LOGICAL_INCONSISTENCY") return "structural";
  return "directional";
}

/** Track-record numbers from real stored signals only. Nothing is hard-coded or smoothed. */
export function computeTrackRecord(signals: Signal[], now: Date, windowDays: number | null = null): TrackRecord {
  const from = windowDays === null ? -Infinity : now.getTime() - windowDays * 86_400_000;
  const inWin = signals.filter((s) => Date.parse(s.createdAt) >= from && s.status !== "suppressed");
  const isScored = (s: Signal) => s.realizedGap !== null || s.brier !== null;
  const byType: TypeStats[] = SIGNAL_TYPES.map((type) => {
    const ss = inWin.filter((s) => s.type === type);
    const scored = ss.filter(isScored);
    const hitsArr = scored.filter((s) => (s.realizedGap ?? 0) > 0);
    const brierS = ss.filter((s) => s.brier !== null);
    const ci = scored.length ? wilson(hitsArr.length, scored.length) : null;
    return {
      type,
      kind: kindOf(type),
      total: ss.length,
      open: ss.filter((s) => s.status === "open").length,
      resolved: ss.filter((s) => s.outcome !== null).length,
      scored: scored.length,
      hits: hitsArr.length,
      hitRate: scored.length ? hitsArr.length / scored.length : null,
      hitRateCi: ci ? [ci.low, ci.high] : null,
      meanBrier: brierS.length ? mean(brierS.map((s) => s.brier!)) : null,
      meanMarketBrier: brierS.length ? mean(brierS.filter((s) => s.marketBrier !== null).map((s) => s.marketBrier!)) : null,
      meanRealizedGap: scored.length ? mean(scored.map((s) => s.realizedGap ?? 0)) : null,
      enoughData: scored.length >= MIN_SAMPLE,
    };
  });
  const prob = inWin.filter((s) => s.brier !== null && s.modelProb !== null && s.outcome !== null);
  const calibration: CalibrationPoint[] = [];
  for (let i = 0; i < 10; i++) {
    const lo = i / 10;
    const hi = (i + 1) / 10;
    const b = prob.filter((s) => s.modelProb! >= lo && (i === 9 ? s.modelProb! <= hi : s.modelProb! < hi));
    if (b.length) calibration.push({ bin: [lo, hi], n: b.length, meanPredicted: mean(b.map((s) => s.modelProb!)), observed: mean(b.map((s) => s.outcome!)) });
  }
  const scoredAll = inWin.filter(isScored);
  return {
    generatedAt: now.toISOString(),
    windowDays,
    totals: { signals: inWin.length, open: inWin.filter((s) => s.status === "open").length, resolved: inWin.filter((s) => s.outcome !== null).length, scored: scoredAll.length },
    byType,
    calibration,
    overallBrier: prob.length ? mean(prob.map((s) => s.brier!)) : null,
    overallMarketBrier: prob.length ? mean(prob.filter((s) => s.marketBrier !== null).map((s) => s.marketBrier!)) : null,
    enoughData: scoredAll.length >= MIN_SAMPLE,
  };
}

export interface TypeVerdict {
  type: SignalType;
  disable: boolean;
  reason: string;
}

/**
 * Decide which signal types to switch off. A type is disabled when it has at
 * least `minN` scored signals and either (a) its Brier score is worse than
 * the market's own price on the same signals, or (b) the upper end of its
 * hit-rate 95% interval is below 50%. Warnings are never disabled this way.
 */
export function judgeSignalTypes(tr: TrackRecord, minN = 30): TypeVerdict[] {
  return tr.byType
    .filter((t) => t.kind !== "warning")
    .map((t) => {
      if (t.scored < minN) return { type: t.type, disable: false, reason: `only ${t.scored} scored signals (need ${minN})` };
      if (t.meanBrier !== null && t.meanMarketBrier !== null && t.meanBrier > t.meanMarketBrier) {
        return { type: t.type, disable: true, reason: `Brier ${t.meanBrier.toFixed(3)} is worse than the market's ${t.meanMarketBrier.toFixed(3)}` };
      }
      if (t.hitRateCi && t.hitRateCi[1] < 0.5) return { type: t.type, disable: true, reason: `hit rate ${(t.hitRate! * 100).toFixed(0)}% (95% CI upper ${(t.hitRateCi[1] * 100).toFixed(0)}%) is below 50%` };
      if (t.meanRealizedGap !== null && t.meanRealizedGap < 0 && t.kind === "structural") return { type: t.type, disable: true, reason: `mean realized gap ${(t.meanRealizedGap * 100).toFixed(1)} pts is negative` };
      return { type: t.type, disable: false, reason: "holding up" };
    });
}
