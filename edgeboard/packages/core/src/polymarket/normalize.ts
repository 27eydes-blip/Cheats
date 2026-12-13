import { createHash } from "node:crypto";
import type {
  BookLevel,
  BookSnapshot,
  EventRecord,
  MarketRecord,
  MarketStatus,
  OrderBook,
  TradeRecord,
} from "../types.js";
import type { ClobBook, DataTrade, GammaEvent, GammaMarket } from "./schemas.js";

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Normalize a price that might be expressed in cents (0..100) or 0..1. */
export function normalizePrice(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  if (v > 1 && v <= 100) return clamp01(v / 100);
  if (v < 0 || v > 100) return null;
  return clamp01(v);
}

export function eventStatus(e: GammaEvent): EventRecord["status"] {
  if (e.archived) return "archived";
  if (e.closed) return "closed";
  return "active";
}

export function normalizeEvent(e: GammaEvent): EventRecord {
  const tagLabel = e.tags?.find((t) => t.label)?.label ?? null;
  return {
    id: e.id,
    polymarketEventId: e.id,
    title: e.title,
    slug: e.slug,
    category: e.category ?? tagLabel,
    negRisk: Boolean(e.negRisk || e.enableNegRisk),
    endDate: e.endDate ?? null,
    status: eventStatus(e),
  };
}

/**
 * Infer the winning outcome of a closed market from its final outcome prices.
 * Polymarket settles closed markets at exactly 1/0; we only accept prices
 * that are unambiguous (>= 0.99 and the rest <= 0.01) to avoid treating a
 * merely-closed (not yet resolved) market as resolved.
 */
export function inferResolvedOutcome(m: GammaMarket): number | null {
  if (!m.closed) return null;
  const prices = (m.outcomePrices ?? []).map(Number);
  if (prices.length < 2 || prices.some((p) => !Number.isFinite(p))) return null;
  const winners = prices.map((p, i) => [p, i] as const).filter(([p]) => p >= 0.99);
  const losers = prices.filter((p) => p <= 0.01);
  if (winners.length === 1 && losers.length === prices.length - 1) return winners[0]![1];
  return null;
}

