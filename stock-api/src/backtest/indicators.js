'use strict';

/**
 * Pure technical indicator helpers for the backtesting engine.
 * All functions operate on ascending chronological arrays and guarantee zero look-ahead.
 */

/**
 * Compute Exponential Moving Average (EMA) over a numeric series.
 * Seeded with SMA(period) at index `period - 1`, matching standard TradingView /
 * Stockscans / `technicalSetups.js` calculation.
 *
 * @param {number[]} values - Ascending numeric series (e.g. closing prices).
 * @param {number} period - EMA period (>= 1).
 * @returns {Array<number|null>} Array of same length; indices `< period - 1` are `null`.
 */
function ema(values, period) {
  if (!Array.isArray(values) || !Number.isInteger(period) || period < 1) {
    throw new Error(`ema: invalid period (${period})`);
  }
  const n = values.length;
  const out = new Array(n).fill(null);
  if (n < period) return out;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) return out;
    sum += v;
  }
  let prev = sum / period;
  out[period - 1] = prev;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      out[i] = null;
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/**
 * Compute Simple Moving Average (SMA) over a numeric series.
 *
 * @param {number[]} values - Ascending numeric series.
 * @param {number} period - Window length (>= 1).
 * @param {boolean} [excludeCurrent=false] - When true, computes the strictly trailing mean
 *   over `[i - period, i - 1]` (available at bar `i` without using `values[i]`).
 * @returns {Array<number|null>}
 */
function sma(values, period, excludeCurrent = false) {
  if (!Array.isArray(values) || !Number.isInteger(period) || period < 1) {
    throw new Error(`sma: invalid period (${period})`);
  }
  const n = values.length;
  const out = new Array(n).fill(null);
  const startIdx = excludeCurrent ? period : period - 1;
  if (n <= startIdx && excludeCurrent) return out;
  if (n < period) return out;

  // Prefix sum in O(N) while handling non-finite gaps gracefully
  const prefix = new Float64Array(n + 1);
  const badPrefix = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    const ok = Number.isFinite(v);
    prefix[i + 1] = prefix[i] + (ok ? v : 0);
    badPrefix[i + 1] = badPrefix[i] + (ok ? 0 : 1);
  }

  for (let i = startIdx; i < n; i++) {
    const lo = excludeCurrent ? i - period : i - period + 1;
    const hi = excludeCurrent ? i : i + 1;
    if (badPrefix[hi] - badPrefix[lo] === 0) {
      out[i] = (prefix[hi] - prefix[lo]) / period;
    }
  }
  return out;
}

/**
 * Compute Average True Range (Wilder's ATR) over daily OHLCV candles.
 *
 * @param {Array<{open:number, high:number, low:number, close:number}>} candles
 * @param {number} [period=14]
 * @returns {Array<number|null>}
 */
function atr(candles, period = 14) {
  if (!Array.isArray(candles) || !Number.isInteger(period) || period < 1) {
    throw new Error(`atr: invalid period (${period})`);
  }
  const n = candles.length;
  const out = new Array(n).fill(null);
  if (n <= period) return out;

  const tr = new Float64Array(n);
  tr[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < n; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }

  let sum = 0;
  for (let i = 1; i <= period; i++) sum += tr[i];
  let prev = sum / period;
  out[period] = prev;

  for (let i = period + 1; i < n; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

module.exports = {
  ema,
  sma,
  atr,
};
