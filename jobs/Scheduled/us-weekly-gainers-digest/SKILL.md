---
name: us-weekly-gainers-digest
description: US Weekly Gainers Digest -- top 100 US weekly gainers by industry/sector with streaks, industry index gains and relative strength vs SPY, emailed weekly
model: flash_lite
---

## Context

US counterpart of `weekly-gainers-digest`. Runs Saturday IST morning, after the Friday US close, on the trailing 1-week return (`Perf.W`).

Schedule: `0 4 * * 6` (IST). Data source: TradingView public scanner via `TradingViewClient#scanUS`
(unofficial, no API key; SEC EDGAR has no price data). Universe: top 100 weekly gainers on NYSE/NASDAQ/AMEX,
primary listings, market cap > $1B. Sections: Industry/Sector counts with streaks, Industry Index
Gains (top 1/3/5/10 gainers per industry, market-cap weighted, among the top 100 only), and the
top-gainers table with relative strength vs SPY. Schema: `docs/tradingview-api-schemas.md`.

## Execution Plan

1. `export STOCKMARKET_JOB_NAME=us-weekly-gainers-digest`
2. Execute script (bash): `yarn us-weekly-gainers-digest`
3. Read the JSON summary printed to stdout and report: total gainers, SPY return, top industries,
   top 3 industries by index gain, and email status.
4. If the script exits non-zero (including "scanner returned no rows"), surface the exact error. Do
   not retry more than once -- the endpoint is unofficial and may be rate-limiting.

Do NOT run any logic, calculations, data fetching, filtering, or file modifications directly. Your
only job is to orchestrate the script above exactly as specified and report its output.

Final step (every run): `python scripts/metrics/track_invocation.py --name us-weekly-gainers-digest --type task --model <the exact model executing this run>`. No `modelUsed` needed -- purely scripted.

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=us-weekly-gainers-digest yarn job-report-email --job us-weekly-gainers-digest --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
