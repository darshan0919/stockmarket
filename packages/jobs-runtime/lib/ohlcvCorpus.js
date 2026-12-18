'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { StorageService } = require('@stock/cloud-utils');
const { mapWithConcurrency, withRetry } = require('@stock/api/utils/concurrency');
const { sanitizeCompanyId } = require('@stock/api/utils/companyId');
const { parseNseBhavcopyCsv, parseBseBhavcopyCsv } = require('@stock/api/backtest');
const { loadCompanyMaster } = require('./companyMaster');

const CORPUS_REL_DIR = 'ohlcv-corpus';
const UNIVERSE_REL_PATH = `${CORPUS_REL_DIR}/universe.json`;
const INDEX_REL_PATH = `${CORPUS_REL_DIR}/index.json`;
const PAGE_SIZE = 50;

function corpusDir() {
  return path.join(StorageService.resolveDataRoot(), CORPUS_REL_DIR);
}

function shardForTicker(ticker) {
  const hex = crypto.createHash('md5').update(String(ticker)).digest('hex')[0].toLowerCase();
  return `shard_${hex}.jsonl`;
}

/**
 * Generate weekday ISO dates (`YYYY-MM-DD`) in descending chronological order
 * between `fromDate` and `toDate` inclusive, grouped by year descending.
 *
 * @param {string} fromDate
 * @param {string} toDate
 * @returns {Array<{ year: number, dates: string[] }>}
 */
function buildWeekdaysByYearDesc(fromDate, toDate) {
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  const byYear = new Map();

  for (let d = new Date(end); d >= start; d.setUTCDate(d.getUTCDate() - 1)) {
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = d.toISOString().slice(0, 10);
    const yr = d.getUTCFullYear();
    if (!byYear.has(yr)) byYear.set(yr, []);
    byYear.get(yr).push(iso);
  }

  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, dates]) => ({ year, dates }));
}

/**
 * Download ALL historical daily Bhavcopy archives directly from NSE (1994–present)
 * and BSE (2006–present) with minimal HTTP requests (1 archive per trading day covers
 * the entire market, avoiding per-ticker API rate limits) and assemble them into 16
 * sharded JSONL series under `data/ohlcv-corpus/`.
 *
 * Processes newest-to-oldest by year so latest ISIN → NSE ticker mappings stitch
 * historical symbol renames automatically and BSE dual-listed scrips deduplicate cleanly
 * against NSE without double-counting.
 *
 * @param {Object} opts
 * @param {import('@stock/api').NseClient} opts.nseClient
 * @param {import('@stock/api').BseClient} opts.bseClient
 * @param {string} [opts.exchange='ALL'] - 'ALL' | 'NSE' | 'BSE'
 * @param {string} [opts.nseFromDate='1994-11-01']
 * @param {string} [opts.bseFromDate='2006-01-01']
 * @param {string} [opts.toDate] - YYYY-MM-DD (defaults to today UTC)
 * @param {number} [opts.concurrency=25]
 * @param {Function} [opts.onProgress]
 * @returns {Promise<Object>}
 */
