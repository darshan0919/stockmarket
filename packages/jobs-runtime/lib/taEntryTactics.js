'use strict';

/**
 * taEntryTactics.js — Pure evaluators for the 5-gate Technical Analysis Entry framework (E1–E6).
 *
 * Reuses `technicalSetups.js` (`evaluate`, `ema`, `DEFAULTS`) for E0/E1/E2 without duplicating
 * any existing logic. Candles are daily `[date, open, high, low, close, volume]` sorted ascending.
 *
 * Provenance:
 *   - Hard SL cap 5-7%, 1% risk per trade (10-20% max size), 15-20% near 52wH, 40-50%+ above 52wL,
 *     single-digit contraction, volume dry-up: Chartitude `Perfect_entry_points.txt`.
 *   - Shakeout (E3) & Pullback (E2) & Gap entries (E5): Chartitude `Alternative_Entry_Points.txt`.
 *   - Momentum Burst / EP (E4): Stockbee YouTube & X (prior price neglect + expansion bar).
 *   - Pilot / Anticipation (E6): Chartitude Tweets Compilation (pp. 250-266) + Stockbee ANTS.
 *   - RSI > 50: SOIC L4 (`2142261`).
 *   - Unquoted numeric windows/thresholds are tagged `ASSUMPTION` for post-v1 backtest calibration.
 */

const { DEFAULTS, ema, evaluate } = require('./technicalSetups');

const TACTIC_DEFAULTS = Object.freeze({
  ...DEFAULTS,
  minFromLowPct: 40, // Chartitude: 40-50% above 52wL
  minRsi: 50, // SOIC L4
  vduWindow: 5, // ASSUMPTION
  vduAvgWindow: 20, // ASSUMPTION
  vduThreshold: 0.75, // ASSUMPTION (5D avg vol / 20D avg vol < 0.75)
  e3Lookback: 20, // ASSUMPTION (undercut prior 20D low or 21/50 EMA)
  e4MinMovePct: 4, // Stockbee 4%+ breakout day (ASSUMPTION for India calibration)
  e4MinVolRatio: 2.0, // ASSUMPTION (vol >= 2x 20D avg vol)
  e4MaxPrior60dPct: 25, // ASSUMPTION (prior price neglect window)
  e4MinClosePos: 0.65, // ASSUMPTION (close in top 35% of day range)
  e5MinGapPct: 2.0, // ASSUMPTION (open >= 2% above prior high)
  e6CoilWindow: 7, // ASSUMPTION (tight coil days before pivot)
  e6MaxCoilDepthPct: 5.0, // ASSUMPTION (<= 5% high-low range over coil window)
  maxSlPct: 7.0, // Chartitude: 5-7% max SL
  riskPerTradePct: 1.0, // Chartitude: <= 1% equity risk per trade
  maxExtEma21Pct: 10.0, // ASSUMPTION (avoid chasing extended names)
  maxExtEma50Pct: 18.0, // ASSUMPTION
});

const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const maxOf = (a) => a.reduce((m, x) => (x > m ? x : m), -Infinity);
const minOf = (a) => a.reduce((m, x) => (x < m ? x : m), Infinity);

/**
 * Simple Moving Average.
 * @param {number[]} values
 * @param {number} n
 * @returns {Array<number|null>}
 */
function sma(values, n) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(i < n - 1 ? null : sum / n);
  }
  return out;
}

/**
 * Wilder's RSI(n).
 * @param {number[]} closes
 * @param {number} [n=14]
 * @returns {Array<number|null>}
 */
function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gainSum += d;
    else lossSum -= d;
  }
  let avgGain = gainSum / n;
  let avgLoss = lossSum / n;
  out[n] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const gain = d > 0 ? d : 0;
    const loss = d < 0 ? -d : 0;
    avgGain = (avgGain * (n - 1) + gain) / n;
    avgLoss = (avgLoss * (n - 1) + loss) / n;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Gate 0 — Map active `market-regime-daily` ledger states (M1-M4) into GREEN / YELLOW / RED.
 * @param {string[]} activeMarketSignals Active signalIds from `signal-ledger.json`
 * @returns {{ gate: 'GREEN'|'YELLOW'|'RED', activeSignals: string[], note: string }}
 */
