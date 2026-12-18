#!/usr/bin/env node
'use strict';

/**
 * gainersScanner.js — Node port of gainers_scanner.py (task: daily-gainers-signal).
 *
 * Pre-computes all deterministic inputs for the daily gainers prompt:
 *   1. Top 50 gainers (Stockscans scan)              → @stock/api StockscansClient
 *   2. Quality filters (mcap / delivery / retail)
 *   3. 14-day announcements (batched; only the last 7d feed scoring — see
 *      announcementCutoffMs)
 *   4. Industry-breadth scans
 *   5. Price history + price-action signals          → StockscansClient.ohlcv(tf=1h)
 *   6. Per-symbol delivery: NSE live + BSE position   → NseClient / BseClient
 *   7. Write daily_gainers/{date}_gainers_raw.json and print JSON to stdout
 *
 * The inlined NSE/BSE/Stockscans HTTP that the Python carried is gone — all upstream
 * access now goes through @stock/api (Stockscans = fundamentals/prices; NSE/BSE =
 * price-action delivery). Behaviour is preserved; pure analytics are byte-parity
 * with the Python on non-boundary inputs (see rounding note below).
 *
 * Usage: node gainersScanner.js [--date YYYY-MM-DD] [--env-file <path>]
 */

const fs = require('fs');
const path = require('path');
const { stockscans, nse, bse, S3_BASE_URL } = require('@stock/api');
const taxonomy = require('./lib/announcementTaxonomy');
const { argValue } = require('./lib/env');
const apiUsageTracker = require('./lib/apiUsageTracker');
const { notifyAndRecordFailure, runMainWithFailureReport } = require('./lib/jobFailureTracker');
const StorageService = require('@stock/cloud-utils').StorageService;
const docExtracts = require('./lib/docExtracts');
// Lazy/late require of watchlistInsights' readOrFetchPdfMeta — see
// classifyAnnouncementsByContent for why this is required inside the function
// rather than at module load (avoids paying watchlistInsights.js's own
// module-init cost for callers of this file that never classify by content,
// e.g. unit tests that stub the network layer entirely).
const dbV2 = require('./lib/db');
const companyMaster = require('./lib/companyMaster');
const { sanitizeCompanyId } = require('@stock/api/utils/companyId');
const { mapWithConcurrency } = require('@stock/api/utils/concurrency');

// Data Ecosystem v2: raw scans → data/runs/, scrip cache → data/cache/ (both
// via StorageService); classified signals → events collection (gainersClassifier).
const OUTPUT_DIR = path.join(dbV2.dataRoot(), 'runs');
const PRICE_HISTORY_CANDLES = 65;
const RATIOS_SCAN_ID = '7f7e2d4044f428e69254ce31';
// Size of the gainers universe pulled each run. Override via `--top-n <n>` (see main()
// below) — e.g. a one-off "top 100 gainers" ask no longer needs a new script.
const DEFAULT_TOP_N = 50;

const QUALITY_FILTERS = {
  min_market_cap_cr: 300,
  min_delivery_value_cr: 5,
  min_retail_stake_value_cr: 50,
};

const NOISE_KEYWORDS = [
  'closure of trading window',
  'code of conduct',
  'scrutinizer',
  'regulation 47',
  'saksham niveshak',
  'brsr',
  'book closure',
  'corrigendum',
  'cut off date',
  'allotment of esop',
  'allotment of esps',
  'iepf',
  'unclaimed dividend',
  'regulation 74',
  'regulation 57',
  '100 day campaign',
];

// Materiality is no longer a flat keyword list local to this file — it comes from
// lib/announcementTaxonomy.js, which both this scanner and watchlistInsights.js
// share. See that module for why the old boolean was replaced by a
// STRONG/SUPPORTING/ROUTINE strength.

// Delivery thresholds. `high_delivery` (≥50%) is the classic "most of today's
// volume was actually delivered, not intraday churn" flag. DECENT_DELIVERY_PCT is
// the lower bar used for the sector-cluster test: a cluster is only interesting if
// its members are being bought with conviction, not just gapping together.
const HIGH_DELIVERY_PCT = 50;
const DECENT_DELIVERY_PCT = 40;

// ── Pure helpers (exported for parity tests) ──────────────────────────────────

/** round(x, n) — half-up (Python uses half-to-even; differs only on exact .5 ulps). */
function roundTo(x, n) {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  const f = 10 ** n;
  return Math.round(x * f) / f;
}

/** YYYYMM of the last month of the date's quarter. */
function quarterDate(d) {
  const end = {
    0: '03',
    1: '03',
    2: '03',
    3: '06',
    4: '06',
    5: '06',
    6: '09',
    7: '09',
    8: '09',
    9: '12',
    10: '12',
    11: '12',
  };
  return `${d.getUTCFullYear()}${end[d.getUTCMonth()]}`;
}

