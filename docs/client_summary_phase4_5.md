# Onyx Meridian: research findings so far (Phases 4 and 5)

*Research and simulation tool only. Not investment advice. No profitability is implied or guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, not proof of future performance.*

## The short version

**No strategy has shown an edge so far.** None of the ten strategies, and not the combined system that lets them vote, beat simply buying and holding the same stock or fund after trading costs in a consistent way.

## What we tested

- **Ten trading rules** (moving averages, RSI, MACD, Bollinger bands, momentum, breakouts and others), plus a combined system that trades when enough of them agree.
- **All rules were fixed in advance** and were not adjusted after seeing any result. Every test includes commissions, spreads and slippage.
- **The history was split in three parts:**
  - a development period (2005–2017);
  - a validation period (2018 to mid-2022);
  - a final "locked" period (mid-2022 onward). It is kept unseen and has **not** been used, because nothing has earned a final test yet.

## Phase 4: Google (GOOG) only

- **No system beat buy-and-hold GOOG on total return**, in either period.
  - Development: the combined system made about +48%, against about +642% for simply holding GOOG.
  - Validation: about +41%, against about +112%.
- **Results that looked good in development did not survive validation.**
  - The trend-following rule ranked better than 85% of random-entry simulations in development, but only 8% in validation.
  - The breakout rule went from 72% to 5%.
- **The safety breaker dominated the results.** It goes to cash after a 25% loss and stays there, and it tripped early in most runs. Signal quality is therefore judged with it switched off; it has been kept unchanged as a risk control.

## Phase 5: the same systems on 23 stocks and funds

- **The test:** the same frozen rules on 23 names, including Apple, Microsoft, Amazon, Nvidia, JPMorgan, Exxon, Coca-Cola, and the S&P 500, Nasdaq-100, small-cap, financial, energy and bond funds.
- **Combined system, safety breaker off:**
  - It beat buy-and-hold on **1 of 23** names in development and **4 of 23** in validation.
  - The typical (median) name it trailed by about 153 percentage points in development and about 28 points in validation.
- **Best single rule:** the 50/200-day moving-average crossover. It won on 7 of 23 names in validation, but only 3 of 23 in development.
  - **No rule beat buy-and-hold on a majority of names in either period.**
  - **No rule had a positive typical result in both periods.**
- **The few wins have a simple explanation.** They cluster in periods when the asset itself did poorly: the long-term bond fund in 2018–2022, or the financial-sector fund through the 2008 crash. Sitting in cash helps when the market falls; it is not evidence of skill.
- **Against random timing,** the systems mostly land in the middle of the pack. That is what you would expect from luck, not from a real signal.

## Caveats

- **Survivorship bias.** These 23 names were chosen today, so they are companies that survived and grew. That makes buy-and-hold look better than an investor could have known at the time.
- **Lucky cells.** With more than a thousand comparisons, some strategy-and-stock pairs will look good by chance. That is why we judge by counts and medians, not by the best example.

## What this means

On the evidence so far, these rule-based strategies **do not** offer an advantage over simply holding the asset. The final locked test has deliberately not been run. Nothing has met the bar that would justify it, and running it now would only use up the one clean check we have.
