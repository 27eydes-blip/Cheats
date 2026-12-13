import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AlertChannel,
  BookSnapshot,
  EventRecord,
  MarketRecord,
  NewsItem,
  PriceSnapshot,
  Signal,
  TradeRecord,
  WalletStats,
} from "../types";
import type { AlertSentRecord, DeadLetter, JobRun, SignalFilter, Store, UserRecord } from "./types";

export interface MemoryData {
  events: Record<string, EventRecord>;
  markets: Record<string, MarketRecord>;
  priceSnapshots: PriceSnapshot[];
  bookSnapshots: BookSnapshot[];
  trades: TradeRecord[];
  walletStats: Record<string, WalletStats>;
  news: Record<string, NewsItem>;
  signals: Record<string, Signal>;
  users: UserRecord[];
  watchlists: Record<string, string[]>;
  alertsSent: AlertSentRecord[];
  jobRuns: JobRun[];
  deadLetters: DeadLetter[];
  settings: Record<string, unknown>;
}

export const emptyData = (): MemoryData => ({
  events: {},
  markets: {},
  priceSnapshots: [],
  bookSnapshots: [],
  trades: [],
  walletStats: {},
  news: {},
  signals: {},
  users: [],
  watchlists: {},
  alertsSent: [],
  jobRuns: [],
  deadLetters: [],
  settings: {},
});

/**
 * In-memory store, optionally persisted to a JSON file. Used by tests and by
 * the offline demo (`DEMO_MODE=1`), where the worker writes data/demo-store.json
 * and the web app reads it.
 */
export class MemoryStore implements Store {
  data: MemoryData;
  constructor(
    private readonly file?: string,
    data?: MemoryData,
  ) {
    if (data) this.data = data;
    else if (file && existsSync(file)) this.data = { ...emptyData(), ...(JSON.parse(readFileSync(file, "utf8")) as MemoryData) };
    else this.data = emptyData();
  }

  flush(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const { markets, ...rest } = this.data;
    // raw_json is large; keep it out of the demo file.
    const slim = Object.fromEntries(Object.entries(markets).map(([k, m]) => [k, { ...m, raw: undefined }]));
    writeFileSync(this.file, JSON.stringify({ ...rest, markets: slim }));
  }

  async upsertEvents(rows: EventRecord[]) {
    for (const r of rows) this.data.events[r.id] = r;
  }
  async upsertMarkets(rows: MarketRecord[]) {
    for (const r of rows) this.data.markets[r.id] = r;
  }
  async listEvents(filter: { status?: EventRecord["status"] } = {}) {
    return Object.values(this.data.events).filter((e) => !filter.status || e.status === filter.status);
  }
  async listMarkets(filter: { status?: MarketRecord["status"][]; eventId?: string; ids?: string[] } = {}) {
    const ids = filter.ids ? new Set(filter.ids) : null;
    return Object.values(this.data.markets).filter(
      (m) =>
        (!filter.status || filter.status.includes(m.status)) &&
        (!filter.eventId || m.eventId === filter.eventId) &&
        (!ids || ids.has(m.id)),
    );
  }
  async getMarket(id: string) {
    return this.data.markets[id] ?? null;
  }

  async insertPriceSnapshots(rows: PriceSnapshot[]) {
    // Same (market, ts) primary key as Postgres: first write wins.
    const seen = new Set(this.data.priceSnapshots.map((p) => `${p.marketId}|${p.ts}`));
    for (const r of rows) {
      const k = `${r.marketId}|${r.ts}`;
      if (seen.has(k)) continue;
      seen.add(k);
      this.data.priceSnapshots.push(r);
    }
  }
  async priceHistory(marketId: string, sinceIso?: string) {
    return this.data.priceSnapshots
      .filter((p) => p.marketId === marketId && (!sinceIso || p.ts >= sinceIso))
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }
  async priceSnapshotsBetween(fromIso: string, toIso: string) {
    return this.data.priceSnapshots
      .filter((p) => p.ts >= fromIso && p.ts <= toIso)
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }

