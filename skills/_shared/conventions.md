# Skill Conventions

This document outlines the standard conventions that all stockmarket skills must follow.
Data conventions (§3, §6–8) implement `docs/DATA_ECOSYSTEM.md` (v2).
When CREATING or MODIFYING a skill/job that persists data — or adding a new
collection/type — follow the mandatory checklist in `docs/DATA_RULES.md`.
Repo-wide rules that apply beyond skills too — API-integration typing/schema
requirements, the Workspace Facade Pattern (always invoke a repo script via
its `package.json`/`yarn` command, never a raw `node path/to/script.js`), and
documentation coverage — live in `AGENTS.md` at the repo root (§4–§7). Any
new script a skill invokes must have a `yarn`-runnable command before a
skill's instructions reference it.

1.  **Deterministic Execution:** Skills must run deterministically, loading explicitly defined modules.
2.  **Env Resolution:** Secrets and configuration must be pulled from the unified Env abstraction (`packages/jobs-runtime/lib/env.js`). DO NOT parse `.env` manually. Every script that reads a secret (`process.env.<SECRET>`) MUST call `loadEnv()` itself near the top of `main()` — `require('./lib/env').loadEnv(argValue(process.argv, '--env-file', null))` — before that read. Never assume the invoking shell/scheduler already sourced the repo-root `.env`; that assumption fails silently (e.g. `sendHtmlEmail` degrading to `{status:'skipped'}` instead of erroring) the moment the script runs in an environment that didn't pre-populate `process.env`, which is exactly the failure mode `loadEnv()` exists to make impossible. See `dealsDigest.js` / `watchlistUpdater.js` for the reference call site.
3.  **Data Access:** All persistent reads/writes go through `packages/jobs-runtime/lib/db.js` — the only module allowed to touch `data/*.json`. Use `saveReport`, `appendEvents`, `appendNotes`, `saveThesis`, `appendValidations`, `find`, `get`. Never write collection files directly (db.js owns locking, checkpoints, atomic writes, and the envelope). Cache stores (`data/cache/`) must strictly route through `@stock/cloud-utils` `StorageService.readJson` / `saveJson` — never read/write raw cache files directly.
4.  **Offline Testability:** All API clients and business logic must be testable offline with mocked fixtures.
5.  **JSON-first rendering:** Every reportable output is a JSON DTO first (`db.saveReport`). PDF/HTML/email are pure template renders of that DTO into `data/assets/` — regenerable, never a source of truth, never hand-written alongside the DTO.
6.  **Data Lifecycle:** All generated data lives under `<repo>/data/` (never repo root, cwd, or ad-hoc folders). Store ONLY metadata, links, LLM/analyst outputs, and non-regenerable state. Anything re-derivable at runtime via script/API (raw API dumps, downloaded PDFs, market data) is NOT stored — raw run artifacts go to `data/runs/`, heavy frequently-read derivables to `data/cache/`. **Target the 100 KB – 10 MB Sweet Spot Rule:** Never write loose per-item files (< 100 KB) into synced folders. Partition stores as single JSONL (< 10 MB), 16 hex shards (> 10 MB, e.g. `learnyst-lessons`, `youtube-transcripts`, `pdf-text`, `monthly-updates-text`), quarterly (`reports`), or annually (`events`, `conversations`, `runs`). Every sync audits stores against the 10 MB ceiling and flags necessary migrations. Skills and regular scheduled jobs MUST NOT call generic `yarn data:push` — generic full repository sync is exclusively handled by the dedicated nightly job (`upload-stock-reports-to-google-drive` / `yarn data:sync`). Only jobs generating an artifact that requires an immediate shareable Google Drive link (e.g. sharing a Drive link of an asset in an email report like `dailyQuarterlyResultAnalysis`) run a targeted push (`yarn data:push --files <paths>`), never crawling the entire repository. Everything under `data/` is kept locally (full 1:1 mirror); nothing is ever deleted in a write path (Cowork mounts throw EPERM on delete — an inline `rm` can abort the save that triggered it). Re-fetchable source documents (downloaded PDFs) are simply not persisted under `data/` in the first place — read them from a temp dir outside the mirror.
7.  **No data in git:** `data/` is gitignored (except committed config explicitly allow-listed in `.gitignore`). Never `git add` data files; config, JSON Schemas, and render templates are the only non-code files that belong in the repo.
8.  **Context first (company-scoped skills):** Any skill generating a report/insight about a company MUST call `buildCompanyContext(companyId)` (`packages/jobs-runtime/lib/companyContext.js`) before generating, weigh the returned prior reports, notes, thesis, events, and validation verdicts, and record what it considered in its DTO as `contextUsed: [ids]`. Every stored object carries `id`, `creationTime`, `modifiedTime`, `creator`, plus `companyId`/`companyIds` and `date` (the market/business date the record is about) where applicable.
9.  **Files-touched manifest (every skill/job that produces data):** the run's final report/response MUST list every file created or modified during the run — collections touched (with record counts from the db.js stats), plus any `runs/`, `cache/`, `assets/` files. Deterministic sources: `db.touchedFiles()` / `StorageService.touchedFiles()` (per-process tracking) and targeted push output if targeted push was invoked. Don't reconstruct the list from memory — read it from these sources.
10. **Report/PDF design system:** every skill that produces a PDF or HTML report follows `skills/_shared/pdf-design-guide.md` — the flat institutional-briefing palette, monospace section headers, and `.chip`/`.hl`/`.kpi`/`.vmatrix` component vocabulary. Generators under `stock-api/src/generators/*.js` get this automatically via `pdfUtils.js`/`pdfRenderer.js` (don't hardcode colors — use the shared palette/helpers). Skills rendering HTML directly (no JS generator) copy the CSS block from the guide verbatim. Never introduce a new visual language per skill.
11. **Token-optimization suggestion (every run, no exceptions):** every skill invocation ends its final report with a short, evidence-based suggestion for reducing token/time spend on the _next_ run of the same task — e.g. what could be cached or skipped now that it's been fetched once, what fraction of the work was mechanical enough to hand to a lower-cost model, what batching opportunity was missed. Base it on what actually happened in this run, not a generic tip. This is a standing requirement across all skills, not a per-skill opt-in.

12. **Stockscans `ssUrl` → document URL:** any Stockscans API record carrying an `ssUrl` (or a variant like `transcriptSsUrl`, `resultSsUrl`, `pptSsUrl`) resolves to the human/PDF-viewable document at `https://www.stockscans.in/document/<ssUrl>`. This applies to every document type, not just transcripts. Concall transcripts specifically are now guaranteed to exist for every reported quarter (Stockscans added live concall support 2026-07) — resolve them via `stock-api/bin/get-concall-transcript-url.js` (`StockscansClient.documents` for a single company/quarter, `resultsDocuments({watchlistIds})` for many companies/latest quarter, `scanAnnouncements({scan:{watchlistIds}, quarterDate})` for many companies/historical quarter — all via a throwaway watchlist for the bulk cases). Do NOT use the retired `concall-transcript-extractor` skill/waterfall (Perplexity/recording/NotebookLM fallbacks) for new work — it's kept only for reference, not called by any current skill. **Full payload/response schemas for every Stockscans endpoint this repo calls live in `docs/stockscans-api-schemas.md` — check there before asking for or re-deriving a sample payload.**

13. **API contract documentation is MANDATORY, not just for Stockscans.** Any time a skill/script starts calling a new external API endpoint (or a new field on an existing one), its payload/response shape gets written down before or alongside the code that calls it — `docs/stockscans-api-schemas.md` for Stockscans, a sibling `docs/<provider>-api-schemas.md` for anything else. Minimum content per endpoint: method+path, a real (or, if not yet live-tested, explicitly-labeled-as-unconfirmed) request payload, the response envelope, and a field-by-field note for anything non-obvious (positional arrays, enums, unconfirmed indices). If the schema was written from a spec/mapping the user provided rather than a live call, say so explicitly and flag which parts still need live confirmation — don't let an unverified schema read as if it were confirmed. Update the doc in the SAME change that adds/changes the call, not as a follow-up.

14. **The "dummy"/throwaway watchlist pattern** is the standard way to scope any Stockscans bulk-scan endpoint (`scanAnnouncements`, `resultsDocuments`, `concallScan`, `runScan`, and any future scan-shaped endpoint) to an arbitrary companyId list beyond the 10-id `companyFilters` cap: `createWatchlist(name, companyIds)` → pass the returned `watchlistId` in `payload.watchlistIds` → `deleteWatchlist(watchlistId)` in a `finally` block, always paired so the account doesn't accumulate scratch watchlists. Reference implementation: `_withThrowawayWatchlist` in `stock-api/bin/get-concall-transcript-url.js`. Reach for this by default whenever a new bulk lookup needs to be scoped to "just these N companies" — don't re-derive the pattern per skill.

15. **companyId sanitization is MANDATORY wherever a companyId is read, stored, or used to build a URL.** Raw NSE/BSE feed data sometimes carries a dash-separated trading-series suffix on the symbol (`-BE` Book Entry, `-SM` SME platform, `-BZ`/`-BL`/`-ST`/`-IL`/`-GC`/`-BT` and similar) that is a market/series attribute, not part of the company's identity — every downstream lookup (company-master, Stockscans API, stockscans.in URLs) keys on the bare symbol, so an unstripped suffix silently breaks the lookup or produces a dead link. Route every companyId through `sanitizeCompanyId()` (`stock-api/src/utils/companyId.js`, `@stock/api/utils/companyId`) at the point it enters the system (raw scan ingestion) AND at read chokepoints (company-master lookups, `db.js`'s `ensureEnvelope`/`find`, `buildCompanyContext`, `StockscansClient` methods that take a companyId/ticker). `cloud-utils` cannot depend on `@stock/api` (circular — stock-api depends on cloud-utils), so `emailService.js`'s `stockscansUrl`/`stockscansLink` carry a deliberately duplicated copy of the same suffix list — keep both in sync if the list changes. When writing a NEW function that accepts a companyId, sanitize it on entry rather than assuming the caller already did.

