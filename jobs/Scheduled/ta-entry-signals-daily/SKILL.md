---
name: ta-entry-signals-daily
description: Daily TA Entry Signals & Actionable Email — scans active E0/E1/E2 leaders against local OHLCV corpus with the 5-gate framework (E1–E6, SL ≤ 7%, 1% risk sizing, Stockbee MB exit guardrails) and emails actionable ENTER/PILOT/WATCH-ALERT/EXTENDED-WAIT buckets.
model: flash_lite
---

## Context

Zero-LLM daily post-close signal job built on `skills/equity-research/technical-analysis-entry/references/entry_playbook.md` (v1.2).
Runs at **19:40 IST on weekdays** (staggered after `soic-setups-rotation-daily` at 19:15 IST and `mtf-flush-suite-daily` at 19:30 IST).

## Execution Plan

1. `export STOCKMARKET_JOB_NAME=ta-entry-signals-daily`
2. Execute script (bash): `yarn ta-entry-signals-daily --save`
3. Report the summary JSON (`asOfDate`, `regime`, `evaluated`, `stats`, `email.status`).

Do NOT run any data fetching or formatting directly. Your only job is to execute the script and report the result.

Final step: `python scripts/metrics/track_invocation.py --name ta-entry-signals-daily --type task --model <exact model>`.

## Failure handling & Email delivery

If the step fails, exits non-zero (and did not already log `[failure-reported]`), or if email delivery returns `skipped`/`error` unexpectedly:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=ta-entry-signals-daily yarn job-report-email --job ta-entry-signals-daily --status failed --title "ta-entry-signals-daily failed" --body-file "$f"
   ```
