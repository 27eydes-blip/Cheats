# Changelog

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

Fixes from the 2026-12-03 audit (defect register approved by the client). No strategy, policy, risk or cost value changes in any entry.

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
