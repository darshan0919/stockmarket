#!/usr/bin/env node
'use strict';

/**
 * taEntrySignalsDaily.js — Daily Zero-LLM TA Entry Signals & Actionable Email Job.
 *
 * Scans active `signal-ledger` leaders (`E0-candidate`, `E1-base-breakout`, `E2-pullback`)
 * unioned with recent `gainer` (`DG`), `volume-rocket` (`VR`), and `weekly_gainer` (`WG`)
 * events against local `data/ohlcv-corpus/` shards using `lib/taEntryTactics.js`.
 *
 * Enriches each evaluated setup with:
 *   - Stock RS (`evidence.rs` from `signal-ledger`)
 *   - Sector / Industry RS (`S1`/`S2` LEAD, `S4` CROWD, `X4` ROLL from `signal-ledger` + `companies.json`)
 *   - Monthly Gainer flag (`MG` when 21-bar return >= 20% computed from OHLCV)
 *
 * Usage:
 *   yarn ta-entry-signals-daily [--no-email] [--save] [--limit N] [--universe ledger|all] [--env-file path]
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { sendHtmlEmail } = require('@stock/cloud-utils');
const { StorageService } = require('@stock/cloud-utils');
const db = require('./lib/db');
const { loadEnv, argValue, hasFlag } = require('./lib/env');
const { istDate } = require('./lib/ist');
const { CORPUS_REL_DIR, syncBhavcopyCorpus } = require('./lib/ohlcvCorpus');
const signalLedger = require('./lib/signalLedger');
const taxonomy = require('./lib/announcementTaxonomy');
const { evaluateFullEntry, evaluateRegimeGate } = require('./lib/taEntryTactics');
const { loadMtfRiskZones, getMtfRiskForTicker } = require('./lib/mtfRiskDashboard');

const CREATOR = 'ta-entry-signals-daily';
const DEFAULT_SIGNAL_IDS = new Set(['E1-base-breakout', 'E2-pullback', 'E0-candidate']);
const SECTOR_SIGNAL_IDS = new Set([
  'S1-sector-cluster',
  'S2-sector-rs-rising',
  'S4-sector-lifecycle-crowding',
  'X4-sector-rs-rollover',
]);
const SECTOR_RANK = { LEAD: 3, NONE: 2, CROWD: 1, ROLL: 0 };

/**
 * Escape HTML special characters for safe email rendering.
 * @param {unknown} v
 * @returns {string}
 */
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Normalize raw corpus/candle row arrays to ascending `[date, o, h, l, c, v]`.
 * @param {Array} rows
 * @returns {Array<[string, number, number, number, number, number]>}
 */
function normalizeCandles(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((c) =>
      Array.isArray(c)
        ? [String(c[0]), Number(c[1]), Number(c[2]), Number(c[3]), Number(c[4]), Number(c[5] ?? 0)]
        : [
            String(c.date || c.d || ''),
            Number(c.open ?? c.o),
            Number(c.high ?? c.h),
            Number(c.low ?? c.l),
            Number(c.close ?? c.c),
            Number(c.volume ?? c.v ?? 0),
          ]
    )
    .filter((c) => c[0] && Number.isFinite(c[4]))
    .sort((a, b) => a[0].localeCompare(b[0]));
}

/**
 * Compute sector badge (`LEAD`/`CROWD`/`ROLL`/`NONE`) from active sector signalIds.
 * @param {string[]} sigs
 * @returns {'LEAD'|'CROWD'|'ROLL'|'NONE'}
 */
function deriveSectorStatus(sigs = []) {
  if (sigs.includes('X4-sector-rs-rollover')) return 'ROLL';
  if (sigs.includes('S4-sector-lifecycle-crowding')) return 'CROWD';
  if (sigs.includes('S1-sector-cluster') || sigs.includes('S2-sector-rs-rising')) return 'LEAD';
  return 'NONE';
}

/**
 * Collect active market regime signals, E0/E1/E2 company candidates + RS, and sector signals.
 * @param {Array<Object>} activeRows
 * @returns {{
 *   activeMarketSignals: string[],
 *   candidateIds: Set<string>,
 *   sourceByTicker: Map<string, string[]>,
 *   rsByTicker: Map<string, number>,
 *   sectorSignalsByIndustry: Map<string, string[]>
 * }}
 */
function selectCandidatesFromLedger(activeRows = []) {
  const activeMarketSignals = [];
  const candidateIds = new Set();
  const sourceByTicker = new Map();
  const rsByTicker = new Map();
  const sectorSignalsByIndustry = new Map();

  for (const row of activeRows) {
    if (!row || !row.signalId) continue;
    if (row.entityType === 'market') {
      if (!activeMarketSignals.includes(row.signalId)) activeMarketSignals.push(row.signalId);
      continue;
    }
    if (row.entityType === 'sector' && SECTOR_SIGNAL_IDS.has(row.signalId)) {
      const ind = String(row.entityId || '')
        .trim()
        .toLowerCase();
      if (!ind) continue;
      const list = sectorSignalsByIndustry.get(ind) || [];
      if (!list.includes(row.signalId)) list.push(row.signalId);
      sectorSignalsByIndustry.set(ind, list);
      continue;
    }
    if (row.entityType === 'company' && DEFAULT_SIGNAL_IDS.has(row.signalId)) {
      const id = row.entityId || row.companyId || row.ticker;
      if (!id) continue;
      candidateIds.add(id);
      const list = sourceByTicker.get(id) || [];
      if (!list.includes(row.signalId)) list.push(row.signalId);
      sourceByTicker.set(id, list);
      const rsVal = Number(row.evidence?.rs);
      if (Number.isFinite(rsVal)) rsByTicker.set(id, rsVal);
    }
  }

  return {
    activeMarketSignals,
    candidateIds,
    sourceByTicker,
    rsByTicker,
    sectorSignalsByIndustry,
  };
}

/**
 * Union recent `gainer` (`DG`), `volume-rocket` (`VR`), and `weekly_gainer` (`WG`) events
 * into the candidate set and source tags.
 * @param {Set<string>} candidateIds
 * @param {Map<string, string[]>} sourceByTicker
 * @param {Array<{ type: string, tag: string, maxAgeDays: number }>} [streams]
 * @param {Date} [nowDate]
 * @returns {{ addedFromEvents: number, eventCounts: Record<string, number> }}
 */
function mergeEventCandidates(
  candidateIds,
  sourceByTicker,
  streams = [
    { type: 'gainer', tag: 'DG', maxAgeDays: 14 },
    { type: 'volume-rocket', tag: 'VR', maxAgeDays: 14 },
    { type: 'weekly_gainer', tag: 'WG', maxAgeDays: 45 },
  ],
  nowDate = istDate()
) {
  let addedFromEvents = 0;
  const eventCounts = {};
  for (const s of streams) {
    eventCounts[s.tag] = 0;
    const cutoff = new Date(nowDate.getTime() - s.maxAgeDays * 86400000).toISOString().slice(0, 10);
    let rows = [];
    try {
      rows = db.find('events', { type: s.type });
    } catch {
      rows = [];
    }
    for (const r of rows) {
      if (!r || !r.companyId) continue;
      if (String(r.date || '') < cutoff) continue;
      const id = r.companyId;
      eventCounts[s.tag]++;
      if (!candidateIds.has(id)) {
        candidateIds.add(id);
        addedFromEvents++;
      }
      const list = sourceByTicker.get(id) || [];
      if (!list.includes(s.tag)) list.push(s.tag);
      sourceByTicker.set(id, list);
    }
  }
  return { addedFromEvents, eventCounts };
}

