---
model: flash_lite
name: weekly-gainers-signal-stockmarket
description: Weekly Gainers Signal — top-20 weekly gainers to full J-Curve report PDFs + Thesis Card email
---

Before doing anything else, run `export STOCKMARKET_JOB_NAME=weekly-gainers-signal-stockmarket` in the same shell/subshell that will invoke the skill's scripts — this attributes every outbound API call this run makes to the `weekly-gainers-signal-stockmarket` job for the API-usage audit (see `skills/_shared/conventions.md` §23; the env var is required because this job's scripts are invoked several layers deep inside the shared skill below, not directly by this file).

Follow the `weekly-gainers-signal` skill (stockmarket/skills/equity-research/weekly-gainers-signal/SKILL.md) — read it from the local mounted repo path.
(Fallback: https://raw.githubusercontent.com/darshan0919/stockmarket/main/skills/equity-research/weekly-gainers-signal/SKILL.md)

That skill itself points to the shared `scan-signal-pipeline.md` and, for
Step 6, to `rerating-catalysts/SKILL.md` in its default (full) mode — follow
both from the local mounted repo, with the same GitHub fallback base
(`https://raw.githubusercontent.com/darshan0919/stockmarket/main/`) if a local
path is missing or inaccessible.

**MANDATORY STEP 7 — EMAIL SENDING**:
Every run of this job MUST execute Step 7 and send the Thesis Card briefing email:

```bash
node packages/jobs-runtime/scanSignalEmail.js send \
  --insights data/runs/weekly_gainers_insights_{YYYYMMDD}.json \
  --title "Weekly Gainers Signal" \
  --subject "Weekly Gainers Signal — {market_date}"
```

Do NOT complete the task after only running the scanner/classifier or generating report PDFs. Always execute `scanSignalEmail.js send` and ensure `{ status: "sent" }` is returned before proceeding to the final tracking step.

Final step (every run, per `skills/tooling/cowork-task-architect/SKILL.md`): execute `python scripts/metrics/track_invocation.py --name weekly-gainers-signal-stockmarket --type task --model <the exact model executing this run, e.g. claude-sonnet-5>`, and set that same model string as `modelUsed` on any LLM-authored DTO this run writes (the 20 full rerating-catalysts report DTOs and trigger-research DTOs — not the classifier's `weekly_gainer` events, which stay script-only per the skill's own instructions).

## Failure handling & Email delivery

If ANY step fails, exits non-zero (and did not already log `[failure-reported]`), or if a purpose-built email step returns `skipped`/`error`:

1. Write the exact failing stage and error output to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:

   ```bash
   STOCKMARKET_JOB_NAME=weekly-gainers-signal-stockmarket yarn job-report-email --job weekly-gainers-signal-stockmarket --status failed --title "<failing stage> failed" --body-file "$f"
   ```

   (This emails the owner AND persists a `job_failure` event for `weekly-job-failure-audit`.)
