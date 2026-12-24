---
name: mtf-analyzer
description: Generate, merge, chart, and analyze combined NSE + BSE Margin Trading Facility (MTF) data for one or many Indian listed stocks — clubbing mtf.trading historical series with latest official NSE/BSE daily disclosures, enforcing T+1 lag and partial-exchange guardrails, measuring days-to-unwind and share-count momentum, and attributing sharp falls into MTF Forced Unwind vs Fundamental Catalyst vs Mixed vs Unclear. Use whenever the user asks for "MTF data for X", "MTF chart", "why did X fall / crash — MTF or FA?", "check MTF overhang / crowding", or shares a screenshot/list of sharp losers asking which fell due to MTF unwinding.
---

# MTF Analyzer

Combines **historical MTF data** (`mtf.trading`) with the **latest official exchange disclosures**
(NSE `mrg_trading_<DDMMYY>.zip` + BSE `MarginTrading_<DDMMYYYY>.csv`) and NSE OHLCV price action
to build an interactive NSE+BSE MTF chart and attribute sharp drops between **MTF forced unwinding**
and **fundamental/corporate catalysts**.

Full API contracts: [`docs/mtf-api-schemas.md`](../../../docs/mtf-api-schemas.md).
Complementary scheduled entry detector: `docs/mtf-flush-signal/SPEC.md` (`mtf-flush-daily`).

## Division of Labour (Extraction First, Analysis Second — conventions.md §17)

- **Extraction (deterministic script, zero LLM):** `yarn mtf-analyzer`
  (`stock-api/bin/mtf-analyzer.js` → `stock-api/src/analyzers/mtfAnalyzer.js`).
  Fetches `mtf.trading` history, merges official NSE+BSE daily disclosures, enforces the
  partial-exchange guardrail and corporate-action discontinuity check, and computes:
  `totalCr`, `nseCr`, `bseCr`, `totalQty`, `q5dPct/q10dPct/q20dPct/q60dPct`, `peak60Cr`,
  `vsPeak60Pct`, `avgVal20Cr`, `daysToUnwind`, `ret20dPct`, `ret60dPct`, `pctFrom52Hi`,
  `caFlag`, and deterministic `riskBand` (`CRITICAL` / `ELEVATED` / `MODERATE` / `LOW` / `NO_DATA`).
- **Analysis (agent reasoning):** verify corporate announcements / ED / SEBI / ASM / QIP /
  broker-contagion news, synthesize with `riskBand` and price action, classify each drop into the
  3+1 attribution buckets below, and render the chart.

## Step 1 — Run Deterministic Extraction

