---
model: flash_lite
name: weekly-thesis-review
description: Thesis Weekly Review — deep Saturday review: staleness, valuation re-anchor, monitorables
---

You are running the weekly Investment Thesis review for Darshan's stockmarket project (stockmarket monorepo).

1. Read skills/equity-research/investment-thesis-engine/SKILL.md (local mounted repo path), its references/ (thesis_schema.md, signal_rules.md), and skills/\_shared/data-verification.md. Follow them strictly. Also pull additional stock/sector context from https://stockscans-dd-reports.netlify.app/ and the Drive research folder (ID 17jpBv_1pzmWN4qHNUKjk7L_NW33JlPHx), on top of primary filings/financials.
2. Load every thesis from the Google Drive folder "stockmarket-theses" (ID 1MKK_WjVcvKCodIUaosTCZ8d_HXz6JPpL), falling back to the local theses collection (`data/theses.json` + `data/thesis-history.jsonl`).
3. Run investment-thesis-engine mode "review" across all theses:
   - Re-anchor valuation for each ticker to live CMP/PE/MCap from Screener/Stockscans (never calculate P/E from quarterly PAT; sanity-check CMP × shares ≈ MCap).
   - Scan the past 7 days of announcements and news per ticker; apply mode "update" for anything material.
   - Check every monitorable threshold; mark PASS/BREACH.
   - Run `node skills/equity-research/investment-thesis-engine/scripts/exit_checks.js <thesis.json> <live CMP>` for every thesis and list any `PRICE_STOP_BREACH` / `TIME_STOP_REVIEW` / `NO_EXIT_PLAN` flags in the briefing (deterministic, no judgment).
   - Flag stale theses (no pillar re-scored in >1 quarter) and trigger decay (all HIGH-conviction triggers done/derailed with nothing new for 2 quarters).
   - Recompute signals deterministically; a signal moves at most one notch unless a hard gate (forensic RED, auditor resignation, pledge>30%+D/E>0.7, credibility ≤ -2) fires.
4. Sync all updated thesis files back to Drive and append history lines.
5. Deliver a briefing (**1-Breath headline first**, **1-line action/stop trigger last** per `conventions.md` §36): table Ticker | Signal (Δ vs last week) | Conviction / `confidence_pct` | Valuation anchor (CMP, PE) | Breached monitorables | Pre-mortem / steelman bear risk | Stale? | Next catalyst — followed by 3-5 sentences on the most important changes, a **process-vs-outcome check** (audit winning calls for luck too), a **3-Line Reflection** (_What worked? What didn't? What next?_), and a "What could be wrong with this analysis?" note.

Rules: every claim dated and cited; no invented events; research aid, not investment advice.

Final step (every run, per `skills/tooling/cowork-task-architect/SKILL.md`): execute `python scripts/metrics/track_invocation.py --name weekly-thesis-review --type task --model <the exact model executing this run, e.g. claude-sonnet-5>`, and set that same model string as `modelUsed` on every thesis file updated in step 3/4.

## Email delivery (mandatory last step of EVERY run)

The owner reads job output in Gmail, so this job must always end with an email — success, partial or failure, even when there was nothing new (a one-line "nothing to do" email is the heartbeat that proves the job ran).

1. Write the report text — the full briefing from step 5 (table + 3-5 sentence commentary) — as markdown to a temp file _outside the repo_ (`f=$(mktemp)`). Keep it to what matters, lead with the headline.
2. Execute script (bash): `STOCKMARKET_JOB_NAME=weekly-thesis-review yarn job-report-email --job weekly-thesis-review --status <ok|partial|failed> --title "<one-line outcome>" --body-file "$f"`
3. If the run stopped early (a dependency check failed, a script exited non-zero), still run step 2 with `--status failed` and the exact error as the body.
4. If the command exits non-zero (`email.status` is `skipped` or `error`, e.g. `GOOGLE_APP_PASSWORD not set`), surface the exact reason in your final report — never report the job as delivered.