16. **Paginated bulk fetches must fire pages in parallel, not sequentially, once the page size is known.** Never write a `while`/`for` loop that awaits page N before computing page N+1's offset unless a real cross-page dependency requires it (see below). The default pattern (confirmed 2026-08-06, see `stock-api/src/utils/concurrency.js`'s `mapWithConcurrency`): fetch page 1 alone first (to learn the true page size and to fast-path-exit the common single-page case for free), then if more pages are genuinely needed, fire the rest — up to whatever cap already exists — concurrently via `mapWithConcurrency` with a bounded fan-out (don't fire an unbounded burst; 8-10 concurrent is a reasonable default against Stockscans). Any early-exit condition the old sequential loop had (short page, a target set fully covered, a date cutoff) is re-applied as a POST-PROCESSING truncation over the parallel-fetched pages **in page order**, so the final result is identical to what the sequential version would have returned — parallelizing changes only when each page's request was fired, never what gets kept. **Do NOT use a response's `total`/count field to decide how many pages to fire** unless it has been live-confirmed reliable for that specific endpoint — `scanAnnouncements`'s `total` is confirmed self-inflating (see `bulkAnnouncementScan.js`) and must never be trusted; a fixed, documented page-size constant (when one exists) is what makes deterministic parallel offsets safe, not a reported total. Reference implementations: `scanAllPages` (`stock-api/src/utils/bulkAnnouncementScan.js`), `paginateAnnouncements` (`packages/jobs-runtime/gainersScanner.js`), `fetchAllPagesStockScans` (`screener-api/src/features/research/researchStockscansPack.js`). Exception: a genuinely cursor-based pagination (the server returns an opaque "next" pointer rather than a page index/offset you control, e.g. `concallScan`'s `page.next`) cannot be safely parallelized this way and should stay sequential — don't assume a cursor is secretly offset-based without live confirmation.

17. **Extraction First, Analysis Second — and never think or write the same thing twice.** Every skill, without exception, splits its work into two passes: an Extraction pass that is pure logic (fetch, parse, compute deltas, apply a threshold, join two datasets) and belongs in a script under `stock-api/`/`packages/jobs-runtime/`, and an Analysis pass — reasoning, judgment, synthesis, prose — that is the only part an LLM should spend tokens on. If a step can be described as "compute X" or "check whether Y crosses a threshold" without any judgment call, it is Extraction and must not be done by reasoning it out in a chat turn; reserve the model for the parts that genuinely require interpretation (what a number _means_, how to phrase a verdict, which of several true things is worth saying). `skills/_shared/income-statement-signals.md` and its script (`stock-api/src/analyzers/incomeStatementSignals.js`) are the reference implementation of this split for P&L analysis — new shared analytical frameworks should follow the same shape (a `references/*.md` or `_shared/*.md` spec + a paired `stock-api/src/analyzers/*.js` that any skill can call). Two further requirements flow from this: (a) **cache the Extraction result**, keyed by whatever makes it unique (companyId+period, scan+date, etc.), typically under `data/cache/<name>/` via `db.cachePath()` — a second skill, or a second run of the same skill, analysing the same underlying facts must get a cache hit, not a recomputation, so two outputs never silently disagree on the same numbers; (b) **never regenerate output that already exists in this run** — if a company snapshot, a verdict paragraph, or a computed table has already been produced earlier in the same task (by this skill or another one it's composing with), reuse it or reference it rather than re-deriving and re-writing an equivalent block from scratch. Before adding a new mandatory check to a skill, check whether the same check (or a close variant) already exists elsewhere in the skill's own document or in a shared reference it points to — extend/point to the existing one instead of writing a second, slightly different version of the same instruction.

18. **Always produce a saved file (PDF ONLY by default — never create both HTML and PDF unless explicitly asked, and never echo PDF content in chat).** Any skill whose primary output is a report, briefing, or analysis note (quarterly-result-analysis, concall-analysis, forensic-accounting, peer-comparison, sector-research-deepdive, rerating-catalysts, and similar) MUST save a PDF as part of every run. **PDF is the only deliverable required by default; do NOT create both HTML and PDF artifacts.** Only generate an HTML file when explicitly requested by the user (`format: 'html'`, `--html`, or conversational request). Furthermore, **never print or regurgitate the content of the PDF in the chat reply** unless explicitly asked — provide only a concise executive takeaway, critical metric highlights / rate-of-change summary, and the markdown file link to the PDF. Save the PDF under `data/assets/<skill-name>/<CompanyId_or_Scope>_<ReportType>.pdf` (or `data/agent-outputs/pdfs/` where established) and list it in the skill's files-touched manifest (§9) so the user actually receives it without having to ask twice.

19. **Resumable window cursor — the standard pattern for any recurring job with expensive per-item processing, not something to re-derive per skill.** Any recurring/scheduled job that fetches a time-windowed slice of external data (announcements, transcripts, PPTs, tweets, deals, etc.) AND does expensive per-item work on it (reading a PDF, an LLM judgment call, sending a notification) MUST use a resumable cursor, not a window recomputed from "now" alone on every run. Without one, two runs landing closer together than the window is wide — a manual catch-up followed by the next scheduled run, a weekend/holiday-adjacent gap, a retried failure — silently re-do the expensive work on the same items. Per-item "already processed" checks (e.g. `mark-processed`) are NOT a substitute: they prevent a duplicate _write_, but by the time an item is known to be a duplicate the PDF read and the LLM call that produced the discarded output have already been paid for. Use the shared `packages/jobs-runtime/lib/windowCursor.js` module (`windowCursor(jobName).resolveWindowStartMs/savePendingWindow/commitWindow`) rather than hand-rolling cursor/pending-window files per script — it's the extraction of the pattern proven independently in `watchlistInsights.js` and `postCloseScanInsights.js`. Shape: (a) the fetch step resolves its window-start as `max(the job's own deterministic floor, last-committed cursor)` — a committed cursor means "everything up to here is handled," so the window must never start earlier than that; (b) the fetch step records its own invocation time as a pending marker; (c) `commitWindow` is called ONLY after the run is confirmed healthy (digest sent, all items processed without error) and advances the cursor to that pending marker — never call it after a partial failure, since that permanently drops whatever didn't get processed. An explicit `--window-hours`-style override always bypasses both the floor and the cursor for a deliberate one-off catch-up. When writing a NEW recurring job that fits this shape, reach for `windowCursor.js` from the start rather than shipping without one and fixing it later.

20. **Company names in any HTML email MUST be rendered via `stockscansLink()` (`@stock/cloud-utils`), never as plain/bold text.** Every email-producing skill in this repo displays company names — digest cards, tables, footers — and a user reading on mobile expects to tap straight through to the company's Stockscans page from any of them. `stockscansLink(name, symbol, exchange, color)` already handles HTML-escaping and the `EXCH:SYMBOL` vs bare-symbol cases (see `cloud-utils/src/emailService.js`); call it directly rather than hand-rolling `<a href=...>` or, worse, dropping the anchor and rendering `esc(companyId)` as inert text. This was missed once in `postCloseScanInsights.js` (fixed 2026-08-26) despite `watchlistInsights.js` already doing it correctly right next to it in the same package — when adding or reviewing any new email-building code, actively diff it against the nearest sibling skill's email builder (same package, same digest-card shape) rather than writing the HTML from scratch; a plain, unlinked `${esc(it.companyId)}` or `${it.name}` next to a card title is the exact signature of this miss and should be caught at review, not by the user a second time.

21. **Every `add-note` call MUST set `sourceSkill` to the exact orchestrating skill's
    own name -- never rely on a shared-layer default, and never conflate it with `creator`
    or `usecase`.** `packages/jobs-runtime/lib/notesDb.js`'s `save()` persists a legacy
    envelope field, `creator`, that it silently defaults to `'watchlist-insights'` whenever
    a note doesn't set it (kept for backward compatibility -- do not remove or change this
    default, other code may depend on it). Every current caller of `watchlistInsights.js
add-note` (`watchlist-insights`, `announcement-insights`, `announcement-info-classifier`,
    `post-close-scan-insights`) leaves `creator` unset on the notes it writes, so before this
    convention existed EVERY note from EVERY one of these skills was silently mislabeled as
    having come from `watchlist-insights` -- a real bug that caused a genuine misdiagnosis
    (a session inspecting `notes.json`, seeing `creator: "watchlist-insights"` on
    high-significance notes, and wrongly concluding a different, newly-reworked skill hadn't
    run yet, when it very likely had). `usecase` is not a substitute either -- it is
    deliberately SHARED/cache-scoped across orchestrators at the same depth
    (`"announcement-insights:standard"` etc., see the `announcement-insights` SKILL.md's
    "Caching" section) so two skills reading the same announcement at the same depth land in
    one cache bucket; repurposing it for attribution would break that sharing. The fix:
    `cmdAddNote` in `watchlistInsights.js` now REQUIRES a `sourceSkill` field on
    `payload.note` and throws if it's missing -- there is no default, deliberately, because a
    silent default is exactly how this bug happened the first time. `notesDb.js` persists it
    verbatim (it flows through the existing `...n` spread in `save()` and `...rec` spread in
    `load()`) and never touches it. **When creating or editing ANY skill that writes through
    this shared note-persistence path (`add-note`, or `NotesDb`/`notesDb.js` directly),
    `skill-manager` MUST verify the skill's SKILL.md instructs setting `sourceSkill`
    explicitly to that skill's own name on every `add-note` payload, and must not consider
    the skill "done" until it does** (see `skills/tooling/skill-manager/SKILL.md`'s
    Announcement/notes-caching section, which cross-references this rule). Historical notes
    written before this convention are NOT backfilled -- this is forward-looking only; do not
    attempt to reconstruct historical attribution from `creator`, timestamps, or any other
    proxy. Separately: this same "shared persistence layer silently defaults an attribution
    field so every caller looks like the first/original caller" shape may exist elsewhere --
    `packages/jobs-runtime/lib/db.js`'s generic envelope also defaults `creator` in some
    paths. That has NOT been audited or fixed as part of this convention (out of scope here),
    but is flagged as the same class of footgun; treat a `creator`-only envelope on any
    shared collection as a signal to check whether real attribution needs its own explicit,
    non-defaulted field before assuming `creator` tells you who actually wrote a record.

22. **A record's write-timestamp lives in `creationTime`/`modifiedTime` ONLY — never a
    second, independently-computed field for the same purpose.** `lib/db.js`'s
    `ensureEnvelope()` (called by every `appendNotes`/`upsertMany`) already sets
    `creationTime` once and bumps `modifiedTime` on real content changes, as ISO 8601 with
    an explicit `+05:30` offset via `nowIstIso()` -- this is already timezone-unambiguous and
    exactly what this doc and `docs/DATA_ECOSYSTEM.md` require. The bug this convention
    closes: `packages/jobs-runtime/watchlistInsights.js`'s `cmdAddNote` used to ALSO compute
    its own `createdAt: ist.nowIstIso()` on every note entry -- a second, independent call, a
    few milliseconds apart from `ensureEnvelope`'s `creationTime`, with no documented
    authority relationship between the two. Every downstream reader (`notesDb.js`'s
    `load()`/sort/`buildNoteIndex`, `insightValidator.js`'s D+1 validation) read THAT field,
    not the canonical envelope one. Two competing, undocumented, drifting timestamps on the
    same record is precisely why an earlier investigation into a set of high-significance
    notes could not establish "no reliable timestamp proved which" run actually wrote them --
    not because the timestamps lacked timezone info (they didn't; both were already
    IST-with-offset), but because there were two of them and neither was marked authoritative.
    Fixed: `cmdAddNote` no longer sets `createdAt` on a note entry; `creationTime` (set once,
    by `ensureEnvelope`, at persist time) is the single source of truth, and every reader
    (`notesDb.js`, `insightValidator.js`) now reads it first. **This is forward-looking
    only -- the notes originally investigated were written before this fix existed, so this
    convention does not and cannot retroactively resolve which run wrote them.**

                             2026-09-08 follow-up (this was NOT a harmless leftover field): a `|| n.createdAt`
                             fallback was left in several readers "just in case," on the assumption that every live
                             note record already carried `creationTime` and the fallback would never actually fire.
                             That assumption was correct for those readers -- but `packages/jobs-runtime/

                        postCloseScanInsights.js`'s `collectCachedNotesSinceCutoff`(the function that feeds the

                    post-close digest email) was written the OTHER way around: it read`n.createdAt`ONLY,
                    with no`creationTime`fallback at all. Since`cmdAddNote`stopped setting`createdAt`by
                    design, every note written after the 2026-09-07 fix silently failed that function's
                    timestamp parse and was dropped -- a production run on 2026-09-07 wrote 42 real insight
                    notes and the digest email reported a count of 0, with no error or warning anywhere in
                    the pipeline. The lesson: introducing a "canonical field, defensive fallback to the old
                    one" pattern does not, by itself, guarantee every reader was updated consistently -- a
                    reader that skips straight to the OLD field with no fallback at all is invisible to a
                    field-presence check on the data (the data looked fine; 1931 legacy records genuinely did
                    have both fields, always equal) and only shows up as a functional break in whatever
                    consumes that specific reader's output. Fully fixed 2026-09-08:`data/notes.json`'s
                    redundant `createdAt` key was migrated away entirely (`scripts/

                migrateCreatedAtToCreationTime.js`-- verified 0 of 1931 records disagreed with

            `creationTime`before stripping, so no data was lost),`lib/db.js`'s `appendNotes()`now
            deletes any stray`createdAt`at the single write chokepoint every note passes through
            (so the field is structurally impossible to reintroduce, not just discouraged by
            convention), and`collectCachedNotesSinceCutoff`now reads`creationTime`. A record's
            schema has exactly one write-timestamp pair, full stop -- no defensive fallback field is
            kept anywhere in the note schema going forward, because a fallback path that only some
            readers implement is worse than no fallback at all: it hides the inconsistency instead of
            surfacing it. Regression tests: `test/db.test.js` (`appendNotes: single-timestamp

        schema`), `test/postCloseScanInsights.test.js` (`collectCachedNotesSinceCutoff:
        single-timestamp schema regression`). Separately,

    and NOT the same bug: `ann.createdAt`on an announcement/tweet/Stockscans-sourced object
    means the external source's OWN filing/post timestamp, inherited from the upstream API
    field name -- that is legitimate domain data about what the record describes, not a
    competing write-timestamp field, and this convention does not touch it, rename it, or
    apply to it. The rule is specifically: never invent a second field for "when did WE
    create/modify this record" alongside`creationTime`/`modifiedTime`; a `createdAt`that
    answers a different question ("when did the external thing happen") on a different kind
    of object is unaffected. See`skills/tooling/output-dto-standard/SKILL.md`for the
    canonical envelope spec update and`skills/tooling/skill-manager/SKILL.md` for the
    standing check this becomes part of.

23. **API-usage audit is MANDATORY for any scheduled job whose skill makes outbound HTTP
    calls — attribution is JOB-level, and jobName is an EXPLICIT ARGUMENT everywhere, never
    a shared/global "active job" (revised 2026-09-06, twice — see below).** StockscansClient,
    ScreenerClient and PerplexityClient are built on the shared `HttpClient`
    (`stock-api/src/http/HttpClient.js`), the single instrumented choke point for outbound
    HTTP for those three clients (NseClient/BseClient bypass HttpClient entirely — raw
    axios/fetch — so NSE/BSE calls are NOT tracked; a known gap, not something job-level
    attribution fixes). `HttpClient` holds `jobName` as INSTANCE state — set at construction
    (`new HttpClient({ jobName })`) or mutated via a client's own `setJobName(jobName)` — and
    records every request/response into `@stock/cloud-utils`'s `apiUsageCounter`, which is
    itself keyed by job (`Map<job, Map<api, counts>>`), a no-op for any instance with no
    jobName. The dimension is the JOB (a `jobs/Scheduled/<name>` directory — the 1:1 unit
    with a cron schedule and one outbound email), not the skill: many jobs-runtime scripts
    back multiple registry.json skills, and some skills are in turn invoked by multiple jobs
    (`watchlistInsights.js` alone backs `gainers-signal`, `volume-rocketing`,
    `announcement-insights`, and is invoked by `watchlist-daily-insights-stockmarket`,
    `daily-gainers-signal-stockmarket`, `daily-volume-rocketing-signal-stockmarket`, and
    `document-preprocessing`) — skill-level attribution silently merged or misattributed
    exactly the runs most in need of auditing.

                     **There is no `setActiveJob()`/`isActive()`/"current job" anywhere in this design.** An
                     earlier version had exactly that — one module-level active-job global in
                     `apiUsageTracker.js` — which was safe across DIFFERENT scheduled jobs (each is its own
                     `node script.js` process; no fork/worker_threads/cluster means no two jobs ever actually
                     share that module state) but NOT safe within a single process handling more than one
                     logical run (nested requires — e.g. `postCloseScanInsights.js` requiring functions out of
                     `watchlistInsights.js` — sequential sub-jobs, or two concurrent async calls): a second
                     `setActiveJob()` call could silently clobber the first run's still-in-flight counts. Fixed
                     by keying the counter itself by job and requiring every function (`record`, `getSummary`,
                     `flush`, `appendApiUsageFooter`) to take the job name as an explicit argument — concurrent
                     or nested recording is correct by construction, not by convention. This does NOT mean
                     threading `jobName` as a parameter through every one of the ~40 endpoint methods on
                     StockscansClient/ScreenerClient/PerplexityClient (that would be a much larger, riskier
                     change for a scenario — one client instance shared across two concurrently-running jobs —
                     that cannot happen today, since clients aren't shared across processes): `jobName` lives
                     on the HttpClient/client instance, set once, explicitly, at the top of that process's own
                     `main()`/`require.main` block.

                     Every job's own `SKILL.md` MUST claim its identity as the FIRST orchestration step,
                     before invoking anything: `export STOCKMARKET_JOB_NAME=<job-directory-name>` in the
                     same shell/subshell that will invoke the routed skill's scripts (most jobs say "follow
                     the `<x>` skill" and the real `node`/`yarn` call happens several layers deep inside that
                     shared skill's own SKILL.md — an env var propagates through every layer for free, with
                     zero changes needed to the shared skill file). A job that invokes its script directly
                     (no shared-skill indirection — e.g. `daily-deals-digest`'s `yarn deals-digest`,
                     `order-book-sync-stockmarket`'s `yarn order-book-sync`) instead passes `--job

                <job-directory-name>`inline on that command. See

            `packages/jobs-runtime/lib/scriptJobName.js`'s `resolveJobName`for the full resolution
            order (env var →`--job`flag → the script's own documented default for a direct/manual
            run — same "explicit, never a silent default" principle as §21's`sourceSkill`).

                     On the script side: any script's `main()`/`require.main` block that will use a
                     StockscansClient/ScreenerClient/PerplexityClient MUST resolve `const jobName =

                resolveJobName('<default-job-name>')`once, call`<client>.setJobName(jobName)`before

            the first client call (or construct with`new HttpClient({ jobName })`directly), and
            call`apiUsageTracker.flush(jobName)`once near the end of the run (after`data:push`is
            a good spot) to persist the run's summary as an`events` record (`type:

        api_usage_summary`, keyed by `job`— a`type`on the existing collection, not a new one,

    per DATA_RULES §2). Any`sendHtmlEmail({...})`call the script makes MUST also pass that
    same`jobName` so the footer (`cloud-utils/emailService.js`'s `appendApiUsageFooter`)
    renders THIS run's summary — this is why the footer shows up on every scheduled digest
    with just one added line per `sendHtmlEmail`call site, not a rewrite of the email HTML
    builder. When creating or reviewing ANY scheduled job whose routed skill calls
    StockscansClient/ScreenerClient/PerplexityClient,`skill-manager`MUST verify (a) the
    job's own SKILL.md sets`STOCKMARKET_JOB_NAME`(or passes`--job`) as its first step, and
    (b) the script resolves it into a local `jobName`and threads it explicitly to
    `setJobName`/`flush`/`sendHtmlEmail`— never storing it in a module-level or otherwise
    shared variable that isn't scoped to that one`require.main`block. See
    `docs/SKILL_DATA_AUDIT.md` §G for the full spec, including the NSE/BSE coverage gap.

24. **No script in this repo may call an LLM provider API directly — ever. Every
    job/skill run must self-report its own token usage as the substitute for what
    a script-side API call would have measured automatically.** This formalizes
    Darshan's 2026-09-04 ruling (see the `preprocessing-pipeline-plan` project
    memory: "No LLM provider API keys, ever, in any job/skill workflow" — that
    ruling blocked a planned `lib/gemini.js` stored-key client before it was ever
    built) and extends it to close the one surviving instance: `lib/anthropicClient.js`
    called `ANTHROPIC_API_KEY` directly from three scripts (`orderBookDigest.js`,
    `mnaTracker.js`, `weeklyPptInsights.js`) to generate "AI Insights" from a batch
    of extracted announcement/PDF text. Removed 2026-09-07. Each of those three
    scripts now stops at Extraction (§17) — it writes the combined text to
    `data/runs/<script>-pending-synthesis.md` with the synthesis instructions
    embedded as a prompt for whoever reads it next — and the "extract X from this
    batch" step that used to be a `callAnthropic()` call is now an AGENT-executed
    instruction, run the next time a session (interactive or a scheduled Cowork
    task) picks up that pending-synthesis file. This is the same Extraction/
    Analysis split §17 already mandates for every other skill; these three scripts
    were simply the last ones still doing the Analysis half as a raw script API
    call instead of handing it to the agent.

             **The consequence: this repo has NO automatic token-usage instrumentation.**
             §23's `apiUsageTracker` can count HTTP calls automatically because `HttpClient`
             sits on every outbound request. There is no equivalent choke point for LLM
             tokens — by design, since no script calls an LLM API — so the only source of
             a token number is the AGENT observing its own consumption for a run and
             self-reporting it. **This self-reporting step already exists and is already
             wired into ~30 job SKILL.md files** — do not add a second, separate reporting
             step; fix or extend this one. `cowork-task-architect/SKILL.md`'s task template
             mandates it as the literal final step of every scheduled task: `python

        scripts/metrics/track_invocation.py --name <task-name> --type task --model
        <the exact model executing this run>`(an equivalent`--type skill`form

    exists for direct skill invocations, and`--files`/`--output-words`let it
    estimate input/output size from what was actually read/written). Every
    LLM-authored DTO the run writes must also set that same model string as
    `modelUsed` (`skills/tooling/output-dto-standard/SKILL.md`).

             `track_invocation.py`'s ESTIMATE is a base-prompt-tokens constant plus
             `context_chars / 4` for input, `output_words / 0.75` for output — a rough
             heuristic, not a metered number, but self-reported-and-estimated beats
             unmeasured every time; do not hold out for exact counts before recording.

             **What was actually broken (fixed 2026-09-07):** `track_invocation.py` wrote
             its log entries to `data/token_usage.jsonlines` directly — bypassing
             `lib/db.js` entirely (a §3/§6 violation: all persistent data must go through
             db.js) — and that file did not exist anywhere in the repo despite the script
             being wired into ~30 SKILL.md files as a mandatory final step. Fixed by
             keeping `track_invocation.py`'s exact CLI (`--name`/`--type`/`--model`/
             `--files`/`--output-words` — none of the ~30 existing call sites needed to
             change) but having it shell out to `node packages/jobs-runtime/

        recordTokenUsage.js --job <name> --input <n> --output <n> --model <model>
        --note <how estimated>`, which persists through `lib/db.js`the same way

    §23's`apiUsageTracker`already does for API-call counts — one canonical
    events-backed pipeline instead of a script writing to an unread file.
    `recordTokenUsage.js`resolves its own job name the standard way (§23's
    `STOCKMARKET_JOB_NAME`→`--job`→ documented-default order via
    `lib/scriptJobName.js`) and is available as a direct entry point too, for
    any future script that wants to self-report without going through
    `track_invocation.py`'s estimation heuristic (e.g. a caller with an exact
    token count already in hand).

             Persistence mirrors §23 exactly: `packages/jobs-runtime/lib/tokenUsageCounter.js`
             (job-keyed `Map`, no ambient "active job" global — same design as
             `apiUsageCounter.js`) feeds `lib/tokenUsageTracker.js`, whose `flush(jobName)`
             persists one `events` record per run (`type: token_usage_summary`, keyed by
             `job`, carrying `byModel: {model: {calls, inputTokens, outputTokens}}` and
             `totalTokens`) via `lib/db.js` — a new `type` inside the existing `events`
             collection, per DATA_RULES §2, not a new collection. `scripts/metrics/

        analyze_token_usage.py`(also rewritten 2026-09-07 — the previous version

    read the same dead`data/token_usage.jsonlines`path, so fixing only the
    producer or only the consumer would still have left them disconnected)
    reads these records directly out of the sharded`data/events-YYYY-MM.json` files the same way any other events consumer would, aggregates the last 7
    days by job, and feeds the`token-usage-analyzer`skill for the weekly
    review. When creating a NEW job/skill,`skill-manager`MUST verify its
    SKILL.md's final step calls`track_invocation.py`(or`recordTokenUsage.js` directly) — treat a job with real runs in the window but zero
    `token_usage_summary` records the same way an untracked API-usage job would
    be treated under §23: a visibility gap to close, not something to assume is
    fine because nothing broke.

25. **Four more job-level metrics, wired the same way as §23/§24 — all flushed
    automatically from `recordTokenUsage.js`'s existing final-step call site,
    so none of this required touching any job's SKILL.md.** These exist to
    de-bottleneck the pipeline (find the actual constraint — slow runs,
    wasted re-fetches, silent delivery failures, drifting extraction quality,
    or a stuck cursor — instead of guessing), not to add reporting for its
    own sake. Each follows the same Counter/Tracker split as tokenUsage/
    apiUsage/cacheUsage: an in-memory, dependency-free `*Counter.js`
    (`Map<job, ...>`, no ambient "active job" global — every call takes
    `job`/`jobName` explicitly, per the §23/§24 fix for the earlier
    shared-global clobbering bug) plus a `*Tracker.js` wrapping it with a
    `flush(jobName, opts)` that persists one `events` record via `lib/db.js`
    and resets that job's in-memory bucket.
    - **Run duration.** `tokenUsageTracker.flush(jobName, {date, note, durationMs})`
      now accepts an optional `durationMs`, persisted onto the SAME
      `token_usage_summary` record (not a new event type — duration is a property
      of the run that record already represents, not a separate metric) only when
      it's a finite, non-negative number. `record-token-usage`'s CLI accepts
      `--duration-ms`, and `track_invocation.py` accepts and passes through
      `--duration-ms` the same way. Left `null`/absent for a caller that doesn't
      measure it — this is additive, not a new requirement on every SKILL.md.

    - **Extraction-cache hit/miss.** `lib/cacheUsageCounter.js` /
      `lib/cacheUsageTracker.js` (`type: cache_usage_summary`, `byCache: {name: {hits, misses, hitRate}}`).
      Instrumented at `lib/resolveFilingContent.js` — the actual "check before you
      fetch" choke point every document-touching skill calls first, NOT
      `docExtracts.get()` directly, because `resolveFilingContent()` is what consumers
      actually call. Four outcomes are recorded, and a Tier-1 stale-schema miss
      (`extract-cache-stale-schema`) is deliberately kept SEPARATE from a plain
      Tier-1 miss (`extract-cache`, hit: false) — the extraction work already happened
      for a stale-schema record, it just needs a version-bumped re-run, which is a
      materially cheaper fix than "this document was never processed" and would be
      hidden by lumping the two together.

    - **Email delivery outcome.** `deliveryUsageCounter.js` lives in `cloud-utils`
      (not `jobs-runtime`), mirroring where `emailService.js` itself lives —
      `cloud-utils` has no dependency on `jobs-runtime`, so a counter needed by code
      inside it can't live in the package that depends on it.
      `lib/deliveryUsageTracker.js` (jobs-runtime-side, since `db.js` persistence is
      jobs-runtime-only) wraps it and flushes `type: delivery_summary` (`sent`,
      `skipped`, `error`, `total`, `bySkipReason`). Instrumented at all four return
      paths of `sendHtmlEmail()` in `cloud-utils/src/emailService.js` — a job whose
      digest silently stopped landing in an inbox (bad `GOOGLE_APP_PASSWORD`, an
      SMTP error) is otherwise invisible; this makes the failure a number that
      accumulates instead of a support ticket days later.

    - **Extraction-quality time series.** `lib/extractionQualityCounter.js` /
      `lib/extractionQualityTracker.js` (`type: calibration_summary`, `source: 'production-writes'` —
      deliberately the same event-type name the manual `preprocessCalibrate.js cmdScore`
      gate already uses, since both answer "is this profile's extraction trustworthy
      right now," just from different inputs: one from every real production write,
      one from an occasional hand-curated reference run). Instrumented at
      `docExtracts.js`'s `put()`, not at the manual calibration script, because
      `put()` runs on every real write while the manual gate only runs when someone
      remembers to invoke it — a live signal beats a periodic spot-check for catching
      drift as it happens. Tracks pass / reject_fail / reject_truncated_source /
      confidence_high / confidence_low counts per profile. This is the direct,
      permanent fix for the failure mode the `preprocessing-truncation-bug` project
      memory describes: an 8000-char truncation cap silently starved 42 heavy-doc
      extracts for weeks while every one still passed L1 verification (L1 verifies
      quotes against the cached, already-truncated text, not the source document) —
      a rising `reject_truncated_source` or falling `confidence_high` rate now shows
      up in the weekly numbers instead of being discovered by accident.

    - **Cursor staleness.** `packages/jobs-runtime/cursorHealth.js` (`yarn cursor-health`,
      or `yarn workspace @stock/jobs-runtime cursor-health` from the repo root) is
      a standalone check, NOT an `events`-collection metric — it reads
      `data/cache/*-cursor*.json` directly (the `windowCursor.js` files themselves
      already carry `lastCommittedAtMs`) and compares each job's last-committed
      time against an expected cadence. There is no machine-readable cron schedule
      anywhere in this repo — cadence is documented only as prose under each
      Scheduled job's "## Cadence" heading — so `CURSOR_CADENCE_HOURS` in that
      script is an explicit, hand-maintained map sourced from that prose, not a
      parser of it. **Update it the same day a job's cadence section changes** —
      same discipline this repo already asks for with `PROFILE_SCHEMA_VERSIONS` in
      `docExtracts.js`. A cursor with no entry is reported as `unmapped` (a coverage
      gap in the script itself), never silently treated as passing. It also flags a
      `-pending-window` marker left uncommitted for more than 24h — `savePendingWindow`
      without a following `commitWindow` means a run started and never finished
      healthily, which is invisible from the cursor file alone (the cursor still shows
      the last SUCCESSFUL commit, not that the most recent run got stuck). Exits
      non-zero on any stale/unreadable cursor or uncommitted pending window, so it
      can be wired into a scheduled health-check job the same way any other CLI
      script in this repo is.

    All five pieces (duration, cache hit/miss, delivery outcome, extraction
    quality, cursor staleness) were built with the same rigor as §23/§24:
    unit tests for each counter and tracker, wiring tests at the actual
    instrumentation choke point (`resolveFilingContent.js`, `emailService.js`,
    `docExtracts.js`), and a full-suite regression run after each change —
    not just "it compiled."

26. **Platform-reuse-first: this repo is a wrapper, not a re-implementation.**
    Think of this whole codebase as a proprietary layer on top of a small set
    of upstream platforms — Stockscans, Screener.in, NSE/BSE, YouTube, and
    Learnyst (SOIC membership) today, with more providers possibly added
    later. Before writing ANY new analysis/derivation logic — a new signal, a
    new score, a new summary, a new classification, a new report section — the
    first question is always: **does one of these platforms already compute
    and serve this natively?** If yes, call it through the existing typed
    client (§4 of `AGENTS.md`) and use its output directly; do not re-derive
    an equivalent number or verdict from raw data the repo already has, even
    if that raw data is already flowing through the skill. Concretely, before
    building new logic, check whether Stockscans already has it — its own
    Concall Scans give Management Sentiment/Result Quality/a Congrats Index,
    its Company Reports give a Forensic Report (score/10, severity-tagged)
    and a Guidance Report (Delivered/On track/Partial/Pending/Missed per
    commitment), its Research AI does cited cross-filing Q&A, its Stock Scans
    screener has "Scan Matching" and "Compare" (Added/Retained/Removed)
    primitives, and its Announcement Scans ships a maintained ~370-phrase
    keyword library — before a new skill/job hand-rolls the equivalent from
    scratch. The same check applies to Screener.in (financial ratios/exports),
    NSE/BSE (raw filings/announcements), YouTube (management interviews,
    already covered by Stockscans' Interview Scans feed), and Learnyst
    (SOIC's own teaching corpus, already indexed by `ask-soic`). A native
    platform feature is fair game to use as a cross-check, a faster first-pass
    filter, or a fallback when this repo's own deeper version is stale or
    unavailable — but reach for it before building a parallel implementation,
    not after. This does not forbid building something genuinely deeper than
    what a platform offers (e.g. `forensic-accounting`'s 9-section pattern
    match against 4 named fraud cases goes well past Stockscans' single
    Forensic Report score) — it forbids re-deriving, from scratch, a result a
    platform already computes and exposes. See the project-memory reference
    file `stockscans_platform_capabilities.md` for the current inventory of
    what Stockscans alone already provides, with notes on which repo skills
    already overlap it; consult it (and the equivalent for Screener/NSE/BSE if
    one exists) at the start of any new skill/job's design step, not after
    the implementation is already written. `cowork-task-architect` Step 1 and
    `skill-manager`'s new-skill review both enforce this check explicitly —
    see those files for the exact question to ask before scoping a new
    skill/job.

27. **Single Source of Truth for Company Mapping (`company-master.json`):**
    All scripts, skills, jobs, and sidecars that map company names, BSE scrip codes, BSE symbols, or NSE tickers to canonical `companyId` (`EXCH:SYMBOL`) must use `company-master.json` as their single source of truth via `packages/jobs-runtime/lib/companyMaster.js` (`resolveCompanyId`, `resolveCompanyIdentity`, `loadCompanyMaster`) or `@stock/api/utils/companyId` (`resolveCompanyId`, `resolveCompanyIdentity`).
    Scripts are permitted to perform custom string operations, sanitization, fuzzy matching, or fallback to their own discovery mechanisms (e.g. searching an external API or retaining original inputs) if a direct match is not found in `company-master.json`. However, `company-master.json` must always be consulted first. No parallel company mapping tables, ad-hoc JSON stores, or duplicate mapping caches may be maintained.

28. **Newest knowledge wins (expert / knowledge-corpus skills).** Any skill that answers from a dated body of expert knowledge (`ask-expert`, `ask-soic`, `ask-anil-lamba`, `ask-stockscans`, X-account corpora, tweet playbooks, concept integration) must date every hit, weight by freshness, and resolve conflicts in favour of the most recent view — the latest view is the one working in the current market. Use `skills/_shared/recency.py` (zero-LLM; `finalize()` re-ranks, `POLICY` is the synthesis rule); never re-implement it. Name the exceptions in the answer (timeless principles; one-line replies without reasoning), never invent a date for undated material (Learnyst lessons), and show superseded views as "earlier view (<date>)" rather than dropping them.

29. **Contextual metrics & Rate of Change ($\Delta$).** For any financial ratio, metric, or quality indicator presented in reports, briefings, or tables (e.g. updated P/B, BVPS, RoA, RoE, NIM, PAT, margins, AUM growth, credit cost), **always present contextual comparison data points** — either historical baseline value alongside the latest value (e.g. prior FY or prior Q vs latest Q with % or bps change), OR current baseline value alongside forward guided target (with % change) depending upon the section of the report. Never present a standalone or updated metric in isolation without its prior baseline; the user must always be able to clearly see the "rate of change" ($\Delta$).

30. **Information Freshness & Provenance Tagging (`NEW` vs `CONFIRMATION` / `DERIVED`):** Whenever information from the latest source document is presented or mixed alongside historical context (such as past concalls, earlier presentations, or baseline thesis tables across all reports: `quarterly-result-analysis`, `rerating-catalysts`, `forward-guidance`, `announcement-insights`, etc.):
    - Explicitly tag genuine fresh disclosures that originate from the current document with `NEW` (`.chip-g`).
    - Explicitly tag ongoing/re-stated items from past quarters as `CONFIRMATION` or `HISTORICAL` (`.chip-b`).
    - Whenever claims, deductions, or industry hypotheses are made based on general knowledge or economic extrapolation rather than direct quotation from the context source (e.g. attributing margin expansion to "crack spreads" or "refinery throughput" when the filing does not state it), tag that claim with `DERIVED` (`.chip-y`) and clearly separate it from verbatim/sourced disclosures.

31. **Investor Sentiment & Provenance Text Color-Coding:** In addition to badge chips, apply semantic inline text color-coding across excerpts, drivers, and statement analysis in all generated reports:
    - Key positive developments / operating tailwinds: green (`.text-pos`, `#15803d` / `#27500a`).
    - Key risks, headwinds, operational impairments, or misses: red (`.text-neg`, `#b91c1c` / `#a32d2d`).
    - Extrapolated / derived claims or watch items: amber (`.text-derived`, `#b45309` / `#854f0b`).
    - Selectively highlight the critical excerpt clauses and figures containing the high-impact sentiment inflection points rather than color-coding entire paragraphs indiscriminately. In markdown/text fields, use `{+positive text+}` for green, `{-negative text-}` for red, and `{~derived text~}` for amber, which map to `<span class="text-pos">`, `<span class="text-neg">`, and `<span class="text-derived">` in the PDF renderer.

32. **Extra-Mile Research ("The 1% Factor" / Experimental Knowledge Expansion):** In the "ADDITIONAL INFORMATION" section (`additional`) of any report generated by any skill, include an `"Extra-Mile Research"` (or `"Extra Mile Research"`) subsection whenever meaningful incremental insights can be uncovered. This section empowers the AI agent to conduct independent, out-of-the-box research — leveraging web search, `/ask-expert` (Dr. Anil Lamba, SOIC, Stockscans, X investors), and deep domain knowledge — to synthesize fresh insights, supply-chain linkages, capital-allocation nuances, or experimental thesis angles relevant to the subject company or sector.
    - **Zero Duplication**: It must never repeat facts, metrics, or arguments already stated in the report's structured sections above; it must deliver genuinely new, incremental value.
    - **Knowledge Expansion**: It serves as an experimental breeding ground for expanding the analytical universe of our skills and identifying novel rules or analytical angles to institutionalize into future research methodologies.
    - **The 1% Daily Compounder**: While not strictly mandatory on every run if no fresh angle exists, it represents the "X factor" that continuously improves the project's analytical depth by giving 1% extra in every research output created.

33. **Zero CWD / Ad-Hoc Scratch Folders & Strict DB Handbook Boundary (Explicit Permission Gate):**
    Under no circumstances may an AI agent, skill, or scheduled job create ad-hoc scratch folders, temporary directories, or transient files in the repository root or current working directory (such as `.pcsi_*`, `_scratch_*`, `.tmp_*`, `tmp_*`).
    - **Transient Files**: Intermediate pipeline files must either be processed via in-memory streaming/pipes, or stored in OS temp (`os.tmpdir()`) or `data/runs/<job-name>-<timestamp>/` (via `db.runPath()`), and MUST be automatically cleaned up upon run completion.
    - **Persistent Data**: All persistent storage must strictly follow the DB related handbook (`packages/jobs-runtime/lib/db.js`, `StorageService`, `docs/DATA_ECOSYSTEM.md`).
    - **Explicit User Permission Gate**: If any operation, skill, or script requires creating files, folders, or schemas outside of the established DB collections and existing scripts, the agent/skill **MUST ask the user for explicit permission** before proceeding.

34. **Objective Research Stance & Mandatory Balanced Verdicts (Anti-"Balance Sheet Mirage" & Capital Cycles):**
    All AI agents, skills, and analysts must maintain a strictly neutral, factual stance. Never celebrate headline P&L beats in isolation without applying adversarial counter-weights:
    - **Mandatory Equal-Weight Red Flags Upfront**: Every analytical report (`quarterly-result-analysis`, `pead-predictor`, `rerating-catalysts`, `stock-report`) must feature a prominent upfront **Balanced Verdict Strip** presenting verified **RED FLAGS** with equal weight, prominence, and visual hierarchy alongside Green Flags. Red flags must never be buried as a passive one-liner or footnote.
    - **Forensic Balance Sheet & Cash Flow Decomposition (Anti-"Balance Sheet Mirage")**: Whenever a fresh balance sheet/cash flow statement is filed (H1 or FY), never report "Net Cash" or "CFO covers capex" superficially. Decompose:
      1. _Debt Trajectory & Financing Dependency_: Disclose the 6M/12M rate of change in total borrowings ($\Delta$ in % and ₹ Cr). If cash balances are accompanied by a sharp debt spike ($>+30\%$ jump), explicitly tag as `DEBT-FUNDED LIQUIDITY`.
      2. _CFO Decomposition (Operating Profit vs. Working Capital / Advance Liabilities)_: Decompose CFO into core operational cash flow versus working capital movements. If customer advances, unearned contract deposits, or stretched payables represent $>25\%$ of CFO, explicitly tag as `LIABILITY-DRIVEN CFO` and evaluate reversal risk.
      3. _Dilution & Fundraise Overhang_: Any unexecuted board/shareholder enabling fundraise resolution ($\ge 10\%$ of market cap or debt) must be audited upfront: quantify potential equity dilution (%) and incremental debt servicing costs, and cross-examine management concall evasion regarding structure/timing.
      4. _Customer & Counterparty Concentration_: If $>25\%$ of revenue or capacity is tied to a single customer, group, or sovereign contract, explicitly flag as `SINGLE-COUNTERPARTY CONCENTRATION RISK` with scenario downside if delayed or contested.
    - **Valuation & Business Cycles Protocol (The Capital Cycle & Peak Margin Reality)**:
      Ground medium-term versus long-term insights in Business Cycles, Capital Cycles (Edward Chancellor / Marathon-AM), and Valuation Cycles (SureshKBN, SOIC, Howard Marks):
      1. _Cycle Placement_: Identify where the business sits in its cycle: Early Acceleration $\rightarrow$ Supply Crunch / Peak Margin $\rightarrow$ Capital Influx / Capacity Tsunami $\rightarrow$ Commoditization / Margin Mean-Reversion.
      2. _Peak Margin Traps_: In asset-heavy or technology-leasing sectors experiencing acute near-term supply shortages, peak operating margins must be treated as cyclical/transitory until long-term supply catches up. Never extrapolate peak margins or spot tariff spikes into terminal perpetuity.
      3. _Horizon Stratification_: Explicitly separate **Near-Term / Horizon 1 (1–2 Quarters)** operational momentum from **Medium-to-Long-Term / Horizon 2 & 3 (2–5 Years)** structural economics.

35. **IPO float-unlock line on every output about a ≤24-month listing.** Any card, brief or report about a company listed on NSE/BSE (mainboard or SME) within the last 24 months MUST state the next IPO lock-in expiry — date, days away, and how much it releases (shares, % of equity, ₹ value, % of tradable float). Email cards get it automatically from `lib/thesisCardEmail.js` (`attachIpoLockins`); agent-written reports run `yarn ipo-lockin show <companyId> --mcap <marketCapCr>` and print its first line. Never hand-compute lock-in dates in a skill — the schedule lives in `lib/ipoLockins.js` (exact records in the `ipos` collection, `type: 'ipo-lockin'`; date-only estimates in `data/cache/ipo-lockin-estimates.json`, rebuilt with `yarn ipo-lockin build`). Spec, data model, upgrade path from estimate to exact, and limits: `skills/_shared/ipo-lockin-watch.md`.

36. **1-Breath Output Rule (`Cut → Translate → Picture → Frame`).** Never be short of an answer — be short enough to be paid attention to. Across every skill summary, email digest, and decision card:
    - **Cut:** Lead with the single core point in **one breath** (`<= 200` chars). If a digest or signal cannot state _why it matters_ in one line, treat it as noise.
    - **Translate:** Swap jargon and filler phrases for plain dinner-table words (_"sales rose 25% on fixed plants, so profit jumped 48%"_ over _"operating leverage expansion"_).
    - **Picture:** Anchor every key thesis/edge claim with **one concrete fact or filing example** rather than a pile of floating ratios.
    - **Frame:** Apply the Pyramid Principle — **headline/verdict first, 1-line action or stop trigger last, then stop**.

These conventions ensure that skills can execute in any environment: Cowork, Antigravity, local terminal, or Claude web.