  async insertBookSnapshots(rows: BookSnapshot[]) {
    this.data.bookSnapshots.push(...rows);
    // keep the demo file bounded
    if (this.data.bookSnapshots.length > 5000) this.data.bookSnapshots = this.data.bookSnapshots.slice(-5000);
  }
  async latestBook(marketId: string) {
    let best: BookSnapshot | null = null;
    for (const b of this.data.bookSnapshots) if (b.marketId === marketId && (!best || b.ts > best.ts)) best = b;
    return best;
  }

  async latestBooks(marketIds: string[]) {
    const want = new Set(marketIds);
    const out = new Map<string, BookSnapshot>();
    for (const b of this.data.bookSnapshots) {
      if (!want.has(b.marketId)) continue;
      const cur = out.get(b.marketId);
      if (!cur || b.ts > cur.ts) out.set(b.marketId, b);
    }
    return out;
  }

  async insertTrades(rows: TradeRecord[]) {
    const seen = new Set(this.data.trades.map(tradeKey));
    let n = 0;
    for (const r of rows) {
      const k = tradeKey(r);
      if (seen.has(k)) continue;
      seen.add(k);
      this.data.trades.push(r);
      n++;
    }
    return n;
  }
  async trades(marketId: string, sinceIso?: string) {
    return this.data.trades
      .filter((t) => t.marketId === marketId && (!sinceIso || t.ts >= sinceIso))
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }
  async recentTrades(sinceIso: string) {
    return this.data.trades.filter((t) => t.ts >= sinceIso);
  }

  async upsertWalletStats(rows: WalletStats[]) {
    for (const r of rows) this.data.walletStats[r.wallet] = r;
  }
  async walletStats(wallets: string[]) {
    return wallets.map((w) => this.data.walletStats[w]).filter((x): x is WalletStats => Boolean(x));
  }

  async upsertNewsItems(rows: NewsItem[]) {
    let n = 0;
    for (const r of rows) {
      if (!this.data.news[r.id]) n++;
      this.data.news[r.id] = r;
    }
    return n;
  }
  async newsSince(sinceIso: string) {
    return Object.values(this.data.news).filter((n) => n.publishedAt >= sinceIso);
  }
  async newsByIds(ids: string[]) {
    return ids.map((i) => this.data.news[i]).filter((x): x is NewsItem => Boolean(x));
  }
  async newsUrlExists(url: string) {
    return Object.values(this.data.news).some((n) => n.url === url);
  }

