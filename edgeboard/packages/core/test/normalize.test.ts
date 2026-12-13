import { describe, expect, it } from "vitest";
import { ClobBookSchema, DataTradeSchema, GammaEventSchema, GammaMarketSchema, stripProfileFields } from "../src/polymarket/schemas.js";
import {
  bookMid,
  depthWithin,
  hashWallet,
  inferResolvedOutcome,
  normalizeBook,
  normalizeEvent,
  normalizeMarket,
  normalizePrice,
  normalizeTrade,
  yesDirection,
} from "../src/polymarket/normalize.js";

const rawMarket = {
  id: 123,
  question: "Will X happen?",
  conditionId: "0xabc",
  outcomes: '["Yes","No"]',
  outcomePrices: '["0.62","0.38"]',
  clobTokenIds: '["111","222"]',
  bestBid: "0.61",
  bestAsk: 0.63,
  volume24hr: "1000.5",
  liquidityNum: 5000,
  endDate: "2027-01-01T00:00:00Z",
  active: true,
  closed: false,
  negRisk: false,
  description: "Resolves Yes if X.",
  resolutionSource: "https://example.com",
  umaResolutionStatuses: '["proposed"]',
  unknownNewField: { anything: true },
};

describe("Gamma schemas", () => {
  it("decodes JSON-string arrays and string numbers", () => {
    const m = GammaMarketSchema.parse(rawMarket);
    expect(m.id).toBe("123");
    expect(m.outcomes).toEqual(["Yes", "No"]);
    expect(m.clobTokenIds).toEqual(["111", "222"]);
    expect(m.bestBid).toBe(0.61);
    expect(m.volume24hr).toBe(1000.5);
  });

  it("accepts real arrays too", () => {
    const m = GammaMarketSchema.parse({ ...rawMarket, outcomes: ["A", "B"] });
    expect(m.outcomes).toEqual(["A", "B"]);
  });

  it("rejects a market without conditionId", () => {
    const { conditionId: _c, ...bad } = rawMarket;
    expect(GammaMarketSchema.safeParse(bad).success).toBe(false);
  });
});

describe("normalizeMarket", () => {
  const ev = normalizeEvent(GammaEventSchema.parse({ id: "9", slug: "ev", title: "Ev", tags: [{ label: "Politics" }], negRisk: true }));
  it("normalizes prices, spread, rules and uma status", () => {
    const m = normalizeMarket(GammaMarketSchema.parse(rawMarket), ev, "2026-01-01T00:00:00Z");
    expect(m.bestBid).toBe(0.61);
    expect(m.bestAsk).toBe(0.63);
    expect(m.spread).toBeCloseTo(0.02, 6);
    expect(m.yesPrice).toBe(0.62);
    expect(m.tokenIds[0]).toBe("111");
    expect(m.resolutionRules).toContain("Resolution source: https://example.com");
    expect(m.umaStatus).toBe("proposed");
    expect(m.category).toBe("Politics");
    expect(ev.negRisk).toBe(true);
  });

  it("only infers a resolution from unambiguous final prices", () => {
    expect(inferResolvedOutcome(GammaMarketSchema.parse({ ...rawMarket, closed: true, outcomePrices: '["1","0"]' }))).toBe(0);
    expect(inferResolvedOutcome(GammaMarketSchema.parse({ ...rawMarket, closed: true, outcomePrices: '["0","1"]' }))).toBe(1);
    expect(inferResolvedOutcome(GammaMarketSchema.parse({ ...rawMarket, closed: true, outcomePrices: '["0.6","0.4"]' }))).toBeNull();
    expect(inferResolvedOutcome(GammaMarketSchema.parse({ ...rawMarket, closed: false, outcomePrices: '["1","0"]' }))).toBeNull();
  });

  it("normalizePrice handles cents and garbage", () => {
    expect(normalizePrice(0.5)).toBe(0.5);
    expect(normalizePrice(55)).toBe(0.55);
    expect(normalizePrice(-1)).toBeNull();
    expect(normalizePrice(Number.NaN)).toBeNull();
  });
});

describe("order books", () => {
  const raw = ClobBookSchema.parse({
    asset_id: "111",
    timestamp: "1765627200000",
    bids: [{ price: "0.40", size: "100" }, { price: "0.45", size: "200" }, { price: "0.30", size: "0" }],
    asks: [{ price: "0.60", size: "50" }, { price: "0.47", size: "10" }],
  });
  const b = normalizeBook(raw, "m1", "2026-01-01T00:00:00Z");
  it("sorts best first and drops empty levels", () => {
    expect(b.bids.map((l) => l.price)).toEqual([0.45, 0.4]);
    expect(b.asks.map((l) => l.price)).toEqual([0.47, 0.6]);
    expect(bookMid(b)).toBeCloseTo(0.46, 6);
    expect(b.ts).toBe(new Date(1765627200000).toISOString());
  });
  it("computes depth within a band of mid", () => {
    // mid .46: within .01 -> bid .45 (200*.45=90) + ask .47 (10*.47=4.7)
    expect(depthWithin(b, 0.01)).toBeCloseTo(94.7, 2);
    // within .05 -> also nothing more (.40 is .06 away; .60 is .14 away)
    expect(depthWithin(b, 0.05)).toBeCloseTo(94.7, 2);
    expect(depthWithin(b, 0.2)).toBeCloseTo(94.7 + 40 + 30, 2);
  });
});

describe("trades", () => {
  const raw = {
    proxyWallet: "0xAbC0000000000000000000000000000000000001",
    side: "buy",
    asset: "222",
    conditionId: "0xabc",
    size: "100",
    price: "0.38",
    timestamp: 1765627200,
    transactionHash: "0xdead",
    name: "Real Name",
    pseudonym: "Some-Pseudonym",
  };
  it("strips profile fields before parsing", () => {
    const s = stripProfileFields(raw);
    expect(s).not.toHaveProperty("name");
    expect(s).not.toHaveProperty("pseudonym");
  });
  it("hashes wallets and maps the asset to an outcome index", () => {
    const t = normalizeTrade(DataTradeSchema.parse(stripProfileFields(raw)), { id: "m1", tokenIds: ["111", "222"] }, "salt")!;
    expect(t.outcomeIndex).toBe(1);
    expect(t.walletHash).toBe(hashWallet("0xabc0000000000000000000000000000000000001", "salt"));
    expect(t.walletHash).not.toContain("0xAbC");
    expect(JSON.stringify(t)).not.toMatch(/Real Name|Pseudonym/);
    expect(t.ts).toBe(new Date(1765627200000).toISOString());
  });
  it("yesDirection: buying NO is bearish YES", () => {
    expect(yesDirection({ side: "BUY", outcomeIndex: 1 })).toBe(-1);
    expect(yesDirection({ side: "SELL", outcomeIndex: 1 })).toBe(1);
    expect(yesDirection({ side: "BUY", outcomeIndex: 0 })).toBe(1);
  });
});
