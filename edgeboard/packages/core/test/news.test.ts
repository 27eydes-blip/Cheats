import { describe, expect, it } from "vitest";
import { parseFeed, stripHtml } from "../src/news/rss.js";
import { extractEntities } from "../src/news/entities.js";
import { cosine, hashEmbedder } from "../src/news/embed.js";
import { canonicalUrl, newsId } from "../src/news/text.js";
import { matchNews, processEntries, scoreReliability } from "../src/news/pipeline.js";
import { NEWS_SOURCES, type NewsSource } from "../src/sources.js";
import { NOW, mk } from "./helpers.js";

const RSS = `<?xml version="1.0"?><rss><channel><title>Wire</title>
<item><title>Central Bank of Examplia signals January rate cut</title><link>https://wire.example/a?utm_source=x</link>
<pubDate>Sun, 13 Dec 2026 11:00:00 GMT</pubDate><description><![CDATA[<p>Governor Dana Holt said a cut at the <b>January</b> meeting is &quot;likely&quot;.</p>]]></description></item>
<item><title>Harbor Hawks sign new coach</title><link>https://wire.example/b</link><pubDate>Sun, 13 Dec 2026 10:00:00 GMT</pubDate><description>Sports news.</description></item>
<item><title>No date story</title><link>https://wire.example/c</link></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>`;
const ATOM = `<feed><entry><title type="html">Examplia &amp; partners agree</title><link rel="alternate" href="https://atom.example/x"/><updated>2026-12-13T09:00:00Z</updated><summary>Short.</summary></entry></feed>`;
const src: NewsSource = { id: "w", name: "Example Wire", url: "https://wire.example/rss", kind: "rss", reliability: 0.8, categories: [], official: false, enabled: true };

describe("feeds", () => {
  it("parses RSS and Atom, strips HTML, drops non-http links", () => {
    const items = parseFeed(RSS);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ title: "Central Bank of Examplia signals January rate cut", publishedAt: "2026-12-13T11:00:00.000Z" });
    expect(items[0]!.summary).toBe('Governor Dana Holt said a cut at the January meeting is "likely".');
    expect(items[2]!.publishedAt).toBeNull();
    expect(parseFeed(ATOM)[0]).toMatchObject({ title: "Examplia & partners agree", url: "https://atom.example/x" });
    expect(stripHtml("a&amp;b <i>c</i>")).toBe("a&b c");
  });
  it("source list is well-formed", () => {
    for (const s of NEWS_SOURCES) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.reliability).toBeGreaterThan(0);
      expect(s.reliability).toBeLessThanOrEqual(1);
    }
    expect(new Set(NEWS_SOURCES.map((s) => s.id)).size).toBe(NEWS_SOURCES.length);
  });
});

describe("entities, embeddings, urls", () => {
  it("extracts named entities", () => {
    const e = extractEntities("Will the Central Bank of Examplia cut rates? Governor Dana Holt said BTC hit $100k.");
    expect(e).toEqual(expect.arrayContaining(["central bank of examplia", "governor dana holt", "btc", "$100k"]));
    expect(e).not.toContain("will");
  });
  it("embeds deterministically and similar texts score higher", () => {
    const a = hashEmbedder.embed("central bank cuts interest rates in January");
    expect(hashEmbedder.embed("central bank cuts interest rates in January")).toEqual(a);
    expect(a).toHaveLength(256);
    expect(cosine(a, hashEmbedder.embed("January interest rate cut by the central bank"))).toBeGreaterThan(cosine(a, hashEmbedder.embed("football team wins the league final")));
  });
  it("canonicalises urls for dedupe", () => {
    expect(canonicalUrl("https://Wire.example/a/?utm_source=x#top")).toBe("https://wire.example/a");
    expect(newsId("https://wire.example/a?utm_medium=y")).toBe(newsId("https://WIRE.example/a"));
  });
});

describe("processing and matching", () => {
  const entries = parseFeed(RSS);
  it("dedupes by url and near-duplicate headline, skips undated", () => {
    const first = processEntries([{ source: src, entries }], [], NOW);
    expect(first.items).toHaveLength(2);
    expect(first.skippedUndated).toBe(1);
    const again = processEntries([{ source: src, entries }], first.items, NOW);
    expect(again.items).toHaveLength(0);
    expect(again.duplicates).toBe(2);
    const rephrased = processEntries([{ source: { ...src, name: "Other" }, entries: [{ ...entries[0]!, url: "https://other.example/z", title: "Central Bank of Examplia signals a January rate cut" }] }], first.items, NOW);
    expect(rephrased.items).toHaveLength(0);
  });
  it("scores reliability from the source prior", () => {
    expect(scoreReliability(src, entries[0]!)).toBe(0.8);
    expect(scoreReliability(src, { ...entries[0]!, publishedAt: null, summary: "" })).toBeLessThan(0.65);
  });
  it("matches news to the right market only", () => {
    const { items } = processEntries([{ source: src, entries }], [], NOW);
    const fed = mk({ id: "fed", question: "Will the Central Bank of Examplia cut rates at its January 2027 meeting?" });
    const hawks = mk({ id: "hawks", question: "Will the Harbor Hawks win the league final?" });
    const btc = mk({ id: "btc", question: "Will Bitcoin be above $100,000 on December 31?" });
    const m = matchNews([fed, hawks, btc].map((market) => ({ market, eventTitle: "" })), items, NOW);
    const byMarket = (id: string) => m.filter((x) => x.marketId === id).map((x) => items.find((i) => i.id === x.newsId)!.title);
    expect(byMarket("fed")).toEqual(["Central Bank of Examplia signals January rate cut"]);
    expect(byMarket("hawks")).toEqual(["Harbor Hawks sign new coach"]);
    expect(byMarket("btc")).toEqual([]);
  });
});
