# Heikin Ashi experiment — 19 December 2026

## Decision

Paper-test the Natural Gas colour-switch candidate below. Reject these rules for Nifty futures. No durable edge or novelty claim is established. The trend/pullback idea was tested too, but produced too few trades to evaluate. This is an exploratory research result, not a promise of profitability.

## Data and selection

Actual Upstox one-minute candles, 1 October–18 December 2026: 20,535 Nifty candles and 48,225 Natural Gas candles before regular-session filtering. Contracts: NIFTY FUT 29 DEC 26 (`NSE_FO|58875`, 65 units), NATURALGAS FUT 28 DEC 26 (`MCX_FO|578249`, 1,250 units). Only these December contracts were tested, including periods when they were not the front month. There is no continuous-contract reconstruction or rollover test.

Six configurations were declared before running the backtest: basic colour flip, trend-filtered flip, and trend-filtered pullback; each with 2R or 3R targets. Training: 1 October–27 November. Test: 30 November–18 December, 15 sessions. Choose the highest worst-market training mean net R among candidates with at least 15 training trades in each market. This selected the basic flip with 3R, although its training result was negative. Selection is therefore a research comparison, not a profitability qualification. Market preference for Natural Gas was drawn after inspecting test results and needs a new independent test. All six test results are disclosed in results.json.

| Selected 3R candidate | Nifty training | Gas training | Nifty test | Gas test |
| --- | ---: | ---: | ---: | ---: |
| Trades | 84 | 69 | 34 | 42 |
| Net P&L, fixed one lot | -₹38,002 | -₹255 | -₹54,799 | +₹23,326 |
| Win rate after fees | 34.5% | 36.2% | 14.7% | 42.9% |
| Profit factor after fees | 0.72 | 1.00 | 0.23 | 1.74 |
| Closed-trade maximum drawdown | ₹51,935 | ₹23,143 | ₹57,665 | ₹7,982 |

The 2R gas baseline earned ₹11,074 in the test. Trend-filtered gas had nine test trades (+₹3,323 at 2R; -₹2,553 at 3R); pullback had just one. The filtered Nifty strategies had no trades. Zero or one trade is not evidence of efficiency. The cost filter in those experimental variants was restrictive, especially with current Nifty futures STT.

Gas selected-candidate test gross P&L after slippage was ₹29,375, with approximately ₹6,049 fees. Double-slippage rerun: 41 trades, +₹18,968. Omitting the best test day leaves +₹8,903. A seeded 10,000-resample bootstrap of whole trading days gives a 95% interval for mean daily net P&L of approximately -₹678 to +₹4,343. This interval includes zero, assumes independent days, and does not correct for model selection; uncertainty is substantial.

## Execution assumptions

- Calculate signals using completed 5-minute Heikin Ashi candles; execute against actual minute OHLC. A 30-minute filter, where used in experimental variants, sees only completed bars. No same-bar signal fills.
- HA close = (O+H+L+C)/4; HA open = (previous HA open + previous HA close)/2. Initial HA open = (O+C)/2. Carry calculations across days. Green includes an exact HA doji; red means HA close below HA open.
- True range uses actual candles and the prior close. ATR is recursively smoothed with alpha 1/14, seeded with the first true range; require at least 50 completed 5-minute bars before signals. No HA-derived stop fills.
- Fees estimated per round trip: ₹30 per order; exchange+SEBI 0.002% of both-side turnover for Nifty and 0.0022% for MCX; GST 18% on brokerage+exchange/SEBI; buy stamp duty 0.002%; Nifty sell STT 0.05%; gas sell CTT 0.01%. These are approximate costs, not reconciled contract notes.
- Slippage: one Nifty point or ₹0.10/MMBtu adverse on entry and every exit; stress run doubles it. Stops gap to the worse minute open. If both stop and target are touched within a minute, assume stop first. Target exits also incur adverse slippage. Tick size ₹0.10. Entries and exits require nonzero minute volume.
- One position at a time; fixed one lot, no compounding, no portfolio or margin feasibility simulation. Maximum drawdown is measured on closed trades, not intratrade marks. Bid/ask spreads, queue position, partial fills, exchange limits, broker outages and news gaps are not fully reproduced by candles.
- Regular Nifty bars start 09:15 IST; gas starts 09:00 IST. Missing-minute bars are not treated as complete 5/30-minute bars. Liquidity is checked using the preceding 60 minutes, not the subsequent whole day's volume. Holiday/short sessions are not independently certified against an exchange calendar.

