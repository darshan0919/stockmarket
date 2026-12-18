'use strict';

const { ema, sma } = require('../indicators');

/**
 * Strategy: Volume Spike (>3x 60D avg) -> Pullback near 9EMA (1-2%) -> Exit within 1 month.
 *
 * Evaluates BOTH:
 *   1. Literal / Oracle MFE ("highest price within next month"): theoretical ceiling
 *      `max(high[e+1..e+holdDays])` + MAE drawdown before that peak.
 *   2. Causal / Zero-Lookahead Exits within 1 month (`holdDays = 21` trading sessions):
 *      fixed 21D close, 9EMA close-trail, +10% target / 21D time stop, -7% SL / +15% TP / 21D,
 *      -5% SL / 9EMA trail / 21D, and 5% trailing stop off prior close peak.
 *
 * Strictly causal: `avgVol60[t]` uses `[t-60, t-1]`, entry occurs only at `d > t`, and
 * every causal exit uses only information available at or before its exit bar.
 */

const DEFAULT_PARAMS = Object.freeze({
  volLookback: 60,
  volMultiplier: 3.0,
  emaPeriod: 9,
  bandPct: 2.0, // 1.0 - 2.0 (%)
  maxWaitDays: 15, // sessions after event to find pullback
  holdDays: 21, // ~1 calendar month (21 trading sessions)
  entryMode: 'close_band', // 'close_band' | 'next_open' | 'intraday_touch'
  pullbackMode: 'any', // 'any' | 'from_above'
  overlapPolicy: 'non_overlapping', // 'non_overlapping' | 'cooldown'
  cooldownDays: 5,
  skipGapBelow: true, // for intraday_touch: skip if open gaps strictly below lower band
  minAvgVolume: 1, // > 0
  roundTripCostPct: 0.25, // Indian equity delivery STT + stamp + exchange + slippage
});

/**
 * Evaluate all causal exit rules + oracle 1-month MFE/MAE for a single entry.
 *
 * @param {import('../dataHygiene').BacktestCandle[]} candles
 * @param {Array<number|null>} emaArr
 * @param {number} entryIdx
 * @param {number} entryPrice
 * @param {number} holdDays
 * @param {number} costPct
 * @returns {Object}
 */
