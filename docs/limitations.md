# Onyx Meridian: known limitations and open questions

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

This is the single list of every known limitation and open question, as of v1.0-research-platform (2026-12-02).

## The headline facts

- **No strategy has shown an edge.** Every system failed validation (`metadata/validation_status.json`).
- **The locked out-of-sample test has not been run** (0 calls). The system has never been checked on 2022-06-13 to 2026-12-01.
- **There is no broker connection.** Nothing can trade real money.

## Data

1. **The data is unofficial and unlicensed.** It comes from Yahoo Finance through yfinance, a scraper. Yahoo can revise history, drop tickers or change its format without notice. Replace it with a licensed feed before any real-money decision.
2. **There is a single data source with no second source to cross-check against.** Hashes detect when Yahoo changes history, but cannot say which version is right.
3. **Survivorship bias.** The 23-name universe is today's large caps and ETFs, chosen in 2026, so buy-and-hold looks better than an investor could have known at the time. There are no delisted companies.
4. **Daily bars only.** There is no intraday data, so:
   - VWAP is a rolling 20-day approximation, not true VWAP;
   - stops are checked on the close, so a gap can lose much more than 10%;
   - fills assume the next open is achievable at the modelled cost.
5. **GOOG before 2014-04-03 is the history of the original Google share** (now GOOGL), with thin when-issued trading around the Class C creation. This is flagged in the data report.
6. **99 flags across the 24 datasets are kept for manual review.** These are large moves and low volume. They were reported, never deleted, and **not individually reviewed by a person.**
7. **The risk-free rate (^IRX) follows the bond calendar.** Its gaps are forward-filled, and if ^IRX is missing the rate falls back to 0%.
8. **Prices are split- and dividend-adjusted.** Dividends are treated as reinvested, with no taxes or withholding.

## Method and statistics

9. **Many comparisons.** More than 1,000 strategy, ticker, period and breaker combinations were run. Some will look good by chance, and no formal multiple-testing correction was applied; judge by counts and medians.
10. **Random-entry percentiles have sampling noise.** Phase 5 uses 200 seeds (about ±3–4 points); GOOG breaker-ON uses 1,000. With fewer than 5 trades the percentile is shown as n/a.
11. **Freeze #3 was a bug fix made after validation results were seen.** It changed only the random-entry baseline (open trades at the end of a window now count their full length). No verdict changed, but **validation is no longer a clean check for the random-entry percentiles.**
12. **The strategies are textbook rules with pre-registered textbook parameters.** Nothing was optimised, which is deliberate, but it means the search was narrow.
13. **Benchmarks.** GOOG's 2005–2017 history is a long bull market, which makes buy-and-hold a very demanding benchmark. A risk-adjusted bar (Sharpe, drawdown) was reported, but the pass criterion is total return.
14. **Robustness checks are diagnostic only.** Walk-forward windows and parameter perturbations were never adopted.

## Trading model

15. **Long-only, one position, one ticker at a time.** No shorting (disabled), no portfolio across strategies or tickers, whole shares only.
16. **Costs are fixed:** 1 bp commission, 1 bp spread per side and 5 bp slippage, the same for every ticker and period. There is no market impact, borrow cost, taxes or exchange fees.
17. **The 25% drawdown breaker stays tripped once it trips** (client decision). Breaker-ON results therefore mostly show when it tripped; signal quality is judged breaker-OFF.
18. **The kill switch blocks policy orders,** but forced stop-loss and breaker exits still execute (client decision).
18a. **Costs can occasionally improve a run.** The stop-loss is measured from the entry fill price, which includes costs, so with costs a stop (or the breaker) can fire a session sooner; if the price keeps falling, the earlier exit saves money. In the audit, 44 of 1,150 real-cost runs ended above their zero-cost twins, all this way (29 breaker, 15 stop-loss), and 0 of 980 on identical trade paths. This is how the pre-registered rules behave, not an edge; no rule was changed (`tests/test_cost_paths.py`).

