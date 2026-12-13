# DECISIONS

Running log of design decisions. Newest last. Each entry: context, decision, consequence.

## D-001 EdgeBoard lives in `edgeboard/` as its own pnpm workspace
The repository already hosts several unrelated projects (BrowserSkill at the root, `hunt/`, `glydaway/`, `visibility/`), and the root `pnpm-workspace.yaml` globs `apps/*` and `packages/*`. Putting EdgeBoard's `apps/web` there would have merged it into BrowserSkill's workspace and lint. So `edgeboard/` has its own `pnpm-workspace.yaml`, lockfile and tests; the root `biome.json` and `.stylelintignore` exclude it, like `hunt/`.

## D-002 Polymarket docs and APIs were unreachable from the build sandbox
The build environment's network policy blocked `docs.polymarket.com`, `gamma-api.polymarket.com`, `clob.polymarket.com` and `data-api.polymarket.com`. The brief says to read the current docs and not rely on memory; that was not possible during the build.
What was done instead:
- Clients target the documented public, unauthenticated endpoints: Gamma `GET /events`, `GET /markets/{id}`; CLOB `GET /book`, `POST /books`, `GET /prices-history`; Data API `GET /trades`, `GET /closed-positions`; WebSocket `wss://ws-subscriptions-clob.polymarket.com/ws/market`.
- Every response goes through tolerant zod schemas (`packages/core/src/polymarket/schemas.ts`): numbers may be strings, arrays may be JSON strings, unknown fields are kept in `raw_json`, a record missing a required field is reported as a parse issue and skipped rather than stored. `ingest --once` prints `parseIssues` so drift is visible on the first live run.
- Test fixtures are **synthetic** (`apps/worker/src/fixtures/synthetic.ts`, every entry tagged `origin: "synthetic"`, every title prefixed `[SYNTHETIC]`, all names invented).
- `pnpm worker record-fixtures` records a real cassette (`origin: "recorded"`) once the network allows it.
**TODO before launch:** run `record-fixtures` against the live API, diff field names against the schemas, check the published rate limits against `DEFAULT_LIMITS`, and add the recorded cassette to the test suite.

## D-003 Rate limits: conservative token buckets per host
Defaults (40/10s Gamma, 80/10s CLOB, 40/10s Data) are deliberately far below the published per-endpoint limits as remembered; all are env-configurable. 429 drains the bucket and waits `max(Retry-After, exponential backoff)` with jitter; 5xx and network errors retry up to 4 times; other 4xx fail fast. `POST /books` batches 50 tokens; if that endpoint errors we fall back to `GET /book` per token.

## D-004 Polymarket ids are our primary keys
`events.id` and `markets.id` are the Polymarket (Gamma) ids as text, so ingestion is a plain upsert and links are stable. `events.polymarket_event_id` duplicates `id` to match the requested data model.

## D-005 Wallets are stored as salted hashes
Wallet addresses are public, but the stored `wallet_hash` is `sha256(salt:address)` truncated, so a database dump isn't a ready-made list of addresses. The Data API's profile fields (`name`, `pseudonym`, `bio`, `profileImage`, …) are stripped before parsing and never stored or logged; a test asserts this. Signals describe behaviour ("4 wallets with a >65% historical win rate bought YES") and never name anyone.

## D-006 Snapshot cadence
- Every active market: one price snapshot per metadata pass (from Gamma bid/ask, no extra requests), default every 10 min.
- Top-N by 24h volume + every watched market + every leg of a neg-risk event that has a leg selected: order book via CLOB every 60s (book + price snapshot). Whole neg-risk sets are needed for NEG_RISK_SUM.
- Watched markets can also get a WebSocket live book (`WS_ENABLED=1`), flushed to `book_snapshots` every 15s.
- Trades: top-N by volume + watched, 200 most recent taker trades per pass, deduped on insert.

## D-007 Storage port with two implementations
`Store` interface (`packages/core/src/store/types.ts`) with `PgStore` (Supabase Postgres via `postgres`) and `MemoryStore` (tests + offline demo, persisted to `data/demo-store.json`). The web app reads through the same interface, so demo mode needs no database at all.

## D-008 Signals compare against executable prices
Every gap uses the side of the book you would actually trade against (ask when our estimate is higher, bid when lower). NEG_RISK_SUM sums best asks / best bids, never mids; LOGICAL_INCONSISTENCY only fires when a child's *bid* exceeds its parent's *ask*. A unit test checks that a set whose mids look mispriced but whose executable prices don't produces nothing.

## D-009 Warning-only signal types carry no probability
BOOK_FRAGILITY, RESOLUTION_RISK and FLOW_ANOMALY have `model_prob = null` and `gap = null`. They're excluded from Brier scoring and labelled as cautions/descriptions in the UI. FLOW_ANOMALY records a direction (net flow) so its hit rate can still be measured honestly.