function evaluateRegimeGate(activeMarketSignals = []) {
  const sigs = Array.isArray(activeMarketSignals) ? activeMarketSignals : [];
  if (sigs.includes('M4-deep-correction')) {
    return {
      gate: 'RED',
      activeSignals: sigs,
      note: 'Deep correction regime (M4) — stand aside on fresh breakouts; build watchlist only.',
    };
  }
  if (sigs.includes('M3-weak-macro') || sigs.includes('M2-weak-breadth')) {
    return {
      gate: 'YELLOW',
      activeSignals: sigs,
      note: 'Cautious regime — restrict to A+ setups with half size / pilot entries.',
    };
  }
  return {
    gate: 'GREEN',
    activeSignals: sigs,
    note: sigs.length
      ? `Constructive regime (${sigs.join(', ')}) — normal sizing allowed.`
      : 'No warning regime flags active — normal sizing allowed (verify breadth manually if ledger is stale).',
  };
}

/**
 * @typedef {Object} TacticMatch
 * @property {string} code
 * @property {string} name
 * @property {boolean} triggered
 * @property {number|null} suggestedStop
 * @property {string} provenance
 * @property {Record<string, unknown>} evidence
 */

/**
 * Evaluate all 5 gates and E1-E6 entry tactics at the latest candle.
 *
 * @param {Array<[string, number, number, number, number, number]>} candles
 * @param {{ rs?: number|null, marketCapCr?: number|null, turnoverRs?: number|null }} [sel={}]
 * @param {string[]} [activeMarketSignals=[]]
 * @param {Partial<typeof TACTIC_DEFAULTS>} [params={}]
 * @returns {Object}
 */
