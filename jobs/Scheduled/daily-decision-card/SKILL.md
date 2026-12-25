---
model: flash_lite
name: daily-decision-card
description: Single daily Human-Cockpit Decision Card — max 5 entry-ready setups + loud bottleneck staleness alerts.
---

You are running the `daily-decision-card` scheduled task for Darshan's `stockmarket` repo.

**Goal:** Deliver **ONE** action-first decision card email (max 5 `entry-ready` setups prioritized by proven `MTF-flush` / `E2-pullback` setups) plus loud `[CRITICAL]`/`[WARN]` alerts whenever any feedback sink decays (`validation.json`, `theses.json`, `data/_reviews/`, `conversations.json`, escalated `data/_proposals/`, or stuck `detected` signal cohorts).

## Steps

1. Run from the repo root:
   ```bash
   STOCKMARKET_JOB_NAME=daily-decision-card yarn decision-card --email
   ```
2. Check the JSON output:
   - If `email.status` is `sent`, report the stats (`cardCount`, `entryReadyTotal`, `activeTheses`, `bottleneckCount`) concisely.
   - If `email.status` is `skipped` or `error` (e.g. `GOOGLE_APP_PASSWORD not set`), surface the exact reason clearly — never report the job as delivered.
3. If `decision-card` exits non-zero, `runMainWithFailureReport` will record a `job_failure` event and attempt an error email automatically.
