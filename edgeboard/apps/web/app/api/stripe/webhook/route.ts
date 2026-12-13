import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { isPlan } from "@edgeboard/core";
import { env } from "@/lib/env";
import { getStore, persist } from "@/lib/store";
import { planForPrice, stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/** Stripe is the source of truth for plans. Signature is verified on the raw body. */
export async function POST(req: NextRequest) {
  const s = stripe();
  if (!s || !env.stripeWebhookSecret) return NextResponse.json({ error: "billing not configured" }, { status: 503 });
  const sig = req.headers.get("stripe-signature");
  if (!sig) return NextResponse.json({ error: "no signature" }, { status: 400 });
  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(await req.text(), sig, env.stripeWebhookSecret);
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  const store = await getStore();
  switch (event.type) {
    case "checkout.session.completed": {
      const cs = event.data.object;
      const userId = cs.client_reference_id ?? cs.metadata?.userId;
      const plan = cs.metadata?.plan;
      const customer = typeof cs.customer === "string" ? cs.customer : (cs.customer?.id ?? null);
      if (userId && isPlan(plan) && cs.payment_status !== "unpaid") await store.setUserPlan(userId, plan, customer);
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const user = await store.findUserByStripeCustomer(customer);
      if (!user) break;
      const active = event.type === "customer.subscription.updated" && ["active", "trialing", "past_due"].includes(sub.status);
      const plan = active ? planForPrice(sub.items.data[0]?.price.id) : null;
      await store.setUserPlan(user.id, plan ?? "free", customer);
      break;
    }
    default:
      break;
  }
  persist(store);
  return NextResponse.json({ received: true });
}
