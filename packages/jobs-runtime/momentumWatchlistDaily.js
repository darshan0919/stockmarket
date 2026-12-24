#!/usr/bin/env node
'use strict';

/**
 * momentumWatchlistDaily.js — Daily post-close monitor & email job for the
 * Momentum Trading Watchlist ("Daily Gainers" on Stockscans).
 *
 * Reports:
 *   1. MTF risk signals (from `cache/mtf-risk-zones.json`)
 *   2. Circuit / price-band changes (NSE `sec_list_DDMMYYYY.csv`)
 *   3. ASM / GSM / Series (T2T) / F&O category changes & exchange circulars
 *   4. Close price near 9-day EMA (±2% by default) and <9EMA exit-watch
 *
 * Usage:
 *   yarn momentum-watchlist-daily [--date YYYY-MM-DD] [--dry-run] [--no-email] [--near-ema-pct 2]
 */

const { stockscans, nse } = require('@stock/api');
const { StorageService, sendHtmlEmail } = require('@stock/cloud-utils');
const { loadEnv, argValue, hasFlag } = require('./lib/env');
const dbV2 = require('./lib/db');
const { resolveJobName } = require('./lib/scriptJobName');
const { runMainWithFailureReport } = require('./lib/jobFailureTracker');
const { resolveWatchlistId, STATE_KEY } = require('./lib/gainersWatchlistTtl');
const { loadMtfRiskZones } = require('./lib/mtfRiskDashboard');
const {
  parseWatchlistTableRows,
  extractRegulatoryAnnouncements,
  evaluateWatchlistDaily,
  buildMomentumWatchlistEmailHtml,
} = require('./lib/momentumWatchlistMonitor');
const apiUsageTracker = require('./lib/apiUsageTracker');

const JOB_NAME = 'momentum-watchlist-daily';
const STATE_CACHE_KEY = 'cache/momentum-watchlist-daily-state.json';

function istTodayIso(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  return ist.toISOString().slice(0, 10);
}

function shiftDays(isoDate, deltaDays) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Fetch latest NSE security list on or up to 4 calendar days before `targetDate`.
 * @param {string} targetDate YYYY-MM-DD
 * @returns {Promise<{date: string|null, map: Map<string, Object>}>}
 */
async function fetchLatestSecurityList(targetDate) {
  for (let offset = 0; offset <= 4; offset++) {
    const dt = shiftDays(targetDate, -offset);
    try {
      const rows = await nse.getSecurityList(dt);
      if (rows && rows.length) {
        const map = new Map(rows.map((r) => [r.symbol, r]));
        return { date: dt, map };
      }
    } catch {
      // try prior calendar day
    }
  }
  return { date: null, map: new Map() };
}

/**
 * Fetch recent Stockscans announcements for the watchlist (up to 3 pages).
 * @param {string} watchlistId
 * @returns {Promise<Array<Object>>}
 */
async function fetchWatchlistAnnouncements(watchlistId) {
  const all = [];
  for (let page = 0; page < 3; page++) {
    const offset = page * 50;
    try {
      const resp = await stockscans.scanAnnouncements({
        scan: { watchlistIds: [watchlistId] },
        offset,
      });
      const items = (resp && (resp.announcements || resp.data)) || [];
      all.push(...items);
      if (items.length < 50) break;
    } catch {
      break;
    }
  }
  return all;
}

async function main() {
  loadEnv(argValue('--env-file'));
  const jobName = resolveJobName(JOB_NAME);
  if (typeof stockscans.setJobName === 'function') stockscans.setJobName(jobName);

  const today = argValue('--date') || istTodayIso();
  const dryRun = hasFlag('--dry-run');
  const sendEmail = !hasFlag('--no-email') && !dryRun;
  const nearEmaPct = Number(argValue('--near-ema-pct') || 2);

  const watchlistId = await resolveWatchlistId(stockscans);
  const tblResp = await stockscans.watchlistTable(watchlistId, { ratiosType: 'Performance' });
  const members = parseWatchlistTableRows(tblResp);

  const prevCache = StorageService.readJson(STATE_CACHE_KEY) || {};
  const prevSnapshot = prevCache.companies || {};
  const mtfZones = loadMtfRiskZones(StorageService);

  const [{ date: secListDate, map: secMap }, fnoRows, rawAnnouncements] = await Promise.all([
    fetchLatestSecurityList(today),
    nse.getFnoLotSizes().catch(() => []),
    fetchWatchlistAnnouncements(watchlistId),
  ]);

  const fnoSet = new Set((fnoRows || []).map((r) => r.symbol));
  const sinceIso = shiftDays(today, -2);
  const regAnnById = extractRegulatoryAnnouncements(rawAnnouncements, sinceIso);

  const allCompanies = dbV2.find('companies', {}) || [];
  const ttlStateById = new Map();
  for (const c of allCompanies) {
    if (c.state && c.state[STATE_KEY]) ttlStateById.set(c.id, c.state[STATE_KEY]);
  }

  // Fetch 1D OHLCV for 9EMA calculation (concurrency = 6)
  const ohlcvById = new Map();
  const CONCURRENCY = 6;
  for (let i = 0; i < members.length; i += CONCURRENCY) {
    const batch = members.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (m) => {
        try {
          const resp = await stockscans.ohlcv(m.companyId, { tf: '1D' });
          return [m.companyId, resp && resp.prices ? resp.prices : []];
        } catch {
          return [m.companyId, []];
        }
      })
    );
    for (const [cid, prices] of results) ohlcvById.set(cid, prices);
  }

  const report = evaluateWatchlistDaily({
    members,
    prevSnapshot,
    secMap,
    fnoSet,
    mtfZones,
    ohlcvById,
    regAnnById,
    ttlStateById,
    today,
    nearEmaPct,
  });

  if (!dryRun) {
    await StorageService.saveJson(STATE_CACHE_KEY, {
      asOfDate: today,
      secListDate,
      companies: report.nextSnapshot,
    });
  }

  const html = buildMomentumWatchlistEmailHtml(report, { today, secListDate });
  const subject = `Momentum Watchlist Daily — ${today} (${report.summary.alertsCount} alerts / ${report.summary.total} stocks)`;

  let emailResult = { status: 'skipped', reason: dryRun ? 'dry-run' : 'no-email' };
  if (sendEmail) {
    emailResult = await sendHtmlEmail({ subject, htmlBody: html, jobName });
  }

  console.log(
    JSON.stringify({
      asOfDate: today,
      watchlistId,
      secListDate,
      summary: report.summary,
      email: emailResult,
    })
  );
}

if (require.main === module) {
  runMainWithFailureReport(resolveJobName(JOB_NAME), () => main(), { stage: 'monitor' }).finally(
    () => apiUsageTracker.flush(resolveJobName(JOB_NAME))
  );
}

module.exports = { main };
