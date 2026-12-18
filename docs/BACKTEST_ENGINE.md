# Backtesting Engine (`@stock/api/backtest` & `@stock/jobs-runtime`)

> **Document Type**: Architecture & Quantitative Methodology  
> **Code Reference**: `stock-api/src/backtest/*`, `packages/jobs-runtime/backtestEngine.js`, `packages/jobs-runtime/lib/ohlcvCorpus.js`

## 1. Overview

The backtesting engine evaluates systematic daily price/volume trading strategies across the entire Indian equity market (**NSE + BSE**) using official daily Equity Bhavcopy archives fetched directly from **NSE (`1994–present`)** and **BSE (`2006–present`)** via `NseClient.getEquityBhavcopy` and `BseClient.getEquityBhavcopy` (1 static HTTP call per trading day covers all ~2,500–5,000 stocks, avoiding per-ticker API rate limits and eliminating survivorship bias).

To avoid Google Drive sync bloat on ~700 MB of regenerable market price history, the OHLCV corpus is stored locally in 16 MD5-hex shards under `data/ohlcv-corpus/` (marked local-only in `packages/jobs-runtime/lib/dataSyncPolicy.js`). Raw unadjusted Bhavcopy series are segmented automatically at corporate-action discontinuities (splits/bonuses/demergers) in `dataHygiene.js` so 9EMA and trailing volume baselines never span an unadjusted price jump.

## 2. Architecture

| Layer                   | Module                                                        | Responsibility                                                                                                                              |
| ----------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Indicators**          | `stock-api/src/backtest/indicators.js`                        | Pure `ema`, `sma` (including `excludeCurrent=true` strictly trailing window), Wilder `atr`                                                  |
| **Data Hygiene**        | `stock-api/src/backtest/dataHygiene.js`                       | Row normalization, date deduplication, invalid OHLC filtering, corporate-action discontinuity segmentation                                  |
| **Bhavcopy Parser**     | `stock-api/src/backtest/bhavcopyParser.js`                    | Unified CSV parser for NSE/BSE UDiFF, ISIN, and Legacy Bhavcopy formats (cash equities only)                                                |
| **Strategy**            | `stock-api/src/backtest/strategies/volumeSpikeEmaPullback.js` | Volume Spike (>3× 60D trailing avg) → 9EMA Pullback (1–2% band) → 1-Month Exit evaluator                                                    |
| **Metrics**             | `stock-api/src/backtest/metrics.js`                           | Return distributions (mean/median/percentiles/win-rate/payoff/PF/t-stat) + constrained equal-weight portfolio simulation                    |
| **Engine**              | `stock-api/src/backtest/engine.js`                            | Streaming session (`createBacktestSession`) with benchmark comparison, multi-dimensional breakdowns, and parameter sensitivity grid         |
| **Stop-Loss Optimizer** | `stock-api/src/backtest/stopLossOptimizer.js`                 | Sweeps fixed %, ATR(14), and structural stops (`createStopLossSweepSession`)                                                                |
| **Catalyst Overlay**    | `stock-api/src/backtest/catalystOverlay.js`                   | Composite 0–100 scorer & causal zero-lookahead matching (`catalyst.date <= entry.date`) for announcements, policy events, orders, and deals |
| **Catalyst Feed**       | `packages/jobs-runtime/lib/catalystFeed.js`                   | Loads scored notes, policy baskets, order wins, monthly updates, deals, and custom JSON news feeds                                          |
| **PDF Renderer**        | `stock-api/src/backtest/reportGenerator.js`                   | Institutional PDF report via `stock-api/src/utils/pdfRenderer.js`                                                                           |
| **Corpus Fetcher**      | `packages/jobs-runtime/lib/ohlcvCorpus.js`                    | Universe discovery (`runScan` + `companies.json`), resumable paginated `ohlcv` fetch into 16 hex shards, streaming shard reader             |
| **CLI Entry Point**     | `packages/jobs-runtime/backtestEngine.js`                     | Facade CLI (`yarn backtest:fetch-ohlcv`, `yarn backtest:run`, `yarn backtest:all`) persisting canonical DTO via `db.saveReport`             |

## 3. Strategy Tested: 3× Volume Spike → 9EMA Pullback → 1-Month Exit

1. **Event (`t >= 60`)**: `volume[t] > 3 × mean(volume[t-60 .. t-1])` (strictly trailing 60 trading sessions; zero look-ahead).
2. **Entry (`d > t`, within `maxWaitDays`)**:
   - **`close_band`**: `|close[d] - ema9[d]| / ema9[d] <= bandPct` (swept across `1.0%`, `1.5%`, `2.0%`).
   - **`intraday_touch`**: Causal limit order placed off prior-close `ema9[d-1]` filling when `low[d] <= ema9[d-1] * (1 + bandPct)` and `high[d] >= ema9[d-1] * (1 - bandPct)`.
   - **`next_open`**: Signal at `close[d]`, filled at `open[d+1]`.
   - **Pullback Direction**: Tested both `any` (any proximity to 9EMA) and `from_above` (price extended above 9EMA band and pulls back down into it).
3. **Exit (`e+1 .. e+21` trading days ≈ 1 calendar month)**:
   - **Oracle MFE ("highest price within next month")**: Tracks `max(high[e+1..e+21])` and `max(close[e+1..e+21])` alongside **MAE** (`min(low)` trough drawdown) — reported explicitly as an **ex-post theoretical ceiling**, never confused with live-tradable returns.
   - **Causal (Zero-Lookahead) Exits**:
     - `hold_21d`: Fixed 21-session close exit
     - `ema9_trail`: Exit at close on first break `< 9EMA` (or 21D time stop)
     - `tp10_or_21d`: +10% target or 21D time stop
     - `sl7_tp15_or_21d`: -7% stop-loss / +15% profit target / 21D time stop (SL checked conservatively before TP on same bar)
     - `sl5_ema9_or_21d`: -5% stop-loss or 9EMA close break / 21D
     - `trail5_off_peak`: 5% trailing stop below prior close peak / 21D
   - Net returns deduct `0.25%` round-trip transaction costs (STT, stamp duty, exchange fees, brokerage, and slippage).

## 4. Usage

```bash
# 1. Fetch & cache full historical NSE+BSE daily Bhavcopy archives
yarn backtest:fetch-ohlcv --concurrency 25

# 1b. Optional: backfill 2006-2021 dual-listed history from BSE if NSE legacy archives were throttled
yarn backtest:backfill-bse --concurrency 25

# 2. Run full backtest + sensitivity grid + generate JSON DTO & PDF report
yarn backtest:run

# 3. Stop-loss optimization sweep across percentage, ATR, and structural stops
yarn backtest:sl-sweep --min-turnover-cr 1.0

# 4. Clubbed high-score catalyst (announcements, policy, orders, deals) + technical backtest
yarn backtest:clubbed --min-score 60

# 5. Quick subset test (e.g. NSE only, first 200 stocks)
yarn backtest:run --exchange NSE --limit 200 --dry-run
```
