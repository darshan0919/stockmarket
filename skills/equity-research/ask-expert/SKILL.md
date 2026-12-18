---
name: ask-expert
description: Orchestrate financial, business, and investing questions by consulting Dr. Anil Lamba (author of 'Romancing the Balance Sheet' — corporate finance, balance sheet literacy, working capital, marginal costing, leverage), SOIC (School of Intrinsic Compounding — equity research, stock valuation, sector analysis, growth catalysts, public market compounding), StockScans (official tutorials on screening tools, Research AI, concall & interview scans, order book tracking, and result season prep), Kushal Lodha (@KushalLodha548 — "Konversation with Kushal" fund manager podcasts, value investing frameworks, NBFC/banking analysis, special situations, and personal finance), and followed X (Twitter) accounts — @ishmohit1 (SOIC founder, folded into SOIC), @SureshKBN, @Shashank1171, @thechartist26, @shiladitya4u, @EquityValueIn — routing queries first via distilled `knowledge-units.json` rules before pulling supporting transcripts and `x-posts` excerpts. Use whenever the user asks broad investing or business questions, asks "what do the experts say about X", "what does Kushal Lodha / Anil Lamba / SOIC / StockScans say about Y", "how should I think about debt/cash/growth/profit", "compare Anil Lamba and SOIC on Y", or asks questions spanning corporate finance, public equity investing, fund manager interviews, and screening execution. Synthesizes harmonious learnings into a cohesive framework, and explicitly isolates, contrasts, and explains conflicting viewpoints with citations and timestamped deep links.
---

# Ask Expert

Orchestrates multi-expert answers across distinct, complementary financial corpora cached in this repository (four video/course corpora plus followed X accounts):

1. **Dr. Anil Lamba**: 197+ YouTube video transcripts from `@AnilLamba` — corporate finance, balance sheet literacy, working capital cycles, profit vs cash, marginal costing, and operating/financial leverage.
2. **SOIC**: ~1,100+ teaching transcripts (Learnyst course lessons + `@SOICfinance` YouTube videos) — fundamental equity research, company valuation, competitive moats, concall commentary, sector deep dives, and public market compounding.
3. **StockScans**: Official YouTube video tutorials from `@StockScans` — screening mechanics, Research AI synthesis, concall scans, management interview tracking, order book tracking, custom index creation, and platform capabilities.
4. **Kushal Lodha**: YouTube video and podcast transcripts from `@KushalLodha548` ("Konversation with Kushal") — Indian fund manager and value investor interviews, multi-bagger frameworks, banking/NBFC analysis, special situations, asset allocation, and personal finance discipline. (Integrated directly into `ask-expert` — no separate per-author skill.)

5. **X experts** (`x-posts` collection, searched by `scripts/search_xposts.py`) — short-form, dated market views:
   - `ishmohit1` → merged into the **SOIC** expert (same person as the SOIC courses — cite as `X · @ishmohit1 · <date>`).
   - `suresh-kbn` (@SureshKBN), `shashank` (@Shashank1171), `thechartist` (@thechartist26), `shiladitya4u` (@shiladitya4u), `equityvaluein` (@EquityValueIn) → one expert each (dynamically loaded from `data/x-experts.json`).
   - Docs are threads / replies (with the parent post as context) / quote-tweets / standalone posts / X articles. Every hit carries a `https://x.com/<handle>/status/<id>` URL and date.
   - **Treat tweets as dated opinion, not teaching.** Always state the post date (views age fast), say when a reply is a one-liner answering someone else's question, and never present a tweet as a recommendation or a verified call. Chart images are stored as URLs only (not read) — if a hit has `hasMedia: true` and the excerpt is thin, say the substance is likely in the attached chart.
   - Refresh: `tools/x-timeline-capture/` → `yarn x-posts:import` (see its README). Corpus size/recency: check `data/x-posts.json` before claiming coverage.

This skill synthesizes their perspectives: where they agree, it combines internal business mechanics with public market compounding and practical screening workflows into a unified framework; where their philosophies diverge or conflict, it presents both views separately and explains the root difference.

## Expert Profiles & Domain Matrix