function evaluateExits(candles, emaArr, entryIdx, entryPrice, holdDays, costPct) {
  const endIdx = entryIdx + holdDays;
  let peakHighPrice = -Infinity;
  let peakHighDay = 1;
  let peakClosePrice = -Infinity;
  let peakCloseDay = 1;
  let minLowPrice = Infinity;

  // Causal exit trackers
  let ema9Exit = null;
  let tp10Exit = null;
  let sl7Tp15Exit = null;
  let sl5Ema9Exit = null;
  let trail5Exit = null;

  let runningPeakClose = entryPrice;
  const sl7Price = entryPrice * 0.93;
  const sl5Price = entryPrice * 0.95;
  const tp10Price = entryPrice * 1.1;
  const tp15Price = entryPrice * 1.15;

  for (let k = entryIdx + 1; k <= endIdx; k++) {
    const bar = candles[k];
    const dayOffset = k - entryIdx;

    if (bar.high > peakHighPrice) {
      peakHighPrice = bar.high;
      peakHighDay = dayOffset;
    }
    if (bar.close > peakClosePrice) {
      peakClosePrice = bar.close;
      peakCloseDay = dayOffset;
    }
    if (bar.low < minLowPrice) {
      minLowPrice = bar.low;
    }

    // 1. 9EMA close-trail
    if (!ema9Exit && emaArr[k] != null && bar.close < emaArr[k]) {
      ema9Exit = { price: bar.close, days: dayOffset, reason: 'ema9_break' };
    }

    // 2. +10% target or 21D time stop
    if (!tp10Exit && bar.high >= tp10Price) {
      const fill = bar.open >= tp10Price ? bar.open : tp10Price;
      tp10Exit = { price: fill, days: dayOffset, reason: 'tp10' };
    }

    // 3. -7% SL / +15% TP / 21D time stop (conservative: check SL before TP on same bar)
    if (!sl7Tp15Exit) {
      if (bar.low <= sl7Price) {
        const fill = bar.open <= sl7Price ? bar.open : sl7Price;
        sl7Tp15Exit = { price: fill, days: dayOffset, reason: 'sl7' };
      } else if (bar.high >= tp15Price) {
        const fill = bar.open >= tp15Price ? bar.open : tp15Price;
        sl7Tp15Exit = { price: fill, days: dayOffset, reason: 'tp15' };
      }
    }

    // 4. -5% initial SL OR 9EMA close-trail
    if (!sl5Ema9Exit) {
      if (bar.low <= sl5Price) {
        const fill = bar.open <= sl5Price ? bar.open : sl5Price;
        sl5Ema9Exit = { price: fill, days: dayOffset, reason: 'sl5' };
      } else if (emaArr[k] != null && bar.close < emaArr[k]) {
        sl5Ema9Exit = { price: bar.close, days: dayOffset, reason: 'ema9_break' };
      }
    }

    // 5. 5% trailing stop off prior close peak (zero intraday peak-before-trough look-ahead)
    if (!trail5Exit) {
      const trailLevel = runningPeakClose * 0.95;
      if (bar.low <= trailLevel) {
        const fill = bar.open <= trailLevel ? bar.open : trailLevel;
        trail5Exit = { price: fill, days: dayOffset, reason: 'trail5' };
      }
    }
    if (bar.close > runningPeakClose) {
      runningPeakClose = bar.close;
    }
  }

  // MAE strictly up to and including peakHighDay (what drawdown did the holder endure before peak?)
  let minLowBeforePeak = Infinity;
  for (let k = entryIdx + 1; k <= entryIdx + peakHighDay; k++) {
    if (candles[k].low < minLowBeforePeak) minLowBeforePeak = candles[k].low;
  }

  const timeStopPrice = candles[endIdx].close;
  if (!ema9Exit) ema9Exit = { price: timeStopPrice, days: holdDays, reason: 'time_stop' };
  if (!tp10Exit) tp10Exit = { price: timeStopPrice, days: holdDays, reason: 'time_stop' };
  if (!sl7Tp15Exit) sl7Tp15Exit = { price: timeStopPrice, days: holdDays, reason: 'time_stop' };
  if (!sl5Ema9Exit) sl5Ema9Exit = { price: timeStopPrice, days: holdDays, reason: 'time_stop' };
  if (!trail5Exit) trail5Exit = { price: timeStopPrice, days: holdDays, reason: 'time_stop' };

  const grossPct = (px) => (px / entryPrice - 1) * 100;
  const netPct = (px) => grossPct(px) - costPct;

  return {
    entryDate: candles[entryIdx].date,
    entryPrice,
    exitHorizonDate: candles[endIdx].date,
    // Oracle ("Exit: within next month at highest price")
    peakHighPrice,
    peakHighDate: candles[entryIdx + peakHighDay].date,
    peakHighDay,
    mfeHighGrossPct: grossPct(peakHighPrice),
    mfeHighNetPct: netPct(peakHighPrice),
    peakClosePrice,
    peakCloseDay,
    mfeCloseGrossPct: grossPct(peakClosePrice),
    maePct: grossPct(minLowPrice),
    maeBeforePeakPct: grossPct(minLowBeforePeak),
    // Causal exits (zero look-ahead)
    exits: {
      hold_21d: {
        grossPct: grossPct(timeStopPrice),
        netPct: netPct(timeStopPrice),
        days: holdDays,
        reason: 'time_stop',
      },
      ema9_trail: {
        grossPct: grossPct(ema9Exit.price),
        netPct: netPct(ema9Exit.price),
        days: ema9Exit.days,
        reason: ema9Exit.reason,
      },
      tp10_or_21d: {
        grossPct: grossPct(tp10Exit.price),
        netPct: netPct(tp10Exit.price),
        days: tp10Exit.days,
        reason: tp10Exit.reason,
      },
      sl7_tp15_or_21d: {
        grossPct: grossPct(sl7Tp15Exit.price),
        netPct: netPct(sl7Tp15Exit.price),
        days: sl7Tp15Exit.days,
        reason: sl7Tp15Exit.reason,
      },
      sl5_ema9_or_21d: {
        grossPct: grossPct(sl5Ema9Exit.price),
        netPct: netPct(sl5Ema9Exit.price),
        days: sl5Ema9Exit.days,
        reason: sl5Ema9Exit.reason,
      },
      trail5_off_peak: {
        grossPct: grossPct(trail5Exit.price),
        netPct: netPct(trail5Exit.price),
        days: trail5Exit.days,
        reason: trail5Exit.reason,
      },
    },
  };
}

