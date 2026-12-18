'use strict';
/**
 * cli.js — CLI entrypoint for the Market Triggers suite (Institutional Flows + Business Updates).
 *
 * Commands:
 *   yarn triggers:fetch    — Fetch and cache Stockscans shareholding universe (>=300 Cr)
 *   yarn triggers:build    — Score, aggregate trends, merge monthly updates, and render HTML dashboard
 *   yarn triggers:notify   — Send weekly summary email digest to djplearner@gmail.com
 *   yarn triggers:run      — All-in-one execution (fetch -> build -> notify)
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const db = require('../lib/db');
const { loadEnv, argValue } = require('../lib/env');
const { StockscansClient } = require('@stock/api');

loadEnv(argValue('--env-file'));

const { fetchShareholdingUniverse } = require('./fetchShareholdingData');
const { aggregateShareholdingTrends } = require('./aggregateTrends');
const { renderUnifiedDashboardToFile } = require('./renderUnifiedDashboard');
const { sendTriggersEmail, DEFAULT_RECIPIENT } = require('./notify');

const OUT_HTML = () => db.assetPath('shareholding-triggers/index.html');
const DTO_RUN_PATH = (date) =>
  path.join(db.dataRoot(), 'runs', 'shareholding-triggers', `dto_${date}.json`);

function flag(name) {
  return process.argv.includes(name);
}

function loadMonthlyDto(_options = {}) {
  // 1. Direct load via persistAll (robust canonical events -> series DTO pipeline)
  try {
    const { persistAll } = require('../monthlyUpdates/persist');
    const r = persistAll();
    if (r && r.dto && r.dto.companies && r.dto.companies.length > 0) {
      return r.dto;
    }
  } catch (err) {
    console.warn('[triggers] Direct persistAll load failed:', err.message);
  }

  // 2. Fallback to latest persisted report in DB
  try {
    const reports = db.find('reports', { type: 'monthly-updates-tracker' });
    if (reports.length) {
      const dto = db.readReport(reports[0].id);
      if (dto && dto.companies && dto.companies.length > 0) return dto;
    }
  } catch (_) {
    /* ignore fallback error */
  }

  // 3. Fallback to reading asset HTML if present
  const p = db.assetPath('monthly-updates/index.html');
  if (fs.existsSync(p)) {
    try {
      const content = fs.readFileSync(p, 'utf8');
      const match = content.match(/window\.__MO_DTO__\s*=\s*(\{.*?\});/);
      if (match) {
        return JSON.parse(match[1]);
      }
    } catch (_) {
      /* ignore parse error */
    }
  }

  return { summary: { companies: 0 }, companies: [] };
}

async function cmdFetch() {
  const client = new StockscansClient();
  const date = argValue('--date') || new Date().toISOString().slice(0, 10);
  const force = flag('--force');

  console.log(`[triggers] Fetching shareholding universe (date: ${date}, force: ${force})...`);
  const rawCompanies = await fetchShareholdingUniverse({
    client,
    date,
    force,
    log: (m) => process.stdout.write(m),
  });

  console.log(`[triggers] Successfully fetched ${rawCompanies.length} companies.`);
  return rawCompanies;
}

async function cmdBuild() {
  const date = argValue('--date') || new Date().toISOString().slice(0, 10);
  const client = new StockscansClient();
  const force = flag('--force');

  const rawCompanies = await fetchShareholdingUniverse({
    client,
    date,
    force,
    log: (m) => process.stdout.write(m),
  });

  console.log(`[triggers] Aggregating trends across ${rawCompanies.length} companies...`);
  const shareholdingDto = aggregateShareholdingTrends(rawCompanies);

  const refreshMonthly = flag('--refresh-monthly');
  console.log('[triggers] Loading monthly business updates DTO...');
  const monthlyDto = loadMonthlyDto({ refresh: refreshMonthly });

  const outHtmlPath = OUT_HTML();
  console.log(`[triggers] Rendering unified dashboard to ${outHtmlPath}...`);
  const renderRes = renderUnifiedDashboardToFile({
    shareholdingDto,
    monthlyDto,
    outPath: outHtmlPath,
  });
  db.trackTouched(outHtmlPath);

  // Keep monthly-updates/index.html in sync for Vercel deployment
  const monthlyHtmlPath = db.assetPath('monthly-updates/index.html');
  fs.mkdirSync(path.dirname(monthlyHtmlPath), { recursive: true });
  fs.copyFileSync(outHtmlPath, monthlyHtmlPath);
  db.trackTouched(monthlyHtmlPath);

  // Persist canonical DTO to data/runs/
  const runFile = DTO_RUN_PATH(date);
  fs.mkdirSync(path.dirname(runFile), { recursive: true });
  db.writeFileAtomic(runFile, { shareholding: shareholdingDto, monthly: monthlyDto });
  db.trackTouched(runFile);

  console.log(
    JSON.stringify(
      {
        status: 'built',
        date,
        totalCompanies: shareholdingDto.totalCompanies,
        topSector: shareholdingDto.summary.topSector,
        topIndustry: shareholdingDto.summary.topIndustry,
        topStock: shareholdingDto.summary.topStockGainer,
        monthlyTracked: monthlyDto.summary ? monthlyDto.summary.companies : 0,
        page: renderRes.path,
        pageKb: Math.round(renderRes.bytes / 1024),
        dto: runFile,
        filesTouched: db.touchedFiles(),
      },
      null,
      2
    )
  );

  return { shareholdingDto, monthlyDto, outHtmlPath };
}

