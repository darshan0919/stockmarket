# Stock Screener Documentation

> **Version**: 1.0.0  
> **Last Updated**: 2026-09-16  
> **Maintainer**: Stock Screener Team

## Overview

The Stock Market AI Ecosystem is a full-stack, platform-agnostic suite for advanced stock research, analysis, and automated insight generation. It provides real-time stock information, financial analysis, AI-driven indicators, and screening capabilities by securely wrapping NSE India, BSE India, Stockscans, and various LLM APIs.

The bulk of the repo's day-to-day value is the `skills/` directory (79+
equity-research Claude Agent Skills) and `jobs/Scheduled/` (scheduled
automation), which run via Claude Code/Cowork. The `screener-api` +
`screener-web` web app is a smaller, secondary piece of the ecosystem.

## Quick Links

| Document                                                                     | Description                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Bulk filing scan](./BULK_FILING_SCAN.md)                                    | List filings (results, concalls, PPTs, orders, SAST, ...) for hundreds of companies via a throwaway watchlist + `announcementType`; backoff, resumable; use instead of looping `documents(companyId)` (429s) |
| [Vision & Roadmap](./VISION_AND_ROADMAP.md)                                  | Project philosophy, goals, and roadmap                                                                                                                                                                       |
| [Architecture](./ARCHITECTURE.md)                                            | System design and component overview                                                                                                                                                                         |
| [Backtest Engine](./BACKTEST_ENGINE.md)                                      | Full-market NSE/BSE historical backtesting engine (`@stock/api/backtest`, `ohlcv-corpus`, `yarn backtest:*`)                                                                                                 |
| [Data Ecosystem v2](./DATA_ECOSYSTEM.md)                                     | Flat JSON collections in `data/` ↔ Drive `StockMarket/data/v2` — design, envelope, sync                                                                                                                      |
| [Data Rules](./DATA_RULES.md)                                                | MANDATORY checklist for any skill/job that persists data or adds a collection/type                                                                                                                           |
| [Skill Data Audit](./SKILL_DATA_AUDIT.md)                                    | Per-skill classification: what each skill needs, generates, and stores                                                                                                                                       |
| [API Reference](./API_REFERENCE.md)                                          | Complete REST API documentation (screener-api)                                                                                                                                                               |
| [Testing Guide](./TESTING.md)                                                | Testing strategies and conventions                                                                                                                                                                           |
| [Contributing](./CONTRIBUTING.md)                                            | Contribution guidelines                                                                                                                                                                                      |
| [Stockscans API Schemas](./stockscans-api-schemas.md)                        | Stockscans endpoint payload/response contracts                                                                                                                                                               |
| [NSE API Schemas](./nse-api-schemas.md)                                      | NSE announcements and historical deals contracts                                                                                                                                                             |
| [BSE API Schemas](./bse-api-schemas.md)                                      | BSE market-wide SAST and bulk/block deals contracts                                                                                                                                                          |
| [IndiaMTF API Schemas](./indiamtf-api-schemas.md)                            | indiamtf.com MTF disclosure aggregator contracts used by mtf-flush-daily                                                                                                                                     |
| [MTF API Schemas](./mtf-api-schemas.md)                                      | Official NSE/BSE daily MTF disclosure files and mtf.trading historical per-stock JSON contracts used by `mtf-analyzer`                                                                                       |
| [TandemTrader API Schemas](./tandemtrader-api-schemas.md)                    | app.tandemtrader.com (StockBee service, profile content listing, screener, courses) contracts captured via `/api-discovery`                                                                                  |
| [Blogspot API Schemas](./blogspot-api-schemas.md)                            | Public Blogger JSON Feed v1.0 contract used to fetch Pradeep Bonde's Stockbee blog archive (`yarn blogspot:fetch`)                                                                                           |
| [Anthropic API Schemas](./anthropic-api-schemas.md)                          | Anthropic Messages API contract used by jobs-runtime digests                                                                                                                                                 |
| [Google Drive API Schemas](./google-drive-api-schemas.md)                    | Google Drive API v3 sync contracts used by cloud-utils and jobs-runtime                                                                                                                                      |
| [QR history pack](./QUARTERLY_RESULT_HISTORY_PACK_PLAN.md)                   | Pre-result history packs that quarterly-result-analysis reads instead of rebuilding history                                                                                                                  |
| [Order Book Extraction](./ORDER_BOOK_EXTRACTION.md)                          | Order-book scraping/parsing pipeline                                                                                                                                                                         |
| [Order Metrics](./ORDER_METRICS.md)                                          | Book-to-bill, execution timing and unexecuted book on order cards                                                                                                                                            |
| [IPO Float-Unlock Watch](../skills/_shared/ipo-lockin-watch.md)              | Next IPO lock-in expiry (date, days away, size) on cards/reports for ≤24-month listings                                                                                                                      |
| [Model Cost Orchestration](./MODEL_COST_ORCHESTRATION.md)                    | Model selection and cost strategy across skills/jobs                                                                                                                                                         |
| [Knowledge Graph](./KNOWLEDGE_GRAPH.md)                                      | Zero-LLM Code + Workflow Knowledge Graph (`yarn kg:build`, `kg:query`, `kg:impact`, `kg:workflow`) for minimal-token navigation                                                                              |
| [Gemini & Chrome Prompts Cheat Sheet](./GEMINI_CHROME_PROMPTS_CHEATSHEET.md) | Reusable Chrome Skills (`/` / `+`), side-panel prompts, and Gemini Notebook workflows for Stockscans & equity research                                                                                       |
| [Tweet & External Learnings Ledger](./TWEET_LEARNINGS_LEDGER.md)             | Master ledger of tweet/book/article learnings, where each lesson is applied across rules/skills/jobs/code, and the propagation protocol for future lessons                                                   |
| [Brain Health Check](../scripts/brain-health-check.js)                       | Zero-LLM audit (`yarn brain:check [--json]`) flagging `>90d` stale docs, unlinked orphans, broken README links, deprecated model contradictions, and accidental secrets                                      |
| [Skills doc](./SKILLS.md)                                                    | How the `skills/` framework works                                                                                                                                                                            |
| [`screener-api/` README](../screener-api/README.md)                          | Express REST API for the web app (see also `stock-api/README.md`)                                                                                                                                            |
| [`stock-api/` README](../stock-api/README.md)                                | Shared external-API clients + skill CLI entry points                                                                                                                                                         |
| [`screener-web/` README](../screener-web/README.md)                          | Next.js 14 frontend for the web app                                                                                                                                                                          |
| [Dependency Tree Visualizer](../scripts/dependency-tree.js)                  | Visual multi-path dependency tree diagram generator for any variable or file                                                                                                                                 |

