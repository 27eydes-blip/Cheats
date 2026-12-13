import type {
  AlertChannel,
  BookSnapshot,
  EventRecord,
  MarketRecord,
  NewsItem,
  Plan,
  PriceSnapshot,
  Signal,
  SignalStatus,
  SignalType,
  TradeRecord,
  WalletStats,
} from "../types";

export interface SignalFilter {
  types?: SignalType[];
  statuses?: SignalStatus[];
  marketId?: string;
  eventId?: string;
  createdBefore?: string;
  createdAfter?: string;
  minAbsGap?: number;
  minConfidence?: number;
  limit?: number;
}

export interface UserRecord {
  id: string;
  email: string;
  plan: Plan;
  timezone: string;
  quietStart: number | null; // hour 0-23 local
  quietEnd: number | null;
  channels: Partial<Record<AlertChannel, string>>; // channel -> destination (email, chat id, webhook url, phone)
  alertTypes: SignalType[]; // empty = all
  minGap: number;
  minConfidence: number;
  watchlistOnly: boolean;
  stripeCustomerId: string | null;
  apiKeyHash?: string | null;
}

export interface AlertSentRecord {
  userId: string;
  signalId: string;
  channel: AlertChannel;
  sentAt: string;
  status: "sent" | "failed" | "skipped";
  error: string | null;
}

export interface JobRun {
  job: string;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  counts: Record<string, number>;
  error: string | null;
}

export interface DeadLetter {
  id: string;
  job: string;
  payload: unknown;
  error: string;
  attempts: number;
  createdAt: string;
}

export interface DataFreshness {
  markets: string | null;
  prices: string | null;
  books: string | null;
  trades: string | null;
  news: string | null;
  signals: string | null;
}

/**
 * Storage port. Implemented by PgStore (Supabase Postgres) and MemoryStore
 * (tests + offline demo, persisted to a JSON file).
 */
export interface Store {
  upsertEvents(rows: EventRecord[]): Promise<void>;
  upsertMarkets(rows: MarketRecord[]): Promise<void>;
  listEvents(filter?: { status?: EventRecord["status"] }): Promise<EventRecord[]>;
  listMarkets(filter?: { status?: MarketRecord["status"][]; eventId?: string; ids?: string[] }): Promise<MarketRecord[]>;
  getMarket(id: string): Promise<MarketRecord | null>;

  insertPriceSnapshots(rows: PriceSnapshot[]): Promise<void>;
  priceHistory(marketId: string, sinceIso?: string): Promise<PriceSnapshot[]>;
  /** All snapshots in [from, to], ordered by ts; used by the backtester. */
  priceSnapshotsBetween(fromIso: string, toIso: string): Promise<PriceSnapshot[]>;

  insertBookSnapshots(rows: BookSnapshot[]): Promise<void>;
  latestBook(marketId: string): Promise<BookSnapshot | null>;
  latestBooks(marketIds: string[]): Promise<Map<string, BookSnapshot>>;

  insertTrades(rows: TradeRecord[]): Promise<number>;
  trades(marketId: string, sinceIso?: string): Promise<TradeRecord[]>;
  recentTrades(sinceIso: string): Promise<TradeRecord[]>;

  upsertWalletStats(rows: WalletStats[]): Promise<void>;
  walletStats(wallets: string[]): Promise<WalletStats[]>;

  upsertNewsItems(rows: NewsItem[]): Promise<number>;
  newsSince(sinceIso: string): Promise<NewsItem[]>;
  newsByIds(ids: string[]): Promise<NewsItem[]>;
  newsUrlExists(url: string): Promise<boolean>;

  insertSignal(s: Signal): Promise<void>;
  updateSignal(id: string, patch: Partial<Signal>): Promise<void>;
  listSignals(filter?: SignalFilter): Promise<Signal[]>;
  getSignal(id: string): Promise<Signal | null>;

  listUsers(): Promise<UserRecord[]>;
  getUser(id: string): Promise<UserRecord | null>;
  upsertUser(u: UserRecord): Promise<void>;
  /** Only the user-editable preference fields; never plan or billing ids. */
  updateUserPrefs(id: string, prefs: Partial<Pick<UserRecord, "timezone" | "quietStart" | "quietEnd" | "channels" | "alertTypes" | "minGap" | "minConfidence" | "watchlistOnly">>): Promise<void>;
  setUserPlan(id: string, plan: UserRecord["plan"], stripeCustomerId?: string | null): Promise<void>;
  findUserByStripeCustomer(customerId: string): Promise<UserRecord | null>;
  setApiKeyHash(id: string, hash: string): Promise<void>;
  findUserByApiKeyHash(hash: string): Promise<UserRecord | null>;
  addWatch(userId: string, marketId: string): Promise<void>;
  removeWatch(userId: string, marketId: string): Promise<void>;
  alertsFor(userId: string, limit?: number): Promise<AlertSentRecord[]>;
  watchlist(userId: string): Promise<string[]>;
  alertAlreadySent(userId: string, signalId: string, channel: AlertChannel): Promise<boolean>;
  recordAlert(a: AlertSentRecord): Promise<void>;
  alertsSentSince(userId: string, sinceIso: string): Promise<number>;

  recordJobRun(r: JobRun): Promise<void>;
  lastJobRuns(): Promise<JobRun[]>;
  pushDeadLetter(d: DeadLetter): Promise<void>;
  listDeadLetters(limit?: number): Promise<DeadLetter[]>;

  getSetting<T>(key: string): Promise<T | null>;
  setSetting(key: string, value: unknown): Promise<void>;

  counts(): Promise<Record<string, number>>;
  /** Newest timestamp per data kind (null if none) for /status and health checks. */
  freshness(): Promise<DataFreshness>;
  close(): Promise<void>;
}
