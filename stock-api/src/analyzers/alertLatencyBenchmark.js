'use strict';

/**
 * @fileoverview Real-World Alert Latency Benchmark Engine.
 *
 * Compares real-world corporate announcement alerts received by the user via Gmail
 * (and optionally Telegram) against Stockscans database ingestion timestamps and
 * official exchange dissemination times (NSE exchdisstime / BSE DissemDT).
 *
 * Computes:
 *   1. Ingestion Lag: Stockscans createdAt - Earliest Exchange Dissemination
 *   2. Alert Dispatch Lag: Alert Received Time - Stockscans createdAt
 *   3. Total Real-World Alert Lag: Alert Received Time - Earliest Exchange Dissemination
 *
 * Outputs canonical JSON DTO and formatted Excel (.xlsx) workbook.
 *
 * @module analyzers/alertLatencyBenchmark
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { stockscans, nse, bse } = require('../index');
const { GmailAlertFetcher } = require('../clients/GmailAlertFetcher');
const { parseTelegramExportFile } = require('../clients/TelegramAlertParser');
const {
  findByTicker,
  resolveToNseTicker,
} = require('../../../packages/jobs-runtime/lib/companyMaster');
const {
  parseIstTimestamp,
  formatIst,
  matchAnnouncementRow,
} = require('./announcementLatencyBenchmark');

/**
 * Format date to DD-MM-YYYY for NSE query windows.
 * @param {Date} d
 * @returns {string}
 */
function formatDmy(d) {
  const day = String(d.getDate()).padStart(2, '0');
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const yr = d.getFullYear();
  return `${day}-${mon}-${yr}`;
}

/**
 * Format date to YYYYMMDD for BSE query windows.
 * @param {Date} d
 * @returns {string}
 */
