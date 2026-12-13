import "server-only";
import { cookies } from "next/headers";
import { isPlan, type UserRecord } from "@edgeboard/core";
import { authConfigured, env } from "./env";
import { getStore, persist } from "./store";
import { supabaseServer } from "./supabase/server";

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000000";

export interface Viewer {
  user: UserRecord | null;
  demo: boolean;
}

const defaults = (id: string, email: string, plan: UserRecord["plan"]): UserRecord => ({
  id,
  email,
  plan,
  timezone: "UTC",
  quietStart: null,
  quietEnd: null,
  channels: {},
  alertTypes: [],
  minGap: 0.05,
  minConfidence: 0.5,
  watchlistOnly: false,
  stripeCustomerId: null,
});

/**
 * Who is looking. In demo mode there's no auth: a local demo user whose plan
 * can be previewed via the `demo_plan` cookie (set on /billing).
 */
export async function getViewer(): Promise<Viewer> {
  if (env.demoMode) {
    const plan = (await cookies()).get("demo_plan")?.value;
    const store = await getStore();
    let u = await store.getUser(DEMO_USER_ID);
    const want = isPlan(plan) ? plan : "free";
    if (!u) {
      u = defaults(DEMO_USER_ID, "demo@localhost", want);
      await store.upsertUser(u);
      persist(store);
    } else if (u.plan !== want) {
      await store.setUserPlan(DEMO_USER_ID, want);
      persist(store);
      u = { ...u, plan: want };
    }
    return { user: u, demo: true };
  }
  if (!authConfigured()) return { user: null, demo: false };
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return { user: null, demo: false };
  const store = await getStore();
  let u = await store.getUser(data.user.id);
  if (!u) {
    // The auth trigger normally creates this row; this covers a race on first login.
    u = defaults(data.user.id, data.user.email ?? "", "free");
    await store.upsertUser(u);
  }
  return { user: u, demo: false };
}
