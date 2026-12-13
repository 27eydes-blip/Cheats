import { z } from "zod";

/**
 * Zod schemas for Polymarket public API responses.
 *
 * These are deliberately tolerant: Polymarket returns some numbers as strings,
 * some arrays as JSON-encoded strings (outcomes, outcomePrices, clobTokenIds),
 * and adds fields over time. We validate only what we use and keep the rest
 * in raw_json. If a required field disappears, ingestion fails loudly for that
 * record and moves on (see ingest.ts), rather than storing garbage.
 */

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export const looseNum = z.unknown().transform(toNum);

/** Accepts a real array or a JSON-encoded array string. */
export const jsonStringArray = z.unknown().transform((v, ctx): string[] => {
  if (v === null || v === undefined || v === "") return [];
  let arr: unknown = v;
  if (typeof v === "string") {
    try {
      arr = JSON.parse(v);
    } catch {
      ctx.addIssue({ code: "custom", message: "not a JSON array string" });
      return [];
    }
  }
  if (!Array.isArray(arr)) {
    ctx.addIssue({ code: "custom", message: "not an array" });
    return [];
  }
  return arr.map((x) => String(x));
});

const looseBool = z.unknown().transform((v) => v === true || v === "true");
const optStr = z.unknown().transform((v) => (v === null || v === undefined ? null : String(v)));

export const GammaTagSchema = z.looseObject({
  id: z.unknown().optional(),
  label: optStr.optional(),
  slug: optStr.optional(),
});

export const GammaMarketSchema = z.looseObject({
  id: z.union([z.string(), z.number()]).transform(String),
  question: z.string(),
  conditionId: z.string(),
  slug: optStr.optional(),
  description: optStr.optional(),
  resolutionSource: optStr.optional(),
  outcomes: jsonStringArray.optional(),
  outcomePrices: jsonStringArray.optional(),
  clobTokenIds: jsonStringArray.optional(),
  bestBid: looseNum.optional(),
  bestAsk: looseNum.optional(),
  spread: looseNum.optional(),
  lastTradePrice: looseNum.optional(),
  volume24hr: looseNum.optional(),
  volumeNum: looseNum.optional(),
  liquidityNum: looseNum.optional(),
  liquidity: looseNum.optional(),
  endDate: optStr.optional(),
  endDateIso: optStr.optional(),
  closedTime: optStr.optional(),
  active: looseBool.optional(),
  closed: looseBool.optional(),
  archived: looseBool.optional(),
  acceptingOrders: looseBool.optional(),
  enableOrderBook: looseBool.optional(),
  negRisk: looseBool.optional(),
  groupItemTitle: optStr.optional(),
  umaResolutionStatus: optStr.optional(),
  umaResolutionStatuses: jsonStringArray.optional(),
  orderPriceMinTickSize: looseNum.optional(),
  orderMinSize: looseNum.optional(),
  updatedAt: optStr.optional(),
});
export type GammaMarket = z.infer<typeof GammaMarketSchema>;

export const GammaEventSchema = z.looseObject({
  id: z.union([z.string(), z.number()]).transform(String),
  slug: z.string(),
  title: z.string(),
  description: optStr.optional(),
  category: optStr.optional(),
  endDate: optStr.optional(),
  active: looseBool.optional(),
  closed: looseBool.optional(),
  archived: looseBool.optional(),
  negRisk: looseBool.optional(),
  enableNegRisk: looseBool.optional(),
  negRiskAugmented: looseBool.optional(),
  volume24hr: looseNum.optional(),
  liquidity: looseNum.optional(),
  tags: z.array(GammaTagSchema).nullish(),
  markets: z.array(z.unknown()).nullish(),
});
export type GammaEvent = z.infer<typeof GammaEventSchema>;

const LevelSchema = z.looseObject({ price: looseNum, size: looseNum });

export const ClobBookSchema = z.looseObject({
  market: optStr.optional(),
  asset_id: z.string(),
  timestamp: optStr.optional(),
  hash: optStr.optional(),
  bids: z.array(LevelSchema).nullish(),
  asks: z.array(LevelSchema).nullish(),
  tick_size: looseNum.optional(),
  min_order_size: looseNum.optional(),
  neg_risk: looseBool.optional(),
  last_trade_price: looseNum.optional(),
});
export type ClobBook = z.infer<typeof ClobBookSchema>;

export const PriceHistorySchema = z.looseObject({
  history: z.array(z.looseObject({ t: looseNum, p: looseNum })),
});

export const DataTradeSchema = z.looseObject({
  proxyWallet: z.string(),
  side: z.string().transform((s) => s.toUpperCase()),
  asset: optStr.optional(),
  conditionId: z.string(),
  size: looseNum,
  price: looseNum,
  timestamp: looseNum,
  outcome: optStr.optional(),
  outcomeIndex: looseNum.optional(),
  transactionHash: optStr.optional(),
  // NOTE: the Data API also returns profile fields (name, pseudonym, bio,
  // profileImage). We intentionally never parse or store them. See HARD RULE 4.
});
export type DataTrade = z.infer<typeof DataTradeSchema>;

/** Fields we strip from any Data API payload before it touches storage or logs. */
export const PROFILE_FIELDS = ["name", "pseudonym", "bio", "profileImage", "profileImageOptimized", "displayUsernamePublic"] as const;

export function stripProfileFields<T extends Record<string, unknown>>(obj: T): T {
  const copy: Record<string, unknown> = { ...obj };
  for (const f of PROFILE_FIELDS) delete copy[f];
  return copy as T;
}
