import { describe, expect, it } from "vitest";
import { ClobClient, DataClient, GammaClient, HttpClient, MemoryStore, cassetteTransport, type SignalType } from "@edgeboard/core";
import { buildSyntheticCassette, SYNTHETIC_NOW } from "../src/fixtures/synthetic.js";
import { ingestOnce } from "../src/jobs/ingest.js";
import { runOutcomes } from "../src/jobs/outcomes.js";
import { SETTING_DISABLED_TYPES } from "../src/jobs/signals.js";
import { silentLogger } from "../src/log.js";

describe("outcomes job", () => {
  it("pulls closed markets, scores signals on them, and writes calibration + verdicts", async () => {
    const store = new MemoryStore();
    const http = new HttpClient({ transport: cassetteTransport(buildSyntheticCassette()), sleep: async () => {} });
    const gamma = new GammaClient(http);
    const now = () => new Date(SYNTHETIC_NOW);
    await ingestOnce({ gamma, clob: new ClobClient(http), data: new DataClient(http), store, log: silentLogger, now, walletSalt: "s" }, { snapshotTopN: 10, tradesTopN: 5 });
    // a signal on a market that the closed-events page will show as resolved YES
    await store.upsertEvents([{ id: "8001", polymarketEventId: "8001", title: "x", slug: "x", category: null, negRisk: false, endDate: null, status: "active" }]);
    await store.insertSignal({
      id: "s1", type: "NEWS_LAG", marketId: "80011", eventId: "8001", marketProb: 0.4, modelProb: 0.7, gap: 0.3, direction: "up", confidence: 0.6,
      rationale: "r", evidence: [], dedupeKey: "k", createdAt: SYNTHETIC_NOW, updatedAt: SYNTHETIC_NOW, status: "open", outcome: null, brier: null, marketBrier: null, realizedGap: null, expiredAt: null,
    });
    await store.upsertMarkets([{ ...(await store.listMarkets())[0]!, id: "80011", eventId: "8001", status: "active" }]);
    const c = await runOutcomes({ gamma, store, log: silentLogger, now }, { closedPages: 1 });
    expect(c).toMatchObject({ closedEvents: 1, closedMarkets: 1, newlyResolved: 1, scored: 1, disabledTypes: 0 });
    const s = (await store.getSignal("s1"))!;
    expect(s).toMatchObject({ status: "resolved", outcome: 1 });
    expect(s.brier).toBeCloseTo(0.09, 6);
    expect(await store.getSetting<SignalType[]>(SETTING_DISABLED_TYPES)).toEqual([]);
    expect(await store.getSetting("longshot_calibration")).toMatchObject({ samples: 0 });
  });
});