function formatYmdNoDash(d) {
  const yr = d.getFullYear();
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${yr}${mon}${day}`;
}

/**
 * Calculate percentile value from a sorted array of numbers.
 * @param {Array<number>} sortedArr
 * @param {number} p - Percentile between 0 and 100
 * @returns {number|null}
 */
function calculatePercentile(sortedArr, p) {
  if (!sortedArr || sortedArr.length === 0) return null;
  const index = (p / 100) * (sortedArr.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  return Number((sortedArr[lower] * (1 - weight) + sortedArr[upper] * weight).toFixed(2));
}

/**
 * Compute summary statistics (min, p25, median, mean, p75, p90, max) for numeric latencies.
 * @param {Array<number>} values - Array of duration values in seconds
 * @returns {Object}
 */
function computeMetricStats(values = []) {
  const valid = values
    .filter((v) => typeof v === 'number' && !Number.isNaN(v))
    .sort((a, b) => a - b);
  if (valid.length === 0) {
    return {
      count: 0,
      min: null,
      p25: null,
      median: null,
      mean: null,
      p75: null,
      p90: null,
      max: null,
    };
  }

  const sum = valid.reduce((acc, cur) => acc + cur, 0);
  const mean = Number((sum / valid.length).toFixed(2));

  return {
    count: valid.length,
    min: valid[0],
    p25: calculatePercentile(valid, 25),
    median: calculatePercentile(valid, 50),
    mean,
    p75: calculatePercentile(valid, 75),
    p90: calculatePercentile(valid, 90),
    max: valid[valid.length - 1],
  };
}

/**
 * Run the corporate announcement alert latency benchmark.
 *
 * @param {Object} [options]
 * @param {number} [options.days=7] - Lookback window in days for alert emails
 * @param {number} [options.limit=50] - Maximum alerts to process
 * @param {string} [options.telegram] - Path to Telegram chat export JSON
 * @param {string} [options.source='both'] - 'email', 'telegram', or 'both'
 * @param {string} [options.outJson] - Destination path for JSON output
 * @param {string} [options.outExcel] - Destination path for Excel workbook
 * @returns {Promise<Object>} Benchmark result DTO
 */
async function runAlertLatencyBenchmark(options = {}) {
  const limit = options.limit || 50;
  const days = options.days || 7;
  const source = options.source || 'both';

  const defaultTgPath = path.resolve(__dirname, '../../../data/ChatExport_StockScans Alerts');
  let tgPath = options.telegram;
  if (tgPath && !fs.existsSync(tgPath)) {
    const fromRoot = path.resolve(__dirname, '../../../', options.telegram);
    if (fs.existsSync(fromRoot)) tgPath = fromRoot;
  }
  if (!tgPath && fs.existsSync(defaultTgPath)) {
    tgPath = defaultTgPath;
  }

  const collectedAlerts = [];
  const cutoffEpoch = Date.now() - days * 24 * 60 * 60 * 1000;

  // 1. Ingest Telegram alerts if provided or found in data/
  if ((source === 'both' || source === 'telegram') && tgPath) {
    try {
      const tgAlerts = parseTelegramExportFile(tgPath);
      // Filter by days lookback
      const recentTg = tgAlerts.filter((a) => !a.alertEpoch || a.alertEpoch >= cutoffEpoch);
      collectedAlerts.push(...recentTg);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[alertLatencyBenchmark] Telegram parsing failed: ${err.message}`);
    }
  }

  // 2. Ingest Gmail alerts
  if (source === 'both' || source === 'email') {
    try {
      const fetcher = new GmailAlertFetcher();
      const emailAlerts = await fetcher.fetchAlerts({ days, limit: limit * 2 });
      collectedAlerts.push(...emailAlerts);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[alertLatencyBenchmark] Gmail fetch failed: ${err.message}`);
    }
  }

  if (collectedAlerts.length === 0) {
    throw new Error('No alert announcements could be collected from Gmail or Telegram.');
  }

  // Merge alerts across channels and sort by newest first
  const alertsByKey = new Map();
  for (const a of collectedAlerts) {
    const key = a.ssDocKey ? a.ssDocKey : `${a.companyId}_${a.title.slice(0, 40)}`;
    const existing = alertsByKey.get(key);

    if (existing) {
      if (a.channel === 'telegram') {
        existing.telegramEpoch = a.alertEpoch;
        existing.telegramDateStr = a.alertDateStr;
      } else if (a.channel === 'email') {
        existing.emailEpoch = a.alertEpoch;
        existing.emailDateStr = a.alertDateStr;
      }
      existing.channel = 'telegram + email';
      // Pick earliest arrival time across channels
      if (a.alertEpoch && (!existing.alertEpoch || a.alertEpoch < existing.alertEpoch)) {
        existing.alertEpoch = a.alertEpoch;
        existing.alertDateStr = a.alertDateStr;
      }
    } else {
      const entry = { ...a };
      if (a.channel === 'telegram') {
        entry.telegramEpoch = a.alertEpoch;
        entry.telegramDateStr = a.alertDateStr;
      } else if (a.channel === 'email') {
        entry.emailEpoch = a.alertEpoch;
        entry.emailDateStr = a.alertDateStr;
      }
      alertsByKey.set(key, entry);
    }
  }

  const sortedAlerts = [...alertsByKey.values()]
    .sort((a, b) => (b.alertEpoch || 0) - (a.alertEpoch || 0))
    .slice(0, limit);

  // 3. Process each alert against Stockscans, NSE, and BSE
  const records = [];
  const processedCompanies = new Set();
  const companyAnnouncementsCache = new Map();
  const nseAnnouncementsCache = new Map();
  const bseAnnouncementsCache = new Map();

  for (let i = 0; i < sortedAlerts.length; i++) {
    const alert = sortedAlerts[i];
    processedCompanies.add(alert.companyId);

    // Resolve company identity
    const companyMasterEntry = findByTicker(alert.symbol);
    const nseSymbol =
      alert.exchange === 'NSE' ? alert.symbol : resolveToNseTicker(alert.symbol) || alert.symbol;
    const bseScrip =
      alert.exchange === 'BSE'
        ? alert.symbol
        : companyMasterEntry?.bseTicker || companyMasterEntry?.bseSymbol || null;

    // A. Query Stockscans announcements (with in-memory cache to avoid redundant API hits)
    let ssCreatedAt = null;
    let ssEpoch = null;
    let ssDocKey = alert.ssDocKey || null;

    if (!companyAnnouncementsCache.has(alert.companyId)) {
      try {
        const ssRes = await stockscans.announcements([alert.companyId], 0);
        companyAnnouncementsCache.set(alert.companyId, ssRes.companyAnnouncements || []);
      } catch (err) {
        companyAnnouncementsCache.set(alert.companyId, []);
      }
    }

    const ssRows = companyAnnouncementsCache.get(alert.companyId) || [];

    // Match by exact ssUrl / ssDocKey if present, or fuzzy title
    const matchedSs =
      ssRows.find((r) => r.ssUrl && ssDocKey && r.ssUrl.includes(ssDocKey)) ||
      ssRows.find(
        (r) =>
          r.title &&
          alert.title &&
          r.title.toLowerCase().includes(alert.title.toLowerCase().slice(0, 30))
      ) ||
      ssRows[0];

    if (matchedSs) {
      ssCreatedAt = matchedSs.createdAt;
      ssEpoch = parseIstTimestamp(ssCreatedAt);
      if (matchedSs.ssUrl) ssDocKey = matchedSs.ssUrl;
    }

    // B. Query NSE & BSE for official exchange filings around alert date
    const now = Date.now();
    const alertDate = alert.alertEpoch ? new Date(alert.alertEpoch) : new Date();
    const toDateMs = Math.min(alertDate.getTime() + 1 * 24 * 60 * 60 * 1000, now);
    const fromDate = formatDmy(new Date(alertDate.getTime() - 5 * 24 * 60 * 60 * 1000));
    const toDate = formatDmy(new Date(toDateMs));
    const bseFromDate = formatYmdNoDash(new Date(alertDate.getTime() - 5 * 24 * 60 * 60 * 1000));
    const bseToDate = formatYmdNoDash(new Date(toDateMs));

    let nseRows = [];
    if (nseSymbol) {
      const nseCacheKey = `${nseSymbol}_${fromDate}_${toDate}`;
      if (nseAnnouncementsCache.has(nseCacheKey)) {
        nseRows = nseAnnouncementsCache.get(nseCacheKey);
      } else {
        try {
          nseRows = await nse.getCorporateAnnouncements({
            symbol: nseSymbol,
            fromDate,
            toDate,
          });
          nseAnnouncementsCache.set(nseCacheKey, nseRows);
        } catch (err) {
          nseRows = [];
        }
      }
    }

    let bseRows = [];
    if (bseScrip) {
      const bseCacheKey = `${bseScrip}_${bseFromDate}_${bseToDate}`;
      if (bseAnnouncementsCache.has(bseCacheKey)) {
        bseRows = bseAnnouncementsCache.get(bseCacheKey);
      } else {
        try {
          const bseRes = await bse.getAnnouncements(bseScrip, bseFromDate, bseToDate);
          bseRows = Array.isArray(bseRes) ? bseRes : bseRes?.Table || [];
          bseAnnouncementsCache.set(bseCacheKey, bseRows);
        } catch (err) {
          bseRows = [];
        }
      }
    }

    // Match candidate rows across exchanges
    const mockRow = {
      title: alert.title,
      description: alert.description,
      createdAt: ssCreatedAt || alert.alertDateStr,
    };
    const { nseMatch, bseMatch } = matchAnnouncementRow(mockRow, nseRows, bseRows);

    // Timestamps
    const nseDissemStr = nseMatch?.exchdisstime || nseMatch?.an_dt || null;
    const nseEpoch = parseIstTimestamp(nseDissemStr);

    const bseDissemStr = bseMatch?.DissemDT || bseMatch?.DT_TM || bseMatch?.NEWS_DT || null;
    const bseEpoch = parseIstTimestamp(bseDissemStr);

    // Determine earliest exchange dissemination
    let earliestEpoch = null;
    let _earliestDissemStr = null;
    let earliestSource = null;
    let exchangeAttachmentUrl = null;

    if (nseEpoch && bseEpoch) {
      if (nseEpoch <= bseEpoch) {
        earliestEpoch = nseEpoch;
        _earliestDissemStr = nseDissemStr;
        earliestSource = 'NSE';
        exchangeAttachmentUrl = nseMatch?.attchmntFile || null;
      } else {
        earliestEpoch = bseEpoch;
        _earliestDissemStr = bseDissemStr;
        earliestSource = 'BSE';
        exchangeAttachmentUrl = bseMatch?.ATTACHMENTNAME
          ? `https://www.bseindia.com/xml-data/corpfiling/AttachLive/${bseMatch.ATTACHMENTNAME}`
          : null;
      }
    } else if (nseEpoch) {
      earliestEpoch = nseEpoch;
      _earliestDissemStr = nseDissemStr;
      earliestSource = 'NSE';
      exchangeAttachmentUrl = nseMatch?.attchmntFile || null;
    } else if (bseEpoch) {
      earliestEpoch = bseEpoch;
      _earliestDissemStr = bseDissemStr;
      earliestSource = 'BSE';
      exchangeAttachmentUrl = bseMatch?.ATTACHMENTNAME
        ? `https://www.bseindia.com/xml-data/corpfiling/AttachLive/${bseMatch.ATTACHMENTNAME}`
        : null;
    }

    // Document links
    let stockscansDocumentUrl = null;
    if (ssDocKey) {
      stockscansDocumentUrl = ssDocKey.startsWith('http')
        ? ssDocKey
        : `https://assets.stockscans.in/docs/${ssDocKey}`;
    }

    // Compute Latency Deltas (in seconds)
    let ingestionLagSeconds = null;
    let dispatchLagSeconds = null;
    let totalLagSeconds = null;

    if (earliestEpoch && ssEpoch) {
      ingestionLagSeconds = Math.round((ssEpoch - earliestEpoch) / 1000);
    }
    if (ssEpoch && alert.alertEpoch) {
      dispatchLagSeconds = Math.round((alert.alertEpoch - ssEpoch) / 1000);
    }
    if (earliestEpoch && alert.alertEpoch) {
      totalLagSeconds = Math.round((alert.alertEpoch - earliestEpoch) / 1000);
    }

    records.push({
      index: i + 1,
      alertId: alert.alertId,
      companyId: alert.companyId,
      companyName: alert.companyName,
      symbol: alert.symbol,
      exchange: alert.exchange,
      channel: alert.channel,
      title: alert.title,
      description: alert.description,
      earliestSource: earliestSource || 'Unmatched',
      exchangeDissemIst: earliestEpoch ? formatIst(earliestEpoch) : 'N/A',
      exchangeDissemEpoch: earliestEpoch,
      stockscansCreatedAtIst: ssEpoch ? formatIst(ssEpoch) : 'N/A',
      stockscansCreatedAtEpoch: ssEpoch,
      alertReceivedIst: alert.alertEpoch ? formatIst(alert.alertEpoch) : 'N/A',
      alertReceivedEpoch: alert.alertEpoch,
      telegramReceivedIst: alert.telegramEpoch ? formatIst(alert.telegramEpoch) : 'N/A',
      emailReceivedIst: alert.emailEpoch ? formatIst(alert.emailEpoch) : 'N/A',
      ingestionLagSeconds,
      dispatchLagSeconds,
      totalLagSeconds,
      exchangeAttachmentUrl,
      stockscansDocumentUrl,
    });

    // Pacing delay to avoid rate limits (250ms normal pacing, with 2s cooldown every 25 requests)
    if (i < sortedAlerts.length - 1) {
      if ((i + 1) % 25 === 0) {
        await new Promise((r) => setTimeout(r, 2000));
      } else {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }

  // 4. Calculate Aggregate Statistics
  const ingestionLags = records.map((r) => r.ingestionLagSeconds).filter((v) => v !== null);
  const dispatchLags = records.map((r) => r.dispatchLagSeconds).filter((v) => v !== null);
  const totalLags = records.map((r) => r.totalLagSeconds).filter((v) => v !== null);

  const summary = {
    totalAlertsEvaluated: records.length,
    distinctCompaniesCount: processedCompanies.size,
    matchedWithExchangeCount: records.filter((r) => r.exchangeDissemEpoch !== null).length,
    matchedWithStockscansDbCount: records.filter((r) => r.stockscansCreatedAtEpoch !== null).length,
    ingestionLag: computeMetricStats(ingestionLags),
    dispatchLag: computeMetricStats(dispatchLags),
    totalLag: computeMetricStats(totalLags),
  };

  const outputDto = {
    schemaVersion: '1.0.0',
    benchmarkType: 'alert_latency_benchmark',
    generatedAt: new Date().toISOString(),
    summary,
    records,
  };

  // 5. Save output artifacts
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const defaultDir = path.resolve(__dirname, '../../../data/runs');
  fs.mkdirSync(defaultDir, { recursive: true });

  const resolvedJsonPath =
    options.outJson || path.join(defaultDir, `stockscans-alert-benchmark-${timestamp}.json`);
  const resolvedExcelPath =
    options.outExcel || path.join(defaultDir, `stockscans-alert-benchmark-${timestamp}.xlsx`);

  fs.writeFileSync(resolvedJsonPath, JSON.stringify(outputDto, null, 2), 'utf8');

  // Generate Excel workbook via Python openpyxl script
  const scriptPath = path.resolve(__dirname, 'exportAlertBenchmarkExcel.py');
  try {
    cp.execSync(`python3 "${scriptPath}" "${resolvedJsonPath}" "${resolvedExcelPath}"`, {
      encoding: 'utf8',
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`[alertLatencyBenchmark] Excel export warning: ${err.message}`);
  }

  return {
    dto: outputDto,
    jsonPath: resolvedJsonPath,
    excelPath: resolvedExcelPath,
  };
}

module.exports = {
  runAlertLatencyBenchmark,
  computeMetricStats,
  calculatePercentile,
  formatDmy,
  formatYmdNoDash,
};
