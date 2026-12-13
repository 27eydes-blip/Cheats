#!/usr/bin/env tsx
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { MemoryStore, fetchTransport, recordingTransport, type CassetteEntry } from "@edgeboard/core";
import { loadConfig, loadRootEnv } from "./config.js";
import { createContext, type WorkerContext } from "./context.js";
import { SYNTHETIC_NOW } from "./fixtures/synthetic.js";
import { ingestOnce, selectSnapshotMarkets, snapshotOnce, watchedMarketIds } from "./jobs/ingest.js";
import { startLiveBooks } from "./jobs/liveBooks.js";
import { runJob } from "./jobs/runner.js";
import { runSignals } from "./jobs/signals.js";
import { ingestNews } from "./jobs/news.js";
import { runOutcomes } from "./jobs/outcomes.js";
import { computeTrackRecord, runBacktest } from "@edgeboard/core";
import { SYNTHETIC_FEED_URL } from "./fixtures/synthetic.js";
import { NEWS_SOURCES } from "@edgeboard/core";
import { AnthropicEstimator } from "./llm.js";
import { buildSenders, logSenders } from "./alerts/senders.js";
import { dispatchAlerts } from "./jobs/alerts.js";
import { initSentry, startHealthServer } from "./ops.js";

const USAGE = `edgeboard worker

  ingest [--once]        Gamma metadata + order books (top/watched) + trades; prints counts
  snapshot [--once]      Order books for top-volume and watched markets only
  signals [--once]       Run all signal detectors + engine (dedupe, cooldown, expiry)
  outcomes [--once]      Resolve markets, score signals, wallet stats, calibration, auto-disable
  track-record           Print the track record (all time, 30d, 90d) as JSON
  backtest [--days N]    Replay stored snapshots through snapshot-based detectors and score them
  news [--once]          Fetch RSS/official feeds (packages/core/src/sources.ts), dedupe, enrich, store
  alerts [--dry-run]     Match open signals to user alert prefs and send (dry-run logs instead)
  record-fixtures        Record a live cassette to fixtures/recorded/cassette.json (needs network)
  seed                   Offline demo: replay synthetic fixtures into data/demo-store.json
  run                    Long-running interval loop (all jobs)

Env: see .env.example. DEMO_MODE=1 replays fixtures with no network.`;

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const once = rest.includes("--once");
  loadRootEnv();
  const config = loadConfig();
  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(USAGE);
    return 0;
  }

  if (cmd === "record-fixtures") {
    const sink: CassetteEntry[] = [];
    const ctx = await createContext({ ...config, DEMO_MODE: false }, { transport: recordingTransport(fetchTransport, sink), store: new MemoryStore() });
    const counts = await ingestOnce(withLimits(ctx), { snapshotTopN: 20, tradesTopN: 5, maxEventPages: 1 });
    const out = resolve("fixtures/recorded/cassette.json");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(sink, null, 1));
    console.log(JSON.stringify({ recorded: sink.length, file: out, counts }, null, 2));
    return 0;
  }

  const demo = cmd === "seed" || config.DEMO_MODE;
  const ctx = await createContext({ ...config, DEMO_MODE: demo }, demo ? { now: () => new Date(SYNTHETIC_NOW) } : {});
  try {
    switch (cmd) {
      case "ingest": {
        const counts = await ingestOnce(withLimits(ctx), opts(ctx));
        await ctx.store.recordJobRun({ job: "ingest", startedAt: ctx.now().toISOString(), finishedAt: new Date().toISOString(), ok: true, counts: { ...counts }, error: null });
        console.log(JSON.stringify({ mode: ctx.mode, ...counts, totals: await ctx.store.counts() }, null, 2));
        if (!once) ctx.log.info("tip: use `run` for the interval loop");
        return 0;
      }
      case "snapshot": {
        const counts = await snapshotOnce(withLimits(ctx), opts(ctx));
        console.log(JSON.stringify({ mode: ctx.mode, ...counts }, null, 2));
        return 0;
      }
      case "outcomes": {
        const counts = await runOutcomes({ gamma: ctx.gamma, store: ctx.store, log: ctx.log, now: ctx.now });
        console.log(JSON.stringify({ mode: ctx.mode, ...counts }, null, 2));
        return 0;
      }
      case "track-record": {
        const sigs = await ctx.store.listSignals();
        const now = ctx.now();
        console.log(JSON.stringify({ all: computeTrackRecord(sigs, now), d30: computeTrackRecord(sigs, now, 30), d90: computeTrackRecord(sigs, now, 90) }, null, 2));
        return 0;
      }
      case "backtest": {
        const i = rest.indexOf("--days");
        const days = i >= 0 ? Number(rest[i + 1]) : 30;
        const to = ctx.now();
        const from = new Date(to.getTime() - days * 86_400_000);
        const r = runBacktest({
          events: await ctx.store.listEvents(),
          markets: await ctx.store.listMarkets(),
          snapshots: await ctx.store.priceSnapshotsBetween(from.toISOString(), to.toISOString()),
          appUrl: ctx.config.PUBLIC_APP_URL,
        });
        const summary = r.trackRecord.byType.filter((t) => r.evaluatedTypes.includes(t.type));
        console.log(JSON.stringify({ window: { from, to }, steps: r.steps, signals: r.signals.length, byType: summary, notes: r.notes }, null, 2));
        return 0;
      }
      case "news": {
        const counts = await ingestNews(newsDeps(ctx));
        console.log(JSON.stringify({ mode: ctx.mode, ...counts }, null, 2));
        return 0;
      }
      case "signals": {
        const counts = await runSignals(signalDeps(ctx));
        console.log(JSON.stringify({ mode: ctx.mode, ...counts }, null, 2));
        return 0;
      }
      case "alerts": {
        const counts = await dispatchAlerts(alertDeps(ctx, rest.includes("--dry-run")));
        console.log(JSON.stringify({ mode: ctx.mode, ...counts }, null, 2));
        return 0;
      }
      case "seed": {
        if (ctx.store instanceof MemoryStore) ctx.store.data = (await import("@edgeboard/core")).emptyData();
        const counts = await ingestOnce(withLimits(ctx), opts(ctx));
        await ctx.store.recordJobRun({ job: "ingest", startedAt: SYNTHETIC_NOW, finishedAt: SYNTHETIC_NOW, ok: true, counts: { ...counts }, error: null });
        const news = await ingestNews(newsDeps(ctx));
        const sig = await runSignals({ ...signalDeps(ctx), llm: null });
        const outcomes = await runOutcomes({ gamma: ctx.gamma, store: ctx.store, log: ctx.log, now: ctx.now }, { closedPages: 1 });
        const alerts = await dispatchAlerts(alertDeps(ctx, true));
        for (const [job, c] of [["snapshot", { bookSnapshots: counts.bookSnapshots }], ["news", news], ["signals", sig], ["outcomes", outcomes], ["alerts", alerts]] as const) {
          await ctx.store.recordJobRun({ job, startedAt: SYNTHETIC_NOW, finishedAt: SYNTHETIC_NOW, ok: true, counts: { ...(c as Record<string, number>) }, error: null });
        }
        console.log(JSON.stringify({ mode: "demo (synthetic fixtures)", ...counts, news, signals: sig, outcomes }, null, 2));
        return 0;
      }
      case "run":
        return await runLoop(ctx);
      default:
        console.error(`Unknown command: ${cmd}\n\n${USAGE}`);
        return 2;
    }
  } finally {
    await ctx.store.close();
  }
}

