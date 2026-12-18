#!/usr/bin/env node
'use strict';

/**
 * checkTokens.js — Preflight health check for all expirable auth tokens/sessions in `.env`.
 *
 * Reuses each provider's existing client (`StockscansClient`, `ScreenerClient`,
 * `PerplexityClient`, `learnystTranscriptRefresh`, `twitterGraphql`) — never makes raw
 * HTTP calls outside provider clients (AGENTS.md §4).
 *
 * Usage:
 *   yarn auth:check [--json]
 */

const path = require('path');
const { loadEnv } = require('../lib/env');
const { StockscansClient } = require('../../../stock-api/src/clients/StockscansClient');
const { PerplexityClient } = require('../../../stock-api/src/clients/PerplexityClient');
const { loadSiteConfig, fetchBundleModules } = require('../learnystTranscriptRefresh');
const {
  getTwitterGraphqlAuthFromEnv,
  fetchUserByScreenName,
} = require('../../../screener-api/src/core/utils/twitterGraphql');

/**
 * @typedef {Object} TokenCheckResult
 * @property {string} name
 * @property {string} envVar
 * @property {'valid'|'expired'|'error'|'not_configured'} status
 * @property {string|null} [expiresAt]
 * @property {string|null} [detail]
 */

/**
 * Decode a JWT's `exp` claim (if the token is a 3-segment JWT) without verifying signature.
 *
 * @param {string|undefined|null} token
 * @returns {{ expMs: number, expiresAt: string, isExpired: boolean }|null}
 */
function decodeJwtExpiry(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    const expMs = payload.exp * 1000;
    return {
      expMs,
      expiresAt: new Date(expMs).toISOString(),
      isExpired: expMs <= Date.now(),
    };
  } catch (_) {
    return null;
  }
}

/**
 * Format a duration relative to now in compact human-readable form.
 *
 * @param {number} expMs
 * @param {number} [nowMs]
 * @returns {string}
 */
function formatRemaining(expMs, nowMs = Date.now()) {
  const diffMin = Math.round(Math.abs(expMs - nowMs) / 60000);
  const label =
    diffMin < 60
      ? `${diffMin}m`
      : diffMin < 1440
        ? `${Math.floor(diffMin / 60)}h ${diffMin % 60}m`
        : `${Math.floor(diffMin / 1440)}d ${Math.floor((diffMin % 1440) / 60)}h`;
  return expMs > nowMs ? `expires in ${label}` : `expired ${label} ago`;
}

/**
 * Check Stockscans auth token via `StockscansClient#validateAuth`.
 *
 * @returns {Promise<TokenCheckResult>}
 */
async function checkStockscans() {
  const token = process.env.STOCKSCANS_AUTH_TOKEN?.trim();
  if (!token) {
    return { name: 'Stockscans', envVar: 'STOCKSCANS_AUTH_TOKEN', status: 'not_configured' };
  }
  const jwt = decodeJwtExpiry(token);
  try {
    const client = new StockscansClient();
    await client.validateAuth();
    return {
      name: 'Stockscans',
      envVar: 'STOCKSCANS_AUTH_TOKEN',
      status: 'valid',
      expiresAt: jwt ? jwt.expiresAt : null,
      detail: jwt ? formatRemaining(jwt.expMs) : 'live API check passed',
    };
  } catch (err) {
    const msg = String(err?.message || err);
    const isAuth = /expired|invalid|401|403/i.test(msg);
    return {
      name: 'Stockscans',
      envVar: 'STOCKSCANS_AUTH_TOKEN',
      status: isAuth ? 'expired' : 'error',
      expiresAt: jwt ? jwt.expiresAt : null,
      detail: msg,
    };
  }
}

/**
 * Check one Learnyst site token via `learnystTranscriptRefresh.fetchBundleModules`.
 *
 * @param {string} siteKey
 * @returns {Promise<TokenCheckResult>}
 */
async function checkLearnystSite(siteKey) {
  const upper = siteKey.toUpperCase();
  const envVar = `LEARNYST_${upper}_AUTH_TOKEN`;
  const { config, error } = loadSiteConfig(siteKey);
  if (error || !config) {
    return {
      name: `Learnyst (${siteKey})`,
      envVar,
      status: 'not_configured',
      detail: error || null,
    };
  }
  const jwt = decodeJwtExpiry(config.authToken);
  try {
    await fetchBundleModules(config);
    return {
      name: `Learnyst (${siteKey})`,
      envVar,
      status: 'valid',
      expiresAt: jwt ? jwt.expiresAt : null,
      detail: jwt ? formatRemaining(jwt.expMs) : 'session active',
    };
  } catch (err) {
    const msg = String(err?.message || err);
    const isAuth = /expired|authentication failed|401|403/i.test(msg);
    return {
      name: `Learnyst (${siteKey})`,
      envVar,
      status: isAuth ? 'expired' : 'error',
      expiresAt: jwt ? jwt.expiresAt : null,
      detail: isAuth
        ? `${jwt ? `${formatRemaining(jwt.expMs)} — ` : ''}re-login & refresh ${envVar}`
        : msg,
    };
  }
}

