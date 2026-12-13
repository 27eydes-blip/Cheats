import type { EventRecord, SignalDraft } from "../types.js";
import { bookEvidence, cents, finalize, pct, topOfBook, usd, type DetectorContext } from "./common.js";
import { polymarketEventUrl } from "../polymarket/normalize.js";

export interface NegRiskSumConfig {
  /** Minimum gap after using executable prices, to cover fees, gas and rounding. */
  minGap: number;
  /** Minimum USDC that could actually be put through at top of book on every leg. */
  minExecutableUsd: number;
}
export const NEG_RISK_SUM_DEFAULTS: NegRiskSumConfig = { minGap: 0.02, minExecutableUsd: 100 };

const OTHER_RE = /\b(other|another|field|none of|any other)\b/i;

/**
 * NEG_RISK_SUM: in a mutually exclusive, exhaustive set (a neg-risk event),
 * exactly one YES pays $1. If the sum of best ASKS is below $1, the whole set
 * is offered for less than it must pay; if the sum of best BIDS is above $1,
 * the set is bid above what it must pay. Uses executable bid/ask, never mid.
 */
export function detectNegRiskSum(ev: EventRecord, ctx: DetectorContext, cfg: NegRiskSumConfig = NEG_RISK_SUM_DEFAULTS): SignalDraft[] {
  if (!ev.negRisk || ev.status !== "active") return [];
  const legs = ctx.markets.filter((m) => m.eventId === ev.id && m.status === "active");
  if (legs.length < 2) return [];
  const tops = legs.map((m) => ({ m, ...topOfBook(m, ctx.books.get(m.id)) }));
  if (tops.some((t) => t.bid === null || t.ask === null)) return []; // incomplete book: can't price the set
  const hasOtherLeg = legs.some((m) => OTHER_RE.test(m.groupItemTitle ?? m.question));
  const anchor = [...legs].sort((a, b) => b.liquidity - a.liquidity)[0]!;
  const eventUrl = polymarketEventUrl(ev.slug);
  const out: SignalDraft[] = [];

  const sumAsk = tops.reduce((s, t) => s + (t.ask as number), 0);
  const sumBid = tops.reduce((s, t) => s + (t.bid as number), 0);
  // shares available at the top level on the thinnest leg (0 if we only have Gamma prices)
  const minAskShares = Math.min(...tops.map((t) => t.askSize));
  const minBidShares = Math.min(...tops.map((t) => t.bidSize));

  const legList = (side: "ask" | "bid") =>
    tops
      .map((t) => `${t.m.groupItemTitle ?? t.m.question} ${cents(t[side] as number)}`)
      .join(", ");

  const caveat = hasOtherLeg
    ? "The set includes a catch-all outcome, so it should be exhaustive."
    : "No catch-all outcome is listed, so check that these outcomes really cover every possibility before relying on the sum.";

  if (1 - sumAsk >= cfg.minGap) {
    const execUsd = minAskShares * sumAsk;
    if (execUsd >= cfg.minExecutableUsd || minAskShares === 0) {
      out.push(
        finalize({
          type: "NEG_RISK_SUM",
          marketId: anchor.id,
          eventId: ev.id,
          marketProb: sumAsk,
          modelProb: 1,
          gap: 1 - sumAsk,
          direction: "up",
          confidence: (hasOtherLeg ? 0.75 : 0.45) * (minAskShares > 0 ? 1 : 0.6),
          rationale:
            `The best asks across all ${legs.length} outcomes of "${ev.title}" add up to ${pct(sumAsk)}, but exactly one outcome resolves YES and pays $1. ` +
            `The market prices the full set ${pct(1 - sumAsk)} below what it must pay, using executable asks, not midpoints. ` +
            (minAskShares > 0
              ? `About ${Math.floor(minAskShares).toLocaleString("en-US")} shares (${usd(execUsd)}) are offered at those prices on the thinnest leg. `
              : "Book depth wasn't captured for every leg, so the tradable size is unknown. ") +
            `Fees and gas reduce the gap. ${caveat}`,
          evidence: [
            { kind: "market_data", label: "Event page (all outcomes)", url: eventUrl, ref: ev.id },
            ...tops.map((t) => bookEvidence(t.m, `${t.m.groupItemTitle ?? t.m.question}: best ask`, t.ask as number)),
          ],
          dedupeKey: `NEG_RISK_SUM:${ev.id}:under`,
          meta: { sumAsk, sumBid, legs: legs.length, minAskShares, executableUsd: execUsd, legPrices: legList("ask"), hasOtherLeg },
        }),
      );
    }
  }

  if (sumBid - 1 >= cfg.minGap) {
    const execUsd = minBidShares * sumBid;
    if (execUsd >= cfg.minExecutableUsd || minBidShares === 0) {
      out.push(
        finalize({
          type: "NEG_RISK_SUM",
          marketId: anchor.id,
          eventId: ev.id,
          marketProb: sumBid,
          modelProb: 1,
          gap: 1 - sumBid,
          direction: "down",
          confidence: (hasOtherLeg ? 0.75 : 0.45) * (minBidShares > 0 ? 1 : 0.6),
          rationale:
            `The best bids across all ${legs.length} outcomes of "${ev.title}" add up to ${pct(sumBid)}, while exactly one outcome can pay $1. ` +
            `The market values the set ${pct(sumBid - 1)} above its maximum payout, using executable bids, not midpoints. ` +
            (minBidShares > 0
              ? `About ${Math.floor(minBidShares).toLocaleString("en-US")} shares (${usd(execUsd)}) are bid at those prices on the thinnest leg. `
              : "Book depth wasn't captured for every leg, so the tradable size is unknown. ") +
            `Fees and gas reduce the gap. ${caveat}`,
          evidence: [
            { kind: "market_data", label: "Event page (all outcomes)", url: eventUrl, ref: ev.id },
            ...tops.map((t) => bookEvidence(t.m, `${t.m.groupItemTitle ?? t.m.question}: best bid`, t.bid as number)),
          ],
          dedupeKey: `NEG_RISK_SUM:${ev.id}:over`,
          meta: { sumAsk, sumBid, legs: legs.length, minBidShares, executableUsd: execUsd, legPrices: legList("bid"), hasOtherLeg },
        }),
      );
    }
  }
  return out;
}

