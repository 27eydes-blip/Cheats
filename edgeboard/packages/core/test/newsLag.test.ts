import { describe, expect, it } from "vitest";
import { detectNewsLag } from "../src/signals/newsLag.js";
import { validateEstimate, type LlmEstimator } from "../src/llm/estimate.js";
import type { NewsItem, PriceSnapshot } from "../src/types.js";
import { NOW, book, mk } from "./helpers.js";

const news: NewsItem = {
  id: "n1",
  source: "Example Wire",
  url: "https://news.example/story",
  title: "Central bank signals January cut",
  publishedAt: new Date(NOW.getTime() - 30 * 60_000).toISOString(),
  summary: "Officials said a cut at the January meeting is likely.",
  embedding: [],
  entities: ["central bank"],
  reliability: 0.8,
};
const history: PriceSnapshot[] = [{ marketId: "m1", ts: new Date(NOW.getTime() - 2 * 3600_000).toISOString(), mid: 0.31, bid: 0.3, ask: 0.32, volume: 0 }];
const good = {
  status: "ok",
  probability: 0.55,
  low: 0.45,
  high: 0.65,
  confidence: 0.7,
  claims: [{ text: "Officials said a January cut is likely.", source_ids: ["N1"] }, { text: "Resolves on the January meeting decision.", source_ids: ["M_RULES"] }],
  what_would_change_mind: ["A hawkish statement before the meeting"],
  summary: "Story points to a cut.",
};
const stub = (out: unknown): LlmEstimator => ({ estimate: async () => out });
const input = (over = {}) => ({ market: mk({ bestBid: 0.3, bestAsk: 0.32 }), news: [news], book: book("m1", 0.3, 0.32), history, now: NOW, ...over });

describe("NEWS_LAG", () => {
  it("emits when the market hasn't moved and the gap clears the threshold", async () => {
    const r = await detectNewsLag(input(), stub(good));
    expect(r.reason).toBe("ok");
    expect(r.signal!.gap).toBeCloseTo(0.23, 6);
    expect(r.signal!.rationale).toMatch(/Market price differs from our estimate/);
    expect(r.signal!.rationale).toMatch(/\[N1\]/);
    expect(r.signal!.evidence.some((e) => e.url === news.url)).toBe(true);
  });

  it("emits NOTHING on insufficient evidence", async () => {
    const r = await detectNewsLag(input(), stub({ ...good, status: "insufficient_evidence", probability: null, low: null, high: null }));
    expect(r.signal).toBeNull();
    expect(r.reason).toBe("insufficient_evidence");
  });

  it("rejects claims citing sources we didn't provide (no invented facts)", async () => {
    const r = await detectNewsLag(input(), stub({ ...good, claims: [{ text: "Something from memory", source_ids: ["N9"] }] }));
    expect(r.signal).toBeNull();
    expect(r.reason).toMatch(/unknown source N9/);
  });

  it("rejects estimates with no news citation, or malformed output", async () => {
    expect((await detectNewsLag(input(), stub({ ...good, claims: [{ text: "rules", source_ids: ["M_RULES"] }] }))).reason).toBe("no claim cites news");
    expect((await detectNewsLag(input(), stub("not json"))).signal).toBeNull();
    expect((await detectNewsLag(input(), stub({ ...good, probability: 0.9 }))).reason).toMatch(/outside its own range/);
  });

  it("stays silent if the market already moved since the news", async () => {
    const moved = [{ ...history[0]!, mid: 0.2 }];
    const r = await detectNewsLag(input({ history: moved }), stub(good));
    expect(r.signal).toBeNull();
    expect(r.reason).toMatch(/already moved/);
  });

  it("stays silent when the market sits inside our range", async () => {
    const r = await detectNewsLag(input(), stub({ ...good, probability: 0.35, low: 0.25, high: 0.45 }));
    expect(r.signal).toBeNull();
  });

  it("handles LLM errors without emitting", async () => {
    const r = await detectNewsLag(input(), { estimate: async () => { throw new Error("boom"); } });
    expect(r.signal).toBeNull();
  });

  it("validateEstimate exposes reasons", () => {
    expect(validateEstimate(good, new Set(["N1", "M_RULES"])).ok).toBe(true);
  });
});
