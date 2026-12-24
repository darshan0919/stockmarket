---
name: gainers-signal
description: Daily gainers ACTIONABILITY signal — pre-compute gainers + quality filters + dual-axis delivery (% and ₹ Cr) + market cap + delivery-as-%-of-mcap + 14-day announcements (scanner), deterministically tier each into ACT / WATCH / NOTED with streaks and delivery-confirmed sector clusters (classifier), research the top-20 triggers from announcement PDFs, attach a cached rerating-catalysts EPS thesis to the top 10 by delivery value (a FULL rerating-catalysts report with widget+PDF, Drive-linked on the card, for the top 3 by delivery value instead of a brief), resolve a WHY for every name via the filing → info-classifier → catalyst → concall → sector ladder, then email a Thesis Card briefing sorted by delivery value. Invoke with defaults for the 8 AM run, or pass a specific market date on demand.
---

# Daily Gainers Signal

Finds names moving on PRICE — the top 50 by 1-day return — and decides which of
them are worth acting on.

**Read [`../_shared/scan-signal-pipeline.md`](../_shared/scan-signal-pipeline.md)
in full before running.** It is the source of truth for every step, threshold,
and design decision this skill shares with `volume-rocketing`: the actionability
bar, the two announcement windows, the delivery-value sort, the WHY resolution
ladder, the EPS-thesis cache, the Thesis Card email contract, and the standing
rules. This file covers only what is specific to the gainers scan.

The two skills are intentionally identical from Step 2 onward, including the
rendered email — Darshan reads both back to back most mornings, and two layouts
for one kind of report is friction with no payoff.

## Parameters

| Param     | Default          | Meaning                                            |
| --------- | ---------------- | -------------------------------------------------- |
| `date`    | last trading day | market date (`--date YYYY-MM-DD`) for the scanner  |
| `email`   | on               | set off to `render` the briefing without sending   |
| `--top-n` | `50`             | size of the gainers universe pulled by the scanner |

## Setup

```bash
SCAN=$(find /sessions -path '*packages/jobs-runtime/gainersScanner.js' -not -path '*/node_modules/*' 2>/dev/null | head -1)
RUNTIME=$(dirname "$SCAN")                        # …/packages/jobs-runtime
WI="$RUNTIME/watchlistInsights.js"                # shared I/O runtime (read-pdf, insight-template)
EMAIL="$RUNTIME/scanSignalEmail.js"               # Thesis Card renderer + mailer
BC=skills/equity-research/rerating-catalysts/scripts/brief_cache.js
```

Do NOT export `GAINERS_OUTPUT_DIR` / `WI_DATA_DIR` / `COWORK_ENV` — the scripts
resolve everything themselves (data root `<repo>/data/`, secrets `<repo>/.env`).
Exporting paths derived from fragile `find`s is what previously scattered
`daily_gainers/`, `delivery_cache/` etc. at the repo root.

## Run order

| Step | What                                           | Where it's documented                             |
| ---- | ---------------------------------------------- | ------------------------------------------------- |
| 1    | `node "$SCAN"`                                 | shared §Step 1 (+ scan specifics below)           |
| 1b   | `yarn gainers-watchlist-ttl-sync`              | below — "Momentum" watchlist TTL sync             |
| 2    | `node "$RUNTIME/lib/gainersClassifier.js"`     | shared §Step 2                                    |
| 3    | read the research seed                         | shared §Step 3                                    |
| 4    | top-20 trigger research                        | shared §Step 4 (+ DTO shape below)                |
| 5    | **Full reports (top 3) + EPS briefs (top 10)** | shared §Step 6 + delta below — run BEFORE the WHY |
| 6    | WHY resolution ladder                          | shared §Step 5                                    |
| 7    | compose content overlay, send                  | shared §Step 7 (+ labels below)                   |
| 8    | `yarn data:push`                               | shared §Step 8                                    |

Steps 5 and 6 are numbered in the order you RUN them, not the order the shared
doc lists them: rung 3 of the WHY ladder reads the EPS briefs, so the briefs
must exist first. Step 1b runs right after the scanner (it reads
`data/runs/gainers_raw_{date}.json`, the scanner's own output) — order
relative to the classifier doesn't matter (Step 1b reads the raw file, not
classified events), but it must come after Step 1.

## "Momentum" watchlist TTL sync (Step 1b)

`yarn gainers-watchlist-ttl-sync` (`packages/jobs-runtime/gainersWatchlistTtlSync.js`,
logic in `lib/gainersWatchlistTtl.js`) keeps a real, standing Stockscans
watchlist named **"Momentum"** (shared with `volume-rocketing` — not the
throwaway per-run kind, see conventions §14 — this one is user-visible and persists)
in sync with names qualified by `gainers-signal` and `volume-rocketing`:

- Every company in today's quality-filtered `gainers` set gets added.
- Once **10 calendar days** have passed since a company was (re)added, it is
  removed **only if** its latest daily close went below its **9-day EMA**
  (`close < ema9`); otherwise it stays on the watchlist (acting as the
  Momentum Trading Watchlist).
- If a company reappears in a later run after having dropped off (removed, or
  never tracked), its day-counter **resets** — today becomes its new
  `addedDate`. Reappearing while still active and within the window does NOT
  reset the counter — only a genuine re-entry after expiry does.

State lives in `companies.json` → `state.gainersWatchlistTtl` per company
(conventions §2's documented "per-company machine state" row — no new
collection). Local state records are never deleted (conventions §5) —
expiry sets `active: false` and stamps `removedDate`; only the entry on the
actual Stockscans watchlist is removed via the API. Report `added`/`removed`/
`activeAfter` from this step's output in the run's stats footer alongside the
other Step 1 numbers.

## What's specific to this scan

**Universe.** The Stockscans gainers scan, server-sorted (`orderBy: 'Returns 1D',
order: 'desc'`), default top 50. Writes
`data/runs/gainers_raw_{YYYYMMDD}.json`.

**API efficiency (the reason this job is minutes, not hours).** The
announcements endpoint **ignores `scan.companyIds`** — verified live, a request
naming two tickers returns unrelated ones. So the scanner creates a throwaway
watchlist holding the whole universe and scans by `watchlistIds`, which DOES
filter server-side and has no 10-company cap (unlike `companyFilters`). That
took the announcement step from thousands of pages to 4-5. The scratch watchlist
is a REAL object in the account and is deleted in a `finally` — if you see
`_gainers_scan_*` watchlists accumulating, the cleanup is failing and should be
investigated. If creation fails the job falls back to a market-wide sweep with a
page cap and marks `announcements_meta.truncated`, so the email can say
"incomplete" rather than "none found".

**Price history runs BEFORE the quality filter.** The gainers scan table has no
`Close` column, and BSE delivery _value_ is derived from a close price. Without
it, BSE names had a null delivery value that sailed straight through the ₹5 Cr
floor — micro-caps delivering ₹0.08 Cr were passing a ₹5 Cr filter and consuming
top-20 research slots. Don't reorder these. Price history uses `ohlcv(tf='1h')`
aggregated to daily; the older `prices()` endpoint 404s for every ticker and
`tf='1d'` is rejected with HTTP 400.

**`volumeRocketing` cross-check.** Step 1f checks each gainer for live membership
in the Volume Rocketing scan rather than re-deriving a 5D SMA locally, so the ⚡
badge can never drift from what `volume-rocketing` itself would select. It does
NOT run that skill's downstream pipeline — a same-day filter cross-check only,
deliberately cheap. On a gainers card this badge is genuine independent
confirmation, which is why this skill passes it through and `volume-rocketing`
suppresses it.

**Pre-results accumulation & Days From Result.** Ingests Stockscans' `Days From Result`
column and scans recent filings for Board Meeting Intimations. When financial results
are scheduled within 0–10 days (announced within the last 14 days) and confirmed by
strong delivery (% or ₹ Cr) or volume surge (e.g. Onward Technologies `NSE:ONWARDTEC`
running +23% 2 days ahead of Q2 results), the classifier identifies `primary_driver: 'PRE_RESULT_ACCUMULATION'`,
awards up to +2 conviction, tags `pead_candidate: true`, and renders a `📅 Result in Xd`
badge and metric cell. These candidates flow directly into `/pead-predictor`.

**Event type / labels.**

| Thing             | Value                                   |
| ----------------- | --------------------------------------- |
| raw file          | `gainers_raw_{YYYYMMDD}.json`           |
| insights DTO      | `gainers_insights_{YYYYMMDD}.json`      |
| research seed     | `gainers_research_seed_{YYYYMMDD}.json` |
| event type        | `gainer`                                |
| creator           | `gainers-signal`                        |
| research DTO type | `gainers-trigger-research`              |
| email title       | `Daily Gainers Signal`                  |
| subject           | `Daily Gainers Signal — {market_date}`  |

## Step 5 delta — top 3 by delivery value get a FULL report, not a brief

**"Top N" in this skill always means sorted by Deliv Val descending** — the
same master sort the shared doc's "Sort order: delivery value, descending,
everywhere" section already establishes for the whole pipeline. "Top 3 daily
gainers" means the top 3 of `rerating_targets[]` (already delivery-value
sorted per shared §Step 3), never the top 3 by `Returns 1D` rank.