function withLimits(ctx: WorkerContext) {
  return { gamma: ctx.gamma, clob: ctx.clob, data: ctx.data, store: ctx.store, log: ctx.log, now: ctx.now, walletSalt: ctx.config.WALLET_HASH_SALT };
}
export function signalDeps(ctx: WorkerContext) {
  const llm = ctx.config.ANTHROPIC_API_KEY ? new AnthropicEstimator(ctx.config.ANTHROPIC_MODEL, ctx.log) : null;
  return { store: ctx.store, log: ctx.log, now: ctx.now, appUrl: ctx.config.PUBLIC_APP_URL, paused: ctx.config.SIGNALS_PAUSED, llm };
}
function alertDeps(ctx: WorkerContext, dryRun = false) {
  // Fixture/demo mode never sends real messages.
  const senders = dryRun || ctx.mode === "fixture" ? logSenders((l) => ctx.log.info(l)) : buildSenders(ctx.config);
  return { store: ctx.store, log: ctx.log, now: ctx.now, appUrl: ctx.config.PUBLIC_APP_URL, paused: ctx.config.SIGNALS_PAUSED, senders };
}
function newsDeps(ctx: WorkerContext) {
  // In fixture mode only the synthetic feed exists in the cassette.
  const sources = ctx.mode === "fixture" ? NEWS_SOURCES.filter((s) => s.url === SYNTHETIC_FEED_URL) : undefined;
  return { http: ctx.http, store: ctx.store, log: ctx.log, now: ctx.now, ...(sources ? { sources } : {}) };
}
function opts(ctx: WorkerContext) {
  return { snapshotTopN: ctx.config.SNAPSHOT_TOP_N, tradesTopN: ctx.config.TRADES_TOP_N };
}

