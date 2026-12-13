import type { BookSnapshot, EventRecord, MarketRecord } from "../src/types.js";

export const NOW = new Date("2026-12-13T12:00:00Z");

export function ev(over: Partial<EventRecord> = {}): EventRecord {
  return { id: "e1", polymarketEventId: "e1", title: "Test event", slug: "test-event", category: "Politics", negRisk: false, endDate: "2027-01-01T00:00:00Z", status: "active", ...over };
}

export function mk(over: Partial<MarketRecord> = {}): MarketRecord {
  const id = over.id ?? "m1";
  return {
    id,
    eventId: "e1",
    conditionId: `0xcond${id}`,
    tokenIds: [`${id}-yes`, `${id}-no`],
    question: `Question ${id}?`,
    description: "This market resolves Yes if the thing happens by the end date, 11:59 PM ET, per the official announcement.",
    resolutionRules: "This market resolves Yes if the thing happens by the end date, 11:59 PM ET, per the official announcement.",
    outcomes: ["Yes", "No"],
    outcomePrices: [0.5, 0.5],
    yesPrice: 0.5,
    bestBid: 0.49,
    bestAsk: 0.51,
    spread: 0.02,
    lastTradePrice: 0.5,
    volume24h: 10000,
    liquidity: 10000,
    closeTime: "2027-01-01T00:00:00Z",
    status: "active",
    umaStatus: null,
    groupItemTitle: null,
    negRisk: false,
    resolvedOutcomeIndex: null,
    slug: `slug-${id}`,
    eventSlug: "test-event",
    category: "Politics",
    updatedAt: NOW.toISOString(),
    ...over,
  };
}

export function book(marketId: string, bid: number | null, ask: number | null, opts: { size?: number; ts?: string; depth5?: number } = {}): BookSnapshot {
  const size = opts.size ?? 1000;
  return {
    marketId,
    ts: opts.ts ?? NOW.toISOString(),
    bids: bid === null ? [] : [{ price: bid, size }],
    asks: ask === null ? [] : [{ price: ask, size }],
    depth1pct: 0,
    depth5pct: opts.depth5 ?? 5000,
  };
}
