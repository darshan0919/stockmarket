---
model: flash_lite
name: weekly-review-prompt
description: Weekly Review Prompt — weekend routine from the SOIC process playbook: which top-10 weekly gainers sustained, trade-book review prompt, journal prompt (no sizing)
---

## Context

From `kba_x-soic-handles_process-playbook_weekly-review`. A prompt/report routine, not a detector. Out of scope: position sizing, stop-loss, portfolio risk.

## Execution Plan

1. Execute script (bash): `yarn weekly-gainers-digest` (existing; top weekly gainers) and read its JSON/output for the week's top 10.
2. For each of the 10, check from the daily candles/ledger whether the gain was sustained through the week's close (close >= 90% of week high); list sustained vs faded.
3. Read the signal-ledger digest (`yarn signal-ledger-digest`) for entry-ready / exit-watch states changed this week.
4. Emit four concise prompts for the user (lead with a **1-Breath headline** per `conventions.md` §36): (a) trade-book review — each trade this week: thesis, signal at entry, what the ledger said, outcome, and **process-vs-outcome check** (audit winning trades for luck too, not just losers); (b) **3-Line Reflection** — _What worked? What didn't? What next?_ (verify last week's "next" ran); (c) **4 Weekly Autopilot Interrupts** (`docs/VISION_AND_ROADMAP.md`) — behavior vs words, zero-decision digests, avoidance check, smallest cut; (d) next-week watch — faded names worth revisiting after results.
5. Do not give sizing or stop advice.

Reasoning is limited to summarising step 2–3 data; no other LLM use.

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=weekly-review-prompt yarn job-report-email --job weekly-review-prompt --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
