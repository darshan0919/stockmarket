# Workflow Dependencies Registry

This registry lists all available **Skills**, **Classes**, **APIs/Clients**, and **Utility Functions** within the stockmarket monorepo.
Use this document to check if a specific functionality, client, or skill already exists before implementing a new one or to find components to tweak.

Regenerate with `yarn registries:generate` (or `node scripts/build/generate-registries.js`) after adding/moving/removing a skill or a stock-api/src module.

---

## 1. Skills

Available high-level agentic skills defined in the project:

| Skill Name                                                                                                                                         | Entry Point                                                               | Aliases / Keywords                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [stock-api/bin/result-timing-analyzer.js](stock-api/bin/result-timing-analyzer.js)                                                                 | `stock-api/bin/result-timing-analyzer.js`                                 | result timing, earnings timing, when does company declare results, at what time results are declared, board meeting outcome time, result declaration time, result timing stats, result timing analyzer                                                                                                            |
| [skills/equity-research/announcement-taxonomy/scripts/taxonomy_review.js](skills/equity-research/announcement-taxonomy/scripts/taxonomy_review.js) | `skills/equity-research/announcement-taxonomy/scripts/taxonomy_review.js` | announcement taxonomy, classify this filing, significance of this announcement, is this filing a big deal, EPS accretion filing, J-curve filing, re-rating filing, taxonomy accuracy, taxonomy mismatch, improve announcement rules, strength of announcement                                                     |
| [stock-api/bin/stock-documents-fetcher.js](stock-api/bin/stock-documents-fetcher.js)                                                               | `stock-api/bin/stock-documents-fetcher.js`                                | fetch documents, fetch transcripts, fetch annual reports, download filings, get concall, pull documents, stockscans fetch, fetch ppt, get investor presentation                                                                                                                                                   |
| [stock-api/bin/concall-analysis.js](stock-api/bin/concall-analysis.js)                                                                             | `stock-api/bin/concall-analysis.js`                                       | concall, earnings call analysis, transcript analysis, concall deep dive, quarterly call, concall brief, multi quarter concall, peer concall                                                                                                                                                                       |
| [stock-api/bin/forensic-accounting.js](stock-api/bin/forensic-accounting.js)                                                                       | `stock-api/bin/forensic-accounting.js`                                    | forensic, forensic check, fraud check, accounting quality, is this company cooking books, piotroski, dupont, red flags accounting, forensic analysis                                                                                                                                                              |
| [stock-api/bin/equity-research-deepdive.js](stock-api/bin/equity-research-deepdive.js)                                                             | `stock-api/bin/equity-research-deepdive.js`                               | deep dive, equity deep dive, research report, investment memo, fundamental analysis, full analysis, should I invest, analyze company, tell me everything about                                                                                                                                                    |
| [stock-api/bin/growth-triggers-1pager.js](stock-api/bin/growth-triggers-1pager.js)                                                                 | `stock-api/bin/growth-triggers-1pager.js`                                 | growth triggers, 1 pager, one pager, catalyst note, re-rating triggers, conviction note, why will stock rerate, growth catalyst                                                                                                                                                                                   |
| [stock-api/bin/management-credibility-tracker.js](stock-api/bin/management-credibility-tracker.js)                                                 | `stock-api/bin/management-credibility-tracker.js`                         | management credibility, walk the talk, management track record, guidance tracker, is management delivering, overpromising, credibility score, management quality                                                                                                                                                  |
| [stock-api/bin/peer-comparison.js](stock-api/bin/peer-comparison.js)                                                                               | `stock-api/bin/peer-comparison.js`                                        | peer comparison, compare companies, side by side, which to buy, peer report, compare stocks, relative valuation                                                                                                                                                                                                   |
| [stock-api/bin/market-share-analysis.js](stock-api/bin/market-share-analysis.js)                                                                   | `stock-api/bin/market-share-analysis.js`                                  | market share, competitive landscape, industry concentration, who dominates, cr3 cr5 hhi, organised unorganised, top players, market structure                                                                                                                                                                     |
| [stock-api/bin/sector-research-deepdive.js](stock-api/bin/sector-research-deepdive.js)                                                             | `stock-api/bin/sector-research-deepdive.js`                               | sector report, sector deep dive, industry analysis, thematic note, sector primer, industry deep dive, competitive dynamics                                                                                                                                                                                        |
| [stock-api/bin/drhp-ipo-analysis.js](stock-api/bin/drhp-ipo-analysis.js)                                                                           | `stock-api/bin/drhp-ipo-analysis.js`                                      | drhp, ipo analysis, rhp analysis, should I subscribe ipo, analyse drhp, ipo fairly priced, prospectus analysis                                                                                                                                                                                                    |
| [stock-api/bin/quarterly-result-analysis.js](stock-api/bin/quarterly-result-analysis.js)                                                           | `stock-api/bin/quarterly-result-analysis.js`                              | quarterly results, result analysis, what changed this quarter, quarterly snapshot, post result note, q result, results analysis, income statement quality, balance sheet quality, cash flow quality, statement quality                                                                                            |
| [stock-api/bin/consecutive-filings-diff.js](stock-api/bin/consecutive-filings-diff.js)                                                             | `stock-api/bin/consecutive-filings-diff.js`                               | diff decks, compare presentations, q vs q presentation, consecutive filings, qoq diff, update thesis latest concall, reprice after results                                                                                                                                                                        |
| [stock-api/bin/pre-pead-scanner.js](stock-api/bin/pre-pead-scanner.js)                                                                             | `stock-api/bin/pre-pead-scanner.js`                                       | pre pead, pre results scanner, rank companies before earnings, estimate next quarter, guidance ranking, pre-PEAD, results season scanner                                                                                                                                                                          |
| [stock-api/bin/watchlist-catalyst-scanner.js](stock-api/bin/watchlist-catalyst-scanner.js)                                                         | `stock-api/bin/watchlist-catalyst-scanner.js`                             | catalyst scanner, scan watchlist, any catalysts today, catalyst alerts, what's moving watchlist, daily catalyst scan, check announcements                                                                                                                                                                         |
| N/A                                                                                                                                                | `N/A`                                                                     | fundamental shift, what changed this week, recent news, scan announcements, what's new with, recent filings, red flags recent, pulse check stock                                                                                                                                                                  |
| [stock-api/bin/equity-research-extraction.js](stock-api/bin/equity-research-extraction.js)                                                         | `stock-api/bin/equity-research-extraction.js`                             | equity extraction, research extraction, extract from annual report, project a extraction, ar extracts, concall extraction, document extraction                                                                                                                                                                    |
| N/A                                                                                                                                                | `N/A`                                                                     | equity dashboard, research dashboard, project b dashboard, 15 tab dashboard, institutional dashboard, generate dashboard                                                                                                                                                                                          |
| N/A                                                                                                                                                | `N/A`                                                                     | equity master, full equity research, complete analysis, research ticker, institutional dashboard, 16 tab dashboard, master dashboard, full workup                                                                                                                                                                 |
| [stock-api/bin/tweet-investor-playbook.js](stock-api/bin/tweet-investor-playbook.js)                                                               | `stock-api/bin/tweet-investor-playbook.js`                                | tweet playbook, investor tweets, analyse tweets, investment style from tweets, tweet corpus, distil investor thinking, track record tweets                                                                                                                                                                        |
| [stock-api/bin/announcement-keyword-explorer.js](stock-api/bin/announcement-keyword-explorer.js)                                                   | `stock-api/bin/announcement-keyword-explorer.js`                          | announcement keywords, keyword explorer, find announcement keywords, scan keywords, announcement search keywords, expand keyword search                                                                                                                                                                           |
| N/A                                                                                                                                                | `N/A`                                                                     | stock report, equity report, research note, buy sell recommendation, price target, stock analysis, should I buy, investment view                                                                                                                                                                                  |
| N/A                                                                                                                                                | `N/A`                                                                     | watchlist sync, sync watchlist, near highs sync, nightly sync, watchlist update                                                                                                                                                                                                                                   |
| N/A                                                                                                                                                | `N/A`                                                                     | insight validation, validate insights, morning insights check, delivery backed price action, insight ledger                                                                                                                                                                                                       |
| N/A                                                                                                                                                | `N/A`                                                                     | gainers signal, top gainers, daily gainers, gainer classification, conviction signals, 8am gainers run                                                                                                                                                                                                            |
| [packages/jobs-runtime/scripts/orderbook/getCompanyOrderBook.js](packages/jobs-runtime/scripts/orderbook/getCompanyOrderBook.js)                   | `packages/jobs-runtime/scripts/orderbook/getCompanyOrderBook.js`          | order book, orderbook, unexecuted order book, outstanding order book, order backlog, current order book, order wins since concall, new order announcements, execution timeline of orders, book to bill, order inflow, L1 orders                                                                                   |
| N/A                                                                                                                                                | `N/A`                                                                     | watchlist insights, daily insights, watchlist digest, corporate announcement digest                                                                                                                                                                                                                               |
| N/A                                                                                                                                                | `N/A`                                                                     | cowork task, create task, schedule task, cowork architect, task prompt, automate in cowork, recurring task                                                                                                                                                                                                        |
| N/A                                                                                                                                                | `N/A`                                                                     | skill manager, create skill, modify skill, delete skill, skill creator, manage skills                                                                                                                                                                                                                             |
| [skills/tooling/grill-skill/scripts/inspect-skill.js](skills/tooling/grill-skill/scripts/inspect-skill.js)                                         | `skills/tooling/grill-skill/scripts/inspect-skill.js`                     | grill skill, grill-skill, review skill, audit skill, optimize skill, improve skill, skill review, grill a skill                                                                                                                                                                                                   |
| [stock-api/bin/render-pdf.js](stock-api/bin/render-pdf.js)                                                                                         | `stock-api/bin/render-pdf.js`                                             | render pdf, html to pdf                                                                                                                                                                                                                                                                                           |
| N/A                                                                                                                                                | `N/A`                                                                     | investment thesis, thesis engine, update thesis, buy hold sell signal, thesis review, recompute signal, should i still hold, living thesis, evolving thesis                                                                                                                                                       |
| N/A                                                                                                                                                | `N/A`                                                                     | financial model, 3 year forecast, forecast model, bear base bull, irr from here, project the pnl, valuation model, earnings model                                                                                                                                                                                 |
| N/A                                                                                                                                                | `N/A`                                                                     | value chain, where does margin sit, chokepoint analysis, value migration, map the chain, bottleneck owner                                                                                                                                                                                                         |
| N/A                                                                                                                                                | `N/A`                                                                     | annual report analysis, analyse this ar, ar analysis, md letter summary, governance check, remuneration check, kmp resignations                                                                                                                                                                                   |
| N/A                                                                                                                                                | `N/A`                                                                     | stage 2, weinstein stage, soic lti, 30 wema, breakout analysis, why now catalyst, technical stage, entry stop loss, institutional accumulation                                                                                                                                                                    |
| [skills/equity-research/special-situations/scripts/fetch_ss_context.js](skills/equity-research/special-situations/scripts/fetch_ss_context.js)     | `skills/equity-research/special-situations/scripts/fetch_ss_context.js`   | special situations, event driven investing, demerger, spin off, reverse merger, delisting, rights issue, management change, promoter change, open offer analysis, takeover special situation, sast open offer, promoter buyout, nclt turnaround                                                                   |
| N/A                                                                                                                                                | `N/A`                                                                     | dead code, dead code scanner, find unused files, find unused exports, find dead code, clean up unused code                                                                                                                                                                                                        |
| N/A                                                                                                                                                | `N/A`                                                                     | announcement insights, read this filing, analyse this announcement, demerger insight, merger insight, management change insight, high conviction announcement, SOTP analysis, spin-off analysis                                                                                                                   |
| [scripts/skills/monthly-sales-tracker/run.js](scripts/skills/monthly-sales-tracker/run.js)                                                         | `scripts/skills/monthly-sales-tracker/run.js`                             | monthly sales tracker, TMPV sales trend, predict monthly revenue, auto OEM monthly sales, PV domestic exports EV units, monthly unit sales prediction                                                                                                                                                             |
| [packages/jobs-runtime/lib/tweetSignalsClassifier.js](packages/jobs-runtime/lib/tweetSignalsClassifier.js)                                         | `packages/jobs-runtime/lib/tweetSignalsClassifier.js`                     | tweet signals, twitter signals, X list conviction briefing, daily tweet briefing, market twitter digest                                                                                                                                                                                                           |
| N/A                                                                                                                                                | `N/A`                                                                     | find a skill, is there a skill that can, discover skills, install a skill                                                                                                                                                                                                                                         |
| [scripts/metrics/analyze_token_usage.py](scripts/metrics/analyze_token_usage.py)                                                                   | `scripts/metrics/analyze_token_usage.py`                                  | token usage analysis, weekly token usage, cost reduction recommendations, model selection FinOps                                                                                                                                                                                                                  |
| N/A                                                                                                                                                | `N/A`                                                                     | ipo subscription digest, rank ipos by subscription, ipo subscription ranker, which ipos listing tomorrow, ipo subscription quality                                                                                                                                                                                |
| N/A                                                                                                                                                | `N/A`                                                                     | post close insights, post-close scan, after hours announcement scan, nightly announcement digest                                                                                                                                                                                                                  |
| [skills/equity-research/ask-soic/scripts/search_soic.py](skills/equity-research/ask-soic/scripts/search_soic.py)                                   | `skills/equity-research/ask-soic/scripts/search_soic.py`                  | ask soic, what does soic say about, how does soic think about, did soic teach, soic lesson on, find the lesson where soic explains, soic framework for, what does soic teach about                                                                                                                                |
| [skills/equity-research/ask-anil-lamba/scripts/search_anil_lamba.py](skills/equity-research/ask-anil-lamba/scripts/search_anil_lamba.py)           | `skills/equity-research/ask-anil-lamba/scripts/search_anil_lamba.py`      | ask anil lamba, what does anil lamba say about, how does anil lamba explain, romancing the balance sheet, anil lamba on working capital, anil lamba on marginal costing, anil lamba contribution margin, anil lamba leverage, profit can destroy business, why more profit equals less cash                       |
| [skills/equity-research/ask-stockscans/scripts/search_stockscans.py](skills/equity-research/ask-stockscans/scripts/search_stockscans.py)           | `skills/equity-research/ask-stockscans/scripts/search_stockscans.py`      | ask stockscans, how to use stockscans, stockscans tutorial, stockscans research ai, stockscans concall scans, stockscans interview scans, stockscans order book scans, stockscans ipo scans, stockscans custom index                                                                                              |
| [skills/equity-research/ask-expert/scripts/search_expert.py](skills/equity-research/ask-expert/scripts/search_expert.py)                           | `skills/equity-research/ask-expert/scripts/search_expert.py`              | ask expert, what do experts say about, ask financial experts, compare soic and anil lamba, anil lamba vs soic, expert opinion on, corporate finance vs equity investing, ask kushal lodha, what does kushal lodha say about, konversation with kushal                                                             |
| N/A                                                                                                                                                | `N/A`                                                                     | volume rocketing, volume surge signal, volume rocket scan, 8am volume rocketing run, volume breakout signal, volume surge gainers                                                                                                                                                                                 |
| N/A                                                                                                                                                | `N/A`                                                                     | fetch quarterly result documents, quarterly result extractor, pull result and transcript, extract result data                                                                                                                                                                                                     |
| [packages/jobs-runtime/monthlyUpdates/cli.js](packages/jobs-runtime/monthlyUpdates/cli.js)                                                         | `packages/jobs-runtime/monthlyUpdates/cli.js`                             | monthly updates, monthly sales numbers, monthly business update, auto sales for the month, monthly volume tracker, who reported monthly numbers, monthly sales tracker, refresh the monthly updates page, monthly volumes trend, compare monthly sales, 1st of month sales numbers, auto volumes, tractor volumes |
| [skills/equity-research/pead-predictor/scripts/gather_inputs.js](skills/equity-research/pead-predictor/scripts/gather_inputs.js)                   | `skills/equity-research/pead-predictor/scripts/gather_inputs.js`          | pead predictor, predict pead, growth predictor, predict next quarter, predict upcoming quarter, pre-earnings price action, estimate next quarter revenue and pat, forecast eps, what will the company report, do the maths before results, qoq yoy fyofy estimate, quarter forecast, score growth predictions     |
| [packages/jobs-runtime/scripts/apiDiscovery.js](packages/jobs-runtime/scripts/apiDiscovery.js)                                                     | `packages/jobs-runtime/scripts/apiDiscovery.js`                           | api discovery, reverse engineer api, reverse engineer website, capture api calls, document api schemas, chrome devtools capture                                                                                                                                                                                   |
| [packages/jobs-runtime/scripts/taEntryAnalyzer.js](packages/jobs-runtime/scripts/taEntryAnalyzer.js)                                               | `packages/jobs-runtime/scripts/taEntryAnalyzer.js`                        | ta entry, technical analysis entry, entry check, entry tactics, should i enter, breakout entry check, pullback entry check, episodic pivot entry                                                                                                                                                                  |

