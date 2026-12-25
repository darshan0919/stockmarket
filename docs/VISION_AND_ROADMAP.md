# Vision & Roadmap

> **Our Ultimate Goal**: Constantly learn ➔ take notes ➔ convert to actionable insights ➔ implement into our thesis/signal generation system ➔ review/test ➔ iterate.

The Stock Market AI Ecosystem is designed to simplify and automate the investing journey. It goes beyond a simple stock screener by acting as a comprehensive platform-agnostic intelligence engine.

## 🌟 The Philosophy

### 1. Learning & Note-Taking

We gather data from multiple sources—including official corporate announcements, earnings calls, and news—and distill them into organized, searchable notes.

### 2. Actionable Insights

Using AI (e.g., Gemini LLM), we convert these raw notes and transcripts into actionable insights. Our system parses complex documents like orderbooks and XBRL financial results to highlight key metrics and risks.

### 3. Thesis & Signal Generation

The next frontier for the project is converting these actionable insights into automated signals. This involves blending fundamental screening rules with AI-driven sentiment and technical indicators to formulate a solid investing thesis.

### 4. Review, Test, & Iterate

By building robust backtesting engines and continuously monitoring live market data, we test our signals in real-time, allowing the system to iterate and improve its accuracy.

---

## 🛠 Platform-Agnostic Ecosystem

We've designed the architecture to be truly platform-agnostic:

- **Data Pipelines (`@stock/jobs`)**: Running asynchronously, these jobs sync data from various APIs and offload processed insights without tying up the main web server.
- **API Wrapping**: We securely wrap and cache third-party APIs (like NSE, BSE, and Stockscans) to bypass rate limits and ensure cross-platform availability.
- **Resource Efficiency**: Through careful database schema design and optimized background jobs, we manage massive amounts of historical and real-time data using minimal compute resources.

---

## 🎮 The 6-Component Operating Plan

Adapted from the identity + cybernetics ("goal → act → sense → compare → adjust") framework, this replaces a flat backlog with one tight hierarchy.

| Component                                                      | This Repo                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Anti-Vision** _(stakes — what we refuse to let this become)_ | 100+ skills, 48+ daily/weekly emails skimmed and ignored, rising token/maintenance cost, piling dead-code tickets nobody closes, and no audited evidence of which signals actually make money.                                                                                                            |
| **Vision** _(how we win)_                                      | A lean, self-auditing research engine centered on **one** end-to-end loop (**Catalyst → Watchlist → TA Entry → TA Exit**) where every signal is scored against forward returns, low-signal jobs are retired, and every email triggers a real decision.                                                    |
| **1-Year Goal** _(mission)_                                    | Measurable, audited edge on `ACT`-tier signals (hit rate, expectancy, and delivery-backed follow-through) with lower token spend and zero silent failures.                                                                                                                                                |
| **1-Month Project** _(boss fight)_                             | **Close the feedback loop on the core chain:** wire post-signal outcome tracking (`returns since event` / `insightValidator` / `backtestEngine`) onto the highest-volume open-loop signal jobs, and clear/consolidate the stale backlog (38 duplicate `Dead Code:` scan tickets + deprecated job debris). |
| **Daily Levers** _(quests)_                                    | 1) Review `ACT`-tier signals and record outcomes. 2) Fix the top reliability issue from `weekly-job-failure-audit`. 3) Either tighten one feedback loop or delete one unused thing.                                                                                                                       |
| **Constraints** _(rules)_                                      | **1-in, 1-out** for new signal skills/jobs. **No email without a decision** (if a digest triggers zero actions for 4 weeks, pause or merge it). **No new rule unless encoded** as a script/check. **One boss fight at a time** — don't add parallel scanners while the core chain is open-loop.           |

---

## 🔁 Feedback-Loop Audit (`jobs/Scheduled/`, 2026-12-25)

Snapshot of `jobs/Scheduled/` (**48** scheduled job directories; **48/48** send email):

