'use strict';

const {
  calculateShareholdingScore,
  computeConsecutiveRetailDrops,
  calculateRetailStreakBonus,
  WEIGHTS,
  BLEND,
} = require('../shareholdingTriggers/scoreCalculator');

describe('scoreCalculator', () => {
  test('weights and blend match user specification (80% relative, 20% absolute)', () => {
    expect(WEIGHTS.promoter).toBe(5);
    expect(WEIGHTS.fii).toBe(3);
    expect(WEIGHTS.dii).toBe(2);
    expect(WEIGHTS.retail).toBe(1);

    expect(BLEND.relative).toBe(0.8);
    expect(BLEND.absolute).toBe(0.2);
  });

  test('computes positive score when smart money accumulates and retail drops', () => {
    const input = {
      promoterHolding: 55,
      fiiHolding: 15,
      diiHolding: 15,
      retailHolding: 15,
      changePromoterQoQ: 1.0,
      changeFiiQoQ: 2.0,
      changeDiiQoQ: 1.0,
      changeRetailQoQ: -4.0, // retail sold 4%
      consecutiveRetailDrops: 0,
    };

    const res = calculateShareholdingScore(input);

    // Relative weighted: 5(1) + 3(2) + 2(1) + 1(-(-4)) = 5 + 6 + 2 + 4 = 17
    expect(res.relativeWeighted).toBe(17);
    expect(res.relativeScore).toBe(170);

    // Absolute weighted: 5(55) + 3(15) + 2(15) + 1(15) = 275 + 45 + 30 + 15 = 365
    // Absolute score: 365 / 5 = 73
    expect(res.absoluteWeighted).toBe(365);
    expect(res.absoluteScore).toBe(73);

    // 0.8 * 170 + 0.2 * 73 = 136 + 14.6 = 150.6 (base score)
    expect(res.baseScore).toBe(150.6);
    expect(res.score).toBe(150.6);
    expect(res.netSmartMoneyChange).toBe(4.0);
    expect(res.retailAbsorption).toBe(4.0);
  });

  test('adds retail streak bonus when retail declines for 2-3 consecutive quarters', () => {
    const baseInput = {
      promoterHolding: 55,
      fiiHolding: 15,
      diiHolding: 15,
      retailHolding: 15,
      changePromoterQoQ: 1.0,
      changeFiiQoQ: 2.0,
      changeDiiQoQ: 1.0,
      changeRetailQoQ: -4.0,
    };

    // 2 consecutive quarters drop adds +12 pts
    const res2 = calculateShareholdingScore({ ...baseInput, consecutiveRetailDrops: 2 });
    expect(res2.baseScore).toBe(150.6);
    expect(res2.retailStreakBonus).toBe(12);
    expect(res2.score).toBe(162.6);

    // 3 consecutive quarters drop adds +20 pts
    const res3 = calculateShareholdingScore({ ...baseInput, consecutiveRetailDrops: 3 });
    expect(res3.baseScore).toBe(150.6);
    expect(res3.retailStreakBonus).toBe(20);
    expect(res3.score).toBe(170.6);

    // From retailSeries
    const resSeries = calculateShareholdingScore({
      ...baseInput,
      retailSeries: [25.0, 23.0, 20.0, 16.0], // 3 consecutive drops
    });
    expect(resSeries.consecutiveRetailDrops).toBe(3);
    expect(resSeries.retailStreakBonus).toBe(20);
    expect(resSeries.score).toBe(170.6);
  });

  test('computes negative score when institutions exit and retail enters', () => {
    const input = {
      promoterHolding: 40,
      fiiHolding: 10,
      diiHolding: 10,
      retailHolding: 40,
      changePromoterQoQ: 0,
      changeFiiQoQ: -2.0,
      changeDiiQoQ: -1.0,
      changeRetailQoQ: 3.0, // retail bought 3%
    };

    const res = calculateShareholdingScore(input);

    // Relative weighted: 5(0) + 3(-2) + 2(-1) + 1(-3) = -6 - 2 - 3 = -11
    expect(res.relativeWeighted).toBe(-11);
    expect(res.relativeScore).toBe(-110);

    // Absolute weighted: 5(40) + 3(10) + 2(10) + 1(40) = 200 + 30 + 20 + 40 = 290
    // Absolute score: 290 / 5 = 58
    expect(res.absoluteWeighted).toBe(290);
    expect(res.absoluteScore).toBe(58);

    // 0.8 * (-110) + 0.2 * 58 = -88 + 11.6 = -76.4
    expect(res.score).toBe(-76.4);
    expect(res.retailStreakBonus).toBe(0);
    expect(res.netSmartMoneyChange).toBe(-3.0);
    expect(res.retailAbsorption).toBe(-3.0);
  });

  test('computeConsecutiveRetailDrops identifies backwards streak correctly', () => {
    expect(computeConsecutiveRetailDrops([28.5, 27.2, 26.1, 24.8])).toBe(3);
    expect(computeConsecutiveRetailDrops([20.0, 22.0, 21.0])).toBe(1);
    expect(computeConsecutiveRetailDrops([20.0, 19.0, 21.0])).toBe(0);
    expect(computeConsecutiveRetailDrops([])).toBe(0);
    expect(computeConsecutiveRetailDrops([15.0])).toBe(0);
  });

  test('calculateRetailStreakBonus matches bonus schedule', () => {
    expect(calculateRetailStreakBonus(0)).toBe(0);
    expect(calculateRetailStreakBonus(1)).toBe(5);
    expect(calculateRetailStreakBonus(2)).toBe(12);
    expect(calculateRetailStreakBonus(3)).toBe(20);
    expect(calculateRetailStreakBonus(4)).toBe(28);
    expect(calculateRetailStreakBonus(5)).toBe(34);
  });

  test('handles nulls, missing fields, and empty objects gracefully', () => {
    const res = calculateShareholdingScore({});
    expect(res.score).toBe(0);
    expect(res.relativeScore).toBe(0);
    expect(res.absoluteScore).toBe(0);
    expect(res.netSmartMoneyChange).toBe(0);
    expect(res.retailAbsorption).toBe(0);
    expect(res.retailStreakBonus).toBe(0);
  });
});

