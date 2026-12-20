#!/usr/bin/env node
'use strict';

/**
 * taEntrySignalsDaily.js — Daily Zero-LLM TA Entry Signals & Actionable Email Job.
 *
 * Scans active `signal-ledger` leaders (`E1-base-breakout`, `E2-pullback`, `E0-candidate`)
 * against local `data/ohlcv-corpus/` shards using the 5-gate evaluator in `lib/taEntryTactics.js`,
 * buckets setups into `ENTER`, `PILOT`, `WATCH-ALERT`, and `EXTENDED-WAIT`, and emails a concise
 * actionable HTML digest (skipped when `--no-email` or when no actionable candidates exist).
 *
 * Usage:
 *   yarn ta-entry-signals-daily [--no-email] [--save] [--limit N] [--universe ledger|all] [--env-file path]
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { sendHtmlEmail } = require('@stock/cloud-utils');
const db = require('./lib/db');
const { loadEnv, argValue, hasFlag } = require('./lib/env');
const { istDate } = require('./lib/ist');
const { CORPUS_REL_DIR } = require('./lib/ohlcvCorpus');
const signalLedger = require('./lib/signalLedger');
const { evaluateFullEntry, evaluateRegimeGate } = require('./lib/taEntryTactics');

const CREATOR = 'ta-entry-signals-daily';
const DEFAULT_SIGNAL_IDS = new Set(['E1-base-breakout', 'E2-pullback', 'E0-candidate']);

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
 * Collect active `market-regime-daily` signalIds and candidate companyIds from `signal-ledger`.
 * @param {Array<Object>} activeRows
 * @returns {{ activeMarketSignals: string[], candidateIds: Set<string>, sourceByTicker: Map<string, string[]> }}
 */
function selectCandidatesFromLedger(activeRows = []) {
  const activeMarketSignals = [];
  const candidateIds = new Set();
  const sourceByTicker = new Map();

  for (const row of activeRows) {
    if (!row || !row.signalId) continue;
    if (row.entityType === 'market') {
      if (!activeMarketSignals.includes(row.signalId)) activeMarketSignals.push(row.signalId);
      continue;
    }
    if (row.entityType === 'company' && DEFAULT_SIGNAL_IDS.has(row.signalId)) {
      const id = row.entityId || row.companyId || row.ticker;
      if (!id) continue;
      candidateIds.add(id);
      const list = sourceByTicker.get(id) || [];
      if (!list.includes(row.signalId)) list.push(row.signalId);
      sourceByTicker.set(id, list);
    }
  }

  return { activeMarketSignals, candidateIds, sourceByTicker };
}

/**
 * Stream `data/ohlcv-corpus/shard_*.jsonl` one file at a time (bounded memory) and evaluate targets.
 * @param {{ candidateIds: Set<string>|null, activeMarketSignals: string[], sourceByTicker: Map<string, string[]>, limit: number|null, corpusDir?: string }} opts
 * @returns {Promise<{ scanned: number, evaluated: number, asOfDate: string|null, results: Array<Object> }>}
 */
async function scanCorpus({
  candidateIds,
  activeMarketSignals,
  sourceByTicker,
  limit = null,
  corpusDir = path.join(db.dataRoot(), CORPUS_REL_DIR),
}) {
  if (!fs.existsSync(corpusDir)) {
    throw new Error(`OHLCV corpus directory not found: ${corpusDir}`);
  }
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

      const evalRes = evaluateFullEntry(candles, {}, activeMarketSignals);
      if (evalRes.asOfDate && (!asOfDate || evalRes.asOfDate > asOfDate)) {
        asOfDate = evalRes.asOfDate;
      }
      results.push({
        companyId: ticker,
        mcapCr: Number.isFinite(Number(rec.mcapCr)) ? Number(rec.mcapCr) : null,
        ledgerSignals: sourceByTicker.get(ticker) || [],
        ...evalRes,
      });
    }
  }

  return { scanned, evaluated: results.length, asOfDate, results };
}

