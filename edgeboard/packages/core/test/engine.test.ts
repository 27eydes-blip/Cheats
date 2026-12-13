import { describe, expect, it } from "vitest";
import { planSignals, summarizeActions } from "../src/signals/engine.js";
import type { Signal, SignalDraft } from "../src/types.js";
import { NOW, mk } from "./helpers.js";

const draft = (over: Partial<SignalDraft> = {}): SignalDraft => ({
  type: "NEG_RISK_SUM",
  marketId: "m1",
  eventId: "e1",
  marketProb: 0.93,
  modelProb: 1,
  gap: 0.07,
  direction: "up",
  confidence: 0.7,
  rationale: "r",
  evidence: [{ kind: "market_data", label: "x", url: "https://x" }],
  dedupeKey: "NEG_RISK_SUM:e1:under",
  ...over,
});
const signal = (over: Partial<Signal> = {}): Signal => ({
  ...draft(),
  id: "s1",
  createdAt: new Date(NOW.getTime() - 3600_000).toISOString(),
  updatedAt: new Date(NOW.getTime() - 3600_000).toISOString(),
  status: "open",
  outcome: null,
  brier: null,
  marketBrier: null,
  realizedGap: null,
  expiredAt: null,
  ...over,
});
const base = { now: NOW, recentClosed: [] as Signal[], evaluatedTypes: new Set(["NEG_RISK_SUM"] as const), disabledTypes: new Set<never>(), markets: new Map([["m1", mk()]]) };

describe("signal engine", () => {
  it("creates new signals and dedupes within a run", () => {
    const a = planSignals({ ...base, open: [], drafts: [draft(), draft({ gap: 0.09 })] });
    expect(summarizeActions(a)).toMatchObject({ created: 1 });
    expect(a[0]!.kind === "create" && a[0]!.signal.gap).toBe(0.09);
  });

  it("updates an open signal with the same key instead of duplicating", () => {
    const a = planSignals({ ...base, open: [signal()], drafts: [draft({ gap: 0.05 })] });
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: "update", id: "s1", patch: { gap: 0.05 } });
  });

  it("expires when the gap closes (type evaluated, key not seen)", () => {
    const a = planSignals({ ...base, open: [signal()], drafts: [] });
    expect(a).toEqual([{ kind: "expire", id: "s1", reason: "gap closed" }]);
  });

  it("does not expire types that weren't evaluated this run", () => {
    const a = planSignals({ ...base, evaluatedTypes: new Set(), open: [signal()], drafts: [] });
    expect(a).toEqual([]);
  });

  it("expires when the market resolves", () => {
    const a = planSignals({ ...base, markets: new Map([["m1", mk({ status: "resolved" })]]), open: [signal()], drafts: [draft()] });
    expect(a.some((x) => x.kind === "expire" && x.reason === "market closed")).toBe(true);
  });

  it("respects cooldowns unless the gap grows", () => {
    const closed = signal({ status: "expired", expiredAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(), gap: 0.07 });
    expect(summarizeActions(planSignals({ ...base, open: [], recentClosed: [closed], drafts: [draft({ gap: 0.075 })] }))).toMatchObject({ skipped: 1, created: 0 });
    expect(summarizeActions(planSignals({ ...base, open: [], recentClosed: [closed], drafts: [draft({ gap: 0.1 })] }))).toMatchObject({ created: 1 });
    const old = signal({ status: "expired", expiredAt: new Date(NOW.getTime() - 5 * 3600_000).toISOString() });
    expect(summarizeActions(planSignals({ ...base, open: [], recentClosed: [old], drafts: [draft()] }))).toMatchObject({ created: 1 });
  });

  it("skips disabled types", () => {
    const a = planSignals({ ...base, disabledTypes: new Set(["NEG_RISK_SUM"]), open: [], drafts: [draft()] });
    expect(a[0]).toMatchObject({ kind: "skip", reason: "type disabled by calibration" });
  });

  it("expires NEWS_LAG when the market reaches our estimate or on TTL", () => {
    const nl = signal({ id: "n", type: "NEWS_LAG", dedupeKey: "NEWS_LAG:m1:up", modelProb: 0.5 });
    expect(planSignals({ ...base, open: [nl], drafts: [] })).toEqual([{ kind: "expire", id: "n", reason: "gap closed" }]);
    const far = signal({ id: "n2", type: "NEWS_LAG", dedupeKey: "NEWS_LAG:m1:up", modelProb: 0.8, createdAt: "2026-12-01T00:00:00Z" });
    expect(planSignals({ ...base, open: [far], drafts: [] })).toEqual([{ kind: "expire", id: "n2", reason: "ttl" }]);
  });
});
