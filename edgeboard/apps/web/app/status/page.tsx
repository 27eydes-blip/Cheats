import { healthReport } from "@/lib/health";
import { env } from "@/lib/env";
import { ago } from "@/lib/format";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Status · EdgeBoard" };

const BADGE = { ok: ["✓", "text-up"], stale: ["⚠", "text-warn"], failing: ["✕", "text-down"], never: ["–", "text-dim"] } as const;
const LABEL: Record<string, string> = { markets: "Market metadata (Gamma)", prices: "Price snapshots", books: "Order books (CLOB)", trades: "Trades (Data API)", news: "News feeds", signals: "Newest signal" };
const dur = (s: number) => (s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`);

export default async function StatusPage() {
  const r = await healthReport(await getStore());
  const now = Date.parse(r.at);
  const overall = r.status === "ok" ? ["✓ All systems normal", "text-up"] : r.status === "degraded" ? ["⚠ Degraded: some data is delayed", "text-warn"] : ["✕ No market data", "text-down"];
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="text-xl font-semibold">Status</h1>
      <p className={`panel p-3 font-medium ${overall[1]}`}>{overall[0]}</p>
      {env.demoMode && <p className="panel p-3 text-sm text-muted">Demo mode: fixture data is frozen at a fixed time, so feeds read as stale here. That&apos;s expected.</p>}
      {env.signalsPaused && <p className="panel border-down/40 p-3 text-sm text-down">✕ Signal generation and alerts are paused by an operator (kill switch). Ingestion continues.</p>}
      <section className="panel overflow-x-auto p-3">
        <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Data freshness</h2>
        <table className="w-full text-sm"><thead className="text-xs text-muted"><tr><th className="text-left">feed</th><th className="text-left">state</th><th className="text-right">newest</th><th className="text-right">stale after</th></tr></thead>
          <tbody>{r.data.map((d) => <tr key={d.kind} className="border-t border-line"><td className="py-1">{LABEL[d.kind]}</td><td className={BADGE[d.state][1]}>{BADGE[d.state][0]} {d.state}</td><td className="num text-right">{d.latest ? ago(d.latest, now) : "—"}</td><td className="num text-right text-dim">{dur(d.maxAgeSec)}</td></tr>)}</tbody></table>
      </section>
      <section className="panel overflow-x-auto p-3">
        <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Worker jobs</h2>
        <table className="w-full text-sm"><thead className="text-xs text-muted"><tr><th className="text-left">job</th><th className="text-left">state</th><th className="text-right">last run</th><th className="text-right">every</th><th className="text-left pl-3">last error</th></tr></thead>
          <tbody>{r.jobs.map((j) => <tr key={j.job} className="border-t border-line"><td className="num py-1">{j.job}</td><td className={BADGE[j.state][1]}>{BADGE[j.state][0]} {j.state}</td><td className="num text-right">{j.lastRun ? ago(j.lastRun, now) : "—"}</td><td className="num text-right text-dim">{dur(j.expectedEverySec)}</td><td className="pl-3 text-xs text-dim">{j.error?.slice(0, 120) ?? ""}</td></tr>)}</tbody></table>
      </section>
      <section className="panel p-3 text-sm">
        <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Dead-letter queue</h2>
        {r.deadLetters.length ? <ul className="space-y-1 text-xs">{r.deadLetters.map((d) => <li key={d.id}><span className="num">{d.job}</span> · {ago(d.createdAt, now)} · {d.attempts} attempts · <span className="text-dim">{d.error.slice(0, 140)}</span></li>)}</ul> : <p className="text-muted">Empty.</p>}
      </section>
      <p className="text-xs text-dim">Data comes from Polymarket&apos;s public APIs and may lag the exchange. If a feed is stale, signals that depend on it may be missing or late.</p>
    </div>
  );
}
