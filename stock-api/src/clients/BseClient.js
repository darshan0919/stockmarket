'use strict';

const {
  bseGetText,
  bseGetJson,
  bseGetXbrlFile,
  BSE_REQUEST_TIMEOUT_MS,
} = require('../http/bseHttp');
const { unzipFirstText } = require('../utils/zipExtract');

const BSE_BHAVCOPY_BASE = 'https://www.bseindia.com/download/BhavCopy/Equity';
const BSE_UDIFF_CUTOFF = '2024-07-08';
const BSE_ISIN_CUTOFF = '2018-01-01';

/**
 * Parse BSE PeerSmartSearch HTML into autocomplete-shaped symbol objects.
 * Pure function — unit-testable without network.
 * @param {string} html
 * @returns {Array<Object>}
 */
function parseBseSmartSearchHtml(html) {
  const symbols = [];
  const itemRegex = /liclick\('(\d+)','([^']+)'\)[\s\S]*?<span>([\s\S]*?)<\/span>/gi;
  let match = itemRegex.exec(html);
  while (match) {
    const spanPlain = match[3]
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();
    const tokens = spanPlain.split(/\s+/).filter(Boolean);
    const symbol = tokens[0] || match[2].split(' ')[0];
    symbols.push({
      symbol,
      symbol_info: match[2],
      result_sub_type: 'equity',
      activeSeries: ['EQ'],
      listing_date: null,
      bse_scrip_code: match[1],
    });
    match = itemRegex.exec(html);
  }
  return symbols;
}

/**
 * BSE client — primarily price-action (traded/deliverable quantity, delivery %,
 * live quote header) plus symbol lookup, but no hard ownership boundary: BSE's
 * announcement feed is added here too since it's the most reliable source of
 * exact (millisecond) event timestamps (verified 10-Jul-2026, see
 * {@link BseClient#getAnnouncements}). Stockscans remains the fallback for
 * anything BSE/NSE don't expose reliably (see also symbol-search note below).
 *
 * Reliability note (verified 10-Jul-2026): `getScripCode`/`smartSearch`
 * (PeerSmartSearch) work reliably and should be preferred over NSE's search
 * (which 404s — see NseClient) — this is the historical reason symbol lookup
 * fell back to Stockscans in some flows; BSE search removes that need.
 */
