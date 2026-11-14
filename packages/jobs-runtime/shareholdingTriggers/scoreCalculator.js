'use strict';
/**
 * scoreCalculator.js — Computes institutional flow score based on:
 *   - Absolute holdings: Promoter (5x), FII (3x), DII (2x), Retail (1x)
 *   - Relative QoQ change: Promoter (5x), FII (3x), DII (2x), Retail (-1x, retail decrease is scored positively)
 *   - Blend: 80% Relative Change + 20% Absolute Holdings
 *   - Retail Exit Streak Factor: Consecutive quarters of retail decline (2-3+ quarters is strong signal, more consecutive quarters the better)
 */

const WEIGHTS = Object.freeze({
  promoter: 5,
  fii: 3,
  dii: 2,
  retail: 1,
});

const BLEND = Object.freeze({
  relative: 0.8,
  absolute: 0.2,
});

/**
 * Coerce input to safe float, defaulting to 0 for null/undefined/NaN.
 * @param {any} val
 * @returns {number}
 */
function toNum(val) {
  if (val === null || val === undefined || val === '') return 0;
  const n = typeof val === 'number' ? val : parseFloat(val);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Rounds a number to specified decimals.
 * @param {number} n
 * @param {number} d
 * @returns {number}
 */
function round(n, d = 2) {
  const factor = Math.pow(10, d);
  return Math.round(n * factor) / factor;
}

/**
 * Computes the number of consecutive quarters of retail shareholding decrease
 * looking backwards from the latest reported quarter.
 *
 * @param {number[]} series - Chronological retail holding percentage series (e.g. [28.5, 27.2, 26.1, 24.8])
 * @returns {number} Count of consecutive drops leading up to the latest quarter
 */
function computeConsecutiveRetailDrops(series) {
  if (!Array.isArray(series) || series.length < 2) return 0;
  let drops = 0;
  for (let i = series.length - 1; i >= 1; i--) {
    const curr = Number(series[i]);
    const prev = Number(series[i - 1]);
    if (Number.isFinite(curr) && Number.isFinite(prev) && curr < prev) {
      drops++;
    } else {
      break;
    }
  }
  return drops;
}

/**
 * Fallback estimation when full quarterly series is unavailable.
 * Estimates consecutive drops using multi-period changes (QoQ, 1Y, 2Y).
 *
 * @param {number} changeQoQ
 * @param {number} [change1Y]
 * @param {number} [change2Y]
 * @returns {number}
 */
function estimateConsecutiveDropsFromChanges(changeQoQ, change1Y, change2Y) {
  const qoq = toNum(changeQoQ);
  const y1 = toNum(change1Y);
  const y2 = toNum(change2Y);
  if (qoq >= 0) return 0;
  if (y1 < 0) {
    if (y2 < 0 && y1 <= qoq * 2) return 3;
    if (y1 <= qoq * 1.5) return 2;
    return 1;
  }
  return 1;
}

/**
 * Calculate streak bonus for consecutive quarters of retail shareholding decline.
 * Consistent retail decrease across 2-3+ quarters is a strong signal of structural
 * absorption by institutions / smart money from retail hands.
 * The more consecutive quarters of retail decline, the stronger the conviction.
 *
 * Bonus schedule:
 * - 0 quarters:   0 pts
 * - 1 quarter:   +5 pts
 * - 2 quarters: +12 pts (strong signal)
 * - 3 quarters: +20 pts (very strong conviction)
 * - 4 quarters: +28 pts (sustained multi-year institutional absorption)
 * - 5+ quarters: +28 + (k - 4) * 6 pts (capped at 50 pts)
 *
 * @param {number} consecutiveDrops - Number of consecutive quarters retail holding has decreased
 * @returns {number} Score bonus points
 */
function calculateRetailStreakBonus(consecutiveDrops) {
  const k = Math.max(0, Math.floor(toNum(consecutiveDrops)));
  if (k === 0) return 0;
  if (k === 1) return 5;
  if (k === 2) return 12;
  if (k === 3) return 20;
  if (k === 4) return 28;
  return Math.min(50, 28 + (k - 4) * 6);
}

/**
 * Calculate institutional shareholding score for a company.
 *
 * @param {Object} input
 * @param {number} [input.promoterHolding]
 * @param {number} [input.fiiHolding]
 * @param {number} [input.diiHolding]
 * @param {number} [input.retailHolding]
 * @param {number} [input.changePromoterQoQ]
 * @param {number} [input.changeFiiQoQ]
 * @param {number} [input.changeDiiQoQ]
 * @param {number} [input.changeRetailQoQ]
 * @param {number} [input.changeRetail1Y]
 * @param {number} [input.changeRetail2Y]
 * @param {number} [input.consecutiveRetailDrops]
 * @param {number[]} [input.retailSeries]
 * @param {number[]} [input.quarterlyRetailHoldings]
 * @returns {Object} Score details and breakdown
 */
function calculateShareholdingScore(input = {}) {
  const promHold = toNum(input.promoterHolding);
  const fiiHold = toNum(input.fiiHolding);
  const diiHold = toNum(input.diiHolding);
  const retHold = toNum(input.retailHolding);

  const promChg = toNum(input.changePromoterQoQ);
  const fiiChg = toNum(input.changeFiiQoQ);
  const diiChg = toNum(input.changeDiiQoQ);
  const retChg = toNum(input.changeRetailQoQ);

  // Smart money absorption: decrease in retail is positive institutional absorption
  const effRetChg = retChg === 0 ? 0 : -retChg;

  // Relative weighted sum
  const promRelWeighted = promChg * WEIGHTS.promoter;
  const fiiRelWeighted = fiiChg * WEIGHTS.fii;
  const diiRelWeighted = diiChg * WEIGHTS.dii;
  const retRelWeighted = effRetChg * WEIGHTS.retail;

  const relativeWeighted = promRelWeighted + fiiRelWeighted + diiRelWeighted + retRelWeighted;

  // Absolute weighted sum
  const promAbsWeighted = promHold * WEIGHTS.promoter;
  const fiiAbsWeighted = fiiHold * WEIGHTS.fii;
  const diiAbsWeighted = diiHold * WEIGHTS.dii;
  const retAbsWeighted = retHold * WEIGHTS.retail;

  const absoluteWeighted = promAbsWeighted + fiiAbsWeighted + diiAbsWeighted + retAbsWeighted;

  // Standardize relative & absolute components for 80/20 blending
  // Relative: scaled so a +10 pp weighted shift gives 100 points
  const relativeScore = relativeWeighted * 10;
  // Absolute: scaled by max theoretical weight (5 * 100 = 500) to 0-100 range
  const absoluteScore = absoluteWeighted / 5;

  // Composite base score: 80% Relative + 20% Absolute
  const baseScore = BLEND.relative * relativeScore + BLEND.absolute * absoluteScore;

  // Consecutive retail decrease factor (more consecutive quarters = stronger signal)
  const consecutiveDrops =
    input.consecutiveRetailDrops !== undefined && input.consecutiveRetailDrops !== null
      ? Math.max(0, Math.floor(toNum(input.consecutiveRetailDrops)))
      : Array.isArray(input.quarterlyRetailHoldings)
        ? computeConsecutiveRetailDrops(input.quarterlyRetailHoldings)
        : Array.isArray(input.retailSeries)
          ? computeConsecutiveRetailDrops(input.retailSeries)
          : estimateConsecutiveDropsFromChanges(retChg, input.changeRetail1Y, input.changeRetail2Y);

  // Streak bonus only applies if latest quarter is a decrease (retChg <= 0)
  const retailStreakBonus = retChg <= 0 ? calculateRetailStreakBonus(consecutiveDrops) : 0;

  const score = baseScore + retailStreakBonus;
  const netSmartMoneyChange = promChg + fiiChg + diiChg;

  return {
    score: round(score, 2),
    baseScore: round(baseScore, 2),
    relativeScore: round(relativeScore, 2),
    absoluteScore: round(absoluteScore, 2),
    consecutiveRetailDrops: retChg <= 0 ? consecutiveDrops : 0,
    retailStreakBonus: round(retailStreakBonus, 2),
    relativeWeighted: round(relativeWeighted, 2),
    absoluteWeighted: round(absoluteWeighted, 2),
    netSmartMoneyChange: round(netSmartMoneyChange, 2),
    retailAbsorption: round(effRetChg, 2),
    breakdown: {
      promoter: {
        holding: round(promHold, 2),
        change: round(promChg, 2),
        weight: WEIGHTS.promoter,
        weightedRel: round(promRelWeighted, 2),
        weightedAbs: round(promAbsWeighted, 2),
      },
      fii: {
        holding: round(fiiHold, 2),
        change: round(fiiChg, 2),
        weight: WEIGHTS.fii,
        weightedRel: round(fiiRelWeighted, 2),
        weightedAbs: round(fiiAbsWeighted, 2),
      },
      dii: {
        holding: round(diiHold, 2),
        change: round(diiChg, 2),
        weight: WEIGHTS.dii,
        weightedRel: round(diiRelWeighted, 2),
        weightedAbs: round(diiAbsWeighted, 2),
      },
      retail: {
        holding: round(retHold, 2),
        change: round(retChg, 2),
        weight: WEIGHTS.retail,
        weightedRel: round(retRelWeighted, 2),
        weightedAbs: round(retAbsWeighted, 2),
      },
    },
  };
}

module.exports = {
  WEIGHTS,
  BLEND,
  toNum,
  round,
  computeConsecutiveRetailDrops,
  estimateConsecutiveDropsFromChanges,
  calculateRetailStreakBonus,
  calculateShareholdingScore,
};
