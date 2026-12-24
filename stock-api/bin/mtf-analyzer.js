#!/usr/bin/env node
'use strict';

/**
 * CLI facade for mtf-analyzer — merges mtf.trading historical series with official NSE+BSE
 * daily Margin Trading Facility disclosures and computes MTF overhang / risk metrics.
 *
 * Usage:
 *   yarn mtf-analyzer --symbol IVALUE [--extra-dates 2026-12-21,2026-12-22] [--tail 10] [--json]
 *   yarn mtf-analyzer --symbols HUBTOWN,RATNAVEER,AGIIL [--json]
 */

const { mtfTrading, nse, bse } = require('../src');
const { analyzeMtfSymbol } = require('../src/analyzers/mtfAnalyzer');

function parseArgs(argv) {
  const out = { symbols: [], extraDates: [], tail: 10, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--symbol' && argv[i + 1]) {
      out.symbols.push(argv[++i].trim().toUpperCase());
    } else if (a === '--symbols' && argv[i + 1]) {
      out.symbols.push(
        ...argv[++i]
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      );
    } else if (a === '--extra-dates' && argv[i + 1]) {
      out.extraDates.push(
        ...argv[++i]
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean)
      );
    } else if (a === '--tail' && argv[i + 1]) {
      out.tail = Math.max(1, Number(argv[++i]) || 10);
    } else if (a === '--json') {
      out.json = true;
    }
  }
  return out;
}

function fmtPct(v) {
  return v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.symbols.length) {
    console.error(
      'Usage: yarn mtf-analyzer --symbol <TICKER> | --symbols A,B,C [--extra-dates YYYY-MM-DD,...] [--tail 10] [--json]'
    );
    process.exit(1);
  }

  const indexCache = await mtfTrading.getStockIndex().catch(() => null);
  const dailyCache = new Map();
  const results = [];

  for (const sym of args.symbols) {
    const r = await analyzeMtfSymbol(sym, {
      mtfTrading,
      nse,
      bse,
      extraDates: args.extraDates,
      indexCache,
      dailyCache,
    });
    results.push({
      summary: r.summary,
      pendingDates: r.pendingDates,
      tailSeries: r.series.slice(-args.tail),
      recentCandles: r.recentCandles,
    });
  }

  if (args.json) {
    console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
    return;
  }

  console.log(
    `${'SYMBOL'.padEnd(12)} | ${'DATE'.padEnd(10)} | ${'MTF Cr'.padStart(7)} | ${'20dTO'.padStart(6)} | ${'DAYS'.padStart(5)} | ${'q20d'.padStart(7)} | ${'q60d'.padStart(7)} | ${'vsPk60'.padStart(7)} | ${'r60d'.padStart(7)} | RISK`
  );
  console.log('-'.repeat(108));
  for (const { summary: s } of results) {
    console.log(
      `${s.symbol.padEnd(12)} | ${String(s.lastDate || '—').padEnd(10)} | ${String(s.totalCr ?? '—').padStart(7)} | ${String(s.avgVal20Cr ?? '—').padStart(6)} | ${String(s.daysToUnwind ?? '—').padStart(5)} | ${fmtPct(s.q20dPct).padStart(7)} | ${fmtPct(s.q60dPct).padStart(7)} | ${fmtPct(s.vsPeak60Pct).padStart(7)} | ${fmtPct(s.ret60dPct).padStart(7)} | ${s.riskBand} (${s.riskFlags.join(', ')})`
    );
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