/**
 * Bucket evaluated entries by verdict and sort best setups first.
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
    const tA = (a.activeTactics || []).length;
    const tB = (b.activeTactics || []).length;
    if (tB !== tA) return tB - tA;
    const slA = a.gate4?.slPct ?? 99;
    const slB = b.gate4?.slPct ?? 99;
    return slA - slB;
  };
  for (const k of Object.keys(buckets)) buckets[k].sort(byQuality);
  return buckets;
}

/**
 * Render one HTML table section for a verdict bucket.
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
      const tactics = (r.activeTactics || []).join(', ') || '—';
      const entry = r.close != null ? `₹${r.close.toFixed(1)}` : '—';
      const sl =
        r.gate4?.slPrice != null ? `₹${r.gate4.slPrice.toFixed(1)} (${r.gate4.slPct}%)` : '—';
      const size = r.gate4?.positionSizePct != null ? `${r.gate4.positionSizePct}%` : '—';
      const ext21 = r.gate4?.extEma21Pct != null ? `${r.gate4.extEma21Pct}%` : '—';
      const vdu = r.gate2?.vduRatio != null ? `${r.gate2.vduRatio}x` : '—';
      const rsi = r.gate1?.rsi14 != null ? `${r.gate1.rsi14}` : '—';
      return `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;font-weight:600;">${esc(r.companyId)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;">${esc(tactics)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(entry)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(sl)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(size)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(rsi)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(vdu)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${esc(ext21)}</td>
      </tr>`;
    })
    .join('');

  const extra =
    rows.length > maxRows
      ? `<p style="font-size:12px;color:#6b7280;margin:4px 0 0;">Showing top ${maxRows} of ${rows.length}.</p>`
      : '';

  return `<section style="margin:18px 0;">
    <h2 style="font-size:15px;margin:0 0 8px;color:${color};">${esc(title)} (${rows.length})</h2>
    <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
      <thead>
        <tr style="background:#f9fafb;color:#374151;text-align:left;">
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;">Ticker</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;">Tactics</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">Close</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">Hard SL</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">1%-Risk Size</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">RSI</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">VDU</th>
          <th style="padding:6px 8px;border-bottom:2px solid #d1d5db;text-align:right;">Ext 21E</th>
        </tr>
      </thead>
      <tbody>${trs}</tbody>
    </table>
    ${extra}
  </section>`;
}

/**
 * Format the actionable TA Entry HTML email. Returns `null` when zero actionable candidates exist.
 * @param {{ asOfDate: string, regime: Object, buckets: Object, evaluated: number, universeLabel: string }} payload
 * @returns {{ subject: string, html: string, stats: Object }|null}
 */
function formatTaEntryEmail({ asOfDate, regime, buckets, evaluated, universeLabel }) {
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

  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;max-width:840px;margin:0 auto;padding:16px;">
    <h1 style="font-size:19px;margin:0 0 8px;">Daily TA Entry Signals — ${esc(asOfDate)}</h1>
    <div style="background:${regimeBg};border-left:4px solid ${regimeColor};padding:10px 12px;margin:10px 0 16px;font-size:13px;">
      <strong style="color:${regimeColor};">Gate 0 Regime: ${esc(regime.gate)}</strong> — ${esc(regime.note)}
      <div style="color:#4b5563;margin-top:4px;font-size:12px;">Evaluated ${evaluated} candidates (${esc(universeLabel)}). <em>Stockbee SA rule:</em> press longs only if breakouts are working over 3–5 days; otherwise stand aside or restrict to SIPS / select EP9.</div>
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

async function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue('--env-file', argv));

  const noEmail = hasFlag('--no-email', argv);
  const save = hasFlag('--save', argv);
  const universe = (argValue('--universe', argv) || 'ledger').toLowerCase();
  const limitRaw = argValue('--limit', argv);
  const limit = limitRaw ? Number(limitRaw) : null;

  const activeRows = signalLedger.getStates({ activeOnly: true });
  const { activeMarketSignals, candidateIds, sourceByTicker } =
    selectCandidatesFromLedger(activeRows);
  const regime = evaluateRegimeGate(activeMarketSignals);

  const scan = await scanCorpus({
    candidateIds: universe === 'all' ? null : candidateIds,
    activeMarketSignals,
    sourceByTicker,
    limit: Number.isFinite(limit) && limit > 0 ? limit : null,
  });

  const asOfDate = scan.asOfDate || istDate().toISOString().slice(0, 10);
  const buckets = bucketResults(scan.results);
  const digest = formatTaEntryEmail({
    asOfDate,
    regime,
    buckets,
    evaluated: scan.evaluated,
    universeLabel:
      universe === 'all'
        ? 'full OHLCV corpus'
        : `signal-ledger E0/E1/E2 (${candidateIds.size} active)`,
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
        scanned: scan.scanned,
        evaluated: scan.evaluated,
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
  selectCandidatesFromLedger,
  scanCorpus,
  bucketResults,
  formatTaEntryEmail,
  main,
};
