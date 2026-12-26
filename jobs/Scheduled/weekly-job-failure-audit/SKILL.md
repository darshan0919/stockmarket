---
model: flash
name: weekly-job-failure-audit
description: Weekly Job Failure & Reliability Audit — inspect job_failure events, API/delivery failures, stale cursors, and coverage gaps; write apply-ready fix proposals and email digest
---

## Context

Weekly reliability audit across all scheduled jobs, runtime scripts, API/email telemetry, and cursors (`docs/DATA_RULES.md`, `skills/_shared/conventions.md` §23–25). Surfaces recurring failures, silent misses, rate-limit outages, and missing observability, and proposes concrete fixes for Darshan to approve via `review-proposals`.

**GOVERNANCE (unattended job):** You may write only the audit ledger (`data/_meta/failure-audit-ledger.json` via `--commit`), proposals (`data/_proposals/<YYYY-MM-DD>-<slug>.md`), and the audit digest (`data/_reviews/failure-audit-<YYYY-MM-DD>.md`). Never edit code, skills, or scheduled-task files directly in this job — every code/skill/task fix is raised as a `pending` proposal for `review-proposals`, and never `git add`/commit.

## Execution Plan

Before doing anything else, run `export STOCKMARKET_JOB_NAME=weekly-job-failure-audit` in the same shell/subshell that will invoke scripts.

1. Run the deterministic audit engine:

   ```bash
   yarn audit-job-failures
   ```

   (Fallback: `node packages/jobs-runtime/scripts/auditJobFailures.js`)
   Read the JSON packet on stdout carefully:
   - `failureClusters`: `job_failure` events grouped by `(job, stage, pattern)`
   - `apiFailureClusters`: `api_usage_summary` failures and total-outage runs (`totalOutageRuns > 0`)
   - `deliveryIssues`: `delivery_summary` skipped/errored emails
   - `cacheAndCalibration`: low extraction-cache hit rates or extraction rejections
   - `cursorHealth`: stale/unreadable/unmapped cursors and uncommitted pending windows > 24h
   - `scheduledJobsAudit`: jobs missing failure-email handling, invocation tracking, or silent (0 runs in window)
   - `pendingProposals`: already-open proposals under `data/_proposals/` (do not duplicate these)
   - Also run `yarn brain:check --json` (zero LLM, read-only) to flag `>90d` stale docs, unlinked orphans, broken `docs/README.md` links, deprecated model contradictions, and potential secret leaks — raise fixes as `pending` proposals (**never edit alone**).

2. Inspect the root cause in code for each significant cluster/outage/stale cursor (read the relevant failing script/client/SKILL.md lines — never guess from error text alone). Classify agent/job failures by layer (**Harness** = tools/env/permissions/prompts, **Loop** = retries/stops/verification, **Graph** = retrieval/context/stale docs) — **rarely blame the model first** (`@akarixbt`).

3. For each genuine, unresolved issue not already covered by `pendingProposals`, write ONE apply-ready proposal file at `data/_proposals/<YYYY-MM-DD>-<slug>.md` in the exact `skills/tooling/review-proposals/SKILL.md` format:

   ```markdown
   ---
   id: prop_<slug>
   status: pending
   target: <repo-relative path> | scheduled-task:<id> | memory:<name>
   changeType: edit | new-file | new-skill | scheduled-task | memory
   sourceInsights: [<sample event/cursor ids or job names>]
   modelUsed: <the exact model executing this run, e.g. claude-sonnet-5>
   ---

   # <Title>

   **Why:** <root cause + frequency/impact from audit packet>
   **Change:** <exact OLD block + NEW block for edit, or full content/spec>
   **How to apply:** <deterministic verification steps + test command>
   ```

4. Write a concise weekly audit digest (**1-Breath headline first**, **1-line action last** per `conventions.md` §36) to `data/_reviews/failure-audit-<YYYY-MM-DD>.md` summarizing:
   - Window audited & headline counts (failures, API outages, delivery issues, stale cursors, silent jobs)
   - Root-cause breakdown by severity (**Notice, Label, Return** on any recurring drift/retry loop)
   - **Repeatable eval candidates:** flag recurring failures that should become regression tests/eval cases (`AGENTS.md` §14.6)
   - **Weekly Autopilot Interrupts** (`docs/VISION_AND_ROADMAP.md`): note any zero-decision/dead-weight digests to pause or merge (`1-in, 1-out`)
   - Proposals raised (title, target, file path) + pending backlog carried over
   - Reminder that proposals await Darshan's tick-to-apply (`review-proposals` skill)

5. Advance the audit ledger:

   ```bash
   yarn audit-job-failures --commit
   ```

6. Final step (every run, per `skills/tooling/cowork-task-architect/SKILL.md`):
   ```bash
   python scripts/metrics/track_invocation.py --name weekly-job-failure-audit --type task --model <the exact model executing this run, e.g. claude-sonnet-5>
   ```

## Email delivery & Failure handling (mandatory last step of EVERY run)

The owner reads job output in Gmail, so this job must ALWAYS end with an email — success, partial, or failure (even when zero failures were found: a one-line "0 issues found" email confirms the weekly audit ran).

1. Write the digest summary (same content as `data/_reviews/failure-audit-<YYYY-MM-DD>.md`, or the exact error details if a step failed) to a temp file outside the repo (`f=$(mktemp)`).
2. Execute:
   ```bash
   STOCKMARKET_JOB_NAME=weekly-job-failure-audit yarn job-report-email --job weekly-job-failure-audit --status <ok|partial|failed> --title "<one-line outcome>" --body-file "$f" --attach data/_reviews/failure-audit-<YYYY-MM-DD>.md
   ```
   (Omit `--attach` if the run failed before writing the digest file.)
3. If the command exits non-zero (`email.status` is `skipped` or `error`), surface the exact reason in your final report — never report the job as delivered.
