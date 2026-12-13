import { randomUUID } from "node:crypto";
import { formatAlert, planAlerts, type AlertChannel, type MarketRecord, type Store } from "@edgeboard/core";
import { SendError, type Sender } from "../alerts/senders.js";
import type { Logger } from "../log.js";

export interface AlertDeps {
  store: Store;
  log: Logger;
  now: () => Date;
  appUrl: string;
  senders: Partial<Record<AlertChannel, Sender>>;
  paused: boolean;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Match open signals to user preferences, respect plan channels, quiet hours
 * and daily caps, send, and log every attempt in alerts_sent. A signal is
 * never sent twice to the same user+channel. Permanent failures go to the
 * dead-letter table; transient ones are retried twice, then picked up on the
 * next run (a failed row doesn't block a later successful send).
 */
export async function dispatchAlerts(deps: AlertDeps): Promise<Record<string, number>> {
  if (deps.paused) {
    deps.log.warn("alerts paused by SIGNALS_PAUSED");
    return { paused: 1 };
  }
  const now = deps.now();
  const since = new Date(now.getTime() - 3 * 3_600_000).toISOString();
  const signals = await deps.store.listSignals({ statuses: ["open"], createdAfter: since, limit: 500 });
  if (!signals.length) return { signals: 0, sent: 0, failed: 0 };
  const users = await deps.store.listUsers();
  const watchlists = new Map<string, Set<string>>();
  const alreadySent = new Set<string>();
  const sentToday = new Map<string, number>();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  for (const u of users) {
    watchlists.set(u.id, new Set(await deps.store.watchlist(u.id)));
    const hist = await deps.store.alertsFor(u.id, 2000);
    const today = new Set<string>();
    for (const a of hist) {
      if (a.status !== "sent") continue;
      alreadySent.add(`${a.userId}|${a.signalId}|${a.channel}`);
      if (a.sentAt >= dayAgo) today.add(a.signalId);
    }
    sentToday.set(u.id, today.size);
  }
  const { tasks, skipped } = planAlerts({ signals, users, watchlists, alreadySent, sentToday, now });
  const markets = new Map<string, MarketRecord>();
  for (const m of await deps.store.listMarkets({ ids: [...new Set(tasks.map((t) => signals.find((s) => s.id === t.signalId)!.marketId))] })) markets.set(m.id, m);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let sent = 0;
  let failed = 0;
  let noSender = 0;
  for (const t of tasks) {
    const s = signals.find((x) => x.id === t.signalId)!;
    const sender = deps.senders[t.channel];
    if (!sender) {
      noSender++;
      continue;
    }
    // Double-check right before sending: another worker may have sent it meanwhile.
    if (await deps.store.alertAlreadySent(t.userId, t.signalId, t.channel)) continue;
    const msg = formatAlert(s, markets.get(s.marketId) ?? null, deps.appUrl);
    let err: SendError | Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await sender.send(t.destination, msg);
        err = null;
        break;
      } catch (e) {
        err = e instanceof Error ? e : new Error(String(e));
        if (err instanceof SendError && !err.retryable) break;
        if (attempt < 2) await sleep(1000 * 2 ** attempt);
      }
    }
    const at = new Date().toISOString();
    if (!err) {
      sent++;
      await deps.store.recordAlert({ userId: t.userId, signalId: t.signalId, channel: t.channel, sentAt: at, status: "sent", error: null });
    } else {
      failed++;
      const error = err.message.slice(0, 300);
      await deps.store.recordAlert({ userId: t.userId, signalId: t.signalId, channel: t.channel, sentAt: at, status: "failed", error });
      if (!(err instanceof SendError) || !err.retryable) {
        await deps.store.pushDeadLetter({ id: randomUUID(), job: `alert:${t.channel}`, payload: { userId: t.userId, signalId: t.signalId }, error, attempts: 3, createdAt: at });
      }
      deps.log.warn("alert send failed", { channel: t.channel, signalId: t.signalId, error });
    }
  }
  return { signals: signals.length, tasks: tasks.length, sent, failed, noSender, ...Object.fromEntries(Object.entries(skipped).map(([k, v]) => [`skip_${k}`, v])) };
}
