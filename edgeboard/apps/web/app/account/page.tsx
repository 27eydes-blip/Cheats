import Link from "next/link";
import { redirect } from "next/navigation";
import { PLANS } from "@edgeboard/core";
import { ApiKeyForm } from "@/components/ApiKeyForm";
import { getViewer } from "@/lib/auth";
import { rotateApiKey, signOut } from "./actions";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const { user, demo } = await getViewer();
  if (!user) redirect("/login");
  const plan = PLANS[user.plan];
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Account</h1>
      <section className="panel space-y-1 p-4 text-sm">
        <p><span className="text-muted">Email</span> {user.email}</p>
        <p><span className="text-muted">Plan</span> {plan.name} · <Link className="link" href="/billing">change</Link></p>
        {!demo && <form action={signOut}><button className="btn-ghost mt-2" type="submit">Sign out</button></form>}
      </section>
      <section className="panel p-4">
        <h2 className="mb-2 text-xs font-semibold uppercase text-muted">API access</h2>
        {plan.apiAccess ? (
          <>
            <ApiKeyForm action={rotateApiKey} hasKey={Boolean(user.apiKeyHash)} />
            <pre className="mt-3 overflow-x-auto text-xs text-muted">{`curl -H "Authorization: Bearer $EDGEBOARD_KEY" \\
  "$APP_URL/api/v1/signals?status=open&limit=50"
# CSV export:
curl -H "Authorization: Bearer $EDGEBOARD_KEY" \\
  "$APP_URL/api/v1/signals?format=csv&since=2026-01-01" > signals.csv`}</pre>
            <p className="mt-2 text-xs text-dim">60 requests per minute per key. Data is information only, not advice.</p>
          </>
        ) : (
          <p className="text-sm text-muted">API access and CSV export are on Elite. <Link className="link" href="/billing">See plans</Link>.</p>
        )}
      </section>
    </div>
  );
}