Single stock (with optional extra dates beyond `mtf.trading`'s cutoff):

```bash
yarn mtf-analyzer --symbol IVALUE --extra-dates 2026-12-21,2026-12-22 --tail 15 --json
```

Batch / loser-list triage (screenshot or watchlist):

```bash
yarn mtf-analyzer --symbols MARSONS,HUBTOWN,RATNAVEER,AGIIL,CGCL --extra-dates 2026-12-21 --json
```

### Mandatory Data-Integrity Guardrails

1. **T+1 Evening Publication Lag:** NSE & BSE publish **T-day** MTF disclosures on **T+1 evening**
   (NSE ~`21:15–22:00 IST`; BSE often slightly earlier). On a live crash day `T`, you are inspecting
   **pre-crash crowding** (latest disclosed session) — always state the MTF as-of date explicitly and
   note that true liquidation confirmation (`Δq` share drop) arrives on T+1 evening.
2. **Never Plot Partial-Exchange Data as a Combined Bar:** If BSE has published date `D` while NSE is
   still `404` (or vice versa), the analyzer places `D` into `pendingDates` instead of `series`.
   Never substitute `0` for the missing exchange — report the published side in prose/table only.
3. **Track Share Count (`qty`), Not Just ₹ Cr:** ₹ Cr expands mechanically with price rallies.
   Always check `q5dPct`, `q10dPct`, `q20dPct`, `q60dPct` alongside ₹ Cr to confirm genuine fresh
   MTF addition vs unwinding.
4. **Corporate-Action Guard (`caFlag`):** Any `> 0.5%` mismatch between exchange `prevClose` and
   prior close in the trailing 10 sessions invalidates raw `q` share deltas (splits/bonuses/ex-dates).

## Step 2 — Check Catalysts & Exit-Door Triggers

For every flagged stock (especially when diagnosing a sharp drop):

1. **Exchange filings & announcements** (BSE/NSE/Stockscans) for the trailing 14 days: QIP / rights
   issue dilution & discount, CFO/auditor/KMP resignation, earnings miss, adverse regulatory order,
   promoter pledge change, bonus/split, or raid/investigation disclosures.
2. **Surveillance / Haircut Triggers (ASM / GSM):** Entry into Long-Term or Short-Term ASM hikes
   margin requirements and triggers simultaneous broker MTF stops / haircut hikes (`@Shashank1171`,
   2026-10-11 & 2026-11-26).
3. **Contagion / Common-Intermediary Links:** Check if a sharp basket selloff shares a common
   bulk-deal broker, HNW participant, or viral WhatsApp/rumour list (compare issuer clarifications
   denying rumours vs confirmed enforcement targets).
4. **Delivery % Cross-Check (Context Only):** Do **not** treat delivery % spikes alone as proof of
   MTF liquidation — backtests in `docs/mtf-flush-signal/SPEC.md` (v3) and `@Shashank1171`
   (2026-02-24) show delivery % is inconsistent across regimes. Use `q`-share unwind on T+1 as the
   primary confirmation.

## Step 3 — 4-Pillar Expert Framework & Attribution Buckets

Grounded in Darshan's adopted `knowledge-units.json` rules and `docs/mtf-flush-signal/SPEC.md`:

- **Exit-Door Ratio (`daysToUnwind = MTF ₹ Cr ÷ 20D Avg Turnover ₹ Cr`):** Measures how easily
  leveraged holders can exit (`@Shashank1171`, 2026-11-26: high MTF-to-float means "the exit doors
  won't [be wide enough]" on bad news or ASM).
- **Exponential Unwind Risk:** Stretched rallies with heavy MTF unwind nonlinearly once price cracks
  (`@SureshKBN`, 2026-08-12, `stance=adopt`).
- **Time-as-Enemy:** Leveraged holders sitting on MTF pay carry; stalled momentum breeds fatigue
  and cascading exits (`@Shashank1171`, 2026-10-27).
- **Volatility vs Fundamentals:** Panic + MTF creates hyper-volatility that can dislocate strong
  businesses too (`@ishmohit1` & `@EquityValueIn`, 2026-10-21).

Classify every falling stock into exactly one bucket:

| Bucket                  | Criteria                                                                                                                                                                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`FA_CATALYST`**       | Confirmed, direct company-level negative/dilutive event (e.g., ED raid on promoter/MD, deep-discount QIP dilution, earnings collapse, KMP/auditor exit).                                                                                                  |
| **`MTF_FORCED_UNWIND`** | No direct negative filing at the company, paired with `CRITICAL`/`ELEVATED` MTF overhang (`daysToUnwind >= 2d`, large book near 60D peak, rapid `q60d` build-up, or ASM/haircut trigger) + contagion/panic. Mark `PENDING T+1 CONFIRM` until `Δq` prints. |
| **`MIXED`**             | Confirmed fundamental/surveillance/dilution trigger **plus** heavy MTF overhang amplifying the fall.                                                                                                                                                      |
| **`UNCLEAR`**           | `NO_DATA` (no MTF record / SME / illiquid) and no confirmed FA catalyst, or conflicting/unverified rumour.                                                                                                                                                |

## Step 4 — Chart & Output Standard

- For single-stock requests, render an interactive dual-axis chart (stacked **NSE + BSE MTF** bars
  on left axis in `₹ Cr` / `Shares` toggle, **Close Price** line on right axis, dashed extension
  for pending-MTF sessions, `1M / 3M / 6M / ALL` range buttons, hover tooltip).
- For multi-stock/screenshot requests, output a ranked attribution table grouped by bucket
  (`FA_CATALYST` → `MIXED` → `MTF_FORCED_UNWIND` → `UNCLEAR`) showing: `MTF Cr`, `20D Avg TO`,
  `Days to Unwind`, `q20d% / q60d%`, `vs 60D Peak`, `r60d%`, verified catalyst/news, and explicit
  T+1 MTF confirmation note.
- Include a brief **What could be wrong** caveat (T+1 lag, intraday unverified rumour, `caFlag` if
  set, MTF-to-free-float missing when shareholding isn't fetched) and a **token-optimization note**
  per `conventions.md` §11.
