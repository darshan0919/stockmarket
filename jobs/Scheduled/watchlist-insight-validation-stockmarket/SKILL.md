---
name: watchlist-insight-validation-stockmarket
description: Signal Validation — validate latest watchlist notes, update ledger + proposals, email summary
model: flash_lite
---

Before doing anything else, run `export STOCKMARKET_JOB_NAME=watchlist-insight-validation-stockmarket` in the same shell/subshell that will invoke the skill's scripts — this attributes every outbound API call this run makes to the `watchlist-insight-validation-stockmarket` job for the API-usage audit (see `skills/_shared/conventions.md` §23; the env var is required because this job's scripts are invoked several layers deep inside the shared skill below, not directly by this file).

Follow the `insight-validation` skill (stockmarket/skills/equity-research/insight-validation/SKILL.md) — read it from the local mounted repo path.

This run now also validates `gainers-signal`'s HIGH-conviction picks from 2 trading days
ago against D+2 price action (positive, substantial return; delivery% as a secondary
signal), writes `the validation collection (`data/validation.json`, type=`gainers-followup`)`, and folds a summary into the
same email — this happens automatically as part of the default `run` command, no extra
invocation needed.

Final step (every run, per `skills/tooling/cowork-task-architect/SKILL.md`): execute `python scripts/metrics/track_invocation.py --name watchlist-insight-validation-stockmarket --type task --model <the exact model executing this run, e.g. claude-sonnet-5>`. No `modelUsed` needed on the validation records themselves — `insightValidator.js` is fully deterministic (no LLM call), confirmed in `skills/tooling/output-dto-standard/SKILL.md`.

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=watchlist-insight-validation-stockmarket yarn job-report-email --job watchlist-insight-validation-stockmarket --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
