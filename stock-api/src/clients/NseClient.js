'use strict';

const { NseSession, NSE_HOME_URL } = require('../http/nseSession');
const { NseMcpSession } = require('../http/nseMcpSession');
const { unzipFirstText } = require('../utils/zipExtract');

const NSE_ARCHIVES_BASE = 'https://nsearchives.nseindia.com';
const NSE_UDIFF_CUTOFF = '2024-07-08';
const MONTHS_UPPER = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

/**
 * NSE client — primarily price-action (real-time price, volume, delivery %,
 * traded quantity, live gainers/variations), but there is no hard ownership
 * boundary: any endpoint that NSE exposes reliably belongs here too, even if
 * {@link StockscansClient} also has a version of it. Prefer NSE/BSE directly
 * wherever they're reliable — fall back to Stockscans where they aren't.
 *
 * Official NSE MCP backend (verified live 2026-10-10): backed by in-memory
 * Redis/JVM caches on mcp.nseindia.in for high-speed EOD OHLCV, market mood,
 * symbol search/lookup, and index valuation ratios without website scraper bot blocks.
 */
/**
 * Normalise NSE `/api/fiidiiTradeReact` rows (strings, Rs crore) into numbers.
 * Pure function (unit-tested). Returns null if either category is missing.
 * @param {Array<Object>} rows
 */
