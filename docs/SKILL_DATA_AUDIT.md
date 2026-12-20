# Skill Data Audit — what each skill needs, generates, and should store

Basis for `docs/DATA_ECOSYSTEM.md`. Audited 2026-07-08 from all 39 SKILL.md files that
existed at that date (the repo has since grown to 79+ SKILL.md files as of 2026-09 — this
audit was not re-run against the newer skills, so treat it as a snapshot of the original
set, not current coverage) +
runtime libs (`packages/jobs-runtime/*`). Storage rule applied: **DB stores only
metadata, links, and LLM/analyst outputs. Anything regenerable at runtime via
script/API is NOT stored** (exception: heavy + frequently-read derivables → `cache/`).

## A. Company-scoped LLM research reports (on-demand)

annual-report-analysis, concall-analysis, consecutive-filings-diff, drhp-ipo-analysis,
equity-research-deepdive, equity-research-dashboard, equity-research-master,
financial-model, forensic-accounting, growth-triggers-1pager,
management-credibility-tracker, quarterly-result-analysis, stage2-catalyst-analysis,
stock-report, value-chain-analysis, pead-predictor (formerly growth-predictor),
technical-analysis-entry.

- **pead-predictor** (2026-10-14, renamed from growth-predictor): `reports.json` `type=pead-prediction` (or legacy `type=growth-prediction`; bear/base/bull
  projection + narrative + pre-result price action + SureshKBN 5-gate scorecard, `status: open|scored`); its post-result score →
  `validation.json` `type=pead-prediction-score` (or `growth-prediction-score`, `insightId` = the prediction id). Run inputs
  (gathered bundle, assumptions, narrative, projection, render HTML) → `runs/pead-predictor_*`.

- **quarterly-result-extractor history pack** (2026-10-22): `reports.json` `type=concall-digest`
  (one per company + call quarter, `date` = quarter end; frontier-model reading of one concall —
  guidance, tone, topics, one-offs, catalysts — admitted only when every quote passes
  verifyExtract L1; `modelUsed` set) and `type=quarterly-result-history` (one per company +
  target quarter, `date` = target quarter end, script-assembled from digests + DTOs + filings;
  no `modelUsed`). Read by quarterly-result-analysis (`--prepare` → `historyContext`) and
  pead-predictor (`historyPack`). Staged transcript text → `/tmp` only. Design:
  `docs/QUARTERLY_RESULT_HISTORY_PACK_PLAN.md`.

- **Need**: company identity (Kite master), primary docs (Stockscans fetch — regenerable),
  prior reports + notes + thesis + recent events for the same company (**context**).
- **Generate**: analysis DTO (LLM output) + rendered PDF/HTML.
- **Store**: DTO body in `reports/<id>.json`, index entry in `reports.json`. Rendered
  PDF/HTML → `assets/` (regenerable from DTO via template → not precious).
- **Do NOT store**: fetched PDFs/transcripts (stock-documents-fetcher re-fetches),
  extraction `.txt` (regenerable; if heavy → `cache/extracts-<ticker>.json`).

## B. Multi-company / sector LLM reports

market-share-analysis, peer-comparison, sector-research-deepdive, pre-pead-scanner,
tweet-investor-playbook.

- Same as A but DTO carries `companyIds[]` (and/or `sector`) instead of single `companyId`.
  pre-pead-scanner ranking snapshot is an LLM+data composite → store as report DTO.

## B2. Meta-skills that persist a run record (not company-scoped)

SOIC signal detectors (market-regime-daily, sector/entry/exit detectors; taxonomy in
`docs/SOIC_SIGNAL_TAXONOMY_V1.md`) — write **new collection `signal-ledger.json`**
(DATA_RULES §3: a mutable state machine keyed by scope+entity+signal; market- and
sector-level signals have no companyId so `companies.state.<skill>` cannot hold them;
events are append-only). Registered in db.js SINGLE_FILE_COLLECTIONS + data.js
IS_COLLECTION; tested in `test/signalLedger.test.js`. Type `signal-state`; every
transition is also appended to events as type `signal_transition` (so use the existing
events collection for history). Writes only via `lib/signalLedger.js`; each signalId is
owned by one detector (`creator`), `scope` is `global` (or `user:<id>` for per-user overlays).

