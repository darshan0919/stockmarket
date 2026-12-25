# Gemini in Chrome Skills, Side Panel & Notebooks Cheat Sheet

> Practical workflow prompts adapted from Google's 2026 AI Tips roundup ([Tips #4, #5, #6, #10, #15, #21, #22, #35](https://x.com/NewsFromGoogle/article/2135763894199050439)) for **Stockscans**, **NSE/BSE filings**, and **equity research**.

## 1. One-Click Skills in Chrome (`/` or `+`) — Tip #6 & #35

Save these prompts in **Gemini in Chrome** as reusable Skills so you can trigger them with `/` or `+` on any Stockscans page, exchange filing, or investor presentation without retyping.

### `/filing-triage` — Quick Filing Triage (Open BSE/NSE PDF or Announcement)

```text
Read this corporate announcement / exchange filing and extract ONLY what is explicitly stated:
1. Event type (Order win / Capex / Fundraise / Rating / Shareholding / KMP / Results / Other)
2. Hard numbers (₹ Cr, MW/MTPA/units, % of equity, timeline, counterparty)
3. Exact quote anchoring each number (with page number)
4. What is genuinely NEW vs routine/procedural
Flag missing numbers as "Not disclosed". Do not infer valuation or speculate.
```

### `/concall-guidance` — Concall Guidance Extractor (Open Transcript Page)

```text
From this earnings call transcript, list every explicit forward guidance statement in a table:
| Metric | Prior/Base | Guided Target | Timeframe | Verbatim Quote | Page |
Separate management guidance from analyst questions. Omit vague commentary with no number or timeframe.
```

### `/tab-compare` — Multi-Tab Peer Spec Comparison (Compare Open Stockscans Tabs)

```text
Compare the companies currently open in my browser tabs side by side in a markdown table:
Market Cap, P/E, P/B, ROCE, ROE, Debt/Equity, 3Y Sales CAGR, 3Y PAT CAGR, Latest Qtr YoY Rev & PAT growth, Operating Margin %.
Highlight the 2 biggest positive outliers and 2 biggest red flags. Cite exact values from each tab.
```

### `/result-delta` — Quarterly Result Snapshot (Open Results Filing / Press Release)

```text
Summarize this quarterly result with Rate of Change (Δ) — never show standalone numbers:
- Revenue: Current vs YoY (Δ%) vs QoQ (Δ%)
- EBITDA & EBITDA Margin %: Current vs YoY (Δ bps) vs QoQ (Δ bps)
- PAT & EPS: Current vs YoY (Δ%) vs QoQ (Δ%)
- One-offs / Exceptional items disclosed
- Key segment tailwinds vs headwinds
```

## 2. Gemini App Notebooks — Tips #10, #21, #22

Create one **Notebook** per core holding or sector theme in the Gemini app side panel (`new notebook`):

- **What to upload:** Latest 4 concall transcripts, latest investor PPT, annual report PDFs, and your thesis markdown notes.
- **Suggested custom instructions:**

```text
Act as an institutional Indian equity research assistant.
- Answer strictly from uploaded sources first; label any external knowledge or deduction as [DERIVED].
- Never show a standalone metric without a baseline comparison and rate of change (Δ% or Δ bps).
- Always cite document name and page number for every quoted figure or management promise.
- Track contradictions between prior-quarter guidance and latest execution.
```

- **Mobile / Audio workflows (Tip #21 & #22):**
  - Use the Gemini Notebook audio recorder to capture voice thoughts after reading a concall so they live alongside your source PDFs.
  - Generate editable slide outlines or narrated video overviews from a company's uploaded filings when onboarding onto a new sector.

## 3. Supporting Google Workspace Tips (#4, #5, #15)

- **Google Sheets `=AI` with citations (Tip #4):** Use `=AI(...)` in research trackers to classify or pull web-cited facts for up to 3,000 cells per request — always verify cell-level citations before promoting numbers into a thesis or model.
- **Native Markdown in Google Docs & Drive (Tip #5):** Open, comment on, and review `.md` files (such as `SKILL.md` prompts, research memos, and this cheat sheet) natively in Docs/Drive without converting to `.docx`.
- **Auto browse in Chrome (Tip #15):** Useful for repetitive multi-step web chores (e.g., gathering filing links across portals), keeping confirmation enabled for any sensitive action.
