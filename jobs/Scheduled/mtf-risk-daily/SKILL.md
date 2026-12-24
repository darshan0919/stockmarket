---
name: mtf-risk-daily
description: 'Daily scheduled job (weekdays 22:45 IST) that builds and deploys the interactive India MTF × Retail Risk Tracker static site to Vercel with StorageService caching.'
---

# MTF × Retail Risk Tracker — Daily Vercel Deployment

Run once per trading weekday after NSE & BSE publish T-day Margin Trading Facility (MTF) disclosures (~21:15–22:00 IST) and `mtf.trading` refreshes `screener_data.json`.

**Invocation:**

1. Set `STOCKMARKET_JOB_NAME=mtf-risk-daily` and run `yarn mtf-risk-daily`.
2. Record the run in `scripts/metrics/track_invocation.py`.
3. On failure, run `yarn job-report-email` with the error summary and stop.

**Caching guarantees:**

- `mtfTrading.getScreenerData()` is cached in `StorageService` (`cache/mtf-risk-screener-latest.json`) by UTC fetch date so same-day re-runs make zero outbound HTTP calls (override with `--force`).
- Shareholding baselines (`Broad Public %`, `FII+DII %`, `Promoter 1Y Δ`) reuse `cache/shareholding-triggers/raw_universe_*.json` when <= 7 days old, otherwise `cache/mtf-risk-shp.json` (7-day TTL).
