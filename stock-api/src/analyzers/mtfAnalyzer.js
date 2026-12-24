'use strict';

const { sanitizeCompanyId } = require('../utils/companyId');

/**
 * Pure MTF merger, metrics extractor, and deterministic fragility classifier.
 *
 * Encodes learnings from docs/mtf-flush-signal/SPEC.md, @Shashank1171 (2026-10-11, 2026-10-27,
 * 2026-11-26), @SureshKBN (2026-08-12), and the live NSE+BSE disclosure verification:
 *   1. Never sum a published exchange with an unpublished (404) exchange on the same date —
 *      hold partial dates separately in `pendingDates` so charts never display a fake drop.
 *   2. Track share-count (`qty`) deltas for velocity so price inflation doesn't disguise unwinds.
 *   3. Measure `daysToUnwind = combinedCr / avgVal20Cr` to quantify exit-door congestion.
 *   4. Flag corporate-action price discontinuities (> 0.5%) in the trailing 10 sessions.
 */

const MTF_THRESH = Object.freeze({
  caGap: 0.005,
  criticalDaysToUnwind: 5.0,
  elevatedDaysToUnwind: 2.0,
  highBookCr: 100,
  liquidBookCr: 20,
  stretchedRet60Pct: 35,
  peakCrowdedPct: -10,
  deepUnwindPct: -20,
});

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const round2 = (x) => (isNum(x) ? Math.round(x * 100) / 100 : null);
const pctDelta = (cur, base) =>
  isNum(cur) && isNum(base) && base > 0 ? Math.round((cur / base - 1) * 1000) / 10 : null;

/**
 * @typedef {Object} MtfDailyPoint
 * @property {string} date ISO date YYYY-MM-DD
 * @property {number} nseCr NSE funded amount (₹ Cr)
 * @property {number} bseCr BSE funded amount (₹ Cr)
 * @property {number} totalCr Combined NSE+BSE funded amount (₹ Cr)
 * @property {number} nseQty NSE shares financed
 * @property {number} bseQty BSE shares financed
 * @property {number} totalQty Combined NSE+BSE shares financed
 * @property {number|null} close Close price (₹)
 * @property {'mtf.trading'|'exchange'|'merged'} source
 */

/**
 * @typedef {Object} MtfPendingDate
 * @property {string} date
 * @property {boolean} nsePublished
 * @property {boolean} bsePublished
 * @property {number|null} nseCr
 * @property {number|null} bseCr
 * @property {number|null} nseQty
 * @property {number|null} bseQty
 * @property {number|null} close
 */

/**
 * @typedef {Object} MtfMetricsSummary
 * @property {string} symbol
 * @property {string|null} lastDate
 * @property {number|null} totalCr
 * @property {number|null} nseCr
 * @property {number|null} bseCr
 * @property {number|null} totalQty
 * @property {number|null} close
 * @property {number|null} q5dPct
 * @property {number|null} q10dPct
 * @property {number|null} q20dPct
 * @property {number|null} q60dPct
 * @property {number|null} cr5dPct
 * @property {number|null} cr10dPct
 * @property {number|null} peak60Cr
 * @property {string|null} peak60Date
 * @property {number|null} vsPeak60Pct
 * @property {number|null} avgVal20Cr
 * @property {number|null} daysToUnwind
 * @property {number|null} ret20dPct
 * @property {number|null} ret60dPct
 * @property {number|null} pctFrom52Hi
 * @property {boolean} caFlag
 * @property {'CRITICAL'|'ELEVATED'|'MODERATE'|'LOW'|'NO_DATA'} riskBand
 * @property {string[]} riskFlags
 */

/**
 * Merge historical `mtf.trading` NSE+BSE series with newer official exchange daily rows.
 * Enforces the partial-exchange guardrail: if an exchange date beyond the historical series
 * has only one of NSE or BSE published, it is placed into `pendingDates` rather than `series`.
 *
 * @param {Object} input
 * @param {Array<{date:string, amtLakhs:number, qty:number, close?:number|null}>} [input.nseHistory]
 * @param {Array<{date:string, amtLakhs:number, qty:number, close?:number|null}>} [input.bseHistory]
 * @param {Array<{date:string, nse?:{amtLakhs:number, qty:number}|null, bse?:{amtLakhs:number, qty:number}|null, close?:number|null}>} [input.officialDays]
 * @returns {{series: MtfDailyPoint[], pendingDates: MtfPendingDate[]}}
 */
