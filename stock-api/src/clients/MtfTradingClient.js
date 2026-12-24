'use strict';

const { HttpClient } = require('../http/HttpClient');
const { sanitizeCompanyId } = require('../utils/companyId');

const MTF_TRADING_BASE_URL = 'https://mtf.trading';

/**
 * @typedef {Object} MtfTradingIndexEntry
 * @property {string} symbol
 * @property {string} name
 * @property {'NSE'|'BSE'} exchange
 * @property {string} isin
 * @property {number} record_count
 * @property {{start: string, end: string}} date_range
 * @property {number} latest_amount Amount financed in ₹ Lakhs
 * @property {number} [chunk_number]
 */

/**
 * @typedef {Object} MtfTradingSeriesRow
 * @property {string} date ISO date YYYY-MM-DD
 * @property {number} amtLakhs Amount financed in ₹ Lakhs
 * @property {number} amtCr Derived amtLakhs / 100
 * @property {number} qty Shares financed
 * @property {number|null} close Close price in ₹
 */

/**
 * @typedef {Object} MtfTradingScreenerStock
 * @property {string} symbol
 * @property {string} name
 * @property {'NSE'|'BSE'} exchange
 * @property {string} isin
 * @property {number} amount_financed Amount financed on primary exchange (₹ Lakhs)
 * @property {number} qty_financed Shares financed
 * @property {number} avg_price
 * @property {string} date ISO date YYYY-MM-DD
 * @property {number} mcap_lakhs Market capitalization in ₹ Lakhs
 * @property {number} ffmc_lakhs Free-float market capitalization in ₹ Lakhs
 * @property {number} combined_book_lakhs Combined NSE+BSE MTF book in ₹ Lakhs
 * @property {number} leverage_pct MTF as % of Market Cap
 * @property {number} ff_leverage_pct MTF as % of Free Float
 * @property {number} [change_30d_pct]
 * @property {{NSE?: Record<string, number>, BSE?: Record<string, number>}} [chg]
 * @property {{NSE?: Record<string, number>, BSE?: Record<string, number>}} [dlt]
 * @property {number} [adv] 20-day average daily volume
 * @property {number} [adto_lakhs] 20-day average daily turnover in ₹ Lakhs
 * @property {number} [days_to_cover] Combined MTF book divided by ADTO
 * @property {boolean} [is_etf]
 */

/**
 * @typedef {Object} MtfTradingScreenerSuddenChange
 * @property {string} symbol
 * @property {string} name
 * @property {'NSE'|'BSE'} exchange
 * @property {number} amount_financed
 * @property {number} previous_amount
 * @property {number} change_percent
 * @property {string} from_date
 * @property {string} to_date
 * @property {number} mcap_lakhs
 * @property {number} combined_book_lakhs
 */

/**
 * @typedef {Object} MtfTradingScreenerData
 * @property {MtfTradingScreenerStock[]} all_stocks
 * @property {MtfTradingScreenerSuddenChange[]} sudden_changes
 */

/**
 * mtf.trading client — free static JSON archive of historical NSE & BSE daily Margin Trading
 * Facility disclosures (attribution: "mtf.trading, from NSE/BSE disclosures"). See
 * docs/mtf-api-schemas.md for full response shapes.
 */
class MtfTradingClient {
  /** @param {{http?: HttpClient}} [opts] */
  constructor({ http } = {}) {
    this.http = http || new HttpClient({ timeout: 30000 });
  }

  /** Attribute outbound calls to a job for API-usage auditing (instance-scoped). */
  setJobName(jobName) {
    if (this.http && typeof this.http.setJobName === 'function') this.http.setJobName(jobName);
  }

  /**
   * Fetch the full stock index keyed by `EXCH:SYMBOL`.
   * @returns {Promise<Record<string, MtfTradingIndexEntry>>}
   */
  async getStockIndex() {
    const { data } = await this.http.get(
      `${MTF_TRADING_BASE_URL}/compressed_data/stock_index.json`
    );
    return data && typeof data === 'object' ? data : {};
  }

  /**
   * Fetch the full daily market-wide MTF screener snapshot (`all_stocks` + `sudden_changes`).
   * @returns {Promise<MtfTradingScreenerData>}
   */
  async getScreenerData() {
    const { data } = await this.http.get(
      `${MTF_TRADING_BASE_URL}/compressed_data/screener_data.json`,
      { timeout: 60000 }
    );
    return data && typeof data === 'object'
      ? {
          all_stocks: Array.isArray(data.all_stocks) ? data.all_stocks : [],
          sudden_changes: Array.isArray(data.sudden_changes) ? data.sudden_changes : [],
        }
      : { all_stocks: [], sudden_changes: [] };
  }

  /**
   * Fetch historical MTF series for one exchange + symbol (`NSE_IVALUE.json` / `BSE_IVALUE.json`).
   * @param {'NSE'|'BSE'} exchange
   * @param {string} symbol
   * @returns {Promise<MtfTradingSeriesRow[]|null>} null on 404/403
   */
  async getStockSeries(exchange, symbol) {
    const exch = String(exchange || '')
      .trim()
      .toUpperCase();
    const sym = sanitizeCompanyId(symbol);
    if (!exch || !sym) return null;
    const key = `${exch}:${sym}`.replace(/[^A-Za-z0-9_-]/g, '_');
    try {
      const { data } = await this.http.get(
        `${MTF_TRADING_BASE_URL}/compressed_data/stocks/${encodeURIComponent(key)}.json`
      );
      return parseMtfTradingPayload(data);
    } catch (err) {
      if (err.response && (err.response.status === 404 || err.response.status === 403)) return null;
      throw err;
    }
  }
}

/**
 * Pure parser for mtf.trading `{fields, data}` positional array payloads.
 * @param {{fields?: string[], data?: Array<Array<*>>}|null} payload
 * @returns {MtfTradingSeriesRow[]}
 */
function parseMtfTradingPayload(payload) {
  if (!payload || !Array.isArray(payload.fields) || !Array.isArray(payload.data)) return [];
  const ix = (name) => payload.fields.indexOf(name);
  const iDate = ix('date');
  const iAmt = ix('amount_financed');
  const iQty = ix('qty_financed');
  const iClose = ix('close');
  if (iDate < 0 || iAmt < 0 || iQty < 0) return [];
  const rows = [];
  for (const r of payload.data) {
    if (!Array.isArray(r) || !r[iDate]) continue;
    const amtLakhs = Number(r[iAmt]);
    const qty = Number(r[iQty]);
    const closeRaw = iClose >= 0 ? r[iClose] : null;
    const close = closeRaw != null && Number.isFinite(Number(closeRaw)) ? Number(closeRaw) : null;
    const safeAmt = Number.isFinite(amtLakhs) ? amtLakhs : 0;
    rows.push({
      date: String(r[iDate]),
      amtLakhs: safeAmt,
      amtCr: Math.round(safeAmt) / 100,
      qty: Number.isFinite(qty) ? qty : 0,
      close,
    });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

module.exports = {
  MtfTradingClient,
  parseMtfTradingPayload,
  MTF_TRADING_BASE_URL,
};
