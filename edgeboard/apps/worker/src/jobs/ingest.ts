import {
  bookMid,
  normalizeBook,
  normalizeEvent,
  normalizeMarket,
  normalizeTrade,
  toBookSnapshot,
  type ClobClient,
  type DataClient,
  type GammaClient,
  type MarketRecord,
  type ParseIssue,
  type PriceSnapshot,
  type Store,
  type TradeRecord,
} from "@edgeboard/core";
import type { Logger } from "../log.js";

export interface IngestDeps {
  gamma: GammaClient;
  clob: ClobClient;
  data: DataClient;
  store: Store;
  log: Logger;
  now: () => Date;
  walletSalt: string;
}

export interface IngestOptions {
  snapshotTopN: number;
  tradesTopN: number;
  maxEventPages?: number;
}

export interface IngestCounts {
  events: number;
  markets: number;
  activeMarkets: number;
  priceSnapshots: number;
  bookSnapshots: number;
  tradesFetched: number;
  tradesInserted: number;
  parseIssues: number;
}

/** Full metadata pass: every active event and market from Gamma, plus a price snapshot per market. */
export async function ingestMetadata(deps: IngestDeps, opts: IngestOptions): Promise<{ counts: Pick<IngestCounts, "events" | "markets" | "activeMarkets" | "priceSnapshots" | "parseIssues">; issues: ParseIssue[] }> {
  const nowIso = deps.now().toISOString();
  const { events, issues } = await deps.gamma.listAllActiveEvents({ maxPages: opts.maxEventPages ?? 200 });
  const eventRows = events.map((e) => normalizeEvent(e.event));
  const marketRows: MarketRecord[] = [];
  for (const [i, e] of events.entries()) {
    const ev = eventRows[i]!;
    for (const m of e.markets) marketRows.push(normalizeMarket(m, ev, nowIso));
  }
  await deps.store.upsertEvents(eventRows);
  await deps.store.upsertMarkets(marketRows);

  // Cheap snapshot for every active market from Gamma's bid/ask (no extra requests).
  const snaps: PriceSnapshot[] = marketRows
    .filter((m) => m.status === "active")
    .map((m) => ({
      marketId: m.id,
      ts: nowIso,
      bid: m.bestBid,
      ask: m.bestAsk,
      mid: m.bestBid !== null && m.bestAsk !== null ? (m.bestBid + m.bestAsk) / 2 : m.yesPrice,
      volume: m.volume24h,
    }));
  await deps.store.insertPriceSnapshots(snaps);
  for (const iss of issues.slice(0, 20)) deps.log.warn("parse issue", { ...iss });
  return {
    counts: {
      events: eventRows.length,
      markets: marketRows.length,
      activeMarkets: snaps.length,
      priceSnapshots: snaps.length,
      parseIssues: issues.length,
    },
    issues,
  };
}

/**
 * Which markets get frequent order-book snapshots: top-N by 24h volume,
 * every watched market, and every leg of any neg-risk event that has a leg in
 * the top-N (NEG_RISK_SUM needs the whole set).
 */
export function selectSnapshotMarkets(markets: MarketRecord[], watched: Set<string>, topN: number): MarketRecord[] {
  const active = markets.filter((m) => m.status === "active" && m.tokenIds.length > 0);
  const byVol = [...active].sort((a, b) => b.volume24h - a.volume24h);
  const chosen = new Map<string, MarketRecord>();
  for (const m of byVol.slice(0, topN)) chosen.set(m.id, m);
  for (const m of active) if (watched.has(m.id)) chosen.set(m.id, m);
  const negRiskEvents = new Set([...chosen.values()].filter((m) => m.negRisk).map((m) => m.eventId));
  for (const m of active) if (negRiskEvents.has(m.eventId)) chosen.set(m.id, m);
  return [...chosen.values()];
}

/** Order books for the selected markets (YES token), stored as book + price snapshots. */
export async function snapshotBooks(deps: IngestDeps, markets: MarketRecord[]): Promise<{ bookSnapshots: number; priceSnapshots: number; parseIssues: number }> {
  const nowIso = deps.now().toISOString();
  const byToken = new Map<string, MarketRecord>();
  for (const m of markets) if (m.tokenIds[0]) byToken.set(m.tokenIds[0], m);
  const { books, issues } = await deps.clob.getBooks([...byToken.keys()]);
  const bookSnaps = [];
  const priceSnaps: PriceSnapshot[] = [];
  const updated: MarketRecord[] = [];
  for (const raw of books) {
    const m = byToken.get(raw.asset_id);
    if (!m) continue;
    const book = normalizeBook(raw, m.id, nowIso);
    const snap = toBookSnapshot(book);
    bookSnaps.push(snap);
    const bid = book.bids[0]?.price ?? null;
    const ask = book.asks[0]?.price ?? null;
    priceSnaps.push({ marketId: m.id, ts: nowIso, bid, ask, mid: bookMid(book), volume: m.volume24h });
    // The book is fresher than Gamma's cached bid/ask; keep the market row in sync.
    updated.push({ ...m, bestBid: bid, bestAsk: ask, spread: bid !== null && ask !== null ? Math.round((ask - bid) * 1e6) / 1e6 : null, updatedAt: nowIso });
  }
  await deps.store.insertBookSnapshots(bookSnaps);
  await deps.store.insertPriceSnapshots(priceSnaps);
  await deps.store.upsertMarkets(updated);
  return { bookSnapshots: bookSnaps.length, priceSnapshots: priceSnaps.length, parseIssues: issues.length };
}

