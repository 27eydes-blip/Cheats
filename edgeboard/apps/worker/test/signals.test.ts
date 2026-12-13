import { describe, expect, it } from "vitest";
import { ClobClient, DataClient, GammaClient, HttpClient, MemoryStore, cassetteTransport, findBannedPhrase } from "@edgeboard/core";
import { buildSyntheticCassette, SYNTHETIC_NOW } from "../src/fixtures/synthetic.js";
import { ingestOnce } from "../src/jobs/ingest.js";
import { runSignals } from "../src/jobs/signals.js";
import { silentLogger } from "../src/log.js";

async function seeded() {
  const store = new MemoryStore();
  const http = new HttpClient({ transport: cassetteTransport(buildSyntheticCassette()), sleep: async () => {} });
  const now = () => new Date(SYNTHETIC_NOW);
  await ingestOnce({ gamma: new GammaClient(http), clob: new ClobClient(http), data: new DataClient(http), store, log: silentLogger, now, walletSalt: "s" }, { snapshotTopN: 200, tradesTopN: 50 });
  return { store, deps: { store, log: silentLogger, now, appUrl: "http://localhost:3000", paused: false, llm: null } };
}

describe("signals job on the synthetic world", () => {
  it("finds each planted anomaly", async () => {
    const { store, deps } = await seeded();
    const c = await runSignals(deps);
    const sigs = await store.listSignals();
    const byType = (t: string) => sigs.filter((s) => s.type === t);
    expect(byType("NEG_RISK_SUM").map((s) => s.eventId)).toEqual(["9001"]);
    expect(byType("LOGICAL_INCONSISTENCY").map((s) => s.marketId).sort()).toEqual(["90021", "90032"]);
    expect(byType("BOOK_FRAGILITY").map((s) => s.marketId)).toContain("90051");
    expect(byType("RESOLUTION_RISK").map((s) => s.marketId).sort()).toEqual(expect.arrayContaining(["90051", "90061"]));
    expect(byType("FLOW_ANOMALY").map((s) => s.marketId)).toEqual(["90071"]);
    expect(byType("LONGSHOT_BIAS_NEAR_EXPIRY")).toHaveLength(0); // no calibration data yet
    expect(c.longshot_no_calibration).toBe(1);
    for (const s of sigs) expect(findBannedPhrase(s.rationale)).toBeNull();
  });

  it("is idempotent: a second run updates instead of duplicating", async () => {
    const { store, deps } = await seeded();
    await runSignals(deps);
    const n = (await store.listSignals()).length;
    const c = await runSignals(deps);
    expect((await store.listSignals()).length).toBe(n);
    expect(c.created).toBe(0);
    expect(c.updated).toBe(n);
  });

  it("kill switch pauses the engine", async () => {
    const { store, deps } = await seeded();
    expect(await runSignals({ ...deps, paused: true })).toEqual({ paused: 1 });
    expect(await store.listSignals()).toHaveLength(0);
  });
});
