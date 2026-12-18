---
model: flash_lite
name: weekly-triggers-suite
description: Weekly job — Spot institutional flow trends (stock-wise, sector-wise, industry-wise), compute 80/20 shareholding scores with multi-quarter retail decline streak bonus, merge monthly sales updates (including YoY/QoQ movers and sign flips), refresh the interactive Market Triggers dashboard, and email the weekly briefing to djplearner@gmail.com
---

You are running Darshan's **Weekly Market Triggers Suite** (Institutional Flows & Shareholding Triggers + Monthly Business Updates). It fires every Sunday morning (and supersedes the deprecated `monthly-business-updates` job).

## Sequence

1. **Monthly Updates Verification (1st–3rd of Month).**
   Check if fresh monthly sales/business update filings are pending:

   ```bash
   yarn monthly-updates batches
   ```

   - If `pendingParse` is 0, proceed to step 2.
   - If `pendingParse > 0`, for each `batch_NN.txt` under `data/runs/monthly-updates-batches/`: read it, extract the headline total sales/production figure, write `batch_NN.json` beside it, then run:
     ```bash
     yarn monthly-updates ingest
     ```

2. **Build & Aggregate.** Run:

   ```bash
   yarn triggers:build
   ```

   _(or `yarn triggers:build --refresh-monthly` to force-rebuild the monthly updates component)_
   This pipeline:
   - Fetches the latest Stockscans shareholding data for all companies >= ₹300 Cr market cap.
   - Computes the 80/20 Shareholding Score (Promoter 5x, FII 3x, DII 2x, Retail -1x, 80% Relative Change + 20% Absolute Holdings + Multi-Quarter Retail Exit Streak Factor).
   - Groups and ranks top gainers stock-wise, sector-wise, and industry-wise (ranked by Median Score).
   - Loads and merges the complete monthly business updates DTO.
   - Compiles the unified interactive HTML dashboard (with Shareholding, Sectors, Industries, and Monthly Updates tabs) to `data/assets/shareholding-triggers/index.html`.

3. **Deploy to Vercel.** Run:

   ```bash
   yarn triggers:deploy
   ```

   Publishes the unified interactive dashboard to Vercel (`https://monthly-updates.vercel.app/`).

4. **Send Digest Email.** Run:

   ```bash
   yarn triggers:notify
   ```

   Dispatches the executive summary email to `djplearner@gmail.com` with:
   - **Top 10 Institutional Accumulation Stocks** (Scores, Smart Money Δ, Promoter, FII, DII, Retail absorption)
   - **Top Accumulating Sectors & Granular Industries**
   - **Complete Monthly Business & Sales Intelligence**:
     - Filer counts (Monthly vs Quarterly filers, Latest Period)
     - **Top 5 YoY Movers & Top 5 QoQ Movers** (with metric, unit, percentage, rendered via `stockscansLink()`)
     - **Key Sign Flips & Structural Trend Inflections** (e.g. seasonal rebounds, festive timing shifts, sequential breakouts)
     - **Data Quality & Parser Audit** (zero-figure filings, unit shift safeguards)
   - Direct link to the live Vercel application (`https://monthly-updates.vercel.app/`)

5. **Report.**
   End with the files-touched manifest (`db.touchedFiles()`) and token usage notes.

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=weekly-triggers-suite yarn job-report-email --job weekly-triggers-suite --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
