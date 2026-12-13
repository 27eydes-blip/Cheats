import "server-only";
import { SIGNAL_TYPES, visibleToPlan, type MarketRecord, type Plan, type Signal, type SignalType, type Store } from "@edgeboard/core";

export interface FeedFilters {
  types: SignalType[];
  category: string | null;
  minGap: number;
  minConfidence: number;
  minLiquidity: number;
  sort: "newest" | "gap" | "confidence" | "liquidity";
  status: "open" | "all";
}

export function parseFilters(sp: Record<string, string | string[] | undefined>): FeedFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) as string | undefined;
  const many = (k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[]) : sp[k] ? [sp[k] as string] : []);
  const num = (k: string, d: number) => {
    const v = Number(one(k));
    return Number.isFinite(v) && one(k) !== undefined && one(k) !== "" ? v : d;
  };
  const sort = one("sort");
  return {
    types: many("type").filter((t): t is SignalType => (SIGNAL_TYPES as readonly string[]).includes(t)),
    category: one("category") || null,
    minGap: num("minGap", 0) / 100,
    minConfidence: num("minConf", 0) / 100,
    minLiquidity: num("minLiq", 0),
    sort: sort === "gap" || sort === "confidence" || sort === "liquidity" ? sort : "newest",
    status: one("status") === "all" ? "all" : "open",
  };
}

export interface FeedRow {
  signal: Signal;
  market: MarketRecord | null;
}

/** Plan-gated, filtered, sorted feed. The delay for Free is applied server-side, never in the browser. */
export async function loadFeed(store: Store, plan: Plan, f: FeedFilters, now: Date, limit = 200): Promise<{ rows: FeedRow[]; hiddenByDelay: number; categories: string[] }> {
  const all = await store.listSignals({ ...(f.status === "open" ? { statuses: ["open"] as const } : {}), ...(f.types.length ? { types: f.types } : {}), limit: 2000 } as Parameters<Store["listSignals"]>[0]);
  const visible = visibleToPlan(all, plan, now);
  const markets = new Map((await store.listMarkets({ ids: [...new Set(visible.map((s) => s.marketId))] })).map((m) => [m.id, m]));
  const categories = [...new Set([...markets.values()].map((m) => m.category).filter((c): c is string => Boolean(c)))].sort();
  let rows = visible
    .map((signal) => ({ signal, market: markets.get(signal.marketId) ?? null }))
    .filter(({ signal, market }) =>
      (signal.gap === null ? f.minGap === 0 : Math.abs(signal.gap) >= f.minGap) &&
      signal.confidence >= f.minConfidence &&
      (market?.liquidity ?? 0) >= f.minLiquidity &&
      (!f.category || market?.category === f.category),
    );
  const by: Record<FeedFilters["sort"], (a: FeedRow, b: FeedRow) => number> = {
    newest: (a, b) => b.signal.createdAt.localeCompare(a.signal.createdAt),
    gap: (a, b) => Math.abs(b.signal.gap ?? 0) - Math.abs(a.signal.gap ?? 0),
    confidence: (a, b) => b.signal.confidence - a.signal.confidence,
    liquidity: (a, b) => (b.market?.liquidity ?? 0) - (a.market?.liquidity ?? 0),
  };
  rows = rows.sort(by[f.sort]).slice(0, limit);
  return { rows, hiddenByDelay: all.length - visible.length, categories };
}