class BseClient {
  /**
   * Resolve a BSE scrip code for an NSE/BSE symbol via smart search.
   * @param {string} symbol
   * @returns {Promise<string|null>}
   */
  async getScripCode(symbol) {
    try {
      const normalized = symbol.trim().toUpperCase();
      const { data } = await bseGetText('PeerSmartSearch/w', {
        params: { Type: 'SS', text: normalized },
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      const html = String(data).replaceAll('&nbsp;', ' ');
      const symbols = parseBseSmartSearchHtml(html);
      const exact = symbols.find((item) => item.symbol?.toUpperCase() === normalized);
      if (exact?.bse_scrip_code) return exact.bse_scrip_code;

      const regex = new RegExp(`<strong>${normalized}<\\/strong>\\s+\\w+\\s+(\\d+)`);
      const m = html.match(regex);
      return m?.[1] || null;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('BSE getScripCode failed:', error.message);
      return null;
    }
  }

  /**
   * Smart search (also used as a fallback for symbol resolution).
   * @param {string} query
   * @returns {Promise<{ symbols: Array<Object> }>}
   */
  async smartSearch(query) {
    const { data } = await bseGetText('PeerSmartSearch/w', {
      params: { Type: 'SS', text: query },
      timeout: BSE_REQUEST_TIMEOUT_MS,
    });
    return { symbols: parseBseSmartSearchHtml(String(data || '')) };
  }

  /**
   * Delivery / position data for a BSE-listed stock: trade date, qty traded,
   * deliverable qty, delivery %.
   * @param {string|number} scripCode
   * @returns {Promise<{tradeDate: string|null, qtyTraded: number, deliverableQty: number, deliveryPct: number}|null>}
   */
  async getSecurityPosition(scripCode) {
    try {
      const raw = await bseGetJson('SecurityPosition/w', {
        params: { quotetype: 'EQ', scripcode: String(scripCode) },
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const clean = (val) => parseFloat(String(val ?? '0').replace(/,/g, '')) || 0;
      return {
        tradeDate: data.TradeDate || null,
        qtyTraded: clean(data.QtyTraded),
        deliverableQty: clean(data.DeliverableQty),
        deliveryPct: clean(data.PcDQ_TQ),
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`BSE getSecurityPosition failed for scrip ${scripCode}:`, error.message);
      return null;
    }
  }

  /**
   * Live quote header (LTP, change, company name).
   * @param {string|number} scripCode
   * @returns {Promise<Object>}
   */
  async getQuoteHeader(scripCode) {
    return bseGetJson('getScripHeaderData/w', {
      params: { Market: 'EQ', scripcode: scripCode },
      timeout: BSE_REQUEST_TIMEOUT_MS,
    });
  }

  /**
   * Bulk or block deals for a date range.
   * Endpoint verified 04-Jul-2026: BulkDealData_ng/w?DealType=1|2&sc_code=&FDate=&TDate=
   * (DealType 1 = bulk, 2 = block; dates DD/MM/YYYY; discovered from
   * www.bseindia.com Angular bundle main-NDJVSDUL.js.)
   * Response: { Table: [{ DEAL_DATE, SCRIP_CODE, scripname, CLIENT_NAME,
   * TRANSACTION_TYPE ('B'|'S'), QUANTITY, PRICE }] } — value = QUANTITY × PRICE.
   * @param {'bulk'|'block'} dealType
   * @param {string} fromDate - DD/MM/YYYY
   * @param {string} toDate   - DD/MM/YYYY
   * @returns {Promise<Array>}
   */
  async getBulkBlockDeals(dealType, fromDate, toDate) {
    const res = await bseGetJson('BulkDealData_ng/w', {
      params: {
        DealType: dealType === 'block' ? '2' : '1',
        sc_code: '',
        FDate: fromDate,
        TDate: toDate,
      },
      timeout: BSE_REQUEST_TIMEOUT_MS,
    });
    return res?.Table || [];
  }

  /**
   * Financial-result filings with XBRL file names for one scrip (history back to
   * about FY2017-18). Rows: `{ quarter_code, XMLName, Consol_XMLName, DT_TM,
   * audited, Industry_name }`. Throws on transport errors so callers can fall
   * back to PDF and log ENDPOINT_CHANGE.
   * @param {string|number} scripCode
   * @returns {Promise<Array>}
   */
  async getResultXbrlRows(scripCode) {
    const res = await bseGetJson('Corp_FinanceResult_ng_new/w', {
      params: { SCRIP_CD: scripCode, FlagDur: 7, HFQ: '', ISUBGROUP_CODE: '', segment: 'C' },
      timeout: BSE_REQUEST_TIMEOUT_MS,
    });
    return Array.isArray(res) ? res : res?.Table || res?.Data || [];
  }

  /**
   * BSE XBRL-filings index by category flag (PIT, shareholding, voting results,
   * governance, BRSR, credit rating, Reg-30 events). NOTE: Flag 22 ("Financial
   * Results") is empty, use {@link BseClient#getResultXbrlRows} for results.
   * @param {number} flag - Category flag from the BSE XBRL-filings page.
   * @param {string} fromDate - YYYY/M/D
   * @param {string} toDate - YYYY/M/D
   * @param {string|number} [scripCode='']
   * @returns {Promise<Array>}
   */
  async getXbrlFilings(flag, fromDate, toDate, scripCode = '') {
    const res = await bseGetJson('GetCorXbrlDetails_ng/w', {
      params: { Flag: flag, scripcode: scripCode, fromdate: fromDate, todate: toDate },
      timeout: BSE_REQUEST_TIMEOUT_MS,
    });
    return Array.isArray(res) ? res : res?.Table || res?.Data || [];
  }

  /**
   * Download a raw BSE XBRL/iXBRL file.
   * @param {string} fileName - Value of `XMLName`/`Consol_XMLName`.
   * @returns {Promise<string>}
   */
  async fetchXbrlFile(fileName) {
    return bseGetXbrlFile(fileName);
  }

  /**
   * Insider (PIT Reg 7(2)) trades from BSE API (InsiderTrade15/w).
   * @param {string} fromDate - DD/MM/YYYY
   * @param {string} toDate - DD/MM/YYYY
   * @returns {Promise<Array>}
   */
  async getInsiderFilings(fromDate, toDate) {
    try {
      const res = await bseGetJson('InsiderTrade15/w', {
        params: { fromdt: fromDate, todt: toDate, pageno: 1, scripcode: '' },
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      return res?.Table || [];
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('BSE getInsiderFilings failed:', error.message);
      return [];
    }
  }

  /**
   * Corporate Actions (Dividends, Splits, Bonus, etc.)
   * @param {string} [fromDate] - DD/MM/YYYY
   * @param {string} [toDate]   - DD/MM/YYYY
   * @returns {Promise<Array>}
   */
  async getCorporateActions(fromDate, toDate) {
    try {
      const params = { scripcode: '' };
      if (fromDate && toDate) {
        params.FDate = fromDate;
        params.TDate = toDate;
      }
      const res = await bseGetJson('CorpAction/w', {
        params,
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      return res?.Table || [];
    } catch (error) {
      console.warn('BSE getCorporateActions failed:', error.message);
      return [];
    }
  }

  /**
   * Board Meetings
   * @param {string} [fromDate] - DD/MM/YYYY
   * @param {string} [toDate]   - DD/MM/YYYY
   * @returns {Promise<Array>}
   */
  async getBoardMeetings(fromDate, toDate) {
    try {
      const params = { scripcode: '' };
      if (fromDate && toDate) {
        params.FDate = fromDate;
        params.TDate = toDate;
      }
      const res = await bseGetJson('BoardMeeting/w', {
        params,
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      return res?.Table || [];
    } catch (error) {
      console.warn('BSE getBoardMeetings failed:', error.message);
      return [];
    }
  }

  /**
   * Corporate announcements (results, concalls, order wins, press releases, etc.)
   * with millisecond-precision timestamps.
   * Endpoint verified live 10-Jul-2026: AnnSubCategoryGetData/w — confirmed for
   * TCS (results at 2026-07-09T15:56:53, concall recording at 22:21:12).
   * NOTE: this endpoint reliably returns data only when scoped to a single
   * `scripcode` — unscoped/date-range-only queries returned `{}` in testing, so
   * loop per-scripcode rather than pulling the market-wide daily feed.
   * Row fields of interest: NEWSSUB (headline), CATEGORYNAME/SUBCATNAME (filter
   * on these, e.g. "Result", "Company Update" + NEWSSUB match for concall),
   * DissemDT (canonical event timestamp, ISO with milliseconds),
   * News_submission_dt (submission time, ~1s earlier).
   * @param {string|number} scripCode - BSE scrip code (from getScripCode).
   * @param {string} fromDate - YYYYMMDD
   * @param {string} toDate   - YYYYMMDD
   * @param {Object} [opts]
   * @param {string} [opts.category='-1']
   * @param {string} [opts.subcategory='-1']
   * @param {number} [opts.pageNo=1]
   * @returns {Promise<Array>}
   */
  async getAnnouncements(
    scripCode,
    fromDate,
    toDate,
    { category = '-1', subcategory = '-1', pageNo = 1 } = {}
  ) {
    try {
      const res = await bseGetJson('AnnSubCategoryGetData/w', {
        params: {
          pageno: pageNo,
          strCat: category,
          subcategory,
          strPrevDate: fromDate,
          strToDate: toDate,
          strSearch: 'P',
          strScrip: String(scripCode),
          strType: 'C',
        },
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      return res?.Table || [];
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`BSE getAnnouncements failed for scrip ${scripCode}:`, error.message);
      return [];
    }
  }

  /**
   * @typedef {Object} BseSastAnnouncement
   * @property {number} SCRIP_CD - BSE scrip code
   * @property {string} SLONGNAME - Company long name
   * @property {string} SUBCATNAME - Subcategory name (e.g. 'Disclosures under Reg. 29(2) of SEBI (SAST) Regulations, 2011')
   * @property {string} HEADLINE - Headline text containing acquirer/seller details
   * @property {string} NEWSSUB - Subject line
   * @property {string} DissemDT - Canonical event dissemination timestamp (ISO)
   * @property {string|null} ATTACHMENTNAME - Attachment PDF filename
   * @property {string|null} NSURL - BSE stock URL
   * @property {number} TotalPageCnt - Total available pages for this query
   */

  /**
   * Market-wide SAST / Takeover announcements from BSE (AnnSubCategoryGetData/w).
   * Unscoped across all BSE-listed scrips when strScrip is empty.
   * Discovered 17-Sep-2026: category 'Insider Trading / SAST' returns all Reg 29/31/10 disclosures.
   * @param {string} fromDate - YYYYMMDD
   * @param {string} toDate   - YYYYMMDD
   * @param {Object} [opts]
   * @param {number} [opts.pageNo=1]
   * @returns {Promise<BseSastAnnouncement[]>}
   */
  async getSastAnnouncements(fromDate, toDate, { pageNo = 1 } = {}) {
    try {
      const res = await bseGetJson('AnnSubCategoryGetData/w', {
        params: {
          pageno: pageNo,
          strCat: 'Insider Trading / SAST',
          subcategory: '-1',
          strPrevDate: fromDate,
          strToDate: toDate,
          strSearch: 'P',
          strScrip: '',
          strType: 'C',
        },
        timeout: BSE_REQUEST_TIMEOUT_MS,
      });
      const rows = res?.Table || [];
      // Filter for SAST/Takeover regulations, suppressing generic trading window closures
      return rows.filter((r) =>
        /Reg\.\s*(?:29|31|10)|sast|takeover/i.test(r.SUBCATNAME || r.NEWSSUB || '')
      );
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('BSE getSastAnnouncements failed:', error.message);
      return [];
    }
  }

  /**
   * @typedef {Object} BseEquityBhavcopyArchive
   * @property {string} date - Trade date YYYY-MM-DD
   * @property {'udiff'|'isin'|'legacy'} format - Archive schema format
   * @property {string} csvText - Extracted raw CSV text covering all ~4,400–5,100 BSE instruments
   */

  /**
   * Fetch (and unzip when applicable) the official daily BSE Equity Bhavcopy archive for `isoDate`
   * directly from `bseindia.com/download/BhavCopy/Equity/` (covers 2006–present; 1 request/day).
   * Uses `fetch` (undici) to tolerate BSE's malformed HTTP response headers.
   *
   * @param {string} isoDate - Trade date in 'YYYY-MM-DD'
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=15000]
   * @returns {Promise<BseEquityBhavcopyArchive|null>} Null on trading holidays (404 / HTML page).
   */
  async getEquityBhavcopy(isoDate, { timeoutMs = 15000 } = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) {
      throw new Error(`BseClient.getEquityBhavcopy: invalid date "${isoDate}"`);
    }
    const [yyyy, mm, dd] = isoDate.split('-');
    const yy = yyyy.slice(2);
    let format = 'legacy';
    let url = `${BSE_BHAVCOPY_BASE}/EQ${dd}${mm}${yy}_CSV.ZIP`;

    if (isoDate >= BSE_UDIFF_CUTOFF) {
      format = 'udiff';
      url = `${BSE_BHAVCOPY_BASE}/BhavCopy_BSE_CM_0_0_0_${yyyy}${mm}${dd}_F_0000.CSV`;
    } else if (isoDate >= BSE_ISIN_CUTOFF) {
      format = 'isin';
      url = `${BSE_BHAVCOPY_BASE}/EQ_ISINCODE_${dd}${mm}${yy}.zip`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: 'https://www.bseindia.com/',
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`BSE bhavcopy HTTP ${res.status} for ${isoDate}`);
        err.status = res.status;
        throw err;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (format === 'udiff') {
        const csvText = buf.toString('utf8');
        if (!csvText.startsWith('TradDt,')) return null; // BSE serves HTML on holidays
        return { date: isoDate, format, csvText };
      }
      if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
      const csvText = unzipFirstText(buf);
      if (!csvText.startsWith('SC_CODE,')) return null;
      return { date: isoDate, format, csvText };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch BSE official daily Margin Trading Facility disclosure (`MarginTrading_DDMMYYYY.csv`).
   * Returns null when unpublished (HTTP 404 or HTML error body).
   * @param {string} isoDate YYYY-MM-DD
   * @param {Object} [opts]
   * @param {number} [opts.timeoutMs=30000]
   * @returns {Promise<Array<{name:string, isin:string, qty:number, amtLakhs:number, amtCr:number}>|null>}
   */
  async getDailyMtf(isoDate, { timeoutMs = 30000 } = {}) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
    if (!m) throw new Error(`Invalid ISO date for BSE MTF: ${isoDate}`);
    const [, yyyy, mm, dd] = m;
    const url = `https://www.bseindia.com/downloads/Margin/MarginTrading_${dd}${mm}${yyyy}.csv`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          Referer: 'https://www.bseindia.com/',
          Accept: '*/*',
        },
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        const err = new Error(`BSE MTF HTTP ${res.status} for ${isoDate}`);
        err.status = res.status;
        throw err;
      }
      const text = await res.text();
      if (!text || /^\s*</.test(text)) return null;
      return parseBseMtfCsv(text);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Pure parser for BSE `MarginTrading_DDMMYYYY.csv` (`Name,ISIN,Qty,AmtLakhs`).
 * Handles optional header lines and commas inside company names by indexing from the right.
 * @param {string} text
 * @returns {Array<{name:string, isin:string, qty:number, amtLakhs:number, amtCr:number}>}
 */
function parseBseMtfCsv(text) {
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const amtLakhs = Number(parts[parts.length - 1].trim());
    const qty = Number(parts[parts.length - 2].trim());
    const isin = parts[parts.length - 3].trim().toUpperCase();
    const name = parts
      .slice(0, parts.length - 3)
      .join(',')
      .trim();
    if (!/^IN[A-Z0-9]{10}$/.test(isin) || !Number.isFinite(qty) || !Number.isFinite(amtLakhs)) {
      continue;
    }
    rows.push({
      name,
      isin,
      qty,
      amtLakhs,
      amtCr: Math.round(amtLakhs) / 100,
    });
  }
  return rows;
}

module.exports = { BseClient, parseBseSmartSearchHtml, parseBseMtfCsv };
