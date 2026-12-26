#!/usr/bin/env node
'use strict';

/**
 * Insight Validator — Node port of insight_validator.py.
 *
 * Daily companion to watchlistInsights.js: validates the morning's insights against
 * the SAME day's STRUCTURAL (delivery-backed) price action, appends a ledger, and
 * PROPOSES (never auto-applies) refinements to the per-category insight prompts.
 *
 * All upstream access goes through @stock/api: NSE delivery bhavcopy via NseClient
 * (price-action); live Returns 1D + the sector universe via StockscansClient.
 *
 * Commands: run [--baseline-days <n>] [--sector-mcap-floor <cr>] | fetch-delivery [DDMMYYYY]
 *           | score <SYMBOL> | show-ledger
 */

const fs = require('fs');
const path = require('path');
const { nse, stockscans } = require('@stock/api');
const { sendHtmlEmail, stockscansLink } = require('@stock/cloud-utils');
const { NotesDb } = require('./lib/notesDb');
const { argValue } = require('./lib/env');
const StorageService = require('@stock/cloud-utils').StorageService;
const dbV2 = require('./lib/db');
const ist = require('./lib/ist');

// Initial default threshold for the gainers-signal HIGH-conviction follow-up validation
// (see cmdValidateGainers / validateGainersPicks below): D+2 close-to-close return must be
// positive AND at least this many percentage points to count as "validated". Tune as needed.
const GAINERS_VALIDATION_MIN_GAIN_PCT = 3;

const EQUITY_SERIES = new Set(['EQ', 'BE', 'BZ', 'SM', 'ST']);
// Both of these are overridable via CLI flags on `run` (see cmdRun/COMMANDS below):
//   --baseline-days <n>        (default 20)  — price/delivery baseline lookback window
//   --sector-mcap-floor <cr>   (default 300) — market-cap floor (₹cr) for the sector universe
// so a one-off "use a 40-day baseline" ask doesn't require a new script.
const BASELINE_DAYS = 20;
const WATCHLISTS = ['0a365ec2139aa6ca7f74c250', '7ca0e1a60c3fd0d8b1ab61ce'];

const SECTOR_MCAP_FLOOR = 300;
const SECTOR_MAX_PAGES = 45;
const IND_MIN_N = 5;
const SEC_MIN_N = 8;
const SECTOR_MOVE_MIN = 1.5;

const MOVE_MIN = 2.0;
const TURNOVER_FLOOR_L = 200.0;

// ── small helpers ─────────────────────────────────────────────────────────────
const round = (x, n) => {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  const f = 10 ** n;
  return Math.round(x * f) / f;
};

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function toSymbol(companyId) {
  if (!companyId || !companyId.includes(':')) return companyId || null;
  const [exch, sym] = companyId.split(/:(.+)/);
  if (exch.toUpperCase() !== 'NSE') return null;
  return sym.trim().toUpperCase();
}

