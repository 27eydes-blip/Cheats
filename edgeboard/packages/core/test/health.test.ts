import { describe, expect, it } from "vitest";
import { dataHealth, jobHealth, MemoryStore, overallHealth } from "../src/index";
import { NOW, book, mk } from "./helpers";

describe("health", () => {
  it("classifies jobs as ok, stale, failing or never run", () => {
    const at = (secAgo: number) => new Date(NOW.getTime() - secAgo * 1000).toISOString();
    const runs = [
      { job: "ingest", startedAt: at(100), finishedAt: at(90), ok: true, counts: {}, error: null },
      { job: "snapshot", startedAt: at(400), finishedAt: at(400), ok: true, counts: {}, error: null },
      { job: "news", startedAt: at(10), finishedAt: at(5), ok: false, counts: {}, error: "boom" },
    ];
    const h = Object.fromEntries(jobHealth(runs, NOW).map((j) => [j.job, j.state]));
    expect(h).toMatchObject({ ingest: "ok", snapshot: "stale", news: "failing", alerts: "never" });
  });

  it("reads data freshness from the store and rolls up", async () => {
    const s = new MemoryStore();
    expect(overallHealth([], dataHealth(await s.freshness(), NOW))).toBe("down");
    await s.upsertMarkets([mk({ updatedAt: NOW.toISOString() })]);
    await s.insertPriceSnapshots([{ marketId: "m1", ts: NOW.toISOString(), mid: 0.5, bid: 0.49, ask: 0.51, volume: null }]);
    await s.insertBookSnapshots([book("m1", 0.49, 0.51)]);
    const d = dataHealth(await s.freshness(), new Date(NOW.getTime() + 60_000));
    expect(d.find((x) => x.kind === "prices")).toMatchObject({ state: "ok", ageSec: 60 });
    expect(d.find((x) => x.kind === "news")!.state).toBe("never");
    expect(overallHealth([], d)).toBe("ok");
    expect(overallHealth([], dataHealth(await s.freshness(), new Date(NOW.getTime() + 3_600_000)))).toBe("degraded");
  });
});