describe('aggregateShareholdingTrends', () => {
  const { aggregateShareholdingTrends } = require('../shareholdingTriggers/aggregateTrends');

  test('aggregates stock, sector, and industry trends correctly', () => {
    const sampleCompanies = [
      {
        companyId: 'NSE:ALPHA',
        companyName: 'Alpha Tech Ltd',
        marketCapCr: 25000,
        sector: 'Information Technology',
        industry: 'IT Services',
        promoterHolding: 60,
        fiiHolding: 20,
        diiHolding: 10,
        retailHolding: 10,
        changePromoterQoQ: 0.5,
        changeFiiQoQ: 1.5,
        changeDiiQoQ: 0.5,
        changeRetailQoQ: -2.5,
      },
      {
        companyId: 'NSE:BETA',
        companyName: 'Beta Chem Ltd',
        marketCapCr: 4500,
        sector: 'Chemicals',
        industry: 'Specialty Chemicals',
        promoterHolding: 50,
        fiiHolding: 5,
        diiHolding: 15,
        retailHolding: 30,
        changePromoterQoQ: -1.0,
        changeFiiQoQ: -0.5,
        changeDiiQoQ: 0,
        changeRetailQoQ: 1.5,
      },
    ];

    const result = aggregateShareholdingTrends(sampleCompanies);

    expect(result.totalCompanies).toBe(2);
    expect(result.topStocks[0].companyId).toBe('NSE:ALPHA');
    expect(result.topStocks[0].mcapCategory).toBe('Large Cap');
    expect(result.topStocks[1].companyId).toBe('NSE:BETA');
    expect(result.topStocks[1].mcapCategory).toBe('Small Cap');

    // Sector trends check
    expect(result.sectorTrends.length).toBe(2);
    expect(result.sectorTrends[0].sector).toBe('Information Technology');
    expect(result.sectorTrends[0].topGainers[0].companyId).toBe('NSE:ALPHA');

    // Industry trends check
    expect(result.industryTrends.length).toBe(2);
    expect(result.industryTrends[0].industry).toBe('IT Services');

    // Median score check (user rule: always use median score for sector/industry sorting)
    expect(result.sectorTrends[0].medianScore).toBeDefined();
    expect(result.sectorTrends[0].medianScore).toBeGreaterThanOrEqual(
      result.sectorTrends[1].medianScore
    );
    expect(result.summary.topSectorMedianScore).toBeDefined();
    expect(result.summary.topIndustryMedianScore).toBeDefined();
  });
});
