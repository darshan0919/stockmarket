'use strict';

/**
 * Pure statistical aggregation and portfolio simulation helpers for backtesting.
 * Zero I/O, deterministic, and offline-testable.
 */

const round = (x, dp = 2) => {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

/**
 * Compute percentile from a pre-sorted ascending numeric array (linear interpolation).
 * @param {number[]} sorted
 * @param {number} p - Percentile in [0, 100]
 * @returns {number|null}
 */
function percentileSorted(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Summarize a numeric array of percentage returns.
 *
 * @param {number[]} values
 * @param {number[]} [holdDaysArr]
 * @returns {Object}
 */
function summarizeReturns(values, holdDaysArr = null) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const n = nums.length;
  if (n === 0) {
    return {
      n: 0,
      meanPct: null,
      medianPct: null,
      stdDevPct: null,
      p10Pct: null,
      p25Pct: null,
      p75Pct: null,
      p90Pct: null,
      winRatePct: null,
      pctAbove5: null,
      pctAbove10: null,
      pctAbove20: null,
      avgWinPct: null,
      avgLossPct: null,
      payoffRatio: null,
      profitFactor: null,
      tStat: null,
      avgHoldDays: null,
    };
  }

  let sum = 0;
  let winSum = 0;
  let winCount = 0;
  let lossSum = 0;
  let lossCount = 0;
  let c5 = 0;
  let c10 = 0;
  let c20 = 0;

  for (let i = 0; i < n; i++) {
    const v = nums[i];
    sum += v;
    if (v > 0) {
      winSum += v;
      winCount++;
    } else if (v < 0) {
      lossSum += v;
      lossCount++;
    }
    if (v >= 5) c5++;
    if (v >= 10) c10++;
    if (v >= 20) c20++;
  }

  const mean = sum / n;
  let sqDiff = 0;
  for (let i = 0; i < n; i++) {
    sqDiff += (nums[i] - mean) ** 2;
  }
  const sd = n > 1 ? Math.sqrt(sqDiff / (n - 1)) : 0;
  const sorted = [...nums].sort((a, b) => a - b);

  const avgWin = winCount > 0 ? winSum / winCount : null;
  const avgLoss = lossCount > 0 ? lossSum / lossCount : null;
  const payoffRatio =
    avgWin != null && avgLoss != null && avgLoss < 0 ? avgWin / Math.abs(avgLoss) : null;
  const profitFactor = lossSum < 0 ? winSum / Math.abs(lossSum) : winSum > 0 ? Infinity : null;
  const tStat = sd > 0 && n > 1 ? mean / (sd / Math.sqrt(n)) : null;

  let avgHoldDays = null;
  if (Array.isArray(holdDaysArr) && holdDaysArr.length === n) {
    avgHoldDays = round(holdDaysArr.reduce((a, b) => a + b, 0) / n, 1);
  }

  return {
    n,
    meanPct: round(mean, 2),
    medianPct: round(percentileSorted(sorted, 50), 2),
    stdDevPct: round(sd, 2),
    p10Pct: round(percentileSorted(sorted, 10), 2),
    p25Pct: round(percentileSorted(sorted, 25), 2),
    p75Pct: round(percentileSorted(sorted, 75), 2),
    p90Pct: round(percentileSorted(sorted, 90), 2),
    winRatePct: round((winCount / n) * 100, 1),
    pctAbove5: round((c5 / n) * 100, 1),
    pctAbove10: round((c10 / n) * 100, 1),
    pctAbove20: round((c20 / n) * 100, 1),
    avgWinPct: round(avgWin, 2),
    avgLossPct: round(avgLoss, 2),
    payoffRatio: round(payoffRatio, 2),
    profitFactor: profitFactor === Infinity ? 'Inf' : round(profitFactor, 2),
    tStat: round(tStat, 2),
    avgHoldDays,
  };
}

/**
 * Summarize a list of strategy trades across Oracle MFE/MAE and all causal exits.
 *
 * @param {Array<Object>} trades
 * @param {boolean} [includeExitBreakdown=true]
 * @returns {Object}
 */
function summarizeTrades(trades, includeExitBreakdown = true) {
  const n = trades.length;
  const tickers = new Set(trades.map((t) => t.ticker)).size;
  if (n === 0) {
    return { n: 0, tickers: 0, mfeHighGross: summarizeReturns([]), mae: summarizeReturns([]) };
  }

  const out = {
    n,
    tickers,
    avgVolMultiple: round(trades.reduce((s, t) => s + t.volMultiple, 0) / n, 2),
    avgWaitDays: round(trades.reduce((s, t) => s + t.waitDays, 0) / n, 1),
    avgPeakDay: round(trades.reduce((s, t) => s + t.peakHighDay, 0) / n, 1),
    mfeHighGross: summarizeReturns(trades.map((t) => t.mfeHighGrossPct)),
    mfeHighNet: summarizeReturns(trades.map((t) => t.mfeHighNetPct)),
    mfeCloseGross: summarizeReturns(trades.map((t) => t.mfeCloseGrossPct)),
    mae: summarizeReturns(trades.map((t) => t.maePct)),
    maeBeforePeak: summarizeReturns(trades.map((t) => t.maeBeforePeakPct)),
  };

  const holdBench = trades
    .map((t) => t.benchHold21dPct)
    .filter((v) => v != null && Number.isFinite(v));
  if (holdBench.length > 0) {
    const excess21d = trades
      .filter((t) => t.benchHold21dPct != null && Number.isFinite(t.benchHold21dPct))
      .map((t) => t.exits.hold_21d.netPct - t.benchHold21dPct);
    out.excessHold21dNet = summarizeReturns(excess21d);
    out.benchmark21dMeanPct = round(holdBench.reduce((a, b) => a + b, 0) / holdBench.length, 2);
  }

  if (includeExitBreakdown) {
    const exitKeys = Object.keys(trades[0].exits || {});
    out.causalExits = {};
    for (const k of exitKeys) {
      out.causalExits[k] = {
        gross: summarizeReturns(
          trades.map((t) => t.exits[k].grossPct),
          trades.map((t) => t.exits[k].days)
        ),
        net: summarizeReturns(
          trades.map((t) => t.exits[k].netPct),
          trades.map((t) => t.exits[k].days)
        ),
      };
    }
  }

  return out;
}

/**
 * Constrained equal-weight portfolio simulation over chronological trades.
 * Prevents the "infinite simultaneous capital" distortion of raw per-trade averages.
 *
 * Uses realized trade close-out compounding on `maxPositions` equal-weight slots,
 * sampling monthly equity for CAGR, Max Drawdown, Sharpe, and Calmar.
 *
 * @param {Array<Object>} trades
 * @param {string} [exitKey='sl7_tp15_or_21d']
 * @param {Object} [opts]
 * @param {number} [opts.maxPositions=20]
 * @param {number} [opts.initialCapital=1000000]
 * @param {boolean} [opts.useNet=true]
 * @returns {Object}
 */
function simulatePortfolio(trades, exitKey = 'sl7_tp15_or_21d', opts = {}) {
  const { maxPositions = 20, initialCapital = 1000000, useNet = true } = opts;
  if (!trades.length) {
    return {
      exitKey,
      maxPositions,
      tradesTaken: 0,
      tradesSkippedFull: 0,
      totalReturnPct: 0,
      cagrPct: null,
      maxDrawdownPct: 0,
      sharpeMonthly: null,
    };
  }

  // Sort deterministically by entryDate, then higher pre-entry volume multiple / ticker
  const sorted = [...trades].sort((a, b) => {
    if (a.entryDate !== b.entryDate) return a.entryDate < b.entryDate ? -1 : 1;
    if (b.volMultiple !== a.volMultiple) return b.volMultiple - a.volMultiple;
    return String(a.ticker).localeCompare(String(b.ticker));
  });

  // Approximate exit calendar date using entryDate + round(days * 1.45) calendar days when exact date isn't stored
  const addTradingDaysApprox = (dateStr, tradingDays) => {
    const d = new Date(`${dateStr}T00:00:00Z`);
    const calDays = Math.max(1, Math.round(tradingDays * 1.45));
    d.setUTCDate(d.getUTCDate() + calDays);
    return d.toISOString().slice(0, 10);
  };

  let cash = initialCapital;
  const openPositions = []; // { exitDate, allocated, retFrac }
  let tradesTaken = 0;
  let tradesSkippedFull = 0;

  const monthlyEquity = new Map(); // YYYY-MM -> equity

  const closeExpiredUpTo = (curDate) => {
    // Process earliest exits first so released capital compounds accurately
    openPositions.sort((a, b) => (a.exitDate < b.exitDate ? -1 : a.exitDate > b.exitDate ? 1 : 0));
    while (openPositions.length && openPositions[0].exitDate <= curDate) {
      const pos = openPositions.shift();
      cash += pos.allocated * (1 + pos.retFrac);
      const eq = cash + openPositions.reduce((s, p) => s + p.allocated, 0);
      monthlyEquity.set(pos.exitDate.slice(0, 7), eq);
    }
  };

  for (const t of sorted) {
    const ex = t.exits && t.exits[exitKey];
    if (!ex) continue;

    closeExpiredUpTo(t.entryDate);

    if (openPositions.length >= maxPositions) {
      tradesSkippedFull++;
      continue;
    }

    const totalEq = cash + openPositions.reduce((s, p) => s + p.allocated, 0);
    const slotSize = Math.min(cash, totalEq / maxPositions);
    if (slotSize <= 0) {
      tradesSkippedFull++;
      continue;
    }

    const retPct = useNet ? ex.netPct : ex.grossPct;
    const exitDate =
      exitKey === 'hold_21d' && t.exitHorizonDate
        ? t.exitHorizonDate
        : addTradingDaysApprox(t.entryDate, ex.days);

    cash -= slotSize;
    openPositions.push({ exitDate, allocated: slotSize, retFrac: retPct / 100 });
    tradesTaken++;
    monthlyEquity.set(t.entryDate.slice(0, 7), totalEq);
  }

  closeExpiredUpTo('9999-12-31');
  const finalCapital = cash;
  const totalReturnPct = (finalCapital / initialCapital - 1) * 100;

  const months = [...monthlyEquity.keys()].sort();
  let peak = initialCapital;
  let maxDd = 0;
  const monthRets = [];
  let prevEq = initialCapital;

  for (const m of months) {
    const eq = monthlyEquity.get(m);
    if (eq > peak) peak = eq;
    const dd = (eq / peak - 1) * 100;
    if (dd < maxDd) maxDd = dd;
    if (prevEq > 0) monthRets.push(eq / prevEq - 1);
    prevEq = eq;
  }

  const startMs = Date.parse(`${sorted[0].entryDate}T00:00:00Z`);
  const endMs = Date.parse(
    `${sorted[sorted.length - 1].exitHorizonDate || sorted[sorted.length - 1].entryDate}T00:00:00Z`
  );
  const years = Math.max((endMs - startMs) / (365.25 * 86400000), 0.25);
  const cagrPct =
    finalCapital > 0 ? ((finalCapital / initialCapital) ** (1 / years) - 1) * 100 : -100;

  let sharpeMonthly = null;
  if (monthRets.length > 3) {
    const mMean = monthRets.reduce((a, b) => a + b, 0) / monthRets.length;
    const mSd = Math.sqrt(
      monthRets.reduce((s, r) => s + (r - mMean) ** 2, 0) / (monthRets.length - 1)
    );
    if (mSd > 0) sharpeMonthly = (mMean / mSd) * Math.sqrt(12);
  }

  return {
    exitKey,
    useNet,
    maxPositions,
    initialCapital,
    finalCapital: Math.round(finalCapital),
    years: round(years, 2),
    tradesTaken,
    tradesSkippedFull,
    totalReturnPct: round(totalReturnPct, 2),
    cagrPct: round(cagrPct, 2),
    maxDrawdownPct: round(maxDd, 2),
    sharpeAnnualized: round(sharpeMonthly, 2),
    calmarRatio: maxDd < 0 ? round(cagrPct / Math.abs(maxDd), 2) : null,
  };
}

module.exports = {
  round,
  percentileSorted,
  summarizeReturns,
  summarizeTrades,
  simulatePortfolio,
};
