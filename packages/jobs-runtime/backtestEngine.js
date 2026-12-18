#!/usr/bin/env node
'use strict';

/**
 * backtestEngine — CLI runner for full-market NSE+BSE strategy backtesting.
 *
 * Usage:
 *   yarn backtest:fetch-ohlcv [--concurrency 20] [--exchange ALL|NSE|BSE] [--limit N] [--refresh]
 *   yarn backtest:run [--band 1.5] [--wait 15] [--hold 21] [--entry-mode close_band]
 *                     [--pullback-mode any] [--exchange ALL|NSE|BSE] [--limit N]
 *                     [--dry-run] [--no-pdf] [--out path.json]
 *   yarn backtest:all [options]
 */

const fs = require('fs');
const path = require('path');
const { nse, bse } = require('@stock/api');
const {
  createBacktestSession,
  createStopLossSweepSession,
  createClubbedBacktestSession,
  generateBacktestPdf,
  generateClubbedBacktestPdf,
} = require('@stock/api/backtest');
const { StorageService } = require('@stock/cloud-utils');
const { loadEnv, argValue } = require('./lib/env');
const db = require('./lib/db');
const { istDate } = require('./lib/ist');
const {
  syncBhavcopyCorpus,
  backfillDualListedFromBse,
  streamOhlcvCorpus,
} = require('./lib/ohlcvCorpus');
const { loadCatalystFeed } = require('./lib/catalystFeed');

const CREATOR = 'backtest-engine';

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function lastArgValue(flag, fallback) {
  const idx = process.argv.lastIndexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  return process.argv[idx + 1];
}

