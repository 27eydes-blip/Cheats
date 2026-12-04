# Onyx Meridian: summary of Phases 1 to 8

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

## The short version

**No strategy has shown an edge.** None of the ten trading rules, nor the combined system that lets them vote, beat simply buying and holding after trading costs in a consistent way. The final locked test has **not** been run, because nothing earned it.

## What was built

1. **Data.** Daily prices for 23 stocks and funds, plus the T-bill rate, downloaded from Yahoo Finance. The raw files are kept unedited. Every download is fingerprinted, every cleaning step is logged, and odd days are flagged, never deleted.
2. **Strategies.** Ten fixed, rule-based strategies (moving averages, RSI, MACD, Bollinger, momentum, breakout and others). A test proves none of them peeks at future prices.
3. **Decision and risk.** A voting policy turns the signals into trades. An independent risk engine can reject any trade (stop-loss, daily-loss halt, 25% drawdown breaker, kill switch) and logs why.
4. **Backtesting.** Realistic costs, with every result compared against buy-and-hold and against random timing. The history is split into development (2005–2017), validation (2018 to mid-2022) and a locked period (mid-2022 to 2026). All rules were fixed in advance, and the code is frozen and fingerprinted.
5. **Multi-ticker test.** The same frozen system on 23 names.
6. **AI layer.** Claude can write plain-English summaries of results. It can never place an order, and it is switched **off**.
7. **Paper trading.** A simulated account with an approval queue and a kill switch. It is set to research only, so it places no orders, and no system that failed validation may trade.
8. **Reporting.** A standalone HTML report, a dashboard (now nine pages, with sign-in) and an append-only audit log of every run, signal, decision and rejection. 407 automated tests pass.

## What the evidence shows

- **GOOG:** the combined system made about +48% in development against about +642% for holding GOOG, and about +41% against +112% in validation.
- **23 names:** the combined system beat buy-and-hold on 1 of 23 in development and 4 of 23 in validation. The best single rule (50/200-day crossover) managed 7 of 23 in validation, but only 3 of 23 in development. **No rule won on a majority of names in either period.**
- **The wins are explained by falling markets.** They cluster where the asset itself fell; sitting in cash helps when markets fall, and that is not skill.
- **Against random timing,** results sit mid-pack, which is what luck looks like.
- **One bug was found and fixed with your approval (freeze #3).** It changed only the random-timing comparison, and no verdict moved. Validation is no longer a clean check for that one measurement.

## What the system can and cannot do

- **It can** test fixed trading rules honestly, with costs, benchmarks, random baselines and a full audit trail, and track simulated trades after 2026-12-01.
- **It cannot** trade real money: there is no broker connection. It also cannot predict prices or prove a strategy works. Its data is unofficial (Yahoo, unlicensed), daily only and survivorship-biased. Its AI layer has never made a real call.

## Recommended next steps

1. **A new, pre-registered research round.** Write down new hypotheses, rules and pass criteria *before* testing, on fresh data or a new split. Do not tune the current rules against results already seen.
2. **A licensed data feed** to replace Yahoo, including delisted companies to remove survivorship bias, before any decision involving real money.
3. **Paper trading only for systems that pass validation.** Keep the current system in research-only mode. Run the locked test once, and only for a system that has passed.

Full details: `README.md` (how to run and read everything) and `docs/limitations.md` (every known limitation and open question).
