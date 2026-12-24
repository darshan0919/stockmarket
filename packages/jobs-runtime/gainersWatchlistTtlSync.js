#!/usr/bin/env node
'use strict';

/**
 * gainersWatchlistTtlSync.js — CLI entry point for
 * lib/gainersWatchlistTtl.js's syncGainersWatchlist(). Reads today's
 * qualified set from `gainers_raw_{date}.json` and/or
 * `volume_rocketing_raw_{date}.json`, syncs the "Momentum" Stockscans
 * watchlist against it, and applies the 10-day + 9EMA retention rule
 * documented in that module.
 *
 * Run as Step 1b after gainersScanner.js and/or volumeRocketingScanner.js.
 *
 * Usage: node gainersWatchlistTtlSync.js [--date YYYY-MM-DD] [--source both|gainers|volume] [--env-file <path>]
 */

const { stockscans } = require('@stock/api');
const { loadEnv, argValue } = require('./lib/env');
const dbV2 = require('./lib/db');
const { resolveJobName } = require('./lib/scriptJobName');
const { syncGainersWatchlist } = require('./lib/gainersWatchlistTtl');
const StorageService = require('@stock/cloud-utils').StorageService;
const apiUsageTracker = require('./lib/apiUsageTracker');

function log(s) {
  process.stdout.write(s);
}

/**
 * Load qualified tickers from a raw scanner DTO (`gainers_raw` or `volume_rocketing_raw`).
 * @param {string} dtoKind
 * @param {Date} marketDate
 * @returns {{found: boolean, jsonPath: string, tickers: string[]}}
 */
function readQualifiedFromDto(dtoKind, marketDate) {
  const { jsonPath } = StorageService.getEventDtoPaths(dtoKind, marketDate);
  const raw = StorageService.readJson(jsonPath);
  if (!raw) return { found: false, jsonPath, tickers: [] };
  const tickers = (raw.gainers || []).map((g) => g.ticker || g.companyId).filter(Boolean);
  return { found: true, jsonPath, tickers };
}

async function main() {
  loadEnv(argValue('--env-file'));
  const dateArg = argValue('--date');
  const source = (argValue('--source') || 'both').toLowerCase();
  if (!['both', 'gainers', 'volume'].includes(source)) {
    throw new Error(`Invalid --source "${source}" (expected both|gainers|volume)`);
  }

  const jobName = resolveJobName('daily-gainers-signal-stockmarket');
  if (typeof stockscans.setJobName === 'function') stockscans.setJobName(jobName);

  const marketDate = dateArg ? new Date(`${dateArg}T00:00:00Z`) : new Date();

  const gainersDto =
    source === 'both' || source === 'gainers'
      ? readQualifiedFromDto('gainers_raw', marketDate)
      : { found: false, jsonPath: null, tickers: [] };
  const volumeDto =
    source === 'both' || source === 'volume'
      ? readQualifiedFromDto('volume_rocketing_raw', marketDate)
      : { found: false, jsonPath: null, tickers: [] };

  if (!gainersDto.found && !volumeDto.found) {
    const expected = [gainersDto.jsonPath, volumeDto.jsonPath].filter(Boolean).join(' or ');
    log(
      `[gainers-watchlist-ttl-sync] could not read ${expected} (resolved under ${dbV2.dataRoot()}): not found\n`
    );
    log(
      '[gainers-watchlist-ttl-sync] run gainersScanner.js and/or volumeRocketingScanner.js first — nothing to sync.\n'
    );
    process.exitCode = 1;
    return;
  }

  const qualified = [...new Set([...gainersDto.tickers, ...volumeDto.tickers])];
  log(
    `[gainers-watchlist-ttl-sync] sources: gainers=${gainersDto.found ? gainersDto.tickers.length : 'n/a'} volume=${volumeDto.found ? volumeDto.tickers.length : 'n/a'} merged=${qualified.length}\n`
  );

  if (!qualified.length) {
    log(
      '[gainers-watchlist-ttl-sync] 0 qualified names in today’s raw file(s) — nothing to sync.\n'
    );
  }

  const result = await syncGainersWatchlist(qualified, {
    marketDate,
    client: stockscans,
    creator: 'gainers-signal',
    log,
  });

  log(
    `[gainers-watchlist-ttl-sync] watchlistId=${result.watchlistId} added=${result.added.length} removed=${result.removed.length} keptAboveEma9=${result.keptAboveEma9.length} activeAfter=${result.activeAfter}\n`
  );
  log(
    `[gainers-watchlist-ttl-sync] companies.json: +${result.stateWriteStats.inserted} ~${result.stateWriteStats.updated} =${result.stateWriteStats.unchanged}\n`
  );
}

if (require.main === module) {
  const jobNameForFlush = resolveJobName('daily-gainers-signal-stockmarket');
  main()
    .catch((e) => {
      console.error('[gainers-watchlist-ttl-sync] FAILED:', e);
      process.exitCode = 1;
    })
    .finally(() => apiUsageTracker.flush(jobNameForFlush));
}

module.exports = { main };