function evaluateFullEntry(candles, sel = {}, activeMarketSignals = [], params = {}) {
  const p = { ...TACTIC_DEFAULTS, ...params };
  const regime = evaluateRegimeGate(activeMarketSignals);

  if (!Array.isArray(candles) || candles.length < 30) {
    return {
      ok: false,
      error: `Insufficient candles (${candles ? candles.length : 0}; need >= 30)`,
      regime,
    };
  }

  const n = candles.length;
  const t = n - 1;
  const dates = candles.map((c) => c[0]);
  const opens = candles.map((c) => c[1]);
  const highs = candles.map((c) => c[2]);
  const lows = candles.map((c) => c[3]);
  const closes = candles.map((c) => c[4]);
  const vols = candles.map((c) => c[5] || 0);

  const close = closes[t];
  const open = opens[t];
  const high = highs[t];
  const low = lows[t];
  const vol = vols[t];
  const prevClose = closes[t - 1];
  const prevHigh = highs[t - 1];

  const e21 = ema(closes, 21);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const vSma20 = sma(vols, p.vduAvgWindow);
  const vSma5 = sma(vols, p.vduWindow);
  const rsi14 = rsi(closes, 14);

  const win252Start = Math.max(0, n - 252);
  const high52w = maxOf(highs.slice(win252Start));
  const low52w = minOf(lows.slice(win252Start));
  const fromHighPct = high52w > 0 ? ((high52w - close) / high52w) * 100 : null;
  const fromLowPct = low52w > 0 ? ((close - low52w) / low52w) * 100 : null;

  const turnover20Rs =
    vSma20[t] != null ? close * vSma20[t] : sel.turnoverRs != null ? sel.turnoverRs : null;
  const extEma21Pct = e21[t] ? ((close - e21[t]) / e21[t]) * 100 : null;
  const extEma50Pct = e50[t] ? ((close - e50[t]) / e50[t]) * 100 : null;
  const extEma200Pct = e200[t] ? ((close - e200[t]) / e200[t]) * 100 : null;

  const vduRatio = vSma5[t] != null && vSma20[t] > 0 ? vSma5[t] / vSma20[t] : null;
  const volRatio = vSma20[t] > 0 ? vol / vSma20[t] : null;
  const dayMovePct = prevClose > 0 ? ((close - prevClose) / prevClose) * 100 : null;
  const barRange = high - low;
  const closePos = barRange > 0 ? (close - low) / barRange : 0.5;

  // Reuse existing E0/E1/E2 evaluator from technicalSetups.js
  const baseEval = evaluate(
    candles,
    {
      rs: sel.rs ?? null,
      fromHighPct: fromHighPct != null ? r2(fromHighPct) : null,
      turnoverRs: turnover20Rs,
    },
    p
  );

  // Gate 1 — Macroscopic selection & momentum
  const aboveEma200 = e200[t] != null ? close > e200[t] : null;
  const near52wHigh = fromHighPct != null ? fromHighPct <= p.maxFromHighPct : false;
  const wellAbove52wLow = fromLowPct != null ? fromLowPct >= p.minFromLowPct : false;
  const liquid = turnover20Rs != null ? turnover20Rs >= p.minTurnoverRs : null;
  const rsiPass = rsi14[t] != null ? rsi14[t] >= p.minRsi : null;
  const gate1Checks = {
    aboveEma200,
    near52wHigh,
    wellAbove52wLow,
    liquid,
    rsiAbove50: rsiPass,
    rsMin90: sel.rs != null ? sel.rs >= p.minRs : null,
  };

  // Gate 2 — Base quality & contraction
  const tightSlice = candles.slice(Math.max(0, n - p.tightWindow));
  const tightHi = maxOf(tightSlice.map((c) => c[2]));
  const tightLo = minOf(tightSlice.map((c) => c[3]));
  const tightDepthPct = tightHi > 0 ? ((tightHi - tightLo) / tightHi) * 100 : null;
  const baseQuality = {
    tightWindowDays: tightSlice.length,
    tightDepthPct: r2(tightDepthPct),
    tightPass: tightDepthPct != null && tightDepthPct <= p.tightMaxDepthPct,
    vduRatio: r2(vduRatio),
    vduPass: vduRatio != null && vduRatio <= p.vduThreshold,
  };

  // Gate 3 — Tactics E1–E6
  /** @type {TacticMatch[]} */
  const tactics = [];

  // E1 — Standard / Pivot Breakout (reuses technicalSetups.js)
  const e1Ready = baseEval.e1 && baseEval.e1.state === 'entry-ready';
  tactics.push({
    code: 'E1',
    name: 'Standard / Pivot Breakout',
    triggered: Boolean(e1Ready),
    suggestedStop: e1Ready ? r2(Math.min(low, tightLo)) : null,
    provenance: 'Chartitude + technicalSetups.js',
    evidence: baseEval.e1 || {},
  });

  // E2 — Pullback (reuses technicalSetups.js)
  const e2Ready = baseEval.e2 && baseEval.e2.state === 'entry-ready';
  const e2Stop = e2Ready && e21[t] != null ? r2(Math.min(low, e21[t] * 0.985)) : null;
  tactics.push({
    code: 'E2',
    name: 'Pullback to Support / 21 EMA',
    triggered: Boolean(e2Ready),
    suggestedStop: e2Stop,
    provenance: 'Chartitude + SureshKBN + technicalSetups.js',
    evidence: baseEval.e2 || {},
  });

  // E3 — Price / MA Shakeout (undercut & reclaim)
  const priorStart = Math.max(0, t - p.e3Lookback);
  const prior20Low = minOf(lows.slice(priorStart, t));
  const undercutPrice = low < prior20Low && close > prior20Low;
  const undercutEma21 = e21[t] != null && low < e21[t] && close > e21[t];
  const undercutEma50 = e50[t] != null && low < e50[t] && close > e50[t];
  const e3Triggered = (undercutPrice || undercutEma21 || undercutEma50) && closePos >= 0.55;
  tactics.push({
    code: 'E3',
    name: 'Price / MA Shakeout (Undercut & Reclaim)',
    triggered: e3Triggered,
    suggestedStop: e3Triggered ? r2(low * 0.995) : null,
    provenance: 'Chartitude Alternative_Entry_Points.txt',
    evidence: {
      prior20Low: r2(prior20Low),
      undercutPrice,
      undercutEma21,
      undercutEma50,
      closePos: r2(closePos),
    },
  });

  // E4 — Momentum Burst / Episodic Pivot (EP)
  const idx60 = Math.max(0, t - 60);
  const prior60RetPct =
    closes[idx60] > 0 ? ((prevClose - closes[idx60]) / closes[idx60]) * 100 : null;
  const neglected = prior60RetPct != null ? prior60RetPct <= p.e4MaxPrior60dPct : false;
  const e4Triggered =
    dayMovePct != null &&
    dayMovePct >= p.e4MinMovePct &&
    volRatio != null &&
    volRatio >= p.e4MinVolRatio &&
    closePos >= p.e4MinClosePos;
  tactics.push({
    code: 'E4',
    name: 'Momentum Burst / Episodic Pivot (EP)',
    triggered: e4Triggered,
    suggestedStop: e4Triggered ? r2(low) : null,
    provenance: 'Stockbee (YT/X) — uncalibrated ASSUMPTION defaults',
    evidence: {
      dayMovePct: r2(dayMovePct),
      volRatio: r2(volRatio),
      closePos: r2(closePos),
      prior60RetPct: r2(prior60RetPct),
      priorPriceNeglect: neglected,
    },
  });

  // E5 — Gap-Up / Gap-Fill
  const gapUpPct = prevHigh > 0 ? ((open - prevHigh) / prevHigh) * 100 : null;
  const gapMid = prevHigh + (open - prevHigh) / 2;
  const e5GapUp = gapUpPct != null && gapUpPct >= p.e5MinGapPct && close >= gapMid;
  const gapFilledUp =
    t >= 3 &&
    opens[t - 1] > highs[t - 2] * (1 + p.e5MinGapPct / 100) &&
    low <= highs[t - 2] * 1.01 &&
    close > prevClose &&
    closePos >= 0.55;
  const e5Triggered = e5GapUp || gapFilledUp;
  tactics.push({
    code: 'E5',
    name: e5GapUp ? 'Gap-Up Continuation' : 'Gap-Fill Reversal',
    triggered: e5Triggered,
    suggestedStop: e5Triggered ? r2(Math.min(low, gapUpPct > 0 ? prevHigh : low)) : null,
    provenance: 'Chartitude Gap Entries (3913117 / Tweets TOC pp. 186-216)',
    evidence: {
      gapUpPct: r2(gapUpPct),
      gapMid: r2(gapMid),
      e5GapUp,
      gapFilledUp,
    },
  });

  // E6 — Anticipation / Pilot Entry (tight coil before breakout)
  const coilSlice = candles.slice(Math.max(0, n - p.e6CoilWindow));
  const coilHi = maxOf(coilSlice.map((c) => c[2]));
  const coilLo = minOf(coilSlice.map((c) => c[3]));
  const coilDepthPct = coilHi > 0 ? ((coilHi - coilLo) / coilHi) * 100 : null;
  const ema21Rising = e21[t] != null && t >= 5 && e21[t - 5] != null ? e21[t] > e21[t - 5] : false;
  const nearEma21 = extEma21Pct != null ? Math.abs(extEma21Pct) <= 4 : false;
  const e6Triggered =
    Boolean(aboveEma200) &&
    ema21Rising &&
    nearEma21 &&
    coilDepthPct != null &&
    coilDepthPct <= p.e6MaxCoilDepthPct &&
    baseQuality.vduPass;
  tactics.push({
    code: 'E6',
    name: 'Pilot / Anticipation Entry',
    triggered: e6Triggered,
    suggestedStop: e6Triggered ? r2(coilLo * 0.995) : null,
    provenance: 'Chartitude Tweets TOC (pp. 250-266) + Stockbee ANTS',
    evidence: {
      coilDepthPct: r2(coilDepthPct),
      coilHigh: r2(coilHi),
      coilLow: r2(coilLo),
      ema21Rising,
      nearEma21,
      vduRatio: r2(vduRatio),
    },
  });

  // Gate 4 — Risk management & sizing
  const triggered = tactics.filter((x) => x.triggered);
  const primaryTactic = triggered[0] || null;
  const suggestedStop =
    primaryTactic && primaryTactic.suggestedStop != null
      ? primaryTactic.suggestedStop
      : r2(tightLo);
  const slPct = close > 0 && suggestedStop != null ? ((close - suggestedStop) / close) * 100 : null;
  const hardCapPass = slPct != null && slPct > 0 && slPct <= p.maxSlPct;
  const rawMaxPosPct = slPct != null && slPct > 0 ? (p.riskPerTradePct / slPct) * 100 : null;
  const maxPosPctFor1PctRisk = rawMaxPosPct != null ? r2(Math.min(25, rawMaxPosPct)) : null;
  const extended =
    (extEma21Pct != null && extEma21Pct > p.maxExtEma21Pct) ||
    (extEma50Pct != null && extEma50Pct > p.maxExtEma50Pct);

  // Deterministic preliminary verdict (LLM refines with catalyst/fundamental context)
  let verdict = 'WATCH-ALERT';
  if (aboveEma200 === false) verdict = 'AVOID';
  else if (regime.gate === 'RED') verdict = 'STAND-ASIDE-REGIME';
  else if (extended && triggered.length > 0 && !e4Triggered) verdict = 'EXTENDED-WAIT';
  else if (primaryTactic && hardCapPass && regime.gate === 'GREEN') {
    verdict = primaryTactic.code === 'E6' ? 'PILOT' : 'ENTER';
  } else if (primaryTactic && regime.gate === 'YELLOW') {
    verdict = 'PILOT';
  }

  return {
    ok: true,
    asOfDate: dates[t],
    close: r2(close),
    dayMovePct: r2(dayMovePct),
    volume: vol,
    volRatio20d: r2(volRatio),
    regime,
    metrics: {
      ema21: r2(e21[t]),
      ema50: r2(e50[t]),
      ema200: r2(e200[t]),
      rsi14: r2(rsi14[t]),
      high52w: r2(high52w),
      low52w: r2(low52w),
      fromHighPct: r2(fromHighPct),
      fromLowPct: r2(fromLowPct),
      extEma21Pct: r2(extEma21Pct),
      extEma50Pct: r2(extEma50Pct),
      extEma200Pct: r2(extEma200Pct),
      turnover20Cr: turnover20Rs != null ? r2(turnover20Rs / 1e7) : null,
      rs: sel.rs ?? null,
    },
    gate1Checks,
    baseQuality,
    tactics,
    triggeredCodes: triggered.map((x) => x.code),
    risk: {
      primaryTactic: primaryTactic ? primaryTactic.code : null,
      suggestedStop,
      slPct: r2(slPct),
      maxSlCapPct: p.maxSlPct,
      hardCapPass,
      riskPerTradePct: p.riskPerTradePct,
      maxPosPctFor1PctRisk,
      extended,
    },
    alerts: {
      pivotAlert: r2(tightHi),
      ema21Alert: r2(e21[t]),
      ema50Alert: r2(e50[t]),
    },
    verdict,
  };
}

module.exports = {
  TACTIC_DEFAULTS,
  sma,
  rsi,
  evaluateRegimeGate,
  evaluateFullEntry,
};
