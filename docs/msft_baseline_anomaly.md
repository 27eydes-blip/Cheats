# Why MSFT / momentum (validation) scored percentile 0 (report-only investigation)

> **Status: resolved by freeze #3 (2026-12-02, client-approved).** A trade still open at the end of a window now counts its full length. The MSFT momentum validation percentile moved from 0.0 to 50.0 (still shown as n/a, too few trades); no verdict changed. The test named under "Not done" was replaced by `test_old_one_trade_baseline_bug_reproduced` and `test_one_trade_baseline_bug_fixed` in `tests/test_display.py`. The text below is the original report-only investigation.

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

---

**Pre-fix text below, kept exactly as written on 2026-12-02 before freeze #3.** Its statements about the current code ("no frozen code was changed", "one session short") describe the code BEFORE the fix; see the status note at the top for what changed.

**Status at the time of writing: explained. Report-only. No frozen code was changed, and no result was re-run.**

## What happened

In the validation window (2017-12-28 → 2022-06-10, 1,121 sessions), momentum on MSFT was long the whole time:
- It made one trade: in at the first open, still open at the end.
- So it is identical to buy-and-hold: +210.72% both.
- Yet all 200 random-entry runs beat it, so it scored percentile 0.

## Exact cause

1. **The trade is measured one session short.** The backtester records a trade still open at the end of the window as `sessions_held = 1120`: the last session's index minus the entry session's index. The position was actually held for all 1,121 sessions and valued at the final close. This happens in `backtester._close_trade`; `baselines.trade_durations` passes the number on.
2. **The random baseline then has only two ways to place it.** `random_schedule` puts one 1,120-session interval into a 1,121-session window. Only two placements exist:
   - **(0, 1120):** enter on the first session, but **exit at the open of the last session** (2022-06-10). Total return: +220.04%. This came up in 89 of the 200 seeds.
   - **(1, 1121):** enter **one session late** (2017-12-29) and hold to the final close. Total return: +211.54%. This came up in the other 111 seeds.
3. **Neither placement equals the strategy, and both happened to do better.**
   - The first avoided MSFT's −2.9% fall from open to close on 2022-06-10.
   - The second skipped a weak first session.
   - So all 200 random runs beat the strategy, and its percentile is 0.

## What it means

- The percentile reflects the mechanics of placing one long trade, not timing skill. With one or two possible placements, it would be 0 or 100 almost at random.
- The same one-session shortfall applies to any strategy whose last trade is still open at the end of a window. With many trades, one session out of the last trade barely moves the distribution. With very few long trades, it dominates.
- **Presentation fix (client-approved):** percentiles for systems with fewer than 5 trades in the window are shown as "n/a (too few trades)" and left out of the medians. This applies to the Phase 5 report, the Phase 4 report note and the dashboard.

## Not done

- Correcting the duration measurement would change frozen code (`src/backtest`) and the Phase 4 and 5 random-entry numbers. That needs your decision, a written reason and a new freeze, and validation would no longer be a clean check for that change.
- `tests/test_display.py::test_one_trade_baseline_quirk_is_reproduced` reproduces the mechanism on synthetic data.