> **Note**: `docs/backend/` and `docs/frontend/` document the original
> `backend/`+`frontend/` app, which was deleted from the repo — those docs
> are marked historical/legacy at the top of each file. `docs/API_REFERENCE.md`
> and `docs/ARCHITECTURE.md` describe the current `screener-api`/`screener-web`.
> Several other docs aren't yet cross-linked from the Quick Links table above
> because their scope is narrower or they're partially superseded —
> `CONVERSATION_CAPTURE_PLAN.md`, and archived [`archive/COWORK_DRIVE_DATA.md`](./archive/COWORK_DRIVE_DATA.md) (retired 2026-07-08).

### API Schemas, Runbooks & Design Plans

| Document                                                                  | Description                                                                        |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [Calibration Runbook](./CALIBRATION_RUNBOOK.md)                           | How a `document-preprocessor` profile moves from off → trusted by daily skills     |
| [Learn & Automate Plan](./LEARN_AND_AUTOMATE_PLAN.md)                     | Architecture & milestone status for `skills/tooling/learn-and-automate/`           |
| [Local Model Extraction](./LOCAL_MODEL_EXTRACTION.md)                     | Tier 3 local-model PDF extraction benchmark runbook                                |
| [PDF / OCR Extraction Plan](./PDF_OCR_EXTRACTION_PLAN.md)                 | Fallback PDF/OCR extraction design behind XBRL                                     |
| [Preprocessing Pipeline Plan](./PREPROCESSING_PIPELINE_PLAN.md)           | Daily document pre-processing layer design                                         |
| [Reuse Architecture Plan](./REUSE_ARCHITECTURE_PLAN.md)                   | Extract-once, judge-many-times filing reuse plan                                   |
| [SOIC Signal Plan](./SOIC_SIGNAL_PLAN.md)                                 | Design plan for SOIC/Suresh/Shashank/ishmohit signal system                        |
| [SOIC Signal Taxonomy v1](./SOIC_SIGNAL_TAXONOMY_V1.md)                   | Draft signal taxonomy thresholds & citations                                       |
| [XBRL Integration Plan](./XBRL_INTEGRATION_PLAN.md)                       | NSE + BSE XBRL integration design (rev 2)                                          |
| [XBRL Validation Report](./XBRL_VALIDATION_REPORT.md)                     | Phase 5 XBRL validation results against PDF filings                                |
| [Learnyst API Schemas](./learnyst-api-schemas.md)                         | Payload/response schemas for `learnystTranscriptRefresh.js`                        |
| [NSE/BSE Historical Deals API](./nse-bse-historical-deals-api.md)         | Bulk/block deals + IPOPlatform anchor API notes for `anchorBulkDealTracker.js`     |
| [NSE Price/Volume/Deliverable API](./nse-price-volume-deliverable-api.md) | Historical price/volume/delivery API backing `priceSpikeSignals.js`                |
| [NSE `getSymbolData` Reference](./nse-symbol-data-api.md)                 | Delivery/price field reference for `NseClient.getSymbolData()`                     |
| [TradingView Scanner API Schemas](./tradingview-api-schemas.md)           | Unofficial public scanner schemas used by `TradingViewClient.js`                   |
| [YouTube API Schemas](./youtube-api-schemas.md)                           | Payload/response schemas for `youtubeTranscriptRefresh.js`                         |

