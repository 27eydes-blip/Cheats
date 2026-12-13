import { describe, expect, it } from "vitest";
import { HttpClient, HttpError, TokenBucket, type HttpRequest, type HttpResponse } from "../src/polymarket/http.js";

function fakeClock() {
  let t = 0;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
  };
}

const ok = (body: unknown): HttpResponse => ({ status: 200, headers: {}, body: JSON.stringify(body) });

describe("TokenBucket", () => {
  it("allows capacity immediately then waits", async () => {
    const c = fakeClock();
    const b = new TokenBucket(2, 1000, c.now, c.sleep);
    await b.take();
    await b.take();
    expect(c.sleeps).toEqual([]);
    await b.take();
    expect(c.sleeps.length).toBe(1);
    expect(c.sleeps[0]).toBe(500);
  });
});

describe("HttpClient", () => {
  it("backs off on 429 honouring Retry-After, then succeeds", async () => {
    const c = fakeClock();
    const calls: HttpRequest[] = [];
    const responses: HttpResponse[] = [{ status: 429, headers: { "retry-after": "3" }, body: "" }, ok({ a: 1 })];
    const http = new HttpClient({ transport: async (r) => (calls.push(r), responses.shift()!), now: c.now, sleep: c.sleep });
    await expect(http.getJson("https://gamma-api.polymarket.com/events")).resolves.toEqual({ a: 1 });
    expect(calls.length).toBe(2);
    expect(Math.max(...c.sleeps)).toBeGreaterThanOrEqual(2400); // 3s +/- 20% jitter
  });

  it("retries 5xx with exponential backoff and gives up after maxRetries", async () => {
    const c = fakeClock();
    let n = 0;
    const http = new HttpClient({ transport: async () => (n++, { status: 503, headers: {}, body: "" }), now: c.now, sleep: c.sleep, maxRetries: 2 });
    await expect(http.getJson("https://clob.polymarket.com/book?token_id=1")).rejects.toBeInstanceOf(HttpError);
    expect(n).toBe(3);
  });

  it("does not retry 4xx other than 429", async () => {
    let n = 0;
    const http = new HttpClient({ transport: async () => (n++, { status: 404, headers: {}, body: "" }), sleep: async () => {} });
    await expect(http.getJson("https://clob.polymarket.com/x")).rejects.toThrow(/404/);
    expect(n).toBe(1);
  });

  it("serves from cache within TTL", async () => {
    const c = fakeClock();
    let n = 0;
    const http = new HttpClient({ transport: async () => (n++, ok([1])), now: c.now, sleep: c.sleep });
    await http.getJson("https://clob.polymarket.com/prices-history?market=1", 1000);
    await http.getJson("https://clob.polymarket.com/prices-history?market=1", 1000);
    expect(n).toBe(1);
    await c.sleep(1500);
    await http.getJson("https://clob.polymarket.com/prices-history?market=1", 1000);
    expect(n).toBe(2);
  });

  it("rate limits per host", async () => {
    const c = fakeClock();
    const http = new HttpClient({ transport: async () => ok({}), now: c.now, sleep: c.sleep, limits: { "data-api.polymarket.com": { capacity: 1, windowMs: 10_000 } } });
    await http.getJson("https://data-api.polymarket.com/trades");
    await http.getJson("https://data-api.polymarket.com/trades");
    expect(c.sleeps).toContain(10_000);
  });
});