---

## 2. Classes (Clients & Helpers)

Instantiable classes for DI or custom configurations:

### event

- **Source File**: [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)
- **Key Methods**:

### event

- **Source File**: [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)
- **Key Methods**:

### names

- **Source File**: [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)
- **Key Methods**:

### PerplexityAuth

- **Source File**: [stock-api/src/auth/perplexityAuth.js](stock-api/src/auth/perplexityAuth.js)
- **Key Methods**:
  - `_envFile()`
  - `_resolve()`
  - `cookieHeader()`
  - `accountId()`
  - `headers()`
  - `isFullyConfigured()`

### ScreenerAuth

- **Source File**: [stock-api/src/auth/screenerAuth.js](stock-api/src/auth/screenerAuth.js)
- **Key Methods**:
  - `_envFile()`
  - `_resolve()`
  - `cookieHeader()`
  - `headers()`
  - `isConfigured()`

### StockscansAuth

- **Source File**: [stock-api/src/auth/stockscansAuth.js](stock-api/src/auth/stockscansAuth.js)
- **Key Methods**:
  - `_readFromEnvFile()`
  - `_warnLegacy()`
  - `getToken()`
  - `headers()`

### BseClient

- **Source File**: [stock-api/src/clients/BseClient.js](stock-api/src/clients/BseClient.js)
- **Key Methods**:
  - `getScripCode()`
  - `smartSearch()`
  - `getSecurityPosition()`
  - `getQuoteHeader()`
  - `getBulkBlockDeals()`
  - `getResultXbrlRows()`
  - `getXbrlFilings()`
  - `fetchXbrlFile()`
  - `getInsiderFilings()`
  - `getCorporateActions()`
  - `getBoardMeetings()`
  - `getSastAnnouncements()`
  - `getEquityBhavcopy()`

