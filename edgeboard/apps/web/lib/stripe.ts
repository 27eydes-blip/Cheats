import "server-only";
import Stripe from "stripe";
import type { Plan } from "@edgeboard/core";
import { env } from "./env";

let client: Stripe | null = null;
export function stripe(): Stripe | null {
  if (!env.stripeSecret) return null;
  client ??= new Stripe(env.stripeSecret);
  return client;
}

export const priceFor = (plan: Exclude<Plan, "free">): string => (plan === "pro" ? env.stripePricePro : env.stripePriceElite);
export function planForPrice(priceId: string | undefined): Plan | null {
  if (!priceId) return null;
  if (priceId === env.stripePricePro) return "pro";
  if (priceId === env.stripePriceElite) return "elite";
  return null;
}
