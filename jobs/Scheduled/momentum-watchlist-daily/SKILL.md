---
name: momentum-watchlist-daily
description: 'Daily scheduled job (weekdays 22:55 IST) that emails MTF risk signals, circuit changes, ASM/FnO/Series category changes, and 9EMA proximity for all stocks in the Momentum Trading Watchlist (Daily Gainers).'
---

# Momentum Watchlist Daily Monitor

Run once per trading weekday at **22:55 IST** (after `mtf-risk-daily` at 22:45 IST refreshes `cache/mtf-risk-zones.json`).

**Invocation:**

1. Set `STOCKMARKET_JOB_NAME=momentum-watchlist-daily` and run `yarn momentum-watchlist-daily`.
2. Record the run in `scripts/metrics/track_invocation.py`.
3. On failure, run `yarn job-report-email` with the error summary and stop.
