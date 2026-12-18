'use strict';

const { sanitizeToCleanSegments } = require('./dataHygiene');
const { DEFAULT_PARAMS, runOnSegment } = require('./strategies/volumeSpikeEmaPullback');
const { summarizeTrades, simulatePortfolio, round } = require('./metrics');

/**
 * Pure Catalyst / News / Policy Overlay Engine for clubbing fundamental, corporate
 * announcement, institutional deal, and macro/govt policy signals with the
 * `3x Volume Spike -> 9EMA Pullback -> 1M Exit` technical setup.
 *
 * Strictly causal (zero look-ahead): a catalyst on `cDate` can only match a trade if
 * `cDate <= trade.entryDate`.
 */

const POSITIVE_CATEGORIES = new Set([
  'order_book',
  'capacity',
  'capacity_expansion',
  'results',
  'buyback',
  'deleveraging',
  'margin_expansion',
  'acquisition',
  'demerger',
  'merger',
  'policy_event',
  'order-win',
]);

const NEGATIVE_KEYWORDS_RE =
  /\b(negative|adverse|halt|penalty|resign|fraud|default|sebi\s+order|show\s+cause|probe|raid|downgrade|loss\s+widened|fire\s+incident|strike)\b/i;

const POSITIVE_KEYWORDS_RE =
  /\b(positive|accretive|beat|growth|order|expansion|approval|award|contract|capacity|breakthrough|subsidy|pli|cabinet\s+approves|margin\s+expansion)\b/i;

function calendarDaysDiff(laterIso, earlierIso) {
  return Math.round(
    (Date.parse(`${laterIso}T00:00:00Z`) - Date.parse(`${earlierIso}T00:00:00Z`)) / 86400000
  );
}

/**
 * Normalize and deterministically score a catalyst record onto a 0..100 scale.
 *
 * @param {Object} raw
 * @returns {Object|null}
 */
function scoreCatalystRecord(raw) {
  if (!raw || !raw.ticker || !/^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '').slice(0, 10))) {
    return null;
  }

  const date = String(raw.date).slice(0, 10);
  const source = raw.source || 'announcement_note';
  const category = raw.category || 'general';
  const significance = String(raw.significance || 'medium').toLowerCase();
  const headline = String(raw.headline || raw.title || raw.summary || '');
  const epsText =
    typeof raw.epsImpact === 'string'
      ? raw.epsImpact
      : raw.epsImpact && typeof raw.epsImpact === 'object'
        ? `${raw.epsImpact.direction || ''} ${raw.epsImpact.note || ''}`
        : '';
  const combinedText = `${headline} ${epsText}`.trim();

  // Base score by significance / catalyst source
  let base = 30;
  if (raw.baseScore != null && Number.isFinite(Number(raw.baseScore))) {
    base = Number(raw.baseScore);
  } else if (source === 'order_win' || source === 'policy_event') {
    base = 55;
  } else if (significance === 'high') {
    base = 55;
  } else if (significance === 'medium') {
    base = 35;
  } else if (significance === 'low') {
    base = 15;
  } else if (significance === 'routine') {
    base = 5;
  }

  // Direction detection
  let direction = raw.direction || null;
  if (!direction) {
    const epsDir =
      raw.epsImpact && typeof raw.epsImpact === 'object'
        ? String(raw.epsImpact.direction || '').toLowerCase()
        : null;
    if (epsDir === 'down' || raw.side === 'SELL' || NEGATIVE_KEYWORDS_RE.test(combinedText)) {
      direction = 'bearish';
    } else if (
      epsDir === 'up' ||
      raw.side === 'BUY' ||
      POSITIVE_CATEGORIES.has(category) ||
      POSITIVE_KEYWORDS_RE.test(combinedText)
    ) {
      direction = 'bullish';
    } else {
      direction = 'neutral';
    }
  }

  let score = base;
  if (direction === 'bullish') score += 20;
  else if (direction === 'bearish') score -= 35;

  const epsConf =
    raw.epsImpact && typeof raw.epsImpact === 'object'
      ? String(raw.epsImpact.confidence || '').toLowerCase()
      : null;
  if (epsConf === 'high' && direction === 'bullish') score += 10;

  // Penalize standalone dilutive fundraises unless paired with bullish capex/accretion
  if (category === 'fundraise' && direction !== 'bullish') {
    score -= 10;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    ticker: raw.ticker,
    date,
    source,
    category,
    significance,
    direction,
    baseScore: score,
    headline: headline.slice(0, 140),
  };
}

