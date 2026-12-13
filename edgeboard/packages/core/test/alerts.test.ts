import { describe, expect, it } from "vitest";
import { DISCLAIMER_SHORT, formatAlert, inQuietHours, localHour, matchesPrefs, planAlerts, type Signal, type UserRecord } from "../src/index";
import { NOW, mk } from "./helpers";

export function sig(over: Partial<Signal> = {}): Signal {
  return {
    id: "s1",
    type: "NEG_RISK_SUM",
    marketId: "m1",
    eventId: "e1",
    marketProb: 0.4,
    modelProb: 0.5,
    gap: 0.1,
    direction: "up",
    confidence: 0.8,
    rationale: "The best asks add up to 90%. Second sentence that should not be in the alert.",
    evidence: [],
    dedupeKey: "k",
    createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
    updatedAt: NOW.toISOString(),
    status: "open",
    outcome: null,
    brier: null,
    marketBrier: null,
    realizedGap: null,
    expiredAt: null,
    ...over,
  } as Signal;
}

function user(over: Partial<UserRecord> = {}): UserRecord {
  return {
    id: "u1",
    email: "u@example.com",
    plan: "pro",
    timezone: "UTC",
    quietStart: null,
    quietEnd: null,
    channels: { email: "u@example.com", sms: "+14155550100" },
    alertTypes: [],
    minGap: 0.05,
    minConfidence: 0.5,
    watchlistOnly: false,
    stripeCustomerId: null,
    ...over,
  };
}

const base = (o: Partial<Parameters<typeof planAlerts>[0]> = {}) => ({ signals: [sig()], users: [user()], watchlists: new Map(), alreadySent: new Set<string>(), sentToday: new Map(), now: NOW, ...o });

describe("quiet hours", () => {
  it("uses the user's time zone and wraps midnight", () => {
    expect(localHour(NOW, "America/New_York")).toBe(7); // 12:00Z in December = 07:00 EST
    expect(inQuietHours({ timezone: "America/New_York", quietStart: 22, quietEnd: 8 }, NOW)).toBe(true);
    expect(inQuietHours({ timezone: "UTC", quietStart: 22, quietEnd: 8 }, NOW)).toBe(false);
    expect(inQuietHours({ timezone: "UTC", quietStart: 9, quietEnd: 17 }, NOW)).toBe(true);
    expect(inQuietHours({ timezone: "UTC", quietStart: 5, quietEnd: 5 }, NOW)).toBe(false);
    expect(inQuietHours({ timezone: "Not/AZone", quietStart: 12, quietEnd: 13 }, NOW)).toBe(true); // falls back to UTC
  });
});

describe("preference matching", () => {
  it("filters by status, age, type, gap, confidence and watchlist", () => {
    const u = user();
    expect(matchesPrefs(sig(), u, new Set(), NOW)).toBeNull();
    expect(matchesPrefs(sig({ status: "expired" }), u, new Set(), NOW)).toBe("status");
    expect(matchesPrefs(sig({ createdAt: "2026-12-13T09:00:00Z" }), u, new Set(), NOW)).toBe("stale");
    expect(matchesPrefs(sig(), user({ alertTypes: ["FLOW_ANOMALY"] }), new Set(), NOW)).toBe("type");
    expect(matchesPrefs(sig({ gap: 0.02 }), u, new Set(), NOW)).toBe("gap");
    expect(matchesPrefs(sig({ gap: null, type: "BOOK_FRAGILITY" }), u, new Set(), NOW)).toBeNull(); // warnings have no gap
    expect(matchesPrefs(sig({ confidence: 0.3 }), u, new Set(), NOW)).toBe("confidence");
    expect(matchesPrefs(sig(), user({ watchlistOnly: true }), new Set(), NOW)).toBe("watchlist");
    expect(matchesPrefs(sig(), user({ watchlistOnly: true }), new Set(["m1"]), NOW)).toBeNull();
  });
});

describe("planAlerts", () => {
  it("only uses channels the plan includes", () => {
    const pro = planAlerts(base());
    expect(pro.tasks.map((t) => t.channel)).toEqual(["email"]); // SMS is Elite-only
    const elite = planAlerts(base({ users: [user({ plan: "elite" })] }));
    expect(elite.tasks.map((t) => t.channel).sort()).toEqual(["email", "sms"]);
    const free = planAlerts(base({ users: [user({ plan: "free" })] }));
    expect(free.tasks).toEqual([]);
    expect(free.skipped["no-channels"]).toBe(1);
  });

  it("dedupes and respects quiet hours and the daily cap", () => {
    expect(planAlerts(base({ alreadySent: new Set(["u1|s1|email"]) })).tasks).toEqual([]);
    expect(planAlerts(base({ users: [user({ quietStart: 11, quietEnd: 13 })] })).skipped.quiet).toBe(1);
    const many = Array.from({ length: 60 }, (_, i) => sig({ id: `s${i}`, confidence: 0.5 + i / 200 }));
    const r = planAlerts(base({ signals: many }));
    expect(r.tasks).toHaveLength(50); // Pro cap
    expect(r.skipped.cap).toBe(10);
    expect(r.tasks[0]!.signalId).toBe("s59"); // highest confidence first
    expect(planAlerts(base({ sentToday: new Map([["u1", 50]]) })).tasks).toEqual([]);
  });
});

describe("formatAlert", () => {
  it("includes market, price, estimate, gap, one line of why, link and disclaimer", () => {
    const m = formatAlert(sig(), mk({ question: "Will X happen?" }), "https://edge.example/");
    expect(m.text).toContain("Will X happen?");
    expect(m.text).toContain("Market price: 40.0%");
    expect(m.text).toContain("Our estimate: 50.0%");
    expect(m.text).toContain("+10.0 pts");
    expect(m.text).toContain("Why: The best asks add up to 90%.");
    expect(m.text).not.toContain("Second sentence");
    expect(m.text).toContain("https://edge.example/market/m1");
    expect(m.text).toContain(DISCLAIMER_SHORT);
    expect(m.short.length).toBeLessThanOrEqual(300);
    expect(m.short).toContain("not advice");
  });

  it("refuses advice-like wording", () => {
    expect(() => formatAlert(sig({ rationale: "You should buy now." }), null, "https://x")).toThrow();
  });
});