/** DDMMYYYY for a Date (UTC fields). */
function ddmmyyyy(date) {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}${m}${date.getUTCFullYear()}`;
}

/** Date (UTC midnight) from an ISO yyyy-mm-dd. */
function dateFromIso(isoDay) {
  return new Date(`${isoDay}T00:00:00Z`);
}

// ── NSE delivery (bhavdata) ───────────────────────────────────────────────────

/** Fetch the delivery CSV for a Date, using a local disk cache. null if unpublished. */
async function fetchDeliveryCsv(date, client = nse) {
  StorageService.init();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const relPath = `cache/nse-delivery_${yyyy}${mm}${dd}.csv`;

  const cache = StorageService.readContent(relPath);
  if (cache && cache.length > 1000) return cache;

  const text = await client.getDeliveryBhavcopy(ddmmyyyy(date));
  if (text) await StorageService.saveContent(relPath, text, false);
  return text;
}

/** Parse bhavdata CSV → { SYMBOL: { ret, deliv_per, deliv_qty, trd_qty, turnover, trades, close } }. */
function parseDelivery(csvText) {
  const out = {};
  const lines = csvText.split(/\r?\n/);
  if (!lines.length) return out;
  const header = lines[0].split(',').map((h) => h.trim());
  const idx = {};
  header.forEach((c, i) => {
    idx[c] = i;
  });
  const g = (row, key) => (key in idx && idx[key] < row.length ? row[idx[key]].trim() : '');
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const row = lines[i].split(',');
    const series = g(row, 'SERIES');
    if (!EQUITY_SERIES.has(series)) continue;
    const sym = g(row, 'SYMBOL');
    const prev = parseFloat(g(row, 'PREV_CLOSE'));
    const close = parseFloat(g(row, 'CLOSE_PRICE'));
    const trd = parseFloat(g(row, 'TTL_TRD_QNTY'));
    const dq = parseFloat(g(row, 'DELIV_QTY') || '0');
    const dper = parseFloat(g(row, 'DELIV_PER') || '0');
    const turn = parseFloat(g(row, 'TURNOVER_LACS') || '0');
    const trades = parseFloat(g(row, 'NO_OF_TRADES') || '0');
    if ([prev, close, trd].some((x) => Number.isNaN(x))) continue;
    if (Number.isNaN(dq) || Number.isNaN(dper) || Number.isNaN(turn) || Number.isNaN(trades))
      continue;
    out[sym] = {
      ret: prev ? ((close - prev) / prev) * 100 : 0.0,
      deliv_per: dper,
      deliv_qty: dq,
      trd_qty: trd,
      turnover: turn,
      trades,
      close,
    };
  }
  return out;
}

/**
 * Live per-symbol delivery fallback via NSE's getSymbolData API (intraday, PROVISIONAL).
 * Used only when the bhavcopy for `target` hasn't published yet, so insights aren't
 * left as "pending" all day. Mirrors deriveNseDelivery() in gainersScanner.js, which
 * already uses this same NseClient.getSymbolData() per-symbol endpoint.
 *
 * IMPORTANT: intraday delivery% can still move before NSE finalizes the day's
 * bhavcopy, so records from this path are tagged `provisional: true` and must be
 * excluded from ledger/byCategory learning stats (see updateLedger) — only the
 * EOD bhavcopy is treated as "confirmed" for that purpose.
 */
async function fetchLiveDeliveryForSymbols(symbols, client = nse, concurrency = 8) {
  const out = {};
  const list = [...symbols];
  let i = 0;
  async function worker() {
    while (i < list.length) {
      const idx = i++;
      const sym = list[idx];
      try {
        const sd = await client.getSymbolData(sym);
        const ti = (sd && sd.tradeInfo) || {};
        const dper = parseFloat(ti.deliveryToTradedQuantity);
        const trdQty = parseFloat(ti.totalTradedVolume);
        const trdVal = parseFloat(ti.totalTradedValue);
        const close = parseFloat(ti.lastPrice);
        // Skip (leave symbol un-scored → falls back to the existing pending logic)
        // rather than fabricate a record from partial/garbled live data.
        if (Number.isNaN(dper) || Number.isNaN(trdQty)) continue;
        const delivQty = Math.round((trdQty * dper) / 100);
        const turnoverLacs = Number.isNaN(trdVal) ? 0 : (trdVal / 1e7) * 100; // ₹ → Cr → Lacs
        out[sym] = {
          deliv_per: dper,
          deliv_qty: delivQty,
          trd_qty: trdQty,
          turnover: turnoverLacs,
          trades: 0,
          close: Number.isNaN(close) ? null : close,
        };
      } catch {
        /* NSE live endpoint can 401/403/timeout — leave symbol un-scored */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return out;
}

/** Up to n+6 weekday dates strictly before `end`. */
function recentTradingDays(end, n) {
  const days = [];
  const d = new Date(end.getTime());
  d.setUTCDate(d.getUTCDate() - 1);
  while (days.length < n + 6 && Math.round((end - d) / 86400000) < n + 14) {
    const wd = d.getUTCDay();
    if (wd >= 1 && wd <= 5) days.push(new Date(d.getTime()));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}

/** Up to n weekday dates strictly after `start` (forward-looking counterpart of recentTradingDays). */
function nextTradingDays(start, n) {
  const days = [];
  const d = new Date(start.getTime());
  d.setUTCDate(d.getUTCDate() + 1);
  let guard = 0;
  while (days.length < n && guard < n + 14) {
    const wd = d.getUTCDay();
    if (wd >= 1 && wd <= 5) days.push(new Date(d.getTime()));
    d.setUTCDate(d.getUTCDate() + 1);
    guard += 1;
  }
  return days;
}

/** The nth trading day (weekday) strictly before `end`. n=2 → "2 trading days ago". */
function tradingDaysAgo(end, n) {
  const days = recentTradingDays(end, n);
  return days[n - 1] || days[days.length - 1];
}

/** Trailing averages of traded/delivery qty + delivery % per symbol. */
async function buildBaselines(symbols, end, n = BASELINE_DAYS, client = nse) {
  const acc = {};
  for (const s of symbols) acc[s] = { trd: [], dq: [], dper: [] };
  let got = 0;
  for (const d of recentTradingDays(end, n + 8)) {
    if (got >= n) break;
    const csv = await fetchDeliveryCsv(d, client);
    if (!csv) continue;
    const day = parseDelivery(csv);
    got += 1;
    for (const s of symbols) {
      if (day[s]) {
        acc[s].trd.push(day[s].trd_qty);
        acc[s].dq.push(day[s].deliv_qty);
        acc[s].dper.push(day[s].deliv_per);
      }
    }
  }
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0.0);
  const base = {};
  for (const [s, v] of Object.entries(acc)) {
    base[s] = { avg_trd: avg(v.trd), avg_dq: avg(v.dq), avg_dper: avg(v.dper), days: v.trd.length };
  }
  return base;
}

// ── Structural strength scoring ───────────────────────────────────────────────
function structuralSignal(day, base) {
  const ret = day.ret;
  const dper = day.deliv_per;
  const volSpike = base.avg_trd ? day.trd_qty / base.avg_trd : null;
  const delivSpike = base.avg_dq ? day.deliv_qty / base.avg_dq : null;
  const dperVsAvg = base.avg_dper ? dper - base.avg_dper : null;
  const conviction = ret * (dper / 100.0);

  const bigMove = Math.abs(ret) >= MOVE_MIN;
  const liquid = day.turnover >= TURNOVER_FLOOR_L;
  const volConf = volSpike !== null && volSpike >= 2.0;
  const volSoft = volSpike !== null && volSpike >= 1.5;
  const delivConf = (dperVsAvg !== null && dperVsAvg >= 0) || dper >= 55;
  const delivSoft = (dperVsAvg !== null && dperVsAvg >= -5) || dper >= 45;

  let label;
  if (bigMove && liquid && volConf && delivConf) label = 'STRONG';
  else if (bigMove && liquid && volSoft && delivSoft) label = 'MODERATE';
  else if (bigMove && !delivSoft && !volSoft) label = 'NOISE';
  else label = 'WEAK';

  return {
    ret: round(ret, 2),
    deliv_per: round(dper, 1),
    vol_spike: volSpike !== null ? round(volSpike, 2) : null,
    deliv_spike: delivSpike !== null ? round(delivSpike, 2) : null,
    dper_vs_avg: dperVsAvg !== null ? round(dperVsAvg, 1) : null,
    conviction: round(conviction, 2),
    turnover_lacs: round(day.turnover, 0),
    label,
    baseline_days: base.days || 0,
  };
}

function verdict(significance, label) {
  const strong = label === 'STRONG' || label === 'MODERATE';
  if (label === 'NOISE') return 'noise_move';
  if (significance === 'high') return strong ? 'confirmed' : 'overrated';
  if (significance === 'medium') return strong ? 'confirmed' : 'soft';
  return label === 'STRONG' ? 'underrated' : 'confirmed';
}

// ── Sector attribution ────────────────────────────────────────────────────────
function sectorAttribution(stockRet, companyId, ctx) {
  if (stockRet === null || stockRet === undefined || !ctx || !Object.keys(ctx).length) {
    return {
      reference: null,
      ref_move: null,
      excess: null,
      industry_1d: null,
      sector_1d: null,
      market_1d: ctx ? ctx.market_median_1d : null,
      label: 'no_context',
    };
  }
  const comp = (ctx.companies || {})[companyId] || {};
  const ind = comp.industry || '';
  const sec = comp.sector || '';
  const indM = (ctx.industry || {})[ind];
  const secM = (ctx.sector || {})[sec];
  const mkt = ctx.market_median_1d ?? null;

  let refMove = null;
  let reference = null;
  if (indM && indM.n >= IND_MIN_N) {
    refMove = indM.median;
    reference = `industry:${ind}`;
  } else if (secM && secM.n >= SEC_MIN_N) {
    refMove = secM.median;
    reference = `sector:${sec}`;
  } else if (mkt !== null) {
    refMove = mkt;
    reference = 'market';
  }

  let label;
  let excess = null;
  if (refMove === null) {
    label = 'no_context';
  } else {
    excess = stockRet - refMove;
    const bigSector = Math.abs(refMove) >= SECTOR_MOVE_MIN;
    const sameSign = stockRet >= 0 === refMove >= 0;
    if (bigSector && sameSign && Math.abs(excess) < 1.0) label = 'sector-driven';
    else if (bigSector && sameSign && excess * (refMove >= 0 ? 1 : -1) >= 1.5)
      label = 'amplified-by-sector';
    else if (bigSector && !sameSign) label = 'against-sector';
    else if (Math.abs(excess) >= 2.0) label = 'stock-specific';
    else label = 'in-line';
  }
  return {
    reference,
    ref_move: refMove,
    excess: excess !== null ? round(excess, 2) : null,
    industry_1d: indM ? indM.median : null,
    sector_1d: secM ? secM.median : null,
    market_1d: mkt,
    label,
  };
}

// ── Stockscans: live returns + sector context ─────────────────────────────────
async function fetchLiveReturns(client = stockscans) {
  const out = {};
  for (const wl of WATCHLISTS) {
    try {
      const data = await client.watchlistTable(wl, { orderBy: 'Returns 1D' });
      const tbl = data.table || [];
      if (tbl.length < 2) continue;
      const ci = tbl[0].indexOf('companyId');
      const ri = tbl[0].indexOf('Returns 1D');
      for (const row of tbl.slice(1)) {
        const v = parseFloat(row[ri]);
        if (!Number.isNaN(v)) out[row[ci]] = v;
      }
    } catch {
      /* skip */
    }
  }
  return out;
}

async function fetchSectorContext(target, client = stockscans, mcapFloor = SECTOR_MCAP_FLOOR) {
  StorageService.init();
  // Regenerable derived context → data/cache/ (fetched fresh when absent). mcapFloor is
  // part of the cache key so overriding --sector-mcap-floor never silently reuses a
  // cache built with a different floor.
  const floorSuffix = mcapFloor === SECTOR_MCAP_FLOOR ? '' : `_floor${mcapFloor}`;
  const dtoPaths = {
    jsonPath: `cache/sector_context_${target.toISOString().slice(0, 10).replace(/-/g, '')}${floorSuffix}.json`,
  };

  const cached = StorageService.readJson(dtoPaths.jsonPath);
  if (cached && Object.keys(cached).length > 2) {
    return cached;
  }

  const companies = {};
  const baseScan = {
    ratiosType: 'Default',
    timePeriod: 'Latest',
    scan: {
      industry: [],
      index: [],
      sector: [],
      tags: [],
      watchlistIds: [],
      filters: [{ left: 'Market Capitalization', sign: '>=', right: String(mcapFloor) }],
      alertFrequency: null,
    },
    watchlistIds: [],
    order: 'desc',
    orderBy: 'Market Capitalization',
    offset: 0,
  };
  let offset = 0;
  let total = null;
  for (let p = 0; p < SECTOR_MAX_PAGES; p++) {
    const payload = JSON.parse(JSON.stringify(baseScan));
    payload.offset = offset;
    let d;
    try {
      d = await client.runScan(payload);
    } catch {
      break;
    }
    const tbl = d.table || [];
    if (tbl.length < 2) break;
    if (total === null) total = d.total || 0;
    const ci = tbl[0].indexOf('companyId');
    const ri = tbl[0].indexOf('Returns 1D');
    const ii = tbl[0].indexOf('Industry');
    const si = tbl[0].indexOf('Sector');
    if ([ci, ri, ii, si].some((x) => x < 0)) break;
    for (const row of tbl.slice(1)) {
      const ret = parseFloat(row[ri]);
      companies[row[ci]] = {
        ret: Number.isNaN(ret) ? null : ret,
        industry: row[ii] || '',
        sector: row[si] || '',
      };
    }
    offset += tbl.length - 1;
    if (total && offset >= total) break;
  }

  const medians = (key) => {
    const groups = {};
    for (const v of Object.values(companies)) {
      if (v.ret === null || !v[key]) continue;
      (groups[v[key]] ||= []).push(v.ret);
    }
    const res = {};
    for (const [grp, rs] of Object.entries(groups))
      res[grp] = { median: round(median(rs), 2), n: rs.length };
    return res;
  };
  const allRets = Object.values(companies)
    .map((v) => v.ret)
    .filter((r) => r !== null);
  const ctx = {
    date: target.toISOString().slice(0, 10),
    universe: Object.keys(companies).length,
    market_median_1d: allRets.length ? round(median(allRets), 2) : null,
    industry: medians('industry'),
    sector: medians('sector'),
    companies,
  };
  try {
    await StorageService.saveJson(dtoPaths.jsonPath, ctx, false);
  } catch {
    /* ignore */
  }
  return ctx;
}

// ── Notes / category mapping ──────────────────────────────────────────────────
function latestNotesFile() {
  // v2: NotesDb recomposes the blob from the notes collection (lib/db.js).
  const db = new NotesDb();
  const notes = db.load();
  if (Object.keys(notes.companies || {}).length) {
    // The collection path never changes, so the bare filename can't be used as a
    // validation-dedup key. Version the identifier with the newest note's
    // modifiedTime so each fresh batch of notes gets a distinct key and
    // isAlreadyValidated() stops treating every day's fresh notes as already done.
    let version = notes.meta.lastRun || '';
    for (const co of Object.values(notes.companies)) {
      for (const n of co.notes || []) {
        // creationTime is canonical; createdAt fallback is defensive only
        // (see notesDb.js load()/save() -- every live note record already
        // carries creationTime).
        const t = n.modifiedTime || n.creationTime || n.createdAt || '';
        if (t > version) version = t;
      }
    }
    return [`notes.json@${version || 'unknown'}`, notes];
  }
  return ['', { companies: {} }];
}

const CATEGORY_FROM_TAGS_RULES = [
  ['shareholding_change', ['sast', 'pledge']],
  ['order_book', ['order_win']],
  ['acquisition', ['acquisition', 'demerger']],
  ['fundraise', ['fundraise', 'equity_dilution']],
  ['buyback', ['buyback']],
  ['capacity', ['capacity', 'capex']],
  ['credit_rating', ['credit_rating', 'debt']],
  ['management_change', ['management_change']],
  ['dividend', ['dividend']],
  ['investor_meet', ['investor_meet', 'concall']],
  ['regulatory', ['regulatory']],
];

function categoryFromTags(tags) {
  const tagset = new Set(tags);
  for (const [cat, keys] of CATEGORY_FROM_TAGS_RULES) {
    if (keys.some((k) => tagset.has(k))) return cat;
  }
  return 'general';
}

function categoryFromNote(note) {
  return note.category || categoryFromTags(note.tags || []);
}

function insightsFromNotes(notes) {
  const out = [];
  for (const [cid, co] of Object.entries(notes.companies || {})) {
    for (const n of co.notes || []) {
      if (n.type !== 'announcement') continue;
      if (n.significance === null || n.significance === '' || n.significance === 'routine')
        continue;
      out.push({
        companyId: cid,
        name: co.name || cid,
        noteId: n.id || '',
        title: n.announcementTitle || '',
        significance: n.significance,
        tags: n.tags || [],
        category: categoryFromNote(n),
        // Derived DTO field kept as `createdAt` for this function's own
        // callers/sort below -- sourced from the note's canonical
        // `creationTime`, not a second independently-computed timestamp.
        createdAt: n.creationTime || n.createdAt || '',
      });
    }
  }
  out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return out;
}

function insightTargetDate(insights) {
  for (const ins of insights) {
    const ca = (ins.createdAt || '').slice(0, 10);
    if (ca && /^\d{4}-\d{2}-\d{2}$/.test(ca)) return dateFromIso(ca);
  }
  return dateFromIso(ist.istDate().toISOString().slice(0, 10));
}

// ── Validation ────────────────────────────────────────────────────────────────
async function runValidation(
  insights,
  target,
  clients = { nse, stockscans },
  baselineDays = BASELINE_DAYS,
  sectorMcapFloor = SECTOR_MCAP_FLOOR
) {
  const ctx = await fetchSectorContext(target, clients.stockscans, sectorMcapFloor);
  let liveRet = {};
  for (const [c, v] of Object.entries(ctx.companies || {})) if (v.ret !== null) liveRet[c] = v.ret;
  if (!Object.keys(liveRet).length) liveRet = await fetchLiveReturns(clients.stockscans);

  const symbols = new Set(insights.map((i) => toSymbol(i.companyId)).filter(Boolean));
  const todayCsv = await fetchDeliveryCsv(target, clients.nse);
  const deliveryPending = todayCsv === null || todayCsv === undefined;
  const dayData = todayCsv ? parseDelivery(todayCsv) : {};
  // Bhavcopy not published yet (e.g. mid-day run) → fetch live per-symbol delivery from
  // NSE's getSymbolData API for just today's insight symbols, so they aren't left "pending"
  // all day. These reads are PROVISIONAL (tagged below) since intraday delivery% can still
  // move before EOD; see fetchLiveDeliveryForSymbols() for why they're kept out of the ledger.
  const liveDayData =
    deliveryPending && symbols.size ? await fetchLiveDeliveryForSymbols(symbols, clients.nse) : {};
  const base = symbols.size ? await buildBaselines(symbols, target, baselineDays, clients.nse) : {};

  const results = [];
  for (const ins of insights) {
    const sym = toSymbol(ins.companyId);
    const live = liveRet[ins.companyId] ?? null;
    const rec = { ...ins, symbol: sym, live_return_1d: live };
    let moveForAttr;
    if (sym && dayData[sym]) {
      const sig = structuralSignal(dayData[sym], base[sym] || {});
      rec.structural = sig;
      rec.verdict = verdict(ins.significance, sig.label);
      moveForAttr = sig.ret;
    } else if (sym && liveDayData[sym]) {
      // Live NSE fallback: use the already-fetched Stockscans 1D return for `ret` (same
      // source gainersScanner relies on) rather than deriving it from the live quote.
      const sig = structuralSignal({ ...liveDayData[sym], ret: live ?? 0 }, base[sym] || {});
      sig.provisional = true;
      rec.structural = sig;
      rec.verdict = verdict(ins.significance, sig.label);
      moveForAttr = live !== null ? live : sig.ret;
    } else {
      rec.structural = null;
      if (live === null) rec.verdict = 'no_data';
      else if (Math.abs(live) >= MOVE_MIN) rec.verdict = 'moved_pending_delivery';
      else rec.verdict = ins.significance === 'high' ? 'flat_pending_delivery' : 'confirmed_flat';
      moveForAttr = live;
    }
    rec.sector = sectorAttribution(moveForAttr, ins.companyId, ctx);
    results.push(rec);
  }

  return {
    date: target.toISOString().slice(0, 10),
    deliveryPending,
    insightCount: insights.length,
    scoredWithDelivery: results.filter((r) => r.structural && !r.structural.provisional).length,
    scoredLive: results.filter((r) => r.structural && r.structural.provisional).length,
    marketMedian1d: ctx.market_median_1d ?? null,
    sectorUniverse: ctx.universe || 0,
    results,
  };
}

// ── Gainers-signal follow-up validation ───────────────────────────────────────
// D+2 follow-up validation of gainers-signal's HIGH-conviction picks. Reuses this file's
// existing delivery-fetching helpers (fetchDeliveryCsv/parseDelivery/fetchLiveDeliveryForSymbols)
// rather than duplicating that logic. See skills/tooling/output-dto-standard/SKILL.md for the
// required record envelope (companyId/creationTime/modifiedTime/creator) written below.

function loadGainersInsights(isoDate) {
  // v2: gainer signals live in the events collection (written by gainersClassifier).
  const signals = dbV2.find('events', { type: 'gainer', date: isoDate });
  if (!signals.length) {
    // Fallback: the full run DTO (runs/gainers_insights_YYYYMMDD.json), if present.
    const p = path.join(
      dbV2.dataRoot(),
      'runs',
      `gainers_insights_${isoDate.replace(/-/g, '')}.json`
    );
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
    return null;
  }
  return { market_date: isoDate, signals };
}

function loadGainersLedger() {
  // v2: gainers follow-up records live in the validation collection.
  return dbV2.find('validation', { type: 'gainers-followup', since: '1900-01-01', sort: 'date' });
}

function saveGainersLedger(records) {
  dbV2.appendValidations(
    records.map((r) => ({
      ...r,
      type: 'gainers-followup',
      creator: r.creator || 'insight-validation',
      date: r.date || r.sourceDate,
    }))
  );
}

/** Close price + delivery% for `sym` on date `d` — bhavcopy first, live NSE quote fallback. */
async function deliveryForDate(sym, d, client = nse) {
  const csv = await fetchDeliveryCsv(d, client);
  if (csv) {
    const day = parseDelivery(csv);
    if (day[sym])
      return { close: day[sym].close, deliv_per: day[sym].deliv_per, provisional: false };
  }
  const live = await fetchLiveDeliveryForSymbols([sym], client, 1);
  if (live[sym])
    return { close: live[sym].close, deliv_per: live[sym].deliv_per, provisional: true };
  return null;
}

/**
 * Validate gainers-signal's HIGH-conviction picks from source date `D` using D+2
 * close-to-close return + delivery%. Rule (per user spec): validated = D+2 return is
 * positive AND >= GAINERS_VALIDATION_MIN_GAIN_PCT. Delivery% is annotation-only
 * (deliveryTrend), never a hard gate. Also does a best-effort hindsight review of the
 * originally-assigned primary_driver/conviction using whatever sector data is already
 * present in the source insights.json (sector_catalysts) — kept qualitative since no
 * richer peer dataset is readily available here.
 */
async function validateGainersPicks(sourceDate, clients = { nse }) {
  const isoD = sourceDate.toISOString().slice(0, 10);
  const insights = loadGainersInsights(isoD);
  if (!insights) return { sourceDate: isoD, skipped: true, reason: 'no_insights_file' };

  const highSignals = (insights.signals || []).filter((s) => s.conviction === 'HIGH');
  if (!highSignals.length) {
    return { sourceDate: isoD, skipped: false, validationDate: null, records: [] };
  }

  const d2 = nextTradingDays(sourceDate, 2)[1] || nextTradingDays(sourceDate, 2)[0];
  const isoD2 = d2.toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  const sectorCatalysts = insights.sector_catalysts || {};

  const records = [];
  for (const sig of highSignals) {
    const sym = sig.ticker || sig.companyId;
    // Prefer the raw delivery/price captured at signal time if present; else re-fetch D.
    let dClose = null;
    let dDelivPer = sig.delivery && sig.delivery.available ? sig.delivery.deliv_per : null;
    const dFetched = await deliveryForDate(sym, sourceDate, clients.nse);
    if (dFetched) {
      dClose = dFetched.close;
      if (dDelivPer === null || dDelivPer === undefined) dDelivPer = dFetched.deliv_per;
    }
    const d2Fetched = await deliveryForDate(sym, d2, clients.nse);

    let d2Return = null;
    let deliveryTrend = 'flat';
    let categorizationNote = 'Insufficient data to review categorisation in hindsight.';
    let validated = false;

    if (dFetched && d2Fetched && dClose) {
      d2Return = round(((d2Fetched.close - dClose) / dClose) * 100, 2);
      validated = d2Return > 0 && d2Return >= GAINERS_VALIDATION_MIN_GAIN_PCT;

      const dDp = dDelivPer ?? 0;
      const d2Dp = d2Fetched.deliv_per ?? 0;
      const diff = d2Dp - dDp;
      deliveryTrend = diff >= 5 ? 'rising' : diff <= -5 ? 'falling' : 'flat';

      // Best-effort categorisation hindsight review.
      if (sig.primary_driver === 'SECTOR_CATALYST') {
        const catInfo = sectorCatalysts[sig.industry];
        if (catInfo && typeof catInfo.avg_return === 'number') {
          const sameSign = d2Return >= 0 === catInfo.avg_return >= 0;
          categorizationNote = sameSign
            ? `SECTOR_CATALYST looks consistent in hindsight — industry '${sig.industry}' peers averaged ${catInfo.avg_return}% same-direction as this stock's D+2 move.`
            : `SECTOR_CATALYST looks questionable in hindsight — industry '${sig.industry}' peer average (${catInfo.avg_return}%) diverged from this stock's D+2 move (${d2Return}%); may have decoupled from the sector thesis.`;
        } else {
          categorizationNote = `SECTOR_CATALYST assigned but no peer/industry return data available for '${sig.industry}' in the source insights.json — cannot confirm or refute qualitatively; best-effort only.`;
        }
      } else if (sig.primary_driver === 'FUNDAMENTAL' || sig.primary_driver === 'PRICE_ACTION') {
        categorizationNote = validated
          ? `${sig.primary_driver} conviction HIGH was followed by a substantial positive D+2 move (${d2Return}%) — categorisation/conviction look reasonable in hindsight.`
          : `${sig.primary_driver} conviction HIGH was NOT followed by a substantial positive D+2 move (${d2Return}%) — flag for review; conviction may have been over-rated, or this reflects normal noise (single data point, use judgement).`;
      }
    } else {
      categorizationNote =
        'D or D+2 delivery/price data unavailable (bhavcopy not published and live fallback failed) — validation skipped for this symbol.';
    }

    records.push({
      // DTO envelope (skills/tooling/output-dto-standard/SKILL.md)
      companyId: sig.companyId || sym,
      creationTime: nowIso,
      modifiedTime: nowIso,
      creator: 'insight-validation',
      // validation-specific fields
      sourceDate: isoD,
      validationDate: isoD2,
      conviction: sig.conviction,
      primaryDriver: sig.primary_driver,
      d2Return,
      deliveryTrend,
      validated,
      categorizationNote,
    });
  }

  return { sourceDate: isoD, skipped: false, validationDate: isoD2, records };
}

