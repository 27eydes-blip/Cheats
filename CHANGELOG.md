# Changelog

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

Fixes from the 2026-12-03 audit (defect register approved by the client). No strategy, policy, risk or cost value changes in any entry.

## 2026-12-04: easier dashboard and shadow positions (display and operations only)

- **Overview** home page (the answer, validation table, system status, today's shadow book, page guide) and a plain-English **"What am I looking at?"** box on every page.
- **Live (shadow)** page and `src/shadow/engine.py`: what the frozen combined system would hold in the paper-trading era (after 2026-12-01), computed with the frozen backtester. Hypothetical: nothing is traded and nothing is written to the paper account. No strategy, policy, risk, cost, mode or result changed; `config/operations.yaml` is unchanged (still `research_only`, no failed system enabled).
- **Refresh now** button (operators only, server-side check, logged with the user) and the optional daily update `python main.py schedule install|status|remove` (Mac LaunchAgent or Linux crontab line, 23:00 UTC).
- `scripts/setup_onyx_meridian.sh`: one-step setup for Mac/Linux, with optional daily update and Mac Desktop launcher.
- Tests: `tests/test_shadow.py` (paper-era start, no look-ahead, never trades, Live page, refresh role check, schedule, Overview verdict, explainers on every page), with deliberate breakages.

## 2026-12-04: dashboard authentication (security and access only)

- Every dashboard page requires sign-in before it reads or shows anything (`src/dashboard/common.py` gate, `src/auth/`). No strategy, policy, risk or cost value or any result changed; no frozen file changed; freeze #4 still verifies and the locked test is at 0 calls.
- Users and salted argon2id password hashes live in `ONYX_AUTH_DB`, outside the repository (owner-only file). New commands: `python main.py users add|reset-password|set-role|disable|enable|unlock|list` and `python main.py serve` (binds to 127.0.0.1, refuses to start on a missing or invalid configuration). `.streamlit/config.toml` also binds to 127.0.0.1.
- Persistent lockout after repeated failed sign-ins, idle timeout, logout button. Every sign-in, failure, lockout, logout, expiry, refused action and user change is written to the append-only audit log.
- Roles: `viewer` (read-only) and `operator` (kill switch, approvals). Dashboard actions go through `src/auth/actions.py`, which re-checks the session and role at the moment of the action; the actor is the signed-in user (the `ONYX_ACTOR` label is gone).
- New dependency: `argon2-cffi` (pinned in `requirements.lock`).
- Tests: `tests/test_auth.py` (35 tests, including deliberate breakages); existing dashboard tests now sign in, and tests on the real outputs use a copy of the audit log so test sign-ins never reach the real one.

## Phase 10 (2026-12-03): multi-asset portfolio simulator, mechanics only

- New `src/portfolio/` and `config/portfolio.yaml`, outside the frozen folders. Nothing in the frozen code, `config/settings.yaml`, any strategy, policy, risk or cost value changed; freeze #4 still verifies and the locked test is at 0 calls.
- No strategy was run on real data with the new engine and no performance result was produced.
- Tests: `tests/test_portfolio.py`, `tests/test_portfolio_lookahead.py` (36 tests); the shared look-ahead helper `tests/lookahead.py` gains `portfolio_lookahead_violations`. `tests/golden/single_ticker_hashes.json` holds 26 fingerprints of single-ticker results made from the code before Phase 10; a test checks they are unchanged.
- Proposed (not recorded, needs client approval): freeze #5 adding `src/portfolio/` and `config/portfolio.yaml` to the freeze.

## 2026-12-03

### A1. Audit log: append-only in the database, attribution columns, run linkage (M5, H2 part A, L2, L3)
- `logs/audit.sqlite`: every table now has `BEFORE UPDATE` and `BEFORE DELETE` triggers that abort with "audit log is append-only". Before the fix an `UPDATE` or `DELETE` on a copy of the log succeeded.
- Every table gains `system`, `breaker`, `period`, `window` and `parent_run_id` columns (added in place on an existing log; rows written before the fix keep NULL there, meaning "not recorded"). New rows always carry a value (`n/a` where a field does not apply). Writers set them with `AuditLog.context(...)`.
- Each `main.py` command records its run id as the parent; every row written during the command links to it. A run that writes rows registers a `start` row in `runs`, and `close()` writes its `end` row, so an aborted run shows as `incomplete` (`AuditLog.runs_status()`, `completed_runs()`).
- Run ids are unique (time to the microsecond plus a random suffix); before, two runs started in the same second shared an id.
- The dashboard opens the log as a reader (`track_run=False`) and does not register runs.
- Tests: `tests/test_audit_append_only.py`.

### A2. Phase 5 and paper attribution, provenance stamp, kill-switch event (H2 part A, M6 part A, L4)
- Phase 5 passes a recorder to the risk engine in each backtest, so its audit rows are now the risk engine's own records: every rule that fired, the rule values and the reference price. Before, they were rebuilt from the decision table with only the first rule, no values and no price. The run's equity, trades and decisions are unchanged (tested).
- Phase 5 rows carry `system`, `breaker`, `period` and `window`; `source` is the risk engine's own source (`signal` / `stop_loss` / `drawdown_breaker`) instead of a "system|breaker" label. Phase 5 now also writes its risk events (breaker trips, stop-loss hits), which it did not before.
- Phase 5 results (`meta.provenance`) and its run-registry entry carry a provenance stamp: git commit, uncommitted-changes flag, freeze number and hashes, whether the freeze verifies, config hash, audit run id and the SHA-256 of each processed data file used (`src/reporting/provenance.py`).
- Paper trading rows carry `system`, `breaker=on`, `period=paper` and `window=<session date>`.
- Paper trading no longer writes a `kill_switch_activated` event every session while the switch stays on; it is written once, when it turns on.
- Tests: `tests/test_attribution.py`.

### A3. Rejection counts: rows, unique intents, breaker trips, latest completed run only (M1)
- New `src/logging_utils/rejection_counts.py`. A rejected trade intent is a run of refusals by the same rule for the same run, system, breaker mode, period, window, ticker and side on consecutive XNYS sessions. On the saved Phase 5 run it gives 239,991 drawdown-breaker rows = 11,551 intents and 28,208 stop-loss re-entry rows = 1,182 intents, the same as the audit's hand count.
- The Phase 5 report and saved meta (`rejection_counts`) state rows, unique intents and breaker trips, with a plain explanation of why rows repeat.
- The Risk Status dashboard page shows the three counts for the latest completed Phase 5, Phase 4 and paper run. Raw row counts across all runs move into an expander, labelled as including repeated and aborted runs.
- `phase5 rerender` takes counts from the latest completed Phase 5 run only. Before, it took the run id that sorted last, completed or not.
- Tests: `tests/test_rejection_counts.py`.

### A4. Locked-data guard and redacted data-quality reports (M3, M2)
- `load_processed()` now returns rows only through the validation end (2022-06-10). Later rows go to exactly two named callers: the locked test (`run_locked_oos_test` on the call stack) and the paper runner's warm-up loader (`paper_runner.default_loader` with `include_locked=True`). Each paper call writes a `locked_rows_read_for_paper_warmup` control event to the audit log, and the paper runner still refuses any session inside the locked window, so no performance is computed on those rows. Any other request for locked rows raises `LockedDataError`.
- Data-quality reports (`reports/data_quality*.md`, plus a new `.json` summary) and the Data Quality dashboard page withhold every finding dated after the validation end. Each is replaced by a count ("N finding(s) inside the locked period, details withheld"), and row counts stop at that date. Only how far the data runs, the generation time and the content-hash range mention later dates.
- `python main.py data --report-only [--universe]` rebuilds a report from the stored processed files. There is no download and no change to the data or to `data_log.json`, and it refuses if any file's hash or finding counts differ from `data_log.json`. Both saved reports were rebuilt this way; the counts matched for all 24 datasets.
- Real-data split tests moved from the 2022-07-18 split (locked period) to the 2014-03-27 split (development). README updated.
- Tests: `tests/test_locked_guard.py`: refusal of every other caller; default returns nothing after the validation end; paper loader allowed and logged; locked test still reads its window (synthetic sandbox; real locked log untouched); a call-site scan; and the reports and dashboard show no locked data.

### A5. Costs and the risk engine documented and tested; docs corrections; tested versions pinned (M4, L1, L5, L6)
- M4: `tests/test_cost_paths.py`. (1) Without the risk engine, on the same schedule, costs never help: same trade dates, and real-cost equity is never above zero-cost equity except for whole-share rounding; final equity is always lower (40 random paths). (2) A hand-built path shows costs triggering the stop-loss one session sooner (the stop is measured from the cost-inclusive entry fill) and so ending above the zero-cost run. This is documented behaviour, not an edge; no rule changed. Note added to the README and `docs/limitations.md` (18a).
- L1: README and limitations no longer say walk-forward runs keep rejections in memory; they write to the audit log. Only random-baseline runs do not.
- L5: `docs/msft_baseline_anomaly.md`: the body is marked as pre-fix text kept as written, under the resolved-status note.
- L6: `requirements.lock` pins the exact versions the suite passed with; the README installs from it. `tests/test_environment.py` warns (does not fail) on any difference and checks that the lock file covers `requirements.txt`.
- (A4 follow-up) `test_breakage_signals_page_reading_past_validation_is_caught` now breaks both layers: the page's `history_through` cut and the `load_processed` guard. It checks that the guard alone keeps the Signals page clean, and that breaking both is caught.

### B. Freeze #4: wider freeze coverage, frozen price data, Phase 4 attribution and provenance (H1, H2 part B, M6 part B)
- `src/backtest/freeze.py` now also freezes `src/data/cleaner.py`, `src/data/calendar.py` and `src/multiticker/runner.py`. It records `data_hashes`: a SHA-256 of every dataset's processed values through the locked-test end (2026-12-01). Later rows (paper era) are excluded. `verify_freeze` reports `changed_data`, and any difference fails verification. A source revision of history (a new dividend or split re-adjusting earlier prices) therefore breaks the freeze by design. `freeze` refuses if a dataset file is missing.
- `src/backtest/phase4.py` (frozen; changed with client approval, then re-frozen as #4): every audit row from the main runs carries system, breaker, period and window, and walk-forward rows carry `period=walk_forward` and the year window. The run id is unique and the run is closed, so it is marked completed. `phase4_results.json`, the run-registry entry and the dashboard bundle meta (`reporting/capture.py`) carry the provenance stamp. No result logic changed.
- `src/logging_utils/backtest_audit.py`: the signal and decision rows that `main.py backtest` writes carry period and window, and signal rows carry the strategy as their system.
- Tests: `tests/test_freeze4.py`.