/** Most recent weekday strictly before `today`. */
function lastTradingDay(today) {
  const d = new Date(today.getTime());
  d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

/**
 * "Today" as an IST calendar date (returned as a UTC-midnight Date, same shape
 * `--date YYYY-MM-DD` produces) — NOT `new Date()`'s UTC calendar day. The market
 * runs on IST; using the raw UTC day is wrong for ~5.5 hours of every day (any run
 * between 18:30 and 23:59 UTC is already past midnight IST), which silently
 * resolves `lastTradingDay` one day too far back.
 */
function istToday(now = new Date()) {
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

/** IST hour-of-day (0-23) for `now`. */
function istHour(now = new Date()) {
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.getUTCHours();
}

/**
 * NSE/BSE close at 15:30 IST; the scan/delivery/announcement APIs this scanner
 * reads from settle a couple of hours after that. Before this hour on a trading
 * day, that day's own session isn't out yet.
 */
const DATA_SETTLED_IST_HOUR = 18; // 6 PM IST

/**
 * Resolves the market date `main()` should scan for, given `now`. This is the
 * one function both gainers-signal (default 8 AM run) and volume-rocketing
 * (chained after it) should call — every other date helper here is a pure
 * building block for this one.
 *
 * Before market close + settlement on a trading day (the 8 AM default run is
 * always in this window), today's own session has no data yet, so this falls
 * back to `lastTradingDay`. At/after `DATA_SETTLED_IST_HOUR` on a trading day
 * — e.g. a manual re-run late in the evening — today IS the market date;
 * `lastTradingDay` was previously used unconditionally here, which meant an
 * 11 PM IST run on a Monday silently reported Friday's data as "today's"
 * signal instead of Monday's.
 *
 * NOTE: this only skips weekends, not exchange holidays (Diwali, Republic
 * Day, etc.) — there is no holiday calendar wired in yet, so a run on an NSE
 * holiday will still incorrectly treat that day as tradable. Flagged, not
 * fixed, here — a future fix needs a holiday source, not just more date math.
 * A holiday source now exists: `lib/tradingCalendar.js` (built 2026-08-23 for
 * `postCloseScanInsights.js`'s identical gap) fetches+caches NSE's public
 * holiday-master API and exposes `isTradingDay`/`lastTradingDayOnOrBefore`.
 * Wiring it in here would require making `resolveMarketDate` (and its
 * caller) async — not done as part of that fix since it was scoped to
 * post-close-scan-insights only; reuse it here rather than re-deriving a
 * second holiday calendar if/when this gets prioritized.
 */
function resolveMarketDate(today, now = new Date()) {
  const isWeekday = today.getUTCDay() !== 0 && today.getUTCDay() !== 6;
  if (isWeekday && istHour(now) >= DATA_SETTLED_IST_HOUR) return today;
  return lastTradingDay(today);
}

function pick(raw, ...keys) {
  for (const k of keys) {
    const v = raw[k];
    if (v !== undefined && v !== null) return v;
  }
  return null;
}

function toFloat(v, dflt = 0) {
  const n = parseFloat(v);
  return Number.isNaN(n) ? dflt : n;
}

/** Extract canonical fields from a scan row regardless of key casing. */
function normaliseGainer(raw) {
  // Sanitize at ingestion — the earliest point a companyId enters this
  // pipeline. Raw NSE/BSE scan rows sometimes carry a dash-separated trading
  // series suffix (e.g. "SOMECO-BE", "SOMECO-SM") that isn't part of the
  // company's identity; left in, it breaks company-master lookups, Stockscans
  // API calls, and stockscans.in URLs for the rest of this gainer's lifetime
  // in the pipeline. See stock-api/src/utils/companyId.js.
  const ticker = sanitizeCompanyId(
    String(
      pick(raw, 'companyId', 'ticker', 'nse_code', 'symbol', 'Ticker', 'NSE Code') || ''
    ).trim()
  );
  return {
    ticker,
    company_id: ticker,
    name: pick(raw, 'Name', 'name', 'company_name', 'companyName') || ticker,
    industry: pick(raw, 'Industry', 'industry', 'industryName') || 'Unknown',
    sector: pick(raw, 'Sector', 'sector', 'sectorName') || 'Unknown',
    return_1d: toFloat(
      pick(raw, 'Returns 1D', 'return_1d', 'returnOneDay', '1DReturn', 'priceChangePct')
    ),
    market_cap_cr: toFloat(pick(raw, 'Market Capitalization', 'market_cap', 'marketCap', 'mcap')),
    close_price: toFloat(pick(raw, 'Close', 'close', 'lastPrice', 'price')),
    // Price To Earnings — column 7 of the `ratiosType: 'Default'` scan table
    // (docs/stockscans-api-schemas.md), already present in every `raw` row
    // fetchTopGainers/fetchVolumeRocketing pull via runScan; just never picked
    // out before. null (never 0/dflt) for a loss-making or unavailable company —
    // a missing P/E must render as "—" downstream, not as a fabricated 0.
    pe_ratio: (() => {
      const v = pick(raw, 'Price To Earnings', 'price_to_earnings', 'pe_ratio', 'PE');
      return v === null || v === undefined || v === '' || v === '-' ? null : toFloat(v, null);
    })(),
    // Days From Result — column 9 of the `ratiosType: 'Default'` scan table
    // (docs/stockscans-api-schemas.md). Positive/zero = days until upcoming result
    // (pre-earnings accumulation window); negative = days since past result.
    days_from_result: (() => {
      const v = pick(raw, 'Days From Result', 'days_from_result', 'daysFromResult');
      return v === null || v === undefined || v === '' || v === '-' ? null : toFloat(v, null);
    })(),
    next_result_date: pick(raw, 'Next Result Date', 'next_result_date', 'nextResultDate') || null,
    last_result_date: pick(raw, 'Last Result Date', 'last_result_date', 'lastResultDate') || null,
    raw,
  };
}

/**
 * Tag (never DROP) announcements matching NOISE_KEYWORDS — pure administrative
 * boilerplate (trading-window closure, IEPF unclaimed dividend, ESOP allotment,
 * scrutinizer reports, corrigenda) that exchanges mandate regardless of any
 * business event. This used to `.filter()` these out entirely before anyone
 * ever saw them — a title/description-based exclusion of exactly the kind that
 * caused real triggers (debt clearance, showroom rollout, monthly sales) to
 * disappear on 2026-09-04. Fixed: every announcement stays in the list and in
 * `announcements_recent_14d`; `noiseFlagged` only skips it from the PDF-fetch
 * queue below (§classifyAnnouncementsByContent) as a cost optimisation, on the
 * theory that these specific keyword hits describe filing TYPES with no
 * document content to read (a trading-window-closure notice has no PDF body
 * worth parsing) rather than a judgment about what the filing MEANS. If any of
 * these keywords turns out to have false-positived on a real event, that is
 * now visible in the data (`noiseFlagged: true` on a real entry) instead of
 * silently vanishing — flag it and the keyword list should be tightened.
 */
function filterNoise(anns) {
  return anns.map((a) => {
    const combined = `${a.subject} ${a.description}`.toLowerCase();
    const noiseFlagged = NOISE_KEYWORDS.some((kw) => combined.includes(kw));
    return { ...a, noiseFlagged };
  });
}

function sectorBreadth(companies) {
  const rets = companies.map((c) => c.return_1d).filter((r) => r !== null && r !== undefined);
  if (rets.length === 0) return {};
  const up = rets.filter((r) => r > 0.5).length;
  const down = rets.filter((r) => r < -0.5).length;
  const avg = roundTo(rets.reduce((s, r) => s + r, 0) / rets.length, 2);
  return {
    total: rets.length,
    up_count: up,
    down_count: down,
    pct_up: roundTo((up / rets.length) * 100, 1),
    avg_return_1d: avg,
    broad_move: up / rets.length >= 0.5,
  };
}

/** Compute price-action metrics from OHLCV candles (list-of-dicts). */
function priceActionSignals(candles) {
  if (!candles || candles.length === 0) return { error: 'no data' };
  if (candles[0]._error) return { error: candles[0]._error };

  const fnum = (c, ...keys) => {
    for (const k of keys) {
      const v = c[k];
      if (v !== undefined && v !== null) {
        const n = parseFloat(v);
        if (!Number.isNaN(n)) return n;
      }
    }
    return null;
  };
  const closes = candles.map((c) => fnum(c, 'close', 'c', 'Close')).filter(Boolean);
  const _volumes = candles.map((c) => fnum(c, 'volume', 'v', 'Volume')).filter(Boolean);
  const highs = candles.map((c) => fnum(c, 'high', 'h', 'High')).filter(Boolean);
  const lows = candles.map((c) => fnum(c, 'low', 'l', 'Low')).filter(Boolean);
  if (closes.length === 0) return { error: 'empty candles' };

  const cp = closes[closes.length - 1];
  const prev = closes.length >= 2 ? closes[closes.length - 2] : null;
  const h52 = highs.length ? Math.max(...highs) : null;
  const l52 = lows.length ? Math.min(...lows) : null;
  const pctFromHigh = h52 ? roundTo(((cp - h52) / h52) * 100, 2) : null;
  const pctFromLow = l52 ? roundTo(((cp - l52) / l52) * 100, 2) : null;
  const nearBreakout = pctFromHigh !== null && Math.abs(pctFromHigh) <= 2.0;

  const closes20 = closes.slice(-20);
  const h20 = Math.max(...closes20);
  const l20 = Math.min(...closes20);
  const pctInRange20 = h20 !== l20 ? roundTo(((cp - l20) / (h20 - l20)) * 100, 1) : 50.0;

  const supportCandidates = lows.length ? [...lows.slice(-10)].sort((a, b) => a - b) : [];
  const supportLevel = supportCandidates.length ? roundTo(supportCandidates[0], 2) : null;
  const pctAboveSupport = supportLevel
    ? roundTo(((cp - supportLevel) / supportLevel) * 100, 2)
    : null;

  // Long-MA trend. The candle window is PRICE_HISTORY_CANDLES (65) sessions, so a
  // true 200-DMA isn't computable here; we use the longest MA the window supports
  // and name the field for what it actually is (`above_long_ma` / `long_ma_days`)
  // rather than mislabelling a 60-day mean as a 200-DMA.
  const longMaDays = Math.min(60, closes.length);
  const longMa = longMaDays
    ? closes.slice(-longMaDays).reduce((s, c) => s + c, 0) / longMaDays
    : null;

  // Wilder RSI(14) over closes. Reported so the classifier can flag exhaustion —
  // a +12% day on RSI 85 is a very different proposition from one on RSI 55.
  const rsi = computeRsi(closes, 14);

  return {
    close: roundTo(cp, 2),
    prev_close: prev ? roundTo(prev, 2) : null,
    high_in_window: h52 ? roundTo(h52, 2) : null,
    low_in_window: l52 ? roundTo(l52, 2) : null,
    pct_from_window_high: pctFromHigh,
    pct_from_window_low: pctFromLow,
    near_high_breakout: nearBreakout,
    pct_in_20d_range: pctInRange20,
    support_level_10d: supportLevel,
    pct_above_support: pctAboveSupport,
    candle_window_days: closes.length,
    // ── Derived booleans consumed by gainersClassifier ────────────────────────
    // `vol_spike` / `vol_ratio` used to be derived from this function's own
    // 20-day OHLCV volume window. As of 2026-09-22 they are populated
    // downstream instead, from `vol_ratio_30d` (NSE `getPriceVolumeDeliverable`
    // — see attachVolumeDeliveryRatios30d) once that fetch completes for a
    // ticker — a real per-symbol delivery history rather than a total-volume
    // proxy aggregated from hourly OHLCV. They default to `null`/`false` here
    // and are overwritten in place for every ticker the 30d fetch covers
    // (NSE-listed, quality-filtered). A ticker with no 30d data (BSE-only, or
    // the fetch failed) keeps `vol_spike: false` / `vol_ratio: null` rather
    // than silently reviving the old OHLCV estimate — "unmeasured" must never
    // read as "measured and flat".
    vol_spike: false,
    vol_ratio: null,
    breakout_52w: nearBreakout,
    long_ma: longMa !== null ? roundTo(longMa, 2) : null,
    long_ma_days: longMaDays || null,
    above_long_ma: longMa !== null ? cp > longMa : null,
    rsi,
  };
}

/** Wilder's RSI. Returns null when there aren't enough closes for a full period. */
function computeRsi(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < closes.length; i += 1) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return roundTo(100 - 100 / (1 + rs), 1);
}

/** Apply the four StockTable quality filters. Returns { passed, excluded }. */
function applyQualityFilters(gainers, deliveryMap) {
  const f = QUALITY_FILTERS;
  const passed = [];
  const excluded = [];
  for (const g of gainers) {
    const reasons = [];
    const deliv = deliveryMap[g.ticker] || {};
    const mcap = g.market_cap_cr;
    const retail = g.retail_holding_pct;
    const dvc = deliv.deliv_value_cr;
    g.delivery_value_cr = dvc !== null && dvc !== undefined ? roundTo(dvc, 2) : null;

    if (mcap !== null && mcap !== undefined && mcap < f.min_market_cap_cr) {
      reasons.push(`mcap ${mcap.toFixed(0)} Cr < ${f.min_market_cap_cr} Cr`);
    }
    if (dvc !== null && dvc !== undefined && dvc < f.min_delivery_value_cr) {
      reasons.push(`delivery_value ${dvc.toFixed(2)} Cr < ${f.min_delivery_value_cr} Cr`);
    }
    if (mcap !== null && mcap !== undefined && retail !== null && retail !== undefined) {
      const stake = (mcap * retail) / 100;
      if (stake < f.min_retail_stake_value_cr) {
        reasons.push(
          `retail_stake_value ${stake.toFixed(0)} Cr < ${f.min_retail_stake_value_cr} Cr`
        );
      }
    }
    if (reasons.length) {
      g.exclusion_reasons = reasons;
      excluded.push(g);
    } else {
      passed.push(g);
    }
  }
  return { passed, excluded };
}

/** Derive NSE delivery dict from a getSymbolData() equityResponse object. */
function deriveNseDelivery(symbolData) {
  const ti = (symbolData && symbolData.tradeInfo) || {};
  const dper = toFloat(ti.deliveryToTradedQuantity);
  const trdQty = toFloat(ti.totalTradedVolume);
  const delivQty = Math.round((trdQty * dper) / 100);
  const trdValCr = toFloat(ti.totalTradedValue) / 1e7;
  const delivValCr = roundTo((trdValCr * dper) / 100, 2);
  return {
    available: true,
    source: 'nse_api',
    deliv_per: roundTo(dper, 2),
    trd_qty: trdQty,
    deliv_qty: delivQty,
    trd_value_cr: roundTo(trdValCr, 2),
    deliv_value_cr: delivValCr,
    high_delivery: dper >= 50,
  };
}

/** Derive BSE delivery dict from getSecurityPosition() + close price. */
function deriveBseDelivery(pos, closePrice, scripCode) {
  const dper = pos.deliveryPct;
  const trdQty = pos.qtyTraded;
  const delivQty = pos.deliverableQty;
  return {
    available: true,
    source: 'bse_api',
    scrip_code: scripCode,
    deliv_per: roundTo(dper, 2),
    trd_qty: trdQty,
    deliv_qty: delivQty,
    trd_value_cr: closePrice ? roundTo((trdQty * closePrice) / 1e7, 2) : null,
    deliv_value_cr: closePrice ? roundTo((delivQty * closePrice) / 1e7, 2) : null,
    high_delivery: dper >= 50,
  };
}

// ── Concurrency helper (no dependency) ────────────────────────────────────────
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

// ── BSE scrip cache (data/cache — regenerable derivable) ─────────────────────
function loadScripCache() {
  try {
    const data = StorageService.readJson('cache/bse-scrip-codes.json');
    if (data) return data;
  } catch {
    /* ignore */
  }
  return {};
}
async function saveScripCache(cache) {
  StorageService.init();
  await StorageService.saveJson('cache/bse-scrip-codes.json', cache);
}

// ── API-bound steps (delegate to @stock/api) ──────────────────────────────────

function parseScanTable(data) {
  if (data && data.table) {
    const table = data.table;
    if (table.length < 2) return [];
    const headers = table[0];
    return table.slice(1).map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  }
  return (data && (data.companies || data.data)) || (Array.isArray(data) ? data : []);
}

async function fetchTopGainers(
  client = stockscans,
  topN = DEFAULT_TOP_N,
  { nseClient = nse, marketDate } = {}
) {
  const payload = {
    ratiosType: 'Default',
    timePeriod: 'Latest',
    scan: {
      filters: [{ left: 'Market Capitalization', right: '300', sign: '>=' }],
      index: [],
      industry: [],
      sector: [],
      tags: [],
      scanName: `Top ${topN} Gainers`,
      scanDescription: '',
      watchlistIds: [],
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Returns 1D',
    offset: 0,
  };
  const data = await client.runScan(payload);
  const ssRows = parseScanTable(data);

  if (!nseClient || typeof nseClient.getTopMovers !== 'function') {
    return ssRows.slice(0, topN);
  }

  let nseStocks = [];
  try {
    const res = await nseClient.getTopMovers({
      date: marketDate || 'today',
      n: Math.min(topN, 50),
      direction: 'gain',
    });
    nseStocks = Array.isArray(res?.stocks) ? res.stocks : [];
  } catch {
    return ssRows.slice(0, topN);
  }

  if (!nseStocks.length) {
    return ssRows.slice(0, topN);
  }

  const ssById = new Map();
  const bseRows = [];
  for (const r of ssRows) {
    const id = sanitizeCompanyId(String(pick(r, 'companyId', 'ticker', 'symbol') || '').trim());
    if (!id) continue;
    if (id.startsWith('NSE:')) {
      ssById.set(id, r);
    } else {
      bseRows.push(r);
    }
  }

  const missingIds = [];
  const nseMerged = nseStocks.map((s) => {
    const sym = sanitizeCompanyId(String(s.symbol || '').trim());
    const id = sym.startsWith('NSE:') ? sym : `NSE:${sym}`;
    const meta = ssById.get(id);
    if (!meta) missingIds.push(id);
    return {
      ...(meta || {}),
      companyId: id,
      'Returns 1D': s.pct_change,
      Close: s.close,
      prev_close: s.prev_close,
      high: s.high,
      low: s.low,
      volume: s.volume,
      primary_source: 'nse_mcp',
    };
  });

  if (missingIds.length && typeof client.cardDetails === 'function') {
    try {
      const cardRes = await client.cardDetails(missingIds);
      const cardData = (cardRes && cardRes.cardData) || {};
      for (const row of nseMerged) {
        const mr = cardData[row.companyId]?.metaRatios;
        if (!mr) continue;
        if (!row.Name && mr.Name) row.Name = mr.Name;
        if (row['Market Capitalization'] == null && mr['Market Capitalization'] != null) {
          row['Market Capitalization'] = mr['Market Capitalization'];
        }
        if (row['Price To Earnings'] == null && mr['Price To Earnings'] != null) {
          row['Price To Earnings'] = mr['Price To Earnings'];
        }
      }
    } catch {
      /* non-fatal metadata backfill */
    }
  }

  const combined = [...nseMerged, ...bseRows].sort(
    (a, b) =>
      toFloat(pick(b, 'Returns 1D', 'return_1d', 'pct_change')) -
      toFloat(pick(a, 'Returns 1D', 'return_1d', 'pct_change'))
  );
  return combined.slice(0, topN);
}

// ── Weekly gainers scan (shared with the weekly-gainers-signal skill) ────────
//
// Same underlying endpoint as fetchTopGainers, sorted by `Returns 1W` instead
// of `Returns 1D` so the universe is the market's top weekly movers rather
// than a single session's. Platform-native sort (see
// stockscans_platform_capabilities.md "Stock Scans" — Returns 1W is a
// selectable server-side column) — no local weekly-return derivation needed,
// per skills/tooling/cowork-task-architect/SKILL.md's platform-reuse-first
// check. `weekly-gainers-digest` already proved this filter/sort combination
// live (packages/jobs-runtime/weeklyGainersDigest.js).
async function fetchTopWeeklyGainers(client = stockscans, topN = 20) {
  const payload = {
    ratiosType: 'Default',
    timePeriod: 'Latest',
    scan: {
      filters: [
        { left: 'Market Capitalization', right: '300', sign: '>=' },
        { left: 'Returns 1W', right: '3', sign: '>=' },
      ],
      index: [],
      industry: [],
      sector: [],
      tags: [],
      scanName: `Top ${topN} Weekly Gainers`,
      scanDescription: '',
      watchlistIds: [],
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Returns 1W',
    offset: 0,
  };
  const data = await client.runScan(payload);
  let companies;
  if (data.table) {
    const table = data.table;
    if (table.length < 2) return [];
    const headers = table[0];
    companies = table.slice(1).map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  } else {
    companies = data.companies || data.data || (Array.isArray(data) ? data : []);
  }
  return companies.slice(0, topN);
}

// ── Volume Rocketing scan (shared with the volume-rocketing skill) ──────────
//
// Same underlying endpoint as fetchTopGainers, but a distinct saved scan (Volume
// >= 2.5x its own 5D SMA, Market Cap >= 300 Cr, Returns 1D >= 1) that surfaces
// volume surges with positive price action rather than pure price gainers —
// the two lists overlap but are not the same thing.
// Exported so (a) volumeRocketingScanner.js can pull its own universe from it and
// (b) this scanner can cross-check gainers-signal membership in it (Step 1 below)
// without duplicating the filter definition.
const VOLUME_ROCKETING_SCAN_ID = '50f6d1a6f885626f8244a239';

function volumeRocketingPayload() {
  return {
    ratiosType: 'Default',
    timePeriod: 'Latest',
    scan: {
      scanId: VOLUME_ROCKETING_SCAN_ID,
      scanName: 'Volume Rocketing',
      scanDescription:
        'This scan identifies stocks with recent volume surges, boasting returns, and outperforming the market index.',
      industry: [],
      index: [],
      tags: [],
      watchlistIds: [],
      filters: [
        { left: 'Volume', sign: '>=', right: '2.5 * Volume SMA 5D' },
        { left: 'Market Capitalization', sign: '>=', right: '300' },
        { left: 'Returns 1D ', sign: '>=', right: '1' },
      ],
      alertFrequency: null,
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Volume',
    offset: 0,
  };
}

/**
 * Full Volume Rocketing universe, sorted desc by Volume (server-side — see
 * `orderBy: 'Volume'` above). No slicing here; callers decide how much of the
 * list they need (volumeRocketingScanner.js dedupes against gainers-signal's
 * picks and takes 20; fetchVolumeRocketingTickers() below just needs the set).
 */
async function fetchVolumeRocketing(client = stockscans, { nseClient = nse, marketDate } = {}) {
  const data = await client.runScan(volumeRocketingPayload(), VOLUME_ROCKETING_SCAN_ID);
  const companies = parseScanTable(data);

  if (!nseClient || typeof nseClient.getTopByVolume !== 'function' || !companies.length) {
    return companies;
  }

  try {
    const res = await nseClient.getTopByVolume({
      date: marketDate || 'today',
      n: 50,
      sortBy: 'volume',
    });
    const nseBySym = new Map(
      (Array.isArray(res?.stocks) ? res.stocks : []).map((s) => [
        `NSE:${sanitizeCompanyId(String(s.symbol || '').trim())}`,
        s,
      ])
    );
    return companies.map((row) => {
      const id = sanitizeCompanyId(String(pick(row, 'companyId', 'ticker', 'symbol') || '').trim());
      const nseRow = nseBySym.get(id);
      if (!nseRow) return row;
      return {
        ...row,
        Close: nseRow.close,
        'Returns 1D': nseRow.pct_change,
        volume: nseRow.volume,
        traded_value: nseRow.traded_value,
        primary_source: 'nse_mcp',
      };
    });
  } catch {
    return companies;
  }
}

/** Just the ticker set — used by gainers-signal to tag `volumeRocketing: true/false`
 * on its own candidates without running the rest of the Volume Rocketing pipeline. */
async function fetchVolumeRocketingTickers(client = stockscans) {
  const rows = await fetchVolumeRocketing(client);
  return new Set(
    rows
      .map((r) => sanitizeCompanyId(String(pick(r, 'companyId', 'ticker', 'symbol') || '').trim()))
      .filter(Boolean)
  );
}

async function fetchRetailHoldings(tickers, client = stockscans) {
  const result = Object.fromEntries(tickers.map((t) => [t, null]));
  if (tickers.length === 0) return result;
  const payload = {
    ratiosType: 'Ratios',
    timePeriod: 'Latest',
    scan: {
      scanId: RATIOS_SCAN_ID,
      filters: [{ left: 'Retail Holdings', sign: '>=', right: '-999999' }],
      index: [],
      industry: [],
      sector: [],
      tags: [],
      watchlistIds: [],
      companyIds: tickers,
      alertFrequency: null,
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Returns 1D',
    offset: 0,
  };
  try {
    const data = await client.runScan(payload);
    const table = data.table;
    if (!Array.isArray(table) || table.length < 2) return result;
    const cidIdx = table[0].indexOf('companyId');
    const retailIdx = table[0].indexOf('Retail Holdings');
    if (cidIdx < 0 || retailIdx < 0) return result;
    for (const row of table.slice(1)) {
      const ticker = row[cidIdx];
      if (!ticker || !(ticker in result)) continue;
      const val = row[retailIdx];
      result[ticker] = val === null || val === '' || val === '-' ? null : toFloat(val, null);
    }
  } catch (e) {
    process.stderr.write(`[WARN] fetchRetailHoldings failed: ${e.message}\n`);
  }
  return result;
}

/**
 * Batch Market Capitalization + Price To Earnings lookup for an arbitrary set
 * of companyIds — the `ratiosType: 'Default'` scan table (columns confirmed
 * in docs/stockscans-api-schemas.md).
 *
 * BUG FIX (2026-09-23, live-confirmed): the first version of this function
 * passed `scan.companyIds: ids` to scope the request, mirroring
 * fetchRetailHoldings's own `ratiosType: 'Ratios'` call above. That field is
 * silently IGNORED by `runScan` for both ratiosTypes — a live test with 3
 * companyIds still returned the top-50 full-universe rows sorted by Market
 * Capitalization (Reliance, Bharti Airtel, HDFC Bank, ...), so every one of
 * this function's lookups came back null unless the requested company
 * happened to already be in the global top 50. This is why yesterday's ask
 * to show Mcap/P-E on post-close-scan-insights cards silently failed to take
 * effect even though the code shipped and ran without error: no exception was
 * thrown, the lookup just found nothing for the announcement digest's
 * companies. `docs/stockscans-api-schemas.md` documents the fix: `scan.
 * companyFilters` IS respected but capped at 10 unique ids server-side (HTTP
 * 400 above that) — the documented workaround for an arbitrary-size batch is
 * the throwaway-watchlist pattern (conventions.md §14): create a scratch
 * watchlist with these exact companyIds, scope `scan.watchlistIds` to it, run
 * the scan, then always delete the watchlist in a `finally` block so the
 * account doesn't accumulate scratch watchlists. Reference implementation:
 * `_withThrowawayWatchlist` in `stock-api/bin/get-concall-transcript-url.js`.
 *
 * Built for post-close-scan-insights: unlike the gainers/volume-rocketing
 * pipelines (which already have Mcap+P/E for free on every row of their own
 * scan), an announcement digest's companies come from a totally different
 * scan (`Signals - DND`) that doesn't carry ratio columns, so the Mcap/P-E
 * cells on that skill's thesis cards need their own lookup at send time.
 * Returns `{[companyId]: {marketCapCr, peRatio}}`, both null (never 0/dflt)
 * for a company runScan didn't return a row for or a loss-making/unavailable
 * P/E — the digest renders "—", never a fabricated number.
 */
async function fetchMarketCapAndPE(companyIds, client = stockscans) {
  const ids = [...new Set((companyIds || []).filter(Boolean))];
  const result = Object.fromEntries(ids.map((id) => [id, { marketCapCr: null, peRatio: null }]));
  if (!ids.length) return result;

  let watchlistId;
  try {
    const created = await client.createWatchlist(`tmp-mcap-pe-lookup-${Date.now()}`, ids);
    watchlistId = created && created.watchlistId;
  } catch (e) {
    process.stderr.write(`[WARN] fetchMarketCapAndPE createWatchlist failed: ${e.message}\n`);
    return result;
  }
  if (!watchlistId) {
    process.stderr.write('[WARN] fetchMarketCapAndPE createWatchlist returned no watchlistId\n');
    return result;
  }

  try {
    const payload = {
      ratiosType: 'Default',
      timePeriod: 'Latest',
      scan: {
        filters: [{ left: 'Market Capitalization', sign: '>=', right: '0' }],
        index: [],
        industry: [],
        sector: [],
        tags: [],
        scanName: 'Mcap+PE lookup',
        scanDescription: '',
        watchlistIds: [watchlistId],
      },
      watchlistIds: [watchlistId],
      order: 'desc',
      orderBy: 'Market Capitalization',
      offset: 0,
    };
    const data = await client.runScan(payload);
    const table = data.table;
    if (!Array.isArray(table) || table.length < 2) return result;
    const headers = table[0];
    const cidIdx = headers.indexOf('companyId');
    const mcapIdx = headers.indexOf('Market Capitalization');
    const peIdx = headers.indexOf('Price To Earnings');
    if (cidIdx < 0) return result;
    for (const row of table.slice(1)) {
      const cid = row[cidIdx];
      if (!cid || !(cid in result)) continue;
      const mcapVal = mcapIdx >= 0 ? row[mcapIdx] : null;
      const peVal = peIdx >= 0 ? row[peIdx] : null;
      result[cid] = {
        marketCapCr:
          mcapVal === null || mcapVal === undefined || mcapVal === ''
            ? null
            : toFloat(mcapVal, null),
        peRatio:
          peVal === null || peVal === undefined || peVal === '' || peVal === '-'
            ? null
            : toFloat(peVal, null),
      };
    }
  } catch (e) {
    process.stderr.write(`[WARN] fetchMarketCapAndPE runScan failed: ${e.message}\n`);
  } finally {
    await client.deleteWatchlist(watchlistId).catch(() => {});
  }
  return result;
}

/** Delivery for all gainers (concurrent): NSE→getSymbolData, BSE→securityPosition. */
async function fetchDeliveryPerSymbol(gainers, { nseClient = nse, bseClient = bse } = {}) {
  const cache = loadScripCache();
  let cacheDirty = false;
  const out = {};
  await mapLimit(gainers, 8, async (g) => {
    const ticker = g.ticker;
    const close = g.close_price || 0;
    try {
      if (ticker.startsWith('NSE:')) {
        const sd = await nseClient.getSymbolData(ticker.slice(4));
        out[ticker] = sd
          ? deriveNseDelivery(sd)
          : { available: false, source: 'nse_api', error: 'no data' };
      } else if (ticker.startsWith('BSE:')) {
        const sym = ticker.slice(4).toUpperCase();
        let scrip = cache[sym];
        if (!scrip) {
          if (/^\d+$/.test(sym)) {
            scrip = sym;
          } else {
            const masterRec =
              companyMaster.findByBseTicker(sym) ||
              companyMaster.findByTicker(sym) ||
              companyMaster.findByScripCode(sym);
            if (masterRec && masterRec.bseTicker) {
              scrip = String(masterRec.bseTicker);
            } else {
              scrip = await bseClient.getScripCode(sym);
            }
          }
          if (scrip) {
            cache[sym] = scrip;
            cacheDirty = true;
          }
        }
        if (!scrip) {
          out[ticker] = { available: false, source: 'bse_api', error: 'scrip code not found' };
        } else {
          const pos = await bseClient.getSecurityPosition(scrip);
          out[ticker] = pos
            ? deriveBseDelivery(pos, close, scrip)
            : { available: false, source: 'bse_api', scrip_code: scrip, error: 'no data' };
        }
      } else {
        out[ticker] = { available: false, source: 'unknown' };
      }
    } catch (e) {
      out[ticker] = { available: false, error: e.message };
    }
  });
  if (cacheDirty) await saveScripCache(cache);
  return out;
}

/**
 * Aggregate intraday OHLCV rows ([isoTs, o, h, l, c, v]) into daily candles.
 * Rows are assumed ascending by timestamp, as the API returns them.
 */
function aggregateToDaily(rows) {
  const byDay = new Map();
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const day = String(r[0]).slice(0, 10);
    const [, o, h, l, c, v] = r;
    const cur = byDay.get(day);
    if (!cur) {
      byDay.set(day, { date: day, open: o, high: h, low: l, close: c, volume: v || 0 });
    } else {
      cur.high = Math.max(cur.high, h);
      cur.low = Math.min(cur.low, l);
      cur.close = c; // last bar of the day
      cur.volume += v || 0;
    }
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Median of a numeric array. Returns null for an empty array (never 0 —
 * "no data" and "median is zero" must stay distinguishable). */
function median(nums) {
  if (!nums || !nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

/** `Date` → NSE's `DD-MM-YYYY` param format. */
function toNseDdMmYyyy(d) {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

const VOL_DELIVERY_HISTORY_DAYS = 45; // calendar days back — comfortably covers 30 trading sessions + today, allowing for weekends/holidays.

/**
 * `vol_ratio_30d` / `deliv_vol_ratio_30d` — today's traded volume / delivered
 * volume against the median of the preceding 30 trading sessions (today
 * excluded from the median on purpose — see docs/nse-bse-historical-deals-api.md
 * for why). Source: NSE `getPriceVolumeDeliverable`, one call per NSE-listed
 * ticker, ~64 rows for a 3-month window — replaces the old OHLCV-derived
 * `vol_spike_ratio` (2026-09-22), which only ever measured total volume and
 * had no delivery-volume equivalent at all.
 *
 * NSE-only: a BSE-only ticker (no `NSE:` prefix) returns nulls rather than
 * an approximation — see the BSE-gap note in the same doc. Returns
 * `{ vol_ratio_30d, deliv_vol_ratio_30d, history_days }` where `history_days`
 * is how many prior sessions actually backed the median (useful for a reader
 * to see "the median is only over 12 days, this ticker listed recently"
 * rather than assuming a full 30).
 */
async function fetchVolumeDeliveryRatios30d(ticker, marketDate, client = nse) {
  if (!ticker || !ticker.startsWith('NSE:')) {
    return { vol_ratio_30d: null, deliv_vol_ratio_30d: null, history_days: 0, available: false };
  }
  const symbol = ticker.slice('NSE:'.length);
  try {
    const to = new Date(marketDate);
    const from = new Date(marketDate);
    from.setUTCDate(from.getUTCDate() - VOL_DELIVERY_HISTORY_DAYS);
    const rows = await client.getPriceVolumeDeliverable(
      symbol,
      toNseDdMmYyyy(from),
      toNseDdMmYyyy(to)
    );
    if (!Array.isArray(rows) || !rows.length) {
      return { vol_ratio_30d: null, deliv_vol_ratio_30d: null, history_days: 0, available: false };
    }
    // Newest first per the documented shape — today's row is rows[0] when the
    // fetch window includes today's session; guard rather than assume.
    const sorted = [...rows].sort((a, b) => (a.mTIMESTAMP < b.mTIMESTAMP ? 1 : -1));
    const marketDateStr = toNseDdMmYyyy(marketDate).replace(
      /^(\d{2})-(\d{2})-(\d{4})$/,
      (_, d, m, y) =>
        `${d}-${
          ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
            Number(m) - 1
          ]
        }-${y}`
    );
    const todayIdx = sorted.findIndex((r) => r.mTIMESTAMP === marketDateStr);
    const todayRow = todayIdx >= 0 ? sorted[todayIdx] : sorted[0];
    const priorRows = todayIdx >= 0 ? sorted.slice(todayIdx + 1) : sorted.slice(1);
    const priorRows30 = priorRows.slice(0, 30);

    const todayVol = toFloat(todayRow.CH_TOT_TRADED_QTY, null);
    const todayDeliv = toFloat(todayRow.COP_DELIV_QTY, null);
    const medVol = median(
      priorRows30.map((r) => toFloat(r.CH_TOT_TRADED_QTY, null)).filter((v) => v != null && v > 0)
    );
    const medDeliv = median(
      priorRows30.map((r) => toFloat(r.COP_DELIV_QTY, null)).filter((v) => v != null && v > 0)
    );

    return {
      vol_ratio_30d: medVol && todayVol != null ? roundTo(todayVol / medVol, 2) : null,
      deliv_vol_ratio_30d:
        medDeliv && todayDeliv != null ? roundTo(todayDeliv / medDeliv, 2) : null,
      history_days: priorRows30.length,
      available: true,
    };
  } catch (e) {
    return {
      vol_ratio_30d: null,
      deliv_vol_ratio_30d: null,
      history_days: 0,
      available: false,
      error: e.message,
    };
  }
}

/**
 * Daily candles for price-action signals.
 *
 * Uses `ohlcv(tf='1h')` and aggregates to daily rather than the older
 * `prices()` endpoint, which now 404s for every ticker — that outage had
 * silently disabled ALL price-action signals (breakouts, volume spikes,
 * trend) across the whole report. Note `tf='1d'` is rejected with HTTP 400 by
 * this API, so hourly-and-aggregate is the supported path, not a workaround
 * for convenience. One hourly page covers ~80 sessions, comfortably more than
 * the 65 we need, so no pagination is required.
 */
async function fetchPrices(ticker, client = stockscans, { nseClient = nse, marketDate } = {}) {
  if (
    ticker &&
    ticker.startsWith('NSE:') &&
    nseClient &&
    typeof nseClient.getHistoricalOhlcv === 'function'
  ) {
    try {
      const candles = await nseClient.getHistoricalOhlcv(ticker.slice('NSE:'.length), {
        months: 3,
        endDate: marketDate || 'today',
      });
      if (Array.isArray(candles) && candles.length > 0) {
        return candles.slice(-PRICE_HISTORY_CANDLES);
      }
    } catch {
      /* fall back to Stockscans ohlcv below */
    }
  }
  try {
    const raw = await client.ohlcv(ticker, { tf: '1h' });
    const rows = (raw && raw.prices) || [];
    if (!rows.length) return [{ _error: 'no candles returned' }];
    const daily = aggregateToDaily(rows);
    if (!daily.length) return [{ _error: 'no daily candles after aggregation' }];
    return daily.slice(-PRICE_HISTORY_CANDLES);
  } catch (e) {
    return [{ _error: e.message }];
  }
}

/** Parse a Stockscans createdAt; naive timestamps are treated as IST. → epoch ms | null */
function parseCreatedMs(str) {
  if (!str) return null;
  let s = String(str).replace('Z', '+00:00').replace(' ', 'T');
  // Date-only strings ("2026-09-26") have no time component — appending a
  // timezone offset directly onto them (e.g. "2026-09-26+05:30") is not
  // valid ISO-8601 and Date.parse silently returns NaN, which previously
  // made every date-only announcement's days_ago null and permanently
  // excluded it from in_scoring_window (fixed 2026-09-27, see gainers-signal
  // run notes — this had been silently zeroing out the 7-day scoring window
  // for every announcement across gainers-signal and volume-rocketing).
  if (!/T/.test(s)) s += 'T00:00:00';
  const hasTz = /[+-]\d{2}:\d{2}$/.test(s);
  if (!hasTz) s += '+05:30';
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/**
 * ── Two announcement windows, one fetch (2026-09-03) ────────────────────────
 *
 * `ANN_FETCH_DAYS` (14) is how far back announcements are FETCHED.
 * `ANN_SCORING_DAYS` (7) is how far back an announcement may INFLUENCE the
 * classifier's conviction score and tiering.
 *
 * Why they differ. Darshan's complaint that started this: the WHY section of
 * the gainers/volume-rocketing emails was empty for most companies, because a
 * 7-day window means most gainers on most days have filed nothing at all, and
 * the report had nothing to say. Widening the window to 14 days gives the WHY
 * step real material to work with — an order win filed 9 days ago that the
 * market is only now delivering into is exactly the kind of thing the old
 * window threw away.
 *
 * But widening the SCORING window too would silently move every ACT/WATCH/NOTED
 * boundary overnight, and make today's tiers non-comparable with every tier
 * this repo has recorded since the skill shipped — streaks, novelty
 * assessments, and insight-validation's D+2 follow-ups all read past `gainer`
 * events on the assumption the bar hasn't moved. A UX/content refactor should
 * not quietly re-tune the model underneath it. So scoring stays at 7 days and
 * days 8-14 are strictly WHY-section evidence.
 *
 * Every announcement is therefore stamped with `days_ago` and
 * `in_scoring_window`, and the classifier filters on the latter. That keeps the
 * rule visible in the data rather than implicit in whichever cutoff a given
 * consumer happened to recompute — if the two windows are ever deliberately
 * merged, one constant changes and every consumer follows.
 */
const ANN_FETCH_DAYS = 14;
const ANN_SCORING_DAYS = 7;

/** Cutoff epoch ms = (marketDate - N days) at 00:00 IST. */
function announcementCutoffMs(marketDate, days = ANN_FETCH_DAYS) {
  const y = marketDate.getUTCFullYear();
  const mo = marketDate.getUTCMonth();
  const d = marketDate.getUTCDate() - days;
  return Date.UTC(y, mo, d, 0, 0, 0) - (5 * 60 + 30) * 60 * 1000;
}

/**
 * Stamp each announcement with how old it is relative to the market date, and
 * whether it falls inside the scoring window. Pure arithmetic over a field
 * already on the record (conventions §17) — computed once here so no consumer
 * re-derives a cutoff and drifts.
 *
 * `days_ago` is null when the filing carries no parseable date; such an
 * announcement is treated as OUTSIDE the scoring window (conservative: an
 * undated filing must not be able to lift a name into ACT), but is still
 * available to the WHY step, which can read the PDF and see the date itself.
 */
function stampAnnouncementAge(anns, marketDate) {
  const mDateMs = Date.UTC(
    marketDate.getUTCFullYear(),
    marketDate.getUTCMonth(),
    marketDate.getUTCDate(),
    0,
    0,
    0
  );
  return (anns || []).map((a) => {
    const t = parseCreatedMs(a.createdAt || a.date);
    const daysAgo = t == null ? null : Math.max(0, Math.round((mDateMs - t) / 86400000));
    return {
      ...a,
      days_ago: daysAgo,
      in_scoring_window: daysAgo != null && daysAgo <= ANN_SCORING_DAYS,
    };
  });
}

/**
 * Fetch last ANN_FETCH_DAYS (14) days of announcements for all tickers.
 * → { ticker: [ann] }
 *
 * ── Why a throwaway watchlist ────────────────────────────────────────────────
 * The announcements endpoint IGNORES `scan.companyIds` — verified live: a request
 * naming only NSE:TCS and NSE:INFY comes back full of unrelated tickers. The old
 * implementation passed `companyIds` anyway and filtered client-side, which meant
 * it was paginating the ENTIRE market's announcements 30 rows at a time (with a
 * 300ms courtesy sleep between pages) just to find ~40 companies' filings. On a
 * busy 7-day window that is thousands of requests and many minutes — the single
 * biggest cost in this job.
 *
 * `watchlistIds` DOES filter server-side, and unlike `companyFilters` it has no
 * 10-company cap (see StockscansClient.createWatchlist). So we create one scratch
 * watchlist holding the whole universe, scan it in a handful of pages, and delete
 * it in a `finally` — this creates a REAL watchlist in the account, so the cleanup
 * is not optional.
 *
 * Falls back to the old market-wide sweep if the watchlist can't be created, since
 * a slow scan beats no announcements at all.
 */
/**
 * Reads a checkpointed announcement fetch for THIS market date, if one
 * exists and it represents a genuine success (`_meta.fetchFailed` false).
 * Returns null on any miss/corruption/mismatch — callers always have a
 * clean "must fetch" fallback rather than needing to reason about partial
 * checkpoint state themselves.
 * @param {string} cachePath
 * @param {(m: string) => void} log
 * @returns {Object|null}
 */
function readAnnouncementCheckpoint(cachePath, log) {
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (!raw || !raw._meta || raw._meta.fetchFailed) return null;
    const results = raw.results || {};
    Object.defineProperty(results, '_meta', { value: raw._meta, enumerable: false });
    log(
      `      → resumed from checkpoint (${cachePath}) — ${raw._meta.pages} page(s), skipping re-fetch\n`
    );
    return results;
  } catch (e) {
    log(`[WARN] announcement checkpoint unreadable (${e.message}) — will re-fetch\n`);
    return null;
  }
}

/**
 * Persists a fetch (success OR failure — see readAnnouncementCheckpoint's
 * fetchFailed check for why a failed one is never served back) so a re-run
 * for the same market date can skip the network round-trip. Best-effort:
 * a write failure here must never fail the job, since the in-memory result
 * is already usable this run regardless.
 * @param {string} cachePath
 * @param {Object} annRawMap - carries a non-enumerable `_meta`.
 * @param {(m: string) => void} log
 */
function writeAnnouncementCheckpoint(cachePath, annRawMap, log) {
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const results = Object.fromEntries(Object.entries(annRawMap).filter(([k]) => k !== '_meta'));
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ results, _meta: annRawMap._meta || null }),
      'utf8'
    );
  } catch (e) {
    log(`[WARN] failed to write announcement checkpoint: ${e.message}\n`);
  }
}

async function fetchAnnouncementsBatch(
  tickers,
  marketDate,
  client = stockscans,
  sleep = defaultSleep,
  log = (m) => process.stderr.write(m)
) {
  if (!tickers.length) return {};
  let watchlistId = null;
  try {
    const wl = await client.createWatchlist(
      `_gainers_scan_${marketDate.toISOString().slice(0, 10)}_${Date.now()}`,
      tickers
    );
    watchlistId = wl && (wl.watchlistId || wl.id || (wl.watchlist && wl.watchlist.id));
    if (watchlistId)
      log(`      → scratch watchlist ${watchlistId} (${tickers.length} companies)\n`);
  } catch (e) {
    log(`[WARN] scratch watchlist creation failed (${e.message}) — falling back to full sweep\n`);
  }

  try {
    return await paginateAnnouncements(tickers, marketDate, client, sleep, watchlistId, log);
  } finally {
    if (watchlistId) {
      try {
        await client.deleteWatchlist(watchlistId);
        log(`      → scratch watchlist ${watchlistId} deleted\n`);
      } catch (e) {
        // Loud on purpose: a leaked watchlist is visible clutter in the user's
        // real account and will accumulate one per run if this keeps failing.
        log(`[WARN] failed to delete scratch watchlist ${watchlistId}: ${e.message}\n`);
      }
    }
  }
}

/**
 * Fetches announcement pages for a batch of tickers. Page 1 is fetched alone
 * first (needed to learn the real page size AND to check the fast-path exit
 * of "cutoff already hit on page 1" / "fewer results than a full page" —
 * both common, since most watchlist-scoped scans only have a handful of
 * recent announcements). If more pages are actually needed, the rest (up to
 * MAX_PAGES) are fired IN PARALLEL instead of one at a time — offset for
 * page N is `N * pageSize` once `pageSize` is known from page 1, so there is
 * no real data dependency between later pages.
 *
 * This does NOT trust any `total` field from the API (this endpoint's
 * `total` is confirmed unreliable/self-inflating for the sibling
 * `scanAnnouncements` scans in stock-api/src/utils/bulkAnnouncementScan.js —
 * same underlying endpoint, same caveat assumed to apply here). The
 * date-cutoff early exit and the "short/empty page = last page" rule are
 * both re-applied as a POST-PROCESSING pass over the parallel-fetched pages
 * IN ORDER (oldest-fetched-index first), reproducing exactly what the old
 * sequential loop would have accumulated — results are sorted newest-first,
 * so processing pages in index order is equivalent to processing them in
 * time order.
 *
 * Tradeoff, stated plainly: this always fires page 1 sequentially, then ALL
 * remaining pages up to MAX_PAGES in parallel once it's clear more than one
 * page is needed — more calls in the case where the true cutoff would have
 * landed on page 2 or 3 of a large MAX_PAGES cap, traded for dramatically
 * lower wall-clock time on the common multi-page case. The 300ms
 * inter-page `sleep` from the old sequential version is dropped for the
 * parallel batch (rate-limit pacing doesn't apply the same way to
 * concurrent requests fired together) but a bounded fan-out (`FAN_OUT`)
 * still caps how many are ever in flight at once, so this isn't an
 * unbounded burst against Stockscans.
 */
async function paginateAnnouncements(tickers, marketDate, client, sleep, watchlistId, log) {
  const qdate = quarterDate(marketDate);
  const cutoffMs = announcementCutoffMs(marketDate);
  const results = Object.fromEntries(tickers.map((t) => [t, []]));
  const wanted = new Set(tickers);
  // Safety valve for the fallback path only: without server-side filtering this
  // loop walks the whole market, so it needs a bound. Reaching it means the
  // announcements are incomplete, which the caller reports rather than hides.
  const MAX_PAGES = watchlistId ? 200 : 60;
  const FAN_OUT = 10;
  let truncated = false;

  function buildPayload(offset) {
    return {
      scan: {
        scanId: '04706a679c7508e4b17f9565',
        scanName: 'Gainers Announcements',
        filters: [],
        industry: [],
        index: [],
        watchlistIds: watchlistId ? [watchlistId] : [],
        searchFilters: [],
        announcementType: 'All',
        alerts: false,
        searchMode: 'full',
        companyIds: watchlistId ? [] : tickers,
        companyFilters: [],
      },
      offset,
      quarterDate: qdate,
    };
  }

  function extractPage(data) {
    return data && typeof data === 'object' && !Array.isArray(data)
      ? data.announcements || []
      : data || [];
  }

  // Page 1 (sequential — needed to learn pageSize and to fast-path-exit the
  // common single-page case without ever considering parallel fetch).
  //
  // A page-1 failure (HTTP 429 most commonly — see docs/DATA_RULES.md and
  // 2026-09-08 incident) used to silently become `page1 = []`, which is
  // byte-for-byte indistinguishable from "we asked and there truly are no
  // announcements" — exactly the failure mode the pipeline doc's "Strength is
  // never judged from a title" section calls out for content classification,
  // just one step earlier: an empty result caused by a rate limit must never
  // be reported as a clean empty result, because every downstream consumer
  // (classifier tiering, the WHY ladder) treats `pages:0` as "we checked, and
  // there's nothing" rather than "we don't know". `HttpClient` now retries
  // 429s internally with backoff (see stock-api/src/http/HttpClient.js), so
  // reaching this catch at all means retries were exhausted — a real,
  // reportable failure, not a transient blip to paper over.
  let page1;
  let page1Failed = false;
  try {
    page1 = extractPage(await client.scanAnnouncements(buildPayload(0)));
  } catch (e) {
    process.stderr.write(
      `[WARN] announcements fetch failed (offset=0) after retries: ${e.message}\n`
    );
    page1 = [];
    page1Failed = true;
  }

  const allPages = [page1];
  const pageSize = page1.length || 1;

  const firstPageDone =
    page1.length === 0 ||
    page1.length < pageSize ||
    page1.some((ann) => {
      const ms = parseCreatedMs(ann.createdAt || ann.date || '');
      return ms !== null && ms < cutoffMs;
    });

  if (!firstPageDone) {
    // More than one page is genuinely needed — fire the rest in parallel.
    const remainingIndices = Array.from({ length: MAX_PAGES - 1 }, (_, i) => i + 1);
    const fetched = await mapWithConcurrency(remainingIndices, FAN_OUT, async (pageIdx) => {
      try {
        return extractPage(await client.scanAnnouncements(buildPayload(pageIdx * pageSize)));
      } catch (e) {
        process.stderr.write(
          `[WARN] announcements fetch failed (offset=${pageIdx * pageSize}): ${e.message}\n`
        );
        return null; // treated as "stop here" below, same as the old code letting an error break the loop
      }
    });
    for (const result of fetched) {
      if (!result.ok || result.value === null) break;
      allPages.push(result.value);
    }
  }

  // Post-process pages IN ORDER, reproducing the old sequential stopping
  // semantics (short/empty page, or date cutoff hit mid-page).
  let pages = 0;
  for (const page of allPages) {
    if (!page.length) break;
    pages += 1;
    let done = false;
    for (const ann of page) {
      const createdStr = ann.createdAt || ann.date || '';
      const createdMs = parseCreatedMs(createdStr);
      if (createdMs !== null && createdMs < cutoffMs) {
        done = true;
        break;
      }
      const annTicker = ann.companyId || ann.ticker || '';
      if (wanted.has(annTicker)) {
        const ssUrl = ann.ssUrl || ann.fileUrl || '';
        results[annTicker].push(
          // `annotate` stamps category_derived / strength / category_label from the
          // shared taxonomy. `pdfUrl` is the fully-qualified S3 link so the top-20
          // trigger-research step can feed it straight to
          // `watchlistInsights.js read-pdf` — without it that step would have to
          // re-derive the URL, which is how the two pipelines drifted before.
          taxonomy.annotate({
            date: String(createdStr || '').slice(0, 10),
            subject: String(ann.subject || ann.title || '').slice(0, 200),
            category: ann.category || ann.announcementType || '',
            description: String(ann.description || '').slice(0, 400),
            ssUrl,
            pdfUrl: ssUrl ? `${S3_BASE_URL}${ssUrl}` : '',
          })
        );
      }
    }
    if (done || page.length < pageSize) break;
    if (pages >= MAX_PAGES) {
      truncated = true;
      log(
        `[WARN] announcements truncated at ${pages} pages (${watchlistId ? 'watchlist' : 'full-sweep fallback'}) — some filings may be missing\n`
      );
      break;
    }
  }
  log(
    `      → ${pages} announcement page(s)${truncated ? ' (TRUNCATED)' : ''}${page1Failed ? ' (FETCH FAILED — treat as UNKNOWN, not empty)' : ''}\n`
  );
  Object.defineProperty(results, '_meta', {
    // `fetchFailed: true` means page 1 itself never succeeded — `pages: 0` in
    // this case is NOT "we checked and there's nothing", it's "we don't know".
    // Callers (gainersScanner's caller, the classifier, the WHY ladder) must
    // treat this differently from a genuine empty day: do not silently score
    // `ann_count: 0` / `has_material_ann: false` as fact, and the run report
    // must surface this rather than letting the pipeline read as "quiet day".
    value: { pages, truncated, serverFiltered: !!watchlistId, fetchFailed: page1Failed },
    enumerable: false,
  });
  return results;
}

async function fetchIndustryScan(industry, client = stockscans) {
  const payload = {
    ratiosType: 'Default',
    timePeriod: 'Latest',
    scan: {
      filters: [],
      index: [],
      industry: [industry],
      sector: [],
      tags: [],
      scanName: industry,
      scanDescription: '',
      watchlistIds: [],
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Market Capitalization',
    offset: 0,
  };
  const data = await client.runScan(payload);
  const companies = data.companies || data.data || (Array.isArray(data) ? data : []);
  return companies.map(normaliseGainer);
}

// Row layout confirmed live 2026-08-01 against real tickers (see
// StockscansClient.concallScan's JSDoc for the full field-by-field note).
// Indices 0, 5, 6, 7, 11 are read by nothing here — not yet load-bearing.
const CONCALL_SCAN_ROW_INDEX = {
  companyId: 1,
  name: 2,
  industry: 3,
  date: 4,
  resultQualityScore: 8,
  sentiment: 9,
  highlights: 10,
};

/**
 * Parse one `concallScan` page's `rows` into a companyId -> sentiment map.
 * Pulled out of {@link fetchConcallSentiment} so the parsing logic (the part
 * that can silently drift if Stockscans changes the row shape) is unit-testable
 * without a network call — see stock-api/test or packages/jobs-runtime test dir.
 *
 * @param {Array<Array>} rows
 * @param {Object} CONCALL_SCAN_SENTIMENT - enum map, index 9 -> label
 * @param {Date} [now] - injectable for tests
 * @returns {Object} companyId -> {sentiment, sentimentCode, resultQualityScore, highlights, recentWithinDays, date}
 */
function parseConcallScanRows(rows, CONCALL_SCAN_SENTIMENT, now = new Date()) {
  const map = {};
  for (const r of rows || []) {
    const companyId = r[CONCALL_SCAN_ROW_INDEX.companyId];
    if (!companyId) continue;
    const code = r[CONCALL_SCAN_ROW_INDEX.sentiment];
    const dateStr = r[CONCALL_SCAN_ROW_INDEX.date];
    const dateMs = dateStr ? Date.parse(dateStr) : NaN;
    const recentWithinDays = Number.isFinite(dateMs)
      ? Math.max(0, Math.floor((now.getTime() - dateMs) / 86400000))
      : null;
    map[companyId] = {
      resultQualityScore: r[CONCALL_SCAN_ROW_INDEX.resultQualityScore],
      sentimentCode: code,
      sentiment: CONCALL_SCAN_SENTIMENT[code] || null,
      highlights: r[CONCALL_SCAN_ROW_INDEX.highlights],
      date: dateStr || null,
      recentWithinDays,
    };
  }
  return map;
}

/**
 * Concall sentiment for a companyId set, via the throwaway-watchlist pattern
 * (same as {@link fetchAnnouncementsBatch}). Non-fatal by design at the call
 * site — a company simply absent from the result has "no concall data",
 * which is a legitimate, common outcome, not an error.
 *
 * @param {string[]} tickers
 * @param {Object} client - stockscans client instance
 * @returns {Promise<Object>} companyId -> {sentiment, sentimentCode, resultQualityScore, highlights, recentWithinDays}
 */
async function fetchConcallSentiment(tickers, client = stockscans) {
  if (!tickers.length) return {};
  const { CONCALL_SCAN_SENTIMENT } = require('@stock/api/stockscansClient');
  const name = `_gainers_concall_scan_${Date.now()}`;
  const { watchlistId } = await client.createWatchlist(name, tickers);
  let map = {};
  try {
    let offset = 0;
    for (;;) {
      const page = await client.concallScan({
        industry: [],
        index: [],
        watchlistIds: [watchlistId],
        resultTiers: [],
        sentimentTiers: [],
        filters: [],
        q: '',
        offset,
      });
      map = { ...map, ...parseConcallScanRows(page.rows, CONCALL_SCAN_SENTIMENT) };
      // `next` is the offset for the following page, or null when exhausted
      // (confirmed live: page 1 of a 50-row watchlist returned next:50, page
      // 2 returned 0 rows and next:null) — NOT an offset+total comparison.
      if (page.next === null || page.next === undefined) break;
      offset = page.next;
    }
  } finally {
    await client.deleteWatchlist(watchlistId).catch(() => {});
  }
  return map;
}

// Heavy documents this scanner still reads in full text for content
// classification — deliberately NOT the same set watchlist-insights skips.
// `results` stays IN (gainers-signal's actionability signal specifically
// needs the beat/miss from the results filing itself — see this skill's
// SKILL.md). Only the three genuinely-verbose, dedicated-workflow document
// types are excluded from the PDF-fetch queue below, on cost grounds alone
// (concall-analysis/equity-research-extraction/annual-report-analysis own
// deep reads of these) — NOT on a strength/materiality judgment.
const CONTENT_CLASSIFY_SKIP_CATEGORIES = new Set([
  'concall_transcript',
  'investor_presentation',
  'annual_report',
]);

/**
 * Read-before-judging pass: for every (non-noise-flagged, non-skip-category)
 * announcement across the qualified universe, resolve its REAL text — a served
 * Filing Extract if one exists, else a live PDF fetch+parse (cached via
 * watchlistInsights' shared `pdf-text` cache so a document read once by any
 * skill is never re-fetched by another) — and overwrite the provisional
 * title-only `strength`/`category_derived` with `taxonomy.annotateFromContent`.
 *
 * This is the fix for the 2026-09-04 misses: PC Jeweller's debt-clearance
 * update, Jindal Worldwide's showroom-rollout press release, and SML
 * Mahindra's monthly-sales update were all real triggers hiding behind titles
 * that carried no STRONG-category keyword. Titles/descriptions may still be
 * used to ORDER this queue (cheap wins first) but must never again be used to
 * decide an announcement isn't worth reading at all.
 *
 * Bounded concurrency (`PDF_FETCH_CONCURRENCY`) because this now fetches every
 * in-window announcement for every qualified gainer, not just the ones a
 * title-based filter had already called STRONG — a deliberate cost increase
 * traded for not missing real triggers again. Report `contentClassified`,
 * `contentFromExtractCache`, `contentFromLiveFetch`, `contentFetchFailed` in
 * the run's stats footer so the cost is visible, not just paid silently.
 */
const PDF_FETCH_CONCURRENCY = 6;

async function classifyAnnouncementsByContent(annMap, qualifiedTickers, { log = () => {} } = {}) {
  const { readOrFetchPdfMeta } = require('./watchlistInsights');
  const { mapWithConcurrency } = require('@stock/api/utils/concurrency');
  const jobs = [];
  for (const ticker of qualifiedTickers) {
    for (const ann of annMap[ticker] || []) {
      if (ann.noiseFlagged) continue; // see filterNoise's doc comment — filing TYPE has no body to read
      if (CONTENT_CLASSIFY_SKIP_CATEGORIES.has(ann.category_derived)) continue;
      if (!ann.pdfUrl) {
        ann.strengthSource = 'content_unavailable';
        continue;
      }
      jobs.push(ann);
    }
  }
  const stats = {
    contentClassified: 0,
    contentFromExtractCache: 0,
    contentFromLiveFetch: 0,
    contentFetchFailed: 0,
  };
  await mapWithConcurrency(jobs, PDF_FETCH_CONCURRENCY, async (ann) => {
    try {
      const extract = docExtracts.get('announcement', ann.pdfUrl);
      let bodyText = null;
      if (extract && extract.data) {
        // The Filing Extract schema (skills/equity-research/document-preprocessor/
        // references/profiles.md §announcement) has no raw-text field — it's
        // structured facts, not a document dump. Reassemble a text surrogate
        // from every field CATEGORY_RULES/MATERIALITY_PATTERNS can match
        // against, so a served extract is exactly as useful as a live read for
        // classification purposes without re-fetching the PDF.
        const { category_hint, facts = {}, stated_rationale, verbatim_quotes = [] } = extract.data;
        bodyText = [
          category_hint,
          facts.amount_inr_cr ? `₹${facts.amount_inr_cr} crore` : '',
          facts.counterparty,
          facts.pct_of_capital ? `${facts.pct_of_capital}%` : '',
          stated_rationale,
          ...verbatim_quotes.map((q) => q && q.text),
        ]
          .filter(Boolean)
          .join(' ');
        stats.contentFromExtractCache += 1;
      } else {
        const { text } = await readOrFetchPdfMeta(ann.pdfUrl);
        bodyText = text || null;
        stats.contentFromLiveFetch += 1;
      }
      taxonomy.annotateFromContent(ann, bodyText);
      stats.contentClassified += 1;
    } catch (e) {
      // Fetch failure must NOT silently fall back to the title-only verdict as
      // if it were final — annotateFromContent(ann, null) marks it explicitly
      // unverified so a downstream reader/consumer can see the gap.
      taxonomy.annotateFromContent(ann, null);
      ann.contentFetchError = e.message;
      stats.contentFetchFailed += 1;
    }
  });
  log(
    `      → content-classified ${stats.contentClassified}/${jobs.length} announcements ` +
      `(${stats.contentFromExtractCache} from extract cache, ${stats.contentFromLiveFetch} live fetch, ` +
      `${stats.contentFetchFailed} failed)\n`
  );
  return stats;
}

function hasMaterialAnnouncement(anns) {
  // Retained for backward compatibility with consumers of the raw JSON, but it is
  // now derived from the shared taxonomy rather than a private keyword list.
  // Prefer `ann_strength` (STRONG/SUPPORTING/ROUTINE) — the boolean can't tell an
  // order win apart from a rating reaffirmation.
  return taxonomy.strongestOf(anns) === 'STRONG';
}

function defaultSleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function istNowIso(date = new Date()) {
  const ist = new Date(date.getTime() + (5 * 60 + 30) * 60 * 1000);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

// ── Main orchestration (mirrors gainers_scanner.py main step-for-step) ─────────

async function main({
  marketDate,
  clients = { stockscans, nse, bse },
  // outputDir: accepted but not read anywhere in this function body. A test
  // (gainersScanner.test.js:213) passes it expecting write isolation to a temp
  // dir, but all writes actually go through dbV2.dataRoot()-derived paths, not
  // this param. Flagging rather than deleting: removing it silently makes that
  // test's intent even less visible without fixing the underlying gap.
  // eslint-disable-next-line no-unused-vars
  outputDir = OUTPUT_DIR,
  sleep = defaultSleep,
  log = (m) => process.stderr.write(m),
  topN = DEFAULT_TOP_N,
  // API-usage audit: the job name this run should be attributed to, passed
  // through to sendHtmlEmail() so the footer renders THIS run's summary —
  // an explicit param, not read from any shared/global state. Optional: a
  // caller that never set jobName on its client (e.g. a test using a stub
  // client) simply gets no footer, never an error.
  jobName,
  // Reuse hooks for sibling scanners (e.g. volumeRocketingScanner.js) that share
  // every step below except "what is the universe" and "what do we call it".
  //   universeFetcher(client, topN) -> raw scan rows (same shape fetchTopGainers returns)
  //   dtoKind                       -> filename prefix under data/runs/ (default 'gainers_raw')
  //   tagVolumeRocketing            -> when true (gainers-signal only), cross-check each
  //                                    candidate against the live Volume Rocketing scan and
  //                                    stamp `volumeRocketing: true/false` — cheaper than
  //                                    running the full sibling pipeline, see Task B in
  //                                    volume-rocketing/SKILL.md.
  universeFetcher = fetchTopGainers,
  dtoKind = 'gainers_raw',
  tagVolumeRocketing = dtoKind === 'gainers_raw',
} = {}) {
  const ss = clients.stockscans;
  const runNow = new Date();
  const today = istToday(runNow);
  const mDate = marketDate || resolveMarketDate(today, runNow);
  const runTs = istNowIso();
  const mDateStr = mDate.toISOString().slice(0, 10);
  log(`[gainers_scanner] market_date=${mDateStr}  run_ts=${runTs}\n`);

  // 0. Validate auth
  try {
    await ss.validateAuth();
  } catch (e) {
    log(`[ERROR] Auth validation failed: ${e.message}\n`);
    await notifyAndRecordFailure({
      jobName: jobName || 'daily-gainers-signal-stockmarket',
      stage: 'auth',
      error: e,
      title: `Auth Failed [${mDateStr}]`,
      body: `**Time:** ${runTs}\n**Error:** ${e.message}\n\nPlease update \`STOCKSCANS_AUTH_TOKEN\` in \`.env\`.`,
      date: mDateStr,
    });
    throw e;
  }

  // 1. Top-N universe (gainers, by default — swap via `universeFetcher` for siblings)
  log(`[1/7] Fetching top ${topN} candidates …\n`);
  const gainers = (
    await universeFetcher(ss, topN, { nseClient: clients.nse, marketDate: mDateStr })
  ).map(normaliseGainer);
  log(`      → ${gainers.length} candidates\n`);
  const tickersAll = gainers.map((g) => g.ticker).filter(Boolean);

  // 1b. Retail holdings
  log('[1b/7] Fetching retail holdings …\n');
  const retailMap = await fetchRetailHoldings(tickersAll, ss);
  gainers.forEach((g) => {
    g.retail_holding_pct = retailMap[g.ticker];
  });

  // 1c. Per-symbol delivery
  log('[1c/7] Fetching per-symbol delivery (NSE + BSE) …\n');
  const deliveryMapAll = await fetchDeliveryPerSymbol(gainers, {
    nseClient: clients.nse,
    bseClient: clients.bse,
  });
  const nAvail = Object.values(deliveryMapAll).filter((d) => d.available).length;
  log(`      → delivery available for ${nAvail}/${gainers.length}\n`);

  // 1d. Price histories — fetched BEFORE the quality filter on purpose.
  //
  // The gainers scan table carries no `Close` column, so `close_price` is 0 for
  // every row. BSE delivery VALUE is derived from a close price, so without one
  // it stayed null — and a null sailed straight through the `min_delivery_value_cr`
  // floor. Result: BSE micro-caps delivering ₹0.08 Cr were passing a ₹5 Cr filter
  // and consuming slots in the top-20 research budget. Fetching prices first gives
  // every BSE name a close, so the floor applies uniformly across both exchanges.
  // The candles are reused for price-action signals below — this is a reorder,
  // not an extra round of fetching.
  log('[1d/7] Fetching price histories …\n');
  const candlesByTicker = new Map(
    (
      await mapLimit(gainers, 8, async (g) => [
        g.ticker,
        await fetchPrices(g.ticker, ss, { nseClient: clients.nse, marketDate: mDateStr }),
      ])
    ).map(([t, c]) => [t, c])
  );
  const priceSignalsByTicker = new Map(
    [...candlesByTicker].map(([t, c]) => [t, priceActionSignals(c)])
  );
  const priceErrors = [...priceSignalsByTicker.values()].filter((p) => p.error).length;
  log(`      → price signals for ${gainers.length - priceErrors}/${gainers.length}\n`);

  // Backfill BSE delivery value/traded value now that a close price exists.
  for (const g of gainers) {
    const d = deliveryMapAll[g.ticker];
    if (!d || !d.available || d.source !== 'bse_api' || d.deliv_value_cr) continue;
    const ps = priceSignalsByTicker.get(g.ticker);
    const close = ps && !ps.error ? ps.close : null;
    if (!close) continue;
    g.close_price = close;
    if (d.deliv_qty) d.deliv_value_cr = roundTo((d.deliv_qty * close) / 1e7, 2);
    if (d.trd_qty) d.trd_value_cr = roundTo((d.trd_qty * close) / 1e7, 2);
  }

  // 1e. Quality filters
  const { passed: gainersFiltered, excluded: gainersExcluded } = applyQualityFilters(
    gainers,
    deliveryMapAll
  );
  log(`      → ${gainersFiltered.length} passed, ${gainersExcluded.length} excluded\n`);
  const tickers = gainersFiltered.map((g) => g.ticker).filter(Boolean);

  // 1f. Volume Rocketing cross-tag (gainers-signal only — see Task B note above).
  // Membership check, not the full sibling pipeline: does this gainer ALSO clear
  // Volume >= 2.5x its 5D SMA at Market Cap >= 300 Cr today? Reusing the live scan
  // avoids re-deriving the SMA locally and guarantees the badge can never drift
  // from what volume-rocketing itself would select.
  let volumeRocketingTickers = new Set();
  if (tagVolumeRocketing) {
    log('[1f/7] Cross-checking Volume Rocketing membership …\n');
    try {
      volumeRocketingTickers = await fetchVolumeRocketingTickers(ss);
      log(`      → ${volumeRocketingTickers.size} names in today's Volume Rocketing scan\n`);
    } catch (e) {
      log(`[WARN] Volume Rocketing cross-check failed: ${e.message}\n`);
    }
  }

  // 1g. 30-day volume / delivered-volume ratios — quality-filtered subset only
  // (gainersFiltered, ~20-30 names), not the full 50-candidate universe. This
  // is a per-symbol NSE call (see fetchVolumeDeliveryRatios30d), materially
  // heavier than the OHLCV pull it replaces, so it deliberately runs after
  // the quality filter rather than before it.
  log('[1g/7] Fetching 30-day volume/delivery history (NSE) …\n');
  const volDeliveryRatiosByTicker = new Map(
    (
      await mapLimit(gainersFiltered, 8, async (g) => [
        g.ticker,
        await fetchVolumeDeliveryRatios30d(g.ticker, marketDate, clients.nse),
      ])
    ).map(([t, r]) => [t, r])
  );
  const nseCovered = [...volDeliveryRatiosByTicker.values()].filter((r) => r.available).length;
  log(
    `      → 30d volume/delivery history for ${nseCovered}/${gainersFiltered.length} (NSE-listed only; BSE-only names report null)\n`
  );
  // Repoint price_signals' vol_spike/vol_ratio (classifier-consumed) onto the
  // new NSE-sourced ratio, and attach both new named fields. Mutates the
  // already-built priceSignalsByTicker map in place — cheaper than rebuilding
  // it, and every consumer reads price_signals by reference from here on.
  for (const g of gainersFiltered) {
    const r = volDeliveryRatiosByTicker.get(g.ticker) || {};
    const ps = priceSignalsByTicker.get(g.ticker);
    if (!ps || ps.error !== undefined) continue;
    ps.vol_ratio_30d = r.vol_ratio_30d ?? null;
    ps.deliv_vol_ratio_30d = r.deliv_vol_ratio_30d ?? null;
    ps.vol_ratio_30d_history_days = r.history_days ?? 0;
    ps.vol_ratio = r.vol_ratio_30d ?? null;
    ps.vol_spike = r.vol_ratio_30d !== null && r.vol_ratio_30d >= 2.0;
  }

  // 2. Announcements
  //
  // Checkpointed: this fetch shares the same Stockscans account/session as
  // everything else in the job, and the announcements endpoint specifically
  // has been observed to enforce a multi-minute cooldown after a 429 (see
  // 2026-09-08 incident) — long enough that a single process can burn through
  // an entire job's wall-clock budget on Step 2a's PDF classification before
  // ever reaching Step 8. Persisting a successful fetch to
  // `data/cache/gainers-scanner/announcements_<marketDate>.json` means a
  // second invocation for the same market date (after a crash/timeout further
  // downstream) doesn't have to re-fetch and re-risk the rate limit — it
  // resumes straight into classification. Never served across DIFFERENT
  // market dates, and never served if the previous fetch itself failed
  // (`fetchFailed`) — a checkpoint of "we don't know" would just enshrine the
  // same unknown as if it were an answer.
  log('[2/7] Fetching 14-day announcements (7d scoring window) …\n');
  // Key checkpoint by dtoKind + marketDate so gainers-signal, volume-rocketing,
  // and weekly-gainers-signal (distinct ticker universes) never reuse each other's
  // watchlist-scoped announcement checkpoint.
  const annCachePath = dbV2.cachePath(`gainers-scanner/announcements_${dtoKind}_${mDateStr}.json`);
  let annRawMap = readAnnouncementCheckpoint(annCachePath, log);
  if (!annRawMap) {
    annRawMap = await fetchAnnouncementsBatch(tickers, mDate, ss, sleep, log);
    writeAnnouncementCheckpoint(annCachePath, annRawMap, log);
  }
  const annMeta = annRawMap._meta || {
    pages: 0,
    truncated: false,
    serverFiltered: false,
    fetchFailed: true,
  };
  // Noise-filter, then stamp each surviving announcement with its age and
  // whether it falls in the 7-day scoring window (see stampAnnouncementAge).
  // Order matters only for cost: filtering first means we don't date-stamp
  // announcements we're about to discard.
  const annMap = Object.fromEntries(
    Object.entries(annRawMap)
      .filter(([t]) => t !== '_meta')
      .map(([t, a]) => [t, stampAnnouncementAge(filterNoise(a), mDate)])
  );

  // 2a. Read-before-judging: overwrite every announcement's provisional
  // title-only strength with a content-verified one. `tickers` here is
  // already the QUALITY-FILTERED set (§1e above), so this pass reads every
  // 14-day announcement for the ~20-50 names that actually made this run's
  // universe — not the full unfiltered market. See classifyAnnouncementsByContent's
  // doc comment for why this replaced a title-based STRONG/SUPPORTING/ROUTINE
  // gate that missed real triggers on 2026-09-04.
  log('[2a/7] Reading announcements before classifying strength …\n');
  const contentClassifyStats = await classifyAnnouncementsByContent(annMap, tickers, { log });

  // 2b. Concall sentiment (bullish/optimistic transcript within the last 7 days
  // can explain price momentum the same way a STRONG announcement does — see
  // gainers-signal SKILL.md "Concall sentiment enrichment"). Non-fatal: the
  // concall-scan schema is not yet confirmed live (docs/stockscans-api-schemas.md),
  // so a failure here must not take down the whole scanner run.
  log('[2b/7] Fetching concall sentiment …\n');
  let concallMap = {};
  try {
    concallMap = await fetchConcallSentiment(tickers, ss);
    log(`      → concall sentiment for ${Object.keys(concallMap).length}/${tickers.length}\n`);
  } catch (e) {
    log(`[WARN] concall sentiment fetch failed: ${e.message}\n`);
    concallMap = {};
  }

  // 3. Industry clusters
  log('[3/7] Fetching industry scans …\n');
  const industryCounts = {};
  for (const g of gainersFiltered) {
    if (g.industry !== 'Unknown') (industryCounts[g.industry] ||= []).push(g.ticker);
  }
  const sectorScans = {};
  for (const [ind, indTickers] of Object.entries(industryCounts)) {
    try {
      const companies = await fetchIndustryScan(ind, ss);
      sectorScans[ind] = {
        companies: companies.map((c) => ({
          ticker: c.ticker,
          name: c.name,
          return_1d: c.return_1d,
          market_cap: c.market_cap_cr,
        })),
        breadth: sectorBreadth(companies),
        gainer_tickers: indTickers,
      };
    } catch (e) {
      sectorScans[ind] = { error: e.message, gainer_tickers: indTickers };
    }
    await sleep(400);
  }

  // 5. Price history + signals
  log('[5/7] Assembling signals …\n');
  const enriched = [];
  for (const g of gainersFiltered) {
    // Price signals were computed in step 1d — BEFORE the quality filter, so that
    // BSE delivery values exist in time to be filtered on. Reused here, not refetched.
    const paSigs = priceSignalsByTicker.get(g.ticker) || { error: 'not fetched' };
    const delivery = deliveryMapAll[g.ticker] || {};
    // `annRaw` is the FULL 14-day set (WHY-section material). `annScoring` is
    // the 7-day subset the classifier is allowed to score on — see
    // announcementCutoffMs's note on why these two windows differ. Every
    // aggregate the classifier consumes (`ann_count`, `has_material_ann`,
    // `ann_strength`, `ann_categories`, `strong_announcements`) is computed
    // from `annScoring` so this widening cannot move a single tier boundary;
    // the extra week reaches the WHY step through `announcements` /
    // `announcements_recent_14d` instead.
    const annRaw = annMap[g.ticker] || [];
    const annScoring = annRaw.filter((a) => a.in_scoring_window);

    enriched.push({
      ticker: g.ticker,
      name: g.name,
      industry: g.industry,
      sector: g.sector,
      return_1d: g.return_1d,
      market_cap_cr: g.market_cap_cr,
      pe_ratio: g.pe_ratio,
      close_price: g.close_price,
      retail_holding_pct: g.retail_holding_pct,
      delivery_value_cr: g.delivery_value_cr,
      // Task B (gainers-signal x volume-rocketing): true when this name also clears
      // the Volume Rocketing filter (Volume >= 2.5x 5D-SMA volume, Mcap >= 300 Cr)
      // today. Always present (not just when true) so downstream DTO consumers don't
      // need a membership-vs-absence special case; false when tagVolumeRocketing was
      // off or the cross-check failed (logged above, not silently dropped).
      volumeRocketing: volumeRocketingTickers.has(g.ticker),
      // The 7-day scoring set. `announcements` keeps its original meaning and
      // contents for every existing consumer (classifier, insight-validation,
      // the research seed's announcements_to_read) — nothing downstream of the
      // scoring window sees any change from the 14-day fetch.
      announcements: annScoring,
      ann_count: annScoring.length,
      has_material_ann: hasMaterialAnnouncement(annScoring),
      // Strongest announcement category present in the 7-day scoring window,
      // plus the categories themselves — this is what the classifier links to
      // the price action ("+9.4% on a STRONG order_book filing" vs "+9.4% on
      // nothing").
      ann_strength: taxonomy.strongestOf(annScoring),
      ann_categories: [...new Set(annScoring.map((a) => a.category_derived).filter(Boolean))],
      strong_announcements: annScoring.filter((a) => a.strength === 'STRONG'),
      // The full 14-day set, scoring window included, each entry carrying
      // `days_ago` / `in_scoring_window`. This is what the WHY resolution
      // ladder reads (see skills/equity-research/_shared/scan-signal-pipeline.md
      // §WHY): an order win filed 9 days ago that the market is only now
      // delivering into is precisely the explanation the old 7-day-only view
      // discarded, leaving the WHY cell blank and the reader unable to tell
      // "nothing happened" from "we didn't look far enough back".
      announcements_recent_14d: annRaw,
      // Days 8-14 only — the incremental material this widening bought,
      // separated out so the WHY step (and any future evaluation of whether the
      // widening was worth its cost) can see exactly what it contributed
      // without re-deriving the split.
      announcements_prior_week: annRaw.filter((a) => !a.in_scoring_window),
      price_signals: paSigs,
      delivery: {
        available: delivery.available || false,
        source: delivery.source,
        deliv_per: delivery.deliv_per,
        trd_qty: delivery.trd_qty,
        deliv_qty: delivery.deliv_qty,
        trd_value_cr: delivery.trd_value_cr,
        deliv_value_cr: delivery.deliv_value_cr,
        high_delivery: delivery.high_delivery,
        scrip_code: delivery.scrip_code,
      },
      sector_breadth: (sectorScans[g.industry] || {}).breadth || {},
      sector_broad_move: ((sectorScans[g.industry] || {}).breadth || {}).broad_move || false,
      // Concall sentiment (see fetchConcallSentiment) — absent key means "no
      // concall data found", not "neutral"; the classifier must treat those
      // differently.
      concall: concallMap[g.ticker] || null,
    });
    // No sleep here any more — this loop is pure in-memory assembly now that the
    // fetching happens above via mapLimit. Rate-limiting belongs with the calls.
  }

  // 6. Industry summary
  //
  // `qualified_*` counts only cluster members whose move was actually
  // delivery-backed (deliv_per >= DECENT_DELIVERY_PCT). The user's rule is "3-4
  // stocks from the SAME sector doing this = super-strong" — but "this" means
  // gaining WITH decent delivery. Four names co-moving on intraday churn is a
  // sector-wide news pop or an index rebalance, not accumulation, and counting it
  // as super-strong is precisely how a signal report loses credibility.
  const byIndustry = {};
  for (const g of enriched) (byIndustry[g.industry] ||= []).push(g);

  const industrySummary = {};
  for (const [ind, scan] of Object.entries(sectorScans)) {
    const members = byIndustry[ind] || [];
    const qualified = members.filter((m) => {
      const d = m.delivery || {};
      return d.available && (d.deliv_per || 0) >= DECENT_DELIVERY_PCT;
    });
    industrySummary[ind] = {
      gainer_count: (scan.gainer_tickers || []).length,
      gainer_tickers: scan.gainer_tickers || [],
      qualified_count: qualified.length,
      qualified_tickers: qualified.map((m) => m.ticker),
      qualified_delivery_value_cr: roundTo(
        qualified.reduce((s, m) => s + ((m.delivery || {}).deliv_value_cr || 0), 0),
        2
      ),
      breadth: scan.breadth || {},
    };
  }

  const output = {
    schema_version: '2.0',
    market_date: mDateStr,
    run_at_ist: runTs,
    delivery_available: nAvail > 0,
    // Announcement coverage. `truncated: true` means the report must say
    // "announcements incomplete" rather than "no filings found" — those are very
    // different claims and conflating them is how a signal report misleads.
    announcements_meta: annMeta,
    // Read-before-judging pass stats (§2a) — how many announcements got a
    // content-verified strength vs. how many still only have the provisional
    // title-only one (contentFetchFailed / content_unavailable). A caller
    // reporting `ann_strength`/`strong_announcements` downstream should treat
    // anything not covered here as UNVERIFIED, not as confirmed ROUTINE.
    content_classification_meta: contentClassifyStats,
    // `available: false` here (fetchConcallSentiment threw) must read in the email
    // as "concall sentiment unavailable today" — never silently as "no bullish
    // concalls found", which is a different, misleading claim.
    concall_meta: { available: Object.keys(concallMap).length > 0 || tickers.length === 0 },
    quality_filter: {
      rules: QUALITY_FILTERS,
      raw_count: gainers.length,
      passed_count: enriched.length,
      excluded_count: gainersExcluded.length,
    },
    total_gainers: enriched.length,
    gainers: enriched,
    excluded_by_quality_filter: gainersExcluded.map((g) => ({
      ticker: g.ticker,
      name: g.name,
      return_1d: g.return_1d,
      market_cap_cr: g.market_cap_cr,
      retail_holding_pct: g.retail_holding_pct,
      delivery_value_cr: g.delivery_value_cr,
      exclusion_reasons: g.exclusion_reasons || [],
    })),
    industry_summary: industrySummary,
  };

  // 7. Write raw scan to runs/ (derivable — re-fetchable from APIs; classified
  // signals are the stored output, written by gainersClassifier → events).
  const dtoPaths = StorageService.getEventDtoPaths(dtoKind, mDate);
  StorageService.init();
  await StorageService.saveJson(dtoPaths.jsonPath, output);
  log(`[gainers_scanner] Written → ${dtoPaths.jsonPath}\n`);
  return output;
}

module.exports = {
  main,
  // pure
  quarterDate,
  lastTradingDay,
  istToday,
  istHour,
  resolveMarketDate,
  DATA_SETTLED_IST_HOUR,
  filterNoise,
  sectorBreadth,
  applyQualityFilters,
  deriveNseDelivery,
  deriveBseDelivery,
  priceActionSignals,
  computeRsi,
  hasMaterialAnnouncement,
  HIGH_DELIVERY_PCT,
  DECENT_DELIVERY_PCT,
  median,
  toNseDdMmYyyy,
  VOL_DELIVERY_HISTORY_DAYS,

  // api-bound

  fetchAnnouncementsBatch,
  aggregateToDaily,
  fetchPrices,
  fetchVolumeDeliveryRatios30d,
  fetchTopGainers,
  fetchTopWeeklyGainers,
  fetchVolumeRocketing,
  fetchVolumeRocketingTickers,
  fetchRetailHoldings,
  fetchMarketCapAndPE,
  fetchDeliveryPerSymbol,
  fetchIndustryScan,
  fetchConcallSentiment,
  parseConcallScanRows,
  CONCALL_SCAN_ROW_INDEX,
  normaliseGainer,
  mapLimit,
  toFloat,
  pick,
  defaultSleep,
  istNowIso,
  // constants
  DEFAULT_TOP_N,
  VOLUME_ROCKETING_SCAN_ID,
  QUALITY_FILTERS,
};

if (require.main === module) {
  runMainWithFailureReport(
    'daily-gainers-signal-stockmarket',
    async (jobName) => {
      // API-usage audit: jobName is resolved once and passed explicitly to every
      // consumer below (the stockscans client's HttpClient instance, and flush())
      // — never a shared/global "active job" (see lib/apiUsageTracker.js's header).
      stockscans.setJobName(jobName);
      const dateArg = argValue('--date');
      const marketDate = dateArg ? new Date(`${dateArg}T00:00:00Z`) : undefined;
      const topNArg = argValue('--top-n');
      const topN = topNArg ? Number(topNArg) : DEFAULT_TOP_N;
      if (!Number.isFinite(topN) || topN <= 0) {
        throw new Error(`--top-n must be a positive number, got "${topNArg}"`);
      }
      const output = await main({ marketDate, topN, jobName });
      apiUsageTracker.flush(jobName);
      process.stdout.write(JSON.stringify(output));
    },
    { stage: 'scanner' }
  );
}
