#!/usr/bin/env node
/**
 * Deterministic extraction & quantitative helper for the
 * `special-situations` skill.
 *
 * Usage:
 *   yarn special-situations:fetch --ticker TANFAC [--offer-price 300] [--acquirer-pre 50] [--open-offer 26]
 *   yarn special-situations:fetch --scan [--days 14]
 */

'use strict';

const { loadEnv, argValue } = require('../../../../packages/jobs-runtime/lib/env');
const { resolveCompanyId } = require('../../../../packages/jobs-runtime/lib/companyMaster');
const { buildCompanyContext } = require('../../../../packages/jobs-runtime/lib/companyContext');
const { sanitizeCompanyId } = require('../../../../stock-api/src/utils/companyId');
const { StockscansClient } = require('../../../../stock-api/src/clients/StockscansClient');

const MC_KEYWORDS = [
  'change in management',
  'management change',
  'change management',
  'open offer',
  'sast',
  'substantial acquisition',
  'takeover',
  'change in control',
  'reclassification of promoter',
  'scheme of arrangement',
  'demerger',
  'nclt',
  'insolvency',
  'resolution plan',
  'cirp',
  'restructuring committee',
  'one time settlement',
  'preferential allotment',
];

/**
 * @typedef {Object} OpenOfferMetrics
 * @property {number|null} cmp
 * @property {number|null} offerPrice
 * @property {number|null} downsideToOfferPct - Positive if CMP > offerPrice (risk to floor); negative if CMP < offerPrice (below-floor discount)
 * @property {number|null} tenderSpreadPct - Positive if offerPrice > CMP
 * @property {boolean|null} atOrBelowOfferFloor
 * @property {number|null} acquirerPostOfferPct
 * @property {number|null} remainingPublicFloatPct
 */

/**
 * Compute deterministic open-offer downside, tender spread, and post-offer float metrics.
 *
 * @param {Object} params
 * @param {number|null} [params.cmp]
 * @param {number|null} [params.offerPrice]
 * @param {number|null} [params.acquirerPrePct]
 * @param {number|null} [params.openOfferPct]
 * @returns {OpenOfferMetrics}
 */
function computeOpenOfferMetrics({
  cmp = null,
  offerPrice = null,
  acquirerPrePct = null,
  openOfferPct = 26,
} = {}) {
  const validCmp = typeof cmp === 'number' && Number.isFinite(cmp) && cmp > 0 ? cmp : null;
  const validOffer =
    typeof offerPrice === 'number' && Number.isFinite(offerPrice) && offerPrice > 0
      ? offerPrice
      : null;

  let downsideToOfferPct = null;
  let tenderSpreadPct = null;
  let atOrBelowOfferFloor = null;

  if (validCmp !== null && validOffer !== null) {
    downsideToOfferPct = Number((((validCmp - validOffer) / validCmp) * 100).toFixed(2));
    tenderSpreadPct = Number((((validOffer - validCmp) / validCmp) * 100).toFixed(2));
    atOrBelowOfferFloor = validCmp <= validOffer * 1.05;
  }

  const validPre =
    typeof acquirerPrePct === 'number' && Number.isFinite(acquirerPrePct) && acquirerPrePct >= 0
      ? acquirerPrePct
      : null;
  const validOfferPct =
    typeof openOfferPct === 'number' && Number.isFinite(openOfferPct) && openOfferPct >= 0
      ? openOfferPct
      : 26;

  let acquirerPostOfferPct = null;
  let remainingPublicFloatPct = null;
  if (validPre !== null) {
    acquirerPostOfferPct = Number(Math.min(100, validPre + validOfferPct).toFixed(2));
    remainingPublicFloatPct = Number(Math.max(0, 100 - acquirerPostOfferPct).toFixed(2));
  }

  return {
    cmp: validCmp,
    offerPrice: validOffer,
    downsideToOfferPct,
    tenderSpreadPct,
    atOrBelowOfferFloor,
    acquirerPostOfferPct,
    remainingPublicFloatPct,
  };
}

/**
 * Match an announcement record against management-change / special-situation keywords.
 *
 * @param {Object} ann
 * @returns {{ matched: boolean, keywords: string[] }}
 */
function matchManagementChangeAnnouncement(ann) {
  if (!ann || typeof ann !== 'object') return { matched: false, keywords: [] };
  const haystack = [ann.title, ann.subject, ann.description, ann.category, ann.subCategory]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const keywords = MC_KEYWORDS.filter((kw) => haystack.includes(kw));
  return { matched: keywords.length > 0, keywords };
}

/**
 * Parse numeric CLI argument if provided.
 *
 * @param {string[]} argv
 * @param {string} flag
 * @returns {number|null}
 */