function numArg(flag, fallback) {
  const raw = lastArgValue(flag, null);
  if (raw == null) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

async function runBacktest(opts = {}) {
  const {
    mode = lastArgValue('--mode', 'run'),
    exchange = lastArgValue('--exchange', 'ALL').toUpperCase(),
    limit = numArg('--limit', Infinity),
    concurrency = numArg('--concurrency', 25),
    nseFromDate = lastArgValue('--nse-from', '1994-11-01'),
    bseFromDate = lastArgValue('--bse-from', '2006-01-01'),
    toDate = lastArgValue('--to', istDate().toISOString().slice(0, 10)),
    dryRun = hasFlag('--dry-run'),
    noPdf = hasFlag('--no-pdf'),
    outPath = lastArgValue('--out', null),
    params = {
      volLookback: numArg('--vol-lookback', 60),
      volMultiplier: numArg('--vol-mult', 3.0),
      emaPeriod: numArg('--ema-period', 9),
      bandPct: numArg('--band', 1.5),
      maxWaitDays: numArg('--wait', 15),
      holdDays: numArg('--hold', 21),
      entryMode: lastArgValue('--entry-mode', 'close_band'),
      pullbackMode: lastArgValue('--pullback-mode', 'any'),
      roundTripCostPct: numArg('--cost-pct', 0.25),
    },
  } = opts;

  let fetchStats = null;
  if (mode === 'backfill-bse') {
    console.error(
      `[backtest] Backfilling 2006-2021 dual-listed history from BSE archives (conc=${concurrency})...`
    );
    fetchStats = await backfillDualListedFromBse({
      bseClient: bse,
      fromDate: lastArgValue('--bse-from', '2006-01-01'),
      toDate: lastArgValue('--bse-to', '2021-12-31'),
      concurrency,
      onProgress: (ev) => {
        console.error(
          `[bhavcopy] ${ev.exchange} ${ev.year}: ${ev.days} days, ${ev.rows} rows (${ev.elapsedMs} ms)`
        );
      },
    });
    return { mode, fetchStats, filesTouched: StorageService.touchedFiles() };
  }
  if (mode === 'fetch' || mode === 'all' || hasFlag('--fetch')) {
    console.error(
      `[backtest] Syncing NSE (${nseFromDate}..) & BSE (${bseFromDate}..) daily Bhavcopy archives (exchange=${exchange}, conc=${concurrency})...`
    );
    fetchStats = await syncBhavcopyCorpus({
      nseClient: nse,
      bseClient: bse,
      exchange,
      nseFromDate,
      bseFromDate,
      toDate,
      concurrency,
      onProgress: (ev) => {
        console.error(
          `[bhavcopy] ${ev.exchange} ${ev.year}: ${ev.days} trading days, ${ev.rows} equity rows (${ev.elapsedMs} ms)`
        );
      },
    });
    if (mode === 'fetch') {
      return { mode, fetchStats, filesTouched: StorageService.touchedFiles() };
    }
  }

  if (mode === 'sl-sweep') {
    const minTurnoverCr = numArg('--min-turnover-cr', 1.0);
    console.error(
      `[backtest] Running stop-loss optimization sweep (minTurnoverCr=${minTurnoverCr})...`
    );
    const slSession = createStopLossSweepSession({ params, minTurnoverCr });
    await streamOhlcvCorpus({
      exchange,
      limit,
      onTicker: (entry) => slSession.processTicker(entry),
    });
    return slSession.finalize();
  }

  if (mode === 'clubbed') {
    const minTurnoverCr = numArg('--min-turnover-cr', 1.0);
    const highScoreThreshold = numArg('--min-score', 60);
    const windowBeforeDays = numArg('--window-before', 14);
    const windowAfterDays = numArg('--window-after', 10);
    const customCatalystsFile = lastArgValue('--catalysts', null);
    const { signals, sourceCounts } = loadCatalystFeed({
      dbModule: db,
      customCatalystsFile,
      minDealValueCr: numArg('--min-deal-cr', 5),
    });
    console.error(
      `[backtest] Running clubbed catalyst + technical backtest (${signals.length} catalysts, minScore=${highScoreThreshold})...`
    );
    const clubSession = createClubbedBacktestSession({
      catalystSignals: signals,
      params,
      windowBeforeDays,
      windowAfterDays,
      highScoreThreshold,
      minTurnoverCr,
    });
    await streamOhlcvCorpus({
      exchange,
      limit,
      onTicker: (entry) => clubSession.processTicker(entry),
    });
    const res = clubSession.finalize();
    const today = istDate().toISOString().slice(0, 10);
    const yyyymmdd = today.replace(/-/g, '');
    const dto = {
      id: db.makeId(
        'rpt',
        CREATOR,
        `clubbed_vol3x_ema9_${exchange.toLowerCase()}`,
        today,
        JSON.stringify({ params, highScoreThreshold, windowBeforeDays })
      ),
      type: 'backtest_report',
      creator: CREATOR,
      date: today,
      companyId: null,
      companyIds: [],
      summary: `Clubbed High-Score Catalyst + Vol>3x + 9EMA Pullback (${res.cohorts.highScoreClubbed.n} trades vs ${res.cohorts.unclubbedSamePeriodAll.n} control): 21D Hold Net lift ${res.liftVsSamePeriodBaseline.allUniverse.hold21dNetMeanLiftPct}%.`,
      sourceCounts,
      ...res,
    };
    let pdfPath = null;
    if (!noPdf) {
      const relPdf = path.join('assets', 'backtest', `clubbed_catalyst_backtest_${yyyymmdd}.pdf`);
      pdfPath = path.join(StorageService.resolveDataRoot(), relPdf);
      await generateClubbedBacktestPdf(dto, pdfPath);
      dto.pdfAsset = relPdf;
    }
    if (!dryRun) db.saveReport(dto);
    return {
      id: dto.id,
      pdfPath,
      sourceCounts,
      overlayConfig: res.overlayConfig,
      cohorts: res.cohorts,
      byCatalystSource: res.byCatalystSource,
      timingSplitHighScore: res.timingSplitHighScore,
      liftVsSamePeriodBaseline: res.liftVsSamePeriodBaseline,
      portfolios: res.portfolios,
      examples: res.examples,
      filesTouched: { db: db.touchedFiles(), storage: StorageService.touchedFiles(), pdf: pdfPath },
    };
  }

  console.error(`[backtest] Streaming OHLCV corpus & evaluating strategy + sensitivity grid...`);
  const t0 = Date.now();
  const session = createBacktestSession({ params });

  const { streamedCount } = await streamOhlcvCorpus({
    exchange,
    limit,
    onTicker: (entry) => session.processTicker(entry),
  });

  const result = session.finalize();
  const durationSec = Math.round((Date.now() - t0) / 100) / 10;
  const today = istDate().toISOString().slice(0, 10);
  const yyyymmdd = today.replace(/-/g, '');

  const dto = {
    id: db.makeId(
      'rpt',
      CREATOR,
      `vol3x_ema9_${exchange.toLowerCase()}`,
      today,
      JSON.stringify(params)
    ),
    type: 'backtest_report',
    creator: CREATOR,
    date: today,
    companyId: null,
    companyIds: [],
    summary: `Volume > ${params.volMultiplier}x 60D avg + ${params.bandPct}% 9EMA pullback (${params.entryMode}, ${params.pullbackMode}) across ${result.dataStats.tickersWithValidSegments} NSE/BSE stocks (${result.dataStats.minDate} to ${result.dataStats.maxDate}): ${result.baseline.n} trades; 1M Peak MFE mean ${result.baseline.mfeHighGross?.meanPct}% / med ${result.baseline.mfeHighGross?.medianPct}%; Causal 21D Hold net mean ${result.baseline.causalExits?.hold_21d?.net?.meanPct}%.`,
    durationSec,
    streamedCount,
    fetchStats,
    ...result,
  };

  let pdfPath = null;
  if (!noPdf) {
    const relPdf = path.join('assets', 'backtest', `volume_spike_9ema_pullback_${yyyymmdd}.pdf`);
    const absPdf = path.join(StorageService.resolveDataRoot(), relPdf);
    await generateBacktestPdf(dto, absPdf);
    dto.pdfAsset = relPdf;
    pdfPath = absPdf;
  }

  if (!dryRun) {
    db.saveReport(dto);
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), JSON.stringify(dto, null, 2));
  }

  return {
    id: dto.id,
    date: dto.date,
    durationSec,
    pdfPath,
    dataStats: dto.dataStats,
    baseline: {
      n: dto.baseline.n,
      tickers: dto.baseline.tickers,
      eventsDetected: dto.baseline.eventsDetected,
      fillRatePct: dto.baseline.fillRatePct,
      mfeHighGross: dto.baseline.mfeHighGross,
      mae: dto.baseline.mae,
      benchmark21dMeanPct: dto.baseline.benchmark21dMeanPct,
      excessHold21dNet: dto.baseline.excessHold21dNet,
      causalExits: dto.baseline.causalExits,
    },
    liquid1Cr: {
      n: dto.liquid1Cr.n,
      mfeHighGross: dto.liquid1Cr.mfeHighGross,
      causalExits: dto.liquid1Cr.causalExits,
    },
    bullishLiquid1Cr: {
      n: dto.bullishLiquid1Cr.n,
      mfeHighGross: dto.bullishLiquid1Cr.mfeHighGross,
      causalExits: dto.bullishLiquid1Cr.causalExits,
    },
    portfolios: dto.portfolios,
    filesTouched: {
      db: db.touchedFiles(),
      storage: StorageService.touchedFiles(),
      pdf: pdfPath,
    },
  };
}

async function main() {
  loadEnv(argValue('--env-file'));
  const output = await runBacktest();
  console.log(JSON.stringify(output, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[backtest] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { runBacktest };
