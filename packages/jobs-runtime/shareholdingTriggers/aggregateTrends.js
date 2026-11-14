'use strict';
/**
 * aggregateTrends.js — Scores all companies, groups and aggregates them
 * stock-wise, sector-wise, and industry-wise, and extracts the top gainers.
 */

const { calculateShareholdingScore, round } = require('./scoreCalculator');

/**
 * Determine market cap bucket.
 * @param {number} mcapCr
 * @returns {'Large Cap' | 'Mid Cap' | 'Small Cap' | 'Micro Cap'}
 */
function getMcapCategory(mcapCr) {
  if (mcapCr >= 20000) return 'Large Cap';
  if (mcapCr >= 5000) return 'Mid Cap';
  if (mcapCr >= 500) return 'Small Cap';
  return 'Micro Cap';
}

/**
 * Calculate median of a numeric array.
 * @param {number[]} arr
 * @returns {number}
 */
function median(arr) {
  if (!arr || arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Aggregates shareholding data across stocks, sectors, and industries.
 *
 * @param {Object[]} rawCompanies
 * @param {Object} [options]
 * @param {number} [options.topStocksLimit=100]
 * @param {number} [options.topPerCategory=5]
 * @returns {Object} Aggregated trends DTO
 */
function aggregateShareholdingTrends(rawCompanies = [], options = {}) {
  const topStocksLimit =
    options.topStocksLimit !== undefined ? options.topStocksLimit : rawCompanies.length;
  const topPerCategory = options.topPerCategory || 5;

  // 1. Score and classify all companies
  const scoredCompanies = rawCompanies.map((c) => {
    const scoreRes = calculateShareholdingScore(c);
    const mcapCat = getMcapCategory(c.marketCapCr);

    return {
      ...c,
      mcapCategory: mcapCat,
      score: scoreRes.score,
      baseScore: scoreRes.baseScore,
      relativeScore: scoreRes.relativeScore,
      absoluteScore: scoreRes.absoluteScore,
      relativeWeighted: scoreRes.relativeWeighted,
      absoluteWeighted: scoreRes.absoluteWeighted,
      netSmartMoneyChange: scoreRes.netSmartMoneyChange,
      retailAbsorption: scoreRes.retailAbsorption,
      consecutiveRetailDrops: scoreRes.consecutiveRetailDrops,
      retailStreakBonus: scoreRes.retailStreakBonus,
      breakdown: scoreRes.breakdown,
    };
  });

  // Sort overall by score descending
  scoredCompanies.sort((a, b) => b.score - a.score);

  // 2. Sector roll-up
  const sectorMap = new Map();
  for (const c of scoredCompanies) {
    const sec = c.sector || 'Other';
    if (!sectorMap.has(sec)) {
      sectorMap.set(sec, []);
    }
    sectorMap.get(sec).push(c);
  }

  const sectorTrends = [];
  for (const [sector, items] of sectorMap.entries()) {
    const scores = items.map((x) => x.score);
    const avgScore = scores.reduce((sum, s) => sum + s, 0) / items.length;
    const medScore = median(scores);
    const totalMcap = items.reduce((sum, x) => sum + (x.marketCapCr || 0), 0);

    const netProm = items.reduce((sum, x) => sum + (x.changePromoterQoQ || 0), 0);
    const netFii = items.reduce((sum, x) => sum + (x.changeFiiQoQ || 0), 0);
    const netDii = items.reduce((sum, x) => sum + (x.changeDiiQoQ || 0), 0);
    const netRet = items.reduce((sum, x) => sum + (x.changeRetailQoQ || 0), 0);
    const netSmart = items.reduce((sum, x) => sum + (x.netSmartMoneyChange || 0), 0);

    // Top gainers within this sector
    const topGainers = items.slice(0, topPerCategory).map((x) => ({
      companyId: x.companyId,
      companyName: x.companyName,
      marketCapCr: x.marketCapCr,
      mcapCategory: x.mcapCategory,
      score: x.score,
      baseScore: x.baseScore,
      netSmartMoneyChange: x.netSmartMoneyChange,
      retailAbsorption: x.retailAbsorption,
      consecutiveRetailDrops: x.consecutiveRetailDrops,
      retailStreakBonus: x.retailStreakBonus,
      changePromoterQoQ: x.changePromoterQoQ,
      changeFiiQoQ: x.changeFiiQoQ,
      changeDiiQoQ: x.changeDiiQoQ,
      changeRetailQoQ: x.changeRetailQoQ,
      promoterHolding: x.promoterHolding,
      fiiHolding: x.fiiHolding,
      diiHolding: x.diiHolding,
      retailHolding: x.retailHolding,
    }));

    sectorTrends.push({
      sector,
      companiesCount: items.length,
      avgScore: round(avgScore, 2),
      medianScore: round(medScore, 2),
      totalMarketCapCr: round(totalMcap, 2),
      netSmartMoneyChange: round(netSmart, 2),
      netPromoterChange: round(netProm, 2),
      netFiiChange: round(netFii, 2),
      netDiiChange: round(netDii, 2),
      netRetailChange: round(netRet, 2),
      topGainers,
    });
  }

  // Sort sectors by medianScore descending (user rule: always use median score)
  sectorTrends.sort((a, b) => b.medianScore - a.medianScore);

  // 3. Industry roll-up
  const industryMap = new Map();
  for (const c of scoredCompanies) {
    const ind = c.industry || 'Other';
    if (!industryMap.has(ind)) {
      industryMap.set(ind, []);
    }
    industryMap.get(ind).push(c);
  }

  const industryTrends = [];
  for (const [industry, items] of industryMap.entries()) {
    const scores = items.map((x) => x.score);
    const avgScore = scores.reduce((sum, s) => sum + s, 0) / items.length;
    const medScore = median(scores);
    const totalMcap = items.reduce((sum, x) => sum + (x.marketCapCr || 0), 0);
    const parentSector = items[0].sector || 'Other';

    const netSmart = items.reduce((sum, x) => sum + (x.netSmartMoneyChange || 0), 0);
    const netRet = items.reduce((sum, x) => sum + (x.changeRetailQoQ || 0), 0);

    const topGainers = items.slice(0, topPerCategory).map((x) => ({
      companyId: x.companyId,
      companyName: x.companyName,
      marketCapCr: x.marketCapCr,
      mcapCategory: x.mcapCategory,
      score: x.score,
      baseScore: x.baseScore,
      netSmartMoneyChange: x.netSmartMoneyChange,
      retailAbsorption: x.retailAbsorption,
      consecutiveRetailDrops: x.consecutiveRetailDrops,
      retailStreakBonus: x.retailStreakBonus,
      changePromoterQoQ: x.changePromoterQoQ,
      changeFiiQoQ: x.changeFiiQoQ,
      changeDiiQoQ: x.changeDiiQoQ,
      changeRetailQoQ: x.changeRetailQoQ,
      promoterHolding: x.promoterHolding,
      fiiHolding: x.fiiHolding,
      diiHolding: x.diiHolding,
      retailHolding: x.retailHolding,
    }));

    industryTrends.push({
      industry,
      sector: parentSector,
      companiesCount: items.length,
      avgScore: round(avgScore, 2),
      medianScore: round(medScore, 2),
      totalMarketCapCr: round(totalMcap, 2),
      netSmartMoneyChange: round(netSmart, 2),
      netRetailChange: round(netRet, 2),
      topGainers,
    });
  }

  // Sort industries by medianScore descending (user rule: always use median score)
  industryTrends.sort((a, b) => b.medianScore - a.medianScore);

  // 4. Cap tier top gainers
  const topLargeCap = scoredCompanies.filter((x) => x.mcapCategory === 'Large Cap').slice(0, 20);
  const topMidCap = scoredCompanies.filter((x) => x.mcapCategory === 'Mid Cap').slice(0, 20);
  const topSmallCap = scoredCompanies.filter((x) => x.mcapCategory === 'Small Cap').slice(0, 20);
  const topMicroCap = scoredCompanies.filter((x) => x.mcapCategory === 'Micro Cap').slice(0, 20);

  const accumulatingCount = scoredCompanies.filter((c) => c.score > 25).length;
  const distributingCount = scoredCompanies.filter((c) => c.score < 0).length;

  return {
    asOf: new Date().toISOString().slice(0, 10),
    totalCompanies: scoredCompanies.length,
    summary: {
      totalTracked: scoredCompanies.length,
      accumulatingCount,
      distributingCount,
      topSector: sectorTrends[0] ? sectorTrends[0].sector : null,
      topSectorMedianScore: sectorTrends[0] ? sectorTrends[0].medianScore : 0,
      topSectorAvgScore: sectorTrends[0] ? sectorTrends[0].avgScore : 0,
      topIndustry: industryTrends[0] ? industryTrends[0].industry : null,
      topIndustryMedianScore: industryTrends[0] ? industryTrends[0].medianScore : 0,
      topIndustryAvgScore: industryTrends[0] ? industryTrends[0].avgScore : 0,
      topStockGainer: scoredCompanies[0] ? scoredCompanies[0].companyName : null,
      topStockScore: scoredCompanies[0] ? scoredCompanies[0].score : 0,
    },
    topStocks: scoredCompanies.slice(0, topStocksLimit),
    topByCapTier: {
      largeCap: topLargeCap,
      midCap: topMidCap,
      smallCap: topSmallCap,
      microCap: topMicroCap,
    },
    sectorTrends,
    industryTrends,
  };
}

module.exports = {
  getMcapCategory,
  median,
  aggregateShareholdingTrends,
};
