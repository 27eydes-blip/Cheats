import type { MarketRecord, SignalDraft } from "../types.js";
import { bookEvidence, cents, finalize, marketEvidence, usd, type DetectorContext } from "./common.js";

export interface BookFragilityConfig {
  wideSpread: number;
  thinDepthUsd: number;
  staleMinutes: number;
  minVolume24h: number;
}
export const BOOK_FRAGILITY_DEFAULTS: BookFragilityConfig = { wideSpread: 0.1, thinDepthUsd: 500, staleMinutes: 30, minVolume24h: 500 };

/**
 * BOOK_FRAGILITY is a warning, not an edge: the displayed price may not be
 * something anyone can actually trade at. No model probability, no gap.
 */
export function detectBookFragility(m: MarketRecord, ctx: DetectorContext, cfg: BookFragilityConfig = BOOK_FRAGILITY_DEFAULTS): SignalDraft[] {
  if (m.status !== "active" || m.volume24h < cfg.minVolume24h) return [];
  const book = ctx.books.get(m.id);
  const bid = book ? (book.bids[0]?.price ?? null) : m.bestBid;
  const ask = book ? (book.asks[0]?.price ?? null) : m.bestAsk;
  const issues: string[] = [];
  let severity = 0;

  if (bid === null || ask === null) {
    issues.push(`the book is one-sided (${bid === null ? "no bids" : "no asks"})`);
    severity += 2;
  } else if (ask - bid >= cfg.wideSpread) {
    issues.push(`the spread is ${cents(ask - bid)} wide (bid ${cents(bid)}, ask ${cents(ask)})`);
    severity += (ask - bid) / cfg.wideSpread;
  }
  if (book && book.depth5pct < cfg.thinDepthUsd) {
    issues.push(`only ${usd(book.depth5pct)} rests within 5¢ of the midpoint`);
    severity += 1;
  }
  if (book) {
    const ageMin = (ctx.now.getTime() - Date.parse(book.ts)) / 60_000;
    if (ageMin > cfg.staleMinutes) {
      issues.push(`the book hasn't updated for ${Math.round(ageMin)} minutes`);
      severity += 1;
    }
  }
  const shown = m.yesPrice;
  if (shown !== null && bid !== null && ask !== null && (shown < bid - 1e-9 || shown > ask + 1e-9)) {
    issues.push(`the displayed price ${cents(shown)} sits outside the tradable range`);
    severity += 1;
  }
  if (!issues.length) return [];

  return [
    finalize({
      type: "BOOK_FRAGILITY",
      marketId: m.id,
      eventId: m.eventId,
      marketProb: shown,
      modelProb: null,
      gap: null,
      direction: "none",
      confidence: Math.min(1, 0.4 + 0.15 * severity),
      rationale:
        `Caution, not an edge: the displayed price on "${m.question}" may not be tradable because ${joinList(issues)}. ` +
        "Any gap shown elsewhere for this market is unreliable until the book fills in.",
      evidence: [
        bookEvidence(m, "Live order book", bid !== null && ask !== null ? `${cents(bid)} / ${cents(ask)}` : "one-sided"),
        marketEvidence(m, "Market page (displayed price)", shown ?? "n/a"),
      ],
      dedupeKey: `BOOK_FRAGILITY:${m.id}`,
      meta: { bid, ask, depth5pct: book?.depth5pct ?? null, bookTs: book?.ts ?? null, issues },
    }),
  ];
}

export function joinList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}