export async function ingestTrades(deps: IngestDeps, markets: MarketRecord[]): Promise<{ fetched: number; inserted: number; parseIssues: number }> {
  let fetched = 0;
  let inserted = 0;
  let parseIssues = 0;
  for (const m of markets) {
    try {
      const { trades, issues } = await deps.data.getTrades(m.conditionId, { limit: 200 });
      parseIssues += issues.length;
      const rows = trades.map((t) => normalizeTrade(t, m, deps.walletSalt)).filter((t): t is TradeRecord => t !== null);
      fetched += rows.length;
      inserted += await deps.store.insertTrades(rows);
    } catch (e) {
      deps.log.warn("trades fetch failed", { marketId: m.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { fetched, inserted, parseIssues };
}

export async function watchedMarketIds(store: Store): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const u of await store.listUsers()) for (const id of await store.watchlist(u.id)) ids.add(id);
  return ids;
}

/**
 * Backfill hourly YES price history from CLOB /prices-history for markets
 * that have fewer than 3 stored points in the last 7 days (new markets, or a
 * fresh database). Mid only: history has no bid/ask, so these rows never feed
 * executable-price gaps, only charts and "did the price move" checks.
 */
export async function backfillHistory(deps: IngestDeps, markets: MarketRecord[], maxMarkets = 50): Promise<number> {
  const since = new Date(deps.now().getTime() - 7 * 86_400_000).toISOString();
  let inserted = 0;
  let fetched = 0;
  for (const m of markets) {
    if (fetched >= maxMarkets) break;
    const tok = m.tokenIds[0];
    if (!tok) continue;
    if ((await deps.store.priceHistory(m.id, since)).length >= 3) continue;
    fetched++;
    try {
      const hist = await deps.clob.getPriceHistory(tok, { interval: "1w", fidelity: 60 });
      const rows: PriceSnapshot[] = hist
        .filter((h) => h.p >= 0 && h.p <= 1)
        .map((h) => ({ marketId: m.id, ts: new Date(h.t * 1000).toISOString(), mid: h.p, bid: null, ask: null, volume: null }));
      await deps.store.insertPriceSnapshots(rows);
      inserted += rows.length;
    } catch (e) {
      deps.log.warn("price history fetch failed", { marketId: m.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return inserted;
}

/** `pnpm worker ingest --once`: metadata, books for top/watched markets, trades for the top markets. */
export async function ingestOnce(deps: IngestDeps, opts: IngestOptions): Promise<IngestCounts> {
  const meta = await ingestMetadata(deps, opts);
  const markets = await deps.store.listMarkets({ status: ["active"] });
  const watched = await watchedMarketIds(deps.store);
  const snapSet = selectSnapshotMarkets(markets, watched, opts.snapshotTopN);
  const books = await snapshotBooks(deps, snapSet);
  const history = await backfillHistory(deps, snapSet);
  const tradeSet = [...markets].sort((a, b) => b.volume24h - a.volume24h).slice(0, opts.tradesTopN);
  for (const m of markets) if (watched.has(m.id) && !tradeSet.includes(m)) tradeSet.push(m);
  const trades = await ingestTrades(deps, tradeSet);
  return {
    events: meta.counts.events,
    markets: meta.counts.markets,
    activeMarkets: meta.counts.activeMarkets,
    priceSnapshots: meta.counts.priceSnapshots + books.priceSnapshots + history,
    bookSnapshots: books.bookSnapshots,
    tradesFetched: trades.fetched,
    tradesInserted: trades.inserted,
    parseIssues: meta.counts.parseIssues + books.parseIssues + trades.parseIssues,
  };
}

/** Fast loop: books only for top/watched markets. */
export async function snapshotOnce(deps: IngestDeps, opts: IngestOptions) {
  const markets = await deps.store.listMarkets({ status: ["active"] });
  const snapSet = selectSnapshotMarkets(markets, await watchedMarketIds(deps.store), opts.snapshotTopN);
  return snapshotBooks(deps, snapSet);
}
