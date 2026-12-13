/**
 * Domain types shared by the worker and the web app.
 * All probabilities/prices are normalized to the 0..1 range.
 */

export type EventStatus = "active" | "closed" | "archived";
export type MarketStatus = "active" | "closed" | "resolved";

export interface EventRecord {
  id: string;
  polymarketEventId: string;
  title: string;
  slug: string;
  category: string | null;
  negRisk: boolean;
  endDate: string | null;
  status: EventStatus;
}

export interface MarketRecord {
  id: string;
  eventId: string;
  conditionId: string;
  /** CLOB token ids, index-aligned with `outcomes`. tokenIds[0] is the YES token for binary markets. */
  tokenIds: string[];
  question: string;
  description: string;
  resolutionRules: string;
  outcomes: string[];
  outcomePrices: number[];
  /** Display price of the first outcome (YES). Not necessarily tradable; see bestBid/bestAsk. */
  yesPrice: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  lastTradePrice: number | null;
  volume24h: number;
  liquidity: number;
  closeTime: string | null;
  status: MarketStatus;
  umaStatus: string | null;
  /** Short label inside a multi-outcome event (e.g. a candidate name). */
  groupItemTitle: string | null;
  negRisk: boolean;
  /** Index of the winning outcome once resolved; null otherwise. */
  resolvedOutcomeIndex: number | null;
  slug: string;
  eventSlug: string | null;
  category: string | null;
  updatedAt: string;
  raw?: unknown;
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface OrderBook {
  tokenId: string;
  marketId: string;
  ts: string;
  /** Sorted best (highest) first. */
  bids: BookLevel[];
  /** Sorted best (lowest) first. */
  asks: BookLevel[];
  tickSize: number | null;
  minOrderSize: number | null;
}

export interface BookSnapshot {
  marketId: string;
  ts: string;
  bids: BookLevel[];
  asks: BookLevel[];
  /** USDC notional resting within 1% / 5% (absolute price) of mid, both sides combined. */
  depth1pct: number;
  depth5pct: number;
}

export interface PriceSnapshot {
  marketId: string;
  ts: string;
  mid: number | null;
  bid: number | null;
  ask: number | null;
  volume: number | null;
}

export type TradeSide = "BUY" | "SELL";

export interface TradeRecord {
  marketId: string;
  ts: string;
  side: TradeSide;
  /** Outcome index of the token traded (0 = YES for binary markets). */
  outcomeIndex: number;
  size: number;
  price: number;
  /** Salted hash of the public proxy wallet address. Never a name. */
  walletHash: string;
  txHash: string;
}

export interface WalletStats {
  wallet: string;
  realizedPnl: number;
  winRate: number;
  marketsTraded: number;
  firstSeen: string;
  notes: string | null;
}

export interface NewsItem {
  id: string;
  source: string;
  url: string;
  title: string;
  publishedAt: string;
  summary: string;
  embedding: number[];
  entities: string[];
  reliability: number;
}

export const SIGNAL_TYPES = [
  "NEG_RISK_SUM",
  "LOGICAL_INCONSISTENCY",
  "NEWS_LAG",
  "FLOW_ANOMALY",
  "BOOK_FRAGILITY",
  "RESOLUTION_RISK",
  "LONGSHOT_BIAS_NEAR_EXPIRY",
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export type SignalStatus = "open" | "expired" | "resolved" | "suppressed";

export type EvidenceKind =
  | "market_data"
  | "order_book"
  | "news"
  | "rule_text"
  | "wallet_behavior"
  | "historical"
  | "llm_estimate";

export interface Evidence {
  kind: EvidenceKind;
  label: string;
  /** A link a human can open to verify this in under 30 seconds. */
  url: string;
  value?: string | number;
  /** Reference into our own store (news_item id, market id, etc.). */
  ref?: string;
}

/** Which way the signal says the YES price differs from our estimate. */
export type Direction = "up" | "down" | "none";

export interface SignalDraft {
  type: SignalType;
  marketId: string;
  eventId: string;
  /** Market probability the signal is measured against (executable side where possible). */
  marketProb: number | null;
  /** Our estimate; null for warning-only signal types. */
  modelProb: number | null;
  /** Signed gap model - market in probability points, or a structural gap; null for warnings. */
  gap: number | null;
  direction: Direction;
  /** 0..1 */
  confidence: number;
  rationale: string;
  evidence: Evidence[];
  /** Stable key used for dedupe/cooldown. */
  dedupeKey: string;
  meta?: Record<string, unknown>;
}

export interface Signal extends SignalDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: SignalStatus;
  /** 1 if the market's YES outcome happened, 0 if not, null if unresolved. */
  outcome: number | null;
  brier: number | null;
  /** Brier score the market price itself would have earned (for honest comparison). */
  marketBrier: number | null;
  realizedGap: number | null;
  expiredAt: string | null;
}

export type Plan = "free" | "pro" | "elite";
export type AlertChannel = "email" | "telegram" | "discord" | "sms";
