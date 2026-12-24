#!/usr/bin/env node
'use strict';

/**
 * taEntryAnalyzer.js — Zero-LLM Extraction CLI for the Technical Analysis Entry Skill.
 *
 * Reads OHLCV candles from local `data/ohlcv-corpus/` (via `ohlcvCorpus.shardForTicker`),
 * active market-regime states from `signal-ledger.json`, and optional `buildCompanyContext(companyId)`,
 * then outputs a canonical 5-gate JSON DTO (`E1–E6` + risk/sizing math + alert levels).
 *
 * Usage:
 *   yarn ta-entry <NSE:SYMBOL> [--save] [--json]
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { sanitizeCompanyId } = require('@stock/api/utils/companyId');
const { StorageService } = require('@stock/cloud-utils');
const db = require('../lib/db');
const { loadEnv, argValue, hasFlag } = require('../lib/env');
const { CORPUS_REL_DIR, shardForTicker } = require('../lib/ohlcvCorpus');
const { buildCompanyContext } = require('../lib/companyContext');
const signalLedger = require('../lib/signalLedger');
const { evaluateFullEntry } = require('../lib/taEntryTactics');
const { loadMtfRiskZones, getMtfRiskForTicker } = require('../lib/mtfRiskDashboard');

const CREATOR = 'technical-analysis-entry';

/**
 * Load daily candles for a single companyId from its local `ohlcv-corpus` shard.
 * Returns candles sorted ascending as `[date, open, high, low, close, volume]`.
 *
 * @param {string} companyId
 * @returns {Promise<Array<[string, number, number, number, number, number]>>}
 */
async function loadCandlesFromCorpus(companyId) {
  const shardName = shardForTicker(companyId);
  const shardPath = path.join(db.dataRoot(), CORPUS_REL_DIR, shardName);
  if (!fs.existsSync(shardPath)) return [];

  const rl = readline.createInterface({
    input: fs.createReadStream(shardPath),
    crlfDelay: Infinity,
  });

  let latestCandles = [];
  for await (const line of rl) {
    if (!line) continue;
    if (!line.includes(`"${companyId}"`)) continue;
    try {
      const rec = JSON.parse(line);
      const id = rec && (rec.ticker || rec.companyId || rec.id);
      if (id !== companyId) continue;
      if (Array.isArray(rec.prices)) {
        latestCandles = rec.prices;
      } else if (Array.isArray(rec.candles)) {
        latestCandles = rec.candles;
      } else if (Array.isArray(rec.rows)) {
        latestCandles = rec.rows;
      }
    } catch {
      // skip malformed line
    }
  }

  return latestCandles
    .map((c) =>
      Array.isArray(c)
        ? c
        : [
            c.date || c.d,
            Number(c.open ?? c.o),
            Number(c.high ?? c.h),
            Number(c.low ?? c.l),
            Number(c.close ?? c.c),
            Number(c.volume ?? c.v ?? 0),
          ]
    )
    .filter((c) => c[0] && Number.isFinite(c[4]))
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

/**
 * Read active `market-regime-daily` signalIds from `signal-ledger.json`.
 *
 * @returns {string[]}
 */
function readActiveMarketRegimeSignals() {
  try {
    const all = signalLedger.getStates({ activeOnly: true, entityType: 'market' });
    return [...new Set(all.map((r) => r.signalId).filter(Boolean))];
  } catch {
    return [];
  }
}

async function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue('--env-file', argv));

  const rawSymbol = argv.find((a) => !a.startsWith('--'));
  if (!rawSymbol || hasFlag('--help', argv)) {
    console.log('Usage: yarn ta-entry <NSE:SYMBOL> [--save] [--json]');
    return;
  }

  const normalizedInput = rawSymbol.includes(':')
    ? rawSymbol.toUpperCase()
    : `NSE:${rawSymbol.toUpperCase()}`;
  const companyId = sanitizeCompanyId(normalizedInput);
  const candles = await loadCandlesFromCorpus(companyId);

  if (candles.length === 0) {
    throw new Error(
      `No OHLCV candles found for ${companyId} in data/${CORPUS_REL_DIR}/. Run yarn backtest:fetch-ohlcv or supply candles.`
    );
  }

  const activeMarketSignals = readActiveMarketRegimeSignals();
  const analysis = evaluateFullEntry(candles, {}, activeMarketSignals);
  let contextUsed = [];
  try {
    const ctx = buildCompanyContext(companyId);
    if (ctx && Array.isArray(ctx.recentEvents)) {
      contextUsed = ctx.recentEvents
        .slice(0, 5)
        .map((e) => e.id)
        .filter(Boolean);
    }
  } catch {
    // non-fatal if company not in companies.json yet
  }

  StorageService.init();
  const mtfRisk = getMtfRiskForTicker(companyId, loadMtfRiskZones(StorageService));

  const dto = {
    type: 'ta-entry-analysis',
    creator: CREATOR,
    companyId,
    date: analysis.asOfDate || new Date().toISOString().slice(0, 10),
    contextUsed,
    mtfRisk,
    ...analysis,
  };

  if (hasFlag('--save', argv)) {
    const saved = db.saveReport(dto);
    dto.id = saved.id;
  }

  console.log(JSON.stringify(dto, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`taEntryAnalyzer failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { loadCandlesFromCorpus, readActiveMarketRegimeSignals, main };