async function syncBhavcopyCorpus({
  nseClient,
  bseClient,
  exchange = 'ALL',
  nseFromDate = '1994-11-01',
  bseFromDate = '2006-01-01',
  toDate = new Date().toISOString().slice(0, 10),
  concurrency = 25,
  onProgress,
} = {}) {
  const startMs = Date.now();
  const exFilter = String(exchange || 'ALL').toUpperCase();
  const dir = corpusDir();
  fs.mkdirSync(dir, { recursive: true });

  // Seed ISIN / BSE scrip -> canonical NSE/BSE ID & market cap lookup
  const master = loadCompanyMaster();
  const isinToNse = new Map();
  const scripToInfo = new Map();
  const mcapMap = new Map();

  for (const c of master.companies || []) {
    if (c.bseTicker) {
      scripToInfo.set(String(c.bseTicker), {
        nseTicker: c.nseTicker ? c.nseTicker.toUpperCase() : null,
        bseSymbol: c.bseSymbol ? c.bseSymbol.toUpperCase() : null,
        name: c.cleanName || c.companyName || null,
      });
    }
  }

  const ipoUni = StorageService.readJson('cache/ipo-supply-universe.json');
  if (ipoUni && Array.isArray(ipoUni.rows)) {
    for (const row of ipoUni.rows) {
      if (!Array.isArray(row) || !row[0]) continue;
      const id = sanitizeCompanyId(String(row[0]));
      const mcap = Number(row[1]?.mcap);
      if (id && Number.isFinite(mcap) && mcap > 0) mcapMap.set(id, mcap);
    }
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bhavcopy-corpus-'));
  const rawBuffers = Array.from({ length: 16 }, () => []);
  const tickerMeta = new Map(); // ticker -> { exchange, name, mcapCr }

  const flushTempShards = () => {
    for (let s = 0; s < 16; s++) {
      if (rawBuffers[s].length === 0) continue;
      const p = path.join(tmpRoot, `raw_${s}.tsv`);
      fs.appendFileSync(p, rawBuffers[s].join(''), 'utf8');
      rawBuffers[s] = [];
    }
  };

  const hexSlot = (ticker) =>
    parseInt(crypto.createHash('md5').update(String(ticker)).digest('hex')[0], 16);

  const pushRow = (ticker, ex, name, bar) => {
    if (!tickerMeta.has(ticker)) {
      tickerMeta.set(ticker, {
        ticker,
        exchange: ex,
        name: name || null,
        mcapCr: mcapMap.get(ticker) ?? null,
      });
    }
    const slot = hexSlot(ticker);
    rawBuffers[slot].push(
      `${ticker}\t${bar.date}\t${bar.open}\t${bar.high}\t${bar.low}\t${bar.close}\t${bar.volume}\n`
    );
  };

  let nseTradingDays = 0;
  let bseTradingDays = 0;
  let nseRowsTotal = 0;
  let bseRowsTotal = 0;
  let nseErrors = 0;
  let bseErrors = 0;
  const nseTickersSeen = new Set();

  try {
    // Phase 1A: NSE Bhavcopies (newest year -> oldest year)
    if (exFilter === 'ALL' || exFilter === 'NSE') {
      const nseYears = buildWeekdaysByYearDesc(nseFromDate, toDate);
      for (const { year, dates } of nseYears) {
        const yrStart = Date.now();
        let yrDays = 0;
        let yrRows = 0;
        const results = await mapWithConcurrency(dates, concurrency, (dt) =>
          withRetry(() => nseClient.getEquityBhavcopy(dt), { retries: 3, baseDelayMs: 500 })
        );
        for (const res of results) {
          if (!res.ok) {
            nseErrors++;
            continue;
          }
          if (!res.value) continue;
          yrDays++;
          nseTradingDays++;
          const rows = parseNseBhavcopyCsv(res.value.csvText, res.value.date, res.value.format);
          for (const row of rows) {
            let sym = row.symbol;
            if (row.isin) {
              if (isinToNse.has(row.isin)) {
                sym = isinToNse.get(row.isin);
              } else {
                isinToNse.set(row.isin, sym);
              }
            }
            const ticker = sanitizeCompanyId(`NSE:${sym}`);
            nseTickersSeen.add(ticker);
            pushRow(ticker, 'NSE', null, row);
            yrRows++;
            nseRowsTotal++;
          }
        }
        flushTempShards();
        if (onProgress) {
          onProgress({
            exchange: 'NSE',
            year,
            days: yrDays,
            rows: yrRows,
            elapsedMs: Date.now() - yrStart,
          });
        }
      }
    }

    // Phase 1B: BSE Bhavcopies (newest year -> oldest year)
    if (exFilter === 'ALL' || exFilter === 'BSE') {
      const bseYears = buildWeekdaysByYearDesc(bseFromDate, toDate);
      for (const { year, dates } of bseYears) {
        const yrStart = Date.now();
        let yrDays = 0;
        let yrRows = 0;
        const results = await mapWithConcurrency(dates, concurrency, (dt) =>
          withRetry(() => bseClient.getEquityBhavcopy(dt), { retries: 3, baseDelayMs: 500 })
        );
        for (const res of results) {
          if (!res.ok) {
            bseErrors++;
            continue;
          }
          if (!res.value) continue;
          yrDays++;
          bseTradingDays++;
          const rows = parseBseBhavcopyCsv(res.value.csvText, res.value.date, res.value.format);
          for (const row of rows) {
            if (row.symbol && !scripToInfo.has(row.scripCode)) {
              scripToInfo.set(row.scripCode, {
                nseTicker: null,
                bseSymbol: row.symbol,
                name: row.name || null,
              });
            }
            // Deduplicate dual-listed stocks against NSE when running exchange=ALL
            const nseFromIsin = row.isin ? isinToNse.get(row.isin) : null;
            const masterInfo = scripToInfo.get(row.scripCode);
            const nseFromMaster = masterInfo?.nseTicker || null;
            const matchedNse = nseFromIsin || nseFromMaster;

            if (exFilter === 'ALL' && matchedNse && nseTickersSeen.has(`NSE:${matchedNse}`)) {
              continue;
            }
            if (exFilter === 'ALL' && matchedNse && !nseFromIsin && masterInfo?.nseTicker) {
              // Historical BSE-listed or pre-NSE date for an NSE company; skip to keep BSE cohort cleanly BSE-only
              continue;
            }

            const bseSym = row.symbol || masterInfo?.bseSymbol || row.scripCode;
            const ticker = `BSE:${bseSym}`;
            pushRow(ticker, 'BSE', row.name || masterInfo?.name || null, row);
            yrRows++;
            bseRowsTotal++;
          }
        }
        flushTempShards();
        if (onProgress) {
          onProgress({
            exchange: 'BSE',
            year,
            days: yrDays,
            rows: yrRows,
            elapsedMs: Date.now() - yrStart,
          });
        }
      }
    }

    // Phase 2: Consolidate each of the 16 temp TSV shards -> sorted JSONL shards
    const indexTickers = {};
    for (let s = 0; s < 16; s++) {
      const hex = s.toString(16);
      const rawFile = path.join(tmpRoot, `raw_${s}.tsv`);
      const outShardName = `shard_${hex}.jsonl`;
      const outShardPath = path.join(dir, outShardName);
      const tmpOut = `${outShardPath}.tmp.${process.pid}`;

      const byTicker = new Map();
      if (fs.existsSync(rawFile)) {
        const rl = readline.createInterface({
          input: fs.createReadStream(rawFile, { encoding: 'utf8' }),
          crlfDelay: Infinity,
        });
        for await (const line of rl) {
          if (!line) continue;
          const parts = line.split('\t');
          if (parts.length < 7) continue;
          const tk = parts[0];
          const dt = parts[1];
          const bar = [
            dt,
            Number(parts[2]),
            Number(parts[3]),
            Number(parts[4]),
            Number(parts[5]),
            Number(parts[6]),
          ];
          let mapDates = byTicker.get(tk);
          if (!mapDates) {
            mapDates = new Map();
            byTicker.set(tk, mapDates);
          }
          mapDates.set(dt, bar);
        }
      }

      const ws = fs.createWriteStream(tmpOut, { encoding: 'utf8' });
      for (const [tk, dateMap] of byTicker.entries()) {
        const prices = [...dateMap.values()].sort((a, b) =>
          a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
        );
        const meta = tickerMeta.get(tk) || {
          exchange: tk.startsWith('BSE:') ? 'BSE' : 'NSE',
          mcapCr: null,
        };
        ws.write(
          JSON.stringify({
            ticker: tk,
            exchange: meta.exchange,
            mcapCr: meta.mcapCr,
            fetchedAt: new Date().toISOString(),
            prices,
          }) + '\n'
        );
        indexTickers[tk] = {
          shard: outShardName,
          bars: prices.length,
          earliest: prices[0]?.[0] || null,
          latest: prices[prices.length - 1]?.[0] || null,
        };
      }
      await new Promise((resolve, reject) => {
        ws.on('finish', resolve);
        ws.on('error', reject);
        ws.end();
      });
      fs.renameSync(tmpOut, outShardPath);
    }

    const tickers = [...tickerMeta.values()].sort((a, b) => (b.mcapCr || 0) - (a.mcapCr || 0));
    const nseCount = tickers.filter((t) => t.exchange === 'NSE').length;
    const bseCount = tickers.filter((t) => t.exchange === 'BSE').length;

    await StorageService.saveJson(UNIVERSE_REL_PATH, {
      updatedAt: new Date().toISOString(),
      source: 'nse-bse-bhavcopy-archives',
      count: tickers.length,
      nseCount,
      bseCount,
      tickers,
    });
    await StorageService.saveJson(INDEX_REL_PATH, {
      updatedAt: new Date().toISOString(),
      tickers: indexTickers,
    });

    return {
      source: 'nse-bse-bhavcopy-archives',
      nseFromDate,
      bseFromDate,
      toDate,
      nseTradingDays,
      bseTradingDays,
      nseRowsTotal,
      bseRowsTotal,
      nseErrors,
      bseErrors,
      tickersTotal: tickers.length,
      nseTickers: nseCount,
      bseTickers: bseCount,
      elapsedSec: Math.round((Date.now() - startMs) / 1000),
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

/**
 * Discover the full NSE + BSE equity universe from local `companies.json` +
 * `ipo-supply-universe.json` (or online Stockscans `runScan` if `online: true`).
 * Kept for Stockscans fallback mode and unit-test compatibility.
 */
async function discoverUniverse({
  stockscansClient,
  dbModule,
  online = false,
  concurrency = 2,
  delayMs = 450,
} = {}) {
  const byId = new Map();
  const mcapMap = new Map();
  const ipoUni = StorageService.readJson('cache/ipo-supply-universe.json');
  if (ipoUni && Array.isArray(ipoUni.rows)) {
    for (const row of ipoUni.rows) {
      if (!Array.isArray(row) || !row[0]) continue;
      const id = sanitizeCompanyId(String(row[0]));
      const info = row[1] || {};
      const mcap = Number(info.mcap);
      if (id && Number.isFinite(mcap) && mcap > 0) {
        mcapMap.set(id, { mcapCr: mcap, name: info.name || null });
      }
    }
  }

  if (online && stockscansClient) {
    const buildPayload = (offset) => ({
      ratiosType: 'Ratios',
      timePeriod: 'Latest',
      watchlistIds: [],
      order: 'desc',
      orderBy: 'Market Capitalization',
      offset,
      scan: {
        scanId: 'backtest-universe',
        scanName: 'backtest-universe',
        scanDescription: '',
        industry: [],
        index: [],
        tags: [],
        watchlistIds: [],
        filters: [],
        alertFrequency: null,
      },
    });
    const first = await withRetry(() =>
      stockscansClient.runScan(buildPayload(0), 'backtest-universe')
    );
    const total = Number(first?.total || 0);
    const offsets = [];
    for (let off = PAGE_SIZE; off < total; off += PAGE_SIZE) offsets.push(off);
    const restPages = await mapWithConcurrency(offsets, concurrency, async (off) => {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      return withRetry(() => stockscansClient.runScan(buildPayload(off), 'backtest-universe'));
    });
    const ingestRows = (rows) => {
      for (const r of rows || []) {
        if (!r?.[0]) continue;
        const id = sanitizeCompanyId(String(r[0]));
        if ((!id.startsWith('NSE:') && !id.startsWith('BSE:')) || byId.has(id)) continue;
        const mcap = Number(r[2]);
        byId.set(id, {
          ticker: id,
          exchange: id.startsWith('BSE:') ? 'BSE' : 'NSE',
          name: r[1] || null,
          mcapCr: Number.isFinite(mcap) && mcap > 0 ? mcap : (mcapMap.get(id)?.mcapCr ?? null),
          source: 'stockscans-scan',
        });
      }
    };
    ingestRows(first?.table?.slice(1));
    for (const p of restPages) if (p.ok) ingestRows(p.value?.table?.slice(1));
  }

  if (dbModule && typeof dbModule.find === 'function') {
    for (const c of dbModule.find('companies', {})) {
      const id = sanitizeCompanyId(String(c.id || ''));
      if (!id || byId.has(id)) continue;
      if (id.startsWith('NSE:') || (id.startsWith('BSE:') && !/^BSE:\d+$/.test(id))) {
        const extra = mcapMap.get(id);
        byId.set(id, {
          ticker: id,
          exchange: id.startsWith('BSE:') ? 'BSE' : 'NSE',
          name: c.name || extra?.name || null,
          mcapCr: extra?.mcapCr ?? null,
          source: 'companies-db',
        });
      }
    }
  }

  const tickers = [...byId.values()].sort((a, b) => (b.mcapCr || 0) - (a.mcapCr || 0));
  const universe = {
    updatedAt: new Date().toISOString(),
    count: tickers.length,
    nseCount: tickers.filter((t) => t.exchange === 'NSE').length,
    bseCount: tickers.filter((t) => t.exchange === 'BSE').length,
    tickers,
  };
  await StorageService.saveJson(UNIVERSE_REL_PATH, universe);
  return universe;
}

/**
 * Fetch the full historical 1D OHLCV series for a single ticker via `StockscansClient.ohlcv`.
 */
async function fetchFullHistory(stockscansClient, ticker, { maxPages = 20 } = {}) {
  const pages = [];
  let before;
  for (let p = 0; p < maxPages; p++) {
    const res = await withRetry(() => stockscansClient.ohlcv(ticker, { tf: '1D', before }), {
      retries: 4,
      baseDelayMs: 800,
    });
    const prices = Array.isArray(res?.prices) ? res.prices : [];
    if (prices.length === 0) break;
    pages.push(prices);
    if (!res.hasMore) break;
    const earliest = prices[0]?.[0];
    if (!earliest || earliest === before) break;
    before = earliest;
  }
  if (pages.length === 0) return [];
  const byDate = new Map();
  for (let i = pages.length - 1; i >= 0; i--) {
    for (const row of pages[i]) {
      const dt = String(row[0] || '').slice(0, 10);
      if (dt) byDate.set(dt, [dt, row[1], row[2], row[3], row[4], row[5]]);
    }
  }
  return [...byDate.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

async function loadOrRecoverIndex() {
  const existing = StorageService.readJson(INDEX_REL_PATH);
  if (existing && existing.tickers && typeof existing.tickers === 'object') {
    return existing;
  }
  const dir = corpusDir();
  const tickers = {};
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter((f) => /^shard_[0-9a-f]\.jsonl$/.test(f));
    for (const f of files) {
      const rl = readline.createInterface({
        input: fs.createReadStream(path.join(dir, f), { encoding: 'utf8' }),
        crlfDelay: Infinity,
      });
      for await (const line of rl) {
        if (!line.trim()) continue;
        try {
          const rec = JSON.parse(line);
          if (rec && rec.ticker && Array.isArray(rec.prices)) {
            tickers[rec.ticker] = {
              shard: f,
              bars: rec.prices.length,
              earliest: rec.prices[0]?.[0] || null,
              latest: rec.prices[rec.prices.length - 1]?.[0] || null,
            };
          }
        } catch (_) {
          /* ignore */
        }
      }
    }
  }
  const index = { updatedAt: new Date().toISOString(), tickers };
  await StorageService.saveJson(INDEX_REL_PATH, index);
  return index;
}

/**
 * Stream the cached OHLCV corpus shard-by-shard without loading all series into RAM at once.
 */
async function streamOhlcvCorpus({ exchange = 'ALL', limit = Infinity, onTicker } = {}) {
  if (typeof onTicker !== 'function') {
    throw new Error('streamOhlcvCorpus: onTicker callback is required');
  }
  const dir = corpusDir();
  if (!fs.existsSync(dir)) {
    throw new Error(`OHLCV corpus directory not found: ${dir}. Run fetch first.`);
  }

  const universe = StorageService.readJson(UNIVERSE_REL_PATH);
  const metaMap = new Map();
  if (universe && Array.isArray(universe.tickers)) {
    for (const t of universe.tickers) metaMap.set(t.ticker, t);
  }

  const exFilter = String(exchange || 'ALL').toUpperCase();
  const shards = fs
    .readdirSync(dir)
    .filter((f) => /^shard_[0-9a-f]\.jsonl$/.test(f))
    .sort();

  let streamedCount = 0;

  for (const shardFile of shards) {
    if (streamedCount >= limit) break;
    const latestInShard = new Map();
    const rl = readline.createInterface({
      input: fs.createReadStream(path.join(dir, shardFile), { encoding: 'utf8' }),
      crlfDelay: Infinity,
    });
    for await (const line of rl) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line);
        if (!rec || !rec.ticker) continue;
        latestInShard.set(rec.ticker, rec);
      } catch (_) {
        /* ignore */
      }
    }

    for (const rec of latestInShard.values()) {
      if (streamedCount >= limit) break;
      const meta = metaMap.get(rec.ticker);
      const ex = rec.exchange || meta?.exchange || (rec.ticker.startsWith('BSE:') ? 'BSE' : 'NSE');
      if ((exFilter === 'NSE' || exFilter === 'BSE') && ex !== exFilter) continue;
      const mcapCr = meta?.mcapCr ?? rec.mcapCr ?? null;
      onTicker({
        ticker: rec.ticker,
        exchange: ex,
        mcapCr,
        rawCandles: rec.prices || [],
      });
      streamedCount++;
    }
  }

  return { streamedCount };
}

/**
 * Backfill pre-2022 (`2006-01-01` to `2021-12-31`) dense daily history onto dual-listed
 * `NSE:*` stocks in `data/ohlcv-corpus/` using BSE Bhavcopy archives (which have zero rate limits).
 * Tags backfilled bars with source `'b'` and NSE `2022–2026` bars with `'n'` so
 * `sanitizeToCleanSegments` keeps BSE and NSE volume regimes cleanly segmented.
 *
 * @param {Object} opts
 * @param {import('@stock/api').BseClient} opts.bseClient
 * @param {string} [opts.fromDate='2006-01-01']
 * @param {string} [opts.toDate='2021-12-31']
 * @param {number} [opts.concurrency=25]
 * @param {Function} [opts.onProgress]
 * @returns {Promise<Object>}
 */
async function backfillDualListedFromBse({
  bseClient,
  fromDate = '2006-01-01',
  toDate = '2021-12-31',
  concurrency = 25,
  onProgress,
} = {}) {
  const startMs = Date.now();
  const dir = corpusDir();
  const index = await loadOrRecoverIndex();
  const existingNseSet = new Set(
    Object.keys(index.tickers || {}).filter((k) => k.startsWith('NSE:'))
  );

  // Build scripCode -> NSE:<SYM> from company-master + 4 BSE UDiFF dates
  const master = loadCompanyMaster();
  const scripToNse = new Map();
  for (const c of master.companies || []) {
    if (c.bseTicker && c.nseTicker) {
      const tk = sanitizeCompanyId(`NSE:${c.nseTicker}`);
      if (existingNseSet.has(tk)) scripToNse.set(String(c.bseTicker), tk);
    }
  }
  for (const probeDt of ['2026-12-11', '2025-12-11', '2024-12-11', '2024-07-08']) {
    try {
      const arch = await bseClient.getEquityBhavcopy(probeDt);
      if (!arch) continue;
      for (const row of parseBseBhavcopyCsv(arch.csvText, arch.date, arch.format)) {
        if (row.symbol && !scripToNse.has(row.scripCode)) {
          const cand = sanitizeCompanyId(`NSE:${row.symbol}`);
          if (existingNseSet.has(cand)) scripToNse.set(row.scripCode, cand);
        }
      }
    } catch (_) {
      /* best effort */
    }
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bse-backfill-'));
  const rawBuffers = Array.from({ length: 16 }, () => []);
  const hexSlot = (ticker) =>
    parseInt(crypto.createHash('md5').update(String(ticker)).digest('hex')[0], 16);

  const flushTempShards = () => {
    for (let s = 0; s < 16; s++) {
      if (rawBuffers[s].length === 0) continue;
      fs.appendFileSync(path.join(tmpRoot, `bf_${s}.tsv`), rawBuffers[s].join(''), 'utf8');
      rawBuffers[s] = [];
    }
  };

  let bseDays = 0;
  let bseRowsMatched = 0;

  try {
    const years = buildWeekdaysByYearDesc(fromDate, toDate);
    for (const { year, dates } of years) {
      const yrStart = Date.now();
      let yrDays = 0;
      let yrRows = 0;
      const results = await mapWithConcurrency(dates, concurrency, (dt) =>
        withRetry(() => bseClient.getEquityBhavcopy(dt), { retries: 3, baseDelayMs: 500 })
      );
      for (const res of results) {
        if (!res.ok || !res.value) continue;
        yrDays++;
        bseDays++;
        const rows = parseBseBhavcopyCsv(res.value.csvText, res.value.date, res.value.format);
        for (const row of rows) {
          const nseTk = scripToNse.get(row.scripCode);
          if (!nseTk) continue;
          rawBuffers[hexSlot(nseTk)].push(
            `${nseTk}\t${row.date}\t${row.open}\t${row.high}\t${row.low}\t${row.close}\t${row.volume}\n`
          );
          yrRows++;
          bseRowsMatched++;
        }
      }
      flushTempShards();
      if (onProgress) {
        onProgress({
          exchange: 'BSE-BACKFILL',
          year,
          days: yrDays,
          rows: yrRows,
          elapsedMs: Date.now() - yrStart,
        });
      }
    }

    // Merge into existing 16 shards cleanly: pre-2022 dense BSE ('b') + 2022+ dense NSE ('n')
    let tickersBackfilled = 0;
    for (let s = 0; s < 16; s++) {
      const hex = s.toString(16);
      const bfFile = path.join(tmpRoot, `bf_${s}.tsv`);
      if (!fs.existsSync(bfFile)) continue;

      const bfByTicker = new Map();
      const rlBf = readline.createInterface({
        input: fs.createReadStream(bfFile, { encoding: 'utf8' }),
        crlfDelay: Infinity,
      });
      for await (const line of rlBf) {
        if (!line) continue;
        const p = line.split('\t');
        if (p.length < 7) continue;
        const tk = p[0];
        const bar = [
          p[1],
          Number(p[2]),
          Number(p[3]),
          Number(p[4]),
          Number(p[5]),
          Number(p[6]),
          'b',
        ];
        let arr = bfByTicker.get(tk);
        if (!arr) {
          arr = [];
          bfByTicker.set(tk, arr);
        }
        arr.push(bar);
      }

      const shardFile = path.join(dir, `shard_${hex}.jsonl`);
      const tmpOut = `${shardFile}.tmp.${process.pid}`;
      const ws = fs.createWriteStream(tmpOut, { encoding: 'utf8' });

      if (fs.existsSync(shardFile)) {
        const rlShard = readline.createInterface({
          input: fs.createReadStream(shardFile, { encoding: 'utf8' }),
          crlfDelay: Infinity,
        });
        for await (const line of rlShard) {
          if (!line.trim()) continue;
          const rec = JSON.parse(line);
          const bfBars = bfByTicker.get(rec.ticker);
          if (bfBars && bfBars.length > 0) {
            tickersBackfilled++;
            // Replace sparse pre-2022 NSE bars with dense 2006-2021 BSE bars ('b'), keep >= 2022-01-01 NSE bars ('n')
            const nseDense = (rec.prices || [])
              .filter((r) => r[0] > toDate)
              .map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], 'n']);
            const byDate = new Map();
            for (const b of bfBars) byDate.set(b[0], b);
            for (const n of nseDense) byDate.set(n[0], n);
            rec.prices = [...byDate.values()].sort((a, b) =>
              a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
            );
            index.tickers[rec.ticker] = {
              shard: `shard_${hex}.jsonl`,
              bars: rec.prices.length,
              earliest: rec.prices[0]?.[0] || null,
              latest: rec.prices[rec.prices.length - 1]?.[0] || null,
            };
          }
          ws.write(JSON.stringify(rec) + '\n');
        }
      }

      await new Promise((resolve, reject) => {
        ws.on('finish', resolve);
        ws.on('error', reject);
        ws.end();
      });
      fs.renameSync(tmpOut, shardFile);
    }

    index.updatedAt = new Date().toISOString();
    await StorageService.saveJson(INDEX_REL_PATH, index);

    return {
      mappedScrips: scripToNse.size,
      bseDays,
      bseRowsMatched,
      tickersBackfilled,
      elapsedSec: Math.round((Date.now() - startMs) / 1000),
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

module.exports = {
  CORPUS_REL_DIR,
  UNIVERSE_REL_PATH,
  INDEX_REL_PATH,
  shardForTicker,
  buildWeekdaysByYearDesc,
  syncBhavcopyCorpus,
  backfillDualListedFromBse,
  discoverUniverse,
  fetchFullHistory,
  loadOrRecoverIndex,
  streamOhlcvCorpus,
};
