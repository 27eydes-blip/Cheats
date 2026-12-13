import Link from "next/link";
import { PLANS, visibleToPlan } from "@edgeboard/core";
import { SignalRow } from "@/components/SignalRow";
import { appNow } from "@/lib/clock";
import { getStore } from "@/lib/store";
import { DISCLAIMER_LONG } from "@edgeboard/core/disclaimer";

export const dynamic = "force-dynamic";

export default async function Landing() {
  const store = await getStore();
  const now = await appNow(store);
  // Public sample is always 15-minute delayed, whatever plan the visitor has.
  const sample = visibleToPlan(await store.listSignals({ statuses: ["open"], limit: 200 }), "free", now)
    .sort((a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0))
    .slice(0, 4);
  const markets = new Map((await store.listMarkets({ ids: sample.map((s) => s.marketId) })).map((m) => [m.id, m]));
  return (
    <div className="space-y-10">
      <section className="max-w-3xl space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">Where Polymarket prices differ from the evidence, and why.</h1>
        <p className="text-muted">
          EdgeBoard watches every active Polymarket market and flags ones whose price looks off: outcome sets that don&apos;t add up, related markets that contradict each other,
          news the price hasn&apos;t reacted to, unusual flow, thin books and risky resolution rules. Every signal comes with links you can check in 30 seconds.
        </p>
        <div className="panel border-warn/40 p-3 text-xs text-warn">
          <strong>Read this first.</strong> {DISCLAIMER_LONG} We publish every signal&apos;s outcome, including the bad ones, on the{" "}
          <Link href="/track-record" className="underline">track record</Link>.
        </div>
        <div className="flex gap-3">
          <Link href="/dashboard" className="btn">Open the dashboard</Link>
          <Link href="/track-record" className="btn-ghost">See how signals have done</Link>
        </div>
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold">Sample signals <span className="text-xs font-normal text-muted">(15-minute delay)</span></h2>
        <p className="mb-3 text-xs text-muted">Shown as published. A signal says the market price differs from our estimate; it is not a prediction that you will profit.</p>
        {sample.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {sample.map((s) => <SignalRow key={s.id} signal={s} market={markets.get(s.marketId) ?? null} now={now.getTime()} />)}
          </div>
        ) : (
          <p className="panel p-4 text-muted">No delayed signals to show right now.</p>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Pricing</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {(["free", "pro", "elite"] as const).map((p) => {
            const plan = PLANS[p];
            return (
              <div key={p} className="panel p-4">
                <div className="flex items-baseline justify-between">
                  <h3 className="font-semibold">{plan.name}</h3>
                  <span className="num text-lg">${plan.priceUsdMonthly}<span className="text-xs text-muted">/mo</span></span>
                </div>
                <ul className="mt-3 space-y-1 text-xs text-muted">
                  <li>{plan.delayMinutes ? `Signals delayed ${plan.delayMinutes} minutes` : "Real-time signals"}</li>
                  <li>{plan.watchlistLimit === null ? "Unlimited watchlist" : `Watchlist up to ${plan.watchlistLimit} markets`}</li>
                  <li>{plan.channels.length ? `Alerts: ${plan.channels.join(", ")}` : "No push alerts"}</li>
                  {plan.apiAccess && <li>API access and CSV export</li>}
                </ul>
                <Link href="/billing" className="btn-ghost mt-4 inline-block">{p === "free" ? "Start free" : `Choose ${plan.name}`}</Link>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-dim">Paying for a plan buys faster information and tools, not better odds. No plan includes trading or advice.</p>
      </section>
    </div>
  );
}
