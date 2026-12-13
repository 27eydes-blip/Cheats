"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isPlan } from "@edgeboard/core";
import { getViewer } from "@/lib/auth";
import { env } from "@/lib/env";
import { priceFor, stripe } from "@/lib/stripe";

/** Demo mode only: preview a plan without payment. */
export async function setDemoPlan(form: FormData): Promise<void> {
  if (!env.demoMode) redirect("/billing");
  const plan = form.get("plan");
  if (isPlan(plan)) (await cookies()).set("demo_plan", plan, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 30 * 86400 });
  redirect("/billing");
}

export async function startCheckout(form: FormData): Promise<void> {
  const plan = form.get("plan");
  const { user } = await getViewer();
  if (!user) redirect("/login");
  const s = stripe();
  if (!s || (plan !== "pro" && plan !== "elite") || !priceFor(plan)) redirect("/billing?error=billing-not-configured");
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: priceFor(plan), quantity: 1 }],
    client_reference_id: user.id,
    customer: user.stripeCustomerId ?? undefined,
    customer_email: user.stripeCustomerId ? undefined : user.email,
    metadata: { userId: user.id, plan },
    subscription_data: { metadata: { userId: user.id, plan } },
    success_url: `${env.appUrl}/billing?ok=1`,
    cancel_url: `${env.appUrl}/billing`,
  });
  if (!session.url) redirect("/billing?error=checkout");
  redirect(session.url);
}

export async function openPortal(): Promise<void> {
  const { user } = await getViewer();
  if (!user) redirect("/login");
  const s = stripe();
  if (!s || !user.stripeCustomerId) redirect("/billing");
  const p = await s.billingPortal.sessions.create({ customer: user.stripeCustomerId, return_url: `${env.appUrl}/billing` });
  redirect(p.url);
}

