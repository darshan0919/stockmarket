'use strict';

const { ema, sma, atr } = require('./indicators');
const { sanitizeToCleanSegments } = require('./dataHygiene');
const { DEFAULT_PARAMS } = require('./strategies/volumeSpikeEmaPullback');
const { summarizeReturns, simulatePortfolio, round } = require('./metrics');

const DEFAULT_PCT_STOPS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, null]; // null = No SL
const DEFAULT_ATR_MULTS = [1.0, 1.5, 2.0, 2.5, 3.0];

/**
 * Evaluate a single trade across a matrix of percentage, ATR, and structural stop-losses
 * paired with a 21D time stop (and optionally a +20% profit target).
 *
 * Strictly conservative execution: gap-downs past stop fill at `open`; on a bar that
 * hits both stop and target, stop is assumed to trigger first.
 *
 * @private
 */
function evalStopMatrixForTrade(candles, ema9, ema21, atr14, eventIdx, entryIdx, entryPrice, p) {
  const endIdx = entryIdx + p.holdDays;
  const cost = p.roundTripCostPct;
  const tp20Price = entryPrice * 1.2;

  // Define all stop specs
  const specs = [];
  for (const sl of DEFAULT_PCT_STOPS) {
    specs.push({
      key: sl == null ? 'no_sl' : `sl_${sl}pct`,
      label: sl == null ? 'No Stop-Loss' : `-${sl}% Fixed SL`,
      kind: 'intraday_level',
      level: sl == null ? -Infinity : entryPrice * (1 - sl / 100),
    });
  }
  const atrVal = atr14[entryIdx];
  for (const mult of DEFAULT_ATR_MULTS) {
    const lvl =
      atrVal != null && atrVal > 0 ? Math.max(0.01, entryPrice - mult * atrVal) : -Infinity;
    specs.push({
      key: `atr_${mult}x`,
      label: `${mult}x ATR(14) SL`,
      kind: 'intraday_level',
      level: lvl,
    });
  }
  specs.push({
    key: 'struct_entry_low',
    label: 'Below Entry Candle Low',
    kind: 'intraday_level',
    level: candles[entryIdx].low * 0.999,
  });
  specs.push({
    key: 'struct_event_low',
    label: 'Below Event Candle Low',
    kind: 'intraday_level',
    level: entryPrice > candles[eventIdx].low ? candles[eventIdx].low * 0.999 : -Infinity,
  });
  specs.push({
    key: 'close_ema9',
    label: 'Close < 9EMA',
    kind: 'close_ema',
    emaArr: ema9,
  });
  specs.push({
    key: 'close_ema21',
    label: 'Close < 21EMA',
    kind: 'close_ema',
    emaArr: ema21,
  });

  const out = {};
  for (const sp of specs) {
    let exitNoTp = null;
    let exitTp20 = null;

    for (let k = entryIdx + 1; k <= endIdx; k++) {
      const bar = candles[k];
      const days = k - entryIdx;
      let stoppedPrice = null;

      if (sp.kind === 'intraday_level') {
        if (sp.level > 0 && bar.low <= sp.level) {
          stoppedPrice = bar.open <= sp.level ? bar.open : sp.level;
        }
      } else if (sp.kind === 'close_ema') {
        const eVal = sp.emaArr[k];
        if (eVal != null && bar.close < eVal) {
          stoppedPrice = bar.close;
        }
      }

      if (!exitNoTp && stoppedPrice != null) {
        exitNoTp = { price: stoppedPrice, days, reason: 'sl' };
      }
      if (!exitTp20) {
        if (stoppedPrice != null) {
          exitTp20 = { price: stoppedPrice, days, reason: 'sl' };
        } else if (bar.high >= tp20Price) {
          exitTp20 = { price: bar.open >= tp20Price ? bar.open : tp20Price, days, reason: 'tp20' };
        }
      }
      if (exitNoTp && exitTp20) break;
    }

    const horizonPx = candles[endIdx].close;
    if (!exitNoTp) exitNoTp = { price: horizonPx, days: p.holdDays, reason: 'time' };
    if (!exitTp20) exitTp20 = { price: horizonPx, days: p.holdDays, reason: 'time' };

    out[sp.key] = {
      label: sp.label,
      noTpNetPct: (exitNoTp.price / entryPrice - 1) * 100 - cost,
      noTpDays: exitNoTp.days,
      noTpStopped: exitNoTp.reason === 'sl',
      tp20NetPct: (exitTp20.price / entryPrice - 1) * 100 - cost,
      tp20Days: exitTp20.days,
    };
  }

  return out;
}

