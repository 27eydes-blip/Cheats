import { z } from "zod";
import type { HttpClient } from "./http.js";
import {
  ClobBookSchema,
  DataTradeSchema,
  GammaEventSchema,
  GammaMarketSchema,
  PriceHistorySchema,
  stripProfileFields,
  type ClobBook,
  type DataTrade,
  type GammaEvent,
  type GammaMarket,
} from "./schemas.js";

export const GAMMA_BASE = "https://gamma-api.polymarket.com";
export const CLOB_BASE = "https://clob.polymarket.com";
export const DATA_BASE = "https://data-api.polymarket.com";
export const WS_MARKET_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";

export interface ParseIssue {
  source: string;
  id: string;
  error: string;
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.set(k, String(v));
  return u.toString();
}

/** Gamma API: events and markets metadata. Read-only, unauthenticated. */
export class GammaClient {
  constructor(
    private readonly http: HttpClient,
    private readonly base = GAMMA_BASE,
  ) {}

  /** One page of active, unclosed events, highest 24h volume first. */
  async listEventsPage(opts: { limit: number; offset: number; closed?: boolean }): Promise<{
    events: { event: GammaEvent; markets: GammaMarket[] }[];
    issues: ParseIssue[];
    rawCount: number;
  }> {
    const url = `${this.base}/events?${qs({
      limit: opts.limit,
      offset: opts.offset,
      active: opts.closed ? undefined : true,
      closed: opts.closed ?? false,
      archived: false,
      order: "volume24hr",
      ascending: false,
    })}`;
    const raw = await this.http.getJson(url);
    const arr = Array.isArray(raw) ? raw : ((raw as { data?: unknown[] })?.data ?? []);
    const issues: ParseIssue[] = [];
    const events: { event: GammaEvent; markets: GammaMarket[] }[] = [];
    for (const item of arr) {
      const pe = GammaEventSchema.safeParse(item);
      if (!pe.success) {
        issues.push({ source: "gamma.event", id: String((item as { id?: unknown })?.id ?? "?"), error: pe.error.message });
        continue;
      }
      const markets: GammaMarket[] = [];
      for (const m of pe.data.markets ?? []) {
        const pm = GammaMarketSchema.safeParse(m);
        if (pm.success) markets.push(pm.data);
        else issues.push({ source: "gamma.market", id: String((m as { id?: unknown })?.id ?? "?"), error: pm.error.message });
      }
      events.push({ event: pe.data, markets });
    }
    return { events, issues, rawCount: arr.length };
  }

  /** Iterate all active events with offset pagination until a short page. */
  async listAllActiveEvents(opts: { pageSize?: number; maxPages?: number } = {}): Promise<{
    events: { event: GammaEvent; markets: GammaMarket[] }[];
    issues: ParseIssue[];
  }> {
    const pageSize = opts.pageSize ?? 100;
    const maxPages = opts.maxPages ?? 200;
    const all: { event: GammaEvent; markets: GammaMarket[] }[] = [];
    const issues: ParseIssue[] = [];
    for (let page = 0; page < maxPages; page++) {
      const res = await this.listEventsPage({ limit: pageSize, offset: page * pageSize });
      all.push(...res.events);
      issues.push(...res.issues);
      if (res.rawCount < pageSize) break;
    }
    return { events: all, issues };
  }

  /** Recently closed events, used to fill outcomes (Phase 4). */
  async listClosedEventsPage(opts: { limit: number; offset: number }) {
    return this.listEventsPage({ ...opts, closed: true });
  }

  async getMarket(id: string): Promise<GammaMarket> {
    return GammaMarketSchema.parse(await this.http.getJson(`${this.base}/markets/${encodeURIComponent(id)}`));
  }
}

/** CLOB API: public order books and price history only. No trading endpoints. */
export class ClobClient {
  constructor(
    private readonly http: HttpClient,
    private readonly base = CLOB_BASE,
  ) {}

