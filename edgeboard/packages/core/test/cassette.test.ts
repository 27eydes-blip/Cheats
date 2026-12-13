import { describe, expect, it } from "vitest";
import { CassetteMissError, cassetteTransport, recordingTransport, requestKey, type CassetteEntry } from "../src/polymarket/cassette.js";

describe("cassettes", () => {
  it("matches regardless of query param order", () => {
    expect(requestKey({ method: "GET", url: "https://a.com/x?b=2&a=1" })).toBe(requestKey({ method: "GET", url: "https://a.com/x?a=1&b=2" }));
  });
  it("replays sequentially, strict mode throws on miss", async () => {
    const entries: CassetteEntry[] = [1, 2].map((n) => ({
      request: { method: "GET", url: "https://a.com/x" },
      response: { status: 200, headers: {}, body: String(n) },
      recordedAt: "",
      origin: "synthetic",
    }));
    const t = cassetteTransport(entries, { strict: true });
    expect((await t({ method: "GET", url: "https://a.com/x" })).body).toBe("1");
    expect((await t({ method: "GET", url: "https://a.com/x" })).body).toBe("2");
    expect((await t({ method: "GET", url: "https://a.com/x" })).body).toBe("2");
    await expect(t({ method: "GET", url: "https://a.com/y" })).rejects.toBeInstanceOf(CassetteMissError);
  });
  it("records exchanges", async () => {
    const sink: CassetteEntry[] = [];
    const t = recordingTransport(async () => ({ status: 200, headers: {}, body: "[]" }), sink, () => "now");
    await t({ method: "GET", url: "https://a.com/z" });
    expect(sink[0]).toMatchObject({ origin: "recorded", recordedAt: "now" });
  });
});
