import type { BookSnapshot, Evidence, MarketRecord, SignalDraft } from "../types.js";
import { polymarketEventUrl } from "../polymarket/normalize.js";
import { CLOB_BASE, GAMMA_BASE } from "../polymarket/clients.js";
import { assertNeutralWording } from "../disclaimer.js";

export const pct = (x: number, digits = 1): string => `${(x * 100).toFixed(digits)}%`;
export const cents = (x: number): string => `${(x * 100).toFixed(1)}¢`;
export const usd = (x: number): string => `$${Math.round(x).toLocaleString("en-US")}`;

export function marketUrl(m: Pick<MarketRecord, "eventSlug" | "slug">): string {
  return polymarketEventUrl(m.eventSlug, m.slug);
}

/** Evidence pointing at the live order book for a market (opens as JSON in a browser). */
export function bookEvidence(m: MarketRecord, label: string, value?: string | number): Evidence {
  return {
    kind: "order_book",
    label,
    url: m.tokenIds[0] ? `${CLOB_BASE}/book?token_id=${m.tokenIds[0]}` : marketUrl(m),
    ...(value !== undefined ? { value } : {}),
    ref: m.id,
  };
}

export function marketEvidence(m: MarketRecord, label: string, value?: string | number): Evidence {
  return { kind: "market_data", label, url: marketUrl(m), ...(value !== undefined ? { value } : {}), ref: m.id };
}

export function rulesEvidence(m: MarketRecord, label: string, value?: string): Evidence {
  return { kind: "rule_text", label, url: `${GAMMA_BASE}/markets/${m.id}`, ...(value !== undefined ? { value } : {}), ref: m.id };
}

/** Executable top-of-book for a market: book snapshot if present, else Gamma's bid/ask. */
export function topOfBook(m: MarketRecord, book?: BookSnapshot | null): { bid: number | null; ask: number | null; bidSize: number; askSize: number } {
  if (book && (book.bids.length || book.asks.length)) {
    return {
      bid: book.bids[0]?.price ?? null,
      ask: book.asks[0]?.price ?? null,
      bidSize: book.bids[0]?.size ?? 0,
      askSize: book.asks[0]?.size ?? 0,
    };
  }
  return { bid: m.bestBid, ask: m.bestAsk, bidSize: 0, askSize: 0 };
}

/** Every detector output passes through here: neutral wording, sane ranges, at least one link. */
export function finalize(d: SignalDraft): SignalDraft {
  assertNeutralWording(d.rationale);
  if (!d.evidence.length) throw new Error(`${d.type} signal without evidence`);
  for (const e of d.evidence) if (!/^https?:\/\//.test(e.url)) throw new Error(`evidence without link: ${e.label}`);
  const clampP = (x: number | null) => (x === null ? null : Math.min(1, Math.max(0, x)));
  return {
    ...d,
    marketProb: clampP(d.marketProb),
    modelProb: clampP(d.modelProb),
    confidence: Math.min(1, Math.max(0, d.confidence)),
    gap: d.gap === null ? null : Math.round(d.gap * 10000) / 10000,
  };
}

export interface DetectorContext {
  now: Date;
  markets: MarketRecord[];
  /** Latest book snapshot per market id (may be missing). */
  books: Map<string, BookSnapshot>;
}
