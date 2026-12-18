---
model: flash_lite
name: daily-volume-rocketing-signal-stockmarket
description: Daily Volume Rocketing Signals — top volume-surge stocks (deduped against gainers-signal) to conviction signals email
---

Before doing anything else, run `export STOCKMARKET_JOB_NAME=daily-volume-rocketing-signal-stockmarket` in the same shell/subshell that will invoke the skill's scripts — this attributes every outbound API call this run makes to the `daily-volume-rocketing-signal-stockmarket` job for the API-usage audit (see `skills/_shared/conventions.md` §23; the env var is required because this job's scripts are invoked several layers deep inside the shared skill below, not directly by this file).

Follow the `volume-rocketing` skill (stockmarket/skills/equity-research/volume-rocketing/SKILL.md) — read it from the local mounted repo path.

This run must happen after `daily-gainers-signal-stockmarket` has completed for the same market date, since it dedupes against that run's picked list. If today's gainers-signal output for this date isn't present yet, run the gainers-signal pipeline's raw-fetch step first (or wait/retry) before deduping.

Final step (every run, per `skills/tooling/cowork-task-architect/SKILL.md`): execute `python scripts/metrics/track_invocation.py --name daily-volume-rocketing-signal-stockmarket --type task --model <the exact model executing this run, e.g. claude-sonnet-5>`, and set that same model string as `modelUsed` on any LLM-authored DTO this run writes (the top-3 briefing reports — not the classifier's events, which stay script-only per the skill's own instructions).

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=daily-volume-rocketing-signal-stockmarket yarn job-report-email --job daily-volume-rocketing-signal-stockmarket --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
