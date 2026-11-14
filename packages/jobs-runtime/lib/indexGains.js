'use strict';

/**
 * indexGains.js -- "index gains" for the gainers digests (India + US, daily + weekly).
 *
 * Definition (confirmed by the user 2026-11-05):
 *   1. Universe = the TOP 100 gainers of the period (ranked by return, ties by market cap).
 *      The index of an industry contains only that industry's members of this top-100 list,
 *      NOT the whole industry.
 *   2. "Top N" = the N highest-RETURN members of that industry (not the N largest by market cap).
 *   3. Value = market-cap-weighted average return of those N members. When every selected
 *      member lacks a usable market cap the equal-weight average is used instead.
 *
 * Pure functions only (no I/O) so India and US digests share one tested implementation.
 */

const TOP_UNIVERSE_SIZE = 100;
const TOP_N_LEVELS = Object.freeze([1, 3, 5, 10]);

/**
 * @typedef {Object} GainerRow
 * @property {string} [companyId]
 * @property {string} [name]
 * @property {number|null} returnPct - period return in % (1D for daily digests, 1W for weekly)
 * @property {number|null} mcap - market cap (any consistent currency/unit within one call)
 * @property {string|null} industry
 * @property {string|null} [sector]
 */

/**
 * @typedef {Object} IndexGainRow
 * @property {string} industry
 * @property {number} members - how many of the top-100 gainers belong to this industry
 * @property {Object<number, number>} gains - `{1: x, 3: y, 5: z, 10: w}` weighted avg return % per N
 *   (N larger than `members` repeats the all-members value; renderers grey those cells)
 */

/**
 * Market-cap-weighted average return of `rows`; equal-weight when no row has a positive mcap.
 * @param {GainerRow[]} rows - non-empty, every row has a finite returnPct
 * @returns {number}
 */
function weightedReturn(rows) {
  const weight = (r) => (Number.isFinite(r.mcap) && r.mcap > 0 ? r.mcap : 0);
  const total = rows.reduce((a, r) => a + weight(r), 0);
  if (total <= 0) return rows.reduce((a, r) => a + r.returnPct, 0) / rows.length;
  return rows.reduce((a, r) => a + r.returnPct * weight(r), 0) / total;
}

/**
 * Sorts by return desc, then market cap desc (deterministic tie-break).
 * @param {GainerRow[]} rows
 * @returns {GainerRow[]} new array
 */
function sortByReturn(rows) {
  return [...rows].sort((a, b) => b.returnPct - a.returnPct || (b.mcap || 0) - (a.mcap || 0));
}

/**
 * Computes per-industry index gains from a list of gainers.
 *
 * @param {GainerRow[]} rows - candidate gainers (any size/order); rows without a finite
 *   `returnPct` or without an `industry` are ignored.
 * @param {Object} [opts]
 * @param {number} [opts.universe=100] - keep only this many top gainers before grouping.
 * @param {number[]} [opts.levels=[1,3,5,10]] - the N values to compute.
 * @param {number} [opts.sortLevel=5] - industries are sorted by this N's gain, desc (ties: members desc, name).
 * @returns {IndexGainRow[]}
 */
function computeIndexGains(
  rows,
  { universe = TOP_UNIVERSE_SIZE, levels = TOP_N_LEVELS, sortLevel = 5 } = {}
) {
  const valid = (rows || []).filter(
    (r) => r && Number.isFinite(r.returnPct) && typeof r.industry === 'string' && r.industry.trim()
  );
  const top = sortByReturn(valid).slice(0, universe);

  /** @type {Map<string, GainerRow[]>} */
  const byIndustry = new Map();
  for (const r of top) {
    const key = r.industry.trim();
    if (!byIndustry.has(key)) byIndustry.set(key, []);
    byIndustry.get(key).push(r);
  }

  const out = [];
  for (const [industry, members] of byIndustry) {
    const ranked = sortByReturn(members);
    const gains = {};
    for (const n of levels) gains[n] = weightedReturn(ranked.slice(0, n));
    out.push({ industry, members: ranked.length, gains });
  }

  return out.sort(
    (a, b) =>
      b.gains[sortLevel] - a.gains[sortLevel] ||
      b.members - a.members ||
      a.industry.localeCompare(b.industry)
  );
}

const escHtml = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );

const fmtPct = (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

/**
 * Renders the index-gains table (shared email style with the other gainers tables).
 * Cells where N exceeds the industry's member count are greyed: they equal the all-members value.
 *
 * @param {IndexGainRow[]} results - output of computeIndexGains
 * @param {Object} [opts]
 * @param {string} [opts.title]
 * @param {string} [opts.periodLabel='1D'] - label for the return, used in the footnote
 * @param {number[]} [opts.levels=[1,3,5,10]]
 * @param {number} [opts.limit=15] - max industries shown
 * @param {(industry: string) => string} [opts.renderIndustry] - e.g. a link builder; default escapes text
 * @param {number} [opts.universe=100]
 * @returns {string} HTML ('' when there are no results)
 */
function indexGainsTableHtml(
  results,
  {
    title = 'Industry Index Gains',
    periodLabel = '1D',
    levels = TOP_N_LEVELS,
    limit = 15,
    renderIndustry = escHtml,
    universe = TOP_UNIVERSE_SIZE,
  } = {}
) {
  if (!results || results.length === 0) return '';
  const th = (t, right) =>
    `<th style="border-bottom:2px solid #9fa8da;${right ? 'text-align:right' : ''}">${t}</th>`;
  const rows = results.slice(0, limit).map((r) => {
    const cells = levels
      .map((n) => {
        const grey = n > r.members;
        const v = r.gains[n];
        const color = grey ? '#aaa' : v >= 0 ? '#2e7d32' : '#c62828';
        return `<td style="border-bottom:1px solid #eee;text-align:right;color:${color}">${fmtPct(v)}</td>`;
      })
      .join('');
    return `<tr><td style="border-bottom:1px solid #eee">${renderIndustry(r.industry)}</td><td style="border-bottom:1px solid #eee;text-align:right">${r.members}</td>${cells}</tr>`;
  });
  return `
  <h3 style="margin:24px 0 6px;font-family:Arial,sans-serif;color:#1a237e">${escHtml(title)}</h3>
  <table cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse;font:13px Arial;width:100%;max-width:640px;white-space:nowrap">
    <tr style="background:#e8eaf6;text-align:left">${th('Industry')}${th('Members', true)}${levels.map((n) => th(`Top ${n}`, true)).join('')}</tr>
    ${rows.join('\n')}
  </table>
  <p style="font:11px Arial;color:#999;margin:6px 0 0">Market-cap-weighted average ${escHtml(periodLabel)} return of an industry's top-N gainers, among the top ${universe} gainers only. Grey = N exceeds members (same as all members).</p>`;
}

/**
 * Normalises Stockscans scan-run rows (header + row arrays) into GainerRow[] for the India digests.
 * Column lookup is case-insensitive; a missing column yields nulls rather than throwing.
 *
 * @param {string[]} header
 * @param {Array<Array<*>>} rows
 * @param {string} returnColumn - e.g. `Returns 1D` / `Returns 1W`
 * @returns {GainerRow[]}
 */
function extractStockscansGainers(header, rows, returnColumn) {
  const lower = (header || []).map((h) =>
    String(h || '')
      .trim()
      .toLowerCase()
  );
  const find = (...names) => {
    for (const nm of names) {
      const i = lower.indexOf(nm.toLowerCase());
      if (i !== -1) return i;
    }
    return -1;
  };
  const retIdx = find(returnColumn);
  const mcapIdx = find('Market Capitalization', 'Market Cap');
  const sectorIdx = find('Sector');
  // The scans/run API never returns a literal "Industry" column -- "Sector" holds industry-grain values.
  const industryIdx = find('Industry') !== -1 ? find('Industry') : sectorIdx;
  const idIdx = find('companyId');
  const nameIdx = find('Name', 'companyName');
  const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const text = (r, i) => (i !== -1 && r[i] ? String(r[i]).trim() : null);

  return (rows || []).map((r) => ({
    companyId: text(r, idIdx),
    name: text(r, nameIdx),
    returnPct: retIdx !== -1 ? num(r[retIdx]) : null,
    mcap: mcapIdx !== -1 ? num(r[mcapIdx]) : null,
    industry: text(r, industryIdx),
    sector: text(r, sectorIdx),
  }));
}

module.exports = {
  TOP_UNIVERSE_SIZE,
  TOP_N_LEVELS,
  computeIndexGains,
  indexGainsTableHtml,
  extractStockscansGainers,
  weightedReturn,
};