For those top 3, run `rerating-catalysts` in its **default `full` mode** (no
`--mode brief`) instead of `--mode brief` — the same full Workflow
(Phases 1-4: document acquisition, "new"-lens read, price-volume spike days,
synthesis, persist+render) `weekly-gainers-signal` runs for its whole universe.
That means a real HTML widget AND a 1-page PDF with the J-Curve badge, saved to
`data/rerating-catalysts/<Company>_Output.pdf`, for those 3 names. Ranks 4-10
(or wider, per shared §Step 6's "raise to top 20" note) keep using
`--mode brief` exactly as before — this delta touches only the top 3.

Use `brief_cache.js plan` first as usual to see what's cache-servable; for a
top-3 name whose cache entry is brief-only (no widget/PDF on file), a fresh
full-mode build is still required — a brief cache hit does not satisfy the
top-3 requirement.

**Push before composing the email, not just at Step 8.** `resolveDriveUrl()`
(`packages/jobs-runtime/lib/db.js`) only returns a link once `yarn data:push`
has synced the PDF and written its id into `cache/sync-state.json`. So after
the 3 full reports are rendered (and before Step 7's compose/send), run
`yarn data:push`, then for each of the 3:

```bash
node -e "const db=require('$RUNTIME/lib/db.js'); console.log(db.resolveDriveUrl('rerating-catalysts/<Company>_Output.pdf'))"
```

and attach the result as `reportDriveUrl` on that company's `epsThesis` object
in the Step 7 content overlay — `thesisCardEmail.js` already renders a present
`reportDriveUrl` as a "Full J-Curve report (PDF) →" link on the card (added
for `weekly-gainers-signal`, reused here unchanged). If the link doesn't
resolve (push race or failure), leave `reportDriveUrl` unset rather than
fabricating a path-based URL. Step 8's closing `yarn data:push` still runs as
usual afterward (idempotent) to catch anything written after this mid-run push.

This delta is **gainers-signal-only** — `volume-rocketing` is unchanged and
keeps `--mode brief` for its whole top-10/20 set; nothing in the shared
`scan-signal-pipeline.md` doc changes, so this file is the only place this
behavior lives.

Report `fullReports` (should be 3), `reportCacheHits` in the stats footer
alongside the existing `epsBriefs`/`briefCacheHits`/`briefExtractHits`.

## Step 4 research DTO

Per shared §Step 4, save one per researched company:

```
db.saveReport({ creator: 'gainers-signal', type: 'gainers-trigger-research',
  date: market_date, companyId, modelUsed: '<the model writing this>',
  summary, research_axis, tier, trigger, trigger_quantified, linkage,
  why,                        // {text, basis, sources} — same object the email card carries
  contextUsed: [ids actually referenced],
  concallCorroboration: needs_transcript_research
    ? { sentiment, resultQualityScore, guidanceHighlights: [...] }
    : null,
  ...narrative })
```

- `linkage` is one of `explained` / `unexplained` / `mismatched` — same
  discipline as the email.
- `why` is stored alongside the narrative so `insight-validation` can score the
  WHY ladder's accuracy at D+2, not just the tier's.
- `concallCorroboration` stays `null` (not `{}`) when the concall step didn't
  run, so a reader can distinguish "we checked and found nothing extra" from
  "we didn't check".
- `modelUsed` is required — this is LLM-written narrative, unlike the
  classifier's script-only `gainer` events.
- `contextUsed` = ids from `buildCompanyContext()`'s `availableIds` the write-up
  actually drew on (empty array if the bundle was empty).

These link into `companies.json` automatically via `db.saveReport` →
`linkToCompanies`, creating a lazy stub for tickers with no prior entry — itself
worth flagging ("no company-master coverage yet").

## Downstream

`insight-validation`'s nightly run performs a D+2 follow-up on this run's
ACT/HIGH picks. No action needed here.

## Forward P/E Compression & Staged Averaging-Up Protocol

When evaluating actionable candidates (ACT / WATCH) moving on strong delivery:

1. **Forward P/E Compression Score:**
   - Trailing P/E often appears optically elevated (50–60x) after a strong rally, deterring momentum-blind investors.
   - Compute forward valuation:
     $$\text{P/E}_{\text{fwd}} = \frac{\text{Current Price}}{\text{Forward EPS Estimate}}$$
     $$\text{Compression Factor} = \frac{\text{Trailing P/E} - \text{Forward P/E}}{\text{Trailing P/E}}$$
   - When $\text{Compression Factor} \ge 30\%$, tag the thesis with `FORWARD_PE_COMPRESSION_TAILWIND`. This highlights that near-term earnings acceleration will quickly absorb the multiple into historical normal ranges.

2. **Shashank Staged Averaging-Up Protocol (Execution Discipline):**
   - Never commit 100% allocation on the initial breakout or gainer day.
   - **Pilot Tranche (50%):** Deployed on initial trigger qualification (ACT tier with verified delivery volume and fundamental trigger).
   - **Confirmation Tranche (50%):** Deployed only after price follows through to a higher pivot or tests and holds the 10-EMA / 20-EMA on drying volume.
   - _Operating rule:_ Averaging up buys insurance against being wrong. If the move fails, the loss is halved; if it works, capital scales into a validated institutional trend.

## Rules

Everything in the shared doc's Rules section applies unchanged. Nothing in this
file overrides it.
