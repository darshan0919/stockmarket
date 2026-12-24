'use strict';

/**
 * Incremental, cached BSE Reg 31 XBRL (+ NSE fallback) Shareholding Pattern fetcher.
 * Replaces StockScans Holdings scans with 100% official exchange XBRL disclosures
 * and adds True Retail <= Rs 2L % (`retailPct`) alongside Broad Public %, DII %, FII %,
 * and Promoter 1Y delta.
 */

const { bse, nse } = require('@stock/api');
const { findByTicker, resolveCompanyIdentity } = require('./companyMaster');
const { parseXbrl } = require('./xbrl/parse');
const { parseShareholding } = require('./xbrl/filings');

const XBRL_SHP_CACHE_KEY = 'cache/mtf-risk-xbrl-shp.json';
const DAY_MS = 86400000;
const CONCURRENCY = 10;

const addDaysIso = (iso, delta) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + delta * DAY_MS).toISOString().slice(0, 10);

const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

/**
 * Run async worker over items with bounded concurrency.
 * @template T, R
 * @param {T[]} items
 * @param {(item: T) => Promise<R>} worker
 * @param {number} size
 * @returns {Promise<R[]>}
 */
async function pool(items, worker, size = CONCURRENCY) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length || 1) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await worker(items[k]);
      }
    })
  );
  return out;
}

/**
 * Build non-overlapping date windows `[from, to]` covering `[startIso, endIso]`.
 * BSE GetCorXbrlDetails_ng/w handles ~180-day windows reliably.
 * @param {string} startIso
 * @param {string} endIso
 * @param {number} [chunkDays]
 * @returns {Array<{from: string, to: string}>}
 */
function dateWindows(startIso, endIso, chunkDays = 175) {
  const wins = [];
  let cur = startIso;
  while (cur <= endIso) {
    const next = addDaysIso(cur, chunkDays);
    const to = next < endIso ? next : endIso;
    wins.push({ from: cur, to });
    if (to >= endIso) break;
    cur = addDaysIso(to, 1);
  }
  return wins;
}

/**
 * Pick latest, previous-quarter, and ~1-year-ago filing entries from descending-sorted list.
 * @param {Array<{url: string, xbrldate: string}>} entries
 * @returns {{latest: Object|null, prevQ: Object|null, yearAgo: Object|null}}
 */
function selectHorizonFilings(entries = []) {
  if (!entries.length) return { latest: null, prevQ: null, yearAgo: null };
  const sorted = [...entries].sort((a, b) =>
    String(b.xbrldate || '').localeCompare(String(a.xbrldate || ''))
  );
  const latest = sorted[0];
  const latestMs = Date.parse(latest.xbrldate);

  let prevQ = null;
  let yearAgo = null;
  let bestYearDiff = Infinity;

  for (let i = 1; i < sorted.length; i++) {
    const item = sorted[i];
    const ageDays = (latestMs - Date.parse(item.xbrldate)) / DAY_MS;
    if (!Number.isFinite(ageDays)) continue;
    if (!prevQ && ageDays >= 55 && ageDays <= 140) {
      prevQ = item;
    }
    if (ageDays >= 250 && ageDays <= 480) {
      const diff = Math.abs(ageDays - 365);
      if (diff < bestYearDiff) {
        bestYearDiff = diff;
        yearAgo = item;
      }
    }
  }
  return { latest, prevQ, yearAgo };
}

/**
 * Parse raw XBRL XML into a compact persisted shareholding record.
 * @param {string} xml
 * @returns {Object|null}
 */
function extractCompactShp(xml) {
  if (!xml || typeof xml !== 'string') return null;
  const parsed = parseShareholding(parseXbrl(xml));
  if (!parsed || !parsed.ok) return null;
  return {
    asOf: parsed.asOf || null,
    symbol: parsed.symbol || null,
    promoterPct: parsed.promoterPct,
    publicPct: parsed.publicPct,
    fpiPct: parsed.fpiPct,
    diiPct: parsed.diiPct,
    retailPct: parsed.retailPct,
    pledged: Boolean(parsed.flags?.promoterPledged),
  };
}

