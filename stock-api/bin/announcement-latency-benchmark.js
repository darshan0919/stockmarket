#!/usr/bin/env node
'use strict';

/**
 * @fileoverview announcement-latency-benchmark.js
 *
 * Benchmarks corporate announcement speeds across Stockscans, NSE, and BSE.
 * Analyzes exact broadcast/dissemination timestamps, measures ingestion lag,
 * and detects batching/polling signatures in upstream aggregators.
 *
 * Usage:
 *   yarn workspace @stock/api announcement-latency-benchmark
 *   yarn announcement-latency-benchmark --limit 100 --companies RELIANCE,TCS,INFY,HDFCBANK
 *   yarn announcement-latency-benchmark --format markdown --out report.md
 *   yarn announcement-latency-benchmark --json
 */

const fs = require('fs');
const path = require('path');
const { loadEnv, argValue, hasFlag } = require('../../packages/jobs-runtime/lib/env.js');
const {
  runAnnouncementLatencyBenchmark,
  renderBenchmarkMarkdown,
  DEFAULT_BENCHMARK_COMPANIES,
} = require('../src/analyzers/announcementLatencyBenchmark');

/**
 * Format matched announcement samples into CSV.
 * @param {Array<Object>} samples
 * @returns {string}
 */
function formatCsv(samples) {
  const headers = [
    'Symbol',
    'CompanyId',
    'Date',
    'Title',
    'Stockscans_CreatedAt',
    'NSE_ExchDissTime',
    'BSE_DissemDT',
    'LagFromFastestExchange_Seconds',
    'LagFromFastestExchange_Minutes',
    'LagFromNSE_Seconds',
    'LagFromBSE_Seconds',
    'BSE_vs_NSE_Seconds',
    'FastestSource',
    'Verdict',
  ];

  const rows = samples.map((s) => [
    s.symbol,
    s.companyId,
    s.date,
    `"${(s.title || '').replace(/"/g, '""')}"`,
    s.stockscans.createdAt,
    s.nse?.exchdisstime || s.nse?.sort_date || '',
    s.bse?.DissemDT || '',
    s.lagFromFastestExchangeSeconds ?? '',
    s.lagFromFastestExchangeSeconds !== null
      ? (s.lagFromFastestExchangeSeconds / 60).toFixed(2)
      : '',
    s.lagFromNseSeconds ?? '',
    s.lagFromBseSeconds ?? '',
    s.bseVsNseSeconds ?? '',
    s.fastestSource,
    `"${s.verdict}"`,
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Format executive summary and evidence table for console.
 * @param {Object} result
 */
function printConsoleSummary(result) {
  const { summary, samples, companies } = result;

  // eslint-disable-next-line no-console
  console.log('\n================================================================================');
  // eslint-disable-next-line no-console
  console.log('       CORPORATE ANNOUNCEMENTS MULTI-SOURCE SPEED & LATENCY BENCHMARK          ');
  // eslint-disable-next-line no-console
  console.log('================================================================================\n');

  // eslint-disable-next-line no-console
  console.log(
    `Sample Size:      ${summary.totalAnnouncementsSampled} announcements across ${companies.length} companies`
  );
  // eslint-disable-next-line no-console
  console.log(
    `Median Lag:       ${summary.lagMetrics.medianLagMinutes} minutes (${summary.lagMetrics.medianLagSeconds}s)`
  );
  // eslint-disable-next-line no-console
  console.log(
    `Mean (Avg) Lag:   ${summary.lagMetrics.meanLagMinutes} minutes (${summary.lagMetrics.meanLagSeconds}s)`
  );
  // eslint-disable-next-line no-console
  console.log(
    `P90 Lag:          ${summary.lagMetrics.p90LagMinutes} minutes (${summary.lagMetrics.p90LagSeconds}s)`
  );
  // eslint-disable-next-line no-console
  console.log(
    `Min Lag:          ${summary.lagMetrics.minLagMinutes} minutes (${summary.lagMetrics.minLagSeconds}s)`
  );
  // eslint-disable-next-line no-console
  console.log(
    `Max Lag:          ${summary.lagMetrics.maxLagMinutes} minutes (${summary.lagMetrics.maxLagSeconds}s)`
  );
  // eslint-disable-next-line no-console
  console.log(`Polling Pattern:  ${summary.batchingAnalysis.suspectedPollingInterval}`);
  // eslint-disable-next-line no-console
  console.log(
    `Fastest Source:   NSE (${summary.speedComparison.nseFastestCount}) | BSE (${summary.speedComparison.bseFastestCount}) | Stockscans (${summary.speedComparison.stockscansFastestCount})`
  );
  // eslint-disable-next-line no-console
  console.log('\n--------------------------------------------------------------------------------');
  // eslint-disable-next-line no-console
  console.log('Sample Evidence (Top 15 Announcements):');
  // eslint-disable-next-line no-console
  console.log('--------------------------------------------------------------------------------');

  const preview = samples.slice(0, 15);
  for (const [i, s] of preview.entries()) {
    const lagStr =
      s.lagFromFastestExchangeSeconds !== null
        ? `+${(s.lagFromFastestExchangeSeconds / 60).toFixed(1)}m (${s.lagFromFastestExchangeSeconds}s)`
        : 'N/A';
    const nseT = s.nse?.exchdisstime || s.nse?.sort_date || 'N/A';
    const bseT = s.bse?.DissemDT ? s.bse.DissemDT.split('.')[0].replace('T', ' ') : 'N/A';
    const ssT = s.stockscans.createdAt.split('.')[0].replace('T', ' ');

    // eslint-disable-next-line no-console
    console.log(
      `[#${String(i + 1).padStart(2, ' ')}] ${s.symbol.padEnd(10, ' ')} | ` +
        `Exch: ${nseT.padEnd(20, ' ')} | ` +
        `BSE: ${bseT.padEnd(19, ' ')} | ` +
        `SS: ${ssT} | ` +
        `Lag: ${lagStr.padEnd(12, ' ')} | ` +
        `Fastest: ${s.fastestSource}`
    );
    // eslint-disable-next-line no-console
    console.log(`     Subject: ${(s.title || '').slice(0, 75)}`);
  }

  // eslint-disable-next-line no-console
  console.log('================================================================================\n');
}

async function main() {
  loadEnv(argValue('--env-file'));

  const companiesArg = argValue('--companies');
  const companies = companiesArg
    ? companiesArg
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : DEFAULT_BENCHMARK_COMPANIES;

  const limitArg = argValue('--limit');
  const limit = limitArg ? parseInt(limitArg, 10) : 100;

  const perCompanyArg = argValue('--per-company') || argValue('--max-per-company');
  const maxPerCompany = perCompanyArg
    ? parseInt(perCompanyArg, 10)
    : Math.max(1, Math.ceil(limit / (companies.length || 1)));

  const daysArg = argValue('--days');
  const days = daysArg ? parseInt(daysArg, 10) : 35;

  let format = argValue('--format') || 'table';
  if (hasFlag('--json')) format = 'json';
  if (hasFlag('--markdown') || hasFlag('--report')) format = 'markdown';
  if (hasFlag('--csv')) format = 'csv';

  const outPath = argValue('--out') || argValue('--output');

  // eslint-disable-next-line no-console
  console.log(`[Benchmark] Starting multi-source announcement benchmark...`);
  // eslint-disable-next-line no-console
  console.log(`[Benchmark] Companies (${companies.length}): ${companies.join(', ')}`);
  // eslint-disable-next-line no-console
  console.log(
    `[Benchmark] Target sample size: ${limit} announcements | Lookback window: ${days} days\n`
  );

  try {
    const result = await runAnnouncementLatencyBenchmark({
      companies,
      limit,
      days,
      maxPerCompany,
    });

    if (format === 'json') {
      const jsonStr = JSON.stringify(result, null, 2);
      if (outPath) {
        fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
        fs.writeFileSync(outPath, jsonStr, 'utf8');
        // eslint-disable-next-line no-console
        console.log(`[Benchmark] JSON report saved to ${outPath}`);
      } else {
        // eslint-disable-next-line no-console
        console.log(jsonStr);
      }
      return;
    }

    if (format === 'csv') {
      const csvStr = formatCsv(result.samples);
      if (outPath) {
        fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
        fs.writeFileSync(outPath, csvStr, 'utf8');
        // eslint-disable-next-line no-console
        console.log(`[Benchmark] CSV report saved to ${outPath}`);
      } else {
        // eslint-disable-next-line no-console
        console.log(csvStr);
      }
      return;
    }

    if (format === 'markdown') {
      const mdStr = renderBenchmarkMarkdown(result);
      if (outPath) {
        fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
        fs.writeFileSync(outPath, mdStr, 'utf8');
        // eslint-disable-next-line no-console
        console.log(`[Benchmark] Markdown report saved to ${outPath}`);
      } else {
        // eslint-disable-next-line no-console
        console.log(mdStr);
      }
      return;
    }

    // Default: print console summary table
    printConsoleSummary(result);

    if (outPath) {
      const mdStr = renderBenchmarkMarkdown(result);
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(outPath, mdStr, 'utf8');
      // eslint-disable-next-line no-console
      console.log(`[Benchmark] Full report also saved to ${outPath}`);
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[Benchmark] Error running benchmark:', err);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
