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
