import type { BookSnapshot, Evidence, MarketRecord, NewsItem, PriceSnapshot, SignalDraft } from "../types.js";
import { buildEstimatePrompt, sourcesFor, validateEstimate, type LlmEstimator } from "../llm/estimate.js";
import { bookEvidence, cents, finalize, pct, topOfBook } from "./common.js";

export interface NewsLagConfig {
  /** Minimum executable gap between our estimate and the market. */
  minGap: number;
  /** If the mid moved more than this since the news, the market has already reacted. */
  maxMoveSinceNews: number;
  minConfidence: number;
}
export const NEWS_LAG_DEFAULTS: NewsLagConfig = { minGap: 0.08, maxMoveSinceNews: 0.03, minConfidence: 0.5 };

export interface NewsLagInput {
  market: MarketRecord;
  news: NewsItem[];
  book: BookSnapshot | null;
  /** Price history around the news, used to check whether the market already moved. */
  history: PriceSnapshot[];
  now: Date;
}

export type NewsLagResult = { signal: SignalDraft | null; reason: string };

/** Mid at or just before `iso`, from stored snapshots. */
export function midAt(history: PriceSnapshot[], iso: string): number | null {
  let best: PriceSnapshot | null = null;
  for (const s of history) if (s.ts <= iso && s.mid !== null && (!best || s.ts > best.ts)) best = s;
  return best?.mid ?? null;
}

export async function detectNewsLag(input: NewsLagInput, llm: LlmEstimator, cfg: NewsLagConfig = NEWS_LAG_DEFAULTS): Promise<NewsLagResult> {
  const m = input.market;
  if (m.status !== "active" || !input.news.length) return { signal: null, reason: "inactive or no news" };
  const { bid, ask } = topOfBook(m, input.book);
  if (bid === null || ask === null) return { signal: null, reason: "no two-sided book" };
  const nowMid = (bid + ask) / 2;

  // Has the market already reacted? Compare to the mid when the earliest matched story appeared.
  const earliest = [...input.news].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt))[0]!;
  const before = midAt(input.history, earliest.publishedAt);
  if (before === null) return { signal: null, reason: "no price before the news; can't tell whether the market moved" };
  const moved = nowMid - before;
  if (Math.abs(moved) > cfg.maxMoveSinceNews) return { signal: null, reason: `market already moved ${pct(moved)} since the news` };

  const req = { market: m, sources: sourcesFor(m, input.news, { bid, ask }), nowIso: input.now.toISOString() };
  const { allowedIds } = buildEstimatePrompt(req);
  let raw: unknown;
  try {
    raw = await llm.estimate(req);
  } catch (e) {
    return { signal: null, reason: `llm error: ${e instanceof Error ? e.message : String(e)}` };
  }
  const v = validateEstimate(raw, allowedIds);
  if (!v.ok) return { signal: null, reason: v.reason };
  const e = v.estimate;
  if (e.confidence < cfg.minConfidence) return { signal: null, reason: "low confidence" };

  // Executable gap: above the ask or below the bid, and the market outside our whole range.
  let gap = 0;
  if (e.probability > ask && e.low > ask) gap = e.probability - ask;
  else if (e.probability < bid && e.high < bid) gap = e.probability - bid;
  if (Math.abs(gap) < cfg.minGap) return { signal: null, reason: "gap below threshold" };

  const byId = new Map(req.sources.map((s) => [s.id, s]));
  const evidence: Evidence[] = [
    bookEvidence(m, "Live order book", `${cents(bid)} / ${cents(ask)}`),
    ...input.news.slice(0, 8).map((n, i) => ({ kind: "news" as const, label: `[N${i + 1}] ${n.source}: ${n.title}`, url: n.url, ref: n.id })),
    { kind: "rule_text", label: "[M_RULES] Resolution rules", url: byId.get("M_RULES")!.url, ref: m.id },
  ];
  const claimText = e.claims.map((c) => `${c.text} [${c.source_ids.join(", ")}]`).join(" ");
  return {
    reason: "ok",
    signal: finalize({
      type: "NEWS_LAG",
      marketId: m.id,
      eventId: m.eventId,
      marketProb: gap > 0 ? ask : bid,
      modelProb: e.probability,
      gap,
      direction: gap > 0 ? "up" : "down",
      confidence: e.confidence,
      rationale:
        `Market price differs from our estimate: "${m.question}" trades at ${cents(bid)} / ${cents(ask)} and has moved ${pct(moved)} since the first matching story, ` +
        `while our evidence-based estimate is ${pct(e.probability)} (range ${pct(e.low)}–${pct(e.high)}). Why: ${claimText} ` +
        `What would change this estimate: ${e.what_would_change_mind.join("; ") || "not stated"}. This is a model estimate and can be wrong.`,
      evidence,
      dedupeKey: `NEWS_LAG:${m.id}:${gap > 0 ? "up" : "down"}`,
      meta: { low: e.low, high: e.high, claims: e.claims, whatWouldChangeMind: e.what_would_change_mind, summary: e.summary, newsIds: input.news.map((n) => n.id), midBefore: before, movedSinceNews: moved },
    }),
  };
}
