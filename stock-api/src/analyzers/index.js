'use strict';

const { evaluateCatalystRules } = require('./catalystRules');
const { computeConcentration, computeHHI } = require('./computeConcentration');
const { parseTweetDump } = require('./parseTweetDump');
const { runScan, resolveUniverse, applyLiquidityGate } = require('./runScan');
const { scanCatalysts } = require('./scanCatalysts');
const { parseCompanyPage, selectBaselines, getCompanyFinancials } = require('./companyFinancials');
const { postEventReturns, eventReturns, driftSignature } = require('./postEventReturns');
const {
  parseScreenerInsights,
  detectAuthState,
  parseProsCons,
  parseTopRatios,
  tagInsights,
} = require('./screenerInsights');
const { avgTradedValueCr, toCandles, fetchPriceMetrics, normalizePvd } = require('./priceMetrics');
const {
  classifyEventText,
  mergeAnnouncements,
  findLatestEvent,
  earliestEventTimestamp,
  normalizeOhlcv,
  computeReactionMetrics,
  classifySignal,
  SIGNAL_THRESHOLDS,
} = require('./eventReactionSignals');

module.exports = {
  evaluateCatalystRules,
  computeConcentration,
  computeHHI,
  parseTweetDump,
  runScan,
  resolveUniverse,
  applyLiquidityGate,
  postEventReturns,
  eventReturns,
  driftSignature,
  parseScreenerInsights,
  detectAuthState,
  parseProsCons,
  parseTopRatios,
  tagInsights,
  avgTradedValueCr,
  toCandles,
  fetchPriceMetrics,
  normalizePvd,
  scanCatalysts,
  parseCompanyPage,
  selectBaselines,
  getCompanyFinancials,
  classifyEventText,
  mergeAnnouncements,
  findLatestEvent,
  earliestEventTimestamp,
  normalizeOhlcv,
  computeReactionMetrics,
  classifySignal,
  SIGNAL_THRESHOLDS,
  computePatBridge: require('./patBridge').computePatBridge,
  computeJCurveFinancialHealth: require('./jcurveFinancialMetrics').computeJCurveFinancialHealth,
  calculateCapacityProgression: require('./capexScalingCalculator').calculateCapacityProgression,
  calculateRevenuePotential: require('./capexScalingCalculator').calculateRevenuePotential,
  ...require('./resultTimingAnalyzer'),
  ...require('./announcementLatencyBenchmark'),
  ...require('./alertLatencyBenchmark'),
  ...require('./mtfAnalyzer'),
};
