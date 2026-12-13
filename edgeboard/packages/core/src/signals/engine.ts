import { randomUUID } from "node:crypto";
import type { MarketRecord, Signal, SignalDraft, SignalType } from "../types.js";

export interface EngineConfig {
  /** After a signal expires, don't re-open the same key for this long unless the gap grows. */
  cooldownMinutes: Record<SignalType, number>;
  /** Gap growth (prob points) that overrides a cooldown. */
  regrowth: number;
  /** NEWS_LAG has no deterministic re-check, so it expires on age or when the market reaches our estimate. */
  newsLagTtlHours: number;
  newsLagCloseWithin: number;
}

export const ENGINE_DEFAULTS: EngineConfig = {
  cooldownMinutes: {
    NEG_RISK_SUM: 60,
    LOGICAL_INCONSISTENCY: 120,
    NEWS_LAG: 360,
    FLOW_ANOMALY: 180,
    BOOK_FRAGILITY: 720,
    RESOLUTION_RISK: 1440,
    LONGSHOT_BIAS_NEAR_EXPIRY: 360,
  },
  regrowth: 0.02,
  newsLagTtlHours: 72,
  newsLagCloseWithin: 0.02,
};

export type EngineAction =
  | { kind: "create"; signal: Signal }
  | { kind: "update"; id: string; patch: Partial<Signal> }
  | { kind: "expire"; id: string; reason: string }
  | { kind: "skip"; dedupeKey: string; reason: string };

/**
 * Pure planning step: given currently open signals, recently closed ones
 * (for cooldowns), this run's drafts and which types were evaluated, decide
 * what to create, refresh, expire or skip. No I/O.
 */
export function planSignals(args: {
  now: Date;
  open: Signal[];
  recentClosed: Signal[];
  drafts: SignalDraft[];
  evaluatedTypes: Set<SignalType>;
  disabledTypes: Set<SignalType>;
  markets: Map<string, MarketRecord>;
  cfg?: EngineConfig;
}): EngineAction[] {
  const cfg = args.cfg ?? ENGINE_DEFAULTS;
  const nowIso = args.now.toISOString();
  const actions: EngineAction[] = [];
  const openByKey = new Map(args.open.map((s) => [s.dedupeKey, s]));
  const seenKeys = new Set<string>();

  // Dedupe drafts within a run: keep the larger |gap| / higher confidence.
  const best = new Map<string, SignalDraft>();
  for (const d of args.drafts) {
    const cur = best.get(d.dedupeKey);
    if (!cur || Math.abs(d.gap ?? 0) > Math.abs(cur.gap ?? 0) || (d.gap === cur.gap && d.confidence > cur.confidence)) best.set(d.dedupeKey, d);
  }

  for (const d of best.values()) {
    seenKeys.add(d.dedupeKey);
    if (args.disabledTypes.has(d.type)) {
      actions.push({ kind: "skip", dedupeKey: d.dedupeKey, reason: "type disabled by calibration" });
      continue;
    }
    const existing = openByKey.get(d.dedupeKey);
    if (existing) {
      actions.push({
        kind: "update",
        id: existing.id,
        patch: { marketProb: d.marketProb, modelProb: d.modelProb, gap: d.gap, confidence: d.confidence, rationale: d.rationale, evidence: d.evidence, meta: d.meta ?? {}, updatedAt: nowIso },
      });
      continue;
    }
    const last = args.recentClosed
      .filter((s) => s.dedupeKey === d.dedupeKey)
      .sort((a, b) => (b.expiredAt ?? b.updatedAt).localeCompare(a.expiredAt ?? a.updatedAt))[0];
    if (last) {
      const closedAt = Date.parse(last.expiredAt ?? last.updatedAt);
      const cooling = args.now.getTime() - closedAt < cfg.cooldownMinutes[d.type] * 60_000;
      const grew = Math.abs(d.gap ?? 0) - Math.abs(last.gap ?? 0) >= cfg.regrowth;
      if (cooling && !grew) {
        actions.push({ kind: "skip", dedupeKey: d.dedupeKey, reason: "cooldown" });
        continue;
      }
    }
    actions.push({
      kind: "create",
      signal: {
        ...d,
        id: randomUUID(),
        createdAt: nowIso,
        updatedAt: nowIso,
        status: "open",
        outcome: null,
        brier: null,
        marketBrier: null,
        realizedGap: null,
        expiredAt: null,
      },
    });
  }

  for (const s of args.open) {
    const m = args.markets.get(s.marketId);
    // Resolution-risk warnings stay relevant while a closed market awaits resolution.
    if (m && m.status !== "active" && !(s.type === "RESOLUTION_RISK" && m.status === "closed")) {
      actions.push({ kind: "expire", id: s.id, reason: "market closed" });
      continue;
    }
    if (s.type === "NEWS_LAG") {
      const ageH = (args.now.getTime() - Date.parse(s.createdAt)) / 3_600_000;
      const mid = m && m.bestBid !== null && m.bestAsk !== null ? (m.bestBid + m.bestAsk) / 2 : null;
      if (ageH > cfg.newsLagTtlHours) actions.push({ kind: "expire", id: s.id, reason: "ttl" });
      else if (mid !== null && s.modelProb !== null && Math.abs(mid - s.modelProb) <= cfg.newsLagCloseWithin) actions.push({ kind: "expire", id: s.id, reason: "gap closed" });
      continue;
    }
    // Deterministic detectors: if this run evaluated the type and didn't re-detect the key, the condition is gone.
    if (args.evaluatedTypes.has(s.type) && !seenKeys.has(s.dedupeKey)) actions.push({ kind: "expire", id: s.id, reason: "gap closed" });
  }
  return actions;
}

export function summarizeActions(actions: EngineAction[]): Record<string, number> {
  const out: Record<string, number> = { created: 0, updated: 0, expired: 0, skipped: 0 };
  for (const a of actions) out[a.kind === "create" ? "created" : a.kind === "update" ? "updated" : a.kind === "expire" ? "expired" : "skipped"]! += 1;
  return out;
}
