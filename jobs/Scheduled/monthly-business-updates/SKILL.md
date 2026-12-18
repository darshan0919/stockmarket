---
model: flash_lite
name: monthly-business-updates
description: DEPRECATED — Merged into and superseded by weekly-triggers-suite (Weekly Market Triggers Suite).
---

# Monthly Business Updates (DEPRECATED)

> **DEPRECATED (Nov 2026).**
> This standalone scheduled job has been merged into and superseded by:
> **[`jobs/Scheduled/weekly-triggers-suite`](../weekly-triggers-suite/SKILL.md)** (`Weekly Market Triggers Suite`).
>
> All capabilities previously handled by this job — collecting 1st-of-month business/sales update filings, agent-in-the-loop batch parsing, QoQ/YoY metric aggregation, interactive dashboard rendering, and executive digest notification with YoY/QoQ movers and sign flips — are now executed within the unified **Weekly Market Triggers Suite**.
>
> **Do not run this job independently.** Run `weekly-triggers-suite` (`yarn triggers:build` and `yarn triggers:notify`) instead.

---

### Historical Reference & Architecture

For reference, the monthly updates tracking pipeline mechanics remain documented under [`skills/equity-research/monthly-updates-tracker/SKILL.md`](../../../skills/equity-research/monthly-updates-tracker/SKILL.md) and scripts in `packages/jobs-runtime/monthlyUpdates/`.
All parsed events and report DTOs are unified and loaded directly into the Market Triggers suite.

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=monthly-business-updates yarn job-report-email --job monthly-business-updates --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
