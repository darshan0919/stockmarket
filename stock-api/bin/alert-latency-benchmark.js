#!/usr/bin/env node
'use strict';

/**
 * @fileoverview CLI entry point for the Stockscans Corporate Announcement Alert Latency Benchmark.
 *
 * Usage:
 *   yarn alert-latency-benchmark [--days <n>] [--limit <n>] [--telegram <path>] [--out-json <path>] [--out-excel <path>]
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { runAlertLatencyBenchmark } = require('../src/analyzers/alertLatencyBenchmark');

function parseArgs(argv) {
  const opts = {
    days: 7,
    limit: 50,
    source: 'both',
    telegram: null,
    outJson: null,
    outExcel: null,
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--days' && argv[i + 1]) {
      opts.days = parseInt(argv[++i], 10);
    } else if (arg === '--limit' && argv[i + 1]) {
      opts.limit = parseInt(argv[++i], 10);
    } else if (arg === '--source' && argv[i + 1]) {
      opts.source = argv[++i];
    } else if (arg === '--telegram' && argv[i + 1]) {
      const p = argv[++i];
      const fromCwd = path.resolve(process.cwd(), p);
      const fromRoot = path.resolve(__dirname, '../../', p);
      opts.telegram = require('fs').existsSync(fromCwd) ? fromCwd : fromRoot;
    } else if (arg === '--out-json' && argv[i + 1]) {
      opts.outJson = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--out-excel' && argv[i + 1]) {
      opts.outExcel = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--help' || arg === '-h') {
      // eslint-disable-next-line no-console
      console.log(`
Stockscans Announcement Alert Latency Benchmark CLI

Options:
  --days <number>       Days to look back for alerts in Gmail (default: 7)
  --limit <number>      Maximum alert filings to benchmark (default: 50)
  --source <type>       'email', 'telegram', or 'both' (default: both)
  --telegram <file>     Path to Telegram exported chat JSON file (result.json)
  --out-json <path>     Explicit path for output JSON artifact
  --out-excel <path>    Explicit path for output Excel workbook (.xlsx)
  --help, -h            Show this help text
`);
      process.exit(0);
    }
  }

  return opts;
}

function formatDuration(sec) {
  if (sec === null || sec === undefined) return 'N/A';
  const sign = sec < 0 ? '-' : '';
  const abs = Math.abs(sec);
  const m = Math.floor(abs / 60);
  const s = Math.round(abs % 60);
  return `${sign}${m}m ${s < 10 ? '0' : ''}${s}s`;
}

async function main() {
  const opts = parseArgs(process.argv);

  // eslint-disable-next-line no-console
  console.log('Running Stockscans Alert Latency Benchmark...');
  // eslint-disable-next-line no-console
  console.log(`Options: lookback=${opts.days} days, limit=${opts.limit}, source=${opts.source}`);

  const startTime = Date.now();
  const { dto, jsonPath, excelPath } = await runAlertLatencyBenchmark(opts);
  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);

  const { summary } = dto;
  const tot = summary.totalAlertsEvaluated;
  const medTotal = summary.totalLag?.median;
  const medIngest = summary.ingestionLag?.median;
  const medDispatch = summary.dispatchLag?.median;
  const p90Total = summary.totalLag?.p90;

  // eslint-disable-next-line no-console
  console.log(
    `\nBenchmark completed in ${durationSec}s across ${tot} alerts (${summary.distinctCompaniesCount} distinct companies).`
  );
  // eslint-disable-next-line no-console
  console.log(`- Median Ingestion Lag (Stockscans DB vs Exchange): ${formatDuration(medIngest)}`);
  // eslint-disable-next-line no-console
  console.log(
    `- Median Dispatch Lag (Alert Delivered vs Stockscans DB): ${formatDuration(medDispatch)}`
  );
  // eslint-disable-next-line no-console
  console.log(
    `- Median Total Real-World Alert Lag: ${formatDuration(medTotal)} (P90: ${formatDuration(p90Total)})`
  );
  // eslint-disable-next-line no-console
  console.log(`\nArtifacts generated:`);
  // eslint-disable-next-line no-console
  console.log(`- JSON DTO: ${jsonPath}`);
  // eslint-disable-next-line no-console
  console.log(`- Excel (.xlsx): ${excelPath}`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(`Benchmark failed: ${err.message}`);
  process.exit(1);
});