## Exact final candidate: Natural Gas colour switch

1. Use the traded MCX Natural Gas futures contract, actual 5-minute candles plus Heikin Ashi colour. This experiment used December 2026 only; a new contract needs forward validation.
2. Consider entries from **16:00 through 21:30 IST**, inclusive. Require at least 54 of the preceding 60 minute bars to have traded volume and the current execution minute to have volume. A live implementation must wait for an executable quote; a candle open is only a simulation.
3. A completed HA candle changing red to green signals a long; green to red signals a short. Enter at the next minute's real market price. If the next open differs from the signal's real close by more than 0.25 ATR, skip the signal. No averaging, no entry on a forming candle, no automatic reversal except on a new eligible flip.
4. Initial stop distance is **1.5 × ATR(14)** on actual 5-minute candles. Round the stop outward to the nearest tick. Long stop below entry; short stop above. This price distance is 1R before costs.
5. Set the target at **3R** from actual entry, rounded outward. Keep stop and target fixed. Do not move to breakeven or take partial profits; those changes were not tested.
6. Exit at whichever happens first: stop, target, two consecutive completed HA candles against the position, 60 minutes since entry, or **22:30 IST**. Colour/time exits use the next available real price. A 3R target does not mean the average winner is 3R: 25 of 42 gas test trades exited via colour/time rules, 10 via stops and 7 via targets.
7. At most **three entries per day**. Stop entering after **two trades with net losses**, whether consecutive or not. Maintain only one open position. No overnight positions.

Example, hypothetical long: entry ₹330, ATR ₹1.20. Stop ₹328.20 (1R = ₹1.80), target ₹335.40 (3R = ₹5.40). One standard lot risks ₹2,250 in price movement before fees and slippage. Net reward/risk is lower than 3:1 after costs and can be lower still with early exits.

## Risk overlay for paper evaluation

The performance table uses fixed one-lot trades. The following sizing overlay has NOT been separately backtested: cap planned loss at 0.25% of current liquid equity per trade, including estimated round-trip fees and stop slippage. Lots = floor(risk budget / estimated stopped-out loss per lot), further constrained by broker margin. If this is zero, skip. Do not tighten the stop to fit the budget. Stops cannot guarantee the cap during gaps.

At ₹4 lakh equity, 0.25% is ₹1,000; the example's standard lot is too large. Natural Gas Mini has a different order book and was not tested here, so do not transfer the standard-contract statistics to it. These are futures results; option premiums, volatility decay and options charges are not represented.

Continue on paper through at least 100 new trades over 60 sessions and more than one expiry before reconsidering deployment. Those are minimum review thresholds, not proof. Require positive net expectancy after actual charges, robustness to doubled observed slippage, and no dependence on one or two days. Keep rules frozen during that evaluation; changes require new untouched data. Known announcements such as EIA storage releases require separate execution-risk evaluation; this backtest did not implement an event-calendar filter.

## Reproduction and sources

Run from repository root:

```powershell
node --env-file=.env.local research/ha-study-2026-12-19/fetch-data.mjs
node research/ha-study-2026-12-19/backtest.mjs
node research/ha-study-2026-12-19/audit.mjs
```

The saved JSON files contain market candles and simulated trades, not credentials. Fetching again needs a working Upstox token and may fail once these contracts expire. The scripts do not place trades. audit.mjs checks volume at fill times, chronology, no position overlap, no overnight holdings and target distance; these checks are not an independent validation of the entire simulator.

- [Upstox historical candles V3](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/)
- [TradingView: synthetic HA prices can make backtests unrealistic](https://www.tradingview.com/support/solutions/43000481029-strategy-produces-unrealistic-results-on-non-standard-chart-types-heikin-ashi-renko-etc/)
- [Upstox current charges](https://upstox.com/brokerage-charges/)
- [Upstox: April 2026 futures STT revision](https://upstox.com/news/personal-finance/tax/explained-how-the-stt-hike-on-equity-futures-and-options-affects-traders-and-investors/article-189260/)
