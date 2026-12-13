import Link from "next/link";
import { MIN_SAMPLE, computeTrackRecord, type TypeVerdict } from "@edgeboard/core";
import { CalibrationChart } from "@/components/CalibrationChart";
import { TYPE_LABEL, pct, pts } from "@/lib/format";
import { SETTING_DISABLED_TYPES, SETTING_VERDICTS } from "@/lib/settings";
import { appNow } from "@/lib/clock";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Track record · EdgeBoard" };

const WINDOWS = [
  ["30", 30],
  ["90", 90],
  ["all", null],
] as const;

export default async function TrackRecordPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const { w = "90" } = await searchParams;
  const win = WINDOWS.find(([k]) => k === w) ?? WINDOWS[1];
  const store = await getStore();
  const now = await appNow(store);
  const [signals, verdicts, disabled] = await Promise.all([
    store.listSignals({ limit: 100_000 }),
    store.getSetting<{ at: string; verdicts: TypeVerdict[] }>(SETTING_VERDICTS),
    store.getSetting<string[]>(SETTING_DISABLED_TYPES),
  ]);
  const tr = computeTrackRecord(signals, now, win[1]);
  const fmt3 = (x: number | null) => (x === null ? "—" : x.toFixed(3));
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold">Track record</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Every signal we have ever published is logged with its outcome. These numbers are computed live from that log, including the types that are doing badly. Nothing here is a promise of future results, and a positive history does not mean any single signal is right.
        </p>
        <nav className="mt-3 flex gap-2 text-sm">
          {WINDOWS.map(([k]) => (
            <Link key={k} href={`/track-record?w=${k}`} className={`chip ${k === win[0] ? "bg-accent/20 text-accent" : ""}`} aria-current={k === win[0] ? "page" : undefined}>{k === "all" ? "All time" : `${k} days`}</Link>
          ))}
        </nav>
      </header>

      {!tr.enoughData && (
        <div className="panel border-warn/40 p-3 text-sm">
          <strong className="text-warn">⚠ Not enough data yet.</strong> {tr.totals.scored} scored signal{tr.totals.scored === 1 ? "" : "s"} in this window; we need at least {MIN_SAMPLE} before any of these numbers mean much. Treat everything below as anecdote.
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-4">
        {[
          ["Signals", tr.totals.signals],
          ["Still open", tr.totals.open],
          ["Market resolved", tr.totals.resolved],
          ["Scored", tr.totals.scored],
        ].map(([k, v]) => (
          <div key={k} className="panel p-3"><p className="text-xs text-muted">{k}</p><p className="num text-2xl">{v}</p></div>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="panel p-3">
          <h2 className="text-xs font-semibold uppercase text-muted">Calibration (probability signals)</h2>
          {tr.calibration.length ? <CalibrationChart points={tr.calibration} /> : <p className="mt-2 text-sm text-muted">No resolved probability estimates yet.</p>}
          <p className="mt-2 text-xs text-muted num">Our Brier {fmt3(tr.overallBrier)} vs market price Brier {fmt3(tr.overallMarketBrier)} on the same signals (lower is better). {tr.overallBrier !== null && tr.overallMarketBrier !== null && (tr.overallBrier > tr.overallMarketBrier ? <span className="text-down">▼ worse than just trusting the market</span> : <span className="text-up">▲ better than the market price</span>)}</p>
          {tr.calibration.length > 0 && (
            <table className="mt-2 w-full text-xs num"><thead className="text-muted"><tr><th className="text-left">bin</th><th className="text-right">n</th><th className="text-right">est.</th><th className="text-right">happened</th></tr></thead>
              <tbody>{tr.calibration.map((c) => <tr key={c.bin[0]}><td>{Math.round(c.bin[0] * 100)}–{Math.round(c.bin[1] * 100)}%</td><td className="text-right">{c.n}</td><td className="text-right">{pct(c.meanPredicted)}</td><td className="text-right">{pct(c.observed)}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="panel overflow-x-auto p-3 lg:col-span-2">
          <h2 className="text-xs font-semibold uppercase text-muted">By signal type</h2>
          <table className="mt-2 w-full text-xs num">
            <thead className="text-muted"><tr><th className="text-left">type</th><th className="text-right">n</th><th className="text-right">scored</th><th className="text-right">hit rate (95% CI)</th><th className="text-right">realized gap</th><th className="text-right">Brier / mkt</th><th className="text-left pl-3">status</th></tr></thead>
            <tbody>
              {tr.byType.map((t) => {
                const off = (disabled ?? []).includes(t.type);
                const v = verdicts?.verdicts.find((x) => x.type === t.type);
                return (
                  <tr key={t.type} className="border-t border-line">
                    <td className="py-1 font-sans">{TYPE_LABEL[t.type]}<span className="block text-[10px] text-dim">{t.kind}</span></td>
                    <td className="text-right">{t.total}</td>
                    <td className="text-right">{t.scored}</td>
                    <td className="text-right">{t.kind === "warning" ? <span className="text-dim">n/a</span> : t.hitRate === null ? "—" : <>{pct(t.hitRate, 0)} <span className="text-dim">({pct(t.hitRateCi![0], 0)}–{pct(t.hitRateCi![1], 0)})</span></>}</td>
                    <td className={`text-right ${t.meanRealizedGap === null ? "" : t.meanRealizedGap >= 0 ? "text-up" : "text-down"}`}>{t.meanRealizedGap === null ? "—" : `${t.meanRealizedGap >= 0 ? "▲" : "▼"} ${pts(t.meanRealizedGap)}`}</td>
                    <td className="text-right">{fmt3(t.meanBrier)} / {fmt3(t.meanMarketBrier)}</td>
                    <td className="pl-3 font-sans">{off ? <span className="text-down">✕ disabled</span> : t.enoughData ? "active" : <span className="text-dim">active · not enough data</span>}{v && <span className="block text-[10px] text-dim">{v.reason}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">
            <strong>How we score.</strong> Hit = the market price moved toward our side (or the market resolved our way) by the time we closed the signal. Realized gap = that move in percentage points from the executable price at signal time (ask to buy, bid to sell), so spread is already paid. Brier is only computed for signals that state a probability. Warning types (fragile books, resolution risk, unusual flow) describe risk, not direction, so they get no hit rate. A type is switched off automatically once it has {30}+ scored signals and does worse than the market price or has a hit-rate interval entirely below 50%.
          </p>
        </div>
      </section>
    </div>
  );
}