export function normalizeMarket(
  m: GammaMarket,
  ev: Pick<EventRecord, "id" | "slug" | "category">,
  nowIso: string,
): MarketRecord {
  const outcomePrices = (m.outcomePrices ?? []).map((p) => normalizePrice(Number(p)) ?? 0);
  const resolvedOutcomeIndex = inferResolvedOutcome(m);
  const status: MarketStatus = resolvedOutcomeIndex !== null ? "resolved" : m.closed ? "closed" : "active";
  const bestBid = normalizePrice(m.bestBid ?? null);
  const bestAsk = normalizePrice(m.bestAsk ?? null);
  const spread =
    bestBid !== null && bestAsk !== null ? round6(bestAsk - bestBid) : normalizePrice(m.spread ?? null);
  const description = m.description ?? "";
  const statuses = m.umaResolutionStatuses ?? [];
  return {
    id: m.id,
    eventId: ev.id,
    conditionId: m.conditionId,
    tokenIds: m.clobTokenIds ?? [],
    question: m.question,
    description,
    resolutionRules: [description, m.resolutionSource ? `Resolution source: ${m.resolutionSource}` : ""]
      .filter(Boolean)
      .join("\n\n"),
    outcomes: m.outcomes ?? [],
    outcomePrices,
    yesPrice: outcomePrices[0] ?? null,
    bestBid,
    bestAsk,
    spread,
    lastTradePrice: normalizePrice(m.lastTradePrice ?? null),
    volume24h: m.volume24hr ?? 0,
    liquidity: m.liquidityNum ?? m.liquidity ?? 0,
    closeTime: m.endDate ?? m.endDateIso ?? null,
    status,
    umaStatus: m.umaResolutionStatus ?? statuses[statuses.length - 1] ?? null,
    groupItemTitle: m.groupItemTitle || null,
    negRisk: Boolean(m.negRisk),
    resolvedOutcomeIndex,
    slug: m.slug ?? m.id,
    eventSlug: ev.slug,
    category: ev.category,
    updatedAt: nowIso,
    raw: m,
  };
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

function levels(raw: ClobBook["bids"]): BookLevel[] {
  return (raw ?? [])
    .map((l) => ({ price: normalizePrice(l.price) ?? Number.NaN, size: l.size ?? 0 }))
    .filter((l) => Number.isFinite(l.price) && l.size > 0);
}

/**
 * The CLOB does not promise an ordering we want to rely on, so we sort:
 * bids best (highest) first, asks best (lowest) first.
 */
export function normalizeBook(b: ClobBook, marketId: string, nowIso: string): OrderBook {
  const tsNum = Number(b.timestamp);
  const ts = Number.isFinite(tsNum) && tsNum > 0 ? new Date(tsNum > 1e12 ? tsNum : tsNum * 1000).toISOString() : nowIso;
  return {
    tokenId: b.asset_id,
    marketId,
    ts,
    bids: levels(b.bids).sort((a, c) => c.price - a.price),
    asks: levels(b.asks).sort((a, c) => a.price - c.price),
    tickSize: b.tick_size ?? null,
    minOrderSize: b.min_order_size ?? null,
  };
}

export function bookMid(book: Pick<OrderBook, "bids" | "asks">): number | null {
  const bid = book.bids[0]?.price;
  const ask = book.asks[0]?.price;
  if (bid === undefined || ask === undefined) return null;
  return (bid + ask) / 2;
}

/** USDC notional resting within `band` (absolute price distance) of the mid, both sides. */
export function depthWithin(book: Pick<OrderBook, "bids" | "asks">, band: number): number {
  const mid = bookMid(book);
  if (mid === null) return 0;
  let total = 0;
  for (const l of book.bids) if (mid - l.price <= band + 1e-9) total += l.price * l.size;
  for (const l of book.asks) if (l.price - mid <= band + 1e-9) total += l.price * l.size;
  return Math.round(total * 100) / 100;
}

export function toBookSnapshot(book: OrderBook): BookSnapshot {
  return {
    marketId: book.marketId,
    ts: book.ts,
    bids: book.bids.slice(0, 50),
    asks: book.asks.slice(0, 50),
    depth1pct: depthWithin(book, 0.01),
    depth5pct: depthWithin(book, 0.05),
  };
}

/**
 * Wallet addresses are public, but we still store a salted hash so that a
 * database dump is not a ready-made list of addresses. The salt lives in env.
 */
export function hashWallet(address: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${address.toLowerCase()}`).digest("hex").slice(0, 32);
}

export function normalizeTrade(
  t: DataTrade,
  market: Pick<MarketRecord, "id" | "tokenIds">,
  salt: string,
): TradeRecord | null {
  if (t.size === null || t.price === null || t.timestamp === null) return null;
  const side = t.side === "BUY" || t.side === "SELL" ? t.side : null;
  if (!side) return null;
  let outcomeIndex = t.outcomeIndex ?? -1;
  if (outcomeIndex < 0 && t.asset) outcomeIndex = market.tokenIds.indexOf(t.asset);
  if (outcomeIndex < 0) return null;
  const tsNum = t.timestamp > 1e12 ? t.timestamp : t.timestamp * 1000;
  return {
    marketId: market.id,
    ts: new Date(tsNum).toISOString(),
    side,
    outcomeIndex,
    size: t.size,
    price: normalizePrice(t.price) ?? 0,
    walletHash: hashWallet(t.proxyWallet, salt),
    txHash: t.transactionHash ?? "",
  };
}

/** Convert a trade into its effect on the YES price: +1 bullish YES, -1 bearish. */
export function yesDirection(t: Pick<TradeRecord, "side" | "outcomeIndex">): 1 | -1 {
  const sideSign = t.side === "BUY" ? 1 : -1;
  const outcomeSign = t.outcomeIndex === 0 ? 1 : -1;
  return (sideSign * outcomeSign) as 1 | -1;
}

export const polymarketEventUrl = (eventSlug: string | null, marketSlug?: string | null): string =>
  eventSlug
    ? `https://polymarket.com/event/${eventSlug}${marketSlug && marketSlug !== eventSlug ? `/${marketSlug}` : ""}`
    : "https://polymarket.com";
