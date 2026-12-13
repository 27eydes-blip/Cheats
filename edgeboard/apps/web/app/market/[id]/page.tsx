import Link from "next/link";
import { notFound } from "next/navigation";
import { matchNews, polymarketEventUrl, visibleToPlan } from "@edgeboard/core";
import { LiveBook } from "@/components/LiveBook";
import { PriceChart } from "@/components/PriceChart";
import { SignalRow } from "@/components/SignalRow";
import { getViewer } from "@/lib/auth";
import { ago, cents, pct, usd } from "@/lib/format";
import { appNow } from "@/lib/clock";
import { getStore } from "@/lib/store";
import { toggleWatch } from "@/app/watchlist/actions";

export const dynamic = "force-dynamic";

export default async function MarketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const m = await store.getMarket(id);
  if (!m) notFound();
  const viewer = await getViewer();
  const plan = viewer.user?.plan ?? "free";
  const now = await appNow(store);
  const [history, book, trades, signals, watch, events, news] = await Promise.all([
    store.priceHistory(m.id, new Date(now.getTime() - 14 * 86_400_000).toISOString()),
    store.latestBook(m.id),
    store.trades(m.id, new Date(now.getTime() - 2 * 86_400_000).toISOString()),
    store.listSignals({ marketId: m.id, limit: 50 }),
    viewer.user ? store.watchlist(viewer.user.id) : Promise.resolve([] as string[]),
    store.listEvents(),
    store.newsSince(new Date(now.getTime() - 48 * 3_600_000).toISOString()),
  ]);
  const ev = events.find((e) => e.id === m.eventId);
  const visible = visibleToPlan(signals, plan, now);
  const matched = matchNews([{ market: m, eventTitle: ev?.title ?? "" }], news, now).map((x) => news.find((n) => n.id === x.newsId)!).filter(Boolean);
  const watching = watch.includes(m.id);
  const tape = [...trades].reverse().slice(0, 30);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{ev?.title ?? m.eventId} · {m.category ?? "uncategorised"}</p>
          <h1 className="text-xl font-semibold">{m.question}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted num">
            <span>bid {cents(m.bestBid)}</span><span>ask {cents(m.bestAsk)}</span><span>spread {cents(m.spread)}</span>
            <span>24h vol {usd(m.volume24h)}</span><span>liquidity {usd(m.liquidity)}</span>
            <span>closes {m.closeTime ? new Date(m.closeTime).toLocaleString() : "—"}</span><span>status {m.status}</span>
          </div>
        </div>
        <div className="flex gap-2">
          {viewer.user && (
            <form action={toggleWatch}>
              <input type="hidden" name="marketId" value={m.id} />
              <input type="hidden" name="back" value={`/market/${m.id}`} />
              <button className="btn-ghost" type="submit">{watching ? "★ Watching" : "☆ Watch"}</button>
            </form>
          )}
          <a href={polymarketEventUrl(m.eventSlug, m.slug)} target="_blank" rel="noopener noreferrer" className="btn-ghost">View on Polymarket ↗</a>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel p-3 lg:col-span-2">
          <h2 className="mb-2 text-xs font-semibold uppercase text-muted">YES price, 14 days (mid with bid/ask band)</h2>
          <PriceChart points={history} />
          <details className="mt-2 text-xs"><summary className="cursor-pointer text-muted">Table view</summary>
            <table className="mt-1 w-full num"><thead className="text-muted"><tr><th className="text-left">time</th><th className="text-right">bid</th><th className="text-right">mid</th><th className="text-right">ask</th></tr></thead>
              <tbody>{history.slice(-40).map((p) => <tr key={p.ts}><td>{new Date(p.ts).toLocaleString()}</td><td className="text-right">{cents(p.bid)}</td><td className="text-right">{cents(p.mid)}</td><td className="text-right">{cents(p.ask)}</td></tr>)}</tbody></table>
          </details>
        </section>
        <section className="panel p-3">
          <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Order book</h2>
          <LiveBook marketId={m.id} initial={book} />
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="space-y-3 lg:col-span-2">
          <h2 className="text-xs font-semibold uppercase text-muted">Signals and evidence</h2>
          {visible.length ? visible.map((s) => <SignalRow key={s.id} signal={s} market={m} now={now.getTime()} />) : <p className="panel p-3 text-muted">No signals on this market{signals.length > visible.length ? " yet on your plan (15-minute delay)" : ""}.</p>}
          <div className="panel p-3">
            <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Resolution rules</h2>
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{m.resolutionRules || m.description || "No rules published."}</p>
            <p className="mt-2 text-xs text-muted">UMA resolution status: <span className="num text-ink">{m.umaStatus ?? "none"}</span>. <a className="link" href={`https://gamma-api.polymarket.com/markets/${m.id}`} target="_blank" rel="noopener noreferrer">Raw market data ↗</a></p>
          </div>
        </section>
        <section className="space-y-4">
          <div className="panel p-3">
            <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Trade tape (48h)</h2>
            {tape.length ? (
              <table className="w-full text-xs num"><thead className="text-muted"><tr><th className="text-left">when</th><th className="text-left">side</th><th className="text-right">size</th><th className="text-right">price</th><th className="text-right">wallet</th></tr></thead>
                <tbody>{tape.map((t, i) => {
                  const yes = (t.side === "BUY") === (t.outcomeIndex === 0);
                  return <tr key={i}><td>{ago(t.ts, now.getTime())}</td><td className={yes ? "text-up" : "text-down"}>{t.side} {m.outcomes[t.outcomeIndex] ?? t.outcomeIndex}</td><td className="text-right">{Math.round(t.size).toLocaleString("en-US")}</td><td className="text-right">{cents(t.price)}</td><td className="text-right text-dim" title="Pseudonymous hash of a public wallet">#{t.walletHash.slice(0, 6)}</td></tr>;
                })}</tbody></table>
            ) : <p className="text-xs text-muted">No stored trades in the last 48h.</p>}
            <p className="mt-2 text-[11px] text-dim">Wallets are shown as hashes of public addresses. We never try to identify who is behind a wallet.</p>
          </div>
          <div className="panel p-3">
            <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Related news (48h)</h2>
            {matched.length ? <ul className="space-y-1 text-xs">{matched.map((n) => <li key={n.id}><a className="link" href={n.url} target="_blank" rel="noopener noreferrer nofollow">{n.title}</a> <span className="text-dim">· {n.source} · {ago(n.publishedAt, now.getTime())} · reliability {pct(n.reliability, 0)}</span></li>)}</ul> : <p className="text-xs text-muted">No matching stories from our sources.</p>}
          </div>
        </section>
      </div>
      <p className="text-xs text-dim"><Link href="/dashboard" className="underline">← Back to dashboard</Link></p>
    </div>
  );
}