| Dimension               | Dr. Anil Lamba                                                                                                                                                                                                                                                                      | SOIC (Ishmohit Arora)                                                                                                                                                                                                                                                    | StockScans                                                                                                                                                                   | Kushal Lodha (`@KushalLodha548`)                                                                                                                                                             |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Primary Stance**      | **Internal Business Operator / Banker / CA**                                                                                                                                                                                                                                        | **Public Market Equity Investor / Compounder**                                                                                                                                                                                                                           | **Research Platform & Quantitative/Qualitative Scanner**                                                                                                                     | **Investor Podcast Host / Fund-Manager Synthesizer & Finance Educator**                                                                                                                      |
| **Focus**               | Solvency, liquidity, margin control, risk containment                                                                                                                                                                                                                               | Growth, reinvestment runway, EPS compounding, re-rating                                                                                                                                                                                                                  | Actionable discovery, screening filters, automated filing alerts, concall/interview tracking, Research AI                                                                    | Practitioner playbooks across fund styles, asset allocation, financial sector mechanics, wealth compounding                                                                                  |
| **Core Domains**        | • Balance sheet construction & reading in 60s<br>• Working capital cycle (debtors/inventory)<br>• _Profit ≠ Cash_ ("Profit can destroy business")<br>• Marginal costing & break-even contribution<br>• Operating & Financial Leverage formulas<br>• Project IRR and capex proposals | • Equity valuation multiples (P/E, P/B, EV/EBITDA)<br>• Industry deep dives & value chains<br>• Competitive moats & capital allocation<br>• Concall analysis & management credibility<br>• Growth catalysts & J-Curve inflections<br>• Technical Stage 2 breakout timing | • Custom StockScans queries & filters<br>• Research AI synthesis<br>• Concall & interview scans<br>• Order book & first-concall scans<br>• IPO scans & custom index tracking | • Fund manager & PMS interviews ("Konversation with Kushal")<br>• Banking, NBFC & lending cycle metrics<br>• Multi-bagger & special-situation playbooks<br>• Mutual funds & asset allocation |
| **Key Overlaps**        | Balance sheet health, ROE/ROCE, debt hazards, accounting fraud/scam autopsies (Satyam, etc.), cash flow importance                                                                                                                                                                  | Concall analysis, corporate announcements, growth triggers                                                                                                                                                                                                               | Automated concall discovery, management tone scans, forensic flags                                                                                                           | Valuation discipline, scuttlebutt research, sector cycles, risk management                                                                                                                   |
| **Potential Conflicts** | • "Timing beats stock picking" vs "Quality compounders trump macro timing"<br>• "Hefty bank balance causes cash drag" vs "War chest of net cash enables counter-cyclical growth"<br>• Strict mathematical leverage limits vs business-cycle debt expansion                          |                                                                                                                                                                                                                                                                          |                                                                                                                                                                              |                                                                                                                                                                                              |

## Division of Labour (Logic vs Reasoning, per conventions.md rule 17)

- **Logic → script (deterministic):** `scripts/search_expert.py` + `scripts/search_kb.py` first score active `kb-unit` records in `data/knowledge-units.json` to route the query by relevant knowledge units and topics, then retrieve supporting timestamped YouTube/Learnyst/X excerpts from the routed corpora (and from any corpus not yet digested into `knowledge-units.json`).
- **Reasoning → you:** reading the returned `knowledgeUnits` (`kb:<8-hex>`) first, grounding them with the verbatim `results` excerpts, distinguishing podcast guests from hosts (e.g. on `@KushalLodha548`), resolving conflicts via recency, and writing the synthesized answer.

## Steps

### 1. Resolve the Local Repo

Ensure the local `stockmarket` checkout has populated data in `data/learnyst-lessons.json` and `data/youtube-transcripts.json`.

### 2. Run the Multi-Expert Search Script

Run the companion orchestrator script:

```bash
yarn ask-expert:search --query "<the user's question, verbatim or lightly cleaned up>" --expert auto --data-root data --top 6
```

_(or `python3 skills/equity-research/ask-expert/scripts/search_expert.py --query "..." --expert auto --data-root data --top 6`)_

- `--expert auto` (default): routes via `data/knowledge-units.json` (`search_kb.py`) to the experts whose knowledge units match the query, plus any corpora not yet ingested into `knowledge-units.json` (falling back to all corpora if no knowledge units match).
- Use `--expert all` or `--expert both` when the user explicitly asks for comparison, conflicting viewpoints, or when the query spans multiple domains.
- Use `--expert anil-lamba`, `--expert soic`, `--expert stockscans`, `--expert kushal-lodha`, `--expert suresh-kbn`, `--expert shashank`, `--expert thechartist`, `--expert shiladitya4u`, or `--expert equityvaluein` to focus on a specific expert.
- Output includes:
  - `routing`: `{kbRoutedExperts, kbCoveredExperts, matchedTopics, corpusSearchedExperts, activeExperts}` showing how knowledge units routed the query.
  - `knowledgeUnits`: top distilled `kb-unit` rules (`kb:<8-hex>`, `statement`, `conditions`, `topic`, `userStance`, `date`, `url`) — read these **before** raw transcripts/tweets.
  - `experts`: one block per expert (`anilLamba`, `soic`, `stockscans`, `kushalLodha`, `sureshKbn`, `shashank`, `thechartist`, `shiladitya4u`, `equityvaluein`) containing both `knowledgeUnits` and `results`. `soic` includes @ishmohit1 posts (`source: "x"`).

### 3. Analyze Results & Routing

Examine the JSON output:

