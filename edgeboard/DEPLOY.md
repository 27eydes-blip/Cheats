# Deploying EdgeBoard

Two processes share one Postgres database:

- **web**: the Next.js app (`apps/web`). Stateless; any Node host (Vercel, Fly, Render, a container).
- **worker**: the long-running loop (`apps/worker`, `pnpm worker run`). Needs a host that keeps a process alive (Fly, Render background worker, Railway, a small VM). Run **exactly one** instance: jobs aren't leader-elected (see "Scaling").

## 1. Database (Supabase)

1. Create a Supabase project in a region close to your hosts.
2. Apply `supabase/migrations/0001_init.sql` (SQL editor, or `supabase link && supabase db push`). It's idempotent.
3. Auth → URL configuration: Site URL = `PUBLIC_APP_URL`; add `${PUBLIC_APP_URL}/auth/callback` as a redirect URL. Set up a custom SMTP sender for magic links (Supabase's default sender is heavily rate-limited).
4. Use the **pooled** connection string (transaction mode, port 6543) for `DATABASE_URL` on the web app; the worker can use either. Both connect as a privileged role, so keep `DATABASE_URL` server-side only.
5. RLS is enabled on every table. The browser can only read public market data and the signed-in user's own rows; `signals` has no public policy, so the Free-plan delay can't be bypassed client-side.
6. Retention: `price_snapshots`, `book_snapshots` and `trades` grow fast. Schedule a cleanup (pg_cron), e.g. delete book snapshots older than 14 days and keep hourly price snapshots older than 30 days. Signals and outcomes are kept forever (they are the track record).

## 2. Worker

```bash
pnpm install --frozen-lockfile
pnpm worker run
```

Env: `DATABASE_URL`, `WALLET_HASH_SALT` (set once, never change: it keys wallet stats), `PUBLIC_APP_URL`, plus whichever of `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TWILIO_*`, `SENTRY_DSN` you use. Tune the `*_INTERVAL_SEC` and `*_RATE_PER_10S` values only downward unless you have checked Polymarket's current published limits.

- Health: `GET :HEALTH_PORT/healthz` → 200 (`ok` or `degraded`) or 503 (`down`). Point your platform's health check at it. Don't expose the port publicly.
- Logs: JSON lines on stderr; ship them to your log store.
- Failures: each job retries with backoff; final failures go to `dead_letters` and show on `/status`. Alert sends retry transient errors and dead-letter permanent ones.
- Kill switch: set `SIGNALS_PAUSED=1` and restart the worker **and** web. Ingestion continues so data stays fresh; signal generation and alerts stop; the site shows a banner.
- Serverless alternative: each job is also a one-shot CLI command (`ingest --once`, `snapshot`, `news`, `signals`, `outcomes`, `alerts`). You can run them from a scheduler (GitHub Actions cron, Render cron, Supabase scheduled functions calling a container) at the intervals in `.env.example` instead of `run`. The WebSocket live-book feed only runs inside `run`.

## 3. Web

```bash
pnpm install --frozen-lockfile
pnpm --filter @edgeboard/web build
pnpm --filter @edgeboard/web start
```

Env: `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `PUBLIC_APP_URL`, Stripe vars, `SIGNALS_PAUSED`, `SENTRY_DSN`. **Make sure `DEMO_MODE` is unset or 0** in production.

On Vercel: set the project root to `edgeboard/apps/web`, install command `cd ../.. && pnpm install --frozen-lockfile`, and enable "Include files outside the root directory".

- Stripe webhook: `https://YOUR_DOMAIN/api/stripe/webhook`, events `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`. Enable the customer portal in the Stripe dashboard (cancel + update payment method).
- Security headers (CSP, HSTS, frame-ancestors none) are set in `next.config.ts`. If you add third-party scripts, switch the CSP to nonces.
- Uptime: monitor `GET /api/health` (503 = no market data or DB unreachable) and `/status`.

## 4. Scaling notes

- **Rate limits** in the web app (login, API, order-book polling) are in-process. With more than one web instance, put a shared limiter in front (your platform's edge rate limiting, or Upstash Redis) or limits multiply by instance count.
- **One worker.** Two workers would double Polymarket traffic and race on cooldowns. If you need HA, run a standby that only starts when the primary's `/healthz` fails, or move jobs to a queue with a Postgres advisory lock per job.
- Polymarket traffic is capped per host by the token buckets in `packages/core/src/polymarket/http.ts`, with 429 back-off that honours `Retry-After`. Responses are cached briefly.

## 5. Launch checklist

- [ ] `pnpm worker record-fixtures` run against live APIs; `parseIssues` is 0; schemas reviewed against current Polymarket docs (DECISIONS.md D-002).
- [ ] `/terms` and `/privacy` reviewed by a lawyer for your jurisdictions; placeholders filled.
- [ ] Disclaimers present in footer, alerts, API responses and Terms (they are by default; don't remove them).
- [ ] Check whether offering this service is permitted where you operate and where your users are; consider geo-restrictions.
- [ ] `WALLET_HASH_SALT` set to a long random value and backed up.
- [ ] Stripe in live mode, webhook secret set, test a full checkout → plan change → cancel → downgrade cycle.
- [ ] Sentry receiving events from both web and worker (trigger one test error).
- [ ] `/status` shows all feeds `ok` after the worker has run for an hour.
- [ ] Track record page reviewed: it shows "not enough data yet" until 20+ signals are scored. Don't publish performance claims anywhere else.