/**
 * Resolve BSE scrip code and sector/industry for a symbol using company-master.json.
 * @param {string} symbol
 * @returns {{bseCode: string|null, sector: string|null}}
 */
function resolveCompanyMeta(symbol) {
  const byTicker = findByTicker(symbol);
  if (byTicker) {
    const code = byTicker.bseTicker || byTicker.bseCode;
    return {
      bseCode: code ? String(code).trim() : null,
      sector: byTicker.sector || byTicker.industry || null,
    };
  }
  const id = resolveCompanyIdentity(symbol);
  const code = id?.bseTicker || id?.bseCode;
  return {
    bseCode: code ? String(code).trim() : null,
    sector: id?.sector || id?.industry || null,
  };
}

/**
 * Sync BSE Reg 31 XBRL index incrementally and download only uncached XML filings
 * for the active MTF universe. Zero StockScans calls.
 *
 * @param {Object} storage StorageService-compatible helper
 * @param {string[]} symbols Uppercase NSE/BSE symbols to enrich
 * @param {{force?: boolean, bseClient?: Object, nseClient?: Object, today?: string, log?: Function}} [opts]
 * @returns {Promise<{rows: Array<Object>, asOf: string, cacheHit: boolean, fetchedCount: number}>}
 */
async function loadXbrlShareholdingWithCache(storage, symbols = [], opts = {}) {
  const bseClient = opts.bseClient || bse;
  const nseClient = opts.nseClient || nse;
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const log = opts.log || ((m) => console.log(`[xbrl-shp] ${m}`));

  const cache = (!opts.force && storage.readJson(XBRL_SHP_CACHE_KEY)) || {
    lastIndexDate: null,
    indexByScrip: {},
    filingsByFile: {},
  };
  if (!cache.indexByScrip) cache.indexByScrip = {};
  if (!cache.filingsByFile) cache.filingsByFile = {};

  let dirty = false;
  let indexCacheHit = cache.lastIndexDate === today && !opts.force;

  if (!indexCacheHit) {
    const startDate = cache.lastIndexDate
      ? addDaysIso(cache.lastIndexDate, -4)
      : addDaysIso(today, -450);
    const windows = dateWindows(startDate, today);
    let totalIndexRows = 0;

    for (const w of windows) {
      const list = await bseClient.getXbrlFilings(23, w.from, w.to, '');
      for (const row of list || []) {
        const scrip = row.scripcode != null ? String(row.scripcode).trim() : '';
        const url = row.xbrlurl ? String(row.xbrlurl).trim() : '';
        const xbrldate = row.xbrldate ? String(row.xbrldate).trim() : '';
        if (!scrip || !url || !xbrldate) continue;
        totalIndexRows++;
        const arr = cache.indexByScrip[scrip] || (cache.indexByScrip[scrip] = []);
        if (!arr.some((x) => x.url === url)) {
          arr.push({ url, xbrldate });
        }
      }
    }

    for (const scrip of Object.keys(cache.indexByScrip)) {
      cache.indexByScrip[scrip] = cache.indexByScrip[scrip]
        .sort((a, b) => String(b.xbrldate).localeCompare(String(a.xbrldate)))
        .slice(0, 8);
    }
    cache.lastIndexDate = today;
    dirty = true;
    log(`Synced BSE Reg 31 index (${windows.length} window(s), ${totalIndexRows} rows)`);
  }

  const metaBySym = new Map();
  const neededUrls = new Set();
  const nseFallbackSyms = [];

  for (const rawSym of symbols) {
    const sym = String(rawSym || '')
      .trim()
      .toUpperCase();
    if (!sym || metaBySym.has(sym)) continue;
    const meta = resolveCompanyMeta(sym);
    const entries = meta.bseCode ? cache.indexByScrip[meta.bseCode] || [] : [];
    const horizons = selectHorizonFilings(entries);
    metaBySym.set(sym, { ...meta, horizons });

    if (horizons.latest) {
      if (!cache.filingsByFile[horizons.latest.url]) neededUrls.add(horizons.latest.url);
      if (horizons.yearAgo && !cache.filingsByFile[horizons.yearAgo.url]) {
        neededUrls.add(horizons.yearAgo.url);
      }
    } else {
      nseFallbackSyms.push(sym);
    }
  }

  let fetchedCount = 0;
  let processed = 0;
  const urlsToFetch = Array.from(neededUrls);
  if (urlsToFetch.length > 0) {
    log(`Fetching ${urlsToFetch.length} uncached BSE Reg 31 XBRL files...`);
    await pool(urlsToFetch, async (url) => {
      try {
        const xml = await bseClient.fetchXbrlFile(url);
        const rec = extractCompactShp(xml);
        if (rec) {
          cache.filingsByFile[url] = rec;
          fetchedCount++;
          dirty = true;
        } else {
          cache.filingsByFile[url] = { ok: false };
          dirty = true;
        }
      } catch {
        // non-fatal: leave uncached so next run retries
      } finally {
        processed++;
        if (processed % 150 === 0) {
          log(`Progress: ${processed}/${urlsToFetch.length} XBRL files`);
        }
      }
    });
  }

  // NSE fallback only for NSE-exclusive listings (no BSE scripcode / no BSE XBRL)
  const uncachedNseSyms = nseFallbackSyms.filter((sym) => {
    const entry = cache.filingsByFile[`nse-latest:${sym}`];
    if (!entry) return true;
    return entry.ok === false && entry.checkedDate && entry.checkedDate !== today;
  });
  if (uncachedNseSyms.length > 0 && uncachedNseSyms.length <= 40) {
    await pool(
      uncachedNseSyms,
      async (sym) => {
        try {
          const rows = await nseClient.getShareholdingFilings(sym, 'equities');
          const xbrlRows = (rows || []).filter((r) => r.xbrl);
          if (!xbrlRows.length) {
            cache.filingsByFile[`nse-latest:${sym}`] = { ok: false };
            dirty = true;
            return;
          }
          const latestXml = await nseClient.fetchArchiveXml(xbrlRows[0].xbrl);
          const rec = extractCompactShp(latestXml);
          if (rec) {
            cache.filingsByFile[`nse-latest:${sym}`] = rec;
            fetchedCount++;
            dirty = true;
          }
        } catch {
          cache.filingsByFile[`nse-latest:${sym}`] = { ok: false, checkedDate: today };
          dirty = true;
        }
      },
      3
    );
  }

  if (dirty) {
    await storage.saveJson(XBRL_SHP_CACHE_KEY, cache);
  }

  let maxAsOf = '';
  const rows = [];
  for (const [sym, info] of metaBySym.entries()) {
    const h = info.horizons;
    const latest =
      (h.latest && cache.filingsByFile[h.latest.url]) ||
      cache.filingsByFile[`nse-latest:${sym}`] ||
      null;
    if (!latest || latest.ok === false || latest.publicPct == null) continue;

    const yearAgo = h.yearAgo ? cache.filingsByFile[h.yearAgo.url] : null;
    const prevQ = h.prevQ ? cache.filingsByFile[h.prevQ.url] : null;

    if (latest.asOf && latest.asOf > maxAsOf) maxAsOf = latest.asOf;

    const changePromoter1Y =
      latest.promoterPct != null && yearAgo && yearAgo.promoterPct != null
        ? round2(latest.promoterPct - yearAgo.promoterPct)
        : null;
    const changeRetailQoQ =
      latest.publicPct != null && prevQ && prevQ.publicPct != null
        ? round2(latest.publicPct - prevQ.publicPct)
        : null;

    rows.push({
      symbol: sym,
      sector: info.sector,
      retailHolding: latest.publicPct,
      trueRetail: latest.retailPct,
      diiHolding: latest.diiPct,
      fiiHolding: latest.fpiPct,
      promoterHolding: latest.promoterPct,
      changePromoter1Y,
      changeRetailQoQ,
      pledgedPct: latest.pledged ? 1 : 0,
      asOf: latest.asOf || null,
    });
  }

  return {
    rows,
    asOf: maxAsOf || cache.lastIndexDate || today,
    cacheHit: indexCacheHit && fetchedCount === 0,
    fetchedCount,
  };
}

module.exports = {
  XBRL_SHP_CACHE_KEY,
  dateWindows,
  selectHorizonFilings,
  extractCompactShp,
  loadXbrlShareholdingWithCache,
};