### GmailAlertFetcher

- **Source File**: [stock-api/src/clients/GmailAlertFetcher.js](stock-api/src/clients/GmailAlertFetcher.js)
- **Key Methods**:
  - `fetchAlerts()`

### IndiaMtfClient

- **Source File**: [stock-api/src/clients/IndiaMtfClient.js](stock-api/src/clients/IndiaMtfClient.js)
- **Key Methods**:
  - `setJobName()`
  - `latest()`
  - `latestDate()`
  - `scripwiseDaily()`
  - `stockHistory()`

### NseClient

- **Source File**: [stock-api/src/clients/NseClient.js](stock-api/src/clients/NseClient.js)
- **Key Methods**:
  - `_quoteReferer()`
  - `getQuote()`
  - `getSymbolData()`
  - `getPriceVolumeDeliverable()`
  - `getDeliveryBhavcopy()`
  - `getLargeDeals()`
  - `getHistoricalBulkDeals()`
  - `getHistoricalBlockDeals()`
  - `getCorporateAnnouncements()`
  - `getSastReg29()`
  - `getInsiderFilings()`
  - `getIntegratedFilings()`
  - `getFinancialResults()`
  - `getShareholdingFilings()`
  - `getVotingResultFilings()`
  - `getXbrlAnnouncements()`
  - `getBrsrFilings()`
  - `fetchArchiveXml()`
  - `getLiveVariations()`
  - `getFiiDiiActivity()`
  - `getCorporateActions()`
  - `getBoardMeetings()`
  - `getHistoricalOhlcv()`
  - `searchSymbols()`
  - `lookupSymbol()`
  - `getMarketMood()`
  - `getIndexValuation()`
  - `getStockVsIndex()`
  - `getLiveStockQuote()`
  - `getTopMovers()`
  - `getEquityBhavcopy()`
  - `getTopByVolume()`

### PerplexityClient

- **Source File**: [stock-api/src/clients/PerplexityClient.js](stock-api/src/clients/PerplexityClient.js)
- **Key Methods**:
  - `setJobName()`
  - `earningsEvents()`
  - `transcript()`

### ScreenerClient

- **Source File**: [stock-api/src/clients/ScreenerClient.js](stock-api/src/clients/ScreenerClient.js)
- **Key Methods**:
  - `setJobName()`
  - `_slug()`
  - `companyPage()`
  - `companyPageWithFallback()`
  - `validateAuth()`

### StockscansClient

- **Source File**: [stock-api/src/clients/StockscansClient.js](stock-api/src/clients/StockscansClient.js)
- **Key Methods**:
  - `setJobName()`
  - `_headers()`
  - `runScan()`
  - `getScanMetadata()`
  - `announcementStatistics()`
  - `companyAnnouncements()`
  - `announcements()`
  - `scanMetadata()`
  - `watchlistsList()`
  - `savedAnnouncementScans()`
  - `saveAnnouncementScan()`
  - `reorderAnnouncementScans()`
  - `deleteAnnouncementScan()`
  - `searchAnnouncements()`
  - `searchCompany()`
  - `cardDetails()`
  - `prices()`
  - `ohlcv()`
  - `documents()`
  - `resultsDocumentsMap()`
  - `growthCatalysts()`
  - `businessOverview()`
  - `shareholding()`
  - `concallNotes()`
  - `concallNotesUrl()`
  - `latestTranscript()`
  - `concallScan()`
  - `watchlistTable()`
  - `replaceWatchlist()`
  - `createWatchlist()`
  - `deleteWatchlist()`
  - `updateWatchlist()`
  - `savedScanPageHtml()`
  - `companyPageHtml()`
  - `savedScans()`
  - `s3PdfUrl()`
  - `fetchPdf()`
  - `validateAuth()`
  - `resultsScan()`

