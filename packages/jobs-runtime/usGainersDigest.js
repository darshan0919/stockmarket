#!/usr/bin/env node
'use strict';

/**
 * usGainersDigest.js -- US-market counterpart of dailyGainersDigest.js / weeklyGainersDigest.js.
 *
 * One script, two periods (`--period daily|weekly`), exposed as `yarn us-daily-gainers-digest`
 * and `yarn us-weekly-gainers-digest`. Data: TradingView public scanner via
 * `TradingViewClient#scanUS` (SEC EDGAR has no price data -- see docs/tradingview-api-schemas.md).
 *
 * Universe: top 100 gainers of the period among NYSE/NASDAQ/AMEX primary listings with market
 * cap > $1B. Sections: Industry + Sector count tables with streaks, industry index gains
 * (lib/indexGains.js), top-gainers table with relative strength vs SPY.
 *
 * State is keyed per period (`streak_usDailyGainers.json` / `streak_usWeeklyGainers.json`) and the
 * job name + period are passed explicitly -- no ambient "active job" (conventions §23).
 */

const fs = require('fs');
const path = require('path');
const { TradingViewClient } = require('@stock/api');
const { sendHtmlEmail } = require('@stock/cloud-utils');
const { loadEnv, argValue } = require('./lib/env');
const { cachePath } = require('./lib/db');
const apiUsageTracker = require('./lib/apiUsageTracker');
const { resolveJobName } = require('./lib/scriptJobName');
const { computeIndexGains, indexGainsTableHtml, TOP_UNIVERSE_SIZE } = require('./lib/indexGains');

/** Per-period configuration. `field` is the UsStockRow property holding that period's return. */
const PERIODS = Object.freeze({
  daily: {
    sortBy: 'change',
    field: 'change1D',
    benchField: 'change1D',
    label: '1D',
    title: 'Daily',
    streakFile: 'streak_usDailyGainers.json',
    defaultJob: 'us-daily-gainers-digest',
  },
  weekly: {
    sortBy: 'Perf.W',
    field: 'perf1W',
    benchField: 'perf1W',
    label: '1W',
    title: 'Weekly',
    streakFile: 'streak_usWeeklyGainers.json',
    defaultJob: 'us-weekly-gainers-digest',
  },
});

const MIN_MARKET_CAP_USD = 1e9;
const BENCHMARK_TICKER = 'AMEX:SPY';

const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );

/** US trading date (America/New_York) of `now` as YYYY-MM-DD -- the date the data is "about". */
function usTradingDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
}

/**
 * Counts rows per key and returns `[{name, count}]` sorted by count desc (ties: name asc).
 * @param {Array<Object>} rows
 * @param {string} key - property to group by; rows with a falsy value are skipped.
 * @returns {Array<{name: string, count: number}>}
 */