/**
 * Create a streaming stop-loss optimization session across the full corpus.
 * Focuses on liquid tradeable stocks (`avgTurnoverCr >= minTurnoverCr`) and also
 * splits results into Bullish Trend (`Up Event + >200SMA`) and Out-of-Sample halves
 * (`2006-2016` vs `2017-2026`).
 *
 * @param {Object} [opts]
 * @param {Object} [opts.params]
 * @param {number} [opts.minTurnoverCr=1.0]
 * @returns {{ processTicker: Function, finalize: Function }}
 */
function createStopLossSweepSession(opts = {}) {
  const p = { ...DEFAULT_PARAMS, ...(opts.params || {}) };
  const minTurnoverCr = opts.minTurnoverCr ?? 1.0;

  const trades = []; // lightweight trade objects with SL map for portfolio sim

  function processTicker({ ticker, rawCandles }) {
    const { segments } = sanitizeToCleanSegments(rawCandles, {
      minSegmentBars: p.volLookback + p.holdDays + 5,
    });
    for (const seg of segments) {
      const n = seg.length;
      const closes = seg.map((c) => c.close);
      const vols = seg.map((c) => c.volume);
      const turns = seg.map((c) => c.close * c.volume);

      const ema9 = ema(closes, p.emaPeriod);
      const ema21 = ema(closes, 21);
      const atr14 = atr(seg, 14);
      const avgVol60 = sma(vols, p.volLookback, true);
      const avgTurn60 = sma(turns, p.volLookback, true);
      const sma200 = sma(closes, 200, false);

      let t = p.volLookback;
      const maxEv = n - 2 - p.holdDays;
      const bandFrac = p.bandPct / 100;

      while (t <= maxEv) {
        if (avgVol60[t] > 0 && ema9[t] != null && vols[t] > p.volMultiplier * avgVol60[t]) {
          const avgTurnCr = avgTurn60[t] != null ? avgTurn60[t] / 1e7 : 0;
          let entryIdx = null;
          const maxD = Math.min(t + p.maxWaitDays, n - 1 - p.holdDays);
          for (let d = t + 1; d <= maxD; d++) {
            if (ema9[d] != null && Math.abs(seg[d].close - ema9[d]) / ema9[d] <= bandFrac) {
              entryIdx = d;
              break;
            }
          }
          if (entryIdx == null) {
            t += p.maxWaitDays + 1;
            continue;
          }

          if (avgTurnCr >= minTurnoverCr) {
            const entryPrice = seg[entryIdx].close;
            const slMap = evalStopMatrixForTrade(
              seg,
              ema9,
              ema21,
              atr14,
              t,
              entryIdx,
              entryPrice,
              p
            );
            const isUp = seg[t].close > seg[t - 1].close;
            const isAbove200 = sma200[t] != null && seg[t].close > sma200[t];
            trades.push({
              ticker,
              entryDate: seg[entryIdx].date,
              exitHorizonDate: seg[entryIdx + p.holdDays].date,
              volMultiple: vols[t] / avgVol60[t],
              bullish: isUp && isAbove200,
              slMap,
            });
          }
          t = entryIdx + p.holdDays + 1;
        } else {
          t++;
        }
      }
    }
  }

  function summarizeSubset(subset, label) {
    if (subset.length === 0) return { label, n: 0, stops: [] };
    const keys = Object.keys(subset[0].slMap);
    const stops = [];

    for (const k of keys) {
      const slLabel = subset[0].slMap[k].label;
      const rets = subset.map((tr) => tr.slMap[k].noTpNetPct);
      const days = subset.map((tr) => tr.slMap[k].noTpDays);
      const stoppedPct = round(
        (subset.filter((tr) => tr.slMap[k].noTpStopped).length / subset.length) * 100,
        1
      );
      const statsNoTp = summarizeReturns(rets, days);
      const statsTp20 = summarizeReturns(
        subset.map((tr) => tr.slMap[k].tp20NetPct),
        subset.map((tr) => tr.slMap[k].tp20Days)
      );

      // Portfolio simulation (20 equal-weight slots, net)
      const portTrades = subset.map((tr) => ({
        ticker: tr.ticker,
        entryDate: tr.entryDate,
        exitHorizonDate: tr.exitHorizonDate,
        volMultiple: tr.volMultiple,
        exits: {
          sl: {
            netPct: tr.slMap[k].noTpNetPct,
            grossPct: tr.slMap[k].noTpNetPct,
            days: tr.slMap[k].noTpDays,
          },
          sl_tp20: {
            netPct: tr.slMap[k].tp20NetPct,
            grossPct: tr.slMap[k].tp20NetPct,
            days: tr.slMap[k].tp20Days,
          },
        },
      }));
      const port = simulatePortfolio(portTrades, 'sl', { maxPositions: 20, useNet: true });
      const portTp20 = simulatePortfolio(portTrades, 'sl_tp20', { maxPositions: 20, useNet: true });

      stops.push({
        key: k,
        label: slLabel,
        stoppedOutPct: stoppedPct,
        perTrade21D: {
          meanPct: statsNoTp.meanPct,
          medianPct: statsNoTp.medianPct,
          winRatePct: statsNoTp.winRatePct,
          payoffRatio: statsNoTp.payoffRatio,
          profitFactor: statsNoTp.profitFactor,
          avgHoldDays: statsNoTp.avgHoldDays,
          p10Pct: statsNoTp.p10Pct,
        },
        portfolio20Slot: {
          cagrPct: port.cagrPct,
          maxDdPct: port.maxDrawdownPct,
          sharpe: port.sharpeAnnualized,
          calmar: port.calmarRatio,
          tradesTaken: port.tradesTaken,
        },
        withTp20: {
          tradeMeanPct: statsTp20.meanPct,
          tradeWinPct: statsTp20.winRatePct,
          portCagrPct: portTp20.cagrPct,
          portMaxDdPct: portTp20.maxDrawdownPct,
          portSharpe: portTp20.sharpeAnnualized,
        },
      });
    }

    return { label, n: subset.length, stops };
  }

  function finalize() {
    const bullish = trades.filter((t) => t.bullish);
    const early = trades.filter((t) => t.entryDate < '2017-01-01');
    const recent = trades.filter((t) => t.entryDate >= '2017-01-01');
    const bullishRecent = bullish.filter((t) => t.entryDate >= '2017-01-01');

    return {
      minTurnoverCr,
      params: p,
      cohorts: {
        liquidAll: summarizeSubset(trades, 'All Liquid (>=1 Cr/d, 2006-2026)'),
        bullishLiquid: summarizeSubset(
          bullish,
          'Bullish Liquid (Up + >200SMA + >=1 Cr/d, 2006-2026)'
        ),
        liquid2006_2016: summarizeSubset(early, 'In-Sample Liquid (2006-2016)'),
        liquid2017_2026: summarizeSubset(recent, 'Out-of-Sample Liquid (2017-2026)'),
        bullishRecent2017_2026: summarizeSubset(
          bullishRecent,
          'Out-of-Sample Bullish Liquid (2017-2026)'
        ),
      },
    };
  }

  return { processTicker, finalize };
}

module.exports = {
  DEFAULT_PCT_STOPS,
  DEFAULT_ATR_MULTS,
  createStopLossSweepSession,
};