  async insertSignal(s: Signal) {
    this.data.signals[s.id] = s;
  }
  async updateSignal(id: string, patch: Partial<Signal>) {
    const s = this.data.signals[id];
    if (s) this.data.signals[id] = { ...s, ...patch };
  }
  async listSignals(f: SignalFilter = {}) {
    const out = Object.values(this.data.signals)
      .filter(
        (s) =>
          (!f.types || f.types.includes(s.type)) &&
          (!f.statuses || f.statuses.includes(s.status)) &&
          (!f.marketId || s.marketId === f.marketId) &&
          (!f.eventId || s.eventId === f.eventId) &&
          (!f.createdBefore || s.createdAt <= f.createdBefore) &&
          (!f.createdAfter || s.createdAt >= f.createdAfter) &&
          (f.minAbsGap === undefined || Math.abs(s.gap ?? 0) >= f.minAbsGap) &&
          (f.minConfidence === undefined || s.confidence >= f.minConfidence),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return f.limit ? out.slice(0, f.limit) : out;
  }
  async getSignal(id: string) {
    return this.data.signals[id] ?? null;
  }

  async listUsers() {
    return this.data.users;
  }
  async getUser(id: string) {
    return this.data.users.find((u) => u.id === id) ?? null;
  }
  async upsertUser(u: UserRecord) {
    const i = this.data.users.findIndex((x) => x.id === u.id);
    if (i >= 0) this.data.users[i] = u;
    else this.data.users.push(u);
  }
  async updateUserPrefs(id: string, prefs: Partial<UserRecord>) {
    const u = await this.getUser(id);
    if (!u) return;
    const allowed = ["timezone", "quietStart", "quietEnd", "channels", "alertTypes", "minGap", "minConfidence", "watchlistOnly"] as const;
    for (const k of allowed) if (prefs[k] !== undefined) (u as unknown as Record<string, unknown>)[k] = prefs[k];
  }
  async setUserPlan(id: string, plan: UserRecord["plan"], stripeCustomerId?: string | null) {
    const u = await this.getUser(id);
    if (!u) return;
    u.plan = plan;
    if (stripeCustomerId !== undefined) u.stripeCustomerId = stripeCustomerId;
  }
  async findUserByStripeCustomer(customerId: string) {
    return this.data.users.find((u) => u.stripeCustomerId === customerId) ?? null;
  }
  async setApiKeyHash(id: string, hash: string) {
    const u = await this.getUser(id);
    if (u) u.apiKeyHash = hash;
  }
  async findUserByApiKeyHash(hash: string) {
    return this.data.users.find((u) => u.apiKeyHash === hash) ?? null;
  }
  async addWatch(userId: string, marketId: string) {
    const list = this.data.watchlists[userId] ?? [];
    if (!list.includes(marketId)) list.push(marketId);
    this.data.watchlists[userId] = list;
  }
  async removeWatch(userId: string, marketId: string) {
    this.data.watchlists[userId] = (this.data.watchlists[userId] ?? []).filter((m) => m !== marketId);
  }
  async alertsFor(userId: string, limit = 100) {
    return this.data.alertsSent.filter((a) => a.userId === userId).slice(-limit).reverse();
  }
  async watchlist(userId: string) {
    return this.data.watchlists[userId] ?? [];
  }
  async alertAlreadySent(userId: string, signalId: string, channel: AlertChannel) {
    return this.data.alertsSent.some(
      (a) => a.userId === userId && a.signalId === signalId && a.channel === channel && a.status === "sent",
    );
  }
  async recordAlert(a: AlertSentRecord) {
    this.data.alertsSent.push(a);
  }
  async alertsSentSince(userId: string, sinceIso: string) {
    return this.data.alertsSent.filter((a) => a.userId === userId && a.status === "sent" && a.sentAt >= sinceIso).length;
  }

  async recordJobRun(r: JobRun) {
    this.data.jobRuns.push(r);
    if (this.data.jobRuns.length > 500) this.data.jobRuns = this.data.jobRuns.slice(-500);
  }
  async lastJobRuns() {
    const last = new Map<string, JobRun>();
    for (const r of this.data.jobRuns) last.set(r.job, r);
    return [...last.values()];
  }
  async pushDeadLetter(d: DeadLetter) {
    this.data.deadLetters.push(d);
  }
  async listDeadLetters(limit = 50) {
    return this.data.deadLetters.slice(-limit).reverse();
  }

  async getSetting<T>(key: string) {
    return (this.data.settings[key] as T | undefined) ?? null;
  }
  async setSetting(key: string, value: unknown) {
    this.data.settings[key] = value;
  }

  async counts() {
    return {
      events: Object.keys(this.data.events).length,
      markets: Object.keys(this.data.markets).length,
      price_snapshots: this.data.priceSnapshots.length,
      book_snapshots: this.data.bookSnapshots.length,
      trades: this.data.trades.length,
      wallet_stats: Object.keys(this.data.walletStats).length,
      news_items: Object.keys(this.data.news).length,
      signals: Object.keys(this.data.signals).length,
    };
  }
  async freshness() {
    const max = (xs: string[]) => (xs.length ? xs.reduce((a, b) => (a > b ? a : b)) : null);
    return {
      markets: max(Object.values(this.data.markets).map((m) => m.updatedAt)),
      prices: max(this.data.priceSnapshots.map((p) => p.ts)),
      books: max(this.data.bookSnapshots.map((b) => b.ts)),
      trades: max(this.data.trades.map((t) => t.ts)),
      news: max(Object.values(this.data.news).map((n) => n.publishedAt)),
      signals: max(Object.values(this.data.signals).map((s) => s.createdAt)),
    };
  }
  async close() {
    this.flush();
  }
}

const tradeKey = (t: TradeRecord) => `${t.marketId}|${t.txHash}|${t.ts}|${t.outcomeIndex}|${t.size}|${t.price}|${t.walletHash}`;
