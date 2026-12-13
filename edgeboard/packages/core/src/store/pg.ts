import postgres from "postgres";
import type {
  AlertChannel,
  BookSnapshot,
  EventRecord,
  MarketRecord,
  NewsItem,
  PriceSnapshot,
  Signal,
  SignalType,
  TradeRecord,
  WalletStats,
} from "../types";
import type { AlertSentRecord, DeadLetter, JobRun, SignalFilter, Store, UserRecord } from "./types";

type Sql = postgres.Sql;
type Row = Record<string, unknown>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const isoOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : iso(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Postgres (Supabase) implementation. Uses the service-role connection string; never exposed to browsers. */
export class PgStore implements Store {
  readonly sql: Sql;
  constructor(url: string, opts: { max?: number } = {}) {
    this.sql = postgres(url, { max: opts.max ?? 5, prepare: false, onnotice: () => {} });
  }

  async upsertEvents(rows: EventRecord[]) {
    if (!rows.length) return;
    const sql = this.sql;
    for (const chunk of chunks(rows, 500)) {
      await sql`insert into events ${sql(
        chunk.map((e) => ({
          id: e.id,
          polymarket_event_id: e.polymarketEventId,
          title: e.title,
          slug: e.slug,
          category: e.category,
          neg_risk: e.negRisk,
          end_date: e.endDate,
          status: e.status,
        })),
      )} on conflict (id) do update set title = excluded.title, slug = excluded.slug, category = excluded.category,
        neg_risk = excluded.neg_risk, end_date = excluded.end_date, status = excluded.status, updated_at = now()`;
    }
  }

  async upsertMarkets(rows: MarketRecord[]) {
    if (!rows.length) return;
    const sql = this.sql;
    for (const chunk of chunks(rows, 200)) {
      await sql`insert into markets ${sql(
        chunk.map((m) => ({
          id: m.id,
          event_id: m.eventId,
          condition_id: m.conditionId,
          token_ids: m.tokenIds,
          question: m.question,
          description: m.description,
          resolution_rules: m.resolutionRules,
          outcomes: m.outcomes,
          outcome_prices: m.outcomePrices,
          yes_price: m.yesPrice,
          best_bid: m.bestBid,
          best_ask: m.bestAsk,
          spread: m.spread,
          last_trade_price: m.lastTradePrice,
          volume_24h: m.volume24h,
          liquidity: m.liquidity,
          close_time: m.closeTime,
          status: m.status,
          uma_status: m.umaStatus,
          group_item_title: m.groupItemTitle,
          neg_risk: m.negRisk,
          resolved_outcome_index: m.resolvedOutcomeIndex,
          slug: m.slug,
          event_slug: m.eventSlug,
          category: m.category,
          raw_json: sql.json((m.raw ?? null) as postgres.JSONValue),
        })),
      )} on conflict (id) do update set
        token_ids = excluded.token_ids, question = excluded.question, description = excluded.description,
        resolution_rules = excluded.resolution_rules, outcomes = excluded.outcomes, outcome_prices = excluded.outcome_prices,
        yes_price = excluded.yes_price, best_bid = excluded.best_bid, best_ask = excluded.best_ask, spread = excluded.spread,
        last_trade_price = excluded.last_trade_price, volume_24h = excluded.volume_24h, liquidity = excluded.liquidity,
        close_time = excluded.close_time, status = excluded.status, uma_status = excluded.uma_status,
        group_item_title = excluded.group_item_title, neg_risk = excluded.neg_risk,
        resolved_outcome_index = excluded.resolved_outcome_index, slug = excluded.slug, event_slug = excluded.event_slug,
        category = excluded.category, raw_json = excluded.raw_json, updated_at = now()`;
    }
  }

  async listEvents(filter: { status?: EventRecord["status"] } = {}) {
    const sql = this.sql;
    const rows = await sql<Row[]>`select * from events ${filter.status ? sql`where status = ${filter.status}` : sql``}`;
    return rows.map(toEvent);
  }

  async listMarkets(filter: { status?: MarketRecord["status"][]; eventId?: string; ids?: string[] } = {}) {
    const sql = this.sql;
    const rows = await sql<Row[]>`select * from markets where true
      ${filter.status ? sql`and status in ${sql(filter.status)}` : sql``}
      ${filter.eventId ? sql`and event_id = ${filter.eventId}` : sql``}
      ${filter.ids ? sql`and id in ${sql(filter.ids.length ? filter.ids : ["__none__"])}` : sql``}
      order by volume_24h desc`;
    return rows.map(toMarket);
  }

  async getMarket(id: string) {
    const rows = await this.sql<Row[]>`select * from markets where id = ${id}`;
    return rows[0] ? toMarket(rows[0]) : null;
  }

  async insertPriceSnapshots(rows: PriceSnapshot[]) {
    if (!rows.length) return;
    const sql = this.sql;
    for (const chunk of chunks(rows, 1000)) {
      await sql`insert into price_snapshots ${sql(
        chunk.map((p) => ({ market_id: p.marketId, ts: p.ts, mid: p.mid, bid: p.bid, ask: p.ask, volume: p.volume })),
      )} on conflict do nothing`;
    }
  }
  async priceHistory(marketId: string, sinceIso?: string) {
    const sql = this.sql;
    const rows = await sql<Row[]>`select * from price_snapshots where market_id = ${marketId}
      ${sinceIso ? sql`and ts >= ${sinceIso}` : sql``} order by ts asc limit 5000`;
    return rows.map(toPrice);
  }
  async priceSnapshotsBetween(fromIso: string, toIso: string) {
    const rows = await this.sql<Row[]>`select * from price_snapshots where ts between ${fromIso} and ${toIso} order by ts asc`;
    return rows.map(toPrice);
  }

  async insertBookSnapshots(rows: BookSnapshot[]) {
    if (!rows.length) return;
    const sql = this.sql;
    await sql`insert into book_snapshots ${sql(
      rows.map((b) => ({
        market_id: b.marketId,
        ts: b.ts,
        bids: sql.json(b.bids as unknown as postgres.JSONValue),
        asks: sql.json(b.asks as unknown as postgres.JSONValue),
        depth_1pct: b.depth1pct,
        depth_5pct: b.depth5pct,
      })),
    )} on conflict do nothing`;
  }
  async latestBook(marketId: string) {
    const rows = await this.sql<Row[]>`select * from book_snapshots where market_id = ${marketId} order by ts desc limit 1`;
    const r = rows[0];
    if (!r) return null;
    return {
      marketId: String(r.market_id),
      ts: iso(r.ts),
      bids: r.bids as BookSnapshot["bids"],
      asks: r.asks as BookSnapshot["asks"],
      depth1pct: Number(r.depth_1pct),
      depth5pct: Number(r.depth_5pct),
    };
  }

  async latestBooks(marketIds: string[]) {
    const out = new Map<string, BookSnapshot>();
    if (!marketIds.length) return out;
    const rows = await this.sql<Row[]>`select distinct on (market_id) * from book_snapshots
      where market_id in ${this.sql(marketIds)} and ts > now() - interval '1 day' order by market_id, ts desc`;
    for (const r of rows)
      out.set(String(r.market_id), {
        marketId: String(r.market_id),
        ts: iso(r.ts),
        bids: r.bids as BookSnapshot["bids"],
        asks: r.asks as BookSnapshot["asks"],
        depth1pct: Number(r.depth_1pct),
        depth5pct: Number(r.depth_5pct),
      });
    return out;
  }

  async insertTrades(rows: TradeRecord[]) {
    if (!rows.length) return 0;
    const sql = this.sql;
    let n = 0;
    for (const chunk of chunks(rows, 1000)) {
      const res = await sql`insert into trades ${sql(
        chunk.map((t) => ({
          market_id: t.marketId,
          ts: t.ts,
          side: t.side,
          outcome_index: t.outcomeIndex,
          size: t.size,
          price: t.price,
          wallet_hash: t.walletHash,
          tx_hash: t.txHash,
        })),
      )} on conflict do nothing`;
      n += res.count;
    }
    return n;
  }
  async trades(marketId: string, sinceIso?: string) {
    const sql = this.sql;
    const rows = await sql<Row[]>`select * from trades where market_id = ${marketId}
      ${sinceIso ? sql`and ts >= ${sinceIso}` : sql``} order by ts asc limit 10000`;
    return rows.map(toTrade);
  }
  async recentTrades(sinceIso: string) {
    const rows = await this.sql<Row[]>`select * from trades where ts >= ${sinceIso} order by ts asc limit 100000`;
    return rows.map(toTrade);
  }

  async upsertWalletStats(rows: WalletStats[]) {
    if (!rows.length) return;
    const sql = this.sql;
    await sql`insert into wallet_stats ${sql(
      rows.map((w) => ({
        wallet: w.wallet,
        realized_pnl: w.realizedPnl,
        win_rate: w.winRate,
        markets_traded: w.marketsTraded,
        first_seen: w.firstSeen,
        notes: w.notes,
      })),
    )} on conflict (wallet) do update set realized_pnl = excluded.realized_pnl, win_rate = excluded.win_rate,
      markets_traded = excluded.markets_traded, notes = excluded.notes`;
  }
  async walletStats(wallets: string[]) {
    if (!wallets.length) return [];
    const rows = await this.sql<Row[]>`select * from wallet_stats where wallet in ${this.sql(wallets)}`;
    return rows.map((r) => ({
      wallet: String(r.wallet),
      realizedPnl: Number(r.realized_pnl),
      winRate: Number(r.win_rate),
      marketsTraded: Number(r.markets_traded),
      firstSeen: iso(r.first_seen),
      notes: (r.notes as string | null) ?? null,
    }));
  }

  async upsertNewsItems(rows: NewsItem[]) {
    if (!rows.length) return 0;
    const sql = this.sql;
    let n = 0;
    for (const r of rows) {
      const res = await sql`insert into news_items (id, source, url, title, published_at, summary, embedding, entities, reliability)
        values (${r.id}, ${r.source}, ${r.url}, ${r.title}, ${r.publishedAt}, ${r.summary},
          ${r.embedding.length ? `[${r.embedding.join(",")}]` : null}::vector, ${sql.json(r.entities)}, ${r.reliability})
        on conflict do nothing`;
      n += res.count;
    }
    return n;
  }
  async newsSince(sinceIso: string) {
    const rows = await this.sql<Row[]>`select *, embedding::text as emb from news_items where published_at >= ${sinceIso} order by published_at desc limit 2000`;
    return rows.map(toNews);
  }
  async newsByIds(ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.sql<Row[]>`select *, embedding::text as emb from news_items where id in ${this.sql(ids)}`;
    return rows.map(toNews);
  }
  async newsUrlExists(url: string) {
    const rows = await this.sql`select 1 from news_items where url = ${url} limit 1`;
    return rows.length > 0;
  }

  async insertSignal(s: Signal) {
    const sql = this.sql;
    await sql`insert into signals ${sql({
      id: s.id,
      market_id: s.marketId,
      event_id: s.eventId,
      type: s.type,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      market_prob: s.marketProb,
      model_prob: s.modelProb,
      gap: s.gap,
      direction: s.direction,
      confidence: s.confidence,
      rationale: s.rationale,
      evidence: sql.json(s.evidence as unknown as postgres.JSONValue),
      dedupe_key: s.dedupeKey,
      meta: sql.json((s.meta ?? {}) as postgres.JSONValue),
      status: s.status,
      outcome: s.outcome,
      brier: s.brier,
      market_brier: s.marketBrier,
      realized_gap: s.realizedGap,
      expired_at: s.expiredAt,
    })}`;
  }
  async updateSignal(id: string, patch: Partial<Signal>) {
    const sql = this.sql;
    const map: Record<string, unknown> = {};
    const cols: Record<string, string> = {
      status: "status",
      outcome: "outcome",
      brier: "brier",
      marketBrier: "market_brier",
      realizedGap: "realized_gap",
      expiredAt: "expired_at",
      marketProb: "market_prob",
      modelProb: "model_prob",
      gap: "gap",
      confidence: "confidence",
      rationale: "rationale",
      updatedAt: "updated_at",
    };
    for (const [k, v] of Object.entries(patch)) {
      const c = cols[k];
      if (c) map[c] = v;
    }
    if (patch.evidence) map.evidence = sql.json(patch.evidence as unknown as postgres.JSONValue);
    if (patch.meta) map.meta = sql.json(patch.meta as postgres.JSONValue);
    if (!Object.keys(map).length) return;
    await sql`update signals set ${sql(map)} where id = ${id}`;
  }
  async listSignals(f: SignalFilter = {}) {
    const sql = this.sql;
    const rows = await sql<Row[]>`select * from signals where true
      ${f.types ? sql`and type in ${sql(f.types)}` : sql``}
      ${f.statuses ? sql`and status in ${sql(f.statuses)}` : sql``}
      ${f.marketId ? sql`and market_id = ${f.marketId}` : sql``}
      ${f.eventId ? sql`and event_id = ${f.eventId}` : sql``}
      ${f.createdBefore ? sql`and created_at <= ${f.createdBefore}` : sql``}
      ${f.createdAfter ? sql`and created_at >= ${f.createdAfter}` : sql``}
      ${f.minAbsGap !== undefined ? sql`and abs(coalesce(gap,0)) >= ${f.minAbsGap}` : sql``}
      ${f.minConfidence !== undefined ? sql`and confidence >= ${f.minConfidence}` : sql``}
      order by created_at desc limit ${f.limit ?? 10000}`;
    return rows.map(toSignal);
  }
  async getSignal(id: string) {
    const rows = await this.sql<Row[]>`select * from signals where id = ${id}`;
    return rows[0] ? toSignal(rows[0]) : null;
  }

  async listUsers(): Promise<UserRecord[]> {
    const rows = await this.sql<Row[]>`select * from users`;
    return rows.map(toUser);
  }
  async getUser(id: string) {
    const rows = await this.sql<Row[]>`select * from users where id = ${id}`;
    return rows[0] ? toUser(rows[0]) : null;
  }
  async upsertUser(u: UserRecord) {
    await this.sql`insert into users (id, email, plan, timezone) values (${u.id}, ${u.email}, ${u.plan}, ${u.timezone})
      on conflict (id) do nothing`;
  }
  async updateUserPrefs(id: string, p: Partial<UserRecord>) {
    const map: Record<string, unknown> = {};
    if (p.timezone !== undefined) map.timezone = p.timezone;
    if (p.quietStart !== undefined) map.quiet_start = p.quietStart;
    if (p.quietEnd !== undefined) map.quiet_end = p.quietEnd;
    if (p.channels !== undefined) map.channels = this.sql.json(p.channels as postgres.JSONValue);
    if (p.alertTypes !== undefined) map.alert_types = p.alertTypes;
    if (p.minGap !== undefined) map.min_gap = p.minGap;
    if (p.minConfidence !== undefined) map.min_confidence = p.minConfidence;
    if (p.watchlistOnly !== undefined) map.watchlist_only = p.watchlistOnly;
    if (!Object.keys(map).length) return;
    await this.sql`update users set ${this.sql(map)} where id = ${id}`;
  }
  async setUserPlan(id: string, plan: UserRecord["plan"], stripeCustomerId?: string | null) {
    if (stripeCustomerId !== undefined) await this.sql`update users set plan = ${plan}, stripe_customer_id = ${stripeCustomerId} where id = ${id}`;
    else await this.sql`update users set plan = ${plan} where id = ${id}`;
  }
  async findUserByStripeCustomer(customerId: string) {
    const rows = await this.sql<Row[]>`select * from users where stripe_customer_id = ${customerId}`;
    return rows[0] ? toUser(rows[0]) : null;
  }
  async setApiKeyHash(id: string, hash: string) {
    await this.sql`update users set api_key_hash = ${hash} where id = ${id}`;
  }
  async findUserByApiKeyHash(hash: string) {
    const rows = await this.sql<Row[]>`select * from users where api_key_hash = ${hash}`;
    return rows[0] ? toUser(rows[0]) : null;
  }
  async addWatch(userId: string, marketId: string) {
    await this.sql`insert into watchlists (user_id, market_id) values (${userId}, ${marketId}) on conflict do nothing`;
  }
  async removeWatch(userId: string, marketId: string) {
    await this.sql`delete from watchlists where user_id = ${userId} and market_id = ${marketId}`;
  }
  async alertsFor(userId: string, limit = 100) {
    const rows = await this.sql<Row[]>`select * from alerts_sent where user_id = ${userId} order by sent_at desc limit ${limit}`;
    return rows.map((r) => ({
      userId: String(r.user_id),
      signalId: String(r.signal_id),
      channel: r.channel as AlertChannel,
      sentAt: iso(r.sent_at),
      status: r.status as AlertSentRecord["status"],
      error: (r.error as string | null) ?? null,
    }));
  }
  async watchlist(userId: string) {
    const rows = await this.sql<Row[]>`select market_id from watchlists where user_id = ${userId}`;
    return rows.map((r) => String(r.market_id));
  }
  async alertAlreadySent(userId: string, signalId: string, channel: AlertChannel) {
    const rows = await this.sql`select 1 from alerts_sent where user_id = ${userId} and signal_id = ${signalId}
      and channel = ${channel} and status = 'sent' limit 1`;
    return rows.length > 0;
  }
  async recordAlert(a: AlertSentRecord) {
    await this.sql`insert into alerts_sent (user_id, signal_id, channel, sent_at, status, error)
      values (${a.userId}, ${a.signalId}, ${a.channel}, ${a.sentAt}, ${a.status}, ${a.error}) on conflict do nothing`;
  }
  async alertsSentSince(userId: string, sinceIso: string) {
    const rows = await this.sql<Row[]>`select count(*)::int as n from alerts_sent where user_id = ${userId}
      and status = 'sent' and sent_at >= ${sinceIso}`;
    return Number(rows[0]?.n ?? 0);
  }

  async recordJobRun(r: JobRun) {
    await this.sql`insert into job_runs (job, started_at, finished_at, ok, counts, error)
      values (${r.job}, ${r.startedAt}, ${r.finishedAt}, ${r.ok}, ${this.sql.json(r.counts)}, ${r.error})`;
  }
  async lastJobRuns() {
    const rows = await this.sql<Row[]>`select distinct on (job) * from job_runs order by job, finished_at desc`;
    return rows.map((r) => ({
      job: String(r.job),
      startedAt: iso(r.started_at),
      finishedAt: iso(r.finished_at),
      ok: Boolean(r.ok),
      counts: (r.counts as Record<string, number>) ?? {},
      error: (r.error as string | null) ?? null,
    }));
  }
  async pushDeadLetter(d: DeadLetter) {
    await this.sql`insert into dead_letters (id, job, payload, error, attempts, created_at)
      values (${d.id}, ${d.job}, ${this.sql.json((d.payload ?? null) as postgres.JSONValue)}, ${d.error}, ${d.attempts}, ${d.createdAt})
      on conflict (id) do update set attempts = dead_letters.attempts + 1, error = excluded.error`;
  }
  async listDeadLetters(limit = 50) {
    const rows = await this.sql<Row[]>`select * from dead_letters order by created_at desc limit ${limit}`;
    return rows.map((r) => ({
      id: String(r.id),
      job: String(r.job),
      payload: r.payload,
      error: String(r.error),
      attempts: Number(r.attempts),
      createdAt: iso(r.created_at),
    }));
  }

  async getSetting<T>(key: string) {
    const rows = await this.sql<Row[]>`select value from settings where key = ${key}`;
    return rows[0] ? (rows[0].value as T) : null;
  }
  async setSetting(key: string, value: unknown) {
    await this.sql`insert into settings (key, value) values (${key}, ${this.sql.json(value as postgres.JSONValue)})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;
  }

  async counts() {
    const tables = ["events", "markets", "price_snapshots", "book_snapshots", "trades", "wallet_stats", "news_items", "signals"];
    const out: Record<string, number> = {};
    for (const t of tables) {
      const rows = await this.sql<Row[]>`select count(*)::int as n from ${this.sql(t)}`;
      out[t] = Number(rows[0]?.n ?? 0);
    }
    return out;
  }
  async freshness() {
    const [r] = await this.sql<Row[]>`select
      (select max(updated_at) from markets) as markets,
      (select max(ts) from price_snapshots) as prices,
      (select max(ts) from book_snapshots) as books,
      (select max(ts) from trades) as trades,
      (select max(published_at) from news_items) as news,
      (select max(created_at) from signals) as signals`;
    const t = (v: unknown) => (v ? iso(v) : null);
    return { markets: t(r?.markets), prices: t(r?.prices), books: t(r?.books), trades: t(r?.trades), news: t(r?.news), signals: t(r?.signals) };
  }
  async close() {
    await this.sql.end({ timeout: 5 });
  }
}

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function toEvent(r: Row): EventRecord {
  return {
    id: String(r.id),
    polymarketEventId: String(r.polymarket_event_id),
    title: String(r.title),
    slug: String(r.slug),
    category: (r.category as string | null) ?? null,
    negRisk: Boolean(r.neg_risk),
    endDate: isoOrNull(r.end_date),
    status: r.status as EventRecord["status"],
  };
}

function toMarket(r: Row): MarketRecord {
  return {
    id: String(r.id),
    eventId: String(r.event_id),
    conditionId: String(r.condition_id),
    tokenIds: (r.token_ids as string[]) ?? [],
    question: String(r.question),
    description: String(r.description ?? ""),
    resolutionRules: String(r.resolution_rules ?? ""),
    outcomes: (r.outcomes as string[]) ?? [],
    outcomePrices: ((r.outcome_prices as number[]) ?? []).map(Number),
    yesPrice: numOrNull(r.yes_price),
    bestBid: numOrNull(r.best_bid),
    bestAsk: numOrNull(r.best_ask),
    spread: numOrNull(r.spread),
    lastTradePrice: numOrNull(r.last_trade_price),
    volume24h: Number(r.volume_24h ?? 0),
    liquidity: Number(r.liquidity ?? 0),
    closeTime: isoOrNull(r.close_time),
    status: r.status as MarketRecord["status"],
    umaStatus: (r.uma_status as string | null) ?? null,
    groupItemTitle: (r.group_item_title as string | null) ?? null,
    negRisk: Boolean(r.neg_risk),
    resolvedOutcomeIndex: numOrNull(r.resolved_outcome_index),
    slug: String(r.slug),
    eventSlug: (r.event_slug as string | null) ?? null,
    category: (r.category as string | null) ?? null,
    updatedAt: iso(r.updated_at),
  };
}

function toPrice(r: Row): PriceSnapshot {
  return {
    marketId: String(r.market_id),
    ts: iso(r.ts),
    mid: numOrNull(r.mid),
    bid: numOrNull(r.bid),
    ask: numOrNull(r.ask),
    volume: numOrNull(r.volume),
  };
}

function toTrade(r: Row): TradeRecord {
  return {
    marketId: String(r.market_id),
    ts: iso(r.ts),
    side: r.side as TradeRecord["side"],
    outcomeIndex: Number(r.outcome_index),
    size: Number(r.size),
    price: Number(r.price),
    walletHash: String(r.wallet_hash),
    txHash: String(r.tx_hash),
  };
}

function toNews(r: Row): NewsItem {
  const emb = typeof r.emb === "string" && r.emb.startsWith("[") ? (JSON.parse(r.emb) as number[]) : [];
  return {
    id: String(r.id),
    source: String(r.source),
    url: String(r.url),
    title: String(r.title),
    publishedAt: iso(r.published_at),
    summary: String(r.summary ?? ""),
    embedding: emb,
    entities: (r.entities as string[]) ?? [],
    reliability: Number(r.reliability),
  };
}

function toSignal(r: Row): Signal {
  return {
    id: String(r.id),
    type: r.type as Signal["type"],
    marketId: String(r.market_id),
    eventId: String(r.event_id),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    marketProb: numOrNull(r.market_prob),
    modelProb: numOrNull(r.model_prob),
    gap: numOrNull(r.gap),
    direction: (r.direction as Signal["direction"]) ?? "none",
    confidence: Number(r.confidence),
    rationale: String(r.rationale),
    evidence: (r.evidence as Signal["evidence"]) ?? [],
    dedupeKey: String(r.dedupe_key),
    meta: (r.meta as Record<string, unknown>) ?? {},
    status: r.status as Signal["status"],
    outcome: numOrNull(r.outcome),
    brier: numOrNull(r.brier),
    marketBrier: numOrNull(r.market_brier),
    realizedGap: numOrNull(r.realized_gap),
    expiredAt: isoOrNull(r.expired_at),
  };
}

function toUser(r: Row): UserRecord {
  return {
    id: String(r.id),
    email: String(r.email),
    plan: r.plan as UserRecord["plan"],
    timezone: String(r.timezone ?? "UTC"),
    quietStart: numOrNull(r.quiet_start),
    quietEnd: numOrNull(r.quiet_end),
    channels: (r.channels as UserRecord["channels"]) ?? {},
    alertTypes: ((r.alert_types as string[]) ?? []) as SignalType[],
    minGap: Number(r.min_gap),
    minConfidence: Number(r.min_confidence),
    watchlistOnly: Boolean(r.watchlist_only),
    stripeCustomerId: (r.stripe_customer_id as string | null) ?? null,
    apiKeyHash: (r.api_key_hash as string | null) ?? null,
  };
}
