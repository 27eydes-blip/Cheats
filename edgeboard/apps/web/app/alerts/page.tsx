import Link from "next/link";
import { redirect } from "next/navigation";
import { PLANS, SIGNAL_TYPES } from "@edgeboard/core";
import { getViewer } from "@/lib/auth";
import { TYPE_LABEL, ago } from "@/lib/format";
import { getStore } from "@/lib/store";
import { savePrefs } from "./actions";

export const dynamic = "force-dynamic";

const CH = [
  ["email", "Email", "you@example.com"],
  ["telegram", "Telegram chat id", "123456789 (message the bot, then /start)"],
  ["discord", "Discord webhook URL", "https://discord.com/api/webhooks/…"],
  ["sms", "SMS phone (E.164)", "+14155550100"],
] as const;

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const { user } = await getViewer();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const store = await getStore();
  const history = await store.alertsFor(user.id, 50);
  const plan = PLANS[user.plan];
  const allowed = new Set<string>(plan.channels);
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Alerts</h1>
      {sp.saved && <p className="panel border-up/40 p-2 text-sm text-up">✓ Saved.</p>}
      {sp.error && <p className="panel border-down/40 p-2 text-sm text-down">✕ {sp.error}</p>}
      {plan.channels.length === 0 && <p className="panel p-3 text-sm">Alerts are part of Pro and Elite. <Link className="link" href="/billing">See plans</Link>. You can still set preferences now.</p>}
      <form action={savePrefs} className="panel space-y-4 p-4 text-sm">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-semibold uppercase text-muted">Channels</legend>
          {CH.map(([k, label, ph]) => (
            <label key={k} className="block">
              <span className="text-xs text-muted">{label}{!allowed.has(k) && " · not on your plan"}</span>
              <input name={k} defaultValue={user.channels[k] ?? (k === "email" ? user.email : "")} placeholder={ph} disabled={!allowed.has(k)} className="input mt-1 w-full" />
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase text-muted">Which signals</legend>
          <div className="flex flex-wrap gap-3">
            {SIGNAL_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-1"><input type="checkbox" name="alertTypes" value={t} defaultChecked={user.alertTypes.includes(t)} />{TYPE_LABEL[t]}</label>
            ))}
          </div>
          <p className="mt-1 text-xs text-dim">None ticked = all types.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label>min gap (pts)<input name="minGapPts" type="number" step="0.5" min={0} max={100} defaultValue={(user.minGap * 100).toFixed(1)} className="input mt-1 w-full num" /></label>
            <label>min confidence (%)<input name="minConfidencePct" type="number" min={0} max={100} defaultValue={Math.round(user.minConfidence * 100)} className="input mt-1 w-full num" /></label>
            <label className="flex items-end gap-2"><input type="checkbox" name="watchlistOnly" defaultChecked={user.watchlistOnly} />watchlist only</label>
          </div>
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-xs font-semibold uppercase text-muted">Quiet hours</legend>
          <label>time zone<input name="timezone" defaultValue={user.timezone} className="input mt-1 w-full" /></label>
          <label>from (hour 0–23)<input name="quietStart" type="number" min={0} max={23} defaultValue={user.quietStart ?? ""} className="input mt-1 w-full num" /></label>
          <label>to (hour 0–23)<input name="quietEnd" type="number" min={0} max={23} defaultValue={user.quietEnd ?? ""} className="input mt-1 w-full num" /></label>
        </fieldset>
        <p className="text-xs text-dim">Daily cap on your plan: <span className="num">{plan.dailyAlertCap}</span> alerts. Each alert includes the market, price, our estimate, the gap, one line of why, a link, and our disclaimer. Alerts are information only, not advice.</p>
        <button className="btn" type="submit">Save preferences</button>
      </form>
      <section>
        <h2 className="mb-2 text-xs font-semibold uppercase text-muted">Recent alerts</h2>
        {history.length ? (
          <table className="panel w-full text-xs num"><tbody>{history.map((a, i) => <tr key={i} className="border-t border-line"><td className="p-1.5">{ago(a.sentAt)}</td><td>{a.channel}</td><td className={a.status === "sent" ? "text-up" : a.status === "failed" ? "text-down" : "text-dim"}>{a.status === "sent" ? "✓" : a.status === "failed" ? "✕" : "–"} {a.status}</td><td className="truncate text-dim">{a.error ?? ""}</td></tr>)}</tbody></table>
        ) : <p className="text-sm text-muted">No alerts sent yet.</p>}
      </section>
    </div>
  );
}
