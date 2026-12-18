'use strict';
/**
 * fetchShareholdingData.js — Fetches all listed companies with Market Cap >= 300 Cr
 * from Stockscans 'Holdings' scan to gather:
 *   - Absolute holdings: Promoter, FII, DII, Retail
 *   - Relative QoQ changes: Promoter, FII, DII, Retail
 *   - 1Y / 2Y / 3Y changes
 *   - Metadata: Sector & Industry from companyMaster, Market Capitalization
 */

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const { resolveCompanyIdentity, findByTicker, findByScripCode } = require('../lib/companyMaster');
const {
  toNum,
  round,
  computeConsecutiveRetailDrops,
  estimateConsecutiveDropsFromChanges,
} = require('./scoreCalculator');

const MIN_MARKET_CAP_CR = 300;
const PAGE_SIZE = 50;
const SLEEP_MS = 5000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Builds the scan payload for Stockscans runScan endpoint.
 * @param {string} ratiosType - 'Holdings'
 * @param {number} offset
 * @returns {Object}
 */
function buildScanPayload(ratiosType = 'Holdings', offset = 0) {
  return {
    ratiosType,
    timePeriod: 'Latest',
    scan: {
      filters: [{ left: 'Market Capitalization', right: String(MIN_MARKET_CAP_CR), sign: '>=' }],
      index: [],
      industry: [],
      sector: [],
      tags: [],
      scanName: `All >= ${MIN_MARKET_CAP_CR} Cr (Holdings)`,
      scanDescription: '',
      watchlistIds: [],
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Market Capitalization',
    offset,
  };
}

/**
 * Fetches all pages for Holdings scan with safe sequential pacing and durable checkpointing.
 * @param {Object} client - StockscansClient
 * @param {(msg: string) => void} [log]
 * @param {string} [date]
 * @returns {Promise<{ headers: string[], rows: any[][] }>}
 */
async function fetchAllHoldingsPages(
  client,
  log = () => {},
  date = new Date().toISOString().slice(0, 10)
) {
  const cacheDir = db.cachePath('shareholding-triggers');
  fs.mkdirSync(cacheDir, { recursive: true });
  const checkpointFile = path.join(cacheDir, `checkpoint_pages_${date}.json`);

  let checkpoint = { headers: null, total: null, pages: {} };
  if (fs.existsSync(checkpointFile)) {
    try {
      checkpoint = JSON.parse(fs.readFileSync(checkpointFile, 'utf8'));
      if (!checkpoint.pages) checkpoint.pages = {};
    } catch (_) {
      checkpoint = { headers: null, total: null, pages: {} };
    }
  }

  let headers = checkpoint.headers;
  let total = checkpoint.total;

  if (!headers || !total || !checkpoint.pages['0']) {
    const initial = await client.runScan(buildScanPayload('Holdings', 0));
    if (!initial || !initial.table || initial.table.length < 2) {
      throw new Error('Invalid response for Holdings scan');
    }
    headers = initial.table[0];
    total = initial.total || initial.table.length - 1;
    checkpoint.headers = headers;
    checkpoint.total = total;
    checkpoint.pages['0'] = initial.table.slice(1);
    db.writeFileAtomic(checkpointFile, checkpoint);
    log(
      `[fetch] Holdings: total ${total} companies reported (offset 0 returned ${checkpoint.pages['0'].length})\n`
    );
  } else {
    log(
      `[fetch] Resuming from checkpoint: ${Object.keys(checkpoint.pages).length} pages already loaded of ${Math.ceil(total / PAGE_SIZE)}\n`
    );
  }

  for (let offset = PAGE_SIZE; offset < total; offset += PAGE_SIZE) {
    const key = String(offset);
    if (checkpoint.pages[key] && Array.isArray(checkpoint.pages[key])) {
      continue;
    }

    let success = false;
    for (let attempt = 1; attempt <= 4 && !success; attempt++) {
      await sleep(SLEEP_MS);
      try {
        const res = await client.runScan(buildScanPayload('Holdings', offset));
        if (res && res.table && res.table.length > 1) {
          checkpoint.pages[key] = res.table.slice(1);
          db.writeFileAtomic(checkpointFile, checkpoint);
          success = true;
          log(
            `[fetch] Holdings: page offset ${offset}/${total} loaded (${Object.keys(checkpoint.pages).length}/${Math.ceil(total / PAGE_SIZE)} pages)\n`
          );
        }
      } catch (err) {
        log(`[WARN] Holdings at offset ${offset} (attempt ${attempt}/4): ${err.message}\n`);
        if (attempt < 4) await sleep(5000 * attempt);
      }
    }
  }

  // Merge all rows in offset order
  const allRows = [];
  for (let offset = 0; offset < total; offset += PAGE_SIZE) {
    const p = checkpoint.pages[String(offset)];
    if (p && Array.isArray(p)) allRows.push(...p);
  }

  log(`[fetch] Holdings: collected ${allRows.length} total rows.\n`);
  return { headers, rows: allRows };
}

/**
 * Parses raw scan rows and enriches with companyMaster identities into clean company records.
 *
 * @param {Object} opts
 * @param {Object} opts.client - StockscansClient
 * @param {string} [opts.date] - YYYY-MM-DD
 * @param {boolean} [opts.force] - Skip cache if true
 * @param {(msg: string) => void} [opts.log]
 * @returns {Promise<Object[]>}
 */
async function fetchShareholdingUniverse({
  client,
  date = new Date().toISOString().slice(0, 10),
  force = false,
  log = (m) => process.stderr.write(m),
} = {}) {
  const cacheDir = db.cachePath('shareholding-triggers');
  const cacheFile = path.join(cacheDir, `raw_universe_${date}.json`);

  if (!force && fs.existsSync(cacheFile)) {
    try {
      let cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (typeof cached === 'string') cached = JSON.parse(cached);
      if (Array.isArray(cached) && cached.length > 0) {
        log(`[fetch] Loaded ${cached.length} companies from cache: ${cacheFile}\n`);
        return cached;
      }
    } catch (_) {
      // Ignore cache read/parse error and proceed with fetch
    }
  }

  log(
    `[fetch] Fetching fresh shareholding universe from Stockscans (Market Cap >= ${MIN_MARKET_CAP_CR} Cr)...\n`
  );

  const holdingsData = await fetchAllHoldingsPages(client, log, date);
  const holdingsHeaderIdx = Object.fromEntries(holdingsData.headers.map((h, i) => [h, i]));

  const companies = [];
  const seenIds = new Set();

  for (const row of holdingsData.rows) {
    const companyId = row[0];
    if (!companyId || seenIds.has(companyId)) continue;
    seenIds.add(companyId);

    const name = row[holdingsHeaderIdx['Name'] || 1] || '';
    const mcap = toNum(row[holdingsHeaderIdx['Market Capitalization'] || 2]);

    const diiHold = toNum(row[holdingsHeaderIdx['DII Holdings']]);
    const fiiHold = toNum(row[holdingsHeaderIdx['FII Holdings']]);
    const retHold = toNum(row[holdingsHeaderIdx['Retail Holdings']]);
    const promHold = toNum(row[holdingsHeaderIdx['Promoter Holdings']]);

    const chgDiiQoQ = toNum(row[holdingsHeaderIdx['Change In DII Holdings Latest Quarter']]);
    const chgFiiQoQ = toNum(row[holdingsHeaderIdx['Change In FII Holdings Latest Quarter']]);
    const chgRetQoQ = toNum(row[holdingsHeaderIdx['Change In Retail Holdings Latest Quarter']]);
    const chgPromQoQ = toNum(row[holdingsHeaderIdx['Change In Promoter Holdings Latest Quarter']]);

    const chgDii1Y = toNum(row[holdingsHeaderIdx['Change In DII Holdings 1 Year']]);
    const chgFii1Y = toNum(row[holdingsHeaderIdx['Change In FII Holdings 1 Year']]);
    const chgRet1Y = toNum(row[holdingsHeaderIdx['Change In Retail Holdings 1 Year']]);
    const chgProm1Y = toNum(row[holdingsHeaderIdx['Change In Promoter Holdings 1 Year']]);

    const chgRet2Y = toNum(row[holdingsHeaderIdx['Change In Retail Holdings 2 Years']]);
    const chgRet3Y = toNum(row[holdingsHeaderIdx['Change In Retail Holdings 3 Years']]);

    // Resolve canonical identity and sector/industry from companyMaster
    const identity = resolveCompanyIdentity({ symbol: companyId, companyName: name });
    const ticker = (identity && identity.nseTicker) || companyId.replace(/^(NSE|BSE):/i, '');
    const masterRec =
      findByTicker(ticker) ||
      (identity && identity.bseTicker && findByScripCode(identity.bseTicker));
    const finalSector = (masterRec && masterRec.sector) || (identity && identity.sector) || 'Other';
    const finalIndustry =
      (masterRec && masterRec.industry) || (identity && identity.industry) || finalSector;

    const initialDrops = estimateConsecutiveDropsFromChanges(chgRetQoQ, chgRet1Y, chgRet2Y);

    companies.push({
      companyId,
      symbol: companyId.replace(/^(NSE|BSE):/i, ''),
      exchange: companyId.startsWith('BSE:') ? 'BSE' : 'NSE',
      companyName: (identity && identity.companyName) || name,
      marketCapCr: round(mcap, 2),
      sector: finalSector,
      industry: finalIndustry,
      peRatio: null,
      returns1W: 0,
      returns1D: 0,
      pledgedPct: 0,
      promoterHolding: round(promHold, 2),
      fiiHolding: round(fiiHold, 2),
      diiHolding: round(diiHold, 2),
      retailHolding: round(retHold, 2),
      changePromoterQoQ: round(chgPromQoQ, 2),
      changeFiiQoQ: round(chgFiiQoQ, 2),
      changeDiiQoQ: round(chgDiiQoQ, 2),
      changeRetailQoQ: round(chgRetQoQ, 2),
      changePromoter1Y: round(chgProm1Y, 2),
      changeFii1Y: round(chgFii1Y, 2),
      changeDii1Y: round(chgDii1Y, 2),
      changeRetail1Y: round(chgRet1Y, 2),
      changeRetail2Y: round(chgRet2Y, 2),
      changeRetail3Y: round(chgRet3Y, 2),
      consecutiveRetailDrops: initialDrops,
    });
  }

  // Enrich candidate companies with exact quarterly shareholding history from Stockscans
  if (client && typeof client.shareholding === 'function') {
    try {
      await enrichWithQuarterlyHistory(client, companies, log);
    } catch (enrichErr) {
      log(`[WARN] Quarterly history enrichment error: ${enrichErr.message}\n`);
    }
  }

  // Persist to cache via db.writeFileAtomic
  fs.mkdirSync(cacheDir, { recursive: true });
  db.writeFileAtomic(cacheFile, companies);
  db.trackTouched(cacheFile);
  log(`[fetch] Saved ${companies.length} records to cache: ${cacheFile}\n`);

  return companies;
}

/**
 * Enriches candidate companies with exact quarterly shareholding history from Stockscans.
 * Fetches quarterly Public series to compute consecutiveRetailDrops accurately.
 * Caches quarterly records locally to ensure high performance on repeated runs.
 *
 * @param {Object} client - StockscansClient
 * @param {Object[]} companies - Company objects
 * @param {(msg: string) => void} [log]
 * @returns {Promise<Object[]>}
 */
async function enrichWithQuarterlyHistory(client, companies, log = () => {}) {
  const cacheDir = db.cachePath('shareholding-triggers');
  const cacheFile = path.join(cacheDir, 'quarterly_history_cache.json');
  let cache = {};
  if (fs.existsSync(cacheFile)) {
    try {
      cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch (_) {
      // Ignore cache read error, proceed with empty cache
    }
  }

  // Prioritize top 35 accumulation candidates (strongest retail QoQ decline) missing from cache
  const candidates = [...companies]
    .filter((c) => (c.changeRetailQoQ || 0) < 0)
    .sort((a, b) => (a.changeRetailQoQ || 0) - (b.changeRetailQoQ || 0))
    .slice(0, 35);

  const missing = candidates.filter((c) => !cache[c.companyId]);
  log(
    `[enrich] Quarterly history: checking top ${candidates.length} candidates (${missing.length} missing from cache)\n`
  );

  if (missing.length > 0) {
    for (const c of missing) {
      try {
        const res = await client.shareholding(c.companyId);
        if (res && Array.isArray(res.aggregate)) {
          const pubRow = res.aggregate.find((r) => Array.isArray(r) && r[0] === 'Public');
          const datesRow = res.aggregate.find((r) => Array.isArray(r) && r[0] === 'Date');
          if (pubRow && pubRow.length > 2) {
            const series = pubRow.slice(1).map(Number);
            const dates = datesRow ? datesRow.slice(1) : [];
            const drops = computeConsecutiveRetailDrops(series);
            cache[c.companyId] = {
              dates,
              publicSeries: series,
              consecutiveRetailDrops: drops,
              updatedAt: new Date().toISOString(),
            };
          }
        }
      } catch (_) {
        // Ignore individual fetch errors
      }
      await sleep(150);
    }

    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      db.writeFileAtomic(cacheFile, cache);
    } catch (_) {
      // Ignore cache persistence error in read-only / test environments
    }
  }

  // Apply to companies
  for (const c of companies) {
    const cached = cache[c.companyId];
    if (cached && cached.consecutiveRetailDrops !== undefined) {
      c.consecutiveRetailDrops = cached.consecutiveRetailDrops;
      c.retailSeries = cached.publicSeries;
    }
  }

  return companies;
}

module.exports = {
  MIN_MARKET_CAP_CR,
  buildScanPayload,
  fetchAllHoldingsPages,
  fetchShareholdingUniverse,
};