mtf-flush-daily (`jobs/Scheduled/mtf-flush-daily/`) — no new collection: ledger states (signalId `MTF-flush`, creator `mtf-flush`) via `lib/signalLedger.js`; one `mtf_flush_scan` event/day in `events`; `mtf_flush_outcome` events from `mtf-flush-outcomes` (weekly, one per matured signal); disposable `cache/mtf-flush-book.json` via StorageService (single ~0.6 MB file, 70-session rolling window).

learn-and-automate (`skills/tooling/learn-and-automate/`) — digests a source (X expert,
Learnyst, YouTube, file) into **new collection `knowledge-units.json`** (DATA_RULES §3:
new entity class keyed by source, thousands of small records individually updated with
Darshan's stance — fits neither reports nor notes/events; registered in db.js
SINGLE_FILE_COLLECTIONS + data.js IS_COLLECTION, tested in db.test.js). Types:
`kb-unit` (LLM-extracted, script-verified rule; `modelUsed`), `kb-question` (only
answered/decided/parked — template questions are re-derivable and stay in `data/runs/`),
`kb-framework`, `kb-automation`, `kb-learner-profile`. Run record → `reports.json`
`type=learning-run`. Intermediates (docs, candidates, chunks, raw units) →
`data/runs/learn-and-automate/<source-slug>/`; chart images → `data/cache/learn-and-automate/`;
KB render → `data/assets/knowledge-<slug>.md`. Writes only via `scripts/persist.js` → `lib/db.js`.

concept-transcript-integrator (`skills/tooling/concept-transcript-integrator/`) — reads
Learnyst lesson transcripts for a concept (reusing the `learnyst-lessons.json` cache
populated by `learnyst-transcript-refresh`, never re-implementing the fetch), digests
them, and edits target equity-research skill files. Its own run record → **existing
`reports.json`**, `type=concept-integration` (DATA_RULES §2 "prefer existing collection"
— no new collection). Not company-scoped: `lessonsUsed`/`lessonsSkipped` (Learnyst
lesson ids), `targetSkillsUpdated`, `filesChanged`, `digestSummary` (LLM-authored →
carries `modelUsed`). No `companyId`/`companyIds`, so no `companies.json` link.

api-discovery (`skills/tooling/api-discovery/`, `tools/api-discovery-extension/`,
`yarn api-discovery`) — captures sanitized XHR/fetch/GraphQL traffic and UI click
triggers from DevTools / HAR exports into **existing `events-YYYY.json`**,
`type=api_capture`, `creator=api-discovery` (DATA_RULES §2 "prefer existing collection").
All auth headers, cookies, JWTs, and sensitive query parameters are redacted before
persistence; only normalized endpoint paths, merged request/response JSON schemas, compact
sanitized samples, and UI triggers are stored (not company-scoped). Synthesizes
`docs/<provider>-api-schemas.md` drafts.

## C. Scheduled event/signal jobs