function countBy(rows, key) {
  const m = new Map();
  for (const r of rows) if (r[key]) m.set(r[key], (m.get(r[key]) || 0) + 1);
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Advances the streak cache by one run. Same semantics as the India digests: only the top 5 names
 * carry a streak; a name that drops out of the top 5 loses it; a second run on the same data date
 * is a no-op unless `force`.
 *
 * @param {Object|null} cache - `{lastRunDate, industryStreaks, sectorStreaks, industryStreakScores, sectorStreakScores}`
 * @param {Object} args
 * @param {Array<{name:string,count:number}>} args.industries - sorted counts
 * @param {Array<{name:string,count:number}>} args.sectors - sorted counts
 * @param {string} args.isoDate
 * @param {boolean} [args.force]
 * @returns {{cache: Object, updated: boolean}}
 */
function updateStreaks(cache, { industries, sectors, isoDate, force = false }) {
  const base = {
    lastRunDate: null,
    industryStreaks: {},
    sectorStreaks: {},
    industryStreakScores: {},
    sectorStreakScores: {},
    ...(cache || {}),
  };
  if (base.lastRunDate === isoDate && !force) return { cache: base, updated: false };

  const advance = (all, streaks, scores) => {
    const nextStreaks = {};
    const nextScores = {};
    for (const { name, count } of all.slice(0, 5)) {
      nextStreaks[name] = (streaks[name] || 0) + 1;
      nextScores[name] = (scores[name] || 0) + count;
    }
    return [nextStreaks, nextScores];
  };
  const [industryStreaks, industryStreakScores] = advance(
    industries,
    base.industryStreaks,
    base.industryStreakScores
  );
  const [sectorStreaks, sectorStreakScores] = advance(
    sectors,
    base.sectorStreaks,
    base.sectorStreakScores
  );
  return {
    cache: {
      lastRunDate: isoDate,
      industryStreaks,
      sectorStreaks,
      industryStreakScores,
      sectorStreakScores,
    },
    updated: true,
  };
}

/**
 * Count table (Name / Count / Streak / Streak Score) for the top 5 of an already-sorted list.
 * @param {string} title
 * @param {Array<{name:string,count:number}>} counts
 * @param {Object<string,number>} streaks
 * @param {Object<string,number>} scores
 * @returns {string} HTML
 */
function countTableHtml(title, counts, streaks, scores) {
  const td = (v, right) =>
    `<td style="border-bottom:1px solid #eee;${right ? 'text-align:right' : ''}">${v}</td>`;
  const rows = counts
    .slice(0, 5)
    .map(
      (c) =>
        `<tr>${td(esc(c.name))}${td(c.count, true)}${td(streaks[c.name] || 1, true)}${td(scores[c.name] || c.count, true)}</tr>`
    );
  const th = (t, right) =>
    `<th style="border-bottom:2px solid #9fa8da;${right ? 'text-align:right' : ''}">${t}</th>`;
  return `
  <h3 style="margin:24px 0 6px;font-family:Arial,sans-serif;color:#1a237e">${esc(title)}</h3>
  <table cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse;font:13px Arial;width:100%;max-width:500px;white-space:nowrap">
    <tr style="background:#e8eaf6;text-align:left">${th('Name')}${th('Count', true)}${th('Streak', true)}${th('Streak Score', true)}</tr>
    ${rows.join('\n')}
  </table>`;
}

const fmtPct = (v) => (v == null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const colorOf = (v) => (v != null && v >= 0 ? '#2e7d32' : '#c62828');

/**
 * Top-gainers table with relative strength = stock return minus benchmark (SPY) return, same period.
 *
 * @param {Array<Object>} rows - UsStockRow[] (already sorted, already limited)
 * @param {Object} cfg - one entry of PERIODS
 * @param {number|null} benchReturn - benchmark return for the period; null hides RS values ("-")
 * @param {number} [limit=50]
 * @returns {string} HTML ('' for no rows)
 */
function topGainersTableHtml(rows, cfg, benchReturn, limit = 50) {
  if (!rows || rows.length === 0) return '';
  const body = rows.slice(0, limit).map((r, i) => {
    const ret = r[cfg.field];
    const rs = ret != null && benchReturn != null ? ret - benchReturn : null;
    const mcapB = r.mcapUsd != null ? (r.mcapUsd / 1e9).toFixed(1) : '-';
    const url = `https://www.tradingview.com/symbols/${encodeURIComponent(r.exchange)}-${encodeURIComponent(r.symbol)}/`;
    const cell = (v, extra = '') => `<td style="border-bottom:1px solid #eee;${extra}">${v}</td>`;
    return `<tr>${cell(i + 1, 'text-align:right;color:#888')}${cell(`<a href="${url}" style="color:#1a237e;text-decoration:none">${esc(r.name)}</a> <span style="color:#888">${esc(r.symbol)}</span>`)}${cell(fmtPct(ret), `text-align:right;font-weight:bold;color:${colorOf(ret)}`)}${cell(fmtPct(rs), `text-align:right;color:${colorOf(rs)}`)}${cell(mcapB, 'text-align:right')}${cell(esc(r.industry || r.sector || '-'))}</tr>`;
  });
  const th = (t, right) =>
    `<th style="border-bottom:2px solid #9fa8da;${right ? 'text-align:right' : ''}">${t}</th>`;
  return `
  <h3 style="margin:24px 0 6px;font-family:Arial,sans-serif;color:#1a237e">Top ${Math.min(limit, rows.length)} US ${cfg.title} Gainers</h3>
  <table cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse;font:13px Arial;width:100%;max-width:760px;white-space:nowrap">
    <tr style="background:#e8eaf6;text-align:left">${th('#', true)}${th('Company')}${th(`${cfg.label} Return`, true)}${th('vs SPY', true)}${th('Mkt Cap ($B)', true)}${th('Industry')}</tr>
    ${body.join('\n')}
  </table>`;
}

/**
 * @param {Object} opts
 * @param {'daily'|'weekly'} opts.period
 * @param {string} opts.jobName - explicit job identity for API-usage attribution
 * @param {boolean} [opts.noEmail]
 * @param {boolean} [opts.force]
 * @param {TradingViewClient} [opts.client] - injectable for tests
 * @returns {Promise<Object|null>} the JSON summary (also printed), or null when no data came back
 */
async function main({ period, jobName, noEmail = false, force = false, client } = {}) {
  const cfg = PERIODS[period];
  if (!cfg) throw new Error(`--period must be one of: ${Object.keys(PERIODS).join(', ')}`);
  const tv = client || new TradingViewClient({ jobName });

  const [rows, bench] = await Promise.all([
    tv.scanUS({
      minMarketCapUsd: MIN_MARKET_CAP_USD,
      sortBy: cfg.sortBy,
      limit: TOP_UNIVERSE_SIZE,
    }),
    tv.getBenchmarkReturns(BENCHMARK_TICKER),
  ]);
  if (rows.length === 0) {
    console.error('usGainersDigest: scanner returned no rows -- not sending an empty digest');
    process.exitCode = 1;
    return null;
  }
  const benchReturn = bench ? bench[cfg.benchField] : null;

  const industries = countBy(rows, 'industry');
  const sectors = countBy(rows, 'sector');
  const isoDate = usTradingDate();

  const cacheFile = cachePath(cfg.streakFile);
  let prev = null;
  if (fs.existsSync(cacheFile)) prev = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const { cache, updated } = updateStreaks(prev, { industries, sectors, isoDate, force });
  if (updated) {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 2));
  }

  const indexGains = computeIndexGains(
    rows.map((r) => ({
      name: r.name,
      returnPct: r[cfg.field],
      mcap: r.mcapUsd,
      industry: r.industry,
    }))
  );

  const benchLine =
    benchReturn != null
      ? `SPY ${cfg.label}: <b style="color:${colorOf(benchReturn)}">${fmtPct(benchReturn)}</b>`
      : 'SPY return unavailable';
  const htmlBody = `
<div style="max-width:860px">
  <p style="font:13px Arial;margin:0 0 6px">${benchLine} &nbsp;|&nbsp; Universe: top ${rows.length} US ${cfg.title.toLowerCase()} gainers, market cap &gt; $${MIN_MARKET_CAP_USD / 1e9}B</p>
  ${countTableHtml('Industry vs Count', industries, cache.industryStreaks, cache.industryStreakScores)}
  ${countTableHtml('Sector vs Count', sectors, cache.sectorStreaks, cache.sectorStreakScores)}
  ${indexGainsTableHtml(indexGains, { title: `US Industry Index Gains (top ${TOP_UNIVERSE_SIZE} ${cfg.title.toLowerCase()} gainers)`, periodLabel: cfg.label })}
  ${topGainersTableHtml(rows, cfg, benchReturn)}
  <p style="font:11px Arial;color:#999;margin:24px 0 0;border-top:1px solid #eee;padding-top:8px">Source: TradingView public scanner (unofficial) &nbsp;|&nbsp; Data date: ${isoDate} (US/Eastern) &nbsp;|&nbsp; Relative strength = stock return minus SPY return over the same period</p>
</div>`;

  let email = { status: 'skipped', reason: '--no-email' };
  if (!noEmail) {
    email = await sendHtmlEmail({
      subject: `🇺🇸 US ${cfg.title} Gainers Digest ${isoDate} — ${rows.length} stocks`,
      htmlBody,
      to: process.env.DEALS_DIGEST_TO || undefined,
      jobName,
    });
  }

  const summary = {
    period,
    date: isoDate,
    totalGainers: rows.length,
    benchmark: bench,
    topIndustries: industries.slice(0, 5),
    topSectors: sectors.slice(0, 5),
    indexGains: indexGains.slice(0, 15),
    topGainers: rows.slice(0, 10).map((r) => ({
      ticker: r.ticker,
      name: r.name,
      return: r[cfg.field],
      mcapUsd: r.mcapUsd,
      industry: r.industry,
    })),
    streakUpdated: updated,
    email,
  };
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (require.main === module) {
  loadEnv(argValue('--env-file'));
  const period = argValue('--period');
  const cfg = PERIODS[period];
  if (!cfg) {
    console.error(`usGainersDigest: --period must be one of: ${Object.keys(PERIODS).join(', ')}`);
    process.exit(1);
  }
  const jobName = resolveJobName(cfg.defaultJob);
  main({
    period,
    jobName,
    noEmail: process.argv.includes('--no-email'),
    force: process.argv.includes('--force'),
  })
    .catch((e) => {
      console.error('usGainersDigest failed:', e);
      process.exit(1);
    })
    .finally(() => apiUsageTracker.flush(jobName));
}

module.exports = {
  main,
  PERIODS,
  usTradingDate,
  countBy,
  updateStreaks,
  countTableHtml,
  topGainersTableHtml,
};