## D-010 Wording guard
`finalize()` runs on every detector output and throws on advice or insinuation ("you should", "buy now", "guaranteed", "risk-free", "insider", …), on empty evidence, and on evidence without an http(s) link. Tests assert this for every detector.

## D-011 Engine: dedupe, cooldown, expiry
`planSignals` is pure (tested without I/O). Same `dedupe_key` while open → update in place. After expiry, a key is in cooldown (per-type minutes) unless the gap grows by ≥2 points. Deterministic detectors expire a signal when their type ran and the key wasn't re-detected ("gap closed"). NEWS_LAG expires on a 72h TTL or when the mid comes within 2 points of our estimate. Signals on closed markets expire, except RESOLUTION_RISK, which stays relevant until resolution. `SIGNALS_PAUSED=1` makes the engine a no-op.

## D-012 NEWS_LAG guardrails
The LLM (`claude-sonnet-5-5`, as specified) gets numbered sources only (`N1..N8` news items, `M_RULES`, `M_PRICE`) and must cite them per claim. Output is constrained by structured outputs and re-validated with zod in core: unknown source id → reject; no news citation → reject; probability outside its own range → reject; `insufficient_evidence` → nothing emitted. We also require (a) a stored price from before the earliest story, (b) |mid move since then| ≤ 3 points, (c) gap ≥ 8 points against the executable side with the market outside the model's whole range. A refusal is treated as insufficient evidence (emits nothing), so no server-side model fallback is configured. LLM calls are capped at 20 per run.

## D-013 LONGSHOT_BIAS_NEAR_EXPIRY is data-gated
The calibration table is built only from our own stored resolved markets (last mid 1–72h before close). A bucket can drive signals only with n ≥ 150 and the mean price outside the Wilson 95% interval of the observed YES rate. Until then the detector returns nothing and the track record page says so.

## D-014 Logical relations are inferred conservatively
Threshold ladders and deadline ladders are inferred within one event when questions share a template. Nomination ⊇ general election is inferred across events by matching person + year, and always carries an "edge case" caveat (independent run, replacement nominee) with lower confidence. A `curated` relation list exists for hand-checked pairs.

## D-015 News sources are config, headlines only
`packages/core/src/sources.ts` lists public RSS/Atom feeds with a reliability prior and an `enabled` flag (official primary sources ~0.9–0.95, major outlets ~0.8, niche/aggregators lower). We store headline, link, timestamp and the feed's own summary, never full article text. Undated items are skipped because NEWS_LAG needs a timestamp to compare against price history. Dedupe is by canonical URL (tracking params stripped) and by near-duplicate headline (Jaccard ≥ 0.8 within 48h, more reliable source wins).

## D-016 Local hashed embeddings instead of an embeddings API
Anthropic has no embeddings endpoint and the brief allows no other LLM vendor, so news and markets are embedded with a deterministic feature-hashed bag of unigrams+bigrams (256 dims, stored in `news_items.embedding vector(256)`). It's free, offline and reproducible, and only gates *candidates*: a match also needs a shared named entity, and the LLM does the actual reading. The `Embedder` interface allows swapping in a hosted model later.

## D-017 Every LLM claim maps to stored data
The LLM sees only stored `news_items` (by id) and market data points (`M_RULES`, `M_PRICE`). Claims citing anything else are rejected (D-012), and the signal's evidence list links every cited news item and the rules, so each claim can be checked in one click.

## D-018 How signals are scored
- Resolution = Gamma `closed` + final outcome prices unambiguous (one ≥ 0.99, rest ≤ 0.01). A closed market without that stays `closed`, not `resolved`.
- Brier (`(p - o)²`) only for types whose `model_prob` is a real estimate: NEWS_LAG and LONGSHOT. We also store the market's own Brier on the same signal (`market_brier`), so the track record shows whether we beat the price, not just a number in isolation.
- Realized gap, signed so positive = the market moved our way: `o - market_prob` for "up", `market_prob - o` for "down". NEG_RISK_SUM: payout of the whole set minus its cost (requires every leg resolved). Hit = realized gap > 0.
- Warnings (BOOK_FRAGILITY, RESOLUTION_RISK, FLOW with no direction) record the outcome but get no accuracy score.

## D-019 Track record honesty
`computeTrackRecord` only reads stored signals; no numbers are hard-coded or smoothed. Below 20 scored signals a type shows "not enough data yet". Hit rates are shown with Wilson 95% intervals. Bad numbers (Brier worse than market, negative realized gap) are displayed, not filtered.

