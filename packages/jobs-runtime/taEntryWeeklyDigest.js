#!/usr/bin/env node
'use strict';

/**
 * taEntryWeeklyDigest.js — Weekly TA Entry Review Digest (Zero-LLM).
 *
 * Aggregates the last N days of saved `ta-entry-daily-digest` reports from `reports.json`
 * (or falls back to a live snapshot from `data/ohlcv-corpus/` if none exist yet), surfaces
 * regime mix (`GREEN`/`YELLOW`/`RED`) and repeat high-conviction `ENTER`/`PILOT` setups,
 * and sends a concise HTML review email every Sunday evening.
 *
 * Usage:
 *   yarn ta-entry-weekly-digest [--days 7] [--no-email] [--save] [--env-file path]
 */

const { sendHtmlEmail } = require('@stock/cloud-utils');
const db = require('./lib/db');
const { loadEnv, argValue, hasFlag } = require('./lib/env');
const { istDate } = require('./lib/ist');
const signalLedger = require('./lib/signalLedger');
const { evaluateRegimeGate } = require('./lib/taEntryTactics');
const {
  selectCandidatesFromLedger,
  mergeEventCandidates,
  loadCompanyIndustryMap,
  loadCatalystSummaries,
  ensureOhlcvFresh,
  scanCorpus,
  bucketResults,
  formatSectorCell,
  formatTactics,
  sectorTone,
  rsTone,
  slTone,
  rsiTone,
  vduTone,
  tacticTone,
} = require('./taEntrySignalsDaily');

const CREATOR = 'ta-entry-weekly-digest';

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
 * Aggregate daily `ta-entry-daily-digest` reports into regime counts and ranked ticker appearances.
 * @param {Array<Object>} reports
 * @returns {{ days: number, regimeMix: { GREEN: number, YELLOW: number, RED: number }, repeats: Array<Object>, latestDate: string|null }}
 */
function aggregateWeeklyReports(reports = []) {
  const sorted = [...reports].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || ''))
  );
  const regimeMix = { GREEN: 0, YELLOW: 0, RED: 0 };
  const byTicker = new Map();

  for (const r of sorted) {
    const g = r?.regime?.gate || r?.regime;
    if (regimeMix[g] != null) regimeMix[g]++;

    for (const [bucket, items] of [
      ['ENTER', r.enter || []],
      ['PILOT', r.pilot || []],
    ]) {
      for (const item of items) {
        const id = item.companyId;
        if (!id) continue;
        const prev = byTicker.get(id) || {
          companyId: id,
          enterDays: 0,
          pilotDays: 0,
          lastDate: null,
          latest: item,
        };
        if (bucket === 'ENTER') prev.enterDays++;
        else prev.pilotDays++;
        if (!prev.lastDate || String(r.date || '') >= prev.lastDate) {
          prev.lastDate = r.date || null;
          prev.latest = item;
        }
        byTicker.set(id, prev);
      }
    }
  }

  const repeats = [...byTicker.values()].sort((a, b) => {
    if (b.enterDays !== a.enterDays) return b.enterDays - a.enterDays;
    if (b.pilotDays !== a.pilotDays) return b.pilotDays - a.pilotDays;
    const slA = a.latest?.risk?.slPct ?? a.latest?.gate4?.slPct ?? 99;
    const slB = b.latest?.risk?.slPct ?? b.latest?.gate4?.slPct ?? 99;
    return slA - slB;
  });

  return {
    days: sorted.length,
    regimeMix,
    repeats,
    latestDate: sorted.length ? sorted[sorted.length - 1].date || null : null,
  };
}

/**
 * Format the weekly TA Entry review HTML email.
 * @param {{ asOfDate: string, sinceDate: string, source: string, summary: Object, currentRegime: Object }} payload
 * @returns {{ subject: string, html: string }}
 */
