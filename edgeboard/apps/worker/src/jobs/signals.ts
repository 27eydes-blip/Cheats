import {
  ENGINE_DEFAULTS,
  detectBookFragility,
  detectFlowAnomaly,
  detectLogicalInconsistencies,
  detectLongshot,
  detectNegRiskSum,
  detectNewsLag,
  detectResolutionRisk,
  planSignals,
  summarizeActions,
  type CalibrationBucket,
  type DetectorContext,
  type LlmEstimator,
  type MarketRecord,
  type NewsItem,
  type SignalDraft,
  type SignalType,
  type Store,
  type WalletStats,
} from "@edgeboard/core";
import type { Logger } from "../log.js";
import { newsMatchesFor } from "./news.js";

export interface SignalsDeps {
  store: Store;
  log: Logger;
  now: () => Date;
  appUrl: string;
  paused: boolean;
  llm?: LlmEstimator | null;
  /** Market id -> matched news items (from the news job). */
  newsMatches?: Map<string, NewsItem[]>;
}

export const SETTING_DISABLED_TYPES = "disabled_signal_types";
export const SETTING_CALIBRATION = "longshot_calibration";

export async function runSignals(deps: SignalsDeps, opts: { flowTopN?: number; bookTopN?: number } = {}): Promise<Record<string, number>> {
  if (deps.paused) {
    deps.log.warn("signals paused by SIGNALS_PAUSED kill switch");
    return { paused: 1 };
  }
  const now = deps.now();
  const store = deps.store;
  const events = await store.listEvents({ status: "active" });
  const allMarkets = await store.listMarkets();
  const active = allMarkets.filter((m) => m.status === "active");
  const bookIds = [...active].sort((a, b) => b.volume24h - a.volume24h).slice(0, opts.bookTopN ?? 1000).map((m) => m.id);
  for (const m of active) if (m.negRisk && !bookIds.includes(m.id)) bookIds.push(m.id);
  const books = await store.latestBooks(bookIds);
  const ctx: DetectorContext = { now, markets: active, books };
  const newsMatches = deps.newsMatches ?? (await newsMatchesFor(store, now));

  const drafts: SignalDraft[] = [];
  const evaluated = new Set<SignalType>();
  const counts: Record<string, number> = {};
  const safely = (type: SignalType, fn: () => SignalDraft[]) => {
    try {
      const out = fn();
      drafts.push(...out);
      evaluated.add(type);
      counts[`drafts_${type}`] = (counts[`drafts_${type}`] ?? 0) + out.length;
    } catch (e) {
      deps.log.error("detector failed", { type, error: e instanceof Error ? e.message : String(e) });
    }
  };

  safely("NEG_RISK_SUM", () => events.flatMap((ev) => detectNegRiskSum(ev, ctx)));
  safely("LOGICAL_INCONSISTENCY", () => detectLogicalInconsistencies(events, ctx));
  safely("BOOK_FRAGILITY", () => active.flatMap((m) => detectBookFragility(m, ctx)));
  const disputed = allMarkets.filter((m) => /disputed/i.test(m.umaStatus ?? "") || hasDisputeHistory(m));
  safely("RESOLUTION_RISK", () =>
    allMarkets
      .filter((m) => m.status !== "resolved")
      .flatMap((m) => detectResolutionRisk({ market: m, umaHistory: umaHistory(m), disputedHistory: disputed })),
  );

  // Flow needs trades and wallet stats: load once for the most active markets.
  const flowMarkets = [...active].sort((a, b) => b.volume24h - a.volume24h).slice(0, opts.flowTopN ?? 100);
  const since = new Date(now.getTime() - 26 * 3_600_000).toISOString();
  const flowDrafts: SignalDraft[] = [];
  for (const m of flowMarkets) {
    const trades = await store.trades(m.id, since);
    if (!trades.length) continue;
    const wallets = [...new Set(trades.map((t) => t.walletHash))];
    const stats = new Map<string, WalletStats>((await store.walletStats(wallets)).map((w) => [w.wallet, w]));
    const recentNewsCount = (newsMatches.get(m.id) ?? []).filter((n) => now.getTime() - Date.parse(n.publishedAt) < 3 * 3_600_000).length;
    flowDrafts.push(...detectFlowAnomaly({ market: m, trades, walletStats: stats, recentNewsCount }, ctx));
  }
  safely("FLOW_ANOMALY", () => flowDrafts);

  const table = await store.getSetting<{ buckets: CalibrationBucket[]; samples: number }>(SETTING_CALIBRATION);
  if (table) safely("LONGSHOT_BIAS_NEAR_EXPIRY", () => active.flatMap((m) => detectLongshot(m, table, ctx, deps.appUrl)));
  else counts.longshot_no_calibration = 1;

  if (deps.llm && newsMatches.size) {
    let calls = 0;
    for (const [marketId, news] of newsMatches) {
      const m = active.find((x) => x.id === marketId);
      if (!m || calls >= 20) continue; // cap LLM spend per run
      calls++;
      const history = await store.priceHistory(m.id, new Date(now.getTime() - 7 * 86_400_000).toISOString());
      const r = await detectNewsLag({ market: m, news, book: books.get(m.id) ?? null, history, now }, deps.llm);
      counts[`news_lag_${r.reason.split(":")[0]!.replace(/\W+/g, "_")}`] = (counts[`news_lag_${r.reason.split(":")[0]!.replace(/\W+/g, "_")}`] ?? 0) + 1;
      if (r.signal) drafts.push(r.signal);
    }
    counts.llm_calls = calls;
  }

  const open = await store.listSignals({ statuses: ["open"] });
  const recentClosed = await store.listSignals({ statuses: ["expired"], createdAfter: new Date(now.getTime() - 3 * 86_400_000).toISOString() });
  const disabled = new Set((await store.getSetting<SignalType[]>(SETTING_DISABLED_TYPES)) ?? []);
  const actions = planSignals({ now, open, recentClosed, drafts, evaluatedTypes: evaluated, disabledTypes: disabled, markets: new Map(allMarkets.map((m) => [m.id, m])), cfg: ENGINE_DEFAULTS });
  for (const a of actions) {
    if (a.kind === "create") await store.insertSignal(a.signal);
    else if (a.kind === "update") await store.updateSignal(a.id, a.patch);
    else if (a.kind === "expire") await store.updateSignal(a.id, { status: "expired", expiredAt: now.toISOString(), updatedAt: now.toISOString() });
  }
  return { ...counts, ...summarizeActions(actions) };
}

function umaHistory(m: MarketRecord): string[] {
  const raw = m.raw as { umaResolutionStatuses?: unknown } | undefined;
  const v = raw?.umaResolutionStatuses;
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") {
    try {
      const a = JSON.parse(v) as unknown;
      return Array.isArray(a) ? a.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}
const hasDisputeHistory = (m: MarketRecord) => umaHistory(m).some((s) => /disputed/i.test(s));