### TradingViewClient

- **Source File**: [stock-api/src/clients/TradingViewClient.js](stock-api/src/clients/TradingViewClient.js)
- **Key Methods**:
  - `setJobName()`
  - `getQuotes()`
  - `getPerformance()`
  - `scanUS()`
  - `getBenchmarkReturns()`
  - `getMacroSnapshot()`

### HttpClient

- **Source File**: [stock-api/src/http/HttpClient.js](stock-api/src/http/HttpClient.js)
- **Key Methods**:
  - `_withRetry()`
  - `_headers()`
  - `_track()`
  - `get()`
  - `post()`
  - `put()`
  - `delete()`

### NseMcpSession

- **Source File**: [stock-api/src/http/nseMcpSession.js](stock-api/src/http/nseMcpSession.js)
- **Key Methods**:
  - `_withBackoff()`
  - `_baseHeaders()`
  - `initialize()`
  - `clearSession()`
  - `callTool()`

### NseSession

- **Source File**: [stock-api/src/http/nseSession.js](stock-api/src/http/nseSession.js)
- **Key Methods**:
  - `_withBackoff()`
  - `clearCache()`
  - `_mergeSetCookie()`
  - `warmup()`
  - `getCookies()`
  - `headers()`
  - `get()`

### HostRateLimiter

- **Source File**: [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)
- **Key Methods**:
  - `waitTurn()`
  - `noteRateLimit()`
  - `reset()`

### SimpleTemplate

- **Source File**: [stock-api/src/utils/docGenerator.js](stock-api/src/utils/docGenerator.js)
- **Key Methods**:
  - `applyFilter()`
  - `resolveValue()`
  - `render()`
  - `loadMarketplace()`
  - `extractFrontmatter()`
  - `buildContext()`
  - `renderTemplate()`
  - `generateAll()`

### DocGenerator

- **Source File**: [stock-api/src/utils/docGenerator.js](stock-api/src/utils/docGenerator.js)
- **Key Methods**:
  - `applyFilter()`
  - `resolveValue()`
  - `render()`
  - `loadMarketplace()`
  - `extractFrontmatter()`
  - `buildContext()`
  - `renderTemplate()`
  - `generateAll()`

### names

- **Source File**: [stock-api/src/utils/pdfRenderer.js](stock-api/src/utils/pdfRenderer.js)
- **Key Methods**:

---

## 3. APIs and Clients

Core singletons and client functions for interacting with external platforms:

| API / Client Name           | Source File                                                                                  | Description                          |
| --------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------ |
| `parseBseSmartSearchHtml`   | [stock-api/src/clients/BseClient.js](stock-api/src/clients/BseClient.js)                     | Exported from BseClient.js           |
| `parseStockscansAlertEmail` | [stock-api/src/clients/GmailAlertFetcher.js](stock-api/src/clients/GmailAlertFetcher.js)     | Exported from GmailAlertFetcher.js   |
| `decodeQuotedPrintable`     | [stock-api/src/clients/GmailAlertFetcher.js](stock-api/src/clients/GmailAlertFetcher.js)     | Exported from GmailAlertFetcher.js   |
| `formatImapDate`            | [stock-api/src/clients/GmailAlertFetcher.js](stock-api/src/clients/GmailAlertFetcher.js)     | Exported from GmailAlertFetcher.js   |
| `parseScripwiseCsv`         | [stock-api/src/clients/IndiaMtfClient.js](stock-api/src/clients/IndiaMtfClient.js)           | Exported from IndiaMtfClient.js      |
| `parseLatestDate`           | [stock-api/src/clients/IndiaMtfClient.js](stock-api/src/clients/IndiaMtfClient.js)           | Exported from IndiaMtfClient.js      |
| `parseHumanDate`            | [stock-api/src/clients/IndiaMtfClient.js](stock-api/src/clients/IndiaMtfClient.js)           | Exported from IndiaMtfClient.js      |
| `parseFiiDii`               | [stock-api/src/clients/NseClient.js](stock-api/src/clients/NseClient.js)                     | Exported from NseClient.js           |
| `toPerplexityTicker`        | [stock-api/src/clients/PerplexityClient.js](stock-api/src/clients/PerplexityClient.js)       | Exported from PerplexityClient.js    |
| `paragraphsToText`          | [stock-api/src/clients/PerplexityClient.js](stock-api/src/clients/PerplexityClient.js)       | Exported from PerplexityClient.js    |
| `extractTelegramText`       | [stock-api/src/clients/TelegramAlertParser.js](stock-api/src/clients/TelegramAlertParser.js) | Exported from TelegramAlertParser.js |
| `parseTelegramMessages`     | [stock-api/src/clients/TelegramAlertParser.js](stock-api/src/clients/TelegramAlertParser.js) | Exported from TelegramAlertParser.js |
| `parseTelegramHtmlExport`   | [stock-api/src/clients/TelegramAlertParser.js](stock-api/src/clients/TelegramAlertParser.js) | Exported from TelegramAlertParser.js |
| `parseTelegramExportFile`   | [stock-api/src/clients/TelegramAlertParser.js](stock-api/src/clients/TelegramAlertParser.js) | Exported from TelegramAlertParser.js |
| `parseScannerResponse`      | [stock-api/src/clients/TradingViewClient.js](stock-api/src/clients/TradingViewClient.js)     | Exported from TradingViewClient.js   |
| `parsePerformanceResponse`  | [stock-api/src/clients/TradingViewClient.js](stock-api/src/clients/TradingViewClient.js)     | Exported from TradingViewClient.js   |
| `parseUsScanResponse`       | [stock-api/src/clients/TradingViewClient.js](stock-api/src/clients/TradingViewClient.js)     | Exported from TradingViewClient.js   |
| `apiLabelFor`               | [stock-api/src/http/HttpClient.js](stock-api/src/http/HttpClient.js)                         | Exported from HttpClient.js          |
| `bseGetXbrlFile`            | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `bseRateLimiter`            | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `bseFetchWithBackoff`       | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `buildBseUrl`               | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `bseGetText`                | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `bseGetJson`                | [stock-api/src/http/bseHttp.js](stock-api/src/http/bseHttp.js)                               | Exported from bseHttp.js             |
| `defaultSleep`              | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `hostFor`                   | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `parseRetryAfterMs`         | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `getErrorStatus`            | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `getErrorHeaders`           | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `isRetryableHttpError`      | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `computeBackoffDelayMs`     | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |
| `executeWithBackoff`        | [stock-api/src/http/retryPolicy.js](stock-api/src/http/retryPolicy.js)                       | Exported from retryPolicy.js         |

---

## 4. Utilities

Helper functions and utilities for common processes (data parsing, PDF generation, formatting, etc.):

