import { describe, expect, it } from "vitest";
import { ClobClient, DataClient, GammaClient, HttpClient, MemoryStore, cassetteTransport } from "@edgeboard/core";
import { buildSyntheticCassette, SYNTHETIC_NOW } from "../src/fixtures/synthetic.js";
import { ingestOnce, selectSnapshotMarkets } from "../src/jobs/ingest.js";
import { silentLogger } from "../src/log.js";

function deps(store = new MemoryStore()) {
  const http = new HttpClient({ transport: cassetteTransport(buildSyntheticCassette()), sleep: async () => {} });
  return { gamma: new GammaClient(http), clob: new ClobClient(http), data: new DataClient(http), store, log: silentLogger, now: () => new Date(SYNTHETIC_NOW), walletSalt: "test-salt" };
}

describe("ingest --once against synthetic fixtures", () => {
  it("ingests events, markets, books, prices and trades", async () => {
    const d = deps();
    const c = await ingestOnce(d, { snapshotTopN: 200, tradesTopN: 50 });
    expect(c).toMatchObject({ events: 7, markets: 16, activeMarkets: 16, bookSnapshots: 16, parseIssues: 0 });
    expect(c.tradesInserted).toBeGreaterThan(600);
    const m = await d.store.getMarket("90051");
    expect(m).toMatchObject({ bestBid: 0.02, bestAsk: 0.4, umaStatus: "proposed" });
    expect(m!.spread).toBeCloseTo(0.38, 6);
    const book = await d.store.latestBook("90011");
    expect(book!.bids[0]!.price).toBe(0.28);
    expect(book!.asks[0]!.price).toBe(0.3);
  });

  it("is idempotent for trades", async () => {
    const d = deps();
    await ingestOnce(d, { snapshotTopN: 200, tradesTopN: 50 });
    const second = await ingestOnce(d, { snapshotTopN: 200, tradesTopN: 50 });
    expect(second.tradesInserted).toBe(0);
  });

  it("never stores wallet addresses or profile names", async () => {
    const d = deps();
    await ingestOnce(d, { snapshotTopN: 200, tradesTopN: 50 });
    const dump = JSON.stringify((d.store as MemoryStore).data.trades);
    expect(dump).not.toMatch(/should-never-be-stored/i);
    expect(dump).not.toMatch(/0x[0-9a-f]{40}"/); // no raw 20-byte addresses
  });

  it("snapshots every leg of a neg-risk event once one leg is selected", async () => {
    const d = deps();
    await ingestOnce(d, { snapshotTopN: 200, tradesTopN: 50 });
    const markets = await d.store.listMarkets({ status: ["active"] });
    const chosen = selectSnapshotMarkets(markets, new Set(["90061"]), 1);
    const ids = chosen.map((m) => m.id).sort();
    expect(ids).toContain("90061"); // watched
    // top-1 by volume is 90071 (not neg-risk); add a neg-risk top market check:
    const chosen2 = selectSnapshotMarkets(markets.filter((m) => m.eventId === "9002" || m.eventId === "9007"), new Set(), 2);
    expect(chosen2.filter((m) => m.eventId === "9002").length).toBe(4);
  });
});
