import { describe, expect, it } from "vitest";
import { hashApiKey, newApiKey } from "../lib/apiKey";
import { toCsv } from "../lib/csv";
import { parsePrefsForm } from "../lib/prefs";
import { rateLimit } from "../lib/rateLimit";

const form = (o: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};

describe("alert preference parsing", () => {
  const base = { timezone: "Europe/London", quietStart: "22", quietEnd: "7", minGapPts: "4", minConfidencePct: "60", email: "a@b.co", telegram: "12345", discord: "", sms: "+14155550100" };

  it("converts units and drops channels the plan doesn't include", () => {
    const r = parsePrefsForm(form({ ...base, alertTypes: ["NEG_RISK_SUM"], watchlistOnly: "on" }), "pro");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.prefs.minGap).toBeCloseTo(0.04);
    expect(r.prefs.minConfidence).toBeCloseTo(0.6);
    expect(r.prefs.quietStart).toBe(22);
    expect(r.prefs.watchlistOnly).toBe(true);
    expect(r.prefs.channels).toEqual({ email: "a@b.co", telegram: "12345" }); // sms is Elite-only
    expect(parsePrefsForm(form(base), "free").ok && (parsePrefsForm(form(base), "free") as { prefs: { channels: object } }).prefs.channels).toEqual({});
  });

  it("rejects bad input instead of storing it", () => {
    expect(parsePrefsForm(form({ ...base, timezone: "Mars/Olympus" }), "pro").ok).toBe(false);
    expect(parsePrefsForm(form({ ...base, discord: "https://evil.example/api/webhooks/1/x" }), "pro").ok).toBe(false);
    expect(parsePrefsForm(form({ ...base, alertTypes: ["NOT_A_TYPE"] }), "pro").ok).toBe(false);
    expect(parsePrefsForm(form({ ...base, quietStart: "25" }), "pro").ok).toBe(false);
  });
});

describe("csv export", () => {
  it("quotes and neutralises spreadsheet formulas", () => {
    const out = toCsv([{ a: 'he said "hi", ok', b: "=HYPERLINK(\"x\")", c: -0.05, d: null }], ["a", "b", "c", "d"]);
    expect(out).toBe('a,b,c,d\n"he said ""hi"", ok","\'=HYPERLINK(""x"")",-0.05,\n');
  });
});

describe("rate limiter", () => {
  it("allows up to the limit per window", () => {
    const k = `t-${Math.random()}`;
    expect(rateLimit(k, 2, 1000, 0).ok).toBe(true);
    expect(rateLimit(k, 2, 1000, 10).ok).toBe(true);
    expect(rateLimit(k, 2, 1000, 20).ok).toBe(false);
    expect(rateLimit(k, 2, 1000, 1001).ok).toBe(true);
  });
});

describe("api keys", () => {
  it("are random, prefixed, and stored only as a stable hash", () => {
    const a = newApiKey();
    expect(a).toMatch(/^eb_[\w-]{32}$/);
    expect(newApiKey()).not.toBe(a);
    expect(hashApiKey(a)).toBe(hashApiKey(a));
    expect(hashApiKey(a)).not.toContain(a);
  });
});
