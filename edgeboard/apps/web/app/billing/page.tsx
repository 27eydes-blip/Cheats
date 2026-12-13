import { PLANS, type Plan } from "@edgeboard/core";
import { getViewer } from "@/lib/auth";
import { env } from "@/lib/env";
import { openPortal, setDemoPlan, startCheckout } from "./actions";

export const dynamic = "force-dynamic";

const FEATURES: Record<Plan, string[]> = {
  free: ["Signals delayed 15 minutes", "Full evidence and track record", "Watchlist up to 3 markets"],
  pro: ["Real-time signals", "Unlimited watchlist", "Email, Telegram, Discord alerts (up to 50/day)"],
  elite: ["Everything in Pro", "SMS alerts (up to 200/day)", "API access and CSV export"],
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, demo } = await getViewer();
  const sp = await searchParams;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Plans</h1>
      {sp.ok && <p className="panel border-up/40 p-2 text-sm text-up">✓ Thanks. Your plan updates as soon as Stripe confirms the payment.</p>}
      {sp.error && <p className="panel border-down/40 p-2 text-sm text-down">✕ {sp.error === "billing-not-configured" ? "Billing isn't configured on this server." : "Checkout failed. Please try again."}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {(Object.keys(PLANS) as Plan[]).map((p) => {
          const current = user?.plan === p;
          return (
            <section key={p} className={`panel p-4 ${current ? "border-accent" : ""}`}>
              <h2 className="font-semibold">{PLANS[p].name}</h2>
              <p className="num mt-1 text-2xl">${PLANS[p].priceUsdMonthly}<span className="text-sm text-muted">/mo</span></p>
              <ul className="mt-3 space-y-1 text-sm text-muted">{FEATURES[p].map((f) => <li key={f}>· {f}</li>)}</ul>
              <div className="mt-4">
                {current ? <span className="chip border-accent text-accent">Current plan</span> : demo ? (
                  <form action={setDemoPlan}><input type="hidden" name="plan" value={p} /><button className="btn" type="submit">Preview {PLANS[p].name} (demo)</button></form>
                ) : p !== "free" && user ? (
                  <form action={startCheckout}><input type="hidden" name="plan" value={p} /><button className="btn" type="submit">Choose {PLANS[p].name}</button></form>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
      {!demo && user?.stripeCustomerId && <form action={openPortal}><button className="btn-ghost" type="submit">Manage subscription, invoices, cancel</button></form>}
      <p className="text-xs text-dim">EdgeBoard is an information service. A subscription buys access to data and analysis, not advice, and does not involve us handling your funds or trades. {env.demoMode && "Demo mode: no payments are taken."}</p>
    </div>
  );
}
