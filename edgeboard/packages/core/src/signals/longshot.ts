import type { MarketRecord, PriceSnapshot, SignalDraft } from "../types.js";
import { wilson } from "../calibration/stats.js";
import { bookEvidence, cents, finalize, pct, topOfBook, type DetectorContext } from "./common.js";

/** Price buckets used for the near-expiry calibration table. */
export const LONGSHOT_BUCKETS: [number, number][] = [
  [0, 0.03], [0.03, 0.06], [0.06, 0.1], [0.1, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 0.9], [0.9, 0.94], [0.94, 0.97], [0.97, 1.0001],
];

export interface CalibrationBucket {
  low: number;
  high: number;
  n: number;
  meanPrice: number;
  observed: number;
  ciLow: number;
  ciHigh: number;
  /** n is large enough AND the mean price lies outside the observed CI. */
  miscalibrated: boolean;
}

export interface LongshotConfig {
  /** Minimum resolved markets in a bucket before it can drive a signal. */
  minBucketN: number;
  hoursBeforeCloseMin: number;
  hoursBeforeCloseMax: number;
  /** Only flag markets closing within this many hours. */
  activeWindowHours: number;
  extremeLow: number;
  extremeHigh: number;
  minGap: number;
}
export const LONGSHOT_DEFAULTS: LongshotConfig = {
  minBucketN: 150,
  hoursBeforeCloseMin: 1,
  hoursBeforeCloseMax: 72,
  activeWindowHours: 72,
  extremeLow: 0.1,
  extremeHigh: 0.9,
  minGap: 0.02,
};

/**
 * Build the near-expiry calibration table from OUR OWN stored resolved markets:
 * for each resolved binary market, the last snapshot mid between
 * `hoursBeforeCloseMax` and `hoursBeforeCloseMin` hours before close.
 */
export function buildCalibrationTable(
  resolved: MarketRecord[],
  historyByMarket: Map<string, PriceSnapshot[]>,
  cfg: LongshotConfig = LONGSHOT_DEFAULTS,
): { buckets: CalibrationBucket[]; samples: number } {
  const pts: { price: number; outcome: number }[] = [];
  for (const m of resolved) {
    if (m.resolvedOutcomeIndex === null || !m.closeTime || m.outcomes.length !== 2) continue;
    const close = Date.parse(m.closeTime);
    const from = close - cfg.hoursBeforeCloseMax * 3_600_000;
    const to = close - cfg.hoursBeforeCloseMin * 3_600_000;
    const snaps = (historyByMarket.get(m.id) ?? []).filter((s) => {
      const t = Date.parse(s.ts);
      return t >= from && t <= to && s.mid !== null;
    });
    const last = snaps[snaps.length - 1];
    if (!last || last.mid === null) continue;
    pts.push({ price: last.mid, outcome: m.resolvedOutcomeIndex === 0 ? 1 : 0 });
  }
  const buckets = LONGSHOT_BUCKETS.map(([low, high]) => {
    const inB = pts.filter((p) => p.price >= low && p.price < high);
    const wins = inB.filter((p) => p.outcome === 1).length;
    const ci = wilson(wins, inB.length);
    const meanPrice = inB.length ? inB.reduce((s, p) => s + p.price, 0) / inB.length : (low + Math.min(high, 1)) / 2;
    return {
      low,
      high: Math.min(high, 1),
      n: inB.length,
      meanPrice,
      observed: inB.length ? wins / inB.length : Number.NaN,
      ciLow: ci.low,
      ciHigh: ci.high,
      miscalibrated: inB.length >= cfg.minBucketN && (meanPrice < ci.low || meanPrice > ci.high),
    };
  });
  return { buckets, samples: pts.length };
}

export function longshotEnabled(table: { buckets: CalibrationBucket[] }): boolean {
  return table.buckets.some((b) => b.miscalibrated);
}

/**
 * LONGSHOT_BIAS_NEAR_EXPIRY: only fires for buckets our own history shows to
 * be miscalibrated with enough samples. Returns nothing until then.
 */
export function detectLongshot(
  m: MarketRecord,
  table: { buckets: CalibrationBucket[]; samples: number },
  ctx: DetectorContext,
  appUrl: string,
  cfg: LongshotConfig = LONGSHOT_DEFAULTS,
): SignalDraft[] {
  if (m.status !== "active" || !m.closeTime || m.outcomes.length !== 2) return [];
  const hoursLeft = (Date.parse(m.closeTime) - ctx.now.getTime()) / 3_600_000;
  if (hoursLeft <= 0 || hoursLeft > cfg.activeWindowHours) return [];
  const { bid, ask } = topOfBook(m, ctx.books.get(m.id));
  if (bid === null || ask === null) return [];
  const mid = (bid + ask) / 2;
  if (mid > cfg.extremeLow && mid < cfg.extremeHigh) return [];
  const b = table.buckets.find((x) => mid >= x.low && mid < (x.high >= 1 ? 1.0001 : x.high));
  if (!b || !b.miscalibrated) return [];
  // Compare against the executable side in the direction of the gap.
  const gapUp = b.observed - ask;
  const gapDown = b.observed - bid;
  const gap = gapUp > 0 ? gapUp : gapDown < 0 ? gapDown : 0;
  if (Math.abs(gap) < cfg.minGap) return [];
  const marketProb = gap > 0 ? ask : bid;
  return [
    finalize({
      type: "LONGSHOT_BIAS_NEAR_EXPIRY",
      marketId: m.id,
      eventId: m.eventId,
      marketProb,
      modelProb: b.observed,
      gap,
      direction: gap > 0 ? "up" : "down",
      confidence: Math.min(0.8, 0.3 + Math.log10(b.n) / 10),
      rationale:
        `"${m.question}" closes in about ${Math.round(hoursLeft)} hours at ${cents(mid)}. ` +
        `In our own records, ${b.n} resolved markets priced ${pct(b.low, 0)}–${pct(b.high, 0)} this close to expiry resolved YES ${pct(b.observed)} of the time ` +
        `(95% interval ${pct(b.ciLow)}–${pct(b.ciHigh)}), versus an average price of ${pct(b.meanPrice)}. ` +
        "That is a historical base rate, not information about this specific market.",
      evidence: [
        bookEvidence(m, "Live order book", `${cents(bid)} / ${cents(ask)}`),
        { kind: "historical", label: `Calibration bucket ${pct(b.low, 0)}–${pct(b.high, 0)} (n=${b.n})`, url: `${appUrl.replace(/\/$/, "")}/track-record#longshot`, value: b.observed },
      ],
      dedupeKey: `LONGSHOT_BIAS_NEAR_EXPIRY:${m.id}`,
      meta: { bucket: [b.low, b.high], n: b.n, observed: b.observed, hoursLeft },
    }),
  ];
}