/**
 * Build a lowercase `companyId -> industry/sector` lookup map from `companies.json`.
 * @returns {Map<string, string>}
 */
function loadCompanyIndustryMap() {
  const map = new Map();
  try {
    const companies = db.find('companies', {});
    for (const c of companies) {
      if (!c || !c.id) continue;
      const ind = c.industry || c.sector;
      if (ind) map.set(c.id, String(ind).trim());
    }
  } catch {
    // non-fatal if companies.json unavailable
  }
  return map;
}

const CATALYST_REPORT_TYPES = Object.freeze([
  { type: 'rerating-catalysts', label: 'Rerating Catalysts' },
  { type: 'weekly-gainers-trigger-research', label: 'Weekly Gainer Research' },
  { type: 'gainers-trigger-research', label: 'Daily Gainer Research' },
  { type: 'volume-rocketing-trigger-research', label: 'Vol Surge Research' },
]);

/**
 * Load the freshest synthesized `rerating-catalysts` brief cards from
 * `data/cache/rerating-catalysts/briefs/*.json` (same cache as `daily-gainers-signal`),
 * and attach report-index summaries as fallback for tickers without a brief card yet.
 * @returns {Map<string, Object>}
 */
function loadCatalystSummaries() {
  const byTicker = new Map();

  // 1. Primary: structured rerating-catalysts brief cards (brief_cache.js store)
  const briefsDir = path.join(db.dataRoot(), 'cache', 'rerating-catalysts', 'briefs');
  if (fs.existsSync(briefsDir)) {
    for (const file of fs.readdirSync(briefsDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const b = JSON.parse(fs.readFileSync(path.join(briefsDir, file), 'utf8'));
        const id = b && b.companyId;
        if (!id) continue;
        byTicker.set(id, {
          kind: 'brief',
          label: 'Rerating Catalysts Brief',
          date: String(b.asOf || b.date || b.generatedAt || '').slice(0, 10),
          jCurveTag: b.jCurveTag || null,
          jCurveReason: b.jCurveReason || null,
          reratingPhase: b.reratingPhase || null,
          thesis: b.thesis || null,
          summary: b.thesis || b.jCurveReason || '',
          catalysts: Array.isArray(b.catalysts) ? b.catalysts : [],
          spentFlags: Array.isArray(b.spentFlags) ? b.spentFlags : [],
          fakeFlags: Array.isArray(b.fakeFlags) ? b.fakeFlags : [],
        });
      } catch {
        // skip unreadable brief file
      }
    }
  }

  // 2. Fallback: freshest non-empty reports.json index summary
  for (const cfg of CATALYST_REPORT_TYPES) {
    let rows = [];
    try {
      rows = db.find('reports', { type: cfg.type });
    } catch {
      rows = [];
    }
    rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    for (const r of rows) {
      if (!r || !r.companyId || byTicker.has(r.companyId)) continue;
      const summary = String(r.summary || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!summary) continue;
      byTicker.set(r.companyId, {
        kind: 'summary',
        label: cfg.label,
        date: String(r.date || ''),
        summary,
      });
    }
  }
  return byTicker;
}

/**
 * Stream `data/ohlcv-corpus/shard_*.jsonl` one file at a time (bounded memory) and evaluate targets.
 * @param {{
 *   candidateIds: Set<string>|null,
 *   activeMarketSignals: string[],
 *   sourceByTicker: Map<string, string[]>,
 *   rsByTicker?: Map<string, number>,
 *   sectorSignalsByIndustry?: Map<string, string[]>,
 *   industryByTicker?: Map<string, string>,
 *   catalystByTicker?: Map<string, { label: string, date: string, summary: string }>,
 *   limit?: number|null,
 *   corpusDir?: string
 * }} opts
 * @returns {Promise<{ scanned: number, evaluated: number, asOfDate: string|null, results: Array<Object> }>}
 */
