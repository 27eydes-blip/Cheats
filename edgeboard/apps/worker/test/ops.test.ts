import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { MemoryStore } from "@edgeboard/core";
import { silentLogger } from "../src/log.js";
import { startHealthServer } from "../src/ops.js";

describe("worker health server", () => {
  it("returns 503 with no data and 200 once markets and prices are fresh", async () => {
    const store = new MemoryStore();
    const now = new Date("2026-12-13T12:00:00Z");
    const srv = startHealthServer(store, 0, silentLogger, () => now);
    await new Promise((r) => srv.once("listening", r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/healthz`;
    try {
      expect((await fetch(url)).status).toBe(503);
      await store.insertPriceSnapshots([{ marketId: "m1", ts: now.toISOString(), mid: 0.5, bid: null, ask: null, volume: null }]);
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { status: string }).status).toBe("degraded"); // jobs never ran, markets missing
      expect((await fetch(url.replace("/healthz", "/x"))).status).toBe(404);
    } finally {
      srv.close();
    }
  });
});
