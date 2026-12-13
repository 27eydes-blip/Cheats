import { existsSync } from "node:fs";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "1" || v?.toLowerCase() === "true");
const num = (d: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? d : Number(v)))
    .pipe(z.number().finite());

/** All worker configuration comes from env vars. See .env.example. */
export const ConfigSchema = z.object({
  DATABASE_URL: z.string().optional(),
  DEMO_MODE: bool,
  DEMO_STORE_FILE: z.string().default("../../data/demo-store.json"),
  FIXTURE_CASSETTE: z.string().optional(),
  WALLET_HASH_SALT: z.string().default("dev-only-salt-change-me"),
  SIGNALS_PAUSED: bool,
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-5-5"),
  SNAPSHOT_TOP_N: num(200),
  TRADES_TOP_N: num(50),
  INGEST_INTERVAL_SEC: num(600),
  SNAPSHOT_INTERVAL_SEC: num(60),
  SIGNALS_INTERVAL_SEC: num(120),
  NEWS_INTERVAL_SEC: num(300),
  OUTCOMES_INTERVAL_SEC: num(1800),
  ALERTS_INTERVAL_SEC: num(60),
  GAMMA_RATE_PER_10S: num(40),
  CLOB_RATE_PER_10S: num(80),
  DATA_RATE_PER_10S: num(40),
  WS_ENABLED: bool,
  HEALTH_PORT: num(8787),
  SENTRY_DSN: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  ALERT_FROM_EMAIL: z.string().default("alerts@example.com"),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  PUBLIC_APP_URL: z.string().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});
export type Config = z.infer<typeof ConfigSchema>;

/** Load the monorepo-root .env (if present) without overriding real env vars. */
export function loadRootEnv(): void {
  const path = new URL("../../../.env", import.meta.url);
  if (!existsSync(path)) return;
  const before = { ...process.env };
  process.loadEnvFile(path);
  Object.assign(process.env, before);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return ConfigSchema.parse(env);
}