## D-020 Auto-disable
Every outcomes run (default every 30 min) judges each non-warning type over 90 days: with ≥ 30 scored signals, it's disabled if its Brier is worse than the market's, if the hit-rate CI upper bound is < 50%, or (structural types) if mean realized gap is negative. Disabled types stop producing new signals (the engine skips them) and the reason is stored in `settings.signal_type_verdicts` for the track record page. A type re-enables automatically if later data recovers.

## D-021 Backtests
`pnpm worker backtest --days N` replays stored price snapshots through NEG_RISK_SUM, LOGICAL_INCONSISTENCY and (only with an out-of-sample table) LONGSHOT, using the real engine, then scores on known resolutions. Only top of book is replayed, so size filters are off. NEWS_LAG and FLOW are not backtested; the output says so.

## D-022 Wallet stats come from our own stored trades
`wallet_stats` is computed from public trades we stored on markets that later resolved (net shares per outcome, cost, payout), keyed by wallet hash. We don't call per-wallet endpoints with raw addresses for this, and `notes` is reserved for behavioural notes only.

## D-023 Web app reads the same Store as the worker
Next.js server components call the `Store` port directly (Postgres via a 5-connection pool; demo mode reads `data/demo-store.json` per request so `pnpm worker seed` shows up without restarting). The plan's Free delay (`visibleToPlan`) is applied server-side; the `signals` table has no public RLS policy, so the browser can never read undelayed signals directly.

## D-024 Extensionless relative imports in core
Turbopack doesn't map `./x.js` to `./x.ts` inside a transpiled workspace package, so `@edgeboard/core` uses extensionless relative imports (fine for tsc `Bundler` resolution, tsx and vitest).

## D-025 Demo clock
Fixture data is pinned to 2026-12-13 12:00Z. In demo mode, pages use "20 minutes after the newest stored signal" as now, so the 15-minute Free delay and "x ago" labels behave sensibly offline. Production always uses the wall clock. The demo banner says so.

## D-026 Price-history backfill
Markets in the snapshot set with < 3 stored points in 7 days get one `/prices-history?interval=1w&fidelity=60` call (max 50 per run). Those rows have mid only (no bid/ask), so they feed charts and "has the price moved" checks but never executable-price gaps.

## D-027 Accounts, billing, API
Magic-link auth via Supabase (`proxy.ts` refreshes the session). Stripe Checkout + Billing Portal; the webhook (signature-verified) is the only thing that changes `users.plan`, and RLS column grants stop users updating it. Elite API keys are random 192-bit `eb_…` strings shown once and stored as SHA-256. Alert channel destinations are validated (Discord webhook host, E.164 phone, Telegram numeric id) and channels outside the plan are dropped server-side. Rate limits are in-process fixed windows (login 5/15 min per IP and 3 per email, API 60/min per key); multi-instance deploys need a shared limiter (DEPLOY.md).

## D-028 Alert dispatcher
Matching is pure (`planAlerts` in core): open signals from the last 60 minutes → user prefs (types, min gap, min confidence, watchlist-only; warnings have no gap so the gap filter doesn't apply) → channels the plan includes (server-side, regardless of what's stored) → quiet hours in the user's IANA zone (wraps midnight) → daily cap counted in distinct signals, highest confidence first → dedupe on (user, signal, channel). The worker re-checks dedupe right before each send; Postgres also has a partial unique index on sent rows. Transient provider errors (429/5xx) retry twice with backoff and are retried on the next run; permanent ones (4xx, invalid destination) are logged as failed and dead-lettered. Senders only talk to fixed provider hosts; the stored Discord URL is re-validated before use. Fixture/demo mode and `--dry-run` never send. `SIGNALS_PAUSED=1` pauses alerts too.

## D-029 Hardening
Health is computed in core (`jobHealth`, `dataHealth`, `overallHealth`): a job is stale after 3× its interval, each feed has a max age, and the system is "down" only when there's no market/price data at all. The worker serves it on `HEALTH_PORT/healthz`; the web app on `/api/health` and a public `/status` page with the dead-letter queue. Sentry is optional (`SENTRY_DSN`, `@sentry/node` in both processes, `sendDefaultPii: false`); the web app reports via Next's `onRequestError`. Strict security headers incl. CSP (inline scripts allowed because App Router needs them; move to nonces if third-party scripts are added). One root `.env` is loaded by both apps without overriding real env vars. The WebSocket live-book feed runs inside `worker run` when `WS_ENABLED=1` and re-subscribes after each ingest so new watches are picked up.

## D-030 Legal pages are templates
`/terms` and `/privacy` are drafts with bracketed placeholders and a visible "have a lawyer review before launch" banner. They are deliberately conservative: information service only, no custody, no advice, pseudonymous wallet data, no attempts to identify wallet owners.