## Project Structure

```
stockmarket/
├── package.json               # Yarn 3 workspaces root (yarn install, yarn dev)
├── yarn.lock                  # Pinned installs — commit to git
├── .yarnrc.yml                # Yarn settings (node_modules linker)
├── screener-api/               # Express.js REST API server — see screener-api/README.md
│   ├── src/core/               # Mongo config, shared api clients (NSE/BSE), middleware, utils
│   ├── src/features/           # per-feature routes/controllers/Mongoose models (stock, screener,
│   │                            # watchlist, market, orders, announcements, results, admin, twitter, research)
│   ├── scripts/                # Data fetching scripts (fetchData.js, etc.)
│   └── src/server.js           # Express entry point
├── screener-web/               # Next.js 14 React application — see screener-web/README.md
│   ├── pages/                  # Next.js pages
│   ├── src/core/                # shared components, API client (lib/api.js), hooks
│   └── src/features/            # dashboard, screener, results, stock feature components
├── stock-api/                  # shared external-API clients (Stockscans/NSE/BSE/etc.) + skill CLI entry points (bin/) — see stock-api/README.md
├── cloud-utils/                # Google Drive/Gmail integration shared across workspaces
├── packages/jobs-runtime/      # shared data/env/job-scheduling runtime for digests, trackers, skills
├── jobs/                       # scheduled-task definitions (delegate to packages/jobs-runtime)
├── tools/                      # local browser extensions (x-timeline-capture, api-discovery) & task dashboards
├── skills/                     # Claude Agent Skills (equity-research, tooling, development) — see skills/README.md
├── data/                       # flat JSON collections ("Data Ecosystem v2") — gitignored, see DATA_ECOSYSTEM.md
├── docs/                       # Documentation
└── jira/                       # Feature specifications
```

## Tech Stack

### screener-api

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM — backs the web app's own screener/watchlist/stock-cache features specifically, not the skills/jobs data below
- **External APIs**: NSE India, BSE India, Stockscans

### screener-web

- **Framework**: Next.js 14
- **UI Library**: React 18
- **Styling**: Tailwind CSS
- **Charts**: Recharts
- **HTTP Client**: Axios

### Skills & jobs (Data Ecosystem v2)

- Flat JSON collections in `data/`, written only via
  `packages/jobs-runtime/lib/db.js`, mirrored to Google Drive. See
  [DATA_ECOSYSTEM.md](./DATA_ECOSYSTEM.md) and [DATA_RULES.md](./DATA_RULES.md).
  This is a separate data layer from the MongoDB one above — the two coexist
  for different purposes.
- **Every scheduled job must end with an email to the owner's Gmail — including on failure.** Jobs with a
  purpose-built digest (e.g. `deals-digest`, `weekly-gainers-digest`) send it themselves on success; on any script/pipeline failure, `packages/jobs-runtime/lib/jobFailureTracker.js` (`runMainWithFailureReport` / `notifyAndRecordFailure`) and `yarn job-report-email --job <name> --status failed` send an error email and persist a `type: 'job_failure'` event in `events-YYYY.json`. The weekly `weekly-job-failure-audit` job (`yarn audit-job-failures`) aggregates failures, API outages, delivery issues, stale cursors, and coverage gaps into apply-ready proposals.
  Signal-ledger jobs email only when a signal changes (`signal-ledger-digest`), or on failure.

## Getting Started

### Prerequisites

- Node.js >= 18.x (enable Corepack: `corepack enable`)
- MongoDB >= 6.0 (for the `screener-api`/`screener-web` web app)
- Yarn 3 (version pinned via `packageManager` in root `package.json`)

### Quick Start