/**
 * Index scored catalysts by canonical ticker, sorted chronologically.
 *
 * @param {Array<Object>} records
 * @returns {{ index: Map<string, Array<Object>>, count: number, minDate: string|null, maxDate: string|null }}
 */
function buildCatalystIndex(records) {
  const index = new Map();
  let count = 0;
  let minDate = null;
  let maxDate = null;

  for (const r of records || []) {
    const scored = scoreCatalystRecord(r);
    if (!scored) continue;
    count++;
    if (!minDate || scored.date < minDate) minDate = scored.date;
    if (!maxDate || scored.date > maxDate) maxDate = scored.date;
    if (!index.has(scored.ticker)) index.set(scored.ticker, []);
    index.get(scored.ticker).push(scored);
  }

  for (const list of index.values()) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.baseScore - a.baseScore));
  }

  return { index, count, minDate, maxDate };
}

/**
 * Match all causal catalysts to a single trade `(eventDate, entryDate)`.
 * Strict zero-lookahead invariant: `catalyst.date <= trade.entryDate`.
 *
 * @param {Object} trade
 * @param {Map<string, Array<Object>>} catalystIndex
 * @param {Object} [opts]
 * @param {number} [opts.windowBeforeDays=14]
 * @param {number} [opts.windowAfterDays=10]
 * @returns {Object|null}
 */
function matchCatalystsToTrade(trade, catalystIndex, opts = {}) {
  const { windowBeforeDays = 14, windowAfterDays = 10 } = opts;
  const list = catalystIndex.get(trade.ticker);
  if (!list || list.length === 0) return null;

  const matches = [];
  for (const c of list) {
    if (c.date > trade.entryDate) break; // sorted chronologically; zero look-ahead
    const lagFromCatalyst = calendarDaysDiff(trade.eventDate, c.date);
    // lagFromCatalyst >= 0 means catalyst occurred on/before volume spike;
    // lagFromCatalyst < 0 means volume spike preceded catalyst (still <= entryDate)
    if (lagFromCatalyst <= windowBeforeDays && lagFromCatalyst >= -windowAfterDays) {
      matches.push({ ...c, lagDays: lagFromCatalyst });
    }
  }

  if (matches.length === 0) return null;

  // Pick highest-scoring catalyst (breaking ties toward freshest & bullish)
  matches.sort((a, b) => {
    if (b.baseScore !== a.baseScore) return b.baseScore - a.baseScore;
    return Math.abs(a.lagDays) - Math.abs(b.lagDays);
  });
  const top = matches[0];
  const distinctSources = new Set(matches.map((m) => m.source));
  const distinctCats = new Set(matches.map((m) => m.category));

  let compositeScore = top.baseScore;
  if (top.direction !== 'bearish') {
    if (distinctSources.size >= 2 || distinctCats.size >= 2) compositeScore += 15;
    if (Math.abs(top.lagDays) <= 3) compositeScore += 10;
  }
  compositeScore = Math.max(0, Math.min(100, compositeScore));

  return {
    compositeScore,
    direction: top.direction,
    primarySource: top.source,
    primaryCategory: top.category,
    primarySignificance: top.significance,
    primaryDate: top.date,
    primaryHeadline: top.headline,
    lagDays: top.lagDays,
    matchCount: matches.length,
    sources: [...distinctSources],
    timing: top.lagDays >= 0 ? 'pre_or_coincident' : 'post_spike_pre_entry',
  };
}

/**
 * Create a streaming clubbed-signal backtest session comparing high-score news /
 * corporate announcement / policy catalysts + 3x Volume + 9EMA Pullback against
 * the unclubbed technical baseline over the exact same active date window.
 *
 * @param {Object} opts
 * @param {Array<Object>} opts.catalystSignals
 * @param {Object} [opts.params]
 * @param {number} [opts.windowBeforeDays=14]
 * @param {number} [opts.windowAfterDays=10]
 * @param {number} [opts.highScoreThreshold=60]
 * @param {number} [opts.minTurnoverCr=1.0]
 * @returns {{ processTicker: Function, finalize: Function }}
 */
