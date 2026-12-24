#!/usr/bin/env node
'use strict';

/**
 * mtfRiskDaily — Daily cached job that builds and deploys the interactive
 * India MTF × Retail Risk Tracker static site to Vercel (https://mtf-risk.vercel.app).
 *
 * 100% NSE + BSE data sources (zero StockScans dependency):
 *   1. MTF Screener (`mtfTrading.getScreenerData()`): cached via `StorageService`
 *      at `cache/mtf-risk-screener-latest.json` by UTC fetch date.
 *   2. Shareholding Pattern (`Broad Public %`, `True Retail <= Rs 2L %`, `FII+DII %`,
 *      `Promoter 1Y Δ`): incremental BSE Reg 31 XBRL (`flag=23`, + NSE fallback)
 *      cached permanently per filing URL in `cache/mtf-risk-xbrl-shp.json`.
 *
 * Usage:
 *   yarn mtf-risk-daily [--dry-run] [--no-deploy] [--force]
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { mtfTrading, apiUsageTracker } = require('@stock/api');
const { StorageService } = require('@stock/cloud-utils');
const { loadEnv, hasFlag } = require('./lib/env');
const { resolveJobName } = require('./lib/scriptJobName');
const db = require('./lib/db');
const { loadXbrlShareholdingWithCache } = require('./lib/mtfRiskXbrlShp');
const {
  buildMtfRiskDataset,
  renderMtfRiskHtml,
  saveMtfRiskZones,
} = require('./lib/mtfRiskDashboard');

const SCREENER_CACHE_KEY = 'cache/mtf-risk-screener-latest.json';
const JOB_NAME = 'mtf-risk-daily';
const VERCEL_ALIAS = 'mtf-risk.vercel.app';

/**
 * Load or fetch MTF screener snapshot with StorageService caching.
 * @param {Object} storage
 * @param {{force?: boolean, mtfClient?: Object}} [opts]
 */
async function loadScreenerWithCache(storage, opts = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const cached = !opts.force ? storage.readJson(SCREENER_CACHE_KEY) : null;
  if (
    cached &&
    cached.fetchedDate === today &&
    cached.data &&
    Array.isArray(cached.data.all_stocks)
  ) {
    return { data: cached.data, asOfDate: cached.asOfDate, cacheHit: true };
  }
  const client = opts.mtfClient || mtfTrading;
  const data = await client.getScreenerData();
  let asOfDate = '';
  for (const s of data.all_stocks || []) {
    if (s.date && s.date > asOfDate) asOfDate = s.date;
  }
  await storage.saveJson(SCREENER_CACHE_KEY, {
    fetchedDate: today,
    asOfDate: asOfDate || today,
    data,
  });
  return { data, asOfDate: asOfDate || today, cacheHit: false };
}

/**
 * Extract active non-ETF equity symbols (MCap >= 100 Cr, MTF >= 1 Cr) prioritized by leverage.
 * @param {Object} screenerData
 * @returns {string[]}
 */
function extractTargetSymbols(screenerData) {
  const stocks = Array.isArray(screenerData?.all_stocks) ? screenerData.all_stocks : [];
  return stocks
    .filter((s) => {
      if (s.is_etf) return false;
      const mcapCr = Number(s.mcap_lakhs) / 100;
      const mtfCr = Number(s.combined_book_lakhs) / 100;
      const lev = Number(s.leverage_pct) || 0;
      return (
        Number.isFinite(mcapCr) &&
        mcapCr >= 100 &&
        Number.isFinite(mtfCr) &&
        mtfCr >= 1 &&
        (lev >= 1.0 || mtfCr >= 50)
      );
    })
    .sort((a, b) => (Number(b.leverage_pct) || 0) - (Number(a.leverage_pct) || 0))
    .slice(0, 450)
    .map((s) =>
      String(s.symbol || '')
        .trim()
        .toUpperCase()
    )
    .filter(Boolean);
}

/**
 * Deploy the static site directory to Vercel and alias to mtf-risk.vercel.app.
 * @param {string} outDir
 * @returns {string}
 */
function deployToVercel(outDir) {
  execFileSync('vercel', ['whoami'], { stdio: 'ignore' });
  const stdout = execFileSync('vercel', ['--yes', '--prod'], {
    cwd: outDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const match = stdout.match(/https:\/\/[a-zA-Z0-9.-]+\.vercel\.app/);
  const deployedUrl =
    (match && match[0]) ||
    stdout
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^https?:\/\//.test(l));
  if (deployedUrl) {
    execFileSync('vercel', ['alias', 'set', deployedUrl, VERCEL_ALIAS], {
      cwd: outDir,
      stdio: 'ignore',
    });
    return `https://${VERCEL_ALIAS}`;
  }
  return deployedUrl;
}

async function main() {
  loadEnv();
  const jobName = resolveJobName(JOB_NAME);
  mtfTrading.setJobName(jobName);

  const dryRun = hasFlag('--dry-run');
  const noDeploy = hasFlag('--no-deploy');
  const force = hasFlag('--force');

  StorageService.init();
  const screener = await loadScreenerWithCache(StorageService, { force });
  console.log(
    `[mtf-risk-daily] MTF screener asOf=${screener.asOfDate} rows=${screener.data.all_stocks.length} cacheHit=${screener.cacheHit}`
  );

  const targetSymbols = extractTargetSymbols(screener.data);
  const shp = await loadXbrlShareholdingWithCache(StorageService, targetSymbols, { force });
  console.log(
    `[mtf-risk-daily] XBRL Reg 31 SHP asOf=${shp.asOf} rows=${shp.rows.length} fetched=${shp.fetchedCount} cacheHit=${shp.cacheHit}`
  );

  const dataset = buildMtfRiskDataset(screener.data, shp.rows, { shpAsOf: shp.asOf });
  await saveMtfRiskZones(StorageService, dataset);
  const html = renderMtfRiskHtml(dataset);

  const outDir = db.assetPath('mtf-risk-web');
  if (!dryRun) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
    fs.writeFileSync(
      path.join(outDir, 'vercel.json'),
      JSON.stringify(
        {
          cleanUrls: true,
          headers: [
            {
              source: '/(.*)',
              headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }],
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );
    console.log(
      `[mtf-risk-daily] Wrote ${path.join(outDir, 'index.html')} (${(html.length / 1024).toFixed(1)} KB)`
    );
  }

  let liveUrl = null;
  if (!dryRun && !noDeploy) {
    liveUrl = deployToVercel(outDir);
    console.log(`[mtf-risk-daily] Deployed live URL: ${liveUrl}`);
  }

  if (apiUsageTracker && typeof apiUsageTracker.flush === 'function') {
    apiUsageTracker.flush(jobName);
  }
  console.log(
    `[mtf-risk-daily] Summary: doubleCrowd=${dataset.summary.zoneCounts.DOUBLE_CROWD} fuelSpark=${dataset.summary.zoneCounts.FUEL_SPARK} active=${dataset.summary.activeCount}`
  );
  return { dataset, liveUrl, outDir };
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[mtf-risk-daily] Fatal:', err);
    process.exit(1);
  });
}

module.exports = {
  loadScreenerWithCache,
  extractTargetSymbols,
  deployToVercel,
  main,
};