// Minimal HTML escape for the post-close section's table cells. This file's
// older sections interpolate values that are all numeric or from a fixed
// vocabulary, so it never needed one; the post-close records carry free-text
// category names and proposal prose, which must not be able to break the
// email's markup.
function esc(v) {
  return String(v == null ? '' : v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

// ══════════════════════════════════════════════════════════════════════════
// POST-CLOSE THESIS VALIDATION (D+1) — third validation source, added
// 2026-09-04.
//
// WHY THIS LIVES HERE rather than in post-close-scan-insights' own job. That
// skill needed "check each thesis against the next market day's actual price
// action and learn from it" — which is, structurally, the thing this file
// already does twice (watchlist notes at D, gainers-signal HIGH picks at
// D+2). Building a third copy would mean a third NSE bhavcopy parser, a third
// delivery-backed/noise classifier and a third ledger, all drifting apart
// while claiming to measure the same thing. Per
// skills/_shared/conventions.md §17 this is one more SOURCE for an existing
// validator, not a new validator.
//
// WHY D+1 (and not D, or D+2). The announcements this validates are filed
// mostly AFTER the 15:30 close (48% land between 15:30 and 19:00). So the
// source day's own price action happened BEFORE the filing existed and cannot
// possibly reflect it — validating at D would be measuring noise and calling
// it a result. The next trading session is the first market in which the
// thesis is falsifiable at all. D+2 (gainers-signal's choice) is right for a
// momentum signal that needs room to play out, but for "did the market agree
// this filing mattered" the first session is the cleanest read, before
// unrelated news accumulates.
//
// WHAT COUNTS AS AGREEMENT — three things, deliberately kept separate:
//
//   1. DIRECTION: did the stock move the way the thesis' epsImpact.direction
//      implied? A `positive` epsImpact followed by a fall is a directional
//      miss regardless of how well-argued the note was.
//   2. STRUCTURE: was the move delivery-backed (real participation) or a thin
//      intraday blip? Reuses this file's own `structuralSignal`, so
//      "STRONG/MODERATE vs WEAK/NOISE" means exactly what it means for the
//      watchlist source. A correct direction on a NOISE move is not a
//      validated thesis; it is a coin flip that landed.
//   3. CALIBRATION: was the SIZE of the reaction consistent with the tier we
//      assigned? An S1 that the market ignored and an S5 that moved 9% on
//      heavy delivery are both calibration errors, in opposite directions,
//      and the second is the more valuable finding — it points at signals the
//      scoring is systematically under-reading.
//
// Keeping them separate is the point: collapsing them into one pass/fail hides
// which part of the process was wrong, and the whole reason to run this is to
// know which part to fix.
const POSTCLOSE_TIER_EXPECTED_MOVE_PCT = { 1: 4.0, 2: 2.5, 3: 1.5, 4: 0.75, 5: 0 };

function loadPostCloseNotes(isoDate) {
  // Same query cmdResendWithMarketData uses, so both read the identical set.
  const notes = dbV2.find('notes', { date: isoDate, type: 'announcement' });
  return notes.filter(
    (n) => String(n.usecase || '').startsWith('announcement-insights') && n.insight
  );
}

function loadPostCloseLedger() {
  return dbV2.find('validation', {
    type: 'postclose-followup',
    since: '1900-01-01',
    sort: 'date',
  });
}

function savePostCloseLedger(records) {
  dbV2.appendValidations(
    records.map((r) => ({
      ...r,
      type: 'postclose-followup',
      creator: r.creator || 'insight-validation',
      date: r.date || r.sourceDate,
    }))
  );
}

/**
 * Validate one trading day's post-close theses against the NEXT trading day.
 * Returns {sourceDate, validationDate, skipped, records[], summary}.
 */
async function validatePostCloseTheses(sourceDate, clients = { nse }) {
  const isoD = sourceDate.toISOString().slice(0, 10);
  const notes = loadPostCloseNotes(isoD);
  if (!notes.length) {
    return { sourceDate: isoD, skipped: true, reason: 'no_postclose_notes' };
  }

  const d1 = nextTradingDays(sourceDate, 1)[0];
  const isoD1 = d1.toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  const symbols = [...new Set(notes.map((n) => toSymbol(n.companyId)).filter(Boolean))];
  // Baseline for the delivery/volume structural read, anchored on D+1 (the
  // day being measured) — same helper and same window the watchlist source
  // uses, so a "STRONG" here means the same thing as a "STRONG" there.
  let baselines = {};
  try {
    baselines = await buildBaselines(symbols, d1, BASELINE_DAYS, clients.nse);
  } catch (e) {
    process.stderr.write(`[WARN] postclose baselines failed: ${e.message}\n`);
  }

  const d1Csv = await fetchDeliveryCsv(d1, clients.nse);
  const d1Day = d1Csv ? parseDelivery(d1Csv) : {};

  const records = [];
  for (const n of notes) {
    const sym = toSymbol(n.companyId);
    const dInfo = await deliveryForDate(sym, sourceDate, clients.nse);
    const row = d1Day[sym];

    let d1Return = null;
    let structural = null;
    if (row && dInfo && dInfo.close) {
      d1Return = round(((row.close - dInfo.close) / dInfo.close) * 100, 2);
      const base = baselines[sym];
      if (base) {
        structural = structuralSignal({ ...row, ret: d1Return }, base);
      }
    }

    const tier = Number.isFinite(n.signalTier)
      ? n.signalTier
      : // Notes written before signalTier was persisted: recover it from the
        // renderer's own scorer rather than guessing, so old and new notes are
        // graded on one scale.
        (() => {
          try {
            return require('./lib/thesisCardEmail').signalTierFor(n).tier;
          } catch (e) {
            return null;
          }
        })();

    const expectedDir = n.epsImpact && n.epsImpact.direction ? n.epsImpact.direction : null;
    let directionVerdict = 'not_assessable';
    if (d1Return !== null && expectedDir) {
      if (expectedDir === 'neutral') {
        directionVerdict = Math.abs(d1Return) < 1.5 ? 'agreed' : 'moved_anyway';
      } else {
        const impliedUp = expectedDir === 'positive';
        directionVerdict = impliedUp === d1Return >= 0 ? 'agreed' : 'disagreed';
      }
    }

    const label = structural ? structural.label : null;
    const deliveryBacked = label === 'STRONG' || label === 'MODERATE';
    const expectedMove = tier ? POSTCLOSE_TIER_EXPECTED_MOVE_PCT[tier] : null;
    let calibration = 'not_assessable';
    if (d1Return !== null && expectedMove !== null && expectedMove !== undefined) {
      const mag = Math.abs(d1Return);
      if (mag >= expectedMove) calibration = 'met';
      else if (tier && tier <= 2) calibration = 'over_rated';
      else calibration = 'below_expectation';
      // The finding worth hunting: a low tier that moved hard on real
      // delivery means the SCORING under-read a genuine signal — far more
      // actionable than an over-rated top-tier item, because it names a class
      // of announcement the funnel is systematically discounting.
      if (tier && tier >= 4 && mag >= 3 && deliveryBacked) calibration = 'under_rated';
    }

    // A thesis is only "validated" when direction AND structure agree. See the
    // three-axis note above for why a correct direction on a NOISE move does
    // not count.
    const validated = directionVerdict === 'agreed' && deliveryBacked;

    records.push({
      companyId: n.companyId,
      creationTime: nowIso,
      modifiedTime: nowIso,
      creator: 'insight-validation',
      sourceDate: isoD,
      validationDate: isoD1,
      announcementId: n.announcementId || null,
      category: n.category || '',
      significance: n.significance || '',
      signalTier: tier,
      signalScore: Number.isFinite(n.signalScore) ? n.signalScore : null,
      jCurveCandidate: !!(n.jCurve && n.jCurve.isCandidate),
      expectedDirection: expectedDir,
      epsConfidence: n.epsImpact ? n.epsImpact.confidence || null : null,
      d1Return,
      deliveryPct: structural ? structural.deliv_per : row ? round(row.deliv_per, 1) : null,
      volSpike: structural ? structural.vol_spike : null,
      structuralLabel: label,
      deliveryBacked,
      directionVerdict,
      calibration,
      validated,
      note:
        d1Return === null
          ? 'D or D+1 price/delivery data unavailable (bhavcopy not published, or symbol is BSE-only and absent from the NSE delivery file) — not counted either way.'
          : null,
    });
  }

  const assessable = records.filter((r) => r.d1Return !== null);
  const summary = {
    theses: records.length,
    assessable: assessable.length,
    validated: records.filter((r) => r.validated).length,
    directionAgreed: records.filter((r) => r.directionVerdict === 'agreed').length,
    directionDisagreed: records.filter((r) => r.directionVerdict === 'disagreed').length,
    deliveryBacked: records.filter((r) => r.deliveryBacked).length,
    overRated: records.filter((r) => r.calibration === 'over_rated').length,
    underRated: records.filter((r) => r.calibration === 'under_rated').length,
    avgAbsMove: assessable.length
      ? round(assessable.reduce((sum, r) => sum + Math.abs(r.d1Return), 0) / assessable.length, 2)
      : null,
  };

  return { sourceDate: isoD, validationDate: isoD1, skipped: false, records, summary };
}

/**
 * Per-(tier, category) hit rates accumulated across every validated day — the
 * part that actually feeds learning back. A single day's 8 theses tell you
 * almost nothing; the same category showing a 20% direction hit rate over
 * thirty samples is a concrete instruction to change how that category is
 * judged (or to stop writing insights for it at all).
 *
 * Proposals are PROPOSALS — printed and emailed for review, never
 * auto-applied, same discipline as makeProposals() above.
 */
function postCloseProposals(ledger, minSamples = 8) {
  const byCategory = {};
  const byTier = {};
  for (const r of ledger) {
    if (r.d1Return === null || r.d1Return === undefined) continue;
    const c = (byCategory[r.category || 'unknown'] ||= { n: 0, agreed: 0, backed: 0, absSum: 0 });
    c.n += 1;
    if (r.directionVerdict === 'agreed') c.agreed += 1;
    if (r.deliveryBacked) c.backed += 1;
    c.absSum += Math.abs(r.d1Return);
    const t = (byTier[r.signalTier || 'unknown'] ||= { n: 0, agreed: 0, absSum: 0 });
    t.n += 1;
    if (r.directionVerdict === 'agreed') t.agreed += 1;
    t.absSum += Math.abs(r.d1Return);
  }
  const proposals = [];
  for (const [cat, st] of Object.entries(byCategory)) {
    if (st.n < minSamples) continue;
    const hit = st.agreed / st.n;
    const backedRate = st.backed / st.n;
    const avgAbs = st.absSum / st.n;
    if (hit <= 0.35) {
      proposals.push({
        kind: 'direction_miscall',
        category: cat,
        samples: st.n,
        hitRate: round(hit * 100, 1),
        proposal:
          `'${cat}' theses called direction correctly only ${round(hit * 100, 1)}% of the time over ${st.n} samples. ` +
          `Either the EPS-direction reasoning for this category is inverted (check the PAT-vs-EPS rule — a fundraise ` +
          `read as dilutive when it is actually deleveraging-accretive produces exactly this), or the category is not ` +
          `directionally predictable at D+1 and its epsImpact.direction should be set 'neutral' rather than guessed.`,
      });
    }
    if (backedRate <= 0.2 && avgAbs < 1.0) {
      proposals.push({
        kind: 'candidate_noise_keyword',
        category: cat,
        samples: st.n,
        proposal:
          `'${cat}' moved an average of ${round(avgAbs, 2)}% with only ${round(backedRate * 100, 1)}% delivery-backed ` +
          `over ${st.n} samples — the market consistently does not react. Candidate for the noise-keyword list ` +
          `(stock-api/src/utils/announcementNoiseFilter.js), which would save a PDF read and a model call per instance. ` +
          `Confirm none of the samples were individually material before proposing this to skill-manager.`,
      });
    }
  }
  for (const [tier, st] of Object.entries(byTier)) {
    if (st.n < minSamples || tier === 'unknown') continue;
    const avgAbs = st.absSum / st.n;
    const expected = POSTCLOSE_TIER_EXPECTED_MOVE_PCT[Number(tier)];
    if (expected && avgAbs < expected * 0.5) {
      proposals.push({
        kind: 'tier_over_scored',
        tier: Number(tier),
        samples: st.n,
        proposal:
          `S${tier} averaged a ${round(avgAbs, 2)}% absolute D+1 move over ${st.n} samples against a ${expected}% ` +
          `expectation — this tier is scoring higher than the market's reaction supports. Review the band weights in ` +
          `computeSignalScore (lib/thesisCardEmail.js) rather than adjusting per-note judgment.`,
      });
    }
    if (Number(tier) >= 4 && expected !== undefined && avgAbs >= 2.0) {
      proposals.push({
        kind: 'tier_under_scored',
        tier: Number(tier),
        samples: st.n,
        proposal:
          `S${tier} averaged a ${round(avgAbs, 2)}% absolute D+1 move over ${st.n} samples — the market reacts more to ` +
          `this tier than its score implies. Look for a category or evidence pattern concentrated in these samples that ` +
          `computeSignalScore has no weight for; this is the most valuable class of finding here, because it names a ` +
          `signal the funnel is systematically discounting.`,
      });
    }
  }
  return proposals;
}

function renderPostCloseValidationSection(run, proposals) {
  if (!run || run.skipped) {
    return `<div style="margin-top:28px;padding-top:14px;border-top:1px solid #eaecf0;">
      <h3 style="margin:0 0 6px;font-size:15px;">📐 Post-Close Thesis Validation (D+1)</h3>
      <p style="font-size:12px;color:#667085;margin:0;">Skipped — ${esc(String((run && run.reason) || 'no run'))}.</p>
    </div>`;
  }
  const s = run.summary;
  const hitRate = s.assessable ? round((s.directionAgreed / s.assessable) * 100, 1) : null;
  const rows = run.records
    .slice()
    .sort((a, b) => (a.signalTier || 9) - (b.signalTier || 9))
    .map((r) => {
      const retColor = r.d1Return === null ? '#667085' : r.d1Return >= 0 ? '#067647' : '#b42318';
      const vColor = r.validated
        ? '#067647'
        : r.directionVerdict === 'disagreed'
          ? '#b42318'
          : '#b54708';
      const vLabel = r.validated
        ? '✔ validated'
        : r.directionVerdict === 'disagreed'
          ? '✘ direction miss'
          : r.d1Return === null
            ? '– no data'
            : '~ unconfirmed';
      return `<tr>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11.5px;"><b>${esc(r.companyId)}</b></td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;color:#475467;">${esc(r.category)}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;font-family:monospace;">S${r.signalTier || '?'}${r.signalScore != null ? ` (${r.signalScore})` : ''}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;font-family:monospace;color:#475467;">${esc(r.expectedDirection || '—')}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;font-family:monospace;color:${retColor};"><b>${r.d1Return === null ? '—' : `${r.d1Return > 0 ? '+' : ''}${r.d1Return}%`}</b></td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;font-family:monospace;color:#475467;">${esc(r.structuralLabel || '—')}</td>
        <td style="padding:5px 8px;border-bottom:1px solid #f2f4f7;font-size:11px;color:${vColor};font-weight:600;">${vLabel}</td>
      </tr>`;
    })
    .join('');
  const propHtml = (proposals || []).length
    ? `<div style="margin-top:12px;background:#fffaeb;border:1px solid #fec84b;border-radius:8px;padding:10px 14px;">
        <div style="font-size:11px;font-weight:700;color:#b54708;text-transform:uppercase;margin-bottom:6px;">Proposed refinements (review only — never auto-applied)</div>
        <ul style="margin:0;padding-left:18px;font-size:12px;color:#475467;line-height:1.55;">
          ${proposals.map((p) => `<li style="margin-bottom:5px;"><b>${esc(p.kind)}</b> — ${esc(p.proposal)}</li>`).join('')}
        </ul>
      </div>`
    : '';
  return `<div style="margin-top:28px;padding-top:14px;border-top:1px solid #eaecf0;">
    <h3 style="margin:0 0 4px;font-size:15px;">📐 Post-Close Thesis Validation (D+1)</h3>
    <p style="font-size:12px;color:#667085;margin:0 0 10px;">
      Theses filed ${esc(run.sourceDate)} vs price action on ${esc(run.validationDate)} &middot;
      ${s.assessable}/${s.theses} assessable &middot;
      direction hit rate <b>${hitRate === null ? '—' : `${hitRate}%`}</b> &middot;
      ${s.validated} validated (direction + delivery-backed) &middot;
      avg abs move ${s.avgAbsMove === null ? '—' : `${s.avgAbsMove}%`} &middot;
      ${s.overRated} over-rated / ${s.underRated} under-rated
    </p>
    <table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #eaecf0;border-radius:8px;">
      <tr style="background:#f9fafb;">
        ${['Company', 'Category', 'Tier', 'Implied', 'D+1', 'Structure', 'Verdict'].map((h) => `<th style="padding:6px 8px;text-align:left;font-size:10px;text-transform:uppercase;color:#667085;letter-spacing:0.03em;border-bottom:1px solid #eaecf0;">${h}</th>`).join('')}
      </tr>
      ${rows}
    </table>
    ${propHtml}
  </div>`;
}

function upsertGainersLedger(run) {
  const existing = loadGainersLedger();
  const key = (r) => `${r.companyId}|${r.sourceDate}`;
  const byKey = new Map(existing.map((r) => [key(r), r]));
  for (const rec of run.records || []) {
    const prior = byKey.get(key(rec));
    if (prior) rec.creationTime = prior.creationTime; // preserve original creationTime on re-validation
    byKey.set(key(rec), rec);
  }
  const merged = [...byKey.values()];
  saveGainersLedger(merged);
  return merged;
}

function renderGainersValidationSection(run) {
  const parts = ['<h3>🎯 Gainers-Signal Follow-up Validation (D+2)</h3>'];
  if (!run || run.skipped) {
    parts.push(
      `<p style='color:#999'>Skipped — ${run ? run.reason : 'no run'} for source date ${run ? run.sourceDate : ''}.</p>`
    );
    return parts.join('\n');
  }
  if (!run.records.length) {
    parts.push(
      `<p style='color:#999'>No HIGH-conviction gainers-signal picks on ${run.sourceDate} to validate.</p>`
    );
    return parts.join('\n');
  }
  parts.push(
    `<p><b>${run.records.length} HIGH-conviction pick(s)</b> from ${run.sourceDate}, checked against ${run.validationDate} (D+2). ` +
      `Validated = positive D+2 return &ge; ${GAINERS_VALIDATION_MIN_GAIN_PCT}% (delivery% is a secondary signal only).</p>`
  );
  parts.push("<table style='border-collapse:collapse;font-size:12px;width:100%' cellpadding='5'>");
  parts.push(
    "<tr style='background:#f0f0f0;text-align:left'><th>Company</th><th>Driver</th><th>D+2 Return</th><th>Delivery Trend</th><th>Validated</th><th>Categorisation note</th></tr>"
  );
  for (const r of run.records) {
    const okColor = r.validated ? '#2f855a' : '#c53030';
    const retS = r.d2Return === null || r.d2Return === undefined ? '—' : signed(r.d2Return, 2);
    parts.push(
      "<tr style='border-top:1px solid #ddd'>" +
        `<td><b>${r.companyId}</b></td><td>${r.primaryDriver}</td><td>${retS}%</td>` +
        `<td>${r.deliveryTrend}</td><td style='color:${okColor};font-weight:bold'>${r.validated ? '✅ yes' : '❌ no'}</td>` +
        `<td style='font-size:11px'>${r.categorizationNote}</td></tr>`
    );
  }
  parts.push('</table>');
  return parts.join('\n');
}

// ── Ledger + proposals (v2: validation collection via lib/db.js) ─────────────
/**
 * Pure expectancy & confidence-calibration stats for EOD-confirmed validation rows.
 * - Expectancy > hit rate (Best Loser Wins): win% * avgWin + loss% * avgLoss (avgLoss <= 0).
 * - Calibration (Thinking in Bets): Brier score over rows with numeric confidence (0–100).
 */
function computeOutcomeStats(records = []) {
  const rets = [];
  const wins = [];
  const losses = [];
  let brierSum = 0;
  let brierN = 0;

  for (const r of records) {
    if (!r || r.provisional) continue;
    const ret = Number(r.live_ret);
    if (
      r.live_ret !== null &&
      r.live_ret !== undefined &&
      r.live_ret !== '' &&
      Number.isFinite(ret)
    ) {
      rets.push(ret);
      if (ret > 0) wins.push(ret);
      else if (ret < 0) losses.push(ret);
    }
    const rawConf = r.confidence ?? r.confidence_pct;
    const conf = Number(rawConf);
    if (
      rawConf !== null &&
      rawConf !== undefined &&
      rawConf !== '' &&
      Number.isFinite(conf) &&
      conf >= 0 &&
      conf <= 100
    ) {
      let y = null;
      if (r.verdict === 'confirmed') y = 1;
      else if (r.verdict === 'overrated' || r.verdict === 'noise_move' || r.verdict === 'soft')
        y = 0;
      if (y !== null) {
        const p = conf / 100;
        brierSum += (p - y) * (p - y);
        brierN += 1;
      }
    }
  }

  const returnSamples = rets.length;
  const winRate = returnSamples ? wins.length / returnSamples : null;
  const avgWin = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : null;
  const avgLoss = losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : null;
  const payoffRatio =
    avgWin !== null && avgLoss !== null && avgLoss !== 0 ? avgWin / Math.abs(avgLoss) : null;
  const expectancy = returnSamples ? rets.reduce((a, b) => a + b, 0) / returnSamples : null;

  return {
    outcomeStats: {
      returnSamples,
      winRatePct: winRate === null ? null : round(winRate * 100, 1),
      avgWinPct: avgWin === null ? null : round(avgWin, 2),
      avgLossPct: avgLoss === null ? null : round(avgLoss, 2),
      payoffRatio: payoffRatio === null ? null : round(payoffRatio, 2),
      expectancyPct: expectancy === null ? null : round(expectancy, 2),
    },
    calibration: {
      calibratedSamples: brierN,
      brierScore: brierN ? round(brierSum / brierN, 4) : null,
    },
  };
}

// The ledger blob {days, byCategory, validatedNotesFiles} is RECOMPOSED from
// validation.json records: one record per result (verdict rows), one
// type:"day-meta" record per day, one type:"ledger-state" record for the
// validated-notes dedupe keys. byCategory is derived (recomputed on load) from
// non-provisional result records — it is never stored, so it can't drift.
function loadLedger() {
  const led = { days: {}, byCategory: {}, validatedNotesFiles: [] };
  const resultRows = [];
  const records = dbV2.find('validation', { since: '1900-01-01' });
  for (const r of records) {
    if (r.type === 'ledger-state') {
      led.validatedNotesFiles = r.validatedNotesFiles || [];
      led.lastUpdated = r.modifiedTime;
      continue;
    }
    if (r.type === 'day-meta') {
      led.days[r.date] = {
        ...led.days[r.date],
        ...r,
        results: (led.days[r.date] || {}).results || [],
      };
      continue;
    }
    resultRows.push(r);
    (led.days[r.date] ||= { results: [] }).results ||= [];
    led.days[r.date].results.push(r);
    // Derived learning stats (EOD-confirmed reads only; see updateLedger note).
    if (!r.category || r.provisional) continue;
    const c = (led.byCategory[r.category] ||= {
      confirmed: 0,
      overrated: 0,
      underrated: 0,
      noise_move: 0,
      soft: 0,
      samples: 0,
      sector_driven: 0,
      against_sector: 0,
    });
    if (r.verdict in c) c[r.verdict] += 1;
    c.samples += 1;
    if (r.sector_label === 'sector-driven' || r.sector_label === 'amplified-by-sector')
      c.sector_driven += 1;
    else if (r.sector_label === 'against-sector') c.against_sector += 1;
  }
  const { outcomeStats, calibration } = computeOutcomeStats(resultRows);
  led.outcomeStats = outcomeStats;
  led.calibration = calibration;
  return led;
}

function isAlreadyValidated(notesFilename) {
  if (!notesFilename) return false;
  return (loadLedger().validatedNotesFiles || []).includes(notesFilename);
}

async function updateLedger(run, notesFilename) {
  // One validation record per result. Only EOD bhavcopy-confirmed reads feed the
  // category-learning stats (loadLedger() derives byCategory from non-provisional
  // records). Live/provisional reads are intraday and can still shift before NSE
  // finalizes delivery% — they're stored + shown, just excluded from learning.
  const records = (run.results || []).map((r) => {
    const sec = r.sector || {};
    const st = r.structural || {};
    return {
      date: run.date,
      companyId: r.companyId,
      name: r.name,
      noteId: r.noteId || '',
      creator: 'insight-validation',
      title: (r.title || '').slice(0, 80),
      category: r.category,
      significance: r.significance,
      verdict: r.verdict,
      live_ret: r.live_return_1d,
      deliv_per: st.deliv_per,
      vol_spike: st.vol_spike,
      strength: st.label,
      sector_label: sec.label,
      industry_1d: sec.industry_1d,
      provisional: !!st.provisional,
      id: dbV2.makeId(
        'val',
        'insight-validation',
        r.companyId,
        run.date,
        r.noteId || r.title || ''
      ),
    };
  });
  const dayMeta = {
    id: dbV2.makeId('val', 'insight-validation', 'day-meta', run.date),
    type: 'day-meta',
    date: run.date,
    creator: 'insight-validation',
    notesFile: notesFilename,
    validatedAt: ist.nowIstIso(),
    insightCount: run.insightCount,
    scoredWithDelivery: run.scoredWithDelivery,
    scoredLive: run.scoredLive || 0,
    deliveryPending: run.deliveryPending,
    marketMedian1d: run.marketMedian1d ?? null,
  };
  const prevState = dbV2.get('validation', 'val_state_ledger');
  const validatedNotesFiles = (prevState && prevState.validatedNotesFiles) || [];
  if (notesFilename && !validatedNotesFiles.includes(notesFilename))
    validatedNotesFiles.push(notesFilename);
  const state = {
    id: 'val_state_ledger',
    type: 'ledger-state',
    date: run.date,
    creator: 'insight-validation',
    validatedNotesFiles,
  };
  dbV2.appendValidations([...records, dayMeta, state]);
  return loadLedger();
}

function makeProposals(led, minSamples = 6) {
  const props = [];
  for (const cat of Object.keys(led.byCategory || {}).sort()) {
    const c = led.byCategory[cat];
    const n = c.samples || 0;
    if (n < minSamples) continue;
    const over = c.overrated;
    const under = c.underrated;
    const noise = c.noise_move;
    const conf = c.confirmed;
    const secDriven = c.sector_driven || 0;
    const against = c.against_sector || 0;
    const overR = over / n;
    const underR = under / n;
    const noiseR = noise / n;
    const confR = conf / n;
    let secCaveat = '';
    if (secDriven) {
      secCaveat =
        ` CAVEAT: ${secDriven}/${n} of these moves were sector/market-driven ` +
        `(the stock moved largely with its sector, not on the announcement) — ` +
        `discount these before concluding the insight was mis-rated.`;
    }
    if (against) {
      secCaveat +=
        ` Note: ${against}/${n} moved AGAINST their sector — those are the ` +
        `strongest stock-specific (announcement-driven) signals.`;
    }
    if (overR >= 0.5) {
      props.push(
        `\`${cat}\`: ${over}/${n} insights rated high but NOT delivery-confirmed ` +
          `(over-rated). Propose TIGHTENING significance — require a hard, quantified trigger ` +
          `(₹ value / % of revenue / threshold crossed) before tagging \`high\`; default ` +
          `borderline cases to \`medium\`.${secCaveat}`
      );
    }
    if (underR >= 0.3) {
      props.push(
        `\`${cat}\`: ${under}/${n} low-rated insights saw STRONG delivery-backed moves ` +
          `(under-rated). Propose RAISING emphasis — add the missed catalyst type to this ` +
          `category's extraction checklist and lift its baseline significance.${secCaveat}`
      );
    }
    if (noiseR >= 0.4) {
      props.push(
        `\`${cat}\`: ${noise}/${n} reactions were NOISE (move on low delivery/volume). ` +
          `Propose adding a caution line: price pops in this category are often non-structural — ` +
          `weight the insight to fundamentals, not the tape.${secCaveat}`
      );
    }
    if (n >= minSamples && confR >= 0.7) {
      props.push(`\`${cat}\`: healthy — ${conf}/${n} delivery-confirmed. No change proposed.`);
    }
  }
  if (!props.length) {
    props.push(
      'Not enough delivery-confirmed samples yet to propose changes ' +
        '(need a few trading days of post-publish data). Accumulating.'
    );
  }
  return props;
}

async function writeProposals(props, target, qr) {
  StorageService.init();
  const relPath = 'assets/validation-proposals.md';
  const existing = StorageService.readContent(relPath) || '';

  const iso = target.toISOString().slice(0, 10);
  let s = `\n## ${iso} — proposed insight-prompt refinements\n`;
  for (const p of props) s += `- ${p}\n`;
  if (qr) {
    s += `\n### ${iso} — insight quality review\n`;
    const iq = qr.insightQuality || {};
    for (const [cat, b] of Object.entries(iq.byCategory || {})) {
      for (const sug of b.suggestions || []) s += `- [${cat}] ${sug}\n`;
    }
    for (const sug of iq.overallSuggestions || []) s += `- ${sug}\n`;
    s += `\n### ${iso} — categorisation review\n`;
    const cr = qr.categorisation || {};
    for (const sug of cr.suggestions || []) s += `- ${sug}\n`;
    for (const mm of cr.mismatches || []) s += `  • MISMATCH: ${mm}\n`;
    s += `\n### ${iso} — ignored-announcements review\n`;
    const irr = qr.ignoredLog || {};
    for (const sug of irr.suggestions || []) s += `- ${sug}\n`;
    for (const mf of (irr.potentialMisfilters || []).slice(0, 10))
      s += `  • POSSIBLE MIS-FILTER: ${mf}\n`;
  }
  await StorageService.saveContent(relPath, existing + s);
}

// ── Quality review ────────────────────────────────────────────────────────────
const GENERIC_PHRASES = [
  'the company announced',
  'the exchange has received',
  'exchange received',
  'a disclosure has been',
  'the company has disclosed',
  'no upsi',
  'no material information',
  'the board has',
  'it is informed',
  'pursuant to regulation',
  'in compliance with',
  'as per the',
  'please refer',
  'to be disclosed',
  'will be informed',
  'no specific',
  'general overview',
  'no new information',
];
const WEAK_TITLE_PHRASES = [
  'outcome of agm',
  'outcome of egm',
  'intimation',
  'update',
  'information',
  'disclosure',
  'announcement',
  'communication',
  'submission',
  'clarification',
];
const TITLE_INFO_RE =
  /(₹|\brs\.?\s*\d|\d+\s*(cr|lakh|%|mw|mva|tpa|mton|km|sq|units?)\b|\bq[1-4]\b|fye?\d{2,4}|\bfy\d{2,4}\b|\b\d{2,}\b)/i;

const hasSpecifics = (text) => TITLE_INFO_RE.test(text);

function titleInfoDensity(title) {
  if (TITLE_INFO_RE.test(title) && title.length > 30) return 'RICH';
  const t = title.toLowerCase();
  if (WEAK_TITLE_PHRASES.some((p) => t.includes(p)) || title.length < 25) return 'WEAK';
  return 'OK';
}

function qualityReviewInsights(notes) {
  const byCat = {};
  let total = 0;
  for (const [cid, co] of Object.entries(notes.companies || {})) {
    for (const n of co.notes || []) {
      if (n.type !== 'announcement') continue;
      if (n.significance === null || n.significance === '' || n.significance === 'routine')
        continue;
      const cat = categoryFromNote(n);
      const title = n.announcementTitle || '';
      const insight = n.insight || '';
      const sig = n.significance || '';
      const company = co.name || cid;
      total += 1;
      const b = (byCat[cat] ||= {
        samples: 0,
        weakTitles: [],
        genericBodies: [],
        noSpecifics: [],
        shortInsights: [],
      });
      b.samples += 1;
      if (titleInfoDensity(title) === 'WEAK') b.weakTitles.push(`${company}: "${title}"`);
      const phrases =
        cat !== 'investor_meet'
          ? GENERIC_PHRASES
          : GENERIC_PHRASES.filter((p) => p !== 'no upsi' && p !== 'no material information');
      const genericHits = phrases.filter((p) => insight.toLowerCase().includes(p)).length;
      if (genericHits >= 2)
        b.genericBodies.push(
          `${company} (${sig}): ${genericHits} generic phrase(s) — "${insight.slice(0, 120)}…"`
        );
      if (!hasSpecifics(insight) && insight.length > 20)
        b.noSpecifics.push(
          `${company} (${sig}): no hard numbers/₹/% found — "${insight.slice(0, 120)}…"`
        );
      if (insight.trim().length < 150 && (sig === 'high' || sig === 'medium'))
        b.shortInsights.push(`${company} (${sig}): only ${insight.trim().length} chars`);
    }
  }
  const overall = [];
  for (const b of Object.values(byCat)) {
    const n = b.samples;
    b.suggestions ||= [];
    if (b.weakTitles.length / n >= 0.4) {
      b.suggestions.push(
        `TITLES (${b.weakTitles.length}/${n}): titles lack key facts. Instruct Claude to front-load entity name + ₹ value/% + action verb — e.g. 'CRISIL upgrades outlook to Positive; limits enhanced to ₹600 Cr'. Weak examples: ${b.weakTitles.slice(0, 2).join('; ')}`
      );
    }
    if (b.genericBodies.length / n >= 0.3) {
      b.suggestions.push(
        `GENERIC BODY (${b.genericBodies.length}/${n}): insights contain filler phrases. Strengthen the template rule: 'DO NOT write sentences that merely restate that a disclosure was made — every sentence must carry a hard fact.' Examples: ${b.genericBodies
          .slice(0, 2)
          .map((x) => x.slice(0, 80))
          .join('; ')}`
      );
    }
    if (b.noSpecifics.length / n >= 0.4) {
      b.suggestions.push(
        `NO SPECIFICS (${b.noSpecifics.length}/${n}): insights missing numbers/₹/%. Add to template: 'Every insight MUST contain at least one hard fact (₹ amount / % / date / counterparty name).'`
      );
    }
    if (b.shortInsights.length / n >= 0.3) {
      b.suggestions.push(
        `SHORT INSIGHTS (${b.shortInsights.length}/${n}): high/medium insights are too brief. Template should require minimum 3 substantive sentences.`
      );
    }
  }
  if (total === 0)
    overall.push('No non-routine insights found for today — quality review skipped.');
  return { byCategory: byCat, overallSuggestions: overall, total };
}

const ALL_CATS = new Set([
  'order_book',
  'investor_meet',
  'shareholding_change',
  'credit_rating',
  'fundraise',
  'management_change',
  'results',
  'agm_egm',
  'regulatory',
  'capacity',
  'dividend',
  'acquisition',
  'buyback',
  'general',
]);

function qualityReviewCategorisation(notes) {
  const usedCats = new Set();
  const mismatches = [];
  const uncategorised = [];
  for (const [cid, co] of Object.entries(notes.companies || {})) {
    for (const n of co.notes || []) {
      if (n.type !== 'announcement') continue;
      if (n.significance === null || n.significance === '' || n.significance === 'routine')
        continue;
      const storedCat = n.category || '';
      const tagCat = categoryFromTags(n.tags || []);
      const company = co.name || cid;
      const title = n.announcementTitle || '';
      if (storedCat) usedCats.add(storedCat);
      if (tagCat) usedCats.add(tagCat);
      if (storedCat && tagCat && storedCat !== tagCat && tagCat !== 'general') {
        mismatches.push(
          `${company}: stored='${storedCat}' vs tags→'${tagCat}' | tags=${JSON.stringify(n.tags || [])} | title: "${title.slice(0, 60)}"`
        );
      }
      const effective = storedCat || tagCat;
      if (effective === 'general') {
        const desc = (n.announcementDescription || n.announcementTitle || '').slice(0, 120);
        uncategorised.push(`${company} (sig=${n.significance}): "${desc}"`);
      }
    }
  }
  const emptyCats = [...ALL_CATS].filter((c) => !usedCats.has(c) && c !== 'general').sort();
  const suggestions = [];
  if (mismatches.length) {
    suggestions.push(
      `CATEGORY MISMATCHES (${mismatches.length}): stored category from the insight prompt doesn't match tag-inferred category. Review whether the scheduled-task prompt is passing \`category\` correctly from fetch-announcements output, or whether CATEGORY_RULES needs new keywords.`
    );
  }
  if (uncategorised.length) {
    suggestions.push(
      `GENERAL FALLBACK (${uncategorised.length} today): these landed in 'general'. Review CATEGORY_RULES for missing keywords that could capture them: ${uncategorised.slice(0, 4).join('; ')}`
    );
  }
  if (emptyCats.length) {
    suggestions.push(
      `UNDER-REPRESENTED CATEGORIES today (zero hits): ${emptyCats.join(', ')}. Consider whether keyword coverage in CATEGORY_RULES is broad enough, especially if you hold companies that regularly file in these categories.`
    );
  }
  return { mismatches, uncategorised, emptyCats, suggestions };
}

function qualityReviewIgnored(target) {
  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(target.getDate()).padStart(2, '0');
  const logPath = `cache/ignored-announcements_${yyyy}${mm}${dd}.json`;

  const ignored = StorageService.readJson(logPath);
  if (!ignored) {
    return {
      ignored: [],
      potentialMisfilters: [],
      suggestions: [
        'No ignored log found — ensure watchlistInsights.js is updated to write to the events log.',
      ],
    };
  }
  const INFORMATIVE = [
    'rating',
    'upgrade',
    'downgrade',
    'order',
    'capex',
    'appointment',
    'resignation',
    'qip',
    'preferential',
    'amalgamation',
    'acquisition',
    'demerger',
    'penalty',
    'sebi',
    'cci',
    'nclt',
    'dividend',
    'buyback',
    'warrant',
    'ncd',
    'ipo',
    'open offer',
    'takeover',
    'rights issue',
  ];
  const potential = [];
  const kwCounts = {};
  for (const item of ignored) {
    const kw = item.matchedKeyword || '';
    kwCounts[kw] = (kwCounts[kw] || 0) + 1;
    const combined = `${(item.title || '').toLowerCase()} ${(item.description || '').toLowerCase()}`;
    if (INFORMATIVE.some((s) => combined.includes(s))) {
      potential.push(`${item.name || '?'} | kw='${kw}' | "${(item.title || '').slice(0, 80)}"`);
    }
  }
  const topKws = Object.entries(kwCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const suggestions = [];
  if (potential.length)
    suggestions.push(
      `POTENTIAL MIS-FILTERS (${potential.length}): ignored announcements contain informative signals — review whether these keywords are too broad. Top flagged: ${potential.slice(0, 5).join('; ')}`
    );
  if (topKws.length)
    suggestions.push(
      `TOP SUPPRESSED KEYWORDS today: ${topKws.map(([k, v]) => `'${k}' ×${v}`).join(', ')}. If any of these are over-suppressing, tighten the keyword (e.g. prefix/suffix anchor) in INSIGNIFICANT_KEYWORDS.`
    );
  if (!ignored.length)
    suggestions.push('No announcements were suppressed today (or log was not written).');
  return { ignored, potentialMisfilters: potential, topKeywords: topKws, suggestions };
}

function runQualityReview(notes, target) {
  return {
    insightQuality: qualityReviewInsights(notes),
    categorisation: qualityReviewCategorisation(notes),
    ignoredLog: qualityReviewIgnored(target),
  };
}

// ── Email ─────────────────────────────────────────────────────────────────────
const LABEL_COLOR = { STRONG: '#2f855a', MODERATE: '#38a169', WEAK: '#a0aec0', NOISE: '#dd6b20' };
const SECTOR_COLOR = {
  'sector-driven': '#dd6b20',
  'amplified-by-sector': '#d69e2e',
  'against-sector': '#2f855a',
  'stock-specific': '#2f855a',
  'in-line': '#718096',
  no_context: '#a0aec0',
};
const VERDICT_BADGE = {
  confirmed: '✅ confirmed',
  overrated: '🔴 over-rated',
  underrated: '🟠 under-rated',
  noise_move: '⚠️ noise move',
  soft: '🟡 soft',
  no_data: '— no data',
  moved_pending_delivery: '⏳ moved (delivery pending)',
  flat_pending_delivery: '⏳ flat (delivery pending)',
  confirmed_flat: '✅ flat (as expected)',
};
const signed = (x, dp) => `${x >= 0 ? '+' : ''}${x.toFixed(dp)}`;

function buildEmail(run, props, qr) {
  const rows = [...run.results].sort(
    (a, b) => Math.abs(b.live_return_1d || 0) - Math.abs(a.live_return_1d || 0)
  );
  const mkt = run.marketMedian1d;
  const mktS = mkt !== null && mkt !== undefined ? `${signed(mkt, 2)}%` : 'n/a';
  const parts = [
    `<p><b>${run.insightCount} insights validated</b> · ${run.scoredWithDelivery} delivery-confirmed` +
      (run.scoredLive
        ? ` · ${run.scoredLive} scored via live NSE quote (intraday, unconfirmed)`
        : '') +
      ` · market 1D median ${mktS} (n=${run.sectorUniverse || 0})` +
      (run.deliveryPending
        ? " · <span style='color:#dd6b20'>NSE bhavcopy not yet published — live-API reads below are provisional and may change at EOD</span>"
        : '') +
      '</p>',
    "<table style='border-collapse:collapse;font-size:13px' cellpadding='6'>",
    "<tr style='background:#f0f0f0;text-align:left'><th>Company</th><th>Sig</th><th>1D%</th><th>Deliv%</th><th>Vol×</th><th>Strength</th><th>Verdict</th><th>Sector (ind 1D)</th></tr>",
  ];
  for (const r of rows) {
    const s = r.structural || {};
    const sec = r.sector || {};
    const color = LABEL_COLOR[s.label] || '#718096';
    const secColor = SECTOR_COLOR[sec.label] || '#718096';
    const ret = r.live_return_1d;
    const retS = ret !== null && ret !== undefined ? signed(ret, 1) : '—';
    const ind1d = sec.industry_1d;
    const indS = typeof ind1d === 'number' ? ` (${signed(ind1d, 1)})` : '';
    parts.push(
      "<tr style='border-top:1px solid #ddd'>" +
        `<td><b>${stockscansLink(r.name, r.companyId, 'NSE')}</b><br><small>${(r.title || '').slice(0, 42)}</small></td>` +
        `<td>${r.significance}</td><td>${retS}</td>` +
        `<td>${s.deliv_per ?? '—'}</td><td>${s.vol_spike ?? '—'}</td>` +
        `<td style='color:${color};font-weight:bold'>${s.label || 'pending'}${s.provisional ? ' <small style="font-weight:normal;color:#dd6b20">(live)</small>' : ''}</td>` +
        `<td>${VERDICT_BADGE[r.verdict] || r.verdict}</td>` +
        `<td style='color:${secColor}'>${sec.label || '—'}${indS}</td></tr>`
    );
  }
  parts.push('</table>');
  parts.push('<h3>📈 Proposed insight-prompt refinements (review before applying)</h3><ul>');
  for (const p of props) parts.push(`<li>${p}</li>`);
  parts.push('</ul>');
  if (qr) parts.push(renderQualitySection(qr));
  parts.push("<hr style='border:none;border-top:1px solid #ddd;margin-top:16px'>");
  parts.push(
    "<p style='color:#999;font-size:11px'>Structural = delivery-backed (<a href='https://www.nseindia.com/market-data/equity-market-holidays-trading' style='color:#999'>NSE</a> DELIV_PER vs 20-day avg + volume spike). Rows marked '(live)' were scored from <a href='https://www.nseindia.com/get-quotes/equity?symbol=NIFTY' style='color:#999'>NSE's live per-symbol quote API</a> because today's <a href='https://www.nseindia.com/market-data/securities-available-for-trading' style='color:#999'>bhavcopy</a> hadn't published yet — these are intraday and provisional, and are excluded from the prompt-refinement learning stats below until the EOD bhavcopy confirms them. Sector column attributes the move vs its industry/sector/market 1D median. No stock is dropped — context for the refinement thesis. All proposals are logged to validation/proposals.md and NOT auto-applied.</p>"
  );
  return parts.join('\n');
}

function renderQualitySection(qr) {
  const parts = ['<h3>🔬 Insight Quality Review</h3>'];
  const iq = qr.insightQuality || {};
  const total = iq.total || 0;
  if (total) {
    parts.push(`<p><b>${total} non-routine insights reviewed</b></p>`);
    parts.push(
      "<table style='border-collapse:collapse;font-size:12px;width:100%' cellpadding='5'>"
    );
    parts.push(
      "<tr style='background:#f0f0f0'><th>Category</th><th>n</th><th>Weak Titles</th><th>Generic Body</th><th>No Specifics</th><th>Short</th></tr>"
    );
    for (const cat of Object.keys(iq.byCategory || {}).sort()) {
      const b = iq.byCategory[cat];
      const n = b.samples;
      const wt = (b.weakTitles || []).length;
      const gb = (b.genericBodies || []).length;
      const ns = (b.noSpecifics || []).length;
      const si = (b.shortInsights || []).length;
      const rowBg = wt || gb || ns ? '#fff3cd' : 'transparent';
      parts.push(
        `<tr style='border-top:1px solid #ddd;background:${rowBg}'><td><b>${cat}</b></td><td>${n}</td>` +
          `<td style='color:${wt ? '#c53030' : '#2f855a'}'>${wt}</td><td style='color:${gb ? '#c53030' : '#2f855a'}'>${gb}</td>` +
          `<td style='color:${ns ? '#dd6b20' : '#2f855a'}'>${ns}</td><td style='color:${si ? '#718096' : '#2f855a'}'>${si}</td></tr>`
      );
    }
    parts.push('</table>');
    let hasSug = false;
    for (const cat of Object.keys(iq.byCategory || {}).sort()) {
      for (const s of iq.byCategory[cat].suggestions || []) {
        if (!hasSug) {
          parts.push("<ul style='font-size:12px'>");
          hasSug = true;
        }
        parts.push(`<li><b>[${cat}]</b> ${s}</li>`);
      }
    }
    if (hasSug) parts.push('</ul>');
  } else {
    parts.push("<p style='color:#999'>No non-routine insights today — quality review skipped.</p>");
  }
  const cr = qr.categorisation || {};
  if ((cr.suggestions || []).length) {
    parts.push(
      "<h4 style='margin-top:12px'>📂 Categorisation Review</h4><ul style='font-size:12px'>"
    );
    for (const s of cr.suggestions) parts.push(`<li>${s}</li>`);
    parts.push('</ul>');
    if ((cr.mismatches || []).length) {
      parts.push(
        `<details><summary style='cursor:pointer;font-size:11px'>Category mismatches (${cr.mismatches.length})</summary><ul style='font-size:11px'>`
      );
      for (const mm of cr.mismatches) parts.push(`<li>${mm}</li>`);
      parts.push('</ul></details>');
    }
  }
  const irr = qr.ignoredLog || {};
  const ignoredCount = (irr.ignored || []).length;
  const mf = irr.potentialMisfilters || [];
  parts.push(
    `<h4 style='margin-top:12px'>🚫 Ignored Announcements Review (${ignoredCount} suppressed today)</h4>`
  );
  if ((irr.suggestions || []).length) {
    parts.push("<ul style='font-size:12px'>");
    for (const s of irr.suggestions) parts.push(`<li>${s}</li>`);
    parts.push('</ul>');
  }
  if (mf.length) {
    parts.push(
      `<details><summary style='cursor:pointer;font-size:11px'>Possible mis-filters (${mf.length})</summary><ul style='font-size:11px'>`
    );
    for (const f of mf.slice(0, 15)) parts.push(`<li>${f}</li>`);
    parts.push('</ul></details>');
  }
  return parts.join('\n');
}

async function sendEmail(html) {
  return sendHtmlEmail({
    subject: `🔎 Insight Validation — ${ist.nowIstHuman()}`,
    htmlBody: html,
    jobName: stockscans.http.jobName,
  });
}

// ── Commands ──────────────────────────────────────────────────────────────────
async function cmdRun(baselineDays = BASELINE_DAYS, sectorMcapFloor = SECTOR_MCAP_FLOOR) {
  const [notesFilename, notes] = latestNotesFile();
  if (!notesFilename) {
    process.stdout.write(JSON.stringify({ skipped: true, reason: 'no notes file found' }));
    return;
  }
  if (isAlreadyValidated(notesFilename)) {
    const led = loadLedger();
    const prior = Object.values(led.days || {})
      .filter((v) => v.notesFile === notesFilename)
      .sort((a, b) => (b.validatedAt || '').localeCompare(a.validatedAt || ''))[0];
    process.stdout.write(
      JSON.stringify({
        skipped: true,
        reason: 'already_validated',
        notesFile: notesFilename,
        previousValidation: {
          date: prior ? prior.validatedAt || '' : '',
          insightCount: prior ? prior.insightCount || 0 : 0,
          deliveryPending: prior ? prior.deliveryPending : null,
        },
      })
    );
    return;
  }
  const insights = insightsFromNotes(notes);
  const target = insightTargetDate(insights);
  const run = await runValidation(
    insights,
    target,
    { nse, stockscans },
    baselineDays,
    sectorMcapFloor
  );
  const led = updateLedger(run, notesFilename);
  const props = makeProposals(led);
  const qr = runQualityReview(notes, target);
  writeProposals(props, target, qr);

  // Gainers-signal HIGH-conviction D+2 follow-up validation — runs as part of the normal
  // daily flow (not just on-demand). Source date defaults to 2 trading days ago so D+2
  // data is available by the time this runs.
  let gainersRun = null;
  try {
    const gSourceDate = tradingDaysAgo(ist.istDate(), 2);
    gainersRun = await validateGainersPicks(gSourceDate);
    if (!gainersRun.skipped) upsertGainersLedger(gainersRun);
  } catch (e) {
    gainersRun = { skipped: true, reason: `error: ${e.message}` };
  }

  // Post-close thesis D+1 follow-up — third source, runs as part of the
  // normal daily flow. Source date is the PREVIOUS trading day, because D+1
  // (today) is the session being measured and its bhavcopy must already exist.
  let postCloseRun = null;
  let postCloseProps = [];
  try {
    const pcSourceDate = tradingDaysAgo(ist.istDate(), 1);
    postCloseRun = await validatePostCloseTheses(pcSourceDate);
    if (!postCloseRun.skipped) {
      savePostCloseLedger(postCloseRun.records);
      postCloseProps = postCloseProposals(loadPostCloseLedger());
    }
  } catch (e) {
    postCloseRun = { skipped: true, reason: `error: ${e.message}` };
  }

  const emailHtml =
    buildEmail(run, props, qr) +
    '\n' +
    renderGainersValidationSection(gainersRun) +
    '\n' +
    renderPostCloseValidationSection(postCloseRun, postCloseProps);
  const mail = await sendEmail(emailHtml);
  const qrSug =
    Object.values(qr.insightQuality.byCategory || {}).reduce(
      (s, b) => s + (b.suggestions || []).length,
      0
    ) +
    (qr.categorisation.suggestions || []).length +
    (qr.ignoredLog.suggestions || []).length;
  process.stdout.write(
    JSON.stringify({
      date: run.date,
      notesFile: notesFilename,
      insights: run.insightCount,
      deliveryConfirmed: run.scoredWithDelivery,
      deliveryLive: run.scoredLive || 0,
      deliveryPending: run.deliveryPending,
      proposals: props.length,
      qualitySuggestions: qrSug,
      email: mail,
      gainersValidation:
        gainersRun && !gainersRun.skipped
          ? {
              sourceDate: gainersRun.sourceDate,
              validationDate: gainersRun.validationDate,
              count: gainersRun.records.length,
            }
          : { skipped: true, reason: gainersRun ? gainersRun.reason : 'unknown' },
    })
  );
}

async function cmdValidateGainers(d) {
  const sourceDate = d
    ? new Date(Date.UTC(+d.slice(4), +d.slice(2, 4) - 1, +d.slice(0, 2)))
    : tradingDaysAgo(ist.istDate(), 2);
  const run = await validateGainersPicks(sourceDate);
  if (!run.skipped) upsertGainersLedger(run);
  process.stdout.write(JSON.stringify(run));
}

async function cmdFetchDelivery(d) {
  const day = d
    ? new Date(Date.UTC(+d.slice(4), +d.slice(2, 4) - 1, +d.slice(0, 2)))
    : ist.istDate();
  const dayUtc = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const csv = await fetchDeliveryCsv(dayUtc);
  if (!csv) {
    process.stdout.write(
      JSON.stringify({ date: dayUtc.toISOString().slice(0, 10), status: 'not_published' })
    );
    return;
  }
  const parsed = parseDelivery(csv);
  const sample = Object.fromEntries(Object.entries(parsed).slice(0, 2));
  process.stdout.write(
    JSON.stringify({
      date: dayUtc.toISOString().slice(0, 10),
      symbols: Object.keys(parsed).length,
      sample,
    })
  );
}

async function cmdScore(symbol) {
  const sym = symbol.toUpperCase();
  const target = new Date(
    Date.UTC(
      ist.istDate().getUTCFullYear(),
      ist.istDate().getUTCMonth(),
      ist.istDate().getUTCDate()
    )
  );
  const csv = await fetchDeliveryCsv(target);
  if (csv) {
    const day = parseDelivery(csv);
    if (day[sym]) {
      const base = await buildBaselines(new Set([sym]), target);
      const sig = structuralSignal(day[sym], base[sym] || {});
      process.stdout.write(
        JSON.stringify({
          symbol: sym,
          date: target.toISOString().slice(0, 10),
          source: 'bhavcopy',
          metrics: sig,
        })
      );
      return;
    }
  }
  // Today's bhavcopy isn't published (or doesn't list this symbol yet) — try NSE's live
  // per-symbol quote API before falling back to the most recent confirmed day, so `score`
  // reflects TODAY's intraday read rather than a stale prior day whenever possible.
  const live = await fetchLiveDeliveryForSymbols(new Set([sym]), nse, 1);
  if (live[sym]) {
    const base = await buildBaselines(new Set([sym]), target);
    const sig = structuralSignal({ ...live[sym], ret: 0 }, base[sym] || {});
    sig.provisional = true;
    process.stdout.write(
      JSON.stringify({
        symbol: sym,
        date: target.toISOString().slice(0, 10),
        source: 'nse_live_provisional',
        note: 'ret=0 placeholder — pass through live Stockscans 1D return in the real pipeline for an accurate conviction score',
        metrics: sig,
      })
    );
    return;
  }
  for (const d of recentTradingDays(target, 5)) {
    const prevCsv = await fetchDeliveryCsv(d);
    if (!prevCsv) continue;
    const day = parseDelivery(prevCsv);
    if (!day[sym]) continue;
    const base = await buildBaselines(new Set([sym]), d);
    const sig = structuralSignal(day[sym], base[sym] || {});
    process.stdout.write(
      JSON.stringify({
        symbol: sym,
        date: d.toISOString().slice(0, 10),
        source: 'bhavcopy_prior_day',
        metrics: sig,
      })
    );
    return;
  }
  process.stdout.write(
    JSON.stringify({ symbol: sym, status: 'not_found', date: target.toISOString().slice(0, 10) })
  );
}

function cmdShowLedger() {
  process.stdout.write(JSON.stringify(loadLedger(), null, 2));
}

/**
 * Debug/on-demand: run the post-close D+1 thesis validation for a given source
 * date (default: the previous trading day, matching what cmdRun does).
 * `sourceDate` is the day the announcements were FILED, not the day being
 * measured — the session measured is the next trading day after it.
 */
async function cmdValidatePostClose(sourceDateArg) {
  const sourceDate = sourceDateArg ? dateFromIso(sourceDateArg) : tradingDaysAgo(ist.istDate(), 1);
  const run = await validatePostCloseTheses(sourceDate);
  if (!run.skipped) savePostCloseLedger(run.records);
  const props = run.skipped ? [] : postCloseProposals(loadPostCloseLedger());
  process.stdout.write(JSON.stringify({ ...run, proposals: props }, null, 2));
}

const COMMANDS = {
  run: [cmdRun, 0],
  'fetch-delivery': [cmdFetchDelivery, 1],
  score: [cmdScore, 1],
  'show-ledger': [cmdShowLedger, 0],
  'validate-gainers': [cmdValidateGainers, 1],
  'validate-post-close': [cmdValidatePostClose, 1],
};

async function runCli(argv) {
  const cmd = argv[0];
  if (!cmd || !COMMANDS[cmd]) {
    process.stdout.write(
      `Usage: insightValidator.js <command> [args]\nCommands: ${Object.keys(COMMANDS).join(', ')}\n`
    );
    process.exit(1);
  }
  const [fn, n] = COMMANDS[cmd];
  const args = n ? argv.slice(1, 1 + n) : [];
  // `run` also accepts optional named flags (default = today's hardcoded values, so
  // omitting them is identical to before these existed):
  //   --baseline-days <n>        (default 20)
  //   --sector-mcap-floor <cr>   (default 300)
  if (cmd === 'run') {
    const baselineDaysRaw = argValue('--baseline-days', argv);
    const sectorMcapFloorRaw = argValue('--sector-mcap-floor', argv);
    const baselineDays = baselineDaysRaw === null ? BASELINE_DAYS : Number(baselineDaysRaw);
    const sectorMcapFloor =
      sectorMcapFloorRaw === null ? SECTOR_MCAP_FLOOR : Number(sectorMcapFloorRaw);
    if (!Number.isFinite(baselineDays) || baselineDays <= 0) {
      throw new Error(`--baseline-days must be a positive number, got "${baselineDaysRaw}"`);
    }
    if (!Number.isFinite(sectorMcapFloor) || sectorMcapFloor <= 0) {
      throw new Error(`--sector-mcap-floor must be a positive number, got "${sectorMcapFloorRaw}"`);
    }
    args.push(baselineDays, sectorMcapFloor);
  }
  try {
    await fn(...args);
  } catch (e) {
    process.stderr.write(JSON.stringify({ error: e.message, command: cmd }));
    process.exit(1);
  }
}

module.exports = {
  toSymbol,
  ddmmyyyy,
  parseDelivery,
  recentTradingDays,
  structuralSignal,
  verdict,
  sectorAttribution,
  median,
  categoryFromTags,
  insightsFromNotes,
  makeProposals,
  titleInfoDensity,
  qualityReviewInsights,
  qualityReviewCategorisation,
  fetchLiveDeliveryForSymbols,
  nextTradingDays,
  tradingDaysAgo,
  validateGainersPicks,
  upsertGainersLedger,
  computeOutcomeStats,
  runCli,
  runValidation,
  fetchSectorContext,
  BASELINE_DAYS,
  SECTOR_MCAP_FLOOR,
};

if (require.main === module) {
  const { runMainWithFailureReport } = require('./lib/jobFailureTracker');
  runMainWithFailureReport('watchlist-insight-validation-stockmarket', async (jobName) => {
    stockscans.setJobName(jobName);
    await runCli(process.argv.slice(2));
  });
}
