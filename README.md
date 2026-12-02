# ONYX MERIDIAN - AI Trading Solutions

*Precision Beyond Prediction.*

> **Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.**

A measurable research process, not a market-guessing AI: fixed rule-based strategies produce explicit signals, deterministic code tests them, an independent risk engine can reject trades, and results are judged with realistic costs and a locked out-of-sample set. A failed strategy is a valid result.

**Version 1 is backtesting and paper trading only.** There is no live order execution and no broker connection.

## Status

| Phase | Scope | Status |
|---|---|---|
| 1 | Data foundation | Done (approved) |
| 2 | Indicators and 10 strategies | Done (approved) |
| 3 | Signal engine, decision policy, risk engine | Done (approved) |
| 4 | Backtesting and validation | Done (approved); locked test NOT run |
| 5 | Multi-ticker robustness | Done (approved); no system beat buy-and-hold on a majority of tickers |
| 6 | AI analysis layer | Built (awaiting client approval); off by default |
| 7 | Paper trading | Built (awaiting client approval); research_only by default |
| 8 | Logging, report, dashboard | Not started |

## Setup

```bash
python -m venv .venv && source .venv/bin/activate   # Python 3.11+
pip install -r requirements.txt
cp .env.example .env    # only needed for the AI layer (Phase 6)
```

## Phase 1: data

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

### Conventions

- **Dates:** every date is the America/New_York trading-session date, stored timezone-naive.
- **Prices:** `open/high/low/close` are split- and dividend-adjusted. We compute the dividend factor ourselves from Yahoo's split-adjusted Close and the dividend amounts (each ex-date multiplies earlier prices by `1 - D / previous close`). We then cross-check it against Yahoo's Adj Close: the maximum difference observed is about 1e-6.
- **Why not hash Yahoo's Adj Close:** Yahoo recalculates it on every request with float noise, so it would report false "history changed" results. Our own adjustment is fully reproducible from the hashed primary columns.
- **Raw audit columns:** `raw_open/high/low/close` (Yahoo's values, split-adjusted only), `adj_factor`, `adj_close_yahoo`, `dividends`, `splits`.

### Validation rules

| Check | Severity |
|---|---|
| Duplicate dates, NaNs, zero or negative prices | ERROR (later phases refuse the data) |
| Missing NYSE sessions, rows on non-session dates, zero volume, inconsistent OHLC, adjustment factor problems, stale data | WARNING |
| One-day adjusted move above 20%, volume below 1% of the 50-day median, configured known events | FLAG: kept for manual review, **never deleted** |
| Split continuity (proves there is no price cliff), dividends, largest move, cross-check with Yahoo | INFO |

All thresholds live in `config/settings.yaml`.

### Known data notes

- **GOOG before 2014-04-03** is Yahoo's history of the original Google share (later GOOGL). Class C began regular trading on 2014-04-03. The 2014-03-27 "split" of 2.002 is the Class C stock dividend, and 2015-04-27 (1.00275) is the Class C adjustment payment. Volume on 2014-03-27 to 2014-04-02 is thin when-issued trading. All of this is flagged in the report.
- **GOOG's 20-for-1 split (2022-07-18)** is verified by tests: the adjusted series moves -2.5% that day, while an unadjusted series would show -95%.
- **^IRX** follows the bond-market calendar, so gaps on NYSE sessions are reported as INFO. It went briefly negative in March 2020, which is real history.

## Phase 2: indicators and strategies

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

## Phase 3: signal engine, decision policy, risk engine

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

## Phase 4: backtesting and validation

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

## Phase 6: AI analysis layer (research summaries only)

- **Claude never places orders.** `src/ai` has no import path to the paper broker, the backtester, the risk engine, the sizer or the dashboard; a test walks the import graph to prove it.
- **Inputs and outputs are JSON.** Claude gets deterministic JSON (signals, votes, indicators, risk status, account) and must return JSON matching a strict schema. The content is then checked against the input: no invented strategies, nothing listed as both agreeing and conflicting, and a backtest review must name exactly the systems the numbers say beat buy-and-hold.
- **Failures fall back gracefully.** Anything that fails is discarded and logged, and the caller gets "AI analysis unavailable". That covers: AI disabled, no key, API errors, refusals, cut-off replies, and schema or content failures.
- **Everything is logged.** Every call is recorded in the `ai_calls` audit table: the full prompt, the raw reply, the model requested and the model that actually served it, the request id and the token usage.
- **Off by default.** Switch it on with `ai.enabled: true` in `config/operations.yaml` and `ANTHROPIC_API_KEY` in the environment. The model is `claude-sonnet-5-5` (from `settings.yaml`).
- **Command:** `python main.py ai-review` writes Claude's plain-English review of the saved Phase 4 and 5 results.

## Phase 7: paper trading (simulated only)

- **Where the switches live:** `config/operations.yaml`, deliberately kept outside the freeze. It holds the autonomy mode, the config kill switch and the explicit opt-in list for systems that failed validation.
- **What a run does:** `python main.py paper run [--refresh]` handles each new session once, after its close. The steps are signals → decision policy → gates → risk engine → simulated order. Orders fill at the next open, using the backtester's cost model.
- **Sessions it will process:** only sessions after the locked test end (2026-12-01). Earlier rows are used only to warm up the indicators, and a session is never replayed.
- **Gates:**
  1. `research_only` mode (the default) produces signals and AI summaries only.
  2. A system that **failed validation** places nothing in any mode, unless it is listed in `paper.enable_failed_systems`. Every system failed, see `metadata/validation_status.json` and `python main.py validation-status`. A missing record counts as failed.
  3. The kill switch, set either in config or with the dashboard button.

  After the gates, the independent risk engine reviews the order. `human_approval` puts it in the approval queue; `auto_paper` queues it.
- **Kill switch** (`python main.py paper kill --reason ...` or the dashboard button):
  - It cancels every open policy order immediately and refuses approvals.
  - Forced stop-loss and drawdown-breaker exits still execute, so a position can always be closed.
- **Control page:** `streamlit run src/dashboard/app.py` shows the kill-switch button, the approval queue, the account, orders, sessions, AI summaries and control events. Approvals are also available from the CLI with `paper approve|reject ID`.
- **Audit tables:** `signals`, `decisions`, `order_events`, `control_events` and `config_snapshots`, all append-only.

## Limitations (so far)

- **yfinance is an unofficial, unlicensed source.** It must be replaced by a licensed data feed before any real-money use.
- Daily bars only: no intraday data. This matters for the VWAP strategy and for when stops fill: stops trigger on the close and fill at the next open, so a gap can lose much more than 10%.
- Results cover a single stock (GOOG) whose history is dominated by a long bull market. Buy-and-hold is a demanding benchmark in that setting.
- Random-baseline runs keep their risk rejections in memory; only the main, walk-forward and robustness runs write rejections to the SQLite audit log.
- The Phase 5 universe is today's large caps, which introduces survivorship bias. The report will state this.

## Pre-registration

The decision policy, risk limits, costs, data split, regime definitions and multi-ticker universe were written into `config/settings.yaml` on 2026-12-02, **before any strategy results existed**. Git history is the evidence, and a test guards the decision policy values.
