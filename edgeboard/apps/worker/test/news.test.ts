import { describe, expect, it } from "vitest";
import { HttpClient, MemoryStore, NEWS_SOURCES, cassetteTransport } from "@edgeboard/core";
import { buildSyntheticCassette, SYNTHETIC_FEED_URL, SYNTHETIC_NOW } from "../src/fixtures/synthetic.js";
import { ingestNews, newsMatchesFor } from "../src/jobs/news.js";
import { silentLogger } from "../src/log.js";
import { mk } from "../../../packages/core/test/helpers.js";

describe("news job", () => {
  it("ingests the synthetic feed, tolerates failing feeds, and matches markets", async () => {
    const store = new MemoryStore();
    const http = new HttpClient({ transport: cassetteTransport(buildSyntheticCassette()), sleep: async () => {}, maxRetries: 0 });
    const now = () => new Date(SYNTHETIC_NOW);
    const sources = [NEWS_SOURCES.find((s) => s.url === SYNTHETIC_FEED_URL)!, { ...NEWS_SOURCES[0]!, url: "https://missing.example/feed" }];
    const c = await ingestNews({ http, store, log: silentLogger, now, sources });
    expect(c).toMatchObject({ feeds: 2, feedsFailed: 1, inserted: 4 });
    expect((await ingestNews({ http, store, log: silentLogger, now, sources })).inserted).toBe(0);

    await store.upsertEvents([{ id: "e1", polymarketEventId: "e1", title: "Central bank", slug: "cb", category: null, negRisk: false, endDate: null, status: "active" }]);
    await store.upsertMarkets([mk({ id: "fed", question: "Will the Central Bank of Examplia cut rates at its January 2027 meeting?" })]);
    const matches = await newsMatchesFor(store, now());
    expect(matches.get("fed")!.map((n) => n.title)).toEqual(["[SYNTHETIC] Central Bank of Examplia governor says January rate cut is likely"]);
  });
});