  async getBook(tokenId: string): Promise<ClobBook> {
    return ClobBookSchema.parse(await this.http.getJson(`${this.base}/book?${qs({ token_id: tokenId })}`));
  }

  /** Batch book fetch; falls back to per-token GET if the batch endpoint errors. */
  async getBooks(tokenIds: string[]): Promise<{ books: ClobBook[]; issues: ParseIssue[] }> {
    const issues: ParseIssue[] = [];
    const books: ClobBook[] = [];
    for (let i = 0; i < tokenIds.length; i += 50) {
      const chunk = tokenIds.slice(i, i + 50);
      let raw: unknown;
      try {
        raw = await this.http.postJson(`${this.base}/books`, chunk.map((token_id) => ({ token_id })));
      } catch {
        raw = null;
      }
      if (Array.isArray(raw)) {
        for (const b of raw) {
          const p = ClobBookSchema.safeParse(b);
          if (p.success) books.push(p.data);
          else issues.push({ source: "clob.book", id: String((b as { asset_id?: unknown })?.asset_id ?? "?"), error: p.error.message });
        }
      } else {
        for (const t of chunk) {
          try {
            books.push(await this.getBook(t));
          } catch (e) {
            issues.push({ source: "clob.book", id: t, error: e instanceof Error ? e.message : String(e) });
          }
        }
      }
    }
    return { books, issues };
  }

  async getPriceHistory(
    tokenId: string,
    opts: { interval?: string; fidelity?: number; startTs?: number; endTs?: number } = {},
  ): Promise<{ t: number; p: number }[]> {
    const url = `${this.base}/prices-history?${qs({
      market: tokenId,
      interval: opts.startTs ? undefined : (opts.interval ?? "1w"),
      fidelity: opts.fidelity ?? 60,
      startTs: opts.startTs,
      endTs: opts.endTs,
    })}`;
    const parsed = PriceHistorySchema.parse(await this.http.getJson(url, 60_000));
    return parsed.history
      .filter((h): h is { t: number; p: number } => h.t !== null && h.p !== null)
      .map((h) => ({ t: h.t, p: h.p }));
  }
}

/** Data API: public trades. Profile fields are stripped before parsing. */
export class DataClient {
  constructor(
    private readonly http: HttpClient,
    private readonly base = DATA_BASE,
  ) {}

  async getTrades(conditionId: string, opts: { limit?: number; offset?: number } = {}): Promise<{
    trades: DataTrade[];
    issues: ParseIssue[];
  }> {
    const url = `${this.base}/trades?${qs({
      market: conditionId,
      limit: opts.limit ?? 200,
      offset: opts.offset ?? 0,
      takerOnly: true,
    })}`;
    const raw = await this.http.getJson(url);
    const arr = z.array(z.record(z.string(), z.unknown())).catch([]).parse(raw);
    const trades: DataTrade[] = [];
    const issues: ParseIssue[] = [];
    for (const item of arr) {
      const p = DataTradeSchema.safeParse(stripProfileFields(item));
      if (p.success) trades.push(p.data);
      else issues.push({ source: "data.trade", id: String(item.transactionHash ?? "?"), error: p.error.message });
    }
    return { trades, issues };
  }

  /**
   * Closed positions for a public wallet, used for wallet_stats. Returns
   * only numeric fields; the API's profile fields are dropped.
   */
  async getClosedPositions(wallet: string, limit = 200): Promise<{ conditionId: string; realizedPnl: number }[]> {
    const raw = await this.http.getJson(`${this.base}/closed-positions?${qs({ user: wallet, limit })}`, 3_600_000);
    const arr = Array.isArray(raw) ? raw : [];
    const out: { conditionId: string; realizedPnl: number }[] = [];
    for (const item of arr) {
      const r = item as Record<string, unknown>;
      const pnl = Number(r.realizedPnl);
      if (typeof r.conditionId === "string" && Number.isFinite(pnl)) out.push({ conditionId: r.conditionId, realizedPnl: pnl });
    }
    return out;
  }
}