/**
 * Attempt to find the pullback entry inside `(eventIdx, eventIdx + maxWaitDays]`.
 *
 * @private
 */
function findPullbackEntry(candles, emaArr, eventIdx, p) {
  const n = candles.length;
  const maxSignalIdx =
    p.entryMode === 'next_open'
      ? Math.min(eventIdx + p.maxWaitDays, n - 2 - p.holdDays)
      : Math.min(eventIdx + p.maxWaitDays, n - 1 - p.holdDays);

  if (maxSignalIdx <= eventIdx) return null;

  const bandFrac = p.bandPct / 100;
  let sawAboveBand =
    emaArr[eventIdx] != null && candles[eventIdx].close > emaArr[eventIdx] * (1 + bandFrac);

  for (let d = eventIdx + 1; d <= maxSignalIdx; d++) {
    const bar = candles[d];
    const prev = candles[d - 1];
    const emaVal = emaArr[d];
    const prevEma = emaArr[d - 1];

    if (p.entryMode === 'intraday_touch') {
      if (prevEma == null) continue;
      const upper = prevEma * (1 + bandFrac);
      const lower = prevEma * (1 - bandFrac);

      const pullbackOk = p.pullbackMode !== 'from_above' || (sawAboveBand && bar.open >= lower);

      if (pullbackOk && bar.low <= upper && bar.high >= lower) {
        if (bar.open < lower && p.skipGapBelow) {
          if (bar.close > upper) sawAboveBand = true;
          continue;
        }
        const entryPrice = bar.open > upper ? upper : bar.open;
        return {
          signalIdx: d,
          entryIdx: d,
          entryPrice,
          distFromEma9Pct: (entryPrice / prevEma - 1) * 100,
          waitDays: d - eventIdx,
        };
      }
      if (emaVal != null && bar.close > emaVal * (1 + bandFrac)) {
        sawAboveBand = true;
      }
      continue;
    }

    // 'close_band' or 'next_open'
    if (emaVal == null) continue;
    const distPct = (Math.abs(bar.close - emaVal) / emaVal) * 100;
    const pullbackOk = p.pullbackMode !== 'from_above' || (sawAboveBand && bar.close <= prev.close);

    if (distPct <= p.bandPct && pullbackOk) {
      const entryIdx = p.entryMode === 'next_open' ? d + 1 : d;
      const entryPrice = p.entryMode === 'next_open' ? candles[entryIdx].open : bar.close;
      return {
        signalIdx: d,
        entryIdx,
        entryPrice,
        distFromEma9Pct: (bar.close / emaVal - 1) * 100,
        waitDays: entryIdx - eventIdx,
      };
    }

    if (bar.close > emaVal * (1 + bandFrac)) {
      sawAboveBand = true;
    }
  }

  return null;
}

