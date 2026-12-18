'use strict';

const { sanitizeToCleanSegments } = require('./dataHygiene');
const { DEFAULT_PARAMS, runOnSegment } = require('./strategies/volumeSpikeEmaPullback');
const { summarizeReturns, summarizeTrades, simulatePortfolio, round } = require('./metrics');

/**
 * Default sensitivity grid covering the user's "1-2% range of 9EMA" plus
 * entry execution mechanics, pullback direction, and wait window.
 */
const DEFAULT_SENSITIVITY_GRID = [
  // Band sweep (close_band, wait=15, any)
  {
    label: 'Band 1.0% | Close | Any | W15',
    bandPct: 1.0,
    entryMode: 'close_band',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  {
    label: 'Band 1.5% | Close | Any | W15',
    bandPct: 1.5,
    entryMode: 'close_band',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  {
    label: 'Band 2.0% | Close | Any | W15',
    bandPct: 2.0,
    entryMode: 'close_band',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  // Pullback from strictly above 9EMA
  {
    label: 'Band 1.0% | Close | FromAbove | W15',
    bandPct: 1.0,
    entryMode: 'close_band',
    pullbackMode: 'from_above',
    maxWaitDays: 15,
  },
  {
    label: 'Band 1.5% | Close | FromAbove | W15',
    bandPct: 1.5,
    entryMode: 'close_band',
    pullbackMode: 'from_above',
    maxWaitDays: 15,
  },
  {
    label: 'Band 2.0% | Close | FromAbove | W15',
    bandPct: 2.0,
    entryMode: 'close_band',
    pullbackMode: 'from_above',
    maxWaitDays: 15,
  },
  // Intraday touch (limit order off prior 9EMA)
  {
    label: 'Band 1.0% | Touch | Any | W15',
    bandPct: 1.0,
    entryMode: 'intraday_touch',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  {
    label: 'Band 2.0% | Touch | Any | W15',
    bandPct: 2.0,
    entryMode: 'intraday_touch',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  {
    label: 'Band 2.0% | Touch | FromAbove | W15',
    bandPct: 2.0,
    entryMode: 'intraday_touch',
    pullbackMode: 'from_above',
    maxWaitDays: 15,
  },
  // Next-day open entry (zero same-day execution)
  {
    label: 'Band 1.5% | NextOpen | Any | W15',
    bandPct: 1.5,
    entryMode: 'next_open',
    pullbackMode: 'any',
    maxWaitDays: 15,
  },
  {
    label: 'Band 2.0% | NextOpen | FromAbove | W15',
    bandPct: 2.0,
    entryMode: 'next_open',
    pullbackMode: 'from_above',
    maxWaitDays: 15,
  },
  // Wait window sensitivity
  {
    label: 'Band 1.5% | Close | Any | W10',
    bandPct: 1.5,
    entryMode: 'close_band',
    pullbackMode: 'any',
    maxWaitDays: 10,
  },
  {
    label: 'Band 1.5% | Close | Any | W20',
    bandPct: 1.5,
    entryMode: 'close_band',
    pullbackMode: 'any',
    maxWaitDays: 20,
  },
  {
    label: 'Band 2.0% | Close | FromAbove | W20',
    bandPct: 2.0,
    entryMode: 'close_band',
    pullbackMode: 'from_above',
    maxWaitDays: 20,
  },
];

function mcapTier(mcapCr) {
  if (mcapCr == null || !Number.isFinite(mcapCr) || mcapCr <= 0) return 'Unknown';
  if (mcapCr >= 20000) return 'Large (>=20k Cr)';
  if (mcapCr >= 5000) return 'Mid (5k-20k Cr)';
  if (mcapCr >= 500) return 'Small (500-5k Cr)';
  return 'Micro (<500 Cr)';
}

function liquidityTier(avgTurnCr) {
  if (avgTurnCr == null || !Number.isFinite(avgTurnCr)) return 'Unknown';
  if (avgTurnCr >= 25) return 'Institutional (>=25 Cr/d)';
  if (avgTurnCr >= 5) return 'Liquid (5-25 Cr/d)';
  if (avgTurnCr >= 1) return 'Moderate (1-5 Cr/d)';
  if (avgTurnCr >= 0.25) return 'Low (0.25-1 Cr/d)';
  return 'Illiquid (<0.25 Cr/d)';
}

function eventDirectionTier(retPct) {
  if (retPct > 3) return 'Breakout (> +3%)';
  if (retPct > 0) return 'Mild Up (0 to +3%)';
  if (retPct === 0) return 'Flat (0%)';
  if (retPct >= -3) return 'Mild Down (-3% to 0)';
  return 'Sharp Down (< -3%)';
}

function volMultipleTier(mult) {
  if (mult >= 10) return '>= 10x';
  if (mult >= 6) return '6x - 10x';
  if (mult >= 4) return '4x - 6x';
  return '3x - 4x';
}

function waitDaysTier(days) {
  if (days <= 3) return '1-3 sessions';
  if (days <= 7) return '4-7 sessions';
  return '8+ sessions';
}

function groupSummarize(trades, keyFn, includeExitBreakdown = true) {
  const groups = new Map();
  for (const t of trades) {
    const k = keyFn(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = {};
  for (const [k, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out[k] = summarizeTrades(list, includeExitBreakdown);
  }
  return out;
}

/**
 * Create a streaming backtest session that processes tickers incrementally
 * (keeping memory bounded even across 6,700+ NSE/BSE stocks × 17+ years).
 *
 * @param {Object} [opts]
 * @param {Object} [opts.params] - Baseline strategy params overriding `DEFAULT_PARAMS`
 * @param {Array<Object>} [opts.sensitivityGrid] - Grid configs; pass `[]` to disable sweep
 * @param {number} [opts.minBenchmarkTurnCr=0.1] - Minimum 60D avg turnover for benchmark inclusion
 * @returns {{ processTicker: Function, finalize: Function }}
 */
function createBacktestSession(opts = {}) {
  const baseParams = { ...DEFAULT_PARAMS, ...(opts.params || {}) };
  const grid = Array.isArray(opts.sensitivityGrid)
    ? opts.sensitivityGrid
    : DEFAULT_SENSITIVITY_GRID;
  const minBenchTurnCr = opts.minBenchmarkTurnCr ?? 0.1;

  const dataStats = {
    tickersInput: 0,
    tickersWithValidSegments: 0,
    tickersSkippedTooShort: 0,
    rawBarsTotal: 0,
    validBarsTotal: 0,
    droppedInvalidBars: 0,
    discontinuitiesSplit: 0,
    segmentsAnalyzed: 0,
    minDate: null,
    maxDate: null,
    nseTickers: 0,
    bseTickers: 0,
  };

  let totalEvents = 0;
  let totalExpired = 0;
  const baselineTrades = [];

  // Compact arrays per sensitivity cell to compute exact distributions without storing full objects
  const gridResults = grid.map((cfg) => ({
    label: cfg.label,
    params: { ...baseParams, ...cfg },
    events: 0,
    expired: 0,
    tickers: new Set(),
    mfeHighGross: [],
    mae: [],
    hold21dNet: [],
    ema9TrailNet: [],
    sl7Tp15Net: [],
    trail5Net: [],
    waitDays: [],
  }));

  // Date -> array of 21D forward returns (%) sampled every 5th clean bar across liquid stocks
  const benchSamples = new Map();

  function recordBenchmark(seg, holdDays) {
    // Only sample every 5th bar where prior 20D turnover isn't micro-dust
    for (let i = 60; i + holdDays < seg.length; i += 5) {
      const c0 = seg[i];
      const c1 = seg[i + holdDays];
      if (!(c0.close > 0) || !(c1.close > 0)) continue;
      // Basic liquidity sanity check so ₹0.01 illiquid ticks don't corrupt market benchmark
      const turnCr = (c0.close * c0.volume) / 1e7;
      if (turnCr < minBenchTurnCr) continue;
      const ret = (c1.close / c0.close - 1) * 100;
      if (ret > 500 || ret < -95) continue;
      const d = c0.date;
      let arr = benchSamples.get(d);
      if (!arr) {
        arr = [];
        benchSamples.set(d, arr);
      }
      arr.push(ret);
    }
  }

  function processTicker({ ticker, exchange, mcapCr = null, rawCandles }) {
    dataStats.tickersInput++;
    const ex = exchange || (String(ticker).startsWith('BSE:') ? 'BSE' : 'NSE');
    const { segments, stats } = sanitizeToCleanSegments(rawCandles, {
      minSegmentBars: baseParams.volLookback + baseParams.holdDays + 5,
    });

    dataStats.rawBarsTotal += stats.rawCount;
    dataStats.validBarsTotal += stats.validCount;
    dataStats.droppedInvalidBars += stats.droppedInvalid;
    dataStats.discontinuitiesSplit += stats.discontinuities;

    if (segments.length === 0) {
      dataStats.tickersSkippedTooShort++;
      return;
    }

    dataStats.tickersWithValidSegments++;
    if (ex === 'BSE') dataStats.bseTickers++;
    else dataStats.nseTickers++;

    const meta = { ticker, exchange: ex, mcapCr };

    for (const seg of segments) {
      dataStats.segmentsAnalyzed++;
      const d0 = seg[0].date;
      const d1 = seg[seg.length - 1].date;
      if (!dataStats.minDate || d0 < dataStats.minDate) dataStats.minDate = d0;
      if (!dataStats.maxDate || d1 > dataStats.maxDate) dataStats.maxDate = d1;

      recordBenchmark(seg, baseParams.holdDays);

      // 1. Run baseline strategy
      const res = runOnSegment(seg, meta, baseParams);
      totalEvents += res.eventsCount;
      totalExpired += res.expiredCount;
      for (const tr of res.trades) baselineTrades.push(tr);

      // 2. Run sensitivity grid
      for (const g of gridResults) {
        const gr = runOnSegment(seg, meta, g.params);
        g.events += gr.eventsCount;
        g.expired += gr.expiredCount;
        if (gr.trades.length > 0) g.tickers.add(ticker);
        for (const tr of gr.trades) {
          g.mfeHighGross.push(tr.mfeHighGrossPct);
          g.mae.push(tr.maePct);
          g.hold21dNet.push(tr.exits.hold_21d.netPct);
          g.ema9TrailNet.push(tr.exits.ema9_trail.netPct);
          g.sl7Tp15Net.push(tr.exits.sl7_tp15_or_21d.netPct);
          g.trail5Net.push(tr.exits.trail5_off_peak.netPct);
          g.waitDays.push(tr.waitDays);
        }
      }
    }
  }

  function finalize() {
    // Build sorted median benchmark lookup by date
    const benchByDate = new Map();
    const benchDates = [...benchSamples.keys()].sort();
    for (const d of benchDates) {
      const arr = benchSamples.get(d);
      if (arr.length < 15) continue;
      arr.sort((a, b) => a - b);
      const mid = arr.length >> 1;
      const med = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
      benchByDate.set(d, med);
    }

    // Nearest-date fallback within +-5 trading/calendar days for entry dates not on sample step
    const validBenchDates = [...benchByDate.keys()].sort();
    const lookupBench = (dateStr) => {
      if (benchByDate.has(dateStr)) return benchByDate.get(dateStr);
      if (!validBenchDates.length) return null;
      // Binary search closest date
      let lo = 0;
      let hi = validBenchDates.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (validBenchDates[mid] < dateStr) lo = mid + 1;
        else hi = mid;
      }
      const candidates = [validBenchDates[lo]];
      if (lo > 0) candidates.push(validBenchDates[lo - 1]);
      const targetMs = Date.parse(`${dateStr}T00:00:00Z`);
      let best = null;
      let bestDiff = Infinity;
      for (const c of candidates) {
        const diff = Math.abs(Date.parse(`${c}T00:00:00Z`) - targetMs);
        if (diff <= 5 * 86400000 && diff < bestDiff) {
          bestDiff = diff;
          best = benchByDate.get(c);
        }
      }
      return best;
    };

    for (const tr of baselineTrades) {
      tr.benchHold21dPct = lookupBench(tr.entryDate);
    }

    const baselineSummary = summarizeTrades(baselineTrades, true);
    baselineSummary.eventsDetected = totalEvents;
    baselineSummary.signalsExpiredNoPullback = totalExpired;
    baselineSummary.fillRatePct =
      totalEvents > 0 ? round((baselineTrades.length / totalEvents) * 100, 1) : null;

    // Filter subset: Liquid tradeable universe (60D avg turnover >= Rs 1 Cr/day)
    const liquidTrades = baselineTrades.filter((t) => (t.avgTurnoverCr ?? 0) >= 1);
    const liquidSummary = summarizeTrades(liquidTrades, true);

    // Filter subset: Classic bullish setup (Up event + Above 200SMA + Liquid >= 1 Cr)
    const bullishLiquidTrades = liquidTrades.filter(
      (t) => t.eventDir === 'up' && t.aboveSma200 === true
    );
    const bullishLiquidSummary = summarizeTrades(bullishLiquidTrades, true);

    // Portfolio simulations (20 equal-weight concurrent slots, net of 0.25% costs)
    const portfolios = {
      allUniverse: {
        hold_21d: simulatePortfolio(baselineTrades, 'hold_21d', { maxPositions: 20, useNet: true }),
        ema9_trail: simulatePortfolio(baselineTrades, 'ema9_trail', {
          maxPositions: 20,
          useNet: true,
        }),
        sl7_tp15_or_21d: simulatePortfolio(baselineTrades, 'sl7_tp15_or_21d', {
          maxPositions: 20,
          useNet: true,
        }),
        trail5_off_peak: simulatePortfolio(baselineTrades, 'trail5_off_peak', {
          maxPositions: 20,
          useNet: true,
        }),
      },
      liquid1Cr: {
        hold_21d: simulatePortfolio(liquidTrades, 'hold_21d', { maxPositions: 20, useNet: true }),
        ema9_trail: simulatePortfolio(liquidTrades, 'ema9_trail', {
          maxPositions: 20,
          useNet: true,
        }),
        sl7_tp15_or_21d: simulatePortfolio(liquidTrades, 'sl7_tp15_or_21d', {
          maxPositions: 20,
          useNet: true,
        }),
        trail5_off_peak: simulatePortfolio(liquidTrades, 'trail5_off_peak', {
          maxPositions: 20,
          useNet: true,
        }),
      },
      bullishLiquid1Cr: {
        hold_21d: simulatePortfolio(bullishLiquidTrades, 'hold_21d', {
          maxPositions: 20,
          useNet: true,
        }),
        sl7_tp15_or_21d: simulatePortfolio(bullishLiquidTrades, 'sl7_tp15_or_21d', {
          maxPositions: 20,
          useNet: true,
        }),
      },
    };

    // Multi-dimensional breakdowns
    const breakdowns = {
      byYear: groupSummarize(baselineTrades, (t) => t.entryDate.slice(0, 4), true),
      byExchange: groupSummarize(baselineTrades, (t) => t.exchange || 'NSE', true),
      byMcapTier: groupSummarize(baselineTrades, (t) => mcapTier(t.mcapCr), true),
      byLiquidityTier: groupSummarize(baselineTrades, (t) => liquidityTier(t.avgTurnoverCr), true),
      byEventDirection: groupSummarize(
        baselineTrades,
        (t) => eventDirectionTier(t.eventReturnPct),
        true
      ),
      byVolMultiple: groupSummarize(baselineTrades, (t) => volMultipleTier(t.volMultiple), true),
      byWaitDays: groupSummarize(baselineTrades, (t) => waitDaysTier(t.waitDays), false),
      byTrendRegime: groupSummarize(
        baselineTrades,
        (t) =>
          t.aboveSma200 === true
            ? 'Above 200SMA'
            : t.aboveSma200 === false
              ? 'Below 200SMA'
              : 'Insufficient (<200 bars)',
        true
      ),
      byEventVsEma9: groupSummarize(
        baselineTrades,
        (t) => (t.eventAboveEma9 ? 'Event Above 9EMA' : 'Event At/Below 9EMA'),
        true
      ),
    };

    // Sensitivity matrix summary
    const sensitivity = gridResults.map((g) => ({
      label: g.label,
      params: {
        bandPct: g.params.bandPct,
        entryMode: g.params.entryMode,
        pullbackMode: g.params.pullbackMode,
        maxWaitDays: g.params.maxWaitDays,
      },
      events: g.events,
      trades: g.mfeHighGross.length,
      tickers: g.tickers.size,
      fillRatePct: g.events > 0 ? round((g.mfeHighGross.length / g.events) * 100, 1) : null,
      avgWaitDays:
        g.waitDays.length > 0
          ? round(g.waitDays.reduce((a, b) => a + b, 0) / g.waitDays.length, 1)
          : null,
      mfeHighGross: summarizeReturns(g.mfeHighGross),
      mae: summarizeReturns(g.mae),
      hold21dNet: summarizeReturns(g.hold21dNet),
      ema9TrailNet: summarizeReturns(g.ema9TrailNet),
      sl7Tp15Net: summarizeReturns(g.sl7Tp15Net),
      trail5Net: summarizeReturns(g.trail5Net),
    }));

    // Sample notable trades from liquid universe (>= Rs 1 Cr/d)
    const compactTrade = (t) => ({
      ticker: t.ticker,
      exchange: t.exchange,
      eventDate: t.eventDate,
      entryDate: t.entryDate,
      entryPrice: round(t.entryPrice, 2),
      volMultiple: round(t.volMultiple, 2),
      eventReturnPct: round(t.eventReturnPct, 2),
      waitDays: t.waitDays,
      avgTurnoverCr: round(t.avgTurnoverCr, 2),
      mfeHighGrossPct: round(t.mfeHighGrossPct, 2),
      peakHighDay: t.peakHighDay,
      maePct: round(t.maePct, 2),
      hold21dNetPct: round(t.exits.hold_21d.netPct, 2),
      sl7Tp15NetPct: round(t.exits.sl7_tp15_or_21d.netPct, 2),
    });

    const topLiquidByMfe = [...liquidTrades]
      .sort((a, b) => b.mfeHighGrossPct - a.mfeHighGrossPct)
      .slice(0, 15)
      .map(compactTrade);

    const worstLiquidByHold = [...liquidTrades]
      .sort((a, b) => a.exits.hold_21d.netPct - b.exits.hold_21d.netPct)
      .slice(0, 15)
      .map(compactTrade);

    return {
      strategy: 'volume-spike-9ema-pullback-1m',
      baselineParams: baseParams,
      dataStats,
      baseline: baselineSummary,
      liquid1Cr: liquidSummary,
      bullishLiquid1Cr: bullishLiquidSummary,
      portfolios,
      breakdowns,
      sensitivity,
      examples: {
        topLiquidByMfe,
        worstLiquidByHold,
      },
      caveats: [
        'Exit "within next month at highest price" is an ex-post Oracle MFE upper bound (requires hindsight); live execution must use a causal exit (fixed 21D, trailing stop, or target/SL).',
        'Survivorship bias: universe reflects currently active NSE/BSE listings with price history on Stockscans; delisted/merged names are excluded.',
        'Microcap / low-turnover spikes (< Rs 1 Cr/day) can exhibit wide spreads and upper/lower circuit locks that reduce real-world fillability.',
        'Causal net returns deduct 0.25% round-trip cost (STT, stamp duty, exchange fees, brokerage, and base slippage).',
      ],
    };
  }

  return {
    processTicker,
    finalize,
  };
}

module.exports = {
  DEFAULT_SENSITIVITY_GRID,
  createBacktestSession,
};