function numArg(argv, flag) {
  const raw = argValue(argv, flag, null);
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Run single-company extraction.
 *
 * @param {Object} opts
 * @param {StockscansClient} opts.client
 * @param {string} opts.tickerOrId
 * @param {number|null} opts.offerPrice
 * @param {number|null} opts.acquirerPrePct
 * @param {number|null} opts.openOfferPct
 * @returns {Promise<Object>}
 */
async function extractCompanyContext({
  client,
  tickerOrId,
  offerPrice = null,
  acquirerPrePct = null,
  openOfferPct = 26,
}) {
  const resolved = resolveCompanyId(tickerOrId) || sanitizeCompanyId(tickerOrId);
  const companyId = sanitizeCompanyId(resolved);
  if (!companyId) {
    throw new Error(`Unable to resolve canonical companyId from "${tickerOrId}"`);
  }

  const [priorContext, cardRes, shareholdingRes, annRes, docsRes] = await Promise.all([
    Promise.resolve(buildCompanyContext(companyId)),
    client.cardDetails([companyId]).catch((err) => ({ error: err.message })),
    client.shareholding(companyId).catch((err) => ({ error: err.message })),
    client.announcements([companyId], 0).catch((err) => ({ error: err.message })),
    client.documents(companyId).catch((err) => ({ error: err.message })),
  ]);

  const card = Array.isArray(cardRes) ? cardRes[0] : cardRes?.data?.[0] || cardRes || null;
  const cmp =
    typeof card?.cmp === 'number' ? card.cmp : typeof card?.price === 'number' ? card.price : null;

  const rawAnns = Array.isArray(annRes) ? annRes : annRes?.data || annRes?.announcements || [];
  const relevantAnnouncements = rawAnns
    .map((a) => ({ ...a, _mcMatch: matchManagementChangeAnnouncement(a) }))
    .filter((a) => a._mcMatch.matched);

  const offerMetrics = computeOpenOfferMetrics({
    cmp,
    offerPrice,
    acquirerPrePct,
    openOfferPct,
  });

  return {
    mode: 'single-company',
    companyId,
    card,
    offerMetrics,
    shareholding: shareholdingRes,
    relevantAnnouncements,
    totalAnnouncementsChecked: rawAnns.length,
    documents: docsRes,
    priorContext,
  };
}

/**
 * Run market-wide announcement scan for management-change triggers.
 *
 * @param {Object} opts
 * @param {StockscansClient} opts.client
 * @param {number} [opts.days=14]
 * @returns {Promise<Object>}
 */
async function scanManagementChangeCandidates({ client, days = 14 } = {}) {
  const toDate = new Date();
  const fromDate = new Date(toDate.getTime() - days * 86400 * 1000);
  const res = await client.scanAnnouncements({
    fromDate: fromDate.toISOString().slice(0, 10),
    toDate: toDate.toISOString().slice(0, 10),
    page: 1,
    limit: 100,
  });

  const rows = Array.isArray(res) ? res : res?.data || res?.announcements || [];
  const byCompany = new Map();

  for (const row of rows) {
    const match = matchManagementChangeAnnouncement(row);
    if (!match.matched) continue;
    const rawId = row.companyId || row.symbol || row.nseSymbol || '';
    const companyId = sanitizeCompanyId(resolveCompanyId(rawId) || rawId);
    if (!companyId) continue;

    if (!byCompany.has(companyId)) {
      byCompany.set(companyId, {
        companyId,
        companyName: row.companyName || row.name || null,
        matchedKeywords: new Set(),
        announcements: [],
      });
    }
    const entry = byCompany.get(companyId);
    for (const kw of match.keywords) entry.matchedKeywords.add(kw);
    entry.announcements.push({
      title: row.title || row.subject || null,
      date: row.createdAt || row.date || null,
      ssUrl: row.ssUrl || null,
      keywords: match.keywords,
    });
  }

  const candidates = Array.from(byCompany.values()).map((c) => ({
    companyId: c.companyId,
    companyName: c.companyName,
    matchedKeywords: Array.from(c.matchedKeywords),
    announcementCount: c.announcements.length,
    announcements: c.announcements,
  }));

  return {
    mode: 'market-scan',
    days,
    totalScanned: rows.length,
    candidateCount: candidates.length,
    candidates,
  };
}

async function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue(argv, '--env-file', null));

  const isScan = argv.includes('--scan');
  const ticker = argValue(argv, '--ticker', null) || argValue(argv, '--company-id', null);

  if (!isScan && !ticker) {
    console.error(
      'Usage: yarn special-situations:fetch --ticker <SYMBOL> [--offer-price <NUM>] [--acquirer-pre <PCT>] [--open-offer <PCT>]\n' +
        '   or: yarn special-situations:fetch --scan [--days 14]'
    );
    process.exit(1);
  }

  const client = new StockscansClient();
  const output = isScan
    ? await scanManagementChangeCandidates({
        client,
        days: numArg(argv, '--days') || 14,
      })
    : await extractCompanyContext({
        client,
        tickerOrId: ticker,
        offerPrice: numArg(argv, '--offer-price'),
        acquirerPrePct: numArg(argv, '--acquirer-pre'),
        openOfferPct: numArg(argv, '--open-offer') ?? 26,
      });

  console.log(JSON.stringify(output, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  MC_KEYWORDS,
  computeOpenOfferMetrics,
  matchManagementChangeAnnouncement,
  extractCompanyContext,
  scanManagementChangeCandidates,
};