function mergeMtfSeries({ nseHistory = [], bseHistory = [], officialDays = [] } = {}) {
  const nMap = new Map();
  const bMap = new Map();
  const cMap = new Map();

  for (const r of nseHistory || []) {
    nMap.set(r.date, { amtLakhs: Number(r.amtLakhs) || 0, qty: Number(r.qty) || 0 });
    if (isNum(r.close)) cMap.set(r.date, r.close);
  }
  for (const r of bseHistory || []) {
    bMap.set(r.date, { amtLakhs: Number(r.amtLakhs) || 0, qty: Number(r.qty) || 0 });
    if (isNum(r.close) && !cMap.has(r.date)) cMap.set(r.date, r.close);
  }

  const allDates = new Set([...nMap.keys(), ...bMap.keys()]);
  const pendingDates = [];
  const sourceMap = new Map();
  for (const d of allDates) sourceMap.set(d, 'mtf.trading');

  for (const day of officialDays || []) {
    if (!day || !day.date) continue;
    if (isNum(day.close)) cMap.set(day.date, day.close);
    const hasNse = !!day.nse;
    const hasBse = !!day.bse;
    if (hasNse && hasBse) {
      nMap.set(day.date, {
        amtLakhs: Number(day.nse.amtLakhs) || 0,
        qty: Number(day.nse.qty) || 0,
      });
      bMap.set(day.date, {
        amtLakhs: Number(day.bse.amtLakhs) || 0,
        qty: Number(day.bse.qty) || 0,
      });
      allDates.add(day.date);
      sourceMap.set(day.date, 'exchange');
    } else if (hasNse || hasBse) {
      if (allDates.has(day.date)) {
        // Fill missing side only if the historical series already had that date
        if (hasNse)
          nMap.set(day.date, {
            amtLakhs: Number(day.nse.amtLakhs) || 0,
            qty: Number(day.nse.qty) || 0,
          });
        if (hasBse)
          bMap.set(day.date, {
            amtLakhs: Number(day.bse.amtLakhs) || 0,
            qty: Number(day.bse.qty) || 0,
          });
        sourceMap.set(day.date, 'merged');
      } else {
        // Guardrail: never plot a partial-exchange day as a combined bar
        pendingDates.push({
          date: day.date,
          nsePublished: hasNse,
          bsePublished: hasBse,
          nseCr: hasNse ? round2((Number(day.nse.amtLakhs) || 0) / 100) : null,
          bseCr: hasBse ? round2((Number(day.bse.amtLakhs) || 0) / 100) : null,
          nseQty: hasNse ? Math.round(Number(day.nse.qty) || 0) : null,
          bseQty: hasBse ? Math.round(Number(day.bse.qty) || 0) : null,
          close: cMap.get(day.date) ?? null,
        });
      }
    }
  }

  const series = [...allDates].sort().map((date) => {
    const n = nMap.get(date) || { amtLakhs: 0, qty: 0 };
    const b = bMap.get(date) || { amtLakhs: 0, qty: 0 };
    const nseCr = round2(n.amtLakhs / 100);
    const bseCr = round2(b.amtLakhs / 100);
    return {
      date,
      nseCr,
      bseCr,
      totalCr: round2((n.amtLakhs + b.amtLakhs) / 100),
      nseQty: Math.round(n.qty),
      bseQty: Math.round(b.qty),
      totalQty: Math.round(n.qty + b.qty),
      close: cMap.get(date) ?? null,
      source: sourceMap.get(date) || 'mtf.trading',
    };
  });

  pendingDates.sort((a, b) => a.date.localeCompare(b.date));
  return { series, pendingDates };
}

/**
 * Deterministic MTF fragility band from overhang, crowding, and velocity metrics.
 * Pure helper; does NOT incorporate FA news (that belongs in the agent Analysis pass).
 *
 * @param {Object} m
 * @returns {{riskBand: 'CRITICAL'|'ELEVATED'|'MODERATE'|'LOW'|'NO_DATA', riskFlags: string[]}}
 */