```bash
# Clone repository
git clone <repository-url>
cd stockmarket

corepack enable
yarn install

# Root .env: Mongo URL, PORT, API keys — see .env.example
# screener-web: API URL (create if missing)
echo "NEXT_PUBLIC_API_URL=http://localhost:5001/api" > screener-web/.env.local

# Run both apps in development (from repo root)
yarn dev
```

**Workspaces**: `screener-api`, `screener-web`, `stock-api`, `jobs`,
`cloud-utils`, and `packages/jobs-runtime` (see root `package.json`).
Dependencies resolve from the root `yarn.lock`.

### Environment Variables

Single root `.env` (see `.env.example` for the full list):

```env
PORT=5001
MONGO_URL=mongodb://localhost:27017/stockmarket
NODE_ENV=development
ALPHA_VANTAGE_API_KEY=<your-alphavantage-key>
FMP_API_KEY=<your-fmp-key>
```

**screener-web** (`screener-web/.env.local`):

```env
NEXT_PUBLIC_API_URL=http://localhost:5001/api
```

## Core Features

### 1. Stock Search & Details

- Real-time stock search via NSE India autocomplete API
- Comprehensive stock details including price, fundamentals, and technicals
- See: `screener-api/src/features/stock/stockController.js` → `searchStocks()`, `getStockDetails()`

### 2. Financial Results

- Quarterly and yearly financial results from XBRL data
- YoY and QoQ growth calculations
- Balance sheet and P&L analysis
- See: `screener-api/scripts/balanceSheetDataFetcher.js`

### 3. Stock Screener

- Filter stocks by market cap, P/E, P/B, ROE, ROCE
- Sort and paginate results
- See: `screener-api/src/features/screener/screenerController.js` → `runScreener()`

### 4. Technical Analysis

- SMA, EMA, RSI, MACD calculations
- Price chart with historical data
- See: `screener-api/src/core/utils/technicalIndicators.js`

### 5. Watchlist Management

- Add/remove stocks from watchlist
- Track multiple stocks
- See: `screener-api/src/features/watchlist/watchlistController.js`

### 6. Equity Research & AI Analysis

- Concall transcript analysis, forensic accounting, DRHP analysis, quarterly
  result analysis, and the rest of the deep research workflow now live in
  `skills/` (79+ skills) rather than in `screener-api`. See `skills/README.md`.
- Within `screener-api`, orderbook parsing and result-transcript endpoints
  still exist as thinner API-level features — see `docs/API_REFERENCE.md`.

## API Endpoints Quick Reference

| Endpoint                         | Method          | Description                  |
| -------------------------------- | --------------- | ---------------------------- |
| `/api/stocks/search`             | GET             | Search stocks by symbol/name |
| `/api/stocks/:symbol`            | GET             | Get stock details            |
| `/api/stocks/:symbol/quarterly`  | GET             | Get quarterly results        |
| `/api/stocks/:symbol/technicals` | GET             | Get technical indicators     |
| `/api/screener/run`              | POST            | Run stock screener           |
| `/api/watchlist`                 | GET/POST/DELETE | Manage watchlist             |
| `/api/market/indices`            | GET             | Get market indices           |
| `/api/upcoming-results`          | GET             | Get upcoming result dates    |

See [API_REFERENCE.md](./API_REFERENCE.md) for the full reference.

## Code Navigation

For AI agents and developers, key entry points:

### screener-api

- **Server Entry**: `screener-api/src/server.js`
- **Route Definitions**: `screener-api/src/features/*/*Routes.js`
- **Business Logic**: `screener-api/src/features/*/*Controller.js`
- **Data Models**: Mongoose models colocated per feature, e.g. `screener-api/src/features/stock/Stock.js`
- **External APIs**: `screener-api/src/core/api/*.js`
- **Utilities**: `screener-api/src/core/utils/*.js`

### screener-web

- **App Entry**: `screener-web/pages/_app.js`
- **API Client**: `screener-web/src/core/lib/api.js`
- **Custom Hooks**: `screener-web/src/core/lib/hooks/*.js`
- **Stock Components**: `screener-web/src/features/stock/components/*.js`
- **Common Components**: `screener-web/src/core/components/common/*.js`

## Related Documentation

- [NSE API Summary](../jira/implementation-notes/NSE-API-SUMMARY.md) - NSE India API details
- [XBRL Parsing Guide](../jira/implementation-notes/XBRL-PARSING-IMPLEMENTATION-GUIDE.md) - Financial data parsing
- [Orderbook Feature](../jira/features/orders/orderbook-feature-implementation.md) - Orderbook implementation
