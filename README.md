# ONYX MERIDIAN - AI Trading Solutions

*Precision Beyond Prediction.*

> **Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.**

A measurable research process, not a market-guessing AI. Fixed rule-based strategies produce explicit signals, deterministic code tests them, and an independent risk engine can reject any trade. Results are judged with realistic costs, against buy-and-hold and against random entries, and a locked out-of-sample set is kept aside. A failed strategy is a valid result.

**Version 1 is backtesting and paper trading only.** There is no live order execution and no broker connection, and nothing in the code can reach a real account.

## The short answer

- **No strategy has shown an edge so far.** None of the ten strategies, the 20/50 variant or the combined system beat simply buying and holding after trading costs in a consistent way: not on GOOG in either period, and not on a majority of the 23 tickers in either period.
- **The locked out-of-sample test has not been run.** It has 0 calls (`metadata/locked_test_log.json` does not exist). Nothing has met the bar that would justify using it.
- **Nothing here is investment advice.** This is a research and simulation tool. No profitability is implied or guaranteed.
- **The price data is unofficial.** It comes from Yahoo Finance through yfinance, an unofficial and unlicensed scraper. Replace it with a licensed data feed before any real-money use.
- Every system therefore failed validation (`metadata/validation_status.json`). Paper trading places no orders, and the AI layer is off.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Data foundation | Done (approved) |
| 2 | Indicators and 10 strategies | Done (approved) |
| 3 | Signal engine, decision policy, risk engine | Done (approved) |
| 4 | Backtesting and validation | Done (approved); locked test NOT run |
| 5 | Multi-ticker robustness | Done (approved) |
| 6 | AI analysis layer | Done (approved); OFF (client instruction) |
| 7 | Paper trading | Done (approved); research_only |
| 8 | Audit log, final report, dashboard, README | Done (approved) |

## Setup

```bash
python -m venv .venv && source .venv/bin/activate   # tested on Python 3.13
pip install -r requirements.lock                     # exact tested versions (requirements.txt: minimums)
python main.py data                                  # downloads and validates GOOG, SPY, QQQ, ^IRX
python main.py data --universe                       # the 20-ticker Phase 5 universe
python -m pytest                                     # full test suite (needs the data from both commands above)
```

- **Tested with** Python 3.13, pandas 3.0, numpy 2.5, Streamlit 1.68, anthropic 2.16, plotly 7.2, yfinance 1.8. The dashboard needs Streamlit 1.68 or later.

- **Data is not committed.** Each machine downloads it again, and `metadata/data_log.json` (committed) records the hashes so any change in the source history is detected.
- **The AI layer needs an API key only when it is switched on.** `cp .env.example .env` and set `ANTHROPIC_API_KEY`, then set `ai.enabled: true` in `config/operations.yaml`. It is off by default, and the whole system works without it.
- **No broker SDK is installed or used.**

## How to run each phase

| Phase | Command | Output |
|---|---|---|
| 1 Data | `python main.py data` (`--universe` for Phase 5 tickers; `--report-only` rebuilds the report without downloading) | `data/`, `reports/data_quality.md`, `metadata/data_log.json` |
| 2 Strategies | `python main.py signals` | signal counts on the development split only |
| 3 Policy and risk | `python main.py policy` · `python main.py stress` | policy and risk-rule counts, stress scenarios |
| 4 Backtest | `python main.py freeze --reason "..."` then `python main.py backtest` | `reports/phase4/` (report, charts, interactive dashboard) |
| 5 Multi-ticker | `python main.py multiticker` | `reports/phase5/` |
| 6 AI | `python main.py ai-review` | `reports/phase6/ai_backtest_review.json` (status `disabled` while off) |
| 7 Paper | `python main.py validation-status` · `python main.py paper run [--refresh]` · `paper status / approve ID / reject ID / kill / release --reason "..."` | `logs/paper.sqlite`, audit log |
| 8 Report and dashboard | `python main.py report` · `python main.py serve` (sign-in required) · `python main.py dashboard` | `reports/final/onyx_meridian_report.html`, the 9-page dashboard |