async function runLoop(ctx: WorkerContext): Promise<number> {
  const deps = withLimits(ctx);
  const jobs: { name: string; everySec: number; fn: () => Promise<Record<string, number>> }[] = [
    { name: "ingest", everySec: ctx.config.INGEST_INTERVAL_SEC, fn: async () => ({ ...(await ingestOnce(deps, opts(ctx))) }) },
    { name: "snapshot", everySec: ctx.config.SNAPSHOT_INTERVAL_SEC, fn: async () => ({ ...(await snapshotOnce(deps, opts(ctx))) }) },
    { name: "news", everySec: ctx.config.NEWS_INTERVAL_SEC, fn: () => ingestNews(newsDeps(ctx)) },
    { name: "outcomes", everySec: ctx.config.OUTCOMES_INTERVAL_SEC, fn: () => runOutcomes({ gamma: ctx.gamma, store: ctx.store, log: ctx.log, now: ctx.now }) },
    { name: "signals", everySec: ctx.config.SIGNALS_INTERVAL_SEC, fn: () => runSignals(signalDeps(ctx)) },
    { name: "alerts", everySec: ctx.config.ALERTS_INTERVAL_SEC, fn: () => dispatchAlerts(alertDeps(ctx)) },
  ];
  const next = new Map(jobs.map((j) => [j.name, 0]));
  const report = await initSentry(ctx.config.SENTRY_DSN, ctx.log);
  const health = ctx.config.HEALTH_PORT > 0 ? startHealthServer(ctx.store, ctx.config.HEALTH_PORT, ctx.log) : null;
  if (ctx.config.SIGNALS_PAUSED) ctx.log.warn("SIGNALS_PAUSED=1: signal generation and alerts are paused; ingestion continues");
  // Live WebSocket books for watched + top markets; re-subscribed every ingest interval so new watches are picked up.
  const live: { current: { stop: () => void } | null } = { current: null };
  const refreshLive = async () => {
    if (!ctx.config.WS_ENABLED || ctx.mode === "fixture") return;
    const markets = await ctx.store.listMarkets({ status: ["active"] });
    const set = selectSnapshotMarkets(markets, await watchedMarketIds(ctx.store), Math.min(ctx.config.SNAPSHOT_TOP_N, 100));
    live.current?.stop();
    live.current = startLiveBooks({ store: ctx.store, log: ctx.log, markets: set });
  };
  let stopping = false;
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  ctx.log.info("worker loop started", { jobs: jobs.map((j) => j.name) });
  while (!stopping) {
    const t = Date.now();
    for (const j of jobs) {
      if (stopping || t < (next.get(j.name) ?? 0)) continue;
      const r = await runJob(j.name, ctx.store, ctx.log, j.fn);
      if (j.name === "ingest" && r.ok) await refreshLive().catch((e) => ctx.log.warn("live books refresh failed", { error: String(e) }));
      if (!r.ok && report) report(new Error(`job ${j.name} failed: ${r.error}`), { job: j.name });
      if (ctx.store instanceof MemoryStore) ctx.store.flush();
      next.set(j.name, Date.now() + j.everySec * 1000);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  health?.close();
  live.current?.stop();
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]).endsWith("cli.ts");
if (isMain) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
