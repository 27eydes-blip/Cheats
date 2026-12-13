# EdgeBoard

EdgeBoard watches every active Polymarket market and flags the ones where the market price differs from our estimate, with evidence you can check in 30 seconds.

**Information only.** EdgeBoard never places trades, never touches funds or keys, and gives no personalized advice. Signals say "the market price differs from our estimate, here's why", never "buy" or "sell". Every signal and its outcome is logged and published on the Track Record page, including the bad numbers.

```
apps/web       Next.js 16 (App Router, Tailwind 4): landing, dashboard, market pages, track record,
               watchlist, alerts, account, billing, status, Terms/Privacy, Elite API
apps/worker    Node worker: ingestion, signal engine, news, outcomes/calibration, alerts, health server
packages/core  Types, Polymarket clients + schemas, signal detectors, engine, calibration, alert matching
supabase/      Postgres schema, RLS policies (migrations/0001_init.sql)
data/          Offline demo store (generated, git-ignored)
```

## Quick start: offline demo (about 3 minutes)

Needs Node 22+ and pnpm 10 (`corepack enable`). No accounts, keys, database or network to Polymarket.

```bash
cd edgeboard
pnpm install
pnpm worker seed      # replays synthetic HTTP fixtures → data/demo-store.json
pnpm web              # http://localhost:3000
```

Everything in the demo is synthetic and labelled `[SYNTHETIC]`. With no `DATABASE_URL` the app runs in demo mode: there's a local demo account, and you can preview the Free, Pro and Elite plans on **Pricing** without paying. Times are shown on the fixtures' clock (fixed at 2026-12-13 12:00 UTC).

Other useful commands:

```bash
pnpm test                               # all tests (core, worker, web) + web typecheck
pnpm typecheck
DEMO_MODE=1 pnpm worker ingest --once   # one ingestion pass, prints counts
DEMO_MODE=1 pnpm worker signals         # run detectors + engine
DEMO_MODE=1 pnpm worker track-record    # JSON track record (all time, 30d, 90d)
DEMO_MODE=1 pnpm worker backtest --days 30
DEMO_MODE=1 pnpm worker alerts --dry-run
pnpm worker help                        # every command
```

## Real setup (about 10 minutes)

1. **Env.** `cp .env.example .env` at the repo root (both apps read it). Set `DEMO_MODE=0` and a long random `WALLET_HASH_SALT`.
2. **Supabase.** Create a project. In the SQL editor run `supabase/migrations/0001_init.sql` (or `supabase db push`). Set `DATABASE_URL` (the pooled connection string), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Under Authentication → URL configuration add `http://localhost:3000/auth/callback` (and your prod URL) as a redirect URL. Magic link email is on by default.
3. **Ingest real data.** `pnpm worker ingest --once` prints counts of events, markets, snapshots and trades. Then `pnpm worker run` starts the loop (ingest, snapshots, news, signals, outcomes, alerts) with a health endpoint on `HEALTH_PORT` (`/healthz`).
4. **Web.** `pnpm web`, sign in with your email.
5. **Optional services**, each switched on by its env vars:
   - `ANTHROPIC_API_KEY`: LLM evidence analysis for NEWS_LAG signals (model `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`). Without it NEWS_LAG is skipped; nothing else changes.
   - Stripe: create two recurring prices (Pro $29, Elite $99), set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ELITE`, and a webhook to `/api/stripe/webhook` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` → `STRIPE_WEBHOOK_SECRET`. Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.
   - Alerts: `RESEND_API_KEY` + `ALERT_FROM_EMAIL` (email), `TELEGRAM_BOT_TOKEN` (users message the bot, then paste their chat id), Discord needs nothing server-side (users paste a channel webhook URL), `TWILIO_*` (Elite SMS).
   - `SENTRY_DSN`: error reports from the worker and web server, no PII.

To give yourself a plan without Stripe (e.g. for testing): `update users set plan = 'elite' where email = '…';` as the service role.

### Before launch

- **Record real fixtures.** Polymarket's docs and APIs were not reachable from the build environment, so the clients follow the documented API shapes with tolerant schemas and the demo uses synthetic fixtures (DECISIONS.md D-002). Run `pnpm worker record-fixtures` once with network access, check `parseIssues` is 0, and review the schemas in `packages/core/src/polymarket/schemas.ts` against the current docs.
- Have a lawyer review `/terms` and `/privacy` (they are marked as templates) and the disclaimers.
- Read DEPLOY.md.

## How signals work

| Type | What it says | Evidence |
|---|---|---|
| Outcome sum (NEG_RISK_SUM) | The executable prices across a mutually exclusive outcome set add up to more or less than $1 | Each leg's best ask/bid and size |
| Logical inconsistency | Two related markets' executable prices contradict each other (e.g. "by March" priced above "by June") | Both books and rules |
| News lag | A reliable news item arrived and the price hasn't moved; the LLM estimate cites only stored data | Article links, price before/after |
| Flow anomaly | Unusual, clustered one-sided trading with no matching news (a warning, not a direction) | Trade tape, hashed wallets |
| Book fragility | The displayed price isn't really tradable (wide spread, thin or stale book) | Book depth |
| Resolution risk | Rules or UMA status make the outcome uncertain beyond the event itself | Rules text, UMA status |
| Longshot near expiry | Data-gated: only runs once our own resolved history shows calibrated bias | Calibration table |

All gaps use executable prices (bid/ask), not midpoints. Every rationale passes a wording guard that rejects advice language. Signals are deduped, cooled down, and expire automatically. Types that underperform the market price over 30+ scored signals are switched off automatically and shown as disabled on the Track Record page.

## Plans

| | Free | Pro $29/mo | Elite $99/mo |
|---|---|---|---|
| Signals | 15-minute delay | Real time | Real time |
| Watchlist | 3 markets | Unlimited | Unlimited |
| Alerts | none | Email, Telegram, Discord (50/day) | + SMS (200/day) |
| API + CSV export | | | Yes |

The delay is enforced on the server; the `signals` table isn't readable from the browser.

## Ops

- Kill switch: `SIGNALS_PAUSED=1` stops signal generation and alerts (ingestion continues); the site shows a banner.
- `/status` (public): data freshness per feed, worker job health, dead-letter queue. `/api/health` and the worker's `/healthz` for uptime monitors.
- Logs are JSON lines. Wallet addresses are stored only as salted hashes; logs never contain emails, keys or addresses.

More: [DECISIONS.md](DECISIONS.md) (why things are the way they are), [DEPLOY.md](DEPLOY.md).