| Utility Name                                   | Source File                                                                                                                | Description                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `runAlertLatencyBenchmark`                     | [stock-api/src/analyzers/alertLatencyBenchmark.js](stock-api/src/analyzers/alertLatencyBenchmark.js)                       | Exported from alertLatencyBenchmark.js        |
| `computeMetricStats`                           | [stock-api/src/analyzers/alertLatencyBenchmark.js](stock-api/src/analyzers/alertLatencyBenchmark.js)                       | Exported from alertLatencyBenchmark.js        |
| `calculatePercentile`                          | [stock-api/src/analyzers/alertLatencyBenchmark.js](stock-api/src/analyzers/alertLatencyBenchmark.js)                       | Exported from alertLatencyBenchmark.js        |
| `formatDmy`                                    | [stock-api/src/analyzers/alertLatencyBenchmark.js](stock-api/src/analyzers/alertLatencyBenchmark.js)                       | Exported from alertLatencyBenchmark.js        |
| `formatYmdNoDash`                              | [stock-api/src/analyzers/alertLatencyBenchmark.js](stock-api/src/analyzers/alertLatencyBenchmark.js)                       | Exported from alertLatencyBenchmark.js        |
| `parseIstTimestamp`                            | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `formatIst`                                    | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `normalizeAnnouncementText`                    | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `calculateTextSimilarity`                      | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `matchAnnouncementRow`                         | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `runAnnouncementLatencyBenchmark`              | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `renderBenchmarkMarkdown`                      | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `generateStockscansFeedbackText`               | [stock-api/src/analyzers/announcementLatencyBenchmark.js](stock-api/src/analyzers/announcementLatencyBenchmark.js)         | Exported from announcementLatencyBenchmark.js |
| `compute`                                      | [stock-api/src/analyzers/balanceSheetSignals.js](stock-api/src/analyzers/balanceSheetSignals.js)                           | Exported from balanceSheetSignals.js          |
| `getOrCompute`                                 | [stock-api/src/analyzers/balanceSheetSignals.js](stock-api/src/analyzers/balanceSheetSignals.js)                           | Exported from balanceSheetSignals.js          |
| `readCache`                                    | [stock-api/src/analyzers/balanceSheetSignals.js](stock-api/src/analyzers/balanceSheetSignals.js)                           | Exported from balanceSheetSignals.js          |
| `writeCache`                                   | [stock-api/src/analyzers/balanceSheetSignals.js](stock-api/src/analyzers/balanceSheetSignals.js)                           | Exported from balanceSheetSignals.js          |
| `derive`                                       | [stock-api/src/analyzers/balanceSheetSignals.js](stock-api/src/analyzers/balanceSheetSignals.js)                           | Exported from balanceSheetSignals.js          |
| `calculateCapacityProgression`                 | [stock-api/src/analyzers/capexScalingCalculator.js](stock-api/src/analyzers/capexScalingCalculator.js)                     | Exported from capexScalingCalculator.js       |
| `calculateRevenuePotential`                    | [stock-api/src/analyzers/capexScalingCalculator.js](stock-api/src/analyzers/capexScalingCalculator.js)                     | Exported from capexScalingCalculator.js       |
| `extractValueCrore`                            | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `findNames`                                    | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `classify`                                     | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `priceVolumeAlerts`                            | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `computeJCurveScore`                           | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `jCurvePatThresholdHint`                       | [stock-api/src/analyzers/catalystRules.js](stock-api/src/analyzers/catalystRules.js)                                       | Exported from catalystRules.js                |
| `parseCompanyPage`                             | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `selectBaselines`                              | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `seasonalShares`                               | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `getCompanyFinancials`                         | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `parsePeriodHeader`                            | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `quarterLabel`                                 | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `yearLabel`                                    | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `shiftQuarter`                                 | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `textNodes`                                    | [stock-api/src/analyzers/companyFinancials.js](stock-api/src/analyzers/companyFinancials.js)                               | Exported from companyFinancials.js            |
| `hhiClassification`                            | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `crN`                                          | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `hhi`                                          | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `computeMetrics`                               | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `deltaBps`                                     | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `asymmetricFlag`                               | [stock-api/src/analyzers/computeConcentration.js](stock-api/src/analyzers/computeConcentration.js)                         | Exported from computeConcentration.js         |
| `classifyEventText`                            | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `parseNseTimestamp`                            | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `parseBseTimestamp`                            | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `normalizeNseAnnouncement`                     | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `normalizeBseAnnouncement`                     | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `mergeAnnouncements`                           | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `findLatestEvent`                              | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `earliestEventTimestamp`                       | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `normalizeOhlcv`                               | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `candleIndexAtOrAfter`                         | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `candleIndexAtOrBefore`                        | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `computeReactionMetrics`                       | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `classifySignal`                               | [stock-api/src/analyzers/eventReactionSignals.js](stock-api/src/analyzers/eventReactionSignals.js)                         | Exported from eventReactionSignals.js         |
| `evaluateCatalystRules`                        | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `computeConcentration`                         | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `computeHHI`                                   | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `parseTweetDump`                               | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `runScan`                                      | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `resolveUniverse`                              | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `applyLiquidityGate`                           | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `postEventReturns`                             | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `eventReturns`                                 | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `driftSignature`                               | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `parseScreenerInsights`                        | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `detectAuthState`                              | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `parseProsCons`                                | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `parseTopRatios`                               | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `tagInsights`                                  | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `avgTradedValueCr`                             | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `toCandles`                                    | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `fetchPriceMetrics`                            | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `normalizePvd`                                 | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `scanCatalysts`                                | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `computePatBridge`                             | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `computeJCurveFinancialHealth`                 | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `...require('./resultTimingAnalyzer')`         | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `...require('./announcementLatencyBenchmark')` | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `...require('./alertLatencyBenchmark')`        | [stock-api/src/analyzers/index.js](stock-api/src/analyzers/index.js)                                                       | Exported from index.js                        |
| `pctGrowth`                                    | [stock-api/src/analyzers/jcurveFinancialMetrics.js](stock-api/src/analyzers/jcurveFinancialMetrics.js)                     | Exported from jcurveFinancialMetrics.js       |
| `round`                                        | [stock-api/src/analyzers/jcurveFinancialMetrics.js](stock-api/src/analyzers/jcurveFinancialMetrics.js)                     | Exported from jcurveFinancialMetrics.js       |
| `sniffAndParse`                                | [stock-api/src/analyzers/parseTweetDump.js](stock-api/src/analyzers/parseTweetDump.js)                                     | Exported from parseTweetDump.js               |
| `resolveReplyContext`                          | [stock-api/src/analyzers/parseTweetDump.js](stock-api/src/analyzers/parseTweetDump.js)                                     | Exported from parseTweetDump.js               |
| `normaliseTweet`                               | [stock-api/src/analyzers/parseTweetDump.js](stock-api/src/analyzers/parseTweetDump.js)                                     | Exported from parseTweetDump.js               |
| `normalizeRate`                                | [stock-api/src/analyzers/patBridge.js](stock-api/src/analyzers/patBridge.js)                                               | Exported from patBridge.js                    |
| `roundTo`                                      | [stock-api/src/analyzers/patBridge.js](stock-api/src/analyzers/patBridge.js)                                               | Exported from patBridge.js                    |
| `normalizeCandles`                             | [stock-api/src/analyzers/postEventReturns.js](stock-api/src/analyzers/postEventReturns.js)                                 | Exported from postEventReturns.js             |
| `anchorIndex`                                  | [stock-api/src/analyzers/postEventReturns.js](stock-api/src/analyzers/postEventReturns.js)                                 | Exported from postEventReturns.js             |
| `forwardReturn`                                | [stock-api/src/analyzers/postEventReturns.js](stock-api/src/analyzers/postEventReturns.js)                                 | Exported from postEventReturns.js             |
| `tsToDate`                                     | [stock-api/src/analyzers/postEventReturns.js](stock-api/src/analyzers/postEventReturns.js)                                 | Exported from postEventReturns.js             |
| `toIsoDate`                                    | [stock-api/src/analyzers/priceMetrics.js](stock-api/src/analyzers/priceMetrics.js)                                         | Exported from priceMetrics.js                 |
| `median`                                       | [stock-api/src/analyzers/priceSpikeSignals.js](stock-api/src/analyzers/priceSpikeSignals.js)                               | Exported from priceSpikeSignals.js            |
| `computeDailyMetrics`                          | [stock-api/src/analyzers/priceSpikeSignals.js](stock-api/src/analyzers/priceSpikeSignals.js)                               | Exported from priceSpikeSignals.js            |
| `findSpikeDays`                                | [stock-api/src/analyzers/priceSpikeSignals.js](stock-api/src/analyzers/priceSpikeSignals.js)                               | Exported from priceSpikeSignals.js            |
| `findRecentSpikeDays`                          | [stock-api/src/analyzers/priceSpikeSignals.js](stock-api/src/analyzers/priceSpikeSignals.js)                               | Exported from priceSpikeSignals.js            |
| `computeKpiCards`                              | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `gradeStatementHealth`                         | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `computeMandatoryChips`                        | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `computeRawMaterialAndIndustrySignals`         | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `buildAnalysisContext`                         | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `buildNbfcQualityChecks`                       | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `isNbfcRecord`                                 | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `formatRsCr`                                   | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `formatPct`                                    | [stock-api/src/analyzers/resultAnalysisContext.js](stock-api/src/analyzers/resultAnalysisContext.js)                       | Exported from resultAnalysisContext.js        |
| `quarterIndex`                                 | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `normalizeQuarter`                             | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `parsePeriod`                                  | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `parseRange`                                   | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `canonicalMetricKey`                           | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `collectPriorGuidance`                         | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `measurability`                                | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `buildWalkTheTalkLedger`                       | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `scoreRow`                                     | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `scoreWalkTheTalk`                             | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `marginLeg`                                    | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `operatingLeverage`                            | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `guidanceTrustLeg`                             | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `catalystLeg`                                  | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `inflectionVerdict`                            | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `buildNextInflection`                          | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `buildSeeds`                                   | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `prepareInflectionContext`                     | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `finalizeInflection`                           | [stock-api/src/analyzers/resultInflection.js](stock-api/src/analyzers/resultInflection.js)                                 | Exported from resultInflection.js             |
| `analyzeResultTimings`                         | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `computeTimingStats`                           | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `formatSummaryTable`                           | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `parseTimeMinutes`                             | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `classifyMarketSession`                        | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `deriveQuarterLabel`                           | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `isPrimaryResultAnnouncement`                  | [stock-api/src/analyzers/resultTimingAnalyzer.js](stock-api/src/analyzers/resultTimingAnalyzer.js)                         | Exported from resultTimingAnalyzer.js         |
| `parseScanId`                                  | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `buildRunPayload`                              | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `flattenTable`                                 | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `col`                                          | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `toCrore`                                      | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `parseNum`                                     | [stock-api/src/analyzers/runScan.js](stock-api/src/analyzers/runScan.js)                                                   | Exported from runScan.js                      |
| `renderHtml`                                   | [stock-api/src/analyzers/scanCatalysts.js](stock-api/src/analyzers/scanCatalysts.js)                                       | Exported from scanCatalysts.js                |
| `fetchAnnouncementsBatch`                      | [stock-api/src/analyzers/scanCatalysts.js](stock-api/src/analyzers/scanCatalysts.js)                                       | Exported from scanCatalysts.js                |
| `pickRatio`                                    | [stock-api/src/analyzers/screenerInsights.js](stock-api/src/analyzers/screenerInsights.js)                                 | Exported from screenerInsights.js             |
| `stripTags`                                    | [stock-api/src/analyzers/screenerInsights.js](stock-api/src/analyzers/screenerInsights.js)                                 | Exported from screenerInsights.js             |
| `splitCsvLine`                                 | [stock-api/src/backtest/bhavcopyParser.js](stock-api/src/backtest/bhavcopyParser.js)                                       | Exported from bhavcopyParser.js               |
| `parseNseBhavcopyCsv`                          | [stock-api/src/backtest/bhavcopyParser.js](stock-api/src/backtest/bhavcopyParser.js)                                       | Exported from bhavcopyParser.js               |
| `parseBseBhavcopyCsv`                          | [stock-api/src/backtest/bhavcopyParser.js](stock-api/src/backtest/bhavcopyParser.js)                                       | Exported from bhavcopyParser.js               |
| `scoreCatalystRecord`                          | [stock-api/src/backtest/catalystOverlay.js](stock-api/src/backtest/catalystOverlay.js)                                     | Exported from catalystOverlay.js              |
| `buildCatalystIndex`                           | [stock-api/src/backtest/catalystOverlay.js](stock-api/src/backtest/catalystOverlay.js)                                     | Exported from catalystOverlay.js              |
| `matchCatalystsToTrade`                        | [stock-api/src/backtest/catalystOverlay.js](stock-api/src/backtest/catalystOverlay.js)                                     | Exported from catalystOverlay.js              |
| `createClubbedBacktestSession`                 | [stock-api/src/backtest/catalystOverlay.js](stock-api/src/backtest/catalystOverlay.js)                                     | Exported from catalystOverlay.js              |
| `normalizeOhlcvRows`                           | [stock-api/src/backtest/dataHygiene.js](stock-api/src/backtest/dataHygiene.js)                                             | Exported from dataHygiene.js                  |
| `sanitizeToCleanSegments`                      | [stock-api/src/backtest/dataHygiene.js](stock-api/src/backtest/dataHygiene.js)                                             | Exported from dataHygiene.js                  |
| `createBacktestSession`                        | [stock-api/src/backtest/engine.js](stock-api/src/backtest/engine.js)                                                       | Exported from engine.js                       |
| `...indicators`                                | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...dataHygiene`                               | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...bhavcopyParser`                            | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...metrics`                                   | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...engine`                                    | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...stopLossOptimizer`                         | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...catalystOverlay`                           | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `...reportGenerator`                           | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `strategies`                                   | [stock-api/src/backtest/index.js](stock-api/src/backtest/index.js)                                                         | Exported from index.js                        |
| `ema`                                          | [stock-api/src/backtest/indicators.js](stock-api/src/backtest/indicators.js)                                               | Exported from indicators.js                   |
| `sma`                                          | [stock-api/src/backtest/indicators.js](stock-api/src/backtest/indicators.js)                                               | Exported from indicators.js                   |
| `atr`                                          | [stock-api/src/backtest/indicators.js](stock-api/src/backtest/indicators.js)                                               | Exported from indicators.js                   |
| `percentileSorted`                             | [stock-api/src/backtest/metrics.js](stock-api/src/backtest/metrics.js)                                                     | Exported from metrics.js                      |
| `summarizeReturns`                             | [stock-api/src/backtest/metrics.js](stock-api/src/backtest/metrics.js)                                                     | Exported from metrics.js                      |
| `summarizeTrades`                              | [stock-api/src/backtest/metrics.js](stock-api/src/backtest/metrics.js)                                                     | Exported from metrics.js                      |
| `simulatePortfolio`                            | [stock-api/src/backtest/metrics.js](stock-api/src/backtest/metrics.js)                                                     | Exported from metrics.js                      |
| `buildBacktestReportHtml`                      | [stock-api/src/backtest/reportGenerator.js](stock-api/src/backtest/reportGenerator.js)                                     | Exported from reportGenerator.js              |
| `generateBacktestPdf`                          | [stock-api/src/backtest/reportGenerator.js](stock-api/src/backtest/reportGenerator.js)                                     | Exported from reportGenerator.js              |
| `buildClubbedReportHtml`                       | [stock-api/src/backtest/reportGenerator.js](stock-api/src/backtest/reportGenerator.js)                                     | Exported from reportGenerator.js              |
| `generateClubbedBacktestPdf`                   | [stock-api/src/backtest/reportGenerator.js](stock-api/src/backtest/reportGenerator.js)                                     | Exported from reportGenerator.js              |
| `createStopLossSweepSession`                   | [stock-api/src/backtest/stopLossOptimizer.js](stock-api/src/backtest/stopLossOptimizer.js)                                 | Exported from stopLossOptimizer.js            |
| `evaluateExits`                                | [stock-api/src/backtest/strategies/volumeSpikeEmaPullback.js](stock-api/src/backtest/strategies/volumeSpikeEmaPullback.js) | Exported from volumeSpikeEmaPullback.js       |
| `runOnSegment`                                 | [stock-api/src/backtest/strategies/volumeSpikeEmaPullback.js](stock-api/src/backtest/strategies/volumeSpikeEmaPullback.js) | Exported from volumeSpikeEmaPullback.js       |
| `fetchAndExtract`                              | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `lastNQuarterDates`                            | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `fetchQuarter`                                 | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `extractNgrams`                                | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `extractCandidatePhrases`                      | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `tokenize`                                     | [stock-api/src/fetchers/announcementScanner.js](stock-api/src/fetchers/announcementScanner.js)                             | Exported from announcementScanner.js          |
| `fetchAnnouncements`                           | [stock-api/src/fetchers/announcementsFetcher.js](stock-api/src/fetchers/announcementsFetcher.js)                           | Exported from announcementsFetcher.js         |
| `iterAnnouncements`                            | [stock-api/src/fetchers/announcementsFetcher.js](stock-api/src/fetchers/announcementsFetcher.js)                           | Exported from announcementsFetcher.js         |
| `matchesQuery`                                 | [stock-api/src/fetchers/announcementsFetcher.js](stock-api/src/fetchers/announcementsFetcher.js)                           | Exported from announcementsFetcher.js         |
| `inDateRange`                                  | [stock-api/src/fetchers/announcementsFetcher.js](stock-api/src/fetchers/announcementsFetcher.js)                           | Exported from announcementsFetcher.js         |
| `announcementFilename`                         | [stock-api/src/fetchers/announcementsFetcher.js](stock-api/src/fetchers/announcementsFetcher.js)                           | Exported from announcementsFetcher.js         |
| `fetchDailyCandles`                            | [stock-api/src/fetchers/dailyCandlesFetcher.js](stock-api/src/fetchers/dailyCandlesFetcher.js)                             | Exported from dailyCandlesFetcher.js          |
| `normalizeStockscansPrices`                    | [stock-api/src/fetchers/dailyCandlesFetcher.js](stock-api/src/fetchers/dailyCandlesFetcher.js)                             | Exported from dailyCandlesFetcher.js          |
| `fetchDocuments`                               | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `filterDocuments`                              | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `normaliseType`                                | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `parseDateFilter`                              | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `docYyyymm`                                    | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `safeTicker`                                   | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `buildFilename`                                | [stock-api/src/fetchers/documentsFetcher.js](stock-api/src/fetchers/documentsFetcher.js)                                   | Exported from documentsFetcher.js             |
| `toIstNaiveString`                             | [stock-api/src/fetchers/reactionCandlesFetcher.js](stock-api/src/fetchers/reactionCandlesFetcher.js)                       | Exported from reactionCandlesFetcher.js       |
| `toIstDateString`                              | [stock-api/src/fetchers/reactionCandlesFetcher.js](stock-api/src/fetchers/reactionCandlesFetcher.js)                       | Exported from reactionCandlesFetcher.js       |
| `normalizeRows`                                | [stock-api/src/fetchers/reactionCandlesFetcher.js](stock-api/src/fetchers/reactionCandlesFetcher.js)                       | Exported from reactionCandlesFetcher.js       |
| `fetchTier`                                    | [stock-api/src/fetchers/reactionCandlesFetcher.js](stock-api/src/fetchers/reactionCandlesFetcher.js)                       | Exported from reactionCandlesFetcher.js       |
| `fetchReactionCandles`                         | [stock-api/src/fetchers/reactionCandlesFetcher.js](stock-api/src/fetchers/reactionCandlesFetcher.js)                       | Exported from reactionCandlesFetcher.js       |
| `createConcallPdf`                             | [stock-api/src/generators/generateConcallPdf.js](stock-api/src/generators/generateConcallPdf.js)                           | Exported from generateConcallPdf.js           |
| `createCredibilityWidget`                      | [stock-api/src/generators/generateCredibilityWidget.js](stock-api/src/generators/generateCredibilityWidget.js)             | Exported from generateCredibilityWidget.js    |
| `getCredibilitySchema`                         | [stock-api/src/generators/generateCredibilityWidget.js](stock-api/src/generators/generateCredibilityWidget.js)             | Exported from generateCredibilityWidget.js    |
| `createDrhpPdf`                                | [stock-api/src/generators/generateDrhpPdf.js](stock-api/src/generators/generateDrhpPdf.js)                                 | Exported from generateDrhpPdf.js              |
| `createForensicPdf`                            | [stock-api/src/generators/generateForensicPdf.js](stock-api/src/generators/generateForensicPdf.js)                         | Exported from generateForensicPdf.js          |
| `getForensicSchema`                            | [stock-api/src/generators/generateForensicPdf.js](stock-api/src/generators/generateForensicPdf.js)                         | Exported from generateForensicPdf.js          |
| `createGrowthTriggersPdf`                      | [stock-api/src/generators/generateGrowthTriggersPdf.js](stock-api/src/generators/generateGrowthTriggersPdf.js)             | Exported from generateGrowthTriggersPdf.js    |
| `createMarketShareWidget`                      | [stock-api/src/generators/generateMarketShareHtml.js](stock-api/src/generators/generateMarketShareHtml.js)                 | Exported from generateMarketShareHtml.js      |
| `createPeerComparisonPdf`                      | [stock-api/src/generators/generatePeerPdf.js](stock-api/src/generators/generatePeerPdf.js)                                 | Exported from generatePeerPdf.js              |
| `getPeerSchema`                                | [stock-api/src/generators/generatePeerPdf.js](stock-api/src/generators/generatePeerPdf.js)                                 | Exported from generatePeerPdf.js              |
| `createQuarterlyResultPdf`                     | [stock-api/src/generators/generateQuarterlyResultPdf.js](stock-api/src/generators/generateQuarterlyResultPdf.js)           | Exported from generateQuarterlyResultPdf.js   |
| `renderInflectionPoint`                        | [stock-api/src/generators/generateQuarterlyResultPdf.js](stock-api/src/generators/generateQuarterlyResultPdf.js)           | Exported from generateQuarterlyResultPdf.js   |
| `renderWalkTheTalk`                            | [stock-api/src/generators/generateQuarterlyResultPdf.js](stock-api/src/generators/generateQuarterlyResultPdf.js)           | Exported from generateQuarterlyResultPdf.js   |
| `renderNextInflection`                         | [stock-api/src/generators/generateQuarterlyResultPdf.js](stock-api/src/generators/generateQuarterlyResultPdf.js)           | Exported from generateQuarterlyResultPdf.js   |
| `createResearchReport`                         | [stock-api/src/generators/generateReport.js](stock-api/src/generators/generateReport.js)                                   | Exported from generateReport.js               |
| `createResearchReportFromDto`                  | [stock-api/src/generators/generateReport.js](stock-api/src/generators/generateReport.js)                                   | Exported from generateReport.js               |
| `writeReportDto`                               | [stock-api/src/generators/generateReport.js](stock-api/src/generators/generateReport.js)                                   | Exported from generateReport.js               |
| `createReratingCatalystsPdf`                   | [stock-api/src/generators/generateReratingCatalystsPdf.js](stock-api/src/generators/generateReratingCatalystsPdf.js)       | Exported from generateReratingCatalystsPdf.js |
| `createSectorReport`                           | [stock-api/src/generators/generateSectorReport.js](stock-api/src/generators/generateSectorReport.js)                       | Exported from generateSectorReport.js         |
| `parseLatestDate`                              | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `nse`                                          | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `bse`                                          | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `screener`                                     | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `tradingview`                                  | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `indiamtf`                                     | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `nseSession`                                   | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `nseMcpSession`                                | [stock-api/src/index.js](stock-api/src/index.js)                                                                           | Exported from index.js                        |
| `fetchEventReactionMetrics`                    | [stock-api/src/orchestration/eventReactionMetrics.js](stock-api/src/orchestration/eventReactionMetrics.js)                 | Exported from eventReactionMetrics.js         |
| `fmtNse`                                       | [stock-api/src/orchestration/eventReactionMetrics.js](stock-api/src/orchestration/eventReactionMetrics.js)                 | Exported from eventReactionMetrics.js         |
| `fmtBse`                                       | [stock-api/src/orchestration/eventReactionMetrics.js](stock-api/src/orchestration/eventReactionMetrics.js)                 | Exported from eventReactionMetrics.js         |
| `normalizeText`                                | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `normalizeKeywordList`                         | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `keywordToRegExp`                              | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `loadNoiseKeywords`                            | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `saveNoiseKeywords`                            | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `shouldIgnoreAnnouncement`                     | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `matchedNoiseKeyword`                          | [stock-api/src/utils/announcementNoiseFilter.js](stock-api/src/utils/announcementNoiseFilter.js)                           | Exported from announcementNoiseFilter.js      |
| `scanAnnouncementsForCompanies`                | [stock-api/src/utils/bulkAnnouncementScan.js](stock-api/src/utils/bulkAnnouncementScan.js)                                 | Exported from bulkAnnouncementScan.js         |
| `scanAllPages`                                 | [stock-api/src/utils/bulkAnnouncementScan.js](stock-api/src/utils/bulkAnnouncementScan.js)                                 | Exported from bulkAnnouncementScan.js         |
| `computeReleaseQuarterDate`                    | [stock-api/src/utils/bulkAnnouncementScan.js](stock-api/src/utils/bulkAnnouncementScan.js)                                 | Exported from bulkAnnouncementScan.js         |
| `buildAnnouncementScanBody`                    | [stock-api/src/utils/bulkAnnouncementScan.js](stock-api/src/utils/bulkAnnouncementScan.js)                                 | Exported from bulkAnnouncementScan.js         |
| `expandQuarters`                               | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `assertTypes`                                  | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `withBackoff`                                  | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `isRetryable`                                  | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `retryAfterMs`                                 | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `createPacer`                                  | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `buildScan`                                    | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `normalizeRow`                                 | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `scanUnit`                                     | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `runBulkScan`                                  | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `cleanupWatchlists`                            | [stock-api/src/utils/bulkFilingScan.js](stock-api/src/utils/bulkFilingScan.js)                                             | Exported from bulkFilingScan.js               |
| `sanitizeCompanyId`                            | [stock-api/src/utils/companyId.js](stock-api/src/utils/companyId.js)                                                       | Exported from companyId.js                    |
| `resolveCompanyId`                             | [stock-api/src/utils/companyId.js](stock-api/src/utils/companyId.js)                                                       | Exported from companyId.js                    |
| `resolveCompanyIdentity`                       | [stock-api/src/utils/companyId.js](stock-api/src/utils/companyId.js)                                                       | Exported from companyId.js                    |
| `mapWithConcurrency`                           | [stock-api/src/utils/concurrency.js](stock-api/src/utils/concurrency.js)                                                   | Exported from concurrency.js                  |
| `withRetry`                                    | [stock-api/src/utils/concurrency.js](stock-api/src/utils/concurrency.js)                                                   | Exported from concurrency.js                  |
| `chunk`                                        | [stock-api/src/utils/concurrency.js](stock-api/src/utils/concurrency.js)                                                   | Exported from concurrency.js                  |
| `latestCompletedQuarter`                       | [stock-api/src/utils/fiscalQuarter.js](stock-api/src/utils/fiscalQuarter.js)                                               | Exported from fiscalQuarter.js                |
| `parseQuarterString`                           | [stock-api/src/utils/fiscalQuarter.js](stock-api/src/utils/fiscalQuarter.js)                                               | Exported from fiscalQuarter.js                |
| `calendarToQuarter`                            | [stock-api/src/utils/fiscalQuarter.js](stock-api/src/utils/fiscalQuarter.js)                                               | Exported from fiscalQuarter.js                |
| `wrapHtml`                                     | [stock-api/src/utils/pdfRenderer.js](stock-api/src/utils/pdfRenderer.js)                                                   | Exported from pdfRenderer.js                  |
| `markdownToHtml`                               | [stock-api/src/utils/pdfRenderer.js](stock-api/src/utils/pdfRenderer.js)                                                   | Exported from pdfRenderer.js                  |
| `renderPdf`                                    | [stock-api/src/utils/pdfRenderer.js](stock-api/src/utils/pdfRenderer.js)                                                   | Exported from pdfRenderer.js                  |
| `parseMarkdownTable`                           | [stock-api/src/utils/pdfUtils.js](stock-api/src/utils/pdfUtils.js)                                                         | Exported from pdfUtils.js                     |
| `formatInlineMarkdown`                         | [stock-api/src/utils/pdfUtils.js](stock-api/src/utils/pdfUtils.js)                                                         | Exported from pdfUtils.js                     |
| `styledTableHtml`                              | [stock-api/src/utils/pdfUtils.js](stock-api/src/utils/pdfUtils.js)                                                         | Exported from pdfUtils.js                     |
| `chipHtml`                                     | [stock-api/src/utils/pdfUtils.js](stock-api/src/utils/pdfUtils.js)                                                         | Exported from pdfUtils.js                     |
| `calloutHtml`                                  | [stock-api/src/utils/pdfUtils.js](stock-api/src/utils/pdfUtils.js)                                                         | Exported from pdfUtils.js                     |
| `renderValue`                                  | [stock-api/src/utils/renderAdditional.js](stock-api/src/utils/renderAdditional.js)                                         | Exported from renderAdditional.js             |
| `renderAdditionalHtml`                         | [stock-api/src/utils/renderAdditional.js](stock-api/src/utils/renderAdditional.js)                                         | Exported from renderAdditional.js             |
| `buildTranscriptContent`                       | [stock-api/src/utils/transcriptSchema.js](stock-api/src/utils/transcriptSchema.js)                                         | Exported from transcriptSchema.js             |
| `segmentsFromParagraphs`                       | [stock-api/src/utils/transcriptSchema.js](stock-api/src/utils/transcriptSchema.js)                                         | Exported from transcriptSchema.js             |
| `parseSpeakerLabeledText`                      | [stock-api/src/utils/transcriptSchema.js](stock-api/src/utils/transcriptSchema.js)                                         | Exported from transcriptSchema.js             |
| `segmentsToFullText`                           | [stock-api/src/utils/transcriptSchema.js](stock-api/src/utils/transcriptSchema.js)                                         | Exported from transcriptSchema.js             |
| `classifyRole`                                 | [stock-api/src/utils/transcriptSchema.js](stock-api/src/utils/transcriptSchema.js)                                         | Exported from transcriptSchema.js             |
| `unzipFirstText`                               | [stock-api/src/utils/zipExtract.js](stock-api/src/utils/zipExtract.js)                                                     | Exported from zipExtract.js                   |
