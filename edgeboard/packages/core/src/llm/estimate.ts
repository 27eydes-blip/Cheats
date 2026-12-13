import { z } from "zod";
import type { MarketRecord, NewsItem } from "../types.js";

/**
 * Contract between EdgeBoard and the LLM for NEWS_LAG. The model may only
 * cite source ids we hand it; every claim must cite at least one. If the
 * evidence is thin it must answer "insufficient_evidence" and we emit nothing.
 */
export const LlmEstimateSchema = z.object({
  status: z.enum(["ok", "insufficient_evidence"]),
  probability: z.number().min(0).max(1).nullable(),
  low: z.number().min(0).max(1).nullable(),
  high: z.number().min(0).max(1).nullable(),
  confidence: z.number().min(0).max(1),
  claims: z.array(z.object({ text: z.string().min(1).max(400), source_ids: z.array(z.string()).min(1) })).max(10),
  what_would_change_mind: z.array(z.string().max(300)).max(5),
  summary: z.string().max(600),
});
export type LlmEstimate = z.infer<typeof LlmEstimateSchema>;

export interface EstimateSource {
  id: string;
  kind: "news" | "market";
  text: string;
  url: string;
}

export interface EstimateRequest {
  market: MarketRecord;
  sources: EstimateSource[];
  nowIso: string;
}

/** Port: the worker implements this with the Anthropic SDK; tests use a stub. */
export interface LlmEstimator {
  estimate(req: EstimateRequest): Promise<unknown>;
}

export const ESTIMATE_SYSTEM_PROMPT = `You estimate the probability that a Polymarket market resolves YES, using ONLY the numbered sources provided.

Rules:
- Use only facts stated in the sources. Do not add facts from memory, even well-known ones. If a fact you need is not in the sources, you don't have it.
- Every claim must list the source ids it relies on (e.g. "N1", "M_RULES"). Never cite an id that was not provided.
- Read the market's resolution rules source carefully: estimate the probability of YES as those rules define it.
- If the sources do not bear directly on the outcome, are unreliable, or leave you guessing, set status to "insufficient_evidence", probability/low/high to null, and explain briefly in summary. This is the expected answer for most inputs.
- Give a low/high range that reflects real uncertainty, and a confidence between 0 and 1.
- List what new information would change your estimate.
- Describe; do not advise. Never tell anyone to buy, sell, or trade.`;

/** Build the user message and the set of allowed source ids. */
export function buildEstimatePrompt(req: EstimateRequest): { prompt: string; allowedIds: Set<string> } {
  const lines = req.sources.map((s) => `[${s.id}] (${s.kind}) ${s.text}`);
  return {
    prompt: [
      `Current time: ${req.nowIso}`,
      `Market question: ${req.market.question}`,
      `Close time: ${req.market.closeTime ?? "unknown"}`,
      "",
      "Sources:",
      ...lines,
      "",
      "Return your estimate as JSON matching the required schema.",
    ].join("\n"),
    allowedIds: new Set(req.sources.map((s) => s.id)),
  };
}

export function sourcesFor(market: MarketRecord, news: NewsItem[], price: { bid: number | null; ask: number | null }): EstimateSource[] {
  const marketUrl = `https://gamma-api.polymarket.com/markets/${market.id}`;
  const out: EstimateSource[] = [
    { id: "M_RULES", kind: "market", text: `Resolution rules: ${(market.resolutionRules || market.description).slice(0, 2000)}`, url: marketUrl },
  ];
  if (price.bid !== null && price.ask !== null) {
    out.push({ id: "M_PRICE", kind: "market", text: `Current order book: best bid ${price.bid}, best ask ${price.ask}.`, url: marketUrl });
  }
  news.slice(0, 8).forEach((n, i) => {
    out.push({
      id: `N${i + 1}`,
      kind: "news",
      text: `${n.source}, published ${n.publishedAt} (source reliability ${n.reliability.toFixed(2)}): "${n.title}". ${n.summary.slice(0, 800)}`,
      url: n.url,
    });
  });
  return out;
}

export type ValidatedEstimate =
  | { ok: true; estimate: LlmEstimate & { probability: number; low: number; high: number } }
  | { ok: false; reason: string };

/**
 * Validate raw LLM output. Rejects (and so emits nothing) when the schema
 * doesn't match, the model reports insufficient evidence, any claim cites an
 * unknown source, no claim cites a news source, or the range is incoherent.
 */
export function validateEstimate(raw: unknown, allowedIds: Set<string>): ValidatedEstimate {
  const parsed = LlmEstimateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: `schema: ${parsed.error.issues[0]?.message ?? "invalid"}` };
  const e = parsed.data;
  if (e.status === "insufficient_evidence") return { ok: false, reason: "insufficient_evidence" };
  if (e.probability === null || e.low === null || e.high === null) return { ok: false, reason: "missing probability/range" };
  if (!(e.low <= e.probability && e.probability <= e.high)) return { ok: false, reason: "probability outside its own range" };
  if (e.claims.length === 0) return { ok: false, reason: "no claims" };
  for (const c of e.claims) {
    for (const id of c.source_ids) if (!allowedIds.has(id)) return { ok: false, reason: `claim cites unknown source ${id}` };
  }
  if (!e.claims.some((c) => c.source_ids.some((id) => id.startsWith("N")))) return { ok: false, reason: "no claim cites news" };
  return { ok: true, estimate: { ...e, probability: e.probability, low: e.low, high: e.high } };
}
