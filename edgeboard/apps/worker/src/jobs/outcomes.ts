import {
  buildCalibrationTable,
  computeTrackRecord,
  computeWalletStats,
  judgeSignalTypes,
  normalizeEvent,
  normalizeMarket,
  scoreSignal,
  type GammaClient,
  type MarketRecord,
  type PriceSnapshot,
  type SignalType,
  type Store,
} from "@edgeboard/core";
import type { Logger } from "../log.js";
import { SETTING_CALIBRATION, SETTING_DISABLED_TYPES } from "./signals.js";

export const SETTING_VERDICTS = "signal_type_verdicts";

export interface OutcomeDeps {
  gamma: GammaClient;
  store: Store;
  log: Logger;
  now: () => Date;
}

/**
 * Detect resolved markets, score signals, refresh wallet stats, rebuild the
 * longshot calibration table, and auto-disable signal types that don't hold up.
 */
export async function runOutcomes(deps: OutcomeDeps, opts: { closedPages?: number; autoDisable?: boolean } = {}): Promise<Record<string, number>> {
  const now = deps.now();
  const nowIso = now.toISOString();
  const counts: Record<string, number> = { closedEvents: 0, closedMarkets: 0, newlyResolved: 0, scored: 0 };

  // 1. Pull recently closed events (highest volume first) and upsert their final state.
  const before = new Map((await deps.store.listMarkets()).map((m) => [m.id, m.status]));
  for (let page = 0; page < (opts.closedPages ?? 5); page++) {
    const res = await deps.gamma.listClosedEventsPage({ limit: 100, offset: page * 100 });
    const evs = res.events.map((e) => normalizeEvent(e.event));
    const ms: MarketRecord[] = [];
    res.events.forEach((e, i) => {
      for (const m of e.markets) ms.push(normalizeMarket(m, evs[i]!, nowIso));
    });
    await deps.store.upsertEvents(evs);
    await deps.store.upsertMarkets(ms);
    counts.closedEvents! += evs.length;
    counts.closedMarkets! += ms.length;
    counts.newlyResolved! += ms.filter((m) => m.status === "resolved" && before.get(m.id) !== "resolved").length;
    if (res.rawCount < 100) break;
  }

  // 2. Score every unscored signal whose market (or event set) has resolved.
  const markets = await deps.store.listMarkets();
  const byId = new Map(markets.map((m) => [m.id, m]));
  const unscored = (await deps.store.listSignals()).filter((s) => s.outcome === null);
  for (const s of unscored) {
    const m = byId.get(s.marketId);
    if (!m) continue;
    const legs = s.type === "NEG_RISK_SUM" ? markets.filter((x) => x.eventId === s.eventId) : [];
    const sc = scoreSignal(s, m, legs);
    if (!sc) continue;
    await deps.store.updateSignal(s.id, { outcome: sc.outcome, brier: sc.brier, marketBrier: sc.marketBrier, realizedGap: sc.realizedGap, status: "resolved", updatedAt: nowIso });
    counts.scored!++;
  }

  // 3. Wallet behaviour from our own stored public trades on resolved markets.
  const resolved = new Map(markets.filter((m) => m.status === "resolved").map((m) => [m.id, m]));
  const trades = await deps.store.recentTrades(new Date(now.getTime() - 180 * 86_400_000).toISOString());
  const stats = computeWalletStats(trades, resolved);
  await deps.store.upsertWalletStats(stats);
  counts.walletStats = stats.length;

  // 4. Longshot calibration from our own resolved markets' near-close prices.
  const hist = new Map<string, PriceSnapshot[]>();
  for (const m of resolved.values()) {
    if (!m.closeTime) continue;
    hist.set(m.id, await deps.store.priceHistory(m.id, new Date(Date.parse(m.closeTime) - 80 * 3_600_000).toISOString()));
  }
  const table = buildCalibrationTable([...resolved.values()], hist);
  await deps.store.setSetting(SETTING_CALIBRATION, table);
  counts.calibrationSamples = table.samples;
  counts.calibrationBucketsEnabled = table.buckets.filter((b) => b.miscalibrated).length;

  // 5. Disable signal types that don't hold up on real outcomes (and re-enable ones that recover).
  const tr = computeTrackRecord(await deps.store.listSignals(), now, 90);
  const verdicts = judgeSignalTypes(tr);
  await deps.store.setSetting(SETTING_VERDICTS, { at: nowIso, verdicts });
  if (opts.autoDisable !== false) {
    const disabled: SignalType[] = verdicts.filter((v) => v.disable).map((v) => v.type);
    await deps.store.setSetting(SETTING_DISABLED_TYPES, disabled);
    counts.disabledTypes = disabled.length;
    for (const v of verdicts.filter((x) => x.disable)) deps.log.warn("signal type disabled", { type: v.type, reason: v.reason });
  }
  return counts;
}