- **Deprecated directory still present:** `monthly-business-updates` (marked deprecated/superseded by `weekly-triggers-suite`).
- **25 signal/digest jobs checked for explicit outcome/validation/hit-rate wiring:**
  - **6 Closed-Loop** _(reference validation, outcomes, hit-rate, recovery verification, or review ledgers)_:
    - `daily-forward-guidance-with-pead`
    - `daily-thesis-delta-scan`
    - `mtf-flush-suite-daily`
    - `watchlist-insight-validation-stockmarket`
    - `weekly-insight-review-stockmarket`
    - `weekly-thesis-review`
  - **19 Open-Loop** _(generate signals/digests without explicit outcome/return scoring in the job spec)_:
    - `daily-gainers-signal-stockmarket`, `daily-ipo-subscription-analysis-stockmarket`, `daily-tweet-signals-stockmarket`, `daily-volume-rocketing-signal-stockmarket`
    - `momentum-watchlist-daily`, `mtf-risk-daily`, `post-close-day-recap`, `post-close-scan-insights`, `post-market-digests-suite`
    - `soic-macro-structural-daily`, `soic-setups-rotation-daily`, `ta-entry-signals-daily`, `ta-entry-weekly-digest`
    - `us-daily-gainers-digest`, `us-weekly-gainers-digest`, `watchlist-daily-insights-stockmarket`
    - `weekly-gainers-digest`, `weekly-gainers-signal-stockmarket`, `weekly-triggers-suite`

> **Next cybernetic step:** Prioritize outcome tracking (1D/5D/20D forward return vs. index + hit rate) for the top 3–5 signal jobs you actually trade from (`daily-gainers-signal-stockmarket`, `ta-entry-signals-daily`, `post-close-scan-insights`, `weekly-gainers-signal-stockmarket`, `daily-volume-rocketing-signal-stockmarket`), before adding any new signal job.

---

## 🧹 Task Backlog Triage (`data/tasks.json`, 2026-12-25)

**250 total tasks:** **196 completed**, **54 open**.

1. **Noise / Auto-Generated Pileup (38 of 54 open = 70%):**
   - `Dead Code: YYYY-MM-DD scan` tickets from `2026-09-23` to `2026-12-23`, including **8 consecutive scans with 30/30 subtasks untouched**.
   - **Action:** Treat dead-code scans as a _single rolling ticket_ (supersede older scans automatically when a new one runs) instead of letting 38 zombie tickets obscure real priorities.
2. **Real Open Tasks — Boss Fight / Core Chain (16 total):**
   - **Primary Boss Fight:** `Master of ONE: Catalyst -> Watchlist -> TA Entry -> TA Exit` (4/7 subtasks open)
   - **Enablers for Closed-Loop Scoring:** `Reaction: Returns since event for given interval, start with day-level granularity`, `Data Tracking` (4/4 open), `Performance & Scaling: Identify Bottleneck -> Metrics -> Track -> Audit -> Analyze -> Optimize` (3/5 open)
   - **Quality / Leverage:** `Skill Quality` (3/3), `Avoid skill rework` (5/5), `Prepare for upcoming results season PEAD` (5/5), `Track institutional buy/sell footprint and the intent`, `Noise Keywords review [how to minimise manual effort??]` (39/39)
   - **Housekeeping / Park:** `Adoption Cadences`, `Free ki tokens`, `Make full use of the subscriptions`, `Clean Code: Reuse, Organize, Cleanup`, `yarn antigravity:sync <> yarn llm:sync`, `Special Situations videos transcript & SOTP framework skill for demerger/mergers`, `Skill Master: Manual QnA -> FAQ -> Pattern -> Process -> Codification -> Skill -> Automation`

---

## ⏸ Weekly Autopilot Interrupts

Run these 4 questions alongside `weekly-job-failure-audit` / `weekly-review-prompt`:

1. **Behavior over words:** If someone looked only at our cron schedule and token spend (not this doc), what would they conclude this repo is optimizing for?
2. **Dead weight:** Which emailed digests produced **zero decisions or actions** this week?
3. **Avoidance check:** What broken feedback loop am I leaving open because building a new skill/scanner feels more productive?
4. **Smallest cut:** What is one job, rule, duplicate file, or open-loop alert I can remove or simplify next week?

---

## 🚀 Roadmap

### Near-Term Goals

- **Broader Market Coverage**: Expanding screening capabilities beyond Nifty 50 to the entire NSE 500.
- **Real-Time Data Streaming**: Implementing WebSockets for live price updates and instant watchlist alerts.

### Mid-Term Goals

- **Automated Trading Signals**: Full implementation of the thesis/signal generation system.
- **Advanced Charting**: Integrating candlestick and volume profiling tools.

### Long-Term Vision

- **Portfolio Tracking & Backtesting Engine**: Allowing users to backtest generated signals against historical market conditions.
- **Fully Automated Agents**: AI agents that can autonomously research a stock, summarize the findings, and recommend portfolio adjustments.

---

> **Note on Extended Research**:
> _More detailed strategies, notes, and research derived from our Notion workspace and NotebookLM sessions will be documented here as they are integrated into the core system._
