---
name: special-situations
description: >-
  Comprehensive Indian equity special-situations framework covering management
  change, promoter buyouts, open offers, SAST takeovers, MNC parent buyouts,
  demergers/spin-offs, reverse mergers, delistings, rights issues, NCLT/CIRP
  turnarounds, buybacks, and deleveraging — synthesizing Dhruv Bajaj
  (Konversation with Kushal #416, SOIC Learnyst Part 1–3, 96-slide Event-Driven
  deck, and 383 verified @dhruvbajaj184 KB units) and SOIC Special Situations.
  Use whenever the user asks to evaluate any special situation (demerger,
  spin-off, management change, open offer, takeover, reverse merger, delisting,
  rights issue, NCLT turnaround), check promoter reinvestment incentives, or
  screen announcements for special-situation triggers.
---

# Special Situations

Evaluates listed Indian companies undergoing (or announcing) a **management
change, promoter buyout, open offer, strategic stake sale, MNC parent
acquisition, NCLT resolution plan, or KMP/CEO transition** using the combined
**Dhruv Bajaj (#416, SOIC Learnyst Part 1–3, & Event-Driven Slide Deck)** and
**SOIC Special Situations** playbook.

Reference: [`references/framework.md`](references/framework.md) — read this
before scoring any company so every archetype, SEBI SAST formula, incentive
test, and red flag is applied consistently.

## Two Operating Modes

1. **Mode A — Single-Company Deep-Dive** (`<TICKER>`, Stockscans URL, or an
   uploaded Open Offer / SAST / Resolution Plan / Management Change PDF):
   produces a full framework evaluation, JSON DTO, and institutional PDF report.
2. **Mode B — Market-Wide Screening** (`--scan` or "find management change
   special situations"): scans recent corporate announcements for
   management-change, open-offer, SAST, resolution-plan, takeover, and
   scheme-of-arrangement triggers and shortlists candidates for Mode A.

---

## Mode A — Single-Company Workflow

### Step 1: Deterministic Extraction (Extraction First, per `conventions.md` §17)

Run the extraction script via the `package.json` facade (never raw `node`):

```bash
yarn special-situations:fetch --ticker <SYMBOL> [--offer-price <NUM>] [--acquirer-pre <PCT>] [--open-offer <PCT>]
```

This script deterministically:

- Resolves canonical `companyId` (`EXCH:SYMBOL`) via `companyMaster.js` + `sanitizeCompanyId()`.
- Calls `buildCompanyContext(companyId)` to pull prior reports, notes, thesis, and events (populate `contextUsed` in the final DTO).
- Fetches `StockscansClient.cardDetails`, `shareholding`, `announcements`, and `documents`.
- Filters announcements matching management-change / open-offer / SAST / resolution-plan / scheme keywords.
- Computes open-offer floor downside/spread and post-offer free-float metrics when offer parameters are supplied.

If the user attached a Letter of Offer (LOO), Public Announcement (PA),
Resolution Plan, or Scheme PDF, extract its text via
`stock-api/bin/stock-documents-fetcher.js` or `read_file` and verify:

- SEBI SAST trigger (`>25%` initial, `>5%` creeping, direct control, or **indirect/MNC-parent acquisition**) and liquidity-test floor price (`MAX(SPA, 52W High, 52W VWAP, 26W High, 60D VWAP)` for frequently traded; merchant banker RoNW/BV/multiples for infrequently traded).
- Stated acquirer intent (platform M&A vs captive supply vs asset play).
- Brand/IP licensing, RPTs, or proposed merger plans.

### Step 2: Analytical Evaluation (LLM Reasoning)

Evaluate the extracted facts against [`references/framework.md`](references/framework.md):

1. **Classify Tier & Archetype:**
   - **Tier 1** (KMP/CEO transition) vs **Tier 2** (Full promoter change / takeover).
   - Map to the **8 Archetypes** (Lack of Hunger / Conglomerate Exit, Aging Promoter / Succession Vacuum, Family Feud Resolution, Balance Sheet / Working-Capital Chokehold, MNC-Level Parent Change, NCLT Turnaround, Strategic Asset/License Arbitrage, Cash-Rich Stagnant Shell).
2. **Downside Anchor, Float & Market-Regime Timing:**
   - Compare CMP vs Open Offer price (`(CMP - OfferPrice) / CMP`). Remember **Bull vs Bear dynamics**: in a bear market, don't confuse offer-floor stability with relative strength; in a bull market, stocks rarely stay near offer price past **1–2 weeks**.
   - Estimate post-offer free float (`100% - AcquirerPostOffer%`) and institutional/brokerage lag relative to the **10–15 day discovery window** and **~6-month open-offer timeline**.
3. **Master Gate — Promoter Reinvestment Incentive Test (Mandatory):**
   - _"Why would a promoter want to reinvest in the smaller business acquired, and does their past track record vet that?"_
   - **PASS** if the listed entity is the primary growth/M&A vehicle; **FAIL** if the acquirer has the same business in a larger listed entity, risks treating the target as a **captive cost-center / margin-capped supplier**, or faces imminent parent merger (**Sanghi Rule**).
   - Also check: **company-specific vs. industry-structural** root cause (_Yatra_ — new promoter rarely fixes structural AI/consumption decay); **25% SAST threshold & QIP-vs-Pref sequencing** (dropping <25% via QIP triggers mandatory 26% open offer on follow-on pref — _TANFAC_); **acceptance-ratio math** (heavy institutional holding crushes tender arb); **restructuring vs. refinancing** (rate cuts ≠ restructuring; requires promoter equity infusion); and **acquirer vs. target** re-rating (_Indo Borax–Kronox_).
4. **Asset-Utilization & Earnings-Free Setup Check:**
   - Check whether earnings can scale on existing assets before new capex (or **2x without any earnings change**), capex-to-gross-block step change, and peer multiple discount.
5. **Red Flags & 6 Set-Ups to Avoid Audit:**
   - Check all traps: (1) Captive cost-center / cost-plus RPTs (_Sanghi_, _PSP_), (2) Unfavorable merger-ratio risk (_Sanghi -> Ambuja/ACC_), (3) Post-announcement FOMO / Halo chasing (_NACL_ vs _CG Power_), (4) Low-float micro-cap reverse-merger rumors, (5) Peak-cycle commodity assumptions / prior bankruptcy (_National Peroxide_, _Diamond Power_), (6) Temporary 1–2Q refurbishment reset shakeout (_SAL Steel_ — distinguish from structural decay), (7) Arb vs Compounder timeframe confusion.
6. **4-Pillar Research & Post-Announcement Monitoring Plan (Neil Bahal First-12-Months Test):**
   - Cover acquired business + acquirer pedigree + **digital scuttlebutt / banker connects**; monitor first post-takeover concall, capex vs gross block, non-core asset sales/special dividends, name/CEO+ESOP signals, credit rating upgrades, and RPT/supply agreements (immediate exit trigger).
7. **Verdict & Sizing Guidance:**
   - Assign `ACT (High-Conviction Asymmetric)` | `WATCH (Wait for Offer-Floor Pullback / Diligence)` | `ARB-ONLY (Tender Spread)` | `AVOID (Incentive / Merger / Valuation Trap)`.
   - Note sizing rule: concentrated for pure arbitrage/F&O; diversified for long-term catalyst bets (unless exceptional MOS).

### Step 3: Persist Canonical JSON DTO & Render PDF-Only Deliverable

1. **Persist DTO via `db.saveReport(dto)`** (`packages/jobs-runtime/lib/db.js`):
   - `type`: `"special-situations"`
   - `creator`: `"special-situations"`
   - `companyId`: canonical `EXCH:SYMBOL`
   - `date`: YYYY-MM-DD
   - `modelUsed`: exact running model string (per `output-dto-standard`)
   - `contextUsed`: array of record IDs from `buildCompanyContext(companyId)`
   - Domain fields: `verdict`, `tier`, `archetype`, `offerMetrics`, `incentiveTest`, `redFlags`, `catalysts`, `monitoringChecklist`, `summary`, `additional`
2. **Render PDF ONLY** (per `conventions.md` §18 & `skills/_shared/pdf-design-guide.md`):
   - Save to `data/assets/special-situations/<CompanyId>_SpecialSituation.pdf` via `stock-api/bin/render-pdf.js` (or `pdfRenderer.js`).
   - Do NOT create an HTML artifact unless explicitly requested.
   - Do NOT reproduce the PDF contents in chat — give a concise executive takeaway (archetype, incentive test result, offer-floor math, verdict, key risk) and a clickable `file://` link to the PDF.
   - Do NOT call generic `yarn data:push`.
   - End with a **Files touched** manifest (`db.touchedFiles()` + PDF path) and a **Token-optimization note** (`conventions.md` §9, §11).

---

## Mode B — Market-Wide Screening Workflow

Run:

```bash
yarn special-situations:fetch --scan --days 14
```

This queries `StockscansClient.scanAnnouncements` (never raw `fetch`) for management-change, open-offer, resolution-plan, SAST, takeover, and scheme-of-arrangement announcements over the last N days, deduplicates by `companyId`, and outputs a ranked shortlist for Mode A deep-dive.