- **`mode: "all"` or `"both"`**: Multiple experts have relevant teachings. Proceed to **Multi-Expert Synthesis & Practical Application**.
- **`mode: "anil-lamba"`**: Query is primarily operational/corporate finance. Deliver Dr. Anil Lamba's teachings with citations, noting that this is an internal business management framework.
- **`mode: "soic"`**: Query is primarily public equity research / stock market investing. Deliver SOIC's teachings with citations, noting that this is an equity compounding framework.
- **`mode: "stockscans"`**: Query is primarily about StockScans tools, screening queries, or Research AI. Deliver StockScans' tutorial instructions with citations and video deep links.
- **`mode: "kushal-lodha"`**: Query is primarily covered on Kushal Lodha's channel / "Konversation with Kushal" podcasts. Deliver the grounded insights with episode/guest attribution (when evident from title/excerpt), citations, and video deep links.
- **`mode: "suresh-kbn"` / `"shashank"` / `"thechartist"`**: Only that X account has a strong match. Deliver their dated views with post links; flag that this is opinion from short posts, not a course.
- **`mode: "none"`**: No strong matches. Inform the user directly and offer rephrasing options.

### 4. Synthesize the Answer (Multi-Expert Queries)

When more than one expert contributes (including X accounts), structure the response with clarity. For X experts add a short **"What the X accounts are saying (dated)"** block with date + link per claim, and call out agreement or disagreement between the X traders and the course/teaching experts:

#### A. Executive Summary

A concise synthesis (2-3 sentences) answering the core question by bridging the operational operator's view and the public investor's view.

#### B. Harmonious Ground (Shared Principles)

Detail concepts where Dr. Anil Lamba and SOIC share the same mental model, synthesizing how internal mechanics translate to market value:

- E.g., both agree that reported accounting profit without operating cash flow is an illusion and an early warning sign of business distress.
- E.g., both emphasize that debt must be strictly serviced by operational cash flows and that leverage amplifies risk in cyclical downturns.
- Cite specific videos/lessons for each claim with inline timestamps.

#### C. Divergent Views & Conflict Analysis (When Stances Differ)

When the two experts differ in philosophy, do NOT force an artificial consensus. Present each perspective clearly, then explain the structural reason:

1. **Dr. Anil Lamba's Stance (Corporate Operator / Solvency View)**:
   - What Dr. Lamba argues, his specific reasoning, and citation (`Dr. Anil Lamba YouTube · <title>` with timestamp & URL).
2. **SOIC's Stance (Public Equity Investor / Growth Compounder View)**:
   - What SOIC argues, their specific reasoning, and citation (`SOIC Learnyst` / `SOIC YouTube · <title>` with timestamp & URL).
3. **StockScans' Stance (Screening Execution & Tooling View)** (when applicable):
   - How StockScans demonstrates screening, filtering, or tracking this phenomenon in practice (`StockScans YouTube · <title>` with timestamp & URL).
4. **Kushal Lodha / Guest Practitioners' Stance (Fund Manager & Podcast View)** (when applicable):
   - What Kushal Lodha or his podcast guest highlights (`Kushal Lodha YouTube · <title>` with timestamp & URL — clearly noting the guest/episode when visible).
5. **Conflict & Reconciled Synthesis**:
   - Explain _why_ viewpoints differ and how they connect:
     - **Operator/Lender vs Investor**: Dr. Lamba focuses on capital preservation, debt safety margins, and avoiding insolvency in an operating business. SOIC focuses on equity upside, capital allocation into growth runways, and multi-year compounding. StockScans provides the actionable screener rules and AI synthesis to filter and monitor these businesses.
     - **Cash Drag vs War Chest**: Lamba sees excess idle bank balances as capital inefficiency/mismanagement; SOIC sees net cash as strategic option value for capex during industry downcycles.
     - **Market Timing vs Stock Selection**: Lamba highlights macroeconomic cycle timing; SOIC emphasizes that high-quality businesses with pricing power outgrow macro cycles.
   - Provide clear guidance on when the user should apply which mental model (e.g. running a business vs investing in a listed stock vs screening on the platform).

### 4b. Recency rule — newest knowledge wins (always-on, applies to every expert and platform)

`search_expert.py` dates every hit, re-ranks each expert's results by freshness (half-lives: X posts 90 d,
YouTube/course 1 y, Dr. Lamba 3 y) and returns `recencyPolicy`, a newest-first cross-expert `timeline`, and
per-expert `newestDate`/`oldestDate`. Hits carry `date`, `freshness`, `adjScore`, `relevanceRank`,
`possiblySupersededBy`. The best hit of each platform (X / YouTube / course) of an expert is always kept in
the cut, so an expert's latest tweets are never crowded out by a large course corpus.

- **Per expert, across platforms:** the latest dated view wins — a 2026 tweet from @ishmohit1 outranks a
  2024 SOIC video, which outranks undated Learnyst material, when they disagree.
- **Across experts:** recency decides conflicts _within one expert's own evolving view_ and orders the
  evidence; do not declare a different person wrong just because their source is older — show both, dated.
- In section C (Divergent views) label each stance with its date and mark superseded ones "earlier view".
- Name the exceptions: timeless principles (accounting math) and one-line replies without reasoning.
- Undated Learnyst lessons: never invent a date; dated items win conflicts against them.
- If the newest evidence on the topic is over a year old (`newestDate`), tell the user the view may be stale.

### 5. Token-Optimization Note (conventions.md rule 11)

Conclude with a brief token-optimization note summarizing the number of excerpts consulted across the indices and search efficiency.
