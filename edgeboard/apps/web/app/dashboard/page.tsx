import Link from "next/link";
import { PLANS, SIGNAL_TYPES } from "@edgeboard/core";
import { AutoRefresh } from "@/components/AutoRefresh";
import { SignalRow } from "@/components/SignalRow";
import { getViewer } from "@/lib/auth";
import { loadFeed, parseFilters } from "@/lib/feed";
import { TYPE_LABEL } from "@/lib/format";
import { appNow } from "@/lib/clock";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const f = parseFilters(sp);
  const viewer = await getViewer();
  const plan = viewer.user?.plan ?? "free";
  const store = await getStore();
  const now = await appNow(store);
  const { rows, hiddenByDelay, categories } = await loadFeed(store, plan, f, now);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Live signals</h1>
        <span className="chip num">{rows.length} shown</span>
        {PLANS[plan].delayMinutes > 0 && (
          <span className="chip text-warn border-warn/40">
            {plan} plan: {PLANS[plan].delayMinutes}-min delay · {hiddenByDelay} newer hidden · <Link href="/billing" className="underline">upgrade</Link>
          </span>
        )}
        <span className="ml-auto"><AutoRefresh seconds={30} /></span>
      </div>

      <form className="panel grid grid-cols-2 gap-3 p-3 md:grid-cols-7" method="get">
        <fieldset className="col-span-2 md:col-span-7 flex flex-wrap gap-x-3 gap-y-1">
          <legend className="sr-only">Signal types</legend>
          {SIGNAL_TYPES.map((t) => (
            <label key={t} className="flex items-center gap-1 text-xs text-muted">
              <input type="checkbox" name="type" value={t} defaultChecked={f.types.includes(t)} /> {TYPE_LABEL[t]}
            </label>
          ))}
        </fieldset>
        <label className="text-xs text-muted">Category
          <select name="category" defaultValue={f.category ?? ""} className="input mt-1 w-full">
            <option value="">All</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted">Min gap (pts)<input name="minGap" type="number" step="0.5" min="0" defaultValue={f.minGap * 100 || ""} className="input num mt-1 w-full" /></label>
        <label className="text-xs text-muted">Min confidence (%)<input name="minConf" type="number" step="5" min="0" max="100" defaultValue={f.minConfidence * 100 || ""} className="input num mt-1 w-full" /></label>
        <label className="text-xs text-muted">Min liquidity ($)<input name="minLiq" type="number" step="1000" min="0" defaultValue={f.minLiquidity || ""} className="input num mt-1 w-full" /></label>
        <label className="text-xs text-muted">Sort
          <select name="sort" defaultValue={f.sort} className="input mt-1 w-full">
            <option value="newest">Newest</option>
            <option value="gap">Largest gap</option>
            <option value="confidence">Confidence</option>
            <option value="liquidity">Liquidity</option>
          </select>
        </label>
        <label className="text-xs text-muted">Status
          <select name="status" defaultValue={f.status} className="input mt-1 w-full">
            <option value="open">Open</option>
            <option value="all">All</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button className="btn" type="submit">Apply</button>
          <Link href="/dashboard" className="btn-ghost">Reset</Link>
        </div>
      </form>

      {rows.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((r) => <SignalRow key={r.signal.id} signal={r.signal} market={r.market} now={now.getTime()} />)}
        </div>
      ) : (
        <p className="panel p-6 text-muted">No signals match these filters{PLANS[plan].delayMinutes ? " (Free shows signals after a 15-minute delay)" : ""}.</p>
      )}
    </div>
  );
}