function parseFiiDii(rows) {
  if (!Array.isArray(rows)) return null;
  const num = (v) => {
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const pick = (re) => rows.find((r) => re.test(String(r.category || '')));
  const f = pick(/^FII/i);
  const d = pick(/^DII/i);
  if (!f || !d) return null;
  const shape = (r) => ({ buy: num(r.buyValue), sell: num(r.sellValue), net: num(r.netValue) });
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(f.date || '');
  const months = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const iso =
    m && months[m[2].toLowerCase()] ? `${m[3]}-${months[m[2].toLowerCase()]}-${m[1]}` : null;
  return { date: iso, fii: shape(f), dii: shape(d) };
}

class NseClient {
  /**
   * @param {Object} [opts]
   * @param {NseSession} [opts.session]
   * @param {NseMcpSession} [opts.mcpSession]
   */
  constructor({ session, mcpSession } = {}) {
    this.session = session || new NseSession();
    this.mcpSession = mcpSession || new NseMcpSession();
  }

  _quoteReferer(symbol) {
    return `${NSE_HOME_URL}get-quotes/equity?symbol=${encodeURIComponent(symbol)}`;
  }

  /**
   * Equity quote (last price, OHLC, etc.).
   * @param {string} symbol
   * @returns {Promise<Object>}
   */
  async getQuote(symbol) {
    const upper = symbol.toUpperCase();
    const res = await this.session.get('/quote-equity', {
      params: { symbol: upper },
      referer: this._quoteReferer(upper),
      symbol: upper,
      timeout: 10000,
    });
    return res.data;
  }

  /**
   * Live intraday symbol data — includes tradeInfo.deliveryToTradedQuantity
   * (today's live delivery %, updated through the session).
   * @param {string} symbol
   * @param {string} [series='EQ']
   * @returns {Promise<Object|null>}
   */
  async getSymbolData(symbol, series = 'EQ') {
    const upper = symbol.toUpperCase();
    const res = await this.session.get('/NextApi/apiClient/GetQuoteApi', {
      params: { functionName: 'getSymbolData', marketType: 'N', series, symbol: upper },
      referer: this._quoteReferer(upper),
      symbol: upper,
      timeout: 60000,
    });
    const arr = res.data?.equityResponse;
    return Array.isArray(arr) && arr.length > 0 ? arr[0] : null;
  }

  /**
   * Historical price / volume / deliverable data for a symbol.
   * @param {string} symbol
   * @param {string} fromDate - dd-mm-yyyy
   * @param {string} toDate   - dd-mm-yyyy
   * @returns {Promise<Array>}
   */
  async getPriceVolumeDeliverable(symbol, fromDate, toDate) {
    const upper = symbol.toUpperCase();
    const res = await this.session.get('/historicalOR/generateSecurityWiseHistoricalData', {
      params: {
        from: fromDate,
        to: toDate,
        symbol: upper,
        type: 'priceVolumeDeliverable',
        series: 'ALL',
      },
      referer: this._quoteReferer(upper),
      symbol: upper,
      timeout: 20000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  /**
   * Fetch the end-of-day securities delivery bhavcopy CSV (sec_bhavdata_full) from
   * the NSE archives for a given date. Price-action data (delivery %, traded qty).
   * @param {string} ddmmyyyy - Date as DDMMYYYY (e.g. '27062026').
   * @param {number} [retries=3]
   * @returns {Promise<string|null>} Raw CSV text, or null if not yet published (404).
   */
  async getDeliveryBhavcopy(ddmmyyyy, retries = 3) {
    const url = `https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_${ddmmyyyy}.csv`;
    for (let i = 0; i < retries; i++) {
      try {
        const res = await this.session.get(url, { referer: NSE_HOME_URL, timeout: 25000 });
        const text = typeof res.data === 'string' ? res.data : String(res.data ?? '');
        const head = text.slice(0, 200).toUpperCase();
        if (text.slice(0, 200).includes(',') && head.includes('SYMBOL')) return text;
      } catch (err) {
        if (err.response?.status === 404) return null;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return null;
  }

  /**
   * Today's large deals snapshot — bulk, block, and short-selling deals.
   * Endpoint verified 04-Jul-2026: /api/snapshot-capital-market-largedeal
   * Returns { as_on_date, BULK_DEALS_DATA, BLOCK_DEALS_DATA, SHORT_DEALS_DATA }.
   * Each row: { date, symbol, name, clientName, buySell, qty, watp, remarks }.
   * Deal value (₹) is NOT included — compute as qty × watp.
   * @returns {Promise<Object>}
   */
  async getLargeDeals() {
    const res = await this.session.get('/snapshot-capital-market-largedeal', {
      referer: `${NSE_HOME_URL}market-data/large-deals`,
      timeout: 30000,
    });
    return res.data || {};
  }

  /**
   * Historical bulk deals for a date range (NOT the same as {@link getLargeDeals},
   * which only returns TODAY's snapshot). Endpoint CONFIRMED live 2026-08-10
   * — lives in the `historicalOR` namespace (same family as
   * {@link getPriceVolumeDeliverable}'s `generateSecurityWiseHistoricalData`),
   * not a plain `/historical/bulk-deals` route as originally guessed (that
   * pattern 503s). Discovered by probing `/historicalOR/bulk-block-short-deals`
   * (which 500s with no/wrong params — a live-but-param-sensitive route,
   * distinct from a dead 404 route) with an `optionType` param instead of `type`.
   * Row fields (prefixed `BD_`, unlike {@link getLargeDeals}'s unprefixed
   * fields — these are two different NSE backends for overlapping data):
   * { BD_DT_DATE (DD-MON-YYYY), BD_DT_ORDER (ISO timestamp), BD_SYMBOL,
   * BD_SCRIP_NAME, BD_CLIENT_NAME, BD_BUY_SELL ('BUY'|'SELL'), BD_QTY_TRD,
   * BD_TP_WATP (trade price), BD_REMARKS }. No ₹ value field — compute as
   * BD_QTY_TRD × BD_TP_WATP. See `docs/nse-bse-historical-deals-api.md`.
   * @param {string} fromDate - DD-MM-YYYY
   * @param {string} toDate   - DD-MM-YYYY
   * @param {string} [symbol] - Optional single-symbol filter; omit for all symbols.
   * @returns {Promise<Array>}
   */
  async getHistoricalBulkDeals(fromDate, toDate, symbol) {
    const params = { optionType: 'bulk_deals', from: fromDate, to: toDate };
    if (symbol) params.symbol = symbol.toUpperCase();
    const res = await this.session.get('/historicalOR/bulk-block-short-deals', {
      params,
      referer: `${NSE_HOME_URL}market-data/bulk-deals`,
      symbol,
      timeout: 30000,
    });
    return res.data?.data || [];
  }

  /**
   * Historical block deals for a date range — same endpoint family as
   * {@link getHistoricalBulkDeals}, `optionType=block_deals`. Confirmed live
   * 2026-08-10; see that method's doc comment for the discovery path.
   * @param {string} fromDate - DD-MM-YYYY
   * @param {string} toDate   - DD-MM-YYYY
   * @param {string} [symbol]
   * @returns {Promise<Array>}
   */
  async getHistoricalBlockDeals(fromDate, toDate, symbol) {
    const params = { optionType: 'block_deals', from: fromDate, to: toDate };
    if (symbol) params.symbol = symbol.toUpperCase();
    const res = await this.session.get('/historicalOR/bulk-block-short-deals', {
      params,
      referer: `${NSE_HOME_URL}market-data/block-deals`,
      symbol,
      timeout: 30000,
    });
    return res.data?.data || [];
  }

  /**
   * SAST Regulation 29(1)/29(2) disclosures (substantial acquisitions).
   * Endpoint verified 04-Jul-2026: /api/corporate-sast-reg29?index=equities
   * Row fields: symbol, company, acquirerName, acqSaleType (Acquisition|Sale),
   * noOfShareAcq, noOfShareSale, totAftShare (% post), attachement, timestamp.
   * No ₹ value in the payload — estimate as shares × close price.
   * `index` also accepts 'sme' — NSE SME-segment filers report on a SEPARATE
   * index and are NOT included in index=equities (verified 2026-07-25: 2 SME
   * filings existed on 24-Jul-2026 that index=equities omitted entirely).
   * @param {string} fromDate - DD-MM-YYYY
   * @param {string} toDate   - DD-MM-YYYY
   * @param {string} [index='equities'] - 'equities' | 'sme'
   * @returns {Promise<Array>}
   */
  /**
   * @typedef {Object} NseCorporateAnnouncement
   * @property {string} symbol - NSE ticker symbol
   * @property {string} desc - Announcement subject/description (e.g. 'Disclosure under SEBI Takeover Regulations')
   * @property {string} sm_name - Company name
   * @property {string} sm_isin - ISIN code
   * @property {string|null} smIndustry - Industry name if available
   * @property {string} an_dt - Announcement date & time (DD-Mon-YYYY HH:mm:ss)
   * @property {string} sort_date - ISO-like sort date (YYYY-MM-DD HH:mm:ss)
   * @property {string} attchmntText - Filing synopsis or covering note text
   * @property {string} attchmntFile - Absolute URL to attached PDF/filing
   * @property {string} fileSize - Human-readable attachment file size
   * @property {string} exchdisstime - Exchange dissemination timestamp
   * @property {boolean} hasXbrl - Whether XBRL data was submitted with filing
   * @property {string} seq_id - Filing sequence identifier
   */

  /**
   * Corporate announcements feed across NSE index buckets or for a single symbol.
   * Endpoint: /api/corporate-announcements?index=equities|sme&from_date=DD-MM-YYYY&to_date=DD-MM-YYYY
   * Supports either an options object or positional (fromDate, toDate, symbol).
   *
   * @param {Object|string} [optionsOrFromDate] - Options object { fromDate, toDate, symbol, index } OR fromDate string (DD-MM-YYYY)
   * @param {string} [toDate] - DD-MM-YYYY
   * @param {string} [symbol] - Optional single-symbol filter
   * @returns {Promise<NseCorporateAnnouncement[]>}
   */
  async getCorporateAnnouncements(optionsOrFromDate, toDate, symbol) {
    let fromDate;
    let index = 'equities';
    let sym = symbol;

    if (optionsOrFromDate && typeof optionsOrFromDate === 'object') {
      fromDate = optionsOrFromDate.fromDate;
      toDate = optionsOrFromDate.toDate;
      index = optionsOrFromDate.index || 'equities';
      sym = optionsOrFromDate.symbol || sym;
    } else {
      fromDate = optionsOrFromDate;
    }

    const params = { index };
    if (fromDate) params.from_date = fromDate;
    if (toDate) params.to_date = toDate;
    if (sym) params.symbol = String(sym).toUpperCase();

    const res = await this.session.get('/corporate-announcements', {
      params,
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-announcements`,
      symbol: sym,
      timeout: 30000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  async getSastReg29(fromDate, toDate, index = 'equities') {
    const res = await this.session.get('/corporate-sast-reg29', {
      params: { index, from_date: fromDate, to_date: toDate },
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-regulation-29`,
      timeout: 30000,
    });
    return res.data?.data || [];
  }

  /**
   * Insider trading (PIT Reg 7(2)) filing index.
   * NOTE: the old /api/corporates-pit endpoint returns empty since NSE's 2026
   * GIGW revamp; the live endpoint (verified 04-Jul-2026) is /api/corporates-pit-gg.
   * Rows are filing METADATA only: { symbol, companyName, regulation,
   * typeOfSubmission, broadcastDateTime, xmlFileName (XBRL url), ixbrl }.
   * Trade details (person, qty, ₹ value) must be parsed from xmlFileName XBRL.
   * @param {string} fromDate - DD-MM-YYYY
   * @param {string} toDate   - DD-MM-YYYY
   * @returns {Promise<Array>}
   */
  async getInsiderFilings(fromDate, toDate) {
    const res = await this.session.get('/corporates-pit-gg', {
      params: { index: 'equities', from_date: fromDate, to_date: toDate },
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-insider-trading`,
      timeout: 60000,
    });
    return res.data?.data || [];
  }

  /**
   * Integrated Filing rows for one symbol (Financials or Governance). Each row
   * carries `xbrl`, `ixbrl`, `qe_Date`, `consolidated`, `type_Sub`
   * (New/Revision), `broadcast_Date`. See docs/nse-api-schemas.md.
   * @param {string} symbol
   * @param {'Financials'|'Governance'} [kind='Financials']
   * @param {number} [size=20]
   * @param {'equities'|'sme'} [index='equities'] SME-platform names are only listed under `sme`.
   * @returns {Promise<Array>}
   */
  async getIntegratedFilings(symbol, kind = 'Financials', size = 20, index = 'equities') {
    const upper = String(symbol).toUpperCase();
    const res = await this.session.get('/integrated-filing-results', {
      params: {
        index,
        symbol: upper,
        period_ended: 'all',
        type: `Integrated Filing- ${kind}`,
        page: 1,
        size,
      },
      referer: this._quoteReferer(upper),
      timeout: 60000,
    });
    return res.data?.data || [];
  }

  /**
   * @typedef {Object} NseCorporateFinancialResult
   * @property {string} symbol - NSE ticker symbol
   * @property {string} companyName - Full company name
   * @property {string} isin - ISIN code
   * @property {string} period - 'Quarterly' | 'Half Yearly' | 'Annual'
   * @property {string} financialYear - Financial year range (e.g. '01-Apr-2024 To 31-Mar-2025')
   * @property {string} relatingTo - Quarter descriptor (e.g. 'First Quarter', 'Second Quarter', 'Third Quarter', 'Fourth Quarter')
   * @property {string} fromDate - Period start (DD-Mon-YYYY)
   * @property {string} toDate - Period end / quarter end date (DD-Mon-YYYY)
   * @property {string} audited - 'Audited' | 'Un-Audited'
   * @property {string} consolidated - 'Consolidated' | 'Non-Consolidated'
   * @property {string} broadCastDate - Submission broadcast timestamp (DD-Mon-YYYY HH:mm:ss)
   * @property {string} filingDate - Filing date/time (DD-Mon-YYYY HH:mm)
   * @property {string} exchdisstime - Exchange dissemination timestamp (DD-Mon-YYYY HH:mm:ss)
   * @property {string} difference - Dissemination delay
   * @property {string} xbrl - Absolute URL to XBRL XML filing on nsearchives
   */

  /**
   * Historical quarterly/annual corporate financial results for a symbol.
   * Endpoint: /api/corporates-financial-results?index=equities&symbol=SYMBOL&period=Quarterly
   * @param {string} symbol
   * @param {'Quarterly'|'Half Yearly'|'Annual'} [period='Quarterly']
   * @param {'equities'|'sme'} [index='equities']
   * @returns {Promise<NseCorporateFinancialResult[]>}
   */
  async getFinancialResults(symbol, period = 'Quarterly', index = 'equities') {
    const upper = String(symbol).toUpperCase();
    const res = await this.session.get('/corporates-financial-results', {
      params: { index, symbol: upper, period },
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-financial-results`,
      symbol: upper,
      timeout: 60000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  /**
   * Shareholding-pattern filings for one symbol. Rows carry `xbrl` (in-bse-shp
   * XML), `date` (quarter end), `recordId`, `typeOfSubmission`.
   * @param {string} symbol
   * @returns {Promise<Array>}
   */
  async getShareholdingFilings(symbol, index = 'equities') {
    const upper = String(symbol).toUpperCase();
    const res = await this.session.get('/corporate-share-holdings-master', {
      params: { index, symbol: upper },
      referer: this._quoteReferer(upper),
      timeout: 30000,
    });
    return res.data?.data || res.data || [];
  }

  /**
   * Voting-results filings for one symbol. Each row is `{ metadata, agendas[] }`
   * with `metadata.vrXbrlFilename` (in-bse-voting XML).
   * @param {string} symbol
   * @returns {Promise<Array>}
   */
  async getVotingResultFilings(symbol, index = 'equities') {
    const upper = String(symbol).toUpperCase();
    const res = await this.session.get('/corporate-voting-results', {
      params: { index, symbol: upper },
      referer: this._quoteReferer(upper),
      timeout: 30000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  /**
   * Structured (XBRL) Reg-30 event announcements: `/api/XBRL-announcements`. NSE publishes only director/KMP
   * changes, director/independent-director resignations and statutory-auditor resignations here; every row
   * carries `subject`, `attachment` (XML, or a ZIP of PDFs for resignations), `ixbrl` (HTML), `revision`,
   * `broadcastDateTime`. Without a symbol the feed returns the latest ~1,200 rows across the market.
   * @param {Object} [o]
   * @param {string} [o.symbol]
   * @param {string} [o.fromDate] - DD-MM-YYYY
   * @param {string} [o.toDate] - DD-MM-YYYY
   * @param {'equities'|'sme'} [o.index='equities']
   * @returns {Promise<Array>}
   */
  async getXbrlAnnouncements({ symbol, fromDate, toDate, index = 'equities' } = {}) {
    const params = { index, type: 'announcements' };
    if (symbol) params.symbol = String(symbol).toUpperCase();
    if (fromDate) params.from_date = fromDate;
    if (toDate) params.to_date = toDate;
    const res = await this.session.get('/XBRL-announcements', {
      params,
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-announcements-xbrl`,
      symbol,
      timeout: 40000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  /**
   * BRSR filings for one symbol. Rows carry `xbrlFile`, `attachmentFile`
   * (PDF), `fyFrom`, `fyTo`, `revisionDate`.
   * @param {string} symbol
   * @returns {Promise<Array>}
   */
  async getBrsrFilings(symbol, index = 'equities') {
    const upper = String(symbol).toUpperCase();
    const res = await this.session.get('/corporate-bussiness-sustainabilitiy', {
      params: { index, symbol: upper },
      referer: this._quoteReferer(upper),
      timeout: 30000,
    });
    return res.data?.data || res.data || [];
  }

  /**
   * Fetch a raw XBRL/XML document from nsearchives (no cookie warmup needed,
   * but the shared session keeps headers browser-like).
   * @param {string} url - Absolute nsearchives.nseindia.com URL.
   * @returns {Promise<string|null>}
   */
  async fetchArchiveXml(url) {
    try {
      const res = await this.session.get(url, { referer: NSE_HOME_URL, timeout: 20000 });
      return typeof res.data === 'string' ? res.data : String(res.data ?? '');
    } catch {
      return null;
    }
  }

  /**
   * Live market variations (top gainers / losers) across NSE index buckets.
   * @param {'gainers'|'loosers'} [variation='gainers'] - NSE spells losers "loosers".
   * @param {string} [exchSeg='']
   * @returns {Promise<Object>}
   */
  async getLiveVariations(variation = 'gainers', exchSeg = '') {
    const params = { index: variation };
    if (exchSeg) params.exchSeg = exchSeg;
    const res = await this.session.get('/live-analysis-variations', {
      params,
      referer: `${NSE_HOME_URL}market-data/top-gainers-losers`,
      timeout: 60000,
    });
    return res.data || {};
  }

  /**
   * Daily FII/FPI and DII cash-market activity (Rs crore) — latest session NSE has published.
   * Endpoint verified live 2026-10-10: `/api/fiidiiTradeReact` returns one row per category.
   * @returns {Promise<{date: string, fii: {buy:number,sell:number,net:number}, dii: {buy:number,sell:number,net:number}}|null>}
   */
  async getFiiDiiActivity() {
    const res = await this.session.get('/fiidiiTradeReact', {
      referer: `${NSE_HOME_URL}reports/fii-dii`,
      timeout: 20000,
    });
    return parseFiiDii(res.data);
  }

  /**
   * Corporate Actions (Dividends, Splits, Bonus, etc.)
   * @param {string} [fromDate] - DD-MM-YYYY
   * @param {string} [toDate]   - DD-MM-YYYY
   * @returns {Promise<Array>}
   */
  async getCorporateActions(fromDate, toDate) {
    const params = { index: 'equities' };
    if (fromDate && toDate) {
      params.from_date = fromDate;
      params.to_date = toDate;
    }
    const res = await this.session.get('/corporates-corporateActions', {
      params,
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-actions`,
      timeout: 30000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  /**
   * Board Meetings
   * @param {string} [fromDate] - DD-MM-YYYY
   * @param {string} [toDate]   - DD-MM-YYYY
   * @returns {Promise<Array>}
   */
  async getBoardMeetings(fromDate, toDate) {
    const params = { index: 'equities' };
    if (fromDate && toDate) {
      params.from_date = fromDate;
      params.to_date = toDate;
    }
    const res = await this.session.get('/corporate-board-meetings', {
      params,
      referer: `${NSE_HOME_URL}companies-listing/corporate-filings-board-meetings`,
      timeout: 30000,
    });
    return Array.isArray(res.data) ? res.data : res.data?.data || [];
  }

  // ── Official NSE MCP Backend (In-Memory Redis/JVM) ──────────────────────────

  /**
   * @typedef {Object} NseOhlcvCandle
   * @property {string} date - Trade date YYYY-MM-DD
   * @property {number} open - Open price
   * @property {number} high - Day high price
   * @property {number} low - Day low price
   * @property {number} close - Close / last traded price
   * @property {number} prevClose - Previous trading session close
   * @property {number} volume - Total traded share quantity
   * @property {number} totalTradedValue - Traded turnover in ₹
   * @property {string} series - Equity series (typically 'EQ')
   */

  /**
   * Daily EOD OHLCV price history for an NSE stock from the official Bhavcopy in-memory store.
   * Covers ~5,000 listed equities up to 5 years of daily bars with sub-50ms latency.
   * Sorted in ascending chronological order.
   *
   * @param {string} symbol - NSE symbol without prefix (e.g. 'RELIANCE', 'INFY')
   * @param {Object} [opts]
   * @param {number} [opts.months=3] - Lookback chunk in months (1–3 per chunk)
   * @param {string} [opts.endDate='today'] - End date YYYY-MM-DD or 'today'
   * @returns {Promise<NseOhlcvCandle[]>}
   */
  async getHistoricalOhlcv(symbol, { months = 3, endDate = 'today' } = {}) {
    const upper = String(symbol).replace(/^NSE:/i, '').trim().toUpperCase();
    const raw = await this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_stock_history', {
      symbol: upper,
      months,
      endDate,
    });
    const rows = Array.isArray(raw?.data) ? raw.data : [];
    return rows
      .map((r) => ({
        date: r.date,
        open: Number(r.open),
        high: Number(r.high),
        low: Number(r.low),
        close: Number(r.close),
        prevClose: Number(r.prevClose),
        volume: Number(r.volume),
        totalTradedValue: Number(r.totalTradedValue),
        series: r.series || 'EQ',
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Search for NSE stock symbols by company name or partial symbol.
   * @param {string} query - Keyword or partial symbol (e.g. 'ZOMATO', 'TATA')
   * @returns {Promise<{ query: string, count: number, results: Array<{ symbol: string, last_close: number, pct_change: number, last_date: string }> }>}
   */
  async searchSymbols(query) {
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'search_symbols', {
      query: String(query).trim(),
    });
  }

  /**
   * Direct symbol resolution & disambiguation from official master list.
   * Restores symbol discovery broken by NSE's retired /api/search/autocomplete route.
   * @param {string} query - Keyword or partial symbol
   * @returns {Promise<{ symbols: string[], query: string, count: number }>}
   */
  async lookupSymbol(query) {
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'nse_lookup_symbol', {
      query: String(query).trim(),
    });
  }

  /**
   * @typedef {Object} NseMarketMood
   * @property {string} date - Trade date YYYY-MM-DD
   * @property {Object} benchmarks - Close and % change for Nifty 50, Next 50, 500, Midcap 100, Smallcap 100
   * @property {{ up: number, down: number, unchanged: number, up_pct: number, reading: string, equity_indices: number }} index_breadth
   * @property {{ up: number, down: number, unchanged: number, up_pct: number, reading: string, stocks: number }} stock_breadth
   * @property {{ level: number, change_1d_pct: number, vs_1w_ago: Object, vs_1m_ago: Object, range: { min: number, max: number, mean: number, percentile: number, trading_days: number } }} india_vix
   * @property {string} method - Statistical methodology explanation
   */

  /**
   * Comprehensive market mood snapshot: official India VIX with historical percentile rank,
   * exchange-wide stock advance/decline breadth (~3,000 equities), index breadth, and benchmark changes.
   * @param {string} [date='today'] - Date YYYY-MM-DD or 'today'
   * @returns {Promise<NseMarketMood>}
   */
  async getMarketMood(date = 'today') {
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_market_mood', { date });
  }

  /**
   * Valuation ratios of an NSE equity index (P/E, P/B, Dividend Yield) with statistical range
   * over up to 60 months (percentile, min, max, median, mean).
   * @param {string} indexName - Case-insensitive index name (e.g. 'Nifty 50', 'Nifty Bank')
   * @param {Object} [opts]
   * @param {number} [opts.months=24] - Lookback window in months (1–60)
   * @param {string} [opts.date='today'] - As-of date YYYY-MM-DD or 'today'
   * @returns {Promise<Object>}
   */
  async getIndexValuation(indexName, { months = 24, date = 'today' } = {}) {
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_index_valuation', {
      indexName,
      months,
      date,
    });
  }

  /**
   * Benchmark comparison: Return, Beta, and Pearson correlation of an NSE stock vs a benchmark index
   * over a specified lookback window, adjusted for corporate actions (splits and bonus issues).
   * @param {string} symbol - NSE symbol without prefix
   * @param {Object} [opts]
   * @param {string} [opts.indexName='Nifty 50'] - Benchmark index name
   * @param {number} [opts.months=12] - Lookback window in months (1–24)
   * @param {string} [opts.date='today'] - End date YYYY-MM-DD or 'today'
   * @returns {Promise<Object>}
   */
  async getStockVsIndex(symbol, { indexName = 'Nifty 50', months = 12, date = 'today' } = {}) {
    const upper = String(symbol).replace(/^NSE:/i, '').trim().toUpperCase();
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_stock_vs_index', {
      symbol: upper,
      indexName,
      months,
      date,
    });
  }

  /**
   * Live stock price quote from the official cash-market live stream.
   * Faster and more reliable than /quote-equity (no Akamai homepage cookie warmup required).
   * @param {string} symbol - NSE symbol without prefix
   * @returns {Promise<{ updatedAt: string, stock: { symbol: string, openPrice: number, highPrice: number, lowPrice: number, lastTradedPrice: number, preClosePrice: number, change: number, perChange: number, volume: number, value: number, fiftyTwoWeekHigh: number, fiftyTwoWeekLow: number, perChange30d: number, latestTimestamp: string } }>}
   */
  async getLiveStockQuote(symbol) {
    const upper = String(symbol).replace(/^NSE:/i, '').trim().toUpperCase();
    return this.mcpSession.callTool(NseMcpSession.CMMKT_URL, 'cm_get_stock_quote', {
      symbol: upper,
    });
  }

  /**
   * @typedef {Object} NseTopMoverStock
   * @property {string} symbol - NSE equity symbol
   * @property {number} close - Closing price
   * @property {number} prev_close - Previous session close
   * @property {number} high - Session high
   * @property {number} low - Session low
   * @property {number} volume - Traded share quantity
   * @property {number} pct_change - 1-day percentage change
   */

  /**
   * @typedef {Object} NseTopMoversResponse
   * @property {string} date - Actual trade date YYYY-MM-DD
   * @property {string} requested_date - Requested date
   * @property {string} direction - 'gainers' or 'losers'
   * @property {number} count - Number of stocks returned
   * @property {NseTopMoverStock[]} stocks - Top movers sorted by % change
   */

  /**
   * Top N gaining or losing NSE stocks on a specific date from the official Bhavcopy store.
   * @param {Object} [opts]
   * @param {string} [opts.date='today'] - Date YYYY-MM-DD or 'today'
   * @param {number} [opts.n=50] - Number of stocks (1-50)
   * @param {'gain'|'loss'} [opts.direction='gain'] - 'gain' for top gainers, 'loss' for top losers
   * @returns {Promise<NseTopMoversResponse>}
   */
  async getTopMovers({ date = 'today', n = 50, direction = 'gain' } = {}) {
    const clampedN = Math.min(Math.max(1, Number(n) || 50), 50);
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_top_movers', {
      date,
      n: clampedN,
      direction,
    });
  }

  /**
   * @typedef {Object} NseTopVolumeStock
   * @property {string} symbol - NSE equity symbol
   * @property {string} series - Equity series (e.g. 'EQ')
   * @property {number} close - Closing price
   * @property {number} pct_change - 1-day percentage change
   * @property {number} volume - Traded share quantity
   * @property {number} traded_value - Traded turnover in INR
   */

  /**
   * @typedef {Object} NseTopByVolumeResponse
   * @property {string} date - Actual trade date YYYY-MM-DD
   * @property {string} requested_date - Requested date
   * @property {string} sort_by - 'volume' or 'value'
   * @property {number} count - Number of stocks returned
   * @property {NseTopVolumeStock[]} stocks - Most actively traded NSE stocks
   */

  /**
   * @typedef {Object} NseEquityBhavcopyArchive
   * @property {string} date - Trade date YYYY-MM-DD
   * @property {'udiff'|'legacy'} format - Archive schema format
   * @property {string} csvText - Extracted raw CSV text covering all NSE cash-market instruments
   */

  /**
   * Fetch and unzip the official daily NSE Equity Bhavcopy archive for `isoDate` directly from
   * `nsearchives.nseindia.com` (1 HTTP request covers all ~2,500–3,700 NSE instruments back to 1994).
   * Automatically selects UDiFF (`>= 2024-07-08`) vs Legacy `cmDDMMMYYYYbhav.csv.zip` (`< 2024-07-08`).
   *
   * @param {string} isoDate - Trade date in 'YYYY-MM-DD'
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=15000]
   * @returns {Promise<NseEquityBhavcopyArchive|null>} Null on trading holidays (404 / non-ZIP).
   */
  async getEquityBhavcopy(isoDate, { timeoutMs = 15000 } = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) {
      throw new Error(`NseClient.getEquityBhavcopy: invalid date "${isoDate}"`);
    }
    const [yyyy, mm, dd] = isoDate.split('-');
    const isUdiff = isoDate >= NSE_UDIFF_CUTOFF;
    const url = isUdiff
      ? `${NSE_ARCHIVES_BASE}/content/cm/BhavCopy_NSE_CM_0_0_0_${yyyy}${mm}${dd}_F_0000.csv.zip`
      : `${NSE_ARCHIVES_BASE}/content/historical/EQUITIES/${yyyy}/${MONTHS_UPPER[Number(mm) - 1]}/cm${dd}${MONTHS_UPPER[Number(mm) - 1]}${yyyy}bhav.csv.zip`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: NSE_HOME_URL,
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`NSE bhavcopy HTTP ${res.status} for ${isoDate}`);
        err.status = res.status;
        throw err;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
      const csvText = unzipFirstText(buf);
      return { date: isoDate, format: isUdiff ? 'udiff' : 'legacy', csvText };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Top N most actively traded NSE stocks on a specific date, sorted descending by volume or value.
   * @param {Object} [opts]
   * @param {string} [opts.date='today'] - Date YYYY-MM-DD or 'today'
   * @param {number} [opts.n=50] - Number of stocks (1-50)
   * @param {'volume'|'value'} [opts.sortBy='volume'] - Sort metric
   * @returns {Promise<NseTopByVolumeResponse>}
   */
  async getTopByVolume({ date = 'today', n = 50, sortBy = 'volume' } = {}) {
    const clampedN = Math.min(Math.max(1, Number(n) || 50), 50);
    return this.mcpSession.callTool(NseMcpSession.BHAVCOPY_URL, 'get_top_by_volume', {
      date,
      n: clampedN,
      sortBy,
    });
  }

  /**
   * Fetch NSE official daily Margin Trading Facility disclosure (`mrg_trading_DDMMYY.zip`).
   * Returns null when unpublished (HTTP 404 or non-ZIP payload).
   * @param {string} isoDate YYYY-MM-DD
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=30000]
   * @returns {Promise<Array<{symbol:string, name:string, qty:number, amtLakhs:number, amtCr:number}>|null>}
   */
  async getDailyMtf(isoDate, { timeoutMs = 30000 } = {}) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
    if (!m) throw new Error(`Invalid ISO date for NSE MTF: ${isoDate}`);
    const [, yyyy, mm, dd] = m;
    const url = `${NSE_ARCHIVES_BASE}/content/equities/mrg_trading_${dd}${mm}${yyyy.slice(2)}.zip`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: NSE_HOME_URL,
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`NSE MTF HTTP ${res.status} for ${isoDate}`);
        err.status = res.status;
        throw err;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
      const csvText = unzipFirstText(buf);
      return parseNseMtfCsv(csvText);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch NSE daily equity security list (`sec_list_DDMMYYYY.csv`) containing
   * series (`EQ`/`BE`/`BZ`/`SM`/`ST`), circuit price band (`Band`), and
   * surveillance remarks (`GSM STAGE - ...`). Returns null on HTTP 404.
   * @param {string} isoDate YYYY-MM-DD
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=15000]
   * @returns {Promise<Array<NseSecurityListEntry>|null>}
   */
  async getSecurityList(isoDate, { timeoutMs = 15000 } = {}) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
    if (!m) throw new Error(`NseClient.getSecurityList: invalid date "${isoDate}"`);
    const [, yyyy, mm, dd] = m;
    const url = `${NSE_ARCHIVES_BASE}/content/equities/sec_list_${dd}${mm}${yyyy}.csv`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: NSE_HOME_URL,
          Accept: 'text/csv,*/*',
        },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`NSE sec_list HTTP ${res.status} for ${isoDate}`);
        err.status = res.status;
        throw err;
      }
      const csvText = await res.text();
      return parseSecurityListCsv(csvText);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch NSE F&O permitted lot sizes (`fo_mktlots.csv`), returning all
   * individual equity derivative underlyings and their current-month lot size.
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=15000]
   * @returns {Promise<Array<NseFnoLotEntry>>}
   */
  async getFnoLotSizes({ timeoutMs = 15000 } = {}) {
    const url = `${NSE_ARCHIVES_BASE}/content/fo/fo_mktlots.csv`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: NSE_HOME_URL,
          Accept: 'text/csv,*/*',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        const err = new Error(`NSE fo_mktlots HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const csvText = await res.text();
      return parseFnoLotSizesCsv(csvText);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Split a single RFC-4180 CSV line respecting double-quoted fields.
 * @param {string} line
 * @returns {string[]}
 */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * @typedef {Object} NseSecurityListEntry
 * @property {string} symbol - Uppercase NSE symbol
 * @property {string} series - Trading series (`EQ`, `BE`, `BZ`, `SM`, `ST`, etc.)
 * @property {string} securityName - Company name
 * @property {string} band - Raw price band string (e.g. `'20'`, `'10'`, `'5'`, `'2'`, `'No Band'`)
 * @property {number|null} bandPct - Numeric circuit limit percentage, or `null` for `'No Band'`
 * @property {string} remarks - Surveillance/GSM remarks (e.g. `'-'` or `'GSM STAGE - II'`)
 */

/**
 * Pure parser for NSE `sec_list_DDMMYYYY.csv`.
 * @param {string} text
 * @returns {Array<NseSecurityListEntry>}
 */
function parseSecurityListCsv(text) {
  const lines = String(text || '').split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = splitCsvLine(line);
    if (cols.length < 4) continue;
    const symbol = (cols[0] || '').trim().toUpperCase();
    if (!symbol || symbol === 'SYMBOL') continue;
    const series = (cols[1] || '').trim().toUpperCase();
    const securityName = (cols[2] || '').trim();
    const band = (cols[3] || '').trim();
    const bandNum = Number(band);
    const bandPct = band !== '' && Number.isFinite(bandNum) ? bandNum : null;
    const remarks = (cols[4] || '-').trim() || '-';
    rows.push({ symbol, series, securityName, band, bandPct, remarks });
  }
  return rows;
}

/**
 * @typedef {Object} NseFnoLotEntry
 * @property {string} underlying - Company/underlying name
 * @property {string} symbol - Uppercase NSE F&O symbol
 * @property {number|null} lotSize - Nearest-month contract lot size
 */

/**
 * Pure parser for NSE `fo_mktlots.csv` (extracts individual stock derivatives).
 * @param {string} text
 * @returns {Array<NseFnoLotEntry>}
 */
function parseFnoLotSizesCsv(text) {
  const lines = String(text || '').split(/\r?\n/);
  const rows = [];
  let inIndividualSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = splitCsvLine(line).map((c) => c.trim());
    if (/^Derivatives on Individual Securities$/i.test(cols[0] || '')) {
      inIndividualSection = true;
      continue;
    }
    if (!inIndividualSection || cols.length < 3) continue;
    const symbol = (cols[1] || '').toUpperCase();
    if (!symbol || symbol === 'SYMBOL') continue;
    const firstLot = Number(cols[2]);
    rows.push({
      underlying: cols[0] || '',
      symbol,
      lotSize: cols[2] !== '' && Number.isFinite(firstLot) ? firstLot : null,
    });
  }
  return rows;
}

/**
 * Pure parser for NSE `mrg_trading_DDMMYYYY.csv`.
 * @param {string} text
 * @returns {Array<{symbol:string, name:string, qty:number, amtLakhs:number, amtCr:number}>}
 */
function parseNseMtfCsv(text) {
  const lines = String(text || '').split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const symbol = parts[0].trim().toUpperCase();
    const amtLakhs = Number(parts[parts.length - 1].trim());
    const qty = Number(parts[parts.length - 2].trim());
    const name = parts
      .slice(1, parts.length - 2)
      .join(',')
      .trim();
    if (!symbol || !Number.isFinite(qty) || !Number.isFinite(amtLakhs)) continue;
    rows.push({
      symbol,
      name,
      qty,
      amtLakhs,
      amtCr: Math.round(amtLakhs) / 100,
    });
  }
  return rows;
}

module.exports = {
  NseClient,
  parseFiiDii,
  parseNseMtfCsv,
  parseSecurityListCsv,
  parseFnoLotSizesCsv,
};
