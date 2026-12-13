import Link from "next/link";
import { redirect } from "next/navigation";
import { PLANS, visibleToPlan } from "@edgeboard/core";
import { SignalRow } from "@/components/SignalRow";
import { getViewer } from "@/lib/auth";
import { cents, usd } from "@/lib/format";
import { appNow } from "@/lib/clock";
import { getStore } from "@/lib/store";
import { toggleWatch } from "./actions";

export const dynamic = "force-dynamic";

export default async function WatchlistPage({ searchParams }: { searchParams: Promise<{ limit?: string }> }) {
  const { user } = await getViewer();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const store = await getStore();
  const ids = await store.watchlist(user.id);
  const markets = ids.length ? await store.listMarkets({ ids }) : [];
  const now = await appNow(store);
  const signals = visibleToPlan(
    (await Promise.all(ids.map((id) => store.listSignals({ marketId: id, statuses: ["open"], limit: 10 })))).flat(),
    user.plan,
    now,
  );
  const limit = PLANS[user.plan].watchlistLimit;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Watchlist <span className="text-sm text-muted num">{ids.length}{limit !== null ? ` / ${limit}` : ""}</span></h1>
      {sp.limit && <p className="panel border-warn/40 p-3 text-sm text-warn">⚠ Your {PLANS[user.plan].name} plan allows {limit} watched markets. <Link className="link" href="/billing">See plans</Link>.</p>}
      <p className="text-sm text-muted">Watched markets get faster order-book snapshots and live WebSocket books, and can be the only source of your alerts. Add markets from any market page.</p>
      {markets.length === 0 ? <p className="panel p-3 text-muted">Nothing watched yet. Open a market from the <Link className="link" href="/dashboard">dashboard</Link> and press ☆ Watch.</p> : (
        <table className="panel w-full text-sm">
          <thead className="text-xs text-muted"><tr><th className="p-2 text-left">market</th><th className="text-right">bid</th><th className="text-right">ask</th><th className="text-right">24h vol</th><th /></tr></thead>
          <tbody>{markets.map((m) => (
            <tr key={m.id} className="border-t border-line">
              <td className="p-2"><Link href={`/market/${m.id}`} className="hover:underline">{m.question}</Link></td>
              <td className="num text-right">{cents(m.bestBid)}</td><td className="num text-right">{cents(m.bestAsk)}</td><td className="num text-right">{usd(m.volume24h)}</td>
              <td className="p-2 text-right"><form action={toggleWatch}><input type="hidden" name="marketId" value={m.id} /><input type="hidden" name="back" value="/watchlist" /><button className="btn-ghost text-xs" type="submit">Remove</button></form></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {signals.length > 0 && <section className="space-y-3"><h2 className="text-xs font-semibold uppercase text-muted">Open signals on watched markets</h2>{signals.map((s) => <SignalRow key={s.id} signal={s} market={markets.find((m) => m.id === s.marketId) ?? null} now={now.getTime()} />)}</section>}
    </div>
  );
}