function classifyMtfRisk(m) {
  if (!m || !isNum(m.totalCr) || m.totalCr <= 0) {
    return { riskBand: 'NO_DATA', riskFlags: ['no-mtf-book'] };
  }
  const flags = [];
  if (isNum(m.daysToUnwind) && m.daysToUnwind >= MTF_THRESH.criticalDaysToUnwind) {
    flags.push('high-days-to-unwind>=5d');
  } else if (isNum(m.daysToUnwind) && m.daysToUnwind >= MTF_THRESH.elevatedDaysToUnwind) {
    flags.push('elevated-days-to-unwind>=2d');
  }
  if (m.totalCr >= MTF_THRESH.highBookCr) flags.push('large-book>=100Cr');
  if (isNum(m.vsPeak60Pct) && m.vsPeak60Pct >= MTF_THRESH.peakCrowdedPct) {
    flags.push('near-60d-mtf-peak');
  } else if (isNum(m.vsPeak60Pct) && m.vsPeak60Pct <= MTF_THRESH.deepUnwindPct) {
    flags.push('already-unwinding-vs-peak');
  }
  if (isNum(m.q60dPct) && m.q60dPct >= 50) flags.push('rapid-60d-mtf-buildup');
  if (isNum(m.ret60dPct) && m.ret60dPct >= MTF_THRESH.stretchedRet60Pct) {
    flags.push('stretched-60d-rally');
  }
  if (m.caFlag) flags.push('ca-discontinuity-in-10d');

  const dtu = m.daysToUnwind ?? 0;
  const nearPeak = isNum(m.vsPeak60Pct) && m.vsPeak60Pct >= MTF_THRESH.peakCrowdedPct;
  const large = m.totalCr >= MTF_THRESH.highBookCr;
  const rapidBuild = isNum(m.q60dPct) && m.q60dPct >= 50;
  const stretched = isNum(m.ret60dPct) && m.ret60dPct >= MTF_THRESH.stretchedRet60Pct;

  let riskBand = 'LOW';
  if (dtu >= MTF_THRESH.criticalDaysToUnwind || (large && nearPeak && (rapidBuild || stretched))) {
    riskBand = 'CRITICAL';
  } else if (
    dtu >= MTF_THRESH.elevatedDaysToUnwind ||
    (m.totalCr >= MTF_THRESH.liquidBookCr && (rapidBuild || (large && stretched)))
  ) {
    riskBand = 'ELEVATED';
  } else if (m.totalCr >= MTF_THRESH.liquidBookCr) {
    riskBand = 'MODERATE';
  }
  return { riskBand, riskFlags: flags };
}

/**
 * Compute MTF overhang, share-count momentum, CA guard, and risk band from merged MTF + OHLCV.
 * @param {string} symbol
 * @param {MtfDailyPoint[]} series Ascending merged MTF series
 * @param {Array<{date:string, close:number, high?:number, prevClose?:number, totalTradedValue?:number}>} [candles] Ascending OHLCV candles
 * @returns {MtfMetricsSummary}
 */
function computeMtfMetrics(symbol, series, candles = []) {
  const sym = sanitizeCompanyId(symbol);
  let avgVal20Cr = null;
  let ret20dPct = null;
  let ret60dPct = null;
  let pctFrom52Hi = null;
  let caFlag = false;

  if (Array.isArray(candles) && candles.length > 0) {
    const lastC = candles[candles.length - 1];
    const win20 = candles.slice(-20);
    const valSum = win20.reduce((s, c) => s + (Number(c.totalTradedValue) || 0), 0);
    avgVal20Cr = win20.length > 0 && valSum > 0 ? round2(valSum / win20.length / 1e7) : null;
    if (candles.length >= 21) ret20dPct = pctDelta(lastC.close, candles[candles.length - 21].close);
    if (candles.length >= 61) ret60dPct = pctDelta(lastC.close, candles[candles.length - 61].close);
    const hi52 = Math.max(...candles.slice(-250).map((c) => Number(c.high || c.close) || 0));
    if (hi52 > 0) pctFrom52Hi = pctDelta(lastC.close, hi52);
    const startIdx = Math.max(1, candles.length - 10);
    for (let i = startIdx; i < candles.length; i++) {
      const prev = candles[i - 1].close;
      const pc = candles[i].prevClose;
      if (
        isNum(pc) &&
        pc > 0 &&
        isNum(prev) &&
        prev > 0 &&
        Math.abs(pc / prev - 1) > MTF_THRESH.caGap
      ) {
        caFlag = true;
      }
    }
  }

  if (!Array.isArray(series) || series.length === 0) {
    return {
      symbol: sym,
      lastDate: null,
      totalCr: null,
      nseCr: null,
      bseCr: null,
      totalQty: null,
      close: null,
      q5dPct: null,
      q10dPct: null,
      q20dPct: null,
      q60dPct: null,
      cr5dPct: null,
      cr10dPct: null,
      peak60Cr: null,
      peak60Date: null,
      vsPeak60Pct: null,
      avgVal20Cr,
      daysToUnwind: null,
      ret20dPct,
      ret60dPct,
      pctFrom52Hi,
      caFlag,
      riskBand: 'NO_DATA',
      riskFlags: ['no-mtf-book'],
    };
  }

  const last = series[series.length - 1];
  const atBack = (k) => (series.length > k ? series[series.length - 1 - k] : series[0]);
  const win60 = series.slice(-60);
  const peak60 = win60.reduce((best, r) => (r.totalCr >= best.totalCr ? r : best), win60[0]);
  const daysToUnwind =
    isNum(last.totalCr) && isNum(avgVal20Cr) && avgVal20Cr > 0
      ? round2(last.totalCr / avgVal20Cr)
      : null;

  const base = {
    symbol: sym,
    lastDate: last.date,
    totalCr: last.totalCr,
    nseCr: last.nseCr,
    bseCr: last.bseCr,
    totalQty: last.totalQty,
    close: last.close,
    q5dPct: pctDelta(last.totalQty, atBack(5).totalQty),
    q10dPct: pctDelta(last.totalQty, atBack(10).totalQty),
    q20dPct: pctDelta(last.totalQty, atBack(20).totalQty),
    q60dPct: pctDelta(last.totalQty, atBack(60).totalQty),
    cr5dPct: pctDelta(last.totalCr, atBack(5).totalCr),
    cr10dPct: pctDelta(last.totalCr, atBack(10).totalCr),
    peak60Cr: peak60.totalCr,
    peak60Date: peak60.date,
    vsPeak60Pct: pctDelta(last.totalCr, peak60.totalCr),
    avgVal20Cr,
    daysToUnwind,
    ret20dPct,
    ret60dPct,
    pctFrom52Hi,
    caFlag,
  };
  return { ...base, ...classifyMtfRisk(base) };
}

