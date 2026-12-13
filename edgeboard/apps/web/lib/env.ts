import "server-only";

/** Server-side env. Demo mode = no DATABASE_URL, or DEMO_MODE=1. */
export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  demoMode: process.env.DEMO_MODE === "1" || !process.env.DATABASE_URL,
  demoStoreFile: process.env.DEMO_STORE_FILE ?? "../../data/demo-store.json",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  stripeSecret: process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  stripePricePro: process.env.STRIPE_PRICE_PRO ?? "",
  stripePriceElite: process.env.STRIPE_PRICE_ELITE ?? "",
  appUrl: process.env.PUBLIC_APP_URL ?? "http://localhost:3000",
  signalsPaused: process.env.SIGNALS_PAUSED === "1",
};

export const authConfigured = () => Boolean(env.supabaseUrl && env.supabaseAnonKey) && !env.demoMode;