/**
 * Run the Volume Spike -> 9EMA Pullback -> 1M Exit strategy over a single clean
 * chronological candle segment.
 *
 * @param {import('../dataHygiene').BacktestCandle[]} candles
 * @param {Object} [meta={}] - Ticker metadata (`ticker`, `mcapCr`, `exchange`, etc.)
 * @param {Object} [params={}] - Strategy parameters overriding `DEFAULT_PARAMS`
 * @returns {{ eventsCount: number, expiredCount: number, trades: Array<Object> }}
 */
function runOnSegment(candles, meta = {}, params = {}) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const n = candles.length;
  const minNeeded = p.volLookback + p.holdDays + 2;
  if (n < minNeeded) return { eventsCount: 0, expiredCount: 0, trades: [] };

  const closes = new Array(n);
  const volumes = new Array(n);
  const turnovers = new Array(n);
  for (let i = 0; i < n; i++) {
    closes[i] = candles[i].close;
    volumes[i] = candles[i].volume;
    turnovers[i] = candles[i].close * candles[i].volume;
  }

  const emaArr = ema(closes, p.emaPeriod);
  const avgVolArr = sma(volumes, p.volLookback, true);
  const avgTurnArr = sma(turnovers, p.volLookback, true);
  const sma200Arr = sma(closes, 200, false);

  const trades = [];
  let eventsCount = 0;
  let expiredCount = 0;

  let t = p.volLookback;
  const maxEventIdx = n - 2 - p.holdDays;

  while (t <= maxEventIdx) {
    const avgVol = avgVolArr[t];
    const emaVal = emaArr[t];
    if (
      avgVol != null &&
      avgVol >= p.minAvgVolume &&
      emaVal != null &&
      volumes[t] > p.volMultiplier * avgVol
    ) {
      eventsCount++;
      const entry = findPullbackEntry(candles, emaArr, t, p);
      if (!entry) {
        expiredCount++;
        t += p.overlapPolicy === 'non_overlapping' ? p.maxWaitDays + 1 : p.cooldownDays;
        continue;
      }

      const evBar = candles[t];
      const prevBar = candles[t - 1];
      const eventRetPct = (evBar.close / prevBar.close - 1) * 100;
      const eventDir =
        evBar.close > prevBar.close ? 'up' : evBar.close < prevBar.close ? 'down' : 'flat';
      const avgTurnoverCr = avgTurnArr[t] != null ? avgTurnArr[t] / 1e7 : null;
      const eventTurnoverCr = (evBar.close * evBar.volume) / 1e7;

      const exitStats = evaluateExits(
        candles,
        emaArr,
        entry.entryIdx,
        entry.entryPrice,
        p.holdDays,
        p.roundTripCostPct
      );

      trades.push({
        ticker: meta.ticker || null,
        exchange: meta.exchange || null,
        mcapCr: meta.mcapCr ?? null,
        eventDate: evBar.date,
        eventClose: evBar.close,
        eventVol: evBar.volume,
        avgVol60: avgVol,
        volMultiple: evBar.volume / avgVol,
        eventReturnPct: eventRetPct,
        eventDir,
        eventAboveEma9: evBar.close > emaVal,
        eventDistFromEma9Pct: (evBar.close / emaVal - 1) * 100,
        aboveSma200: sma200Arr[t] != null ? evBar.close > sma200Arr[t] : null,
        avgTurnoverCr,
        eventTurnoverCr,
        waitDays: entry.waitDays,
        distFromEma9Pct: entry.distFromEma9Pct,
        ...exitStats,
      });

      if (p.overlapPolicy === 'non_overlapping') {
        t = entry.entryIdx + p.holdDays + 1;
      } else {
        t += p.cooldownDays;
      }
    } else {
      t++;
    }
  }

  return { eventsCount, expiredCount, trades };
}

module.exports = {
  DEFAULT_PARAMS,
  evaluateExits,
  runOnSegment,
};