/**
 * Orchestrate full MTF extraction + analysis for one symbol using injected clients.
 * @param {string} symbol
 * @param {Object} deps
 * @param {Object} deps.mtfTrading MtfTradingClient instance
 * @param {Object} deps.nse NseClient instance
 * @param {Object} deps.bse BseClient instance
 * @param {string[]} [deps.extraDates] ISO dates to fetch from official NSE/BSE files beyond mtf.trading
 * @param {Map<string, Object>|null} [deps.indexCache] Optional pre-fetched mtf.trading index
 * @param {Map<string, {nse:Array|null, bse:Array|null}>} [deps.dailyCache] Optional per-date exchange cache for batch runs
 * @returns {Promise<{summary: MtfMetricsSummary, series: MtfDailyPoint[], pendingDates: MtfPendingDate[], recentCandles: Array}>}
 */
async function analyzeMtfSymbol(
  symbol,
  { mtfTrading, nse, bse, extraDates = [], indexCache = null, dailyCache = new Map() }
) {
  const sym = sanitizeCompanyId(symbol);
  const [nseHistory, bseHistory, candles] = await Promise.all([
    mtfTrading.getStockSeries('NSE', sym).catch(() => null),
    mtfTrading.getStockSeries('BSE', sym).catch(() => null),
    nse.getHistoricalOhlcv(sym, { days: 250 }).catch(() => []),
  ]);

  let isin = null;
  if (indexCache) {
    const entry = indexCache[`NSE:${sym}`] || indexCache[`BSE:${sym}`];
    if (entry && entry.isin) isin = entry.isin;
  }

  const officialDays = [];
  const candleClose = new Map((candles || []).map((c) => [c.date, c.close]));
  for (const date of extraDates) {
    if (!dailyCache.has(date)) {
      const [nseRows, bseRows] = await Promise.all([
        nse.getDailyMtf(date).catch(() => null),
        bse.getDailyMtf(date).catch(() => null),
      ]);
      dailyCache.set(date, { nse: nseRows, bse: bseRows });
    }
    const dayRows = dailyCache.get(date);
    const nRow = dayRows.nse ? dayRows.nse.find((r) => r.symbol === sym) || null : null;
    const bRow = dayRows.bse && isin ? dayRows.bse.find((r) => r.isin === isin) || null : null;
    officialDays.push({
      date,
      nse: nRow,
      bse: bRow,
      close: candleClose.get(date) ?? null,
    });
  }

  const { series, pendingDates } = mergeMtfSeries({
    nseHistory: nseHistory || [],
    bseHistory: bseHistory || [],
    officialDays,
  });
  const summary = computeMtfMetrics(sym, series, candles || []);
  return {
    summary,
    series,
    pendingDates,
    recentCandles: (candles || []).slice(-10),
  };
}

module.exports = {
  MTF_THRESH,
  mergeMtfSeries,
  classifyMtfRisk,
  computeMtfMetrics,
  analyzeMtfSymbol,
};