async function scanCorpus({
  candidateIds,
  activeMarketSignals,
  sourceByTicker,
  rsByTicker = new Map(),
  sectorSignalsByIndustry = new Map(),
  industryByTicker = new Map(),
  catalystByTicker = new Map(),
  limit = null,
  corpusDir = path.join(db.dataRoot(), CORPUS_REL_DIR),
}) {
  if (!fs.existsSync(corpusDir)) {
    throw new Error(`OHLCV corpus directory not found: ${corpusDir}`);
  }
  StorageService.init();
  const mtfZones = loadMtfRiskZones(StorageService);
  const shardFiles = fs
    .readdirSync(corpusDir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort();

  const seen = new Set();
  const results = [];
  let scanned = 0;
  let asOfDate = null;

  for (const file of shardFiles) {
    if (limit && results.length >= limit) break;
    const rl = readline.createInterface({
      input: fs.createReadStream(path.join(corpusDir, file)),
      crlfDelay: Infinity,
    });

    for await (const line of rl) {
      if (!line) continue;
      if (limit && results.length >= limit) break;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      const ticker = rec && (rec.ticker || rec.companyId || rec.id);
      if (!ticker || seen.has(ticker)) continue;
      if (candidateIds && !candidateIds.has(ticker)) continue;

      seen.add(ticker);
      scanned++;
      const candles = normalizeCandles(rec.prices || rec.candles || rec.rows);
      if (candles.length < 60) continue;

      const rs = rsByTicker.has(ticker) ? rsByTicker.get(ticker) : null;
      const evalRes = evaluateFullEntry(candles, { rs }, activeMarketSignals);
      if (evalRes.asOfDate && (!asOfDate || evalRes.asOfDate > asOfDate)) {
        asOfDate = evalRes.asOfDate;
      }

      // Compute 21-bar monthly return (MG flag when >= 20%) directly from OHLCV
      const lastClose = candles[candles.length - 1][4];
      const close21 = candles[candles.length - 22]?.[4];
      const ret21dPct =
        close21 > 0 ? Math.round(((lastClose - close21) / close21) * 1000) / 10 : null;
      const sources = [...(sourceByTicker.get(ticker) || [])];
      if (ret21dPct != null && ret21dPct >= 20 && !sources.includes('MG')) sources.push('MG');

      const industry = industryByTicker.get(ticker) || null;
      const sectorSignals = industry
        ? sectorSignalsByIndustry.get(industry.toLowerCase()) || []
        : [];
      const sectorStatus = deriveSectorStatus(sectorSignals);

      results.push({
        companyId: ticker,
        mcapCr: Number.isFinite(Number(rec.mcapCr)) ? Number(rec.mcapCr) : null,
        rs,
        industry,
        sectorSignals,
        sectorStatus,
        ret21dPct,
        catalyst: catalystByTicker.get(ticker) || null,
        mtfRisk: getMtfRiskForTicker(ticker, mtfZones),
        ledgerSignals: sources,
        ...evalRes,
      });
    }
  }

  return { scanned, evaluated: results.length, asOfDate, results };
}

/**
 * Bucket evaluated entries by verdict and sort by tactics, leading sector, RS, and tight SL.
 * @param {Array<Object>} results
 * @returns {{ ENTER: Array<Object>, PILOT: Array<Object>, 'WATCH-ALERT': Array<Object>, 'EXTENDED-WAIT': Array<Object>, 'STAND-ASIDE-REGIME': Array<Object>, AVOID: Array<Object> }}
 */
function bucketResults(results) {
  const buckets = {
    ENTER: [],
    PILOT: [],
    'WATCH-ALERT': [],
    'EXTENDED-WAIT': [],
    'STAND-ASIDE-REGIME': [],
    AVOID: [],
  };
  for (const r of results) {
    const key = buckets[r.verdict] ? r.verdict : 'AVOID';
    buckets[key].push(r);
  }
  const byQuality = (a, b) => {
    const tA = (a.triggeredCodes || a.activeTactics || []).length;
    const tB = (b.triggeredCodes || b.activeTactics || []).length;
    if (tB !== tA) return tB - tA;
    const sA = SECTOR_RANK[a.sectorStatus || 'NONE'] ?? 2;
    const sB = SECTOR_RANK[b.sectorStatus || 'NONE'] ?? 2;
    if (sB !== sA) return sB - sA;
    const rA = a.rs ?? -1;
    const rB = b.rs ?? -1;
    if (rB !== rA) return rB - rA;
    const slA = a.risk?.slPct ?? a.gate4?.slPct ?? 99;
    const slB = b.risk?.slPct ?? b.gate4?.slPct ?? 99;
    return slA - slB;
  };
  for (const k of Object.keys(buckets)) buckets[k].sort(byQuality);
  return buckets;
}

const SOURCE_LABELS = Object.freeze({
  'E1-base-breakout': 'Breakout',
  'E2-pullback': 'Pullback',
  'E0-candidate': 'Leader',
  DG: '1D Gainer',
  WG: '1W Gainer',
  VR: 'Vol Surge',
  MG: '1M +20%',
});

const TACTIC_LABELS = Object.freeze({
  E1: 'Breakout',
  E2: 'Pullback',
  E3: 'Shakeout',
  E4: 'Burst / EP',
  E5: 'Gap Fill',
  E6: 'Tight Coil',
});

const TONES = Object.freeze({
  pos: 'background:#dcfce7;color:#166534;font-weight:600;',
  warn: 'background:#fef9c3;color:#854d0e;font-weight:600;',
  neg: 'background:#fee2e2;color:#991b1b;font-weight:600;',
  info: 'background:#dbeafe;color:#1e40af;font-weight:600;',
});

/**
 * Sentiment style helpers for scannable table cells.
 * @param {string|null|undefined} sectorStatus
 * @returns {string}
 */
function sectorTone(sectorStatus) {
  if (sectorStatus === 'LEAD') return TONES.pos;
  if (sectorStatus === 'CROWD') return TONES.warn;
  if (sectorStatus === 'ROLL') return TONES.neg;
  return '';
}

function rsTone(rs) {
  if (rs == null) return '';
  if (rs >= 90) return TONES.pos;
  if (rs >= 70) return TONES.info;
  return TONES.warn;
}

function slTone(slPct) {
  if (slPct == null) return '';
  if (slPct <= 4) return TONES.pos;
  if (slPct <= 7) return TONES.warn;
  return TONES.neg;
}

function rsiTone(rsi) {
  if (rsi == null) return '';
  if (rsi >= 55 && rsi <= 72) return TONES.pos;
  if (rsi > 75 || rsi < 45) return TONES.neg;
  return TONES.warn;
}

function vduTone(vdu) {
  if (vdu == null) return '';
  if (vdu <= 0.75) return TONES.pos;
  if (vdu >= 1.5) return TONES.info;
  return '';
}

function tacticTone(codes = []) {
  if (!codes.length) return '';
  if (codes.some((c) => c === 'E1' || c === 'E3' || c === 'E4')) return TONES.pos;
  return TONES.info;
}

/**
 * User-friendly label for sector / industry relative strength.
 * @param {Object} r
 * @returns {string}
 */
function formatSectorCell(r) {
  if (r.sectorStatus === 'ROLL') return 'Rolling Over';
  if (r.sectorStatus === 'CROWD') return 'Crowded';
  if (r.sectorStatus === 'LEAD') {
    const sigs = r.sectorSignals || [];
    if (sigs.includes('S1-sector-cluster') && sigs.includes('S2-sector-rs-rising')) {
      return 'Leading (Cluster + RS↑)';
    }
    return sigs.includes('S1-sector-cluster') ? 'Leading (Cluster)' : 'Leading (RS↑)';
  }
  return '—';
}

/**
 * User-friendly source tags (`Breakout`, `1D Gainer`, `Vol Surge`, `1M +20%`).
 * @param {string[]} sources
 * @returns {string}
 */
function formatSources(sources = []) {
  return sources.map((s) => SOURCE_LABELS[s] || s).join(', ');
}

/**
 * User-friendly tactic labels (`Shakeout`, `Breakout`, `Burst / EP`).
 * @param {string[]} codes
 * @returns {string}
 */
function formatTactics(codes = []) {
  return codes.map((c) => TACTIC_LABELS[c] || c).join(', ');
}

/**
 * Incrementally fetch recent Stockscans announcements for high-priority `ENTER`/`PILOT`
 * tickers and attach filings published AFTER each ticker's cached catalyst report date.
 * Non-fatal if Stockscans auth is unavailable.
 * @param {Array<Object>} priorityRows
 * @param {{ skipFilings?: boolean, nowDate?: Date, fetchFn?: Function }} [opts]
 * @returns {Promise<{ checked: number, withNewFilings: number, tickersToRefresh: string[], error?: string }>}
 */
async function refreshCatalystFilings(
  priorityRows = [],
  { skipFilings = false, nowDate = istDate(), fetchFn = null } = {}
) {
  if (skipFilings || !priorityRows.length) {
    return { checked: 0, withNewFilings: 0, tickersToRefresh: [] };
  }
  const ids = [...new Set(priorityRows.map((r) => r.companyId).filter(Boolean))];
  const fallbackSince = new Date(nowDate.getTime() - 30 * 86400000).toISOString().slice(0, 10);

  let items = [];
  const cutoffById = new Map();
  for (const r of priorityRows) {
    if (r && r.companyId) cutoffById.set(r.companyId, r.catalyst?.date || fallbackSince);
  }

  try {
    if (fetchFn) {
      items = await fetchFn(ids);
    } else {
      const { stockscans } = require('@stock/api');
      // Stockscans caps each response at 30 rows TOTAL regardless of companyIds length,
      // so fetch per ticker and paginate until we pass that ticker's cutoff date.
      const CONCURRENCY = 5;
      let idx = 0;
      const worker = async () => {
        while (idx < ids.length) {
          const id = ids[idx++];
          const cutoff = cutoffById.get(id) || fallbackSince;
          let offset = 0;
          while (offset < 300) {
            const res = await stockscans.announcements([id], offset);
            const batch =
              res && Array.isArray(res.companyAnnouncements) ? res.companyAnnouncements : [];
            if (!batch.length) break;
            items.push(...batch);
            const oldestDate = batch.reduce(
              (min, a) => (!min || String(a.date || '') < min ? String(a.date || '') : min),
              ''
            );
            if (batch.length < 30 || (oldestDate && oldestDate <= cutoff)) break;
            offset += 30;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, () => worker()));
    }
  } catch (err) {
    console.error(`[ta-entry] Stockscans filing delta check skipped: ${err.message}`);
    return { checked: 0, withNewFilings: 0, tickersToRefresh: [], error: err.message };
  }

  const byId = new Map();
  for (const a of items) {
    if (!a || !a.companyId) continue;
    const list = byId.get(a.companyId) || [];
    list.push(a);
    byId.set(a.companyId, list);
  }

  let withNewFilings = 0;
  let filteredOutRoutine = 0;
  const tickersToRefresh = [];
  for (const r of priorityRows) {
    const cutoff = r.catalyst?.date || fallbackSince;
    const seenKeys = new Set();
    const fresh = [];
    for (const a of byId.get(r.companyId) || []) {
      if (String(a.date || '') <= cutoff) continue;
      const key = `${a.date}|${a.ssUrl || a.title}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const strength = a.strength || taxonomy.announcementStrength(a);
      if (strength === 'ROUTINE') {
        filteredOutRoutine++;
        continue;
      }
      const category = a.category || taxonomy.categoriseAnnouncement(a);
      fresh.push({
        date: String(a.date || ''),
        title: String(a.title || '').trim(),
        description: String(a.description || '').trim(),
        ssUrl: a.ssUrl || null,
        strength,
        category,
        categoryLabel: taxonomy.CATEGORY_LABELS?.[category] || category,
      });
    }
    fresh.sort((a, b) => {
      if (a.strength !== b.strength) return a.strength === 'STRONG' ? -1 : 1;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    r.newFilings = fresh;
    r.needsCatalystRefresh = fresh.length > 0;
    if (fresh.length > 0) {
      withNewFilings++;
      tickersToRefresh.push(r.companyId);
    }
  }

  return { checked: ids.length, withNewFilings, filteredOutRoutine, tickersToRefresh };
}

/**
 * Compact, Gmail-safe catalyst status cell (never auto-expands in Gmail).
 * @param {Object} r
 * @returns {string}
 */
function formatCatalystBadge(r) {
  const newCount = (r.newFilings || []).length;
  const cat = r.catalyst;
  if (newCount > 0) {
    return `<span style="background:#fef9c3;color:#854d0e;padding:2px 6px;border-radius:4px;font-weight:600;font-size:11px;">+${newCount} New</span>`;
  }
  if (cat) {
    const shortDate = String(cat.date || '').slice(5); // MM-DD
    return `<span style="background:#f3f4f6;color:#374151;padding:2px 6px;border-radius:4px;font-size:11px;">${esc(shortDate || 'Cached')}</span>`;
  }
  return '—';
}

/**
 * Render one HTML table section for a verdict bucket (Gmail-safe, compact rows).
 * @param {string} title
 * @param {string} color
 * @param {Array<Object>} rows
 * @param {number} maxRows
 * @returns {string}
 */
function renderBucketTable(title, color, rows, maxRows = 25) {
  if (!rows.length) return '';
  const shown = rows.slice(0, maxRows);
  const trs = shown
    .map((r) => {
      const codes = r.triggeredCodes || r.activeTactics || [];
      const tactics = formatTactics(codes) || '—';
      const entry = r.close != null ? `₹${r.close.toFixed(1)}` : '—';
      const slPrice = r.risk?.suggestedStop ?? r.gate4?.slPrice ?? null;
      const slPct = r.risk?.slPct ?? r.gate4?.slPct ?? null;
      const sl = slPrice != null && slPct != null ? `₹${slPrice.toFixed(1)} (${slPct}%)` : '—';
      const sizeVal = r.risk?.maxPosPctFor1PctRisk ?? r.gate4?.positionSizePct ?? null;
      const size = sizeVal != null ? `${sizeVal}%` : '—';
      const rs = r.rs != null ? `${Math.round(r.rs)}` : '—';
      const vduVal = r.baseQuality?.vduRatio ?? r.gate2?.vduRatio ?? null;
      const vdu = vduVal != null ? `${vduVal}x` : '—';
      const rsiVal = r.metrics?.rsi14 ?? r.gate1?.rsi14 ?? null;
      const rsi = rsiVal != null ? `${Math.round(rsiVal)}` : '—';
      const src = formatSources(r.ledgerSignals) || '—';
      const stockUrl = `https://www.stockscans.in/company/${encodeURIComponent(r.companyId)}`;
      const label = String(r.companyId || '').replace(/^(NSE|BSE):/, '');
      const mtfBadge = r.mtfRisk
        ? `<a href="https://mtf-risk.vercel.app" target="_blank" rel="noopener" style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700;text-decoration:none;${
            r.mtfRisk.zone === 'DOUBLE_CROWD' || r.mtfRisk.zone === 'EXTREME_MTF'
              ? 'background:#fee2e2;color:#991b1b;'
              : 'background:#fef9c3;color:#854d0e;'
          }">${esc(r.mtfRisk.zone.replace('_', ' '))} ${r.mtfRisk.mtfPctMcap}%</a>`
        : '—';
      return `<tr>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;font-weight:600;"><a href="${esc(stockUrl)}" style="color:#1d4ed8;text-decoration:none;" target="_blank" rel="noopener">${esc(label)}</a></td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;">${esc(src)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:center;${sectorTone(r.sectorStatus)}">${esc(formatSectorCell(r))}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;${rsTone(r.rs)}">${esc(rs)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;${tacticTone(codes)}">${esc(tactics)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(entry)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;${slTone(slPct)}">${esc(sl)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(size)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;${rsiTone(rsiVal)}">${esc(rsi)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:right;${vduTone(vduVal)}">${esc(vdu)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:center;">${formatCatalystBadge(r)}</td>
        <td style="padding:6px 6px;border-bottom:1px solid #e5e7eb;text-align:center;">${mtfBadge}</td>
      </tr>`;
    })
    .join('');

  const extra =
    rows.length > maxRows
      ? `<p style="font-size:12px;color:#6b7280;margin:4px 0 0;">Showing top ${maxRows} of ${rows.length}.</p>`
      : '';

  return `<section style="margin:18px 0;">
    <h2 style="font-size:15px;margin:0 0 8px;color:${color};">${esc(title)} (${rows.length})</h2>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead>
        <tr style="background:#f9fafb;color:#374151;text-align:left;">
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;">Ticker</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;">Found Via</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:center;">Industry Trend</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">RS</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;">Setup Trigger</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Close</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Stop Loss</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Max Size</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">RSI</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Vol Ratio</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:center;">Catalysts</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:center;">MTF Risk</th>
        </tr>
      </thead>
      <tbody>${trs}</tbody>
    </table>
    ${extra}
  </section>`;
}

/**
 * Render an interactive HTML dashboard where catalyst details collapse/expand on click
 * in every browser (avoiding Gmail's `<details>` limitation).
 * @param {{ asOfDate: string, regime: Object, buckets: Object, evaluated: number, universeLabel: string, filingStats: Object }} payload
 * @returns {string}
 */
function renderDashboardHtml({ asOfDate, regime, buckets, evaluated, universeLabel, filingStats }) {
  const allRows = [
    ...buckets.ENTER,
    ...buckets.PILOT,
    ...buckets['WATCH-ALERT'].slice(0, 40),
    ...buckets['EXTENDED-WAIT'].slice(0, 20),
  ];
  const dataJson = JSON.stringify(
    allRows.map((r) => ({
      companyId: r.companyId,
      label: String(r.companyId || '').replace(/^(NSE|BSE):/, ''),
      verdict: r.verdict,
      sources: formatSources(r.ledgerSignals) || '—',
      sectorStatus: r.sectorStatus || 'NONE',
      sectorLabel: formatSectorCell(r),
      rs: r.rs != null ? Math.round(r.rs) : null,
      tactics: formatTactics(r.triggeredCodes || r.activeTactics || []) || '—',
      tacticCodes: r.triggeredCodes || r.activeTactics || [],
      close: r.close,
      slPrice: r.risk?.suggestedStop ?? null,
      slPct: r.risk?.slPct ?? null,
      sizePct: r.risk?.maxPosPctFor1PctRisk ?? null,
      rsi: r.metrics?.rsi14 != null ? Math.round(r.metrics.rsi14) : null,
      vdu: r.baseQuality?.vduRatio ?? null,
      catalyst: r.catalyst || null,
      mtfRisk: r.mtfRisk || null,
      newFilingCount: (r.newFilings || []).length,
      url: `https://www.stockscans.in/company/${encodeURIComponent(r.companyId)}`,
    }))
  ).replace(/</g, '\\u003c');

  const regimeColor =
    regime.gate === 'RED' ? '#991b1b' : regime.gate === 'YELLOW' ? '#92400e' : '#166534';
  const regimeBg =
    regime.gate === 'RED' ? '#fef2f2' : regime.gate === 'YELLOW' ? '#fffbeb' : '#f0fdf4';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TA Entry Signals — ${esc(asOfDate)}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f8fafc;color:#111827;margin:0;padding:20px;}
  .wrap{max-width:1180px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:20px 24px;box-shadow:0 1px 3px rgba(0,0,0,.04);}
  h1{font-size:20px;margin:0 0 8px;}
  .banner{background:${regimeBg};border-left:4px solid ${regimeColor};padding:10px 14px;border-radius:4px;font-size:13px;margin:10px 0 16px;}
  .filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px;}
  .btn{border:1px solid #d1d5db;background:#fff;color:#374151;padding:6px 12px;border-radius:6px;font-size:12.5px;cursor:pointer;font-weight:600;}
  .btn.active{background:#111827;color:#fff;border-color:#111827;}
  input.q{padding:6px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:12.5px;min-width:200px;margin-left:auto;}
  table{width:100%;border-collapse:collapse;font-size:12.5px;}
  th{background:#f3f4f6;color:#374151;padding:8px 8px;border-bottom:2px solid #d1d5db;text-align:left;position:sticky;top:0;}
  td{padding:7px 8px;border-bottom:1px solid #e5e7eb;}
  .r{text-align:right;} .c{text-align:center;}
  .pos{background:#dcfce7;color:#166534;font-weight:600;}
  .warn{background:#fef9c3;color:#854d0e;font-weight:600;}
  .neg{background:#fee2e2;color:#991b1b;font-weight:600;}
  .info{background:#dbeafe;color:#1e40af;font-weight:600;}
  .tog{background:none;border:1px solid #d1d5db;border-radius:4px;padding:2px 7px;font-size:11px;cursor:pointer;color:#1d4ed8;font-weight:600;}
  .detail-row{display:none;background:#f9fafb;}
  .detail-row.open{display:table-row;}
  .detail-box{padding:10px 14px;font-size:12px;line-height:1.5;color:#374151;}
  .filing{margin-top:6px;padding:6px 8px;background:#fffbeb;border-left:3px solid #d97706;border-radius:3px;}
  a{color:#1d4ed8;text-decoration:none;} a:hover{text-decoration:underline;}
</style></head><body><div class="wrap">
  <h1>TA Entry Signals Dashboard — ${esc(asOfDate)}</h1>
  <div class="banner">
    <strong style="color:${regimeColor};">Gate 0 Regime: ${esc(regime.gate)}</strong> — ${esc(regime.note)}
    <div style="color:#4b5563;margin-top:4px;font-size:12px;">Evaluated ${evaluated} candidates (${esc(universeLabel)}) · New filings checked: ${filingStats?.checked || 0} (${filingStats?.withNewFilings || 0} with new disclosures since cache).</div>
  </div>
  <div class="filters">
    <button class="btn active" data-v="ALL">All (${allRows.length})</button>
    <button class="btn" data-v="ENTER">ENTER (${buckets.ENTER.length})</button>
    <button class="btn" data-v="PILOT">PILOT (${buckets.PILOT.length})</button>
    <button class="btn" data-v="WATCH-ALERT">WATCH (${buckets['WATCH-ALERT'].length})</button>
    <button class="btn" data-v="NEW">Has New Filings</button>
    <button class="btn" data-v="MTF_RISK">MTF Risk Flagged</button>
    <input class="q" id="search" placeholder="Search ticker or catalyst…">
  </div>
  <table><thead><tr>
    <th>Ticker</th><th>Verdict</th><th>Found Via</th><th class="c">Industry Trend</th><th class="r">RS</th>
    <th>Setup Trigger</th><th class="r">Close</th><th class="r">Stop Loss</th><th class="r">Max Size</th>
    <th class="r">RSI</th><th class="r">Vol Ratio</th><th class="c">Catalysts</th><th class="c">MTF Risk</th>
  </tr></thead><tbody id="tb"></tbody></table>
</div>
<script>
const ROWS = ${dataJson};
let filter = 'ALL', query = '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const secCls = s => s==='LEAD'?'pos':s==='CROWD'?'warn':s==='ROLL'?'neg':'';
const rsCls = v => v==null?'':v>=90?'pos':v>=70?'info':'warn';
const slCls = v => v==null?'':v<=4?'pos':v<=7?'warn':'neg';
const rsiCls = v => v==null?'':(v>=55&&v<=72)?'pos':(v>75||v<45)?'neg':'warn';
const vduCls = v => v==null?'':v<=0.75?'pos':v>=1.5?'info':'';
const vCls = v => v==='ENTER'?'pos':v==='PILOT'?'info':v==='WATCH-ALERT'?'warn':'';
function render(){
  const tb = document.getElementById('tb');
  const q = query.trim().toLowerCase();
  const list = ROWS.filter(r => {
    if (filter === 'NEW' && !r.newFilingCount) return false;
    else if (filter === 'MTF_RISK' && !r.mtfRisk) return false;
    else if (filter !== 'ALL' && filter !== 'NEW' && filter !== 'MTF_RISK' && r.verdict !== filter) return false;
    if (!q) return true;
    const catText = ((r.catalyst?.thesis||'') + ' ' + (r.catalyst?.jCurveReason||'') + ' ' + (r.catalyst?.summary||'')).toLowerCase();
    return r.label.toLowerCase().includes(q) || catText.includes(q) || r.sources.toLowerCase().includes(q);
  });
  tb.innerHTML = list.map((r, i) => {
    const c = r.catalyst;
    const hasDetail = Boolean(c || r.newFilingCount);
    const jTag = c && c.jCurveTag ? c.jCurveTag : '';
    const jCls = /STRONG|HIGH|INFLECT|YES/i.test(jTag) ? 'pos' : /WEAK|NO|AVOID/i.test(jTag) ? 'neg' : /MOD|MED|WATCH/i.test(jTag) ? 'warn' : '';
    const badge = r.newFilingCount
      ? '<button class="tog warn" data-i="'+i+'">▸ '+(jTag?esc(jTag)+' · ':'')+'Refresh ('+r.newFilingCount+')</button>'
      : c
        ? '<button class="tog '+jCls+'" data-i="'+i+'">▸ '+(jTag?esc(jTag):(c.date||'Card').slice(5))+'</button>'
        : '—';
    let cardHtml = '';
    if (c && c.kind === 'brief') {
      const phase = c.reratingPhase && c.reratingPhase !== 'UNKNOWN' ? '<span class="info" style="padding:2px 6px;border-radius:4px;font-size:11px;margin-left:6px;">'+esc(c.reratingPhase)+'</span>' : '';
      const jPill = jTag ? '<span class="'+jCls+'" style="padding:2px 6px;border-radius:4px;font-size:11px;">J-Curve: '+esc(jTag)+'</span>' : '';
      const asOf = c.date ? '<span style="color:#6b7280;font-size:11px;margin-left:8px;">as of '+esc(c.date)+'</span>' : '';
      const staleNote = r.newFilingCount ? '<span class="warn" style="padding:2px 6px;border-radius:4px;font-size:11px;margin-left:8px;">Needs refresh · '+r.newFilingCount+' new material filing'+(r.newFilingCount===1?'':'s')+'</span>' : '';
      const thesis = c.thesis ? '<div style="margin-top:8px;"><strong>EPS Thesis:</strong> '+esc(c.thesis)+'</div>' : '';
      const reason = c.jCurveReason ? '<div style="margin-top:6px;color:#374151;"><strong>Why:</strong> '+esc(c.jCurveReason)+'</div>' : '';
      const cats = (c.catalysts||[]).length ? '<div style="margin-top:8px;"><strong>Key Catalysts:</strong><ul style="margin:4px 0 0 18px;padding:0;">'+c.catalysts.map(x => {
        const meta = [x.conviction, x.timeline, x.impact].filter(Boolean).map(esc).join(' · ');
        return '<li style="margin:2px 0;"><strong>'+esc(x.name||x.title||x)+'</strong>'+(meta?' <span style="color:#6b7280;">('+meta+')</span>':'')+'</li>';
      }).join('')+'</ul></div>' : '';
      const flags = [...(c.spentFlags||[]).map(f=>'<span class="warn" style="padding:1px 6px;border-radius:3px;font-size:11px;margin-right:4px;display:inline-block;margin-top:4px;">Spent: '+esc(f)+'</span>'), ...(c.fakeFlags||[]).map(f=>'<span class="neg" style="padding:1px 6px;border-radius:3px;font-size:11px;margin-right:4px;display:inline-block;margin-top:4px;">Risk: '+esc(f)+'</span>')].join('');
      cardHtml = '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;"><div>'+jPill+phase+asOf+staleNote+'</div>'+thesis+reason+cats+(flags?'<div style="margin-top:6px;">'+flags+'</div>':'')+'</div>';
    } else if (c) {
      const staleNote = r.newFilingCount ? '<span class="warn" style="padding:2px 6px;border-radius:4px;font-size:11px;margin-left:8px;">Needs refresh · '+r.newFilingCount+' new material filing'+(r.newFilingCount===1?'':'s')+'</span>' : '';
      cardHtml = '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;"><strong>'+esc(c.label)+' ('+esc(c.date)+')</strong>'+staleNote+'<div style="margin-top:6px;">'+esc(c.summary)+'</div></div>';
    } else {
      cardHtml = '<div style="background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;color:#4b5563;"><em>No cached rerating-catalysts brief yet.</em>'+(r.newFilingCount?' <span class="warn" style="padding:2px 6px;border-radius:4px;font-size:11px;margin-left:6px;">Queued · '+r.newFilingCount+' material filing'+(r.newFilingCount===1?'':'s')+' detected</span>':'')+'</div>';
    }
    return '<tr>'
      +'<td><a href="'+esc(r.url)+'" target="_blank" rel="noopener"><strong>'+esc(r.label)+'</strong></a></td>'
      +'<td class="c '+vCls(r.verdict)+'">'+esc(r.verdict)+'</td>'
      +'<td>'+esc(r.sources)+'</td>'
      +'<td class="c '+secCls(r.sectorStatus)+'">'+esc(r.sectorLabel)+'</td>'
      +'<td class="r '+rsCls(r.rs)+'">'+(r.rs??'—')+'</td>'
      +'<td>'+esc(r.tactics)+'</td>'
      +'<td class="r">'+(r.close!=null?'₹'+r.close.toFixed(1):'—')+'</td>'
      +'<td class="r '+slCls(r.slPct)+'">'+(r.slPrice!=null?'₹'+r.slPrice.toFixed(1)+' ('+r.slPct+'%)':'—')+'</td>'
      +'<td class="r">'+(r.sizePct!=null?r.sizePct+'%':'—')+'</td>'
      +'<td class="r '+rsiCls(r.rsi)+'">'+(r.rsi??'—')+'</td>'
      +'<td class="r '+vduCls(r.vdu)+'">'+(r.vdu!=null?r.vdu+'x':'—')+'</td>'
      +'<td class="c">'+badge+'</td>'
      +'<td class="c">'+(r.mtfRisk?'<a href="https://mtf-risk.vercel.app" target="_blank" rel="noopener" class="'+(r.mtfRisk.zone==='DOUBLE_CROWD'||r.mtfRisk.zone==='EXTREME_MTF'?'neg':'warn')+'" style="padding:2px 6px;border-radius:4px;font-size:11px;display:inline-block;">'+esc(r.mtfRisk.zone.replace('_',' '))+' '+r.mtfRisk.mtfPctMcap+'%</a>':'—')+'</td>'
      +'</tr>'
      +(hasDetail ? '<tr class="detail-row" id="d-'+i+'"><td colspan="13"><div class="detail-box">'+cardHtml+'</div></td></tr>' : '');
  }).join('');
  tb.querySelectorAll('.tog').forEach(btn => btn.onclick = () => {
    const row = document.getElementById('d-'+btn.dataset.i);
    if (!row) return;
    const open = row.classList.toggle('open');
    btn.textContent = btn.textContent.replace(/[▸▾]/, open ? '▾' : '▸');
  });
}
document.querySelectorAll('.btn').forEach(b => b.onclick = () => {
  document.querySelectorAll('.btn').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); filter = b.dataset.v; render();
});
document.getElementById('search').oninput = e => { query = e.target.value; render(); };
render();
</script></body></html>`;
}

/**
 * Format the actionable TA Entry HTML email. Returns `null` when zero actionable candidates exist.
 * @param {{ asOfDate: string, regime: Object, buckets: Object, evaluated: number, universeLabel: string }} payload
 * @returns {{ subject: string, html: string, stats: Object }|null}
 */
function formatTaEntryEmail({
  asOfDate,
  regime,
  buckets,
  evaluated,
  universeLabel,
  dashboardUrl = null,
}) {
  const actionableCount =
    buckets.ENTER.length +
    buckets.PILOT.length +
    buckets['WATCH-ALERT'].length +
    buckets['EXTENDED-WAIT'].length;
  if (actionableCount === 0) return null;

  const regimeColor =
    regime.gate === 'RED' ? '#991b1b' : regime.gate === 'YELLOW' ? '#92400e' : '#166534';
  const regimeBg =
    regime.gate === 'RED' ? '#fef2f2' : regime.gate === 'YELLOW' ? '#fffbeb' : '#f0fdf4';

  const subject = `[TA Entry] ${asOfDate} · ${regime.gate} · ENTER ${buckets.ENTER.length} · PILOT ${buckets.PILOT.length} · WATCH ${buckets['WATCH-ALERT'].length}`;

  const ctaHtml = dashboardUrl
    ? `<div style="margin:10px 0 14px;"><a href="${esc(dashboardUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#111827;color:#ffffff;padding:8px 14px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;">Open Interactive Dashboard (click-to-expand catalysts) →</a></div>`
    : '';

  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;max-width:960px;margin:0 auto;padding:16px;">
    <h1 style="font-size:19px;margin:0 0 8px;">Daily TA Entry Signals — ${esc(asOfDate)}</h1>
    ${ctaHtml}
    <div style="background:${regimeBg};border-left:4px solid ${regimeColor};padding:10px 12px;margin:10px 0 16px;font-size:13px;">
      <strong style="color:${regimeColor};">Gate 0 Regime: ${esc(regime.gate)}</strong> — ${esc(regime.note)}
      <div style="color:#4b5563;margin-top:4px;font-size:12px;">Evaluated ${evaluated} candidates (${esc(universeLabel)}). <em>Stockbee SA rule:</em> press longs only if breakouts are working over 3–5 days; otherwise stand aside or restrict to SIPS / select EP9.</div>
      <div style="color:#6b7280;margin-top:4px;font-size:11px;"><strong>Column guide:</strong> <em>Max Size</em> = max portfolio % to keep stop-loss risk ≤ 1% of equity · <em>Vol Ratio</em> = 5D avg vol ÷ 20D avg vol (&lt; 0.75x = volume drying up / tight supply) · <em>RSI</em> = 14-day momentum (&gt; 50 bullish). Click any ticker to open on Stockscans.</div>
    </div>
    ${renderBucketTable('ENTER — Actionable Entries', '#166534', buckets.ENTER, 20)}
    ${renderBucketTable('PILOT — Anticipation / Tight Coils', '#1d4ed8', buckets.PILOT, 20)}
    ${renderBucketTable('WATCH-ALERT — Developing Setups', '#92400e', buckets['WATCH-ALERT'], 15)}
    ${renderBucketTable('EXTENDED-WAIT — Do Not Chase', '#6b7280', buckets['EXTENDED-WAIT'], 10)}
    <div style="margin-top:18px;padding:10px 12px;background:#f9fafb;border:1px solid #e5e7eb;font-size:12px;color:#374151;">
      <strong>Playbook Guardrails (v1.2):</strong> Hard SL ≤ 7% (ideal &lt; 4% / &lt; 2% on E4 MB &amp; E6 ANTS) · ≤ 1% equity risk per trade ·
      <strong>Stockbee MB/E4 Exit:</strong> Day-3 time stop if no follow-through; trim ≥ 50% at Day 3–5 close or ≥ +8%; exit at open on ≥ +20% gap-up; trail daily to low of day after Day 3.
      Verify a genuine catalyst (earnings/orders/guidance) before acting on any <code>E4</code> signal.
    </div>
  </body></html>`;

  return {
    subject,
    html,
    stats: {
      ENTER: buckets.ENTER.length,
      PILOT: buckets.PILOT.length,
      'WATCH-ALERT': buckets['WATCH-ALERT'].length,
      'EXTENDED-WAIT': buckets['EXTENDED-WAIT'].length,
      'STAND-ASIDE-REGIME': buckets['STAND-ASIDE-REGIME'].length,
      AVOID: buckets.AVOID.length,
    },
  };
}

/**
 * Compute the latest expected NSE/BSE trading date (weekday) in IST.
 * Before 18:00 IST on a weekday, expects the previous weekday.
 * @param {Date} [nowDate]
 * @returns {string} YYYY-MM-DD
 */
function expectedTradingDate(nowDate = istDate()) {
  const d = new Date(nowDate.getTime());
  const day = d.getUTCDay(); // istDate() is shifted to IST wall-clock in UTC fields
  const hour = d.getUTCHours();
  if (day === 6) d.setUTCDate(d.getUTCDate() - 1);
  else if (day === 0) d.setUTCDate(d.getUTCDate() - 2);
  else if (hour < 18) d.setUTCDate(d.getUTCDate() - (day === 1 ? 3 : 1));
  return d.toISOString().slice(0, 10);
}

/**
 * Peek at the first shard in `ohlcv-corpus` to find the latest cached candle date quickly.
 * @param {string} [corpusDir]
 * @returns {string|null}
 */
function getCachedLatestOhlcvDate(corpusDir = path.join(db.dataRoot(), CORPUS_REL_DIR)) {
  if (!fs.existsSync(corpusDir)) return null;
  const shards = fs
    .readdirSync(corpusDir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort();
  if (!shards.length) return null;

  let maxDate = null;
  const raw = fs.readFileSync(path.join(corpusDir, shards[0]), 'utf8');
  const lines = raw.split('\n').slice(0, 30);
  for (const line of lines) {
    if (!line) continue;
    try {
      const rec = JSON.parse(line);
      const arr = rec.prices || rec.candles || rec.rows || [];
      if (!arr.length) continue;
      const last = arr[arr.length - 1];
      const d = Array.isArray(last) ? String(last[0]) : String(last.date || last.d || '');
      if (d && (!maxDate || d > maxDate)) maxDate = d;
    } catch {
      // skip malformed line
    }
  }
  return maxDate;
}

/**
 * Ensure `data/ohlcv-corpus/` contains candles up to `expectedDate`.
 * Automatically calls `syncBhavcopyCorpus` when missing or stale (unless `skipRefresh` is true).
 * @param {{ nowDate?: Date, forceRefresh?: boolean, skipRefresh?: boolean, corpusDir?: string, syncFn?: Function }} [opts]
 * @returns {Promise<{ refreshed: boolean, cachedDate: string|null, expectedDate: string }>}
 */
async function ensureOhlcvFresh({
  nowDate = istDate(),
  forceRefresh = false,
  skipRefresh = false,
  corpusDir = path.join(db.dataRoot(), CORPUS_REL_DIR),
  syncFn = syncBhavcopyCorpus,
} = {}) {
  const expectedDate = expectedTradingDate(nowDate);
  const cachedDate = getCachedLatestOhlcvDate(corpusDir);
  const stale = !cachedDate || cachedDate < expectedDate;

  if (skipRefresh || (!forceRefresh && !stale)) {
    return { refreshed: false, cachedDate, expectedDate };
  }

  console.error(
    `[ta-entry] OHLCV cache ${cachedDate ? `stale (${cachedDate} < ${expectedDate})` : 'missing'} — refreshing via NSE/BSE Bhavcopy...`
  );
  const { nse, bse } = require('@stock/api');
  await syncFn({
    nseClient: nse,
    bseClient: bse,
    exchange: 'ALL',
    toDate: expectedDate,
    concurrency: 25,
  });
  return {
    refreshed: true,
    cachedDate,
    expectedDate,
    afterDate: getCachedLatestOhlcvDate(corpusDir),
  };
}

async function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue('--env-file', argv));

  const noEmail = hasFlag('--no-email', argv);
  const save = hasFlag('--save', argv);
  const forceRefresh = hasFlag('--refresh', argv);
  const skipRefresh = hasFlag('--no-refresh', argv);
  const universe = (argValue('--universe', argv) || 'ledger').toLowerCase();
  const limitRaw = argValue('--limit', argv);
  const limit = limitRaw ? Number(limitRaw) : null;

  const ohlcvStatus = await ensureOhlcvFresh({ forceRefresh, skipRefresh });

  const activeRows = signalLedger.getStates({ activeOnly: true });
  const { activeMarketSignals, candidateIds, sourceByTicker, rsByTicker, sectorSignalsByIndustry } =
    selectCandidatesFromLedger(activeRows);
  const ledgerSize = candidateIds.size;
  const { addedFromEvents, eventCounts } =
    universe === 'all'
      ? { addedFromEvents: 0, eventCounts: {} }
      : mergeEventCandidates(candidateIds, sourceByTicker);
  const industryByTicker = loadCompanyIndustryMap();
  const catalystByTicker = loadCatalystSummaries();
  const regime = evaluateRegimeGate(activeMarketSignals);

  const scan = await scanCorpus({
    candidateIds: universe === 'all' ? null : candidateIds,
    activeMarketSignals,
    sourceByTicker,
    rsByTicker,
    sectorSignalsByIndustry,
    industryByTicker,
    catalystByTicker,
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
  });

  const asOfDate = scan.asOfDate || istDate().toISOString().slice(0, 10);
  const buckets = bucketResults(scan.results);
  const filingStats = await refreshCatalystFilings([...buckets.ENTER, ...buckets.PILOT], {
    skipFilings: hasFlag('--no-filings', argv),
  });

  // Persist interactive collapsible HTML dashboard under data/assets/ta-entry-daily/
  const dashboardDir = path.join(db.dataRoot(), 'assets', 'ta-entry-daily');
  const dashboardPath = path.join(dashboardDir, 'index.html');
  const dashboardHtml = renderDashboardHtml({
    asOfDate,
    regime,
    buckets,
    evaluated: scan.evaluated,
    universeLabel:
      universe === 'all'
        ? 'full OHLCV corpus'
        : `E0/E1/E2 (${ledgerSize}) + DG/WG/VR (+${addedFromEvents} unique)`,
    filingStats,
  });
  let dashboardUrl =
    argValue('--dashboard-url', argv) || process.env.TA_ENTRY_DASHBOARD_URL || null;
  try {
    fs.mkdirSync(dashboardDir, { recursive: true });
    fs.writeFileSync(dashboardPath, dashboardHtml, 'utf8');
  } catch (err) {
    console.error(`[ta-entry] Failed to write dashboard HTML: ${err.message}`);
  }

  const digest = formatTaEntryEmail({
    asOfDate,
    regime,
    buckets,
    evaluated: scan.evaluated,
    universeLabel:
      universe === 'all'
        ? 'full OHLCV corpus'
        : `E0/E1/E2 (${ledgerSize}) + DG/WG/VR (+${addedFromEvents} unique)`,
    dashboardUrl,
  });

  let reportId = null;
  if (save) {
    const saved = db.saveReport({
      type: 'ta-entry-daily-digest',
      creator: CREATOR,
      date: asOfDate,
      regime,
      stats: digest?.stats || {},
      evaluated: scan.evaluated,
      eventCounts,
      enter: buckets.ENTER.slice(0, 30),
      pilot: buckets.PILOT.slice(0, 30),
      watchAlert: buckets['WATCH-ALERT'].slice(0, 30),
      extendedWait: buckets['EXTENDED-WAIT'].slice(0, 20),
    });
    reportId = saved.id;
  }

  let email = { status: 'skipped', reason: digest ? '--no-email' : 'no actionable setups' };
  if (digest && !noEmail) {
    email = await sendHtmlEmail({
      subject: digest.subject,
      htmlBody: digest.html,
      to: process.env.DEALS_DIGEST_TO || undefined,
    });
  }

  console.log(
    JSON.stringify(
      {
        asOfDate,
        universe,
        regime: regime.gate,
        ohlcvStatus,
        ledgerLeaders: ledgerSize,
        addedFromEvents,
        eventCounts,
        scanned: scan.scanned,
        evaluated: scan.evaluated,
        filingStats,
        dashboardPath,
        dashboardUrl,
        stats: digest?.stats || null,
        reportId,
        email,
      },
      null,
      2
    )
  );
}

if (require.main === module) {
  const { runMainWithFailureReport } = require('./lib/jobFailureTracker');
  runMainWithFailureReport(CREATOR, async () => {
    await main();
  });
}

module.exports = {
  normalizeCandles,
  deriveSectorStatus,
  expectedTradingDate,
  getCachedLatestOhlcvDate,
  ensureOhlcvFresh,
  selectCandidatesFromLedger,
  mergeEventCandidates,
  loadCompanyIndustryMap,
  loadCatalystSummaries,
  refreshCatalystFilings,
  renderDashboardHtml,
  scanCorpus,
  bucketResults,
  formatTaEntryEmail,
  formatSectorCell,
  formatSources,
  formatTactics,
  sectorTone,
  rsTone,
  slTone,
  rsiTone,
  vduTone,
  tacticTone,
  main,
};
