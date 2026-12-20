---
name: ta-entry-weekly-digest
description: Weekly TA Entry Review Digest — summarizes the past 7 days of daily TA entry digests (regime mix, repeat high-conviction ENTER/PILOT setups, hard SL and sizing) and emails a Sunday review.
model: flash_lite
---

## Context

Zero-LLM weekly review built on `skills/equity-research/technical-analysis-entry/references/entry_playbook.md` (v1.2).
Runs at **20:30 IST on Sundays** (after `weekly-gainers-digest` at 20:00 IST).

## Execution Plan

1. `export STOCKMARKET_JOB_NAME=ta-entry-weekly-digest`
2. Execute script (bash): `yarn ta-entry-weekly-digest --save`
3. Report the summary JSON (`asOfDate`, `sinceDate`, `source`, `days`, `regime`, `regimeMix`, `leaders`, `email.status`).

Do NOT run any data fetching or formatting directly. Your only job is to execute the script and report the result.

Final step: `python scripts/metrics/track_invocation.py --name ta-entry-weekly-digest --type task --model <exact model>`.

## Failure handling & Email delivery

If the step fails, exits non-zero (and did not already log `[failure-reported]`), or if email delivery returns `skipped`/`error` unexpectedly:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=ta-entry-weekly-digest yarn job-report-email --job ta-entry-weekly-digest --status failed --title "ta-entry-weekly-digest failed" --body-file "$f"
   ```