function formatWeeklyEmail({ asOfDate, sinceDate, source, summary, currentRegime }) {
  const { days, regimeMix, repeats } = summary;
  const shown = repeats.slice(0, 25);

  const rowsHtml = shown.length
    ? shown
        .map((row) => {
          const it = row.latest || {};
          const codes = it.triggeredCodes || it.activeTactics || [];
          const tactics = formatTactics(codes) || '—';
          const rs = it.rs != null ? `${Math.round(it.rs)}` : '—';
          const close = it.close != null ? `₹${it.close.toFixed(1)}` : '—';
          const slPrice = it.risk?.suggestedStop ?? it.gate4?.slPrice ?? null;
          const slPct = it.risk?.slPct ?? it.gate4?.slPct ?? null;
          const sl = slPrice != null && slPct != null ? `₹${slPrice.toFixed(1)} (${slPct}%)` : '—';
          const sizeVal = it.risk?.maxPosPctFor1PctRisk ?? it.gate4?.positionSizePct ?? null;
          const size = sizeVal != null ? `${sizeVal}%` : '—';
          const rsiVal = it.metrics?.rsi14 ?? it.gate1?.rsi14 ?? null;
          const rsi = rsiVal != null ? `${Math.round(rsiVal)}` : '—';
          const vduVal = it.baseQuality?.vduRatio ?? it.gate2?.vduRatio ?? null;
          const vdu = vduVal != null ? `${vduVal}x` : '—';
          const stockUrl = `https://www.stockscans.in/company/${encodeURIComponent(row.companyId)}`;
          const label = String(row.companyId || '').replace(/^(NSE|BSE):/, '');
          const cat = it.catalyst;
          const borderBottom = cat ? 'none' : '1px solid #e5e7eb';
          const mainRow = `<tr>
            <td style="padding:6px 6px;border-bottom:${borderBottom};font-weight:600;"><a href="${esc(stockUrl)}" style="color:#1d4ed8;text-decoration:none;" target="_blank" rel="noopener">${esc(label)}</a></td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:center;">${row.enterDays}E / ${row.pilotDays}P</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:center;${sectorTone(it.sectorStatus)}">${esc(formatSectorCell(it))}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;${rsTone(it.rs)}">${esc(rs)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};${tacticTone(codes)}">${esc(tactics)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;">${esc(close)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;${slTone(slPct)}">${esc(sl)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;">${esc(size)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;${rsiTone(rsiVal)}">${esc(rsi)}</td>
            <td style="padding:6px 6px;border-bottom:${borderBottom};text-align:right;${vduTone(vduVal)}">${esc(vdu)}</td>
          </tr>`;
          if (!cat) return mainRow;
          return `${mainRow}<tr>
            <td colspan="10" style="padding:0 8px 8px 14px;border-bottom:1px solid #e5e7eb;font-size:11.5px;color:#374151;background:#fafafa;">
              <details>
                <summary style="cursor:pointer;color:#1d4ed8;font-weight:600;">Catalysts: ${esc(cat.label)} (${esc(cat.date)})</summary>
                <div style="margin-top:4px;line-height:1.45;">${esc(cat.summary)}</div>
              </details>
            </td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="10" style="padding:10px;color:#6b7280;text-align:center;">No ENTER or PILOT appearances in this window.</td></tr>`;

  const regimeColor =
    currentRegime.gate === 'RED'
      ? '#991b1b'
      : currentRegime.gate === 'YELLOW'
        ? '#92400e'
        : '#166534';
  const regimeBg =
    currentRegime.gate === 'RED'
      ? '#fef2f2'
      : currentRegime.gate === 'YELLOW'
        ? '#fffbeb'
        : '#f0fdf4';

  const subject = `[TA Entry Weekly] ${asOfDate} · ${currentRegime.gate} · ${repeats.length} ENTER/PILOT Leaders (${days}d)`;

  const html = `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;max-width:840px;margin:0 auto;padding:16px;">
    <h1 style="font-size:19px;margin:0 0 8px;">Weekly TA Entry Review — ${esc(sinceDate)} to ${esc(asOfDate)}</h1>
    <div style="background:${regimeBg};border-left:4px solid ${regimeColor};padding:10px 12px;margin:10px 0 16px;font-size:13px;">
      <strong style="color:${regimeColor};">Current Gate 0 Regime: ${esc(currentRegime.gate)}</strong> — ${esc(currentRegime.note)}
      <div style="color:#4b5563;margin-top:4px;font-size:12px;">
        Window regime mix (${days} snapshot${days === 1 ? '' : 's'}, source: ${esc(source)}):
        <strong>GREEN ${regimeMix.GREEN}</strong> · <strong>YELLOW ${regimeMix.YELLOW}</strong> · <strong>RED ${regimeMix.RED}</strong>.
      </div>
    </div>
    <h2 style="font-size:15px;margin:0 0 8px;color:#111827;">Top &amp; Repeat ENTER / PILOT Setups (${repeats.length})</h2>
    <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
      <thead>
        <tr style="background:#f9fafb;color:#374151;text-align:left;">
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;">Ticker</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:center;">Hits</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:center;">Industry Trend</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">RS</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;">Setup Trigger</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Close</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Stop Loss</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Max Size</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">RSI</th>
          <th style="padding:6px 6px;border-bottom:2px solid #d1d5db;text-align:right;">Vol Ratio</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="margin-top:18px;padding:10px 12px;background:#f9fafb;border:1px solid #e5e7eb;font-size:12px;color:#374151;">
      <strong>Weekly Review Checklist (v1.2):</strong>
      Focus on <strong>repeat E/P hits</strong> with tightening VDU and tight hard SL (&le; 7%, ideal &lt; 4% on E4/E6).
      Check whether recent breakouts followed through over 3–5 days (Stockbee SA). Trim weak laggards and avoid chasing extended names.
    </div>
  </body></html>`;

  return { subject, html };
}

async function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue('--env-file', argv));

  const noEmail = hasFlag('--no-email', argv);
  const save = hasFlag('--save', argv);
  const days = Math.max(1, Number(argValue('--days', argv) || 7));
  const now = istDate();
  const sinceDate = new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);

  const activeRows = signalLedger.getStates({ activeOnly: true });
  const { activeMarketSignals, candidateIds, sourceByTicker, rsByTicker, sectorSignalsByIndustry } =
    selectCandidatesFromLedger(activeRows);
  const currentRegime = evaluateRegimeGate(activeMarketSignals);

  let recentReports = [];
  try {
    recentReports = db
      .find('reports', { type: 'ta-entry-daily-digest' })
      .filter((r) => String(r.date || '') >= sinceDate);
  } catch {
    recentReports = [];
  }

  let source = 'saved daily digests';
  if (recentReports.length === 0) {
    source = 'live snapshot fallback';
    await ensureOhlcvFresh({ skipRefresh: hasFlag('--no-refresh', argv) });
    mergeEventCandidates(candidateIds, sourceByTicker);
    const industryByTicker = loadCompanyIndustryMap();
    const catalystByTicker = loadCatalystSummaries();
    const scan = await scanCorpus({
      candidateIds,
      activeMarketSignals,
      sourceByTicker,
      rsByTicker,
      sectorSignalsByIndustry,
      industryByTicker,
      catalystByTicker,
    });
    const buckets = bucketResults(scan.results);
    recentReports = [
      {
        date: scan.asOfDate || now.toISOString().slice(0, 10),
        regime: currentRegime,
        enter: buckets.ENTER.slice(0, 30),
        pilot: buckets.PILOT.slice(0, 30),
      },
    ];
  }

  const summary = aggregateWeeklyReports(recentReports);
  const asOfDate = summary.latestDate || now.toISOString().slice(0, 10);
  const digest = formatWeeklyEmail({ asOfDate, sinceDate, source, summary, currentRegime });

  let reportId = null;
  if (save) {
    const saved = db.saveReport({
      type: 'ta-entry-weekly-review',
      creator: CREATOR,
      date: asOfDate,
      sinceDate,
      source,
      currentRegime,
      summary: {
        days: summary.days,
        regimeMix: summary.regimeMix,
        leaderCount: summary.repeats.length,
        top: summary.repeats.slice(0, 25),
      },
    });
    reportId = saved.id;
  }

  let email = { status: 'skipped', reason: '--no-email' };
  if (!noEmail) {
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
        sinceDate,
        source,
        days: summary.days,
        regime: currentRegime.gate,
        regimeMix: summary.regimeMix,
        leaders: summary.repeats.length,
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

module.exports = { aggregateWeeklyReports, formatWeeklyEmail, main };