18b. **The Phase 10 portfolio simulator is mechanics only.** It holds many positions with scheduled rebalances, the same costs and next-open fills, and a portfolio risk engine, but it has been tested on synthetic data only. No strategy has been run on real data with it and no performance result exists. Its defaults (`config/portfolio.yaml`) are not pre-registered, and it is not yet frozen (proposed freeze #5). Its delisting handling has only been exercised on synthetic data, because the current universe has none.

## Paper trading

19. **Simulated only.** It processes sessions after 2026-12-01, so **no paper session has been processed yet.** It needs new daily data (`paper run --refresh`), which depends on Yahoo.
20. **It is in research_only mode and every system failed validation,** so it places no orders. It trades GOOG and the combined system only.
21. **The simulated fills use the backtest cost model,** not real market fills.
21a. **The Live page's shadow positions are hypothetical.** They show what the frozen combined system would hold, recomputed from daily prices with the backtester; nothing is traded, even on paper. The shadow book has no history before 2026-12-02, so for weeks or months it is far too short to say anything about skill. It updates only when new daily prices are fetched (Refresh now or the optional daily update), and Yahoo's prices can be late or revised.
21b. **A data refresh re-downloads the full price history.** If Yahoo has revised past prices (for example after a dividend changes the adjusted series), the frozen data hashes no longer match: the freeze then reports the change and the frozen backtests refuse to run. The shadow book and paper trading still work. This is the freeze doing its job, but it means a refreshed machine may no longer reproduce the saved backtests.
21c. **The daily update runs on your own computer only while it is switched on and awake,** at 23:00 UTC every day. On Windows it is not available.

## AI layer

22. **It is off and has never made a real API call.** It was tested only with a fake client, and no API key has been provided. Real-model behaviour, cost and latency are untested.
23. **The model name is fixed in `settings.yaml`** (`claude-sonnet-5-5`). If that model is retired, the config must change.

## Software and operations

24. **Dashboard sign-in is local and single-factor.** Every page requires sign-in (argon2id-hashed passwords, persistent lockout, idle timeout, viewer and operator roles re-checked on the server; see the README). There is no second factor, no single sign-on and no password expiry. The dashboard serves plain HTTP on 127.0.0.1; **exposing it beyond the machine needs HTTPS through a reverse proxy.** Because lockouts are per username, anyone who can reach the sign-in page can lock an operator out for 15 minutes by guessing (an operator can be unlocked with `python main.py users unlock`). The command-line tools (`python main.py paper kill|release|approve|reject`) are not behind the dashboard sign-in: they rely on access to the machine and its files, and record the OS user as the actor.
25. **The audit log (`logs/audit.sqlite`), data and reports are not committed.** They live on the machine that ran them, and the audit log grows without limit (about 584,000 rejection rows so far).
26. **Not everything reaches the audit log.** Random-baseline runs keep their risk rejections in memory only. (Walk-forward runs do write to the audit log; this line wrongly said otherwise before the 2026-12-03 audit fixes.) Rows written before those fixes have no system, breaker, period or window recorded, and those older runs have no completion record.
27. **Tested on Python 3.13 and Linux only,** with the library versions pinned in `requirements.lock` (see README). Older versions and other operating systems were not tested.
28. **The full random-baseline runs are slow:** about 16 minutes for Phase 4 and about 2 hours for Phase 5 on 4 cores.

## Open questions for the client

- **A new research round:** what hypotheses, universe, data source, split and pass criteria should be pre-registered, and on what fresh data, given the current validation period has now been seen?
- **The locked test:** should it be reserved for a future system that passes validation, or retired? Running it on the current system would use it up for no decision.
- **Data licence:** which licensed provider, and should it include delisted securities and intraday data (for true VWAP and intraday stops)?
- **The breaker design:** should a future round allow a breaker reset or a cooldown, pre-registered before testing?
- **Paper trading:** keep it running in research_only to collect live signals, or pause it until a system passes?
- **AI layer:** whether and when to switch it on and provide the API key (currently off, at the client's instruction).
- **Dashboard hosting:** where will it run, who gets the operator role, and is a second sign-in factor or single sign-on needed if it is exposed beyond one machine?
