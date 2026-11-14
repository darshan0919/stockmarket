'use strict';
/**
 * seedUniverse.js — Generates a realistic baseline dataset from companyMaster.json
 * for development, testing, and offline verification of the Triggers Dashboard.
 */

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const { loadCompanyMaster } = require('../lib/companyMaster');
const { round } = require('./scoreCalculator');

function generateSeedUniverse(date = new Date().toISOString().slice(0, 10)) {
  const cm = loadCompanyMaster();
  const allCompanies = (cm && cm.companies) || [];

  // Filter for valid companies with sector
  const companiesWithSector = allCompanies.filter((c) => c.sector && c.companyId);

  const seed = [];

  // Deterministic pseudo-random based on string hash
  function hash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  for (let i = 0; i < companiesWithSector.length; i++) {
    const c = companiesWithSector[i];
    const h = hash(c.companyId);

    // Mcap between 300 Cr and 1,500,000 Cr
    const mcapCr = round(300 + (h % 50000) * (1 + (h % 30) / 10), 2);
    if (mcapCr < 300) continue;

    // Holdings percentages
    const promHold = round(40 + (h % 35), 2);
    const fiiHold = round(5 + ((h >> 2) % 25), 2);
    const diiHold = round(5 + ((h >> 4) % 20), 2);
    const retHold = round(Math.max(5, 100 - promHold - fiiHold - diiHold), 2);

    // Quarterly changes (smart money accumulation on top deciles)
    const deltaSeed = (h % 100) - 45; // -45 to +55
    const isAccumulating = deltaSeed > 10;

    let promChg = 0;
    let fiiChg = 0;
    let diiChg = 0;
    let retChg = 0;

    if (isAccumulating) {
      promChg = round(((h % 20) / 10) * (h % 2 === 0 ? 1 : 0), 2);
      fiiChg = round(((h >> 1) % 35) / 10, 2);
      diiChg = round(((h >> 3) % 25) / 10, 2);
      retChg = round(-(promChg + fiiChg + diiChg), 2);
    } else {
      fiiChg = round(-(((h >> 1) % 25) / 10), 2);
      diiChg = round(-(((h >> 3) % 15) / 10), 2);
      retChg = round(-(fiiChg + diiChg), 2);
    }

    const ret1w = round(((h % 200) - 90) / 10, 2); // -9.0% to +11.0%
    const consecutiveDrops = retChg < 0 ? (h % 4) + 1 : 0;

    seed.push({
      companyId: c.companyId,
      symbol: c.companyId.replace(/^(NSE|BSE):/i, ''),
      exchange: c.companyId.startsWith('BSE:') ? 'BSE' : 'NSE',
      companyName: c.cleanName || c.companyName || c.companyId,
      marketCapCr: mcapCr,
      sector: c.sector || 'Other',
      industry: c.industry || c.sector || 'Other',
      peRatio: round(12 + (h % 45), 1),
      returns1W: ret1w,
      returns1D: round(((h % 60) - 25) / 10, 2),
      pledgedPct: h % 5 === 0 ? round(h % 15, 1) : 0,
      promoterHolding: promHold,
      fiiHolding: fiiHold,
      diiHolding: diiHold,
      retailHolding: retHold,
      changePromoterQoQ: promChg,
      changeFiiQoQ: fiiChg,
      changeDiiQoQ: diiChg,
      changeRetailQoQ: retChg,
      changePromoter1Y: round(promChg * 1.5, 2),
      changeFii1Y: round(fiiChg * 1.8, 2),
      changeDii1Y: round(diiChg * 1.5, 2),
      changeRetail1Y: round(retChg * 1.6, 2),
      consecutiveRetailDrops: consecutiveDrops,
    });
  }

  // Sort by marketCapCr desc
  seed.sort((a, b) => b.marketCapCr - a.marketCapCr);

  const cacheDir = db.cachePath('shareholding-triggers');
  const cacheFile = path.join(cacheDir, `raw_universe_${date}.json`);
  fs.mkdirSync(cacheDir, { recursive: true });
  db.writeFileAtomic(cacheFile, seed);
  db.trackTouched(cacheFile);

  console.log(`[seed] Generated ${seed.length} company seed records to ${cacheFile}`);
  return seed;
}

module.exports = {
  generateSeedUniverse,
};

if (require.main === module) {
  generateSeedUniverse();
}
