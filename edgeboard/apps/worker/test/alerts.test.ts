import { describe, expect, it } from "vitest";
import { MemoryStore, type AlertMessage, type Signal, type UserRecord } from "@edgeboard/core";
import { buildSenders, SendError, type FetchLike, type Sender } from "../src/alerts/senders.js";
import { loadConfig } from "../src/config.js";
import { dispatchAlerts } from "../src/jobs/alerts.js";
import { silentLogger } from "../src/log.js";

const NOW = new Date("2026-12-13T12:00:00Z");

const signal = (id: string): Signal => ({
  id, type: "NEG_RISK_SUM", marketId: "m1", eventId: "e1", marketProb: 0.4, modelProb: 0.5, gap: 0.1, direction: "up", confidence: 0.8,
  rationale: "Asks sum to 90%.", evidence: [], dedupeKey: id, createdAt: "2026-12-13T11:55:00Z", updatedAt: "2026-12-13T11:55:00Z",
  status: "open", outcome: null, brier: null, marketBrier: null, realizedGap: null, expiredAt: null,
});

const user: UserRecord = {
  id: "u1", email: "u@example.com", plan: "pro", timezone: "UTC", quietStart: null, quietEnd: null,
  channels: { email: "u@example.com", discord: "https://discord.com/api/webhooks/1/abc" }, alertTypes: [], minGap: 0.05, minConfidence: 0.5, watchlistOnly: false, stripeCustomerId: null,
};

async function setup() {
  const store = new MemoryStore();
  await store.upsertUser(user);
  await store.insertSignal(signal("s1"));
  return store;
}

const recorder = () => {
  const sent: { dest: string; msg: AlertMessage }[] = [];
  const s: Sender = { send: async (dest, msg) => void sent.push({ dest, msg }) };
  return { s, sent };
};

describe("alert dispatcher", () => {
  it("sends once per user, signal and channel, and logs it", async () => {
    const store = await setup();
    const email = recorder();
    const discord = recorder();
    const deps = { store, log: silentLogger, now: () => NOW, appUrl: "https://edge.example", senders: { email: email.s, discord: discord.s }, paused: false, sleep: async () => {} };
    const first = await dispatchAlerts(deps);
    expect(first).toMatchObject({ sent: 2, failed: 0 });
    expect(email.sent[0]!.msg.text).toContain("https://edge.example/market/m1");
    const again = await dispatchAlerts(deps);
    expect(again).toMatchObject({ sent: 0, skip_duplicate: 1 });
    expect((await store.alertsFor("u1")).filter((a) => a.status === "sent")).toHaveLength(2);
  });

  it("retries transient failures, dead-letters permanent ones, and honours the kill switch", async () => {
    const store = await setup();
    let calls = 0;
    const flaky: Sender = { send: async () => { if (++calls < 3) throw new SendError("HTTP 503", true); } };
    const broken: Sender = { send: async () => { throw new SendError("HTTP 404", false); } };
    const deps = { store, log: silentLogger, now: () => NOW, appUrl: "https://x", senders: { email: flaky, discord: broken }, paused: false, sleep: async () => {} };
    expect(await dispatchAlerts(deps)).toMatchObject({ sent: 1, failed: 1 });
    expect(calls).toBe(3);
    expect(await store.listDeadLetters()).toHaveLength(1);
    expect(await dispatchAlerts({ ...deps, paused: true })).toEqual({ paused: 1 });
  });
});

describe("senders", () => {
  const cfg = loadConfig({ RESEND_API_KEY: "re_test", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM_NUMBER: "+15550000000", ALERT_FROM_EMAIL: "a@x.com" });
  const msg: AlertMessage = { subject: "s", text: "t", short: "short", url: "u" };

  it("posts to fixed provider hosts and never to an unvalidated URL", async () => {
    const calls: { url: string; body: string }[] = [];
    const f: FetchLike = async (url, init) => (calls.push({ url, body: init.body }), { ok: true, status: 200, text: async () => "" });
    const s = buildSenders(cfg, f);
    await s.email!.send("u@example.com", msg);
    await s.sms!.send("+14155550100", msg);
    await expect(s.discord!.send("https://evil.example/api/webhooks/1/x", msg)).rejects.toThrow(/invalid discord/);
    await expect(s.sms!.send("12345", msg)).rejects.toThrow(/invalid phone/);
    expect(calls.map((c) => new URL(c.url).host)).toEqual(["api.resend.com", "api.twilio.com"]);
    expect(calls[1]!.body).toContain("Body=short");
    expect(s.telegram).toBeUndefined(); // not configured
  });

  it("marks 429/5xx retryable and 4xx permanent", async () => {
    const mk = (status: number): FetchLike => async () => ({ ok: false, status, text: async () => "x" });
    await expect(buildSenders(cfg, mk(429)).email!.send("a@b.co", msg)).rejects.toMatchObject({ retryable: true });
    await expect(buildSenders(cfg, mk(400)).email!.send("a@b.co", msg)).rejects.toMatchObject({ retryable: false });
  });
});