`backtest` and `multiticker` refuse to run unless every frozen file and the config match the latest freeze. Every command is recorded in the audit log's `runs` table, with its config hash, number of freezes, locked-test call count and git commit.

## How to read the results

- **Start with the final report:** `reports/final/onyx_meridian_report.html`. It is one self-contained file that works offline. It opens with the answer, then shows the equity curves of every strategy against buy-and-hold, drawdowns, the metrics table, the multi-ticker results and the method and limitations.
- **Beat buy-and-hold** means total return after costs above buying and holding the same ticker over the same window. An edge would need that in both development and validation, on GOOG and on a majority of the Phase 5 tickers.
- **Development** (2004-2017) is in-sample. **Validation** (2017-12-28 to 2022-06-10) was not used to set anything. The **locked test** (2022-06-13 to 2026-12-01) has never been read.
- **Breaker OFF = signal quality.** The 25% drawdown breaker stays tripped for the rest of a backtest once it trips (client decision). Breaker-ON results therefore mostly show when it tripped.
- **Random-entry percentile:** the share of random-entry runs, with the same trade lengths, that the system beat. 50 means no better than luck.
  - With fewer than 5 trades it is shown as "n/a (too few trades)".
  - Phase 5 uses 200 seeds (about ±3-4 points); GOOG breaker-ON uses 1,000.
  - Since freeze #3 (a bug fix to this baseline made after validation results were seen), validation is no longer a clean check for these percentiles. Which ones changed: `reports/final/freeze3_percentile_changes.md`.
