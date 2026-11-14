'use strict';

const { HttpClient } = require('../http/HttpClient.js');

const SCANNER_URL = 'https://scanner.tradingview.com';

/**
 * Macro instruments the SOIC macro-state job reads (taxonomy M2/M3; Suresh's thresholds:
 * Brent < $100, US 10Y < 5%, USDINR < 95). Tickers verified live 2026-10-10 on the `global`
 * scanner route. FX_IDC:USDINR is used (FX:USDINR quoted ~0.9 higher the same minute: two
 * feeds disagree, so the choice is recorded here, not hidden).
 */
const MACRO_TICKERS = Object.freeze({
  brent: 'ICEEUR:BRN1!',
  us10y: 'TVC:US10Y',
  usdinr: 'FX_IDC:USDINR',
  dxy: 'TVC:DXY',
  indiaVix: 'NSE:INDIAVIX',
  in10y: 'TVC:IN10Y',
  nifty: 'NSE:NIFTY',
});

/**
 * TradingView public scanner client — an UNOFFICIAL, undocumented endpoint (no API key,
 * may change or rate-limit without notice; see docs/tradingview-api-schemas.md). Used for
 * slow-moving macro snapshots and, via scanUS, the US gainers digests (one POST per job run).
 * Callers must treat a missing ticker as "no data", not as zero.
 */
class TradingViewClient {
  /**
   * @param {{http?: HttpClient, jobName?: string}} [opts] - `jobName` attributes this
   *   instance's outbound calls to a job for API-usage auditing (conventions §23); ignored
   *   when a pre-built `http` is injected.
   */
  constructor({ http, jobName } = {}) {
    this.http = http || new HttpClient({ timeout: 20000, jobName });
  }

  /** Attribute outbound calls to a job for API-usage auditing (instance-scoped). */
  setJobName(jobName) {
    if (this.http && typeof this.http.setJobName === 'function') this.http.setJobName(jobName);
  }

  /**
   * Last price + % change for tickers.
   * @param {string[]} tickers - e.g. ['TVC:US10Y']
   * @returns {Promise<Record<string,{price:number,changePct:number,name:string,description:string}>>}
   */
  async getQuotes(tickers) {
    const { data } = await this.http.post(
      `${SCANNER_URL}/global/scan`,
      { symbols: { tickers }, columns: ['name', 'close', 'change', 'description'] },
      { headers: { 'Content-Type': 'application/json' } }
    );
    return parseScannerResponse(data);
  }

  /**
   * Last price plus trailing performance and moving averages -- the inputs a quarter-on-quarter
   * macro read needs without a price-history endpoint (pead-predictor's macro overlay).
   * SMA50 (~2.4 trading months) approximates the latest-quarter average; Perf.3M is the
   * point-to-point change over ~one quarter. Rows without a numeric close are dropped.
   * @param {string[]} tickers
   * @returns {Promise<Record<string,{price:number,changePct:number|null,perf1M:number|null,
   *   perf3M:number|null,perf6M:number|null,perf1Y:number|null,sma20:number|null,sma50:number|null,
   *   sma100:number|null,name:string,description:string}>>}
   */
  async getPerformance(tickers) {
    const { data } = await this.http.post(
      `${SCANNER_URL}/global/scan`,
      { symbols: { tickers }, columns: PERF_COLUMNS },
      { headers: { 'Content-Type': 'application/json' } }
    );
    return parsePerformanceResponse(data);
  }

  /**
   * US-listed common stocks (NYSE/NASDAQ/AMEX, primary listing only) above a market-cap floor,
   * with a strictly-positive return filter, sorted by that return descending. Feeds the US
   * gainers digests. One POST returns the whole page (no pagination needed at `limit` <= a few
   * hundred).
   * @param {Object} [opts]
   * @param {number} [opts.minMarketCapUsd=1e9] - market-cap floor in USD.
   * @param {'change'|'Perf.W'} [opts.sortBy='change'] - `change` = 1D %, `Perf.W` = 1W %.
   * @param {number} [opts.limit=100] - rows to return (top gainers first).
   * @returns {Promise<UsStockRow[]>}
   */
  async scanUS({ minMarketCapUsd = 1e9, sortBy = 'change', limit = 100 } = {}) {
    const { data } = await this.http.post(
      `${SCANNER_URL}/america/scan`,
      {
        filter: [
          { left: 'market_cap_basic', operation: 'greater', right: minMarketCapUsd },
          { left: 'type', operation: 'equal', right: 'stock' },
          { left: 'exchange', operation: 'in_range', right: ['NYSE', 'NASDAQ', 'AMEX'] },
          { left: 'is_primary', operation: 'equal', right: true },
          { left: sortBy, operation: 'greater', right: 0 },
        ],
        columns: US_SCAN_COLUMNS,
        sort: { sortBy, sortOrder: 'desc' },
        range: [0, limit],
        markets: ['america'],
      },
      { headers: { 'Content-Type': 'application/json' } }
    );
    return parseUsScanResponse(data);
  }

