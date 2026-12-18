'use strict';

const fs = require('fs');
const { sanitizeCompanyId } = require('@stock/api/utils/companyId');

/**
 * Load and normalize corporate announcement, govt policy / news, order-win,
 * monthly business update, and institutional bulk/block deal signals from
 * Data Ecosystem v2 (`notes.json` + `events-*.json`) or an optional custom JSON file.
 *
 * @param {Object} opts
 * @param {Object} opts.dbModule - `packages/jobs-runtime/lib/db`
 * @param {string} [opts.customCatalystsFile] - Optional path to custom JSON array of catalysts
 * @param {number} [opts.minDealValueCr=5] - Minimum institutional BUY deal value (₹ Cr)
 * @returns {{ signals: Array<Object>, sourceCounts: Object }}
 */
function loadCatalystFeed({ dbModule, customCatalystsFile = null, minDealValueCr = 5 } = {}) {
  const signals = [];
  const sourceCounts = {
    announcement_note: 0,
    policy_event: 0,
    order_win: 0,
    monthly_update: 0,
    institutional_deal: 0,
    tweet_signal: 0,
    custom_news: 0,
  };

  if (customCatalystsFile) {
    const raw = JSON.parse(fs.readFileSync(customCatalystsFile, 'utf8'));
    const list = Array.isArray(raw) ? raw : raw.signals || raw.events || [];
    for (const item of list) {
      const tickers = Array.isArray(item.tickers || item.basket || item.companyIds)
        ? item.tickers || item.basket || item.companyIds
        : item.ticker || item.companyId
          ? [item.ticker || item.companyId]
          : [];
      for (const tk of tickers) {
        const cid = sanitizeCompanyId(String(tk));
        if (!cid.startsWith('NSE:') && !cid.startsWith('BSE:')) continue;
        signals.push({
          ...item,
          ticker: cid,
          source: item.source || 'custom_news',
          date: String(item.date || '').slice(0, 10),
        });
        sourceCounts.custom_news++;
      }
    }
  }

  if (!dbModule) return { signals, sourceCounts };

  // 1. Scored corporate announcement notes from Data Ecosystem v2 (`notes.json`)
  for (const n of dbModule.find('notes', {})) {
    if (!n.companyId) continue;
    const cid = sanitizeCompanyId(String(n.companyId));
    if (!cid.startsWith('NSE:') && !cid.startsWith('BSE:')) continue;
    const dt = String(n.date || n.creationTime || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    // Skip non-announcement meta/feedback/business-summary notes
    if (['business-summary', 'feedback', 'framework', 'validation-finding'].includes(n.type)) {
      continue;
    }
    signals.push({
      ticker: cid,
      date: dt,
      source: 'announcement_note',
      category: n.category || n.type || 'general',
      significance: n.significance || 'medium',
      epsImpact: n.epsImpact || null,
      headline: n.headline || n.announcementTitle || n.insight || n.text || '',
    });
    sourceCounts.announcement_note++;
  }

  // 2. Dated market/policy/news/order/deal events from `events-*.json`
  const minDealRs = minDealValueCr * 1e7;
  for (const e of dbModule.find('events', {})) {
    const dt = String(e.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;

    if (e.type === 'policy_event' && Array.isArray(e.basket)) {
      for (const tk of e.basket) {
        const cid = sanitizeCompanyId(String(tk));
        if (!cid.startsWith('NSE:') && !cid.startsWith('BSE:')) continue;
        signals.push({
          ticker: cid,
          date: dt,
          source: 'policy_event',
          category: 'policy_event',
          significance: 'high',
          direction: 'bullish',
          headline: e.summary || e.title || `Policy event (${e.kind || 'macro'})`,
        });
        sourceCounts.policy_event++;
      }
    } else if (e.type === 'order-win' && e.companyId) {
      const cid = sanitizeCompanyId(String(e.companyId));
      signals.push({
        ticker: cid,
        date: dt,
        source: 'order_win',
        category: 'order_book',
        significance: 'high',
        direction: 'bullish',
        headline: e.title || e.summary || 'Order win',
      });
      sourceCounts.order_win++;
    } else if (e.type === 'monthly-business-update' && e.companyId) {
      const cid = sanitizeCompanyId(String(e.companyId));
      signals.push({
        ticker: cid,
        date: dt,
        source: 'monthly_update',
        category: 'monthly_update',
        significance: 'medium',
        direction: 'bullish',
        headline: e.summary || 'Monthly business update',
      });
      sourceCounts.monthly_update++;
    } else if (
      e.type === 'deal' &&
      e.companyId &&
      e.side === 'BUY' &&
      Number(e.value) >= minDealRs
    ) {
      const cid = sanitizeCompanyId(String(e.companyId));
      const valCr = Math.round((Number(e.value) / 1e7) * 10) / 10;
      signals.push({
        ticker: cid,
        date: dt,
        source: 'institutional_deal',
        category: 'shareholding_change',
        significance: valCr >= 25 ? 'high' : 'medium',
        direction: 'bullish',
        headline: `${e.subtype || 'bulk'} BUY ₹${valCr} Cr (${e.client || 'institutional'})`,
      });
      sourceCounts.institutional_deal++;
    } else if (e.type === 'tweet' && (e.companyId || Array.isArray(e.companyIds))) {
      const cids =
        Array.isArray(e.companyIds) && e.companyIds.length ? e.companyIds : [e.companyId];
      for (const tk of cids) {
        if (!tk) continue;
        const cid = sanitizeCompanyId(String(tk));
        if (!cid.startsWith('NSE:') && !cid.startsWith('BSE:')) continue;
        signals.push({
          ticker: cid,
          date: dt,
          source: 'tweet_signal',
          category: 'news',
          significance: 'medium',
          headline: e.summary || e.text || 'Market news/tweet signal',
        });
        sourceCounts.tweet_signal++;
      }
    }
  }

  return { signals, sourceCounts };
}

module.exports = {
  loadCatalystFeed,
};