/**
 * Check Perplexity Finance cookie session via `PerplexityClient#earningsEvents`.
 *
 * @returns {Promise<TokenCheckResult>}
 */
async function checkPerplexity() {
  if (!process.env.PERPLEXITY_COOKIES?.trim()) {
    return {
      name: 'Perplexity Finance',
      envVar: 'PERPLEXITY_COOKIES',
      status: 'not_configured',
    };
  }
  const envPath = path.resolve(__dirname, '../../../.env');
  const { PerplexityAuth } = require('../../../stock-api/src/auth/perplexityAuth');
  const client = new PerplexityClient({ auth: new PerplexityAuth({ envPath }) });
  try {
    await client.earningsEvents('RELIANCE.NS');
    return {
      name: 'Perplexity Finance',
      envVar: 'PERPLEXITY_COOKIES',
      status: 'valid',
      detail: 'session active',
    };
  } catch (err) {
    const status = err?.response?.status;
    const msg = String(err?.message || err);
    const isAuth = status === 401 || status === 403 || /401|403|cloudflare|cookie/i.test(msg);
    return {
      name: 'Perplexity Finance',
      envVar: 'PERPLEXITY_COOKIES',
      status: isAuth ? 'expired' : 'error',
      detail: msg,
    };
  }
}

/**
 * Check Twitter/X GraphQL session cookies via `fetchUserByScreenName`.
 *
 * @returns {Promise<TokenCheckResult>}
 */
async function checkTwitter() {
  const auth = getTwitterGraphqlAuthFromEnv();
  if (!auth) {
    return {
      name: 'X / Twitter (CLI)',
      envVar: 'TWITTER_AUTH_TOKEN / TWITTER_CSRF_TOKEN',
      status: 'not_configured',
    };
  }
  try {
    await fetchUserByScreenName('SureshKBN', auth);
    return {
      name: 'X / Twitter (CLI)',
      envVar: 'TWITTER_AUTH_TOKEN / TWITTER_CSRF_TOKEN',
      status: 'valid',
      detail: 'session active',
    };
  } catch (err) {
    const status = err?.response?.status;
    const msg = String(err?.message || err);
    const isAuth = status === 401 || status === 403 || /401|403|auth|csrf/i.test(msg);
    return {
      name: 'X / Twitter (CLI)',
      envVar: 'TWITTER_AUTH_TOKEN / TWITTER_CSRF_TOKEN',
      status: isAuth ? 'expired' : 'error',
      detail: msg,
    };
  }
}

/**
 * Run all token checks and return results + overall ok flag.
 *
 * @param {Array<() => Promise<TokenCheckResult>>} [checkers]
 * @returns {Promise<{ ok: boolean, results: TokenCheckResult[] }>}
 */
async function runTokenChecks(checkers = null) {
  const list = checkers || [
    () => checkStockscans(),
    () => checkLearnystSite('soic'),
    () => checkLearnystSite('chartitude'),
    () => checkPerplexity(),
    () => checkTwitter(),
  ];
  const results = await Promise.all(list.map((fn) => fn()));
  const ok = results.every((r) => r.status === 'valid' || r.status === 'not_configured');
  return { ok, results };
}

async function main() {
  loadEnv();
  const asJson = process.argv.includes('--json');
  const { ok, results } = await runTokenChecks();

  if (asJson) {
    console.log(JSON.stringify({ ok, results }, null, 2));
  } else {
    const badge = {
      valid: '✅ VALID  ',
      expired: '❌ EXPIRED',
      error: '⚠️  ERROR  ',
      not_configured: '—  UNSET  ',
    };
    console.log('\n=== Auth Token Health Check ===');
    for (const r of results) {
      const extra = r.detail ? ` (${r.detail})` : '';
      console.log(`${badge[r.status] || r.status}  ${r.name.padEnd(22)} [${r.envVar}]${extra}`);
    }
    console.log('');
  }

  if (!ok) process.exitCode = 1;
}

module.exports = {
  decodeJwtExpiry,
  formatRemaining,
  checkStockscans,
  checkLearnystSite,
  checkPerplexity,
  checkTwitter,
  runTokenChecks,
  main,
};

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal token check error:', err);
    process.exitCode = 1;
  });
}