| Skill                                                                                                                                       | Regenerable inputs (don't store)                                                                                                                                                               | LLM/derived output (store)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| gainers-signal                                                                                                                              | NSE gainers API, delivery data, quality filters → `runs/`                                                                                                                                      | classified signals → `events-YYYY-MM.json` (type=gainer)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| tweet-signals                                                                                                                               | — (browser capture is NOT re-fetchable → raw capture IS source, store slim)                                                                                                                    | classified signals → `events-*.json` (type=tweet); raw capture → `runs/` 90d                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| daily-deals-digest                                                                                                                          | NSE/BSE bulk/block/SAST/insider APIs (re-fetchable ~short window)                                                                                                                              | digest records → `events-*.json` (type=deal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| watchlist-insights                                                                                                                          | announcements API + PDFs                                                                                                                                                                       | per-company insight notes → `notes.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| announcement-keyword-explorer                                                                                                               | announcements API                                                                                                                                                                              | keyword hits if annotated → `events-*.json` (type=announcement)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| fundamental-shift-scanner / watchlist-catalyst-scanner                                                                                      | filings via Stockscans                                                                                                                                                                         | scan verdicts → `reports.json` (type=scan) or `events-*.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ipo-subscription-ranker                                                                                                                     | IPOPlatform closed/subscription-status HTML (re-fetchable, live-updated)                                                                                                                       | per-IPO merged subscription + deterministic rank score → **new collection** `ipos.json` (type=ipo-subscription; not company-scoped — see §3 justification below); top-3 DRHP/RHP analyses reuse `drhp-ipo-analysis`'s existing `reports.json` path; ranking rationale note → `notes.json` if a companyId can be resolved, else left on the `ipos` record only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ipo-backtest (`packages/jobs-runtime/ipoBacktest.js`, ad-hoc — not a scheduled job)                                                         | IPOPlatform performance-tracker API + each IPO's permanent subscription detail page (both re-fetchable, historical figures don't change once an IPO closes)                                    | per-window backtest DTO (scored IPOs + Pearson correlations + tier-bucket + quintile-spread stats vs actual listing gain / current CMP performance) → **existing `reports.json`** collection, new `type=ipo-scoring-backtest` (no new collection needed — fits DATA_RULES §2's "Analysis/report DTO" row). `companyIds[]` resolved from each IPO's now-live NSE/BSE symbol, so it also links into `companies.json` like any multi-company report.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| anchor-bulk-deal-tracker (`packages/jobs-runtime/anchorBulkDealTracker.js`, ad-hoc — not a scheduled job)                                   | IPOPlatform performance-tracker index + subscription-detail pages, chittorgarh.com anchor-investor table, NSE/BSE historical bulk/block deals, investorgain.com GMP history (all re-fetchable) | per-window tracker DTO → **existing `reports.json`**, `type=anchor-bulk-deal-tracker` (companyIds resolved from each IPO's NSE/BSE symbol). Anchor investors who reappeared as an NSE/BSE bulk/block-deal counterparty within the listing window are additionally upserted into **new collections** `supportive-investors.json` (BUY side, type=supportive-investor) / `unsupportive-investors.json` (SELL side, type=unsupportive-investor) — neither is company-scoped, an investor's evidence spans many companies, so neither fits as a per-company `notes`/`events` entry — see DATA_RULES §3 justification below.                                                                                                                                                                                                                                                                                                  |
| learnyst-transcript-refresh (`packages/jobs-runtime/learnystTranscriptRefresh.js`, weekly — `jobs/Scheduled/learnyst-transcript-refresh/`)  | Learnyst bundle/module/lesson listing APIs (re-fetchable every run, cheap — ~15 calls)                                                                                                         | per-lesson AI transcript text is NOT re-derivable without another paid/rate-limited API call, so it's non-regenerable state → **new collection** `learnyst-lessons.json` (slim index) + `learnyst-lessons/<id>.json` (full transcript body — two-file pattern like `reports`, bodies run tens of KB × hundreds of lessons). Not company-scoped (personal course content, not stock research) — no `companies.json` link. Cache-first: `db.get('learnyst-lessons', id)` gates every fetch, so a lesson already stored is never re-fetched — this is the mechanism that makes the weekly job cheap on repeat runs. A lesson whose video is externally hosted on YouTube (no `content_path`) falls back to `youtubeTranscriptRefresh.js`'s yt-dlp pipeline instead — same collection, `transcriptSource: 'youtube'` on the record. See DATA_RULES §3 justification in `docs/learnyst-api-schemas.md` / this job's SKILL.md. |
| youtube-transcript-refresh (`packages/jobs-runtime/youtubeTranscriptRefresh.js`, standalone script — run manually, not yet a scheduled job) | YouTube Data API v3 `channels.list`/`playlistItems.list` (re-fetchable every run, cheap) + each video's public caption track (unofficial, no auth — see `docs/youtube-api-schemas.md`)         | per-video caption transcript text is NOT re-derivable without re-scraping the caption track, so it's non-regenerable state → **new collection** `youtube-transcripts.json` (slim index) + `youtube-transcripts/<id>.json` (full transcript body — two-file pattern like `learnyst-lessons`). Not company-scoped (channel content, not stock research) — no `companies.json` link. Cache-first: `db.get('youtube-transcripts', id)` gates every fetch, so a video already stored is never re-fetched. See DATA_RULES §3 justification in `docs/youtube-api-schemas.md`.                                                                                                                                                                                                                                                                                                                                                   |

## D. State & ledgers (always store — not regenerable)

- insight-validation → `validation.json` (ledger records; needs `date` + `companyId`
  keys to fetch "the morning's insights" for a given day — retrieval fields required).
- investment-thesis-engine → `theses.json` (current) + `thesis-history.jsonl` (append-only).
- notes DB (watchlist-notes entity) → `notes.json`.
- watchlist-sync → watchlist state lives in Stockscans (regenerable); store only the
  sync-run summary (diff) → `events-*.json` (type=watchlist-sync).
- ipo-subscription-ranker → `ipos.json` (DATA_RULES §3 new-collection justification:
  an IPO pre-listing/just-listed is not a shape any existing collection fits —
  `events-*.json` is for one-off dated occurrences, not a record that gets
  re-merged/updated across the same run's two source pages and re-ranked daily
  until it drops off the "closed" universe; `companies.json` assumes a resolvable
  companyId, which most of these don't have yet at scan time. Not company-scoped,
  so no `LINK_KIND`/`rebuildLinks` entry — once an IPO lists and a companyId is
  known, a future run may backfill `companyId` on the record and a note into
  `notes.json`, at which point it becomes discoverable via `buildCompanyContext`
  like any other company-scoped record).

- anchor-bulk-deal-tracker → `supportive-investors.json` / `unsupportive-investors.json`
  (DATA_RULES §3 new-collection justification: the entity here is an INVESTOR, not a
  company or a dated occurrence — no existing collection is investor-keyed.
  `companies.json` assumes one companyId per record; an investor's evidence spans many
  companies across many runs, so it can't be a company's `state.<skill>` either. Two
  collections rather than a `stance` field on one, because they're queried independently
  — "is X a known supportive investor" and "is X a known unsupportive investor" are
  different questions with different registries, not a filter on one list; the same
  investor can appear in BOTH if it's bought into one IPO's window and sold into
  another's. Records grow across runs — a later run's evidence for the same investor
  (matched by normalized canonicalName) is merged into the existing record's
  `evidence[]`/`companyIds[]`, never overwritten — so re-running the tracker for an
  overlapping window is idempotent rather than duplicating evidence).

## E. Reference / heavy derivables → `cache/` (regenerable, kept for speed)

- `cache/company-master.json` — Kite instruments dump distillation (12,232 rows; rebuilt
  by `companyMasterSync.js`; read synchronously by many skills).
- `cache/bse-scrip-codes.json`, `cache/sector-context-*.json`.
- Config (keyword ignore lists, templates, schemas) → **git**, not DB.

## G. Conversation capture (chat → knowledge)

conversation-capture (weekly job + migration). See `docs/CONVERSATION_CAPTURE_PLAN.md`.

- **Need**: exported chat transcripts (Cowork via session archive / session_info; cloud via
  account Data Export), `cache/company-master.json` names for the Stage-2 classifier.
- **Generate**: a conversation DTO per stockmarket chat + fanned-out extracts.
- **Store**: conversation index → `conversations.json`, full transcript body →
  `conversations/<id>.json` (via `db.saveConversation`); company-scoped extracts →
  `notes.json` (type=chat-insight/macro-note/framework/feedback), full analyses + non-skill
  artifacts → `reports.json` (type=chat-analysis/artifact) + `assets/`; feedback → Claude
  memory. `creator: "conversation-capture"`.
- **Do NOT store**: non-stockmarket chats (classifier-gated), personal/sensitive docs
  (e.g. tax/ITR files with PAN), or artifacts a skill already persisted (skip by hash).

## F. Tooling skills (no DB writes)

render-pdf (pure DTO→asset function), skill-manager, find-skills, cowork-task-architect,
token-usage-analyzer, output-dto-standard, stock-documents-fetcher
(fetch-only; downloads are transient).

## Cross-skill context needs (drives `buildCompanyContext`)

Every Category A/B skill benefits from: identity, thesis, last N reports (same company,
any type), notes, last 90d events, validation verdicts, and recent captured conversations
(chat history about the company). Today none of them read prior outputs (each starts cold)
— the single biggest reuse win of v2.

## G. Cross-cutting: API-usage audit (every API-calling scheduled job)

Every scheduled job (a `jobs/Scheduled/<name>` directory — the actual 1:1 unit with a cron
schedule and a single outbound email) that makes outbound HTTP calls (StockscansClient,
ScreenerClient, PerplexityClient — all route through `stock-api/src/http/HttpClient.js`,
the single instrumented choke point; NseClient/BseClient do NOT — see the caveat below)
is tracked once the job resolves its own name and passes it explicitly to the client(s)
it uses via `client.setJobName('<job-name>')`.

**Attribution is JOB-level, not skill-level (revised 2026-09-06).** Many jobs-runtime
scripts back MULTIPLE registry.json skills, and some skills are in turn invoked by
MULTIPLE scheduled jobs (`watchlistInsights.js` backs `gainers-signal`,
`volume-rocketing`, `announcement-insights`, and more; `postCloseScanInsights.js` is
invoked by five separate `post-close-scan-insights` time-slot runs plus the distinct
`post-close-day-recap` job) — skill-level attribution was ambiguous for exactly the
scripts most in need of auditing. The job is the unambiguous unit: it owns the cron
schedule and the one email the audit footer rides on.

**No shared/global "active job" anywhere (revised again 2026-09-06, per review).** An
earlier version of this feature had a single module-level `setActiveJob()`/`isActive()`
in `apiUsageTracker.js`, read implicitly by every recorded call. That was fine for two
DIFFERENT scheduled jobs (each is a separate `node script.js` process — no
fork/worker_threads/cluster — so they never actually shared that module state), but a
SINGLE process handling more than one logical run internally (nested requires, sequential
sub-jobs, or two concurrent async calls) could have a second `setActiveJob()` silently
clobber the first run's still-in-flight counts. Fixed by making the counter itself keyed
by job (`@stock/cloud-utils/src/apiUsageCounter.js`'s `Map<job, Map<api, counts>>`) and
requiring every function (`record`, `getSummary`, `flush`, `appendApiUsageFooter`) to take
the job name as an EXPLICIT argument — concurrent/nested recording is correct by
construction, not by convention. `HttpClient` holds `jobName` as INSTANCE state (set at
construction, or mutated via a client's own `setJobName()`), never a shared/global — two
`HttpClient` instances (even for two different jobs, even used concurrently in one
process) never interfere with each other.

A job's own `SKILL.md` is the only file that knows its own `jobs/Scheduled/<name>`
identity, but most jobs don't call an instrumented script directly — they say "follow
the `<x>` skill", and the actual `node`/`yarn` invocation lives several layers deep
inside that shared skill's own SKILL.md. So each job's SKILL.md claims its identity via
`export STOCKMARKET_JOB_NAME=<job-directory-name>` as its first orchestration step — an
env var propagates through every layer of shell function/subshell indirection for free,
with zero changes needed to the shared skill files in between. The script then resolves
that env var via `packages/jobs-runtime/lib/scriptJobName.js`'s `resolveJobName` (order:
env var → explicit `--job` flag → the script's own default for a direct/manual run) into
a plain local `jobName` variable, and passes it explicitly to `client.setJobName(jobName)`
and `apiUsageTracker.flush(jobName)` — never storing it in any shared/ambient state. A job
that invokes its script directly (e.g. `daily-deals-digest`'s `yarn deals-digest`,
`order-book-sync-stockmarket`'s `yarn order-book-sync`) instead passes `--job <job-name>`
inline on that command.

- **Generate**: per-run call counts grouped by API (stockscans/screener/perplexity today
  — see the NSE/BSE caveat below), with ok/failed split.
- **Store**: `events-YYYY-MM.json`, `type: api_usage_summary`, one record per job run
  (`creator`/`job` = the job directory name, `date` = IST run date, `byApi`, `totalCalls`)
  via `apiUsageTracker.flush(jobName)` — call this once near the end of the script's run
  (after `data:push` is a good spot), passing the SAME jobName string the script resolved
  at startup. This is a `type` inside the existing `events` collection, not a new
  collection (DATA_RULES §2).
- **Email footer**: a script passes its resolved `jobName` on the `sendHtmlEmail({ ...,
jobName })` call it already makes, and the footer (`emailService.js`'s
  `appendApiUsageFooter`) renders THAT job's summary from the shared counter — no
  per-digest-HTML-builder change needed; this is why the footer shows up on all 18+
  existing scheduled emails with just one added line per `sendHtmlEmail` call site.
- **Do NOT store**: raw request/response bodies (regenerable, and would balloon `events`);
  per-request timestamps (only the run-level rollup is kept — the point is cost/volume
  auditing, not a request log).
- **Known gap (NOT fixed by this feature): NSE and BSE calls are NOT tracked.**
  `stock-api/src/http/nseSession.js` and `bseHttp.js` use raw `axios`/`fetch` directly —
  neither goes through `HttpClient`, so a job that only calls `nse`/`bse` (e.g.
  `corpActionsDigest.js`, `anchorBulkDealTracker.js`) always flushes zero calls today,
  even though it resolves and passes a jobName for forward-compatibility. Extending
  coverage to NSE/BSE needs its own instrumentation pass on those two transport modules —
  out of scope here, flagged so it isn't mistaken for "NSE/BSE calls are free."

### §H. Job Failure Capture & Weekly Reliability Audit (`job_failure`, `weekly-job-failure-audit`)

- **Capture**: Whenever a job script crashes (`packages/jobs-runtime/lib/jobFailureTracker.js` via `runMainWithFailureReport` / `notifyAndRecordFailure`), `yarn job-report-email --status failed|partial`, or `yarn record-job-failure` runs, a `type: 'job_failure'` event is persisted to `events-YYYY.json` (via `db.appendEvents`) alongside sending the error email via `sendHtmlEmail`.
- **Companion telemetry flush**: `apiUsageTracker.flush(jobName)` also flushes in-process `delivery_summary`, `cache_usage_summary`, and `calibration_summary` buckets before the process exits.
- **Weekly Audit (`weekly-job-failure-audit` / `yarn audit-job-failures`)**: Reads `job_failure`, `api_usage_summary`, `delivery_summary`, `cache_usage_summary`, `calibration_summary`, `cursorHealth.js`, and `jobs/Scheduled/*/SKILL.md` since `data/_meta/failure-audit-ledger.json` (default 7 days), raising apply-ready proposals in `data/_proposals/` for `review-proposals`.
