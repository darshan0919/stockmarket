---
name: technical-analysis-entry
description: Institutional 5-gate Technical Analysis Entry evaluator synthesizing Chartitude, SOIC L4, SureshKBN, and Stockbee frameworks. Evaluates market regime (Gate 0), trend/RS/liquidity (Gate 1), base contraction & VDU (Gate 2), E1-E6 entry tactics (Gate 3), and SL/position-sizing math (Gate 4), producing a JSON DTO + PDF scorecard.
---

# Technical Analysis Entry (`technical-analysis-entry`)

Evaluates whether a listed Indian stock offers a disciplined, low-risk technical entry right now using a **5-gate framework** synthesized from **Chartitude (Himanshu Sharma)**, **SOIC L4**, **SureshKBN**, and **Stockbee (Pradeep Bonde)**.

Read `references/entry_playbook.md` for the full sourced rulebook and provenance citations.

---

## Mandatory Conventions

- Follow `skills/_shared/conventions.md` and `docs/DATA_RULES.md`.
- **Extraction First, Analysis Second (`conventions.md §17`):** Always compute all numeric gates, EMAs, RSI, VDU, `E1–E6` triggers, SL %, and 1%-risk position sizing via `yarn ta-entry` — never calculate them by hand in chat.
- **Workspace Facade (`AGENTS.md §5`):** Run `yarn ta-entry <NSE:SYMBOL> [--save]`, never raw `node path/to/script.js`.
- **Data Access (`DATA_RULES.md §2`):** Persist via `db.saveReport()` (`type: "ta-entry-analysis"`, `creator: "technical-analysis-entry"`). Never write directly under `data/`.
- **Deliverable (`conventions.md §18`):** PDF-only by default (`data/assets/technical-analysis-entry/<SYMBOL>_TA_Entry.pdf`). Chat reply stays concise with key deltas, verdict, and clickable PDF link.

---

## Execution Workflow

### 1. Extraction Pass (Zero LLM)

Run the deterministic evaluator for the target ticker:

```bash
yarn ta-entry <NSE:SYMBOL> --save
```

This reuses:

- `packages/jobs-runtime/lib/technicalSetups.js` (`E0/E1/E2` core evaluators)
- `packages/jobs-runtime/lib/taEntryTactics.js` (Gates 0–4 + `E3–E6` tactics + SL/sizing math)
- `signal-ledger.json` (`market-regime-daily` `M1–M4` states → Gate 0 `GREEN/YELLOW/RED`)
- `packages/jobs-runtime/lib/companyContext.js` (recent events/catalysts for EP/E4 verification)

### 2. Analysis Pass (LLM Judgment)

Review the JSON DTO alongside `references/entry_playbook.md`:

1. **Regime check (Gate 0):** Is the market `GREEN`, `YELLOW`, or `RED`? Never override `RED` into an aggressive breakout buy.
2. **Trend & Liquidity (Gate 1):** Verify `EMA 200`, distance from 52wH (≤ 15–20%), 52wL (+40–50%), `RS`, `RSI > 50`, and 20D turnover ≥ ₹7 Cr.
3. **Base Quality & Contraction (Gate 2):** Check right-side tightness (≤ 7%), volume dry-up (`vduRatio ≤ 0.75`), and overhead supply / base count.
4. **Entry Tactic (Gate 3):** Interpret active `E1–E6` signals (`E1` Standard/Pivot Breakout, `E2` Pullback, `E3` Shakeout, `E4` EP / Momentum Burst, `E5` Gap-Up/Fill, `E6` Pilot/Anticipation). For **`E4` (EP)**, verify whether a **real catalyst** (earnings surprise, order win, policy shift) exists in `contextUsed` / recent filings.
5. **Risk, MTF Crowding, Counterparty & Final Verdict (Gate 4):** Confirm hard SL ≤ 5–7% (**plan the loss first**), 1% portfolio risk sizing, and no-chase rule. Always inspect `mtfRisk` (from `mtf-risk-daily` / `https://mtf-risk.vercel.app`): if the stock sits in **`DOUBLE_CROWD`**, **`FUEL_SPARK`**, **`EXTREME_MTF`**, **`ELEVATED`**, or **`WATCH`**, explicitly flag the MTF × Retail crowding risk (e.g. `MTF % MCap`, `Broad Pub %`, `Prom 1Y Δ`, `DTC`) and downgrade aggressive sizing or mark `AVOID` unless an institutional/fundamental catalyst clearly offsets unwind risk. Also apply the trading-book guardrails (`docs/TWEET_LEARNINGS_LEDGER.md` #7): state the **counterparty/intent check** (_"who is selling and why?"_), require a **1-line edge mechanism** before `ENTER`, **add only to winners** (never average down on a broken stop), treat **`0 setups` as a winning day** (anti-boredom), and respect **sample-size / hands-off stop discipline**. Tag every claim (`VERIFIED` script output / `KB` rule citation / `DERIVED` judgment). Issue one final verdict:
   - **`ENTER`** · **`PILOT`** · **`WATCH-ALERT`** · **`EXTENDED-WAIT`** · **`AVOID`** · **`STAND-ASIDE-REGIME`**

### 3. Render & Wrap Up

- Render the PDF scorecard (`skills/_shared/pdf-design-guide.md` palette) to `data/assets/technical-analysis-entry/<SYMBOL>_TA_Entry.pdf`.
- End with:
  - **1-Breath Output (`conventions.md` §36):** lead with the single verdict line (`<=200` chars, plain words, 1 concrete chart/MTF anchor), key metric deltas, **1-line SL/invalidation trigger last**, and clickable PDF link.
  - Files-touched manifest (`reports.json` + PDF path).
  - One concrete token/time optimization tip (`conventions.md §11`).