- **Many comparisons were made.** Some cells will look good by luck, so judge by counts and medians, never by the best cell.
- **Dashboard** (`python main.py serve`, sign-in required, see [Dashboard sign-in](#dashboard-sign-in)): nine pages, each with the disclaimer at the top and bottom and a collapsed **"What am I looking at?"** box in plain English.
  - **Overview** (the first page): the answer, the validation table, system status (freeze, locked test, kill switch, paper mode) and today's shadow book.
  - **Live (shadow)**: what the frozen combined system *would* hold, see [Live shadow positions](#live-shadow-positions).
  - **Data Quality**
  - **Strategy Signals**: through the end of validation only, plus paper-era sessions.
  - **Backtest Results**
  - **Risk Status**
  - **AI Analysis**
  - **Paper Trading**: the kill-switch button and approval queue.
  - **Audit Log**

## Dashboard sign-in

Every dashboard page requires sign-in before it reads or shows anything, including data, reports and the audit log.

```bash
cp .env.example .env                       # then set ONYX_AUTH_DB to an absolute path OUTSIDE this repository
python main.py users add alice --role operator   # asks for the password twice (min. 12 characters)
python main.py users add bob --role viewer
python main.py serve                       # http://127.0.0.1:8501
```

`streamlit run src/dashboard/app.py` also works (same sign-in, same fail-closed check, bound to 127.0.0.1 by `.streamlit/config.toml`), but `python main.py serve` reads `.env` and checks the configuration before starting.

- **Users** live in a SQLite file at `ONYX_AUTH_DB`, outside the repository (a path inside it is refused). The file is created owner-only (0600, folder 0700), and the dashboard refuses to start if anyone else can read or write it. **Passwords are stored only as salted argon2id hashes**, never in plain text. A password is typed at a hidden prompt (or given on one line of standard input with `--password-stdin`); it is never a command-line argument, so it cannot reach shell history or the audit log.
- **User commands:** `python main.py users add | reset-password | set-role | disable | enable | unlock | list`. A password reset also clears a lockout.
- **Roles:**
  - `viewer`: read-only, every page.
  - `operator`: can also use the kill switch and approve or reject simulated orders.
  - Viewers do not see those buttons, but hiding them is not the protection. Every kill-switch and approval action re-checks the session and the role against the user database at the moment of the click (`src/auth/actions.py`), so a demoted, disabled or timed-out user is refused even with the button still on screen. The action is recorded with the signed-in username.
- **Lockout:** after 5 failed sign-ins in a row (`ONYX_LOGIN_MAX_FAILURES`) the name is locked for 15 minutes (`ONYX_LOGIN_LOCKOUT_MINUTES`). Unknown names lock the same way, so the answer never reveals whether a user exists. Lockouts are stored in the user database and survive a restart. `python main.py users unlock NAME` clears one.
- **Sessions:** signed out after 15 minutes without activity (`ONYX_SESSION_TIMEOUT_MINUTES`), or with the **Log out** button in the sidebar. The session is held on the server for one browser tab, so reloading the page asks for sign-in again.
- **Audit:** every sign-in, failed sign-in, lockout, refused sign-in while locked, logout, session expiry, refused action and user change is written to the append-only audit log (`control_events`, events starting `auth_`). Passwords and hashes are never logged.
- **Fails closed:** if `ONYX_AUTH_DB` is unset, points inside the repository, is missing, is readable by others, holds no active user, holds a password that is not an argon2id hash, or a timeout or lockout setting is invalid, `python main.py serve` exits with an error, and a dashboard started any other way shows only that error.
- **Localhost only by default.** `python main.py serve` and `.streamlit/config.toml` bind to `127.0.0.1`. **If the dashboard is ever exposed beyond this machine, it must be served over HTTPS through a reverse proxy** (for example nginx or Caddy with a TLS certificate) that forwards to `127.0.0.1:8501`. Without HTTPS, passwords and session traffic cross the network in clear text. `python main.py serve --address ...` warns when given a non-local address.

## Live shadow positions

**Hypothetical, never traded.** Every system failed validation, so the paper account stays in `research_only` mode and places no orders. The **Live (shadow)** page shows what the frozen combined system *would* hold if it were allowed to trade:

- **Same machinery as the backtests:** the frozen strategies, decision policy, risk engine (drawdown breaker ON, as in paper trading), cost model and next-open fills (`src/shadow/engine.py`).
- **Paper-trading era only:** it starts with the first session after the locked test end (2026-12-01). The first decision is taken at the close of that session, exactly as the paper runner does; nothing is decided or measured on an earlier row. Earlier rows are read only as indicator warm-up, through the paper runner's audited loader (each read is in the audit log).
- **It shows:** the shadow position, value since 2026-12-02 against buy-and-hold GOOG, what it would do at the next open and why, each strategy's vote today, and the shadow trades.
- **It keeps no state and places nothing:** it is recomputed from the price data, never writes to the paper account, and a test proves it.
- **Daily, not live:** the data are daily prices. It updates after the US close when new prices are fetched:
  - **Refresh now** on the Live page (operators only, re-checked on the server and logged with the user) runs `python main.py paper run --refresh`.
  - **Optional daily update** on your own Mac or Linux computer: `python main.py schedule install` (and `schedule status`, `schedule remove`). It runs every day at 23:00 UTC, after the close in New York, through a per-user LaunchAgent (Mac) or one tagged crontab line (Linux). Nothing is scheduled unless you run that command; the setup script asks first.
- **A few days or weeks of shadow results say nothing about skill.** Judge it over months, against buy-and-hold.

**One-step setup on a Mac or Linux computer:** `bash scripts/setup_onyx_meridian.sh` downloads the code, installs the tested libraries, sets up sign-in, offers the price download, the daily update and (on a Mac) a double-click Desktop launcher, then starts the dashboard.

## Safety rules built into the code

- **Frozen code and config.** The strategies, indicators, engine, risk engine, backtester, split code and config values are hashed (`metadata/freeze_log.json`, 4 freezes). Since freeze #4 the data cleaner, trading calendar, Phase 5 runner and the price data themselves are frozen too. After any result was viewed, nothing was changed in response to it. The later changes were client-approved and recorded with a written reason: a bug fix (freeze #3) and the audit fixes that extended the freeze without changing any result (freeze #4).
- **One way into the locked set.** Only `run_locked_oos_test()` can read locked-period rows for research (the paper runner's indicator warm-up is the one audited exception). It needs a written reason and a matching freeze, and it logs every call. It has never been called.
- **The dashboard requires sign-in and fails closed.** Every page needs a signed-in user; the kill switch and approvals need the operator role, re-checked on the server at the moment of the action. See [Dashboard sign-in](#dashboard-sign-in).
- **Operational switches sit outside the freeze.** `config/operations.yaml` holds AI on/off, paper mode, the config kill switch, and an explicit opt-in for systems that failed validation (empty). None of them can change a signal, a policy decision, a risk limit or a cost.
- **Claude can never trade.** `src/ai` has no import path to the paper broker or any execution code (a test walks the import graph). Its replies are checked against a schema and against the input before they are kept, and every call is logged.
- **Paper trading is simulated and fails closed.**
  - The default mode, `research_only`, places no orders.
  - A system that failed validation places nothing in any mode unless the client lists it.
  - The kill switch (config, CLI or dashboard button) cancels open policy orders immediately; forced stop-loss and breaker exits still execute.
  - There is no broker connection anywhere.
- **The audit log is append-only.** `logs/audit.sqlite` holds:
  - `runs`, `config_snapshots`
  - `signals`, `decisions`
  - `rejections` (with the rule that triggered), `risk_events`
  - `order_events`, `control_events`
  - `ai_calls`

## Limitations

- **yfinance is an unofficial, unlicensed source.** Replace it with a licensed data feed before any real-money use.
- **Daily bars only.** VWAP is an approximation; stops trigger on the close and fill at the next open, so a gap can lose much more than the 10% stop.
- **GOOG's history is dominated by a long bull market**, which makes buy-and-hold a demanding benchmark. The Phase 5 universe is today's large caps and ETFs, so survivorship bias flatters buy-and-hold further.
- **Single-position, long-only, one ticker at a time.** There is no portfolio of strategies and no shorting (disabled).
- **The Phase 10 portfolio simulator is mechanics only.** It is tested on synthetic data; no strategy has been run on real data with it, and its defaults are not pre-registered. The current universe has no delisted companies, so its delisting handling has only been exercised on synthetic data.
- **Signal quality is untested on the locked period.** Because nothing showed an edge, the locked test has deliberately not been run.
- **Paper trading starts after 2026-12-01.** It needs new daily data (`paper run --refresh`). Until then it has nothing to process, and it never replays past sessions.
- **The AI layer has only been tested with a fake client.** It is off, and no real API call has been made.
- **Random-baseline runs keep their risk rejections in memory only.** Main, walk-forward, multi-ticker and paper runs write theirs to the audit log. (Before the 2026-12-03 audit fixes this line wrongly said walk-forward runs were not logged.)
- **Costs can occasionally improve a run** through the risk engine: the stop-loss is measured from the entry fill price, which costs raise, so a stop or the drawdown breaker can fire a session sooner and avoid a further fall. The audit found 44 of 1,150 real-cost runs above their zero-cost twins, all this way, and 0 of 980 on identical trade paths. Without the risk engine, costs never help on the same schedule (`tests/test_cost_paths.py`). No rule was changed.

## Pre-registration

The decision policy, risk limits, costs, data split, regime definitions and multi-ticker universe were written into `config/settings.yaml` on 2026-12-02, **before any strategy results existed**. Git history is the evidence, and tests guard the values. No parameter, policy or risk value has been changed in response to any result.

## Phase details

### Phase 1: data

```bash
python main.py data     # download, clean, validate, log, report
python -m pytest        # full test suite (needs the data from the command above)
```

The command downloads GOOG, SPY, QQQ and ^IRX (13-week T-bill yield, used as the risk-free rate). It then:

1. Saves each raw download **unmodified** to `data/raw/<TICKER>_<UTC timestamp>.parquet`. Raw files are never overwritten.
2. Hashes the primary columns (Open, High, Low, Close, Volume, Dividends, Stock Splits) and compares them with the previous download recorded in `metadata/data_log.json`. The result is one of `identical`, `extended_history_unchanged` or `history_changed`.
3. Cleans the data into `data/processed/<TICKER>.parquet` and records every transformation in the data log.
4. Validates the data, prints the quality report and saves it to `reports/data_quality.md`.

Data files are **not committed**. Each session re-downloads them, and the hashes in the committed `metadata/data_log.json` show whether the source changed any history. To run the tests offline without data, set `ONYX_ALLOW_MISSING_DATA=1`. This explicitly skips the real-data tests; it never passes them silently.

#### Conventions

- **Dates:** every date is the America/New_York trading-session date, stored timezone-naive.
- **Prices:** `open/high/low/close` are split- and dividend-adjusted. We compute the dividend factor ourselves from Yahoo's split-adjusted Close and the dividend amounts (each ex-date multiplies earlier prices by `1 - D / previous close`). We then cross-check it against Yahoo's Adj Close: the maximum difference observed is about 1e-6.
- **Why not hash Yahoo's Adj Close:** Yahoo recalculates it on every request with float noise, so it would report false "history changed" results. Our own adjustment is fully reproducible from the hashed primary columns.
- **Raw audit columns:** `raw_open/high/low/close` (Yahoo's values, split-adjusted only), `adj_factor`, `adj_close_yahoo`, `dividends`, `splits`.

#### Validation rules

| Check | Severity |
|---|---|
| Duplicate dates, NaNs, zero or negative prices | ERROR (later phases refuse the data) |
| Missing NYSE sessions, rows on non-session dates, zero volume, inconsistent OHLC, adjustment factor problems, stale data | WARNING |
| One-day adjusted move above 20%, volume below 1% of the 50-day median, configured known events | FLAG: kept for manual review, **never deleted** |
| Split continuity (proves there is no price cliff), dividends, largest move, cross-check with Yahoo | INFO |

All thresholds live in `config/settings.yaml`.

#### Known data notes

- **GOOG before 2014-04-03** is Yahoo's history of the original Google share (later GOOGL). Class C began regular trading on 2014-04-03. The 2014-03-27 "split" of 2.002 is the Class C stock dividend, and 2015-04-27 (1.00275) is the Class C adjustment payment. Volume on 2014-03-27 to 2014-04-02 is thin when-issued trading. All of this is flagged in the report.
- **Split adjustment is verified by tests** on GOOG's 2.002-for-1 split (2014-03-27): no cliff in the adjusted series, while an unadjusted series would show about -50%. The 2022-07-18 20-for-1 split falls in the locked period, so tests no longer read it; the validator still checks it at ingestion, and the report counts that finding without showing it.
- **Locked-period data is guarded** (2026-12-03 audit fix). `load_processed()` returns rows only up to the validation end (2022-06-10). Later rows go to exactly two callers: the locked test, and the paper runner's warm-up loader, whose every call is written to the audit log. Any other request for them is refused. The data-quality reports and the Data Quality page show no locked-period date, move or row, only how far the data runs. `python main.py data --report-only` rebuilds the reports from the stored files without downloading.
- **^IRX** follows the bond-market calendar, so gaps on NYSE sessions are reported as INFO. It went briefly negative in March 2020, which is real history.

### Phase 2: indicators and strategies

```bash
python main.py signals   # signal statistics on the GOOG DEVELOPMENT split only (no performance numbers)
```

- **Indicators** (`src/indicators/indicators.py`): pure, vectorized, causal functions. They cover SMA, EMA, Wilder RSI, MACD, Bollinger Bands, z-score, true range and ATR (Wilder), Donchian channels, the rolling daily VWAP approximation, volume ratio (compared with the *prior* n sessions), the 12-1 lookback return and realised volatility. Each is unit-tested against hand-calculated values, with the working shown in `tests/test_indicators.py`.
- **Strategies** (`src/strategies/`): ten strategies on one `BaseStrategy` interface. Each docstring states its entry, exit and risk rules, and every parameter is read from `config/settings.yaml` (a test checks that config keys and required parameters match exactly). `registry.py` lists 11 entries: the ten strategies plus the 20/50 crossover variant.
- **Signal schema:** `date, strategy, signal (-1/0/+1), strength [0,1], reason, target_position`.
  - `+1` = the rules say be long; `0` = no view; `-1` = the strategy's mirror-image bearish rule is active.
  - With shorting disabled, `-1` maps to `target_position = 0` (flat).
  - A signal at the close of day t is executed at the open of day t+1.
- **VWAP** is a rolling daily *approximation* (a 20-session volume-weighted typical price). True VWAP needs intraday data. It is flagged `exclude_from_headline: true` and excluded from the decision-policy vote.
- **No-look-ahead test** (`tests/lookahead.py`): runs on every registered strategy, on synthetic data and on the real GOOG development split. At 30 random cut points it checks that every output up to day t is identical after:
  - removing all rows after t;
  - shuffling the rows after t;
  - replacing the rows after t with garbage values.

  Two deliberately broken strategies are kept in the suite to prove the checker catches look-ahead.

### Phase 3: signal engine, decision policy, risk engine

```bash
python main.py policy   # policy and data-rule counts on the GOOG DEVELOPMENT split only
python main.py stress   # synthetic stress scenario for every risk rule
```

- **Signal engine** (`src/engine/signal_engine.py`): runs every strategy and stacks all signals into one table. A failing strategy fails the run.
- **Decision policy** (`src/engine/decision_policy.py`): reads its numbers only from the locked `decision_policy` config. The voters are the 9 primary strategies; VWAP and the 20/50 variant do not vote.
  - Enter when at least 4 voters say long, their average strength (over the long voters) is at least 0.5, and at most 2 vote exit (−1).
  - Exit when at least 4 vote exit.
  - Otherwise hold. Nothing trades until all 9 voters have left warm-up.
- **Sizer** (`src/engine/sizer.py`): sizes positions at `max_position_pct` × equity, in whole shares, keeping cash for costs. If a gap at the next open makes an order unaffordable, it is cut to the affordable quantity.
- **Risk engine** (`src/risk/risk_engine.py`): independent of the strategies and the policy. The kill switch blocks entries and policy orders, but forced risk exits (stop-loss, drawdown breaker) always go through (client decision, Phase 3 review). It receives a proposal plus the portfolio state and returns approve or reject with the triggering rule.
  - Rules: kill switch (either config flag, or the runtime button), malformed order, drawdown breaker, daily-loss halt, stop-loss re-entry block, stale data, missing data, low volume, max position size, max total exposure, insufficient cash, and short selling (disabled).
  - Forced exits: stop-loss (close ≤ entry fill × 0.90, exit at the next open) and the drawdown breaker (25% from peak: closes everything and stays tripped until a manual reset).
  - Exits are always allowed, except that the kill switch blocks policy exits.
  - The breaker can be disabled per run (`drawdown_breaker_enabled=False`) for the side-by-side comparison in Phase 4.
- **Audit log** (`src/logging_utils/audit_log.py`): an append-only SQLite log (`logs/audit.sqlite`, not committed). Every rejection records the rule, all rules that failed, the values checked and a UTC timestamp. Every risk event is logged too.
- **No-look-ahead test:** extended to the signal engine, the decision policy, the risk engine (through a minimal cost-free simulator used only for testing) and policy plus risk end to end.

### Phase 4: backtesting and validation

```bash
python main.py freeze --reason "..."   # record config + code hashes (a written reason is required)
python main.py backtest                 # development + validation only; refuses to run unless frozen
```

- **Fixed split dates** (in `config/settings.yaml`, committed on their own before any validation use):
  - development 2004-08-19 → 2017-12-27;
  - validation 2017-12-28 → 2022-06-10;
  - locked test 2022-06-13 → 2026-12-01.
- **Freezes** (`metadata/freeze_log.json`):
  - **#1** was recorded before any validation data was read;
  - **#2** was recorded before any development or validation result was computed. Its config differs from #1 only by the client-approved `walk_forward.test_window` entry, which a test verifies.
  - **#3** (client-approved bug fix) changed only the random-entry baseline: a trade still open at the end of a window now counts its full length. No strategy, policy, risk or cost change; config values identical to #2. Validation is no longer a clean check for random-entry percentiles.
  - **#4** (client-approved, 2026-12-03 audit fixes): extends the freeze to the data cleaner, the trading calendar and the Phase 5 runner. It also freezes the price data itself: a SHA-256 of every dataset's processed values through the locked-test end, with later paper-era rows excluded. It adds provenance and attribution fields. No strategy, policy, risk, cost or result change. Because the data is frozen, a source revision of history (for example a new dividend that re-adjusts earlier prices) now breaks verification by design.
- **Backtester** (`src/backtest/backtester.py`): event-driven.
  - A signal at the close of day t fills at the open of day t+1 through the shared cost model: 1 bp commission, 1 bp spread per side, 5 bp slippage.
  - $100k start, whole shares, idle cash earns the T-bill rate (^IRX), and the risk engine runs in the loop.
  - A position still open at the end is valued net of selling costs.
- **What is run:**
  - every strategy on its own, plus the combined system, each with the drawdown breaker ON and OFF;
  - buy-and-hold GOOG, SPY and QQQ;
  - the random-entry baseline: 1,000 seeds per system and period, using the system's own trade lengths at random positions;
  - regime breakdowns, calendar-year walk-forward windows, one-at-a-time parameter perturbations (development only, never adopted), and the count of everything tested.
- **Results:** `reports/phase4/phase4_results.md` plus PNG charts. Outputs are generated, not committed.
- **`run_locked_oos_test(reason)`** (`src/backtest/locked.py`): the only code path that reads locked-period rows.
  - It requires a written reason, refuses if config or code differ from the latest freeze, and logs every call (including refusals) to `metadata/locked_test_log.json`.
  - **It has not been run.**
- **Project rule (client):** once any development or validation result has been viewed, no strategy parameter, policy number or risk value may change in response. Any change or bug fix must be raised with the client first, recorded with a written reason in a new freeze, and noted as no longer cleanly validated.

### Phase 5: multi-ticker robustness

```bash
python main.py multiticker   # same frozen system on 23 tickers, development + validation only (refuses unless frozen)
```

- The same frozen strategies, policy, risk rules and costs on GOOG, SPY, QQQ and the 20 pre-registered tickers, with the same fixed windows; no row after 2022-06-10 is read for any ticker.
- Reports how many tickers each system beats buy-and-hold on, the median excess return and the random-entry percentile (200 seeds; GOOG breaker-ON keeps Phase 4's 1,000), breaker on and off, with every cell shown (`reports/phase5/phase5_results.md`).

### Phase 6: AI analysis layer (research summaries only)

- **Claude never places orders.** `src/ai` has no import path to the paper broker, the backtester, the risk engine, the sizer or the dashboard; a test walks the import graph to prove it.
- **Inputs and outputs are JSON.** Claude gets deterministic JSON (signals, votes, indicators, risk status, account) and must return JSON matching a strict schema. The content is then checked against the input: no invented strategies, nothing listed as both agreeing and conflicting, and a backtest review must name exactly the systems the numbers say beat buy-and-hold.
- **Failures fall back gracefully.** Anything that fails is discarded and logged, and the caller gets "AI analysis unavailable". That covers: AI disabled, no key, API errors, refusals, cut-off replies, and schema or content failures.
- **Everything is logged.** Every call is recorded in the `ai_calls` audit table: the full prompt, the raw reply, the model requested and the model that actually served it, the request id and the token usage.
- **Off by default.** Switch it on with `ai.enabled: true` in `config/operations.yaml` and `ANTHROPIC_API_KEY` in the environment. The model is `claude-sonnet-5-5` (from `settings.yaml`).
- **Command:** `python main.py ai-review` writes Claude's plain-English review of the saved Phase 4 and 5 results.

### Phase 7: paper trading (simulated only)

- **Where the switches live:** `config/operations.yaml`, deliberately kept outside the freeze. It holds the autonomy mode, the config kill switch and the explicit opt-in list for systems that failed validation.
- **What a run does:** `python main.py paper run [--refresh]` handles each new session once, after its close. The steps are signals → decision policy → gates → risk engine → simulated order. Orders fill at the next open, using the backtester's cost model.
- **Sessions it will process:** only sessions after the locked test end (2026-12-01). Earlier rows are used only to warm up the indicators, and a session is never replayed.
- **Gates:**
  1. `research_only` mode (the default) produces signals and AI summaries only.
  2. A system that **failed validation** places nothing in any mode, unless it is listed in `paper.enable_failed_systems`. Every system failed, see `metadata/validation_status.json` and `python main.py validation-status`. A missing record counts as failed.
  3. The kill switch, set either in config or with the dashboard button (operator role only).

  After the gates, the independent risk engine reviews the order. `human_approval` puts it in the approval queue; `auto_paper` queues it.
- **Kill switch** (`python main.py paper kill --reason ...` or the dashboard button):
  - It cancels every open policy order immediately and refuses approvals.
  - Forced stop-loss and drawdown-breaker exits still execute, so a position can always be closed.
- **Control page:** the dashboard's Paper Trading page (`python main.py serve`) shows the kill-switch button, the approval queue, the account, orders, sessions, AI summaries and control events. Approvals are also available from the CLI with `paper approve|reject ID`.
- **Audit tables:** `signals`, `decisions`, `order_events`, `control_events` and `config_snapshots`, all append-only.

### Phase 10: multi-asset portfolio simulator (mechanics only)

**Status: mechanics built and tested; no strategy has been run on real data with it, and no performance result exists.** The defaults in `config/portfolio.yaml` are engine defaults, not pre-registered research parameters.

- **Code:** `src/portfolio/` (engine, sizing, schedule, portfolio risk engine, reports) and `config/portfolio.yaml`. Both are outside the frozen folders and separate from `config/settings.yaml`, so freeze #4 still verifies; they are proposed for freeze #5 (needs client approval).
- **Holdings:** many positions at once, whole shares, long-only. A cash buffer (default 2% of equity) is kept at every rebalance.
- **Rebalance schedule:** monthly by default (also weekly, daily, or every N sessions). Month and week ends come from the XNYS exchange calendar, not from the data, so the schedule cannot depend on a future bar. Orders are decided at the close of a rebalance date and fill at the next open.
- **Selection:** rank by a caller-supplied score at the decision close; hold the top N or the top quantile (ties broken by name). With `exit_on_drop` a holding that leaves the selection is sold; without it, it is kept and logged.
- **Sizing:** equal weight or volatility-scaled (inverse volatility over a lookback), with a cap per position (the excess is redistributed, then left in cash) and the group cap.
- **Costs, fills and look-ahead:** the same `CostModel` as the single-ticker backtester (commission, spread, slippage), next-open fills (sells before buys, buys cut to the cash available and logged), overnight interest at ^IRX, and the final day valued net of selling costs. At the close of d the engine reads only data dated d or earlier.
- **Corporate actions and delistings:** explicit `CorporateAction` records (split, cash dividend, delisting). With adjusted prices (the current data) splits and dividends are logged and not re-applied; with unadjusted prices they change shares (cash in lieu for fractions) and cash, and rescale pending orders. A delisted holding is liquidated at its last available close through the cost model with a logged note, and its pending orders are cancelled. A missing bar is never silent: the holding keeps its last close and a `stale_price` note is written.
- **Portfolio risk engine** (`src/portfolio/risk.py`, a new class; the single-ticker `RiskEngine` is unchanged): total exposure cap, per-position cap, group or sector concentration cap, insufficient cash, a daily-loss halt (no new buys decided that session) and a drawdown breaker (liquidate everything; stays tripped, like the single-ticker breaker). Every cut or rejection is logged with the rule, the values and the quantity kept.
- **Reports** (`src/portfolio/report.py`): exposure by session, turnover (per rebalance and annualised), holding periods, and per-position contribution. Contributions plus cash interest equal final equity minus starting capital (tested).
- **Tests** (36): `tests/test_portfolio.py` (hand-calculated two-asset cash, holdings, costs and equity; a delisting; rebalance timing; schedules; corporate actions; caps; risk rules; reports) and `tests/test_portfolio_lookahead.py` (the shared no-look-ahead check extended to the portfolio engine, six deliberate breakages that it must catch, the single-ticker results byte-identical to before Phase 10 via 26 stored fingerprints, and the frozen code unchanged since freeze #4).

---

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*