async function cmdNotify() {
  const date = argValue('--date') || new Date().toISOString().slice(0, 10);
  const runFile = DTO_RUN_PATH(date);

  let shareholdingDto;
  let monthlyDto;

  if (fs.existsSync(runFile)) {
    const data = JSON.parse(fs.readFileSync(runFile, 'utf8'));
    shareholdingDto = data.shareholding;
    monthlyDto = data.monthly;
  } else {
    console.log('[triggers] No cached DTO found, building first...');
    const buildRes = await cmdBuild();
    shareholdingDto = buildRes.shareholdingDto;
    monthlyDto = buildRes.monthlyDto;
  }

  const to = argValue('--to') || DEFAULT_RECIPIENT;
  console.log(`[triggers] Sending email notification to ${to}...`);
  const emailRes = await sendTriggersEmail({
    shareholdingDto,
    monthlyDto,
    to,
  });

  console.log('[triggers] Notification result:', JSON.stringify(emailRes, null, 2));
  return emailRes;
}

function cmdDeploy() {
  const out = db.assetPath('monthly-updates/index.html');
  if (!fs.existsSync(out)) {
    throw new Error('nothing to deploy — run "yarn triggers:build" first');
  }
  const dir = path.dirname(out);
  fs.writeFileSync(
    path.join(dir, 'vercel.json'),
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
    )
  );

  let isAuthenticated = false;
  let whoamiOutput = '';
  try {
    whoamiOutput = execFileSync('vercel', ['whoami'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    isAuthenticated = true;
  } catch (_) {
    isAuthenticated = false;
  }

  if (!isAuthenticated) {
    console.log(
      `[deploy] vercel CLI is not authenticated — skipping remote publish.\n` +
        `         Local asset: ${out}\n` +
        `         To enable auto-deploy, run: vercel login`
    );
    return;
  }

  console.log(`[deploy] publishing unified dashboard to Vercel (user: ${whoamiOutput})...`);
  try {
    const deployOutput = execFileSync('vercel', ['--yes', '--prod', '--cwd', dir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log(
      `[deploy] deployed successfully to https://monthly-updates.vercel.app/:\n${deployOutput}`
    );
  } catch (err) {
    console.error(`[deploy] deploy failed:`, err.message);
  }
}

async function cmdRun() {
  console.log('[triggers] Running end-to-end Triggers Suite...');
  const { shareholdingDto, monthlyDto } = await cmdBuild();

  if (!flag('--no-deploy')) {
    cmdDeploy();
  }

  if (!flag('--no-email')) {
    const to = argValue('--to') || DEFAULT_RECIPIENT;
    await sendTriggersEmail({ shareholdingDto, monthlyDto, to });
  }

  console.log('[triggers] Execution completed successfully.');
}

async function main() {
  const cmd = process.argv[2] || 'run';
  switch (cmd) {
    case 'fetch':
      await cmdFetch();
      break;
    case 'build':
      await cmdBuild();
      break;
    case 'deploy':
      cmdDeploy();
      break;
    case 'notify':
      await cmdNotify();
      break;
    case 'run':
    default:
      await cmdRun();
      break;
  }
}

module.exports = {
  cmdFetch,
  cmdBuild,
  cmdDeploy,
  cmdNotify,
  cmdRun,
  main,
};

if (require.main === module) {
  const { runMainWithFailureReport } = require('../lib/jobFailureTracker');
  runMainWithFailureReport('weekly-triggers-suite', async () => {
    await main();
  });
}