function createClubbedBacktestSession(opts = {}) {
  const {
    catalystSignals = [],
    params = {},
    windowBeforeDays = 14,
    windowAfterDays = 10,
    highScoreThreshold = 60,
    minTurnoverCr = 1.0,
  } = opts;

  const p = { ...DEFAULT_PARAMS, ...params };
  const built = buildCatalystIndex(catalystSignals);
  const activeStart = opts.fromDate || built.minDate || '2025-01-01';
  const activeEnd = opts.toDate || '2099-12-31';

  const samePeriodTrades = [];
  let tickersScanned = 0;

  function processTicker({ ticker, exchange, mcapCr = null, rawCandles }) {
    tickersScanned++;
    const ex = exchange || (String(ticker).startsWith('BSE:') ? 'BSE' : 'NSE');
    const { segments } = sanitizeToCleanSegments(rawCandles, {
      minSegmentBars: p.volLookback + p.holdDays + 5,
    });
    if (segments.length === 0) return;

    const meta = { ticker, exchange: ex, mcapCr };
    for (const seg of segments) {
      // Skip segments that end completely before the catalyst window
      if (seg[seg.length - 1].date < activeStart) continue;
      const res = runOnSegment(seg, meta, p);
      for (const tr of res.trades) {
        if (tr.entryDate < activeStart || tr.entryDate > activeEnd) continue;
        const cat = matchCatalystsToTrade(tr, built.index, {
          windowBeforeDays,
          windowAfterDays,
        });
        tr.catalyst = cat;
        samePeriodTrades.push(tr);
      }
    }
  }

  function finalize() {
    const liquidSamePeriod = samePeriodTrades.filter(
      (t) => (t.avgTurnoverCr ?? 0) >= minTurnoverCr
    );
    const matchedAll = samePeriodTrades.filter((t) => t.catalyst != null);
    const highScoreAll = matchedAll.filter(
      (t) => t.catalyst.compositeScore >= highScoreThreshold && t.catalyst.direction !== 'bearish'
    );
    const highScoreLiquid = highScoreAll.filter((t) => (t.avgTurnoverCr ?? 0) >= minTurnoverCr);
    const mediumScoreAll = matchedAll.filter(
      (t) =>
        t.catalyst.compositeScore >= 40 &&
        t.catalyst.compositeScore < highScoreThreshold &&
        t.catalyst.direction !== 'bearish'
    );
    const lowOrRoutineAll = matchedAll.filter(
      (t) => t.catalyst.compositeScore < 40 && t.catalyst.direction !== 'bearish'
    );
    const bearishAll = matchedAll.filter((t) => t.catalyst.direction === 'bearish');
    const unmatchedAll = samePeriodTrades.filter((t) => t.catalyst == null);

    // Breakdown by catalyst source (all matched bullish/neutral)
    const bySource = {};
    for (const tr of matchedAll.filter((t) => t.catalyst.direction !== 'bearish')) {
      const s = tr.catalyst.primarySource;
      if (!bySource[s]) bySource[s] = [];
      bySource[s].push(tr);
    }
    const bySourceSummary = {};
    for (const [s, arr] of Object.entries(bySource).sort((a, b) => a[0].localeCompare(b[0]))) {
      bySourceSummary[s] = summarizeTrades(arr, true);
    }

    // Breakdown by timing (pre_or_coincident vs post_spike_pre_entry) for highScoreAll
    const preOrCoincident = highScoreAll.filter((t) => t.catalyst.timing === 'pre_or_coincident');
    const postSpike = highScoreAll.filter((t) => t.catalyst.timing === 'post_spike_pre_entry');

    const baseSum = summarizeTrades(samePeriodTrades, true);
    const liqSum = summarizeTrades(liquidSamePeriod, true);
    const highSum = summarizeTrades(highScoreAll, true);
    const highLiqSum = summarizeTrades(highScoreLiquid, true);

    const holdMean = (s) => s?.causalExits?.hold_21d?.net?.meanPct ?? null;
    const tp10Mean = (s) => s?.causalExits?.tp10_or_21d?.net?.meanPct ?? null;
    const sl7Mean = (s) => s?.causalExits?.sl7_tp15_or_21d?.net?.meanPct ?? null;

    const delta = (a, b) => (a != null && b != null ? round(a - b, 2) : null);

    const examples = [...highScoreAll]
      .sort(
        (a, b) =>
          b.catalyst.compositeScore - a.catalyst.compositeScore ||
          b.mfeHighGrossPct - a.mfeHighGrossPct
      )
      .slice(0, 20)
      .map((t) => ({
        ticker: t.ticker,
        eventDate: t.eventDate,
        entryDate: t.entryDate,
        entryPrice: round(t.entryPrice, 2),
        volMultiple: round(t.volMultiple, 2),
        avgTurnoverCr: round(t.avgTurnoverCr, 2),
        compositeScore: t.catalyst.compositeScore,
        source: t.catalyst.primarySource,
        category: t.catalyst.primaryCategory,
        catalystDate: t.catalyst.primaryDate,
        lagDays: t.catalyst.lagDays,
        headline: t.catalyst.primaryHeadline,
        mfeHighGrossPct: round(t.mfeHighGrossPct, 2),
        maePct: round(t.maePct, 2),
        hold21dNetPct: round(t.exits.hold_21d.netPct, 2),
        tp10NetPct: round(t.exits.tp10_or_21d.netPct, 2),
      }));

    return {
      strategy: 'clubbed-catalyst-vol3x-9ema-1m',
      params: p,
      overlayConfig: {
        windowBeforeDays,
        windowAfterDays,
        highScoreThreshold,
        minTurnoverCr,
        catalystRecordsLoaded: built.count,
        uniqueCatalystTickers: built.index.size,
        catalystDateRange: { from: built.minDate, to: built.maxDate },
        activeBacktestFrom: activeStart,
      },
      tickersScanned,
      cohorts: {
        highScoreClubbed: highSum,
        highScoreBullishLiquid: highLiqSum,
        mediumScoreClubbed: summarizeTrades(mediumScoreAll, true),
        lowOrRoutineClubbed: summarizeTrades(lowOrRoutineAll, true),
        bearishOrDilutive: summarizeTrades(bearishAll, true),
        unmatchedSamePeriod: summarizeTrades(unmatchedAll, true),
        unclubbedSamePeriodAll: baseSum,
        unclubbedSamePeriodLiquid: liqSum,
      },
      timingSplitHighScore: {
        preOrCoincident: summarizeTrades(preOrCoincident, true),
        postSpikePreEntry: summarizeTrades(postSpike, true),
      },
      byCatalystSource: bySourceSummary,
      liftVsSamePeriodBaseline: {
        allUniverse: {
          mfeMeanLiftPct: delta(highSum.mfeHighGross?.meanPct, baseSum.mfeHighGross?.meanPct),
          mfeMedLiftPct: delta(highSum.mfeHighGross?.medianPct, baseSum.mfeHighGross?.medianPct),
          hold21dNetMeanLiftPct: delta(holdMean(highSum), holdMean(baseSum)),
          tp10NetMeanLiftPct: delta(tp10Mean(highSum), tp10Mean(baseSum)),
          sl7Tp15NetMeanLiftPct: delta(sl7Mean(highSum), sl7Mean(baseSum)),
        },
        liquid1Cr: {
          mfeMeanLiftPct: delta(highLiqSum.mfeHighGross?.meanPct, liqSum.mfeHighGross?.meanPct),
          mfeMedLiftPct: delta(highLiqSum.mfeHighGross?.medianPct, liqSum.mfeHighGross?.medianPct),
          hold21dNetMeanLiftPct: delta(holdMean(highLiqSum), holdMean(liqSum)),
          tp10NetMeanLiftPct: delta(tp10Mean(highLiqSum), tp10Mean(liqSum)),
          sl7Tp15NetMeanLiftPct: delta(sl7Mean(highLiqSum), sl7Mean(liqSum)),
        },
      },
      portfolios: {
        highScoreClubbed: simulatePortfolio(highScoreAll, 'hold_21d', {
          maxPositions: 20,
          useNet: true,
        }),
        highScoreLiquid: simulatePortfolio(highScoreLiquid, 'hold_21d', {
          maxPositions: 20,
          useNet: true,
        }),
        unclubbedSamePeriodLiquid: simulatePortfolio(liquidSamePeriod, 'hold_21d', {
          maxPositions: 20,
          useNet: true,
        }),
      },
      examples,
    };
  }

  return { processTicker, finalize };
}

module.exports = {
  scoreCatalystRecord,
  buildCatalystIndex,
  matchCatalystsToTrade,
  createClubbedBacktestSession,
};
