'use strict';

/**
 * Candle normalization & data-hygiene segmentation for backtesting.
 *
 * Accepts Stockscans tuple rows `[date, open, high, low, close, volume]` or
 * candle objects `{ date, open, high, low, close, volume }`, sorts chronologically,
 * deduplicates by date, drops invalid OHLC bars, and splits any series at extreme
 * unadjusted corporate-action discontinuities so EMAs and returns never span a
 * corrupt/unadjusted split jump.
 */

/**
 * @typedef {Object} BacktestCandle
 * @property {string} date - Trade date 'YYYY-MM-DD'
 * @property {number} open - Open price (> 0)
 * @property {number} high - High price (> 0)
 * @property {number} low - Low price (> 0)
 * @property {number} close - Close price (> 0)
 * @property {number} volume - Traded share quantity (>= 0)
 */

/**
 * @typedef {Object} SanitizeStats
 * @property {number} rawCount
 * @property {number} validCount
 * @property {number} droppedInvalid
 * @property {number} duplicatesRemoved
 * @property {number} discontinuities
 * @property {number} segmentsCount
 */

/**
 * Normalize raw candle rows into ascending valid `BacktestCandle[]`.
 *
 * @param {Array} rawRows
 * @returns {{ candles: BacktestCandle[], droppedInvalid: number, duplicatesRemoved: number }}
 */
function normalizeOhlcvRows(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { candles: [], droppedInvalid: 0, duplicatesRemoved: 0 };
  }

  let droppedInvalid = 0;
  const parsed = [];

  for (const row of rawRows) {
    let date;
    let o;
    let h;
    let l;
    let c;
    let v;
    let src = null;

    if (Array.isArray(row)) {
      date = String(row[0] || '').slice(0, 10);
      o = Number(row[1]);
      h = Number(row[2]);
      l = Number(row[3]);
      c = Number(row[4]);
      v = Number(row[5]);
      src = row[6] ? String(row[6]) : null;
    } else if (row && typeof row === 'object') {
      date = String(row.date || row.t || '').slice(0, 10);
      o = Number(row.open ?? row.o);
      h = Number(row.high ?? row.h);
      l = Number(row.low ?? row.l);
      c = Number(row.close ?? row.c);
      v = Number(row.volume ?? row.v ?? 0);
      src = row.source ? String(row.source) : null;
    } else {
      droppedInvalid++;
      continue;
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !(o > 0) ||
      !(h > 0) ||
      !(l > 0) ||
      !(c > 0) ||
      !Number.isFinite(v) ||
      v < 0
    ) {
      droppedInvalid++;
      continue;
    }

    // Repair minor OHLC inversion if high/low slightly out of bounds due to feed rounding
    const high = Math.max(h, o, c, l);
    const low = Math.min(l, o, c, h);

    parsed.push(
      src
        ? { date, open: o, high, low, close: c, volume: v, source: src }
        : { date, open: o, high, low, close: c, volume: v }
    );
  }

  parsed.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const deduped = [];
  let duplicatesRemoved = 0;
  for (const bar of parsed) {
    if (deduped.length > 0 && deduped[deduped.length - 1].date === bar.date) {
      // Keep the later / higher-volume entry for the same trade date
      deduped[deduped.length - 1] = bar;
      duplicatesRemoved++;
    } else {
      deduped.push(bar);
    }
  }

  return { candles: deduped, droppedInvalid, duplicatesRemoved };
}

/**
 * Split normalized ascending candles into clean contiguous segments whenever an
 * unadjusted split/bonus/reverse-split discontinuity occurs.
 *
 * SEBI daily price bands are at most +/-20% (with rare IPO day-1 volatility), so
 * a single-day close-to-close ratio > `maxUpRatio` or < `minDownRatio` (or an overnight
 * open-to-prior-close gap outside `[minGapRatio, maxGapRatio]`, catching unadjusted 1:1
 * bonuses at ~0.5x and 1:2 bonuses at ~0.67x) indicates a corporate-action or feed
 * discontinuity rather than genuine trading.
 *
 * @param {Array} rawRows
 * @param {Object} [opts]
 * @param {number} [opts.maxUpRatio=2.2]
 * @param {number} [opts.minDownRatio=0.72]
 * @param {number} [opts.maxGapRatio=1.35]
 * @param {number} [opts.minGapRatio=0.74]
 * @param {number} [opts.minSegmentBars=90]
 * @returns {{ segments: BacktestCandle[][], stats: SanitizeStats }}
 */
function sanitizeToCleanSegments(rawRows, opts = {}) {
  const {
    maxUpRatio = 2.2,
    minDownRatio = 0.72,
    maxGapRatio = 1.35,
    minGapRatio = 0.74,
    minSegmentBars = 90,
  } = opts;
  const { candles, droppedInvalid, duplicatesRemoved } = normalizeOhlcvRows(rawRows);

  if (candles.length === 0) {
    return {
      segments: [],
      stats: {
        rawCount: Array.isArray(rawRows) ? rawRows.length : 0,
        validCount: 0,
        droppedInvalid,
        duplicatesRemoved,
        discontinuities: 0,
        segmentsCount: 0,
      },
    };
  }

  const segments = [];
  let segStart = 0;
  let discontinuities = 0;

  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const closeRatio = candles[i].close / prevClose;
    const openGapRatio = candles[i].open / prevClose;
    const sourceChanged =
      candles[i].source != null &&
      candles[i - 1].source != null &&
      candles[i].source !== candles[i - 1].source;
    // Allow first 2 sessions for IPO listing anomaly without splitting
    if (
      sourceChanged ||
      (i - segStart > 2 &&
        (closeRatio > maxUpRatio ||
          closeRatio < minDownRatio ||
          openGapRatio > maxGapRatio ||
          openGapRatio < minGapRatio))
    ) {
      discontinuities++;
      const seg = candles.slice(segStart, i);
      if (seg.length >= minSegmentBars) segments.push(seg);
      segStart = i;
    }
  }

  const tail = candles.slice(segStart);
  if (tail.length >= minSegmentBars) segments.push(tail);

  return {
    segments,
    stats: {
      rawCount: Array.isArray(rawRows) ? rawRows.length : 0,
      validCount: candles.length,
      droppedInvalid,
      duplicatesRemoved,
      discontinuities,
      segmentsCount: segments.length,
    },
  };
}

module.exports = {
  normalizeOhlcvRows,
  sanitizeToCleanSegments,
};