  /**
   * 1D and 1W % return of a benchmark ticker (default SPY) -- the denominator for "relative
   * strength vs market" columns. Returns null when the ticker is absent from the response.
   * @param {string} [ticker='AMEX:SPY']
   * @returns {Promise<{ticker:string, change1D:number|null, perf1W:number|null}|null>}
   */
  async getBenchmarkReturns(ticker = 'AMEX:SPY') {
    const { data } = await this.http.post(
      `${SCANNER_URL}/global/scan`,
      { symbols: { tickers: [ticker] }, columns: ['name', 'change', 'Perf.W'] },
      { headers: { 'Content-Type': 'application/json' } }
    );
    const row = ((data && data.data) || []).find((r) => r.s === ticker);
    if (!row) return null;
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    return { ticker, change1D: n(row.d[1]), perf1W: n(row.d[2]) };
  }

  /** Convenience: the macro dashboard instruments keyed by short name (null when absent). */
  async getMacroSnapshot() {
    const keys = Object.keys(MACRO_TICKERS);
    const quotes = await this.getQuotes(keys.map((k) => MACRO_TICKERS[k]));
    const out = {};
    for (const k of keys) out[k] = quotes[MACRO_TICKERS[k]] || null;
    return out;
  }
}

/** Pure parser (unit-tested): scanner JSON -> map keyed by full ticker. */
function parseScannerResponse(data) {
  const out = {};
  for (const row of (data && data.data) || []) {
    const [name, close, change, description] = row.d || [];
    if (typeof close !== 'number') continue;
    out[row.s] = {
      name,
      price: close,
      changePct: typeof change === 'number' ? change : null,
      description,
    };
  }
  return out;
}

/** Column order for getPerformance (positional in the scanner's `d` array). */
const PERF_COLUMNS = Object.freeze([
  'name',
  'close',
  'change',
  'Perf.1M',
  'Perf.3M',
  'Perf.6M',
  'Perf.Y',
  'SMA20',
  'SMA50',
  'SMA100',
  'description',
]);

/** Pure parser (unit-tested): performance scan JSON -> map keyed by full ticker. */
function parsePerformanceResponse(data) {
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const out = {};
  for (const row of (data && data.data) || []) {
    const [name, close, change, p1, p3, p6, py, s20, s50, s100, description] = row.d || [];
    if (typeof close !== 'number') continue;
    out[row.s] = {
      name,
      price: close,
      changePct: n(change),
      perf1M: n(p1),
      perf3M: n(p3),
      perf6M: n(p6),
      perf1Y: n(py),
      sma20: n(s20),
      sma50: n(s50),
      sma100: n(s100),
      description,
    };
  }
  return out;
}

/**
 * @typedef {Object} UsStockRow
 * @property {string} ticker - full scanner ticker, e.g. `NASDAQ:APP`
 * @property {string} symbol - bare symbol, e.g. `APP`
 * @property {string} exchange - `NASDAQ` | `NYSE` | `AMEX`
 * @property {string} name - company name (scanner `description`)
 * @property {number|null} price - last close, USD
 * @property {number|null} change1D - 1-day % change
 * @property {number|null} perf1W - 1-week % change
 * @property {number|null} mcapUsd - market cap, USD (not millions)
 * @property {string|null} sector - TradingView sector (coarse, ~11 values)
 * @property {string|null} industry - TradingView industry (fine, ~125 values)
 */

/** Column order for scanUS (positional in the scanner's `d` array). */
const US_SCAN_COLUMNS = Object.freeze([
  'name',
  'description',
  'close',
  'change',
  'Perf.W',
  'market_cap_basic',
  'sector',
  'industry',
]);

/** Pure parser (unit-tested): america/scan JSON -> UsStockRow[] in response order. Rows with no symbol are dropped. */
function parseUsScanResponse(data) {
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const out = [];
  for (const row of (data && data.data) || []) {
    const [symbol, description, close, change, perfW, mcap, sector, industry] = row.d || [];
    if (!symbol || typeof row.s !== 'string') continue;
    out.push({
      ticker: row.s,
      symbol,
      exchange: row.s.split(':')[0],
      name: str(description) || symbol,
      price: n(close),
      change1D: n(change),
      perf1W: n(perfW),
      mcapUsd: n(mcap),
      sector: str(sector),
      industry: str(industry),
    });
  }
  return out;
}

module.exports = {
  TradingViewClient,
  parseScannerResponse,
  parsePerformanceResponse,
  parseUsScanResponse,
  PERF_COLUMNS,
  US_SCAN_COLUMNS,
  MACRO_TICKERS,
  SCANNER_URL,
};
