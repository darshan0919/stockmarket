'use strict';

/**
 * momentumWatchlistMonitor.js — Pure evaluation & Gmail-safe HTML renderer for
 * the daily Momentum Trading Watchlist ("Daily Gainers") email digest.
 *
 * Tracks 4 daily signals across every stock on the watchlist:
 *   1. MTF Risk Signals (from `mtf-risk-daily` / `cache/mtf-risk-zones.json`)
 *   2. Circuit / Price-Band Changes (NSE `sec_list_DDMMYYYY.csv`)
 *   3. Category Changes — ASM / GSM / Series (T2T) / F&O additions & removals
 *      (NSE `sec_list` + `fo_mktlots.csv` + Stockscans exchange announcements)
 *   4. Close Price Near 9EMA (within ±2% by default, plus <9EMA removal-due flag)
 */

const { ema } = require('@stock/api/backtest/indicators');
const { getMtfRiskForTicker } = require('./mtfRiskDashboard');
const { daysBetween } = require('./gainersWatchlistTtl');

const EMA_PERIOD = 9;
const HIGH_RISK_MTF_ZONES = new Set(['DOUBLE_CROWD', 'FUEL_SPARK', 'EXTREME_MTF']);
const REG_ANNOUNCEMENT_RE =
  /\b(ASM|ESM|GSM|T2T|trade[- ]to[- ]trade|surveillance|price band|circuit|F&O|futures?\s*&\s*options|derivatives?)\b/i;

const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

const esc = (x) =>
  String(x == null ? '' : x).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );

/**
 * Parse Stockscans `watchlistTable` (`table[0]` headers + `table.slice(1)` rows).
 * @param {Object} tblResp
 * @returns {Array<{companyId:string, name:string, mcapCr:number|null, close:number|null, ret1d:number|null, ret1w:number|null, ret1m:number|null}>}
 */
function parseWatchlistTableRows(tblResp) {
  const table = tblResp && Array.isArray(tblResp.table) ? tblResp.table : [];
  if (table.length < 2 || !Array.isArray(table[0])) return [];
  const headers = table[0];
  const idx = (name) => headers.indexOf(name);
  const iId = idx('companyId');
  const iName = idx('Name');
  const iMcap = idx('Market Capitalization');
  const iClose = idx('Close Price');
  const i1d = idx('Returns 1D');
  const i1w = idx('Returns 1W');
  const i1m = idx('Returns 1M');
  if (iId === -1) return [];

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return table
    .slice(1)
    .filter((r) => Array.isArray(r) && r[iId])
    .map((r) => ({
      companyId: String(r[iId]).trim().toUpperCase(),
      name: iName >= 0 ? String(r[iName] || '').trim() : String(r[iId]),
      mcapCr: iMcap >= 0 ? num(r[iMcap]) : null,
      close: iClose >= 0 ? num(r[iClose]) : null,
      ret1d: i1d >= 0 ? num(r[i1d]) : null,
      ret1w: i1w >= 0 ? num(r[i1w]) : null,
      ret1m: i1m >= 0 ? num(r[i1m]) : null,
    }));
}

/**
 * Compute latest close, 9-day EMA, and distance % from Stockscans OHLCV `prices`.
 * @param {Array<Array>} rawPrices `[[date, o, h, l, c, v], ...]`
 * @param {string} today YYYY-MM-DD
 * @param {number} [nearPct=2]
 * @returns {{close:number|null, ema9:number|null, distPct:number|null, nearEma9:boolean, belowEma9:boolean}}
 */
function computeEma9Proximity(rawPrices, today, nearPct = 2) {
  const bars = (Array.isArray(rawPrices) ? rawPrices : [])
    .filter((b) => Array.isArray(b) && b.length >= 5 && Number.isFinite(Number(b[4])))
    .map((b) => ({ date: String(b[0]).slice(0, 10), close: Number(b[4]) }))
    .filter((b) => !today || b.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (bars.length < EMA_PERIOD) {
    return { close: null, ema9: null, distPct: null, nearEma9: false, belowEma9: false };
  }
  const closes = bars.map((b) => b.close);
  const emaSeries = ema(closes, EMA_PERIOD);
  const close = closes[closes.length - 1];
  const ema9 = emaSeries[emaSeries.length - 1];
  if (!Number.isFinite(close) || !Number.isFinite(ema9) || ema9 === 0) {
    return { close: null, ema9: null, distPct: null, nearEma9: false, belowEma9: false };
  }
  const distPct = round2(((close - ema9) / ema9) * 100);
  return {
    close: round2(close),
    ema9: round2(ema9),
    distPct,
    nearEma9: Math.abs(distPct) <= nearPct,
    belowEma9: close < ema9,
  };
}

/**
 * Group recent Stockscans announcements mentioning ASM/ESM/GSM/F&O/Circuit/Surveillance
 * by `companyId`.
 * @param {Array<Object>} announcements
 * @param {string} sinceIso YYYY-MM-DD
 * @returns {Map<string, Array<{title:string, date:string}>>}
 */
function extractRegulatoryAnnouncements(announcements, sinceIso) {
  const byId = new Map();
  for (const ann of Array.isArray(announcements) ? announcements : []) {
    const cid = String(ann.companyId || ann.company_id || '')
      .trim()
      .toUpperCase();
    if (!cid) continue;
    const date = String(ann.announcementDate || ann.date || ann.createdAt || '').slice(0, 10);
    if (sinceIso && date && date < sinceIso) continue;
    const text = `${ann.title || ann.subject || ''} ${ann.description || ann.category || ''}`;
    if (!REG_ANNOUNCEMENT_RE.test(text)) continue;
    const list = byId.get(cid) || [];
    list.push({ title: String(ann.title || ann.subject || '').trim(), date });
    byId.set(cid, list);
  }
  return byId;
}

/**
 * Evaluate all 4 daily signals for every member of the Momentum Trading Watchlist.
 * @param {Object} params
 * @returns {{rows: Array<Object>, alerts: Array<Object>, summary: Object, nextSnapshot: Object}}
 */
function evaluateWatchlistDaily({
  members = [],
  prevSnapshot = {},
  secMap = new Map(),
  fnoSet = new Set(),
  mtfZones = { asOfDate: null, zonesBySymbol: {} },
  ohlcvById = new Map(),
  regAnnById = new Map(),
  ttlStateById = new Map(),
  today,
  nearEmaPct = 2,
}) {
  const rows = [];
  const nextSnapshot = {};

  for (const m of members) {
    const cid = String(m.companyId || '')
      .trim()
      .toUpperCase();
    if (!cid) continue;
    const sym = cid.replace(/^(NSE|BSE):/, '');
    const prev = prevSnapshot[cid] || null;

    // 1. MTF Risk Signal
    const mtfRisk = getMtfRiskForTicker(cid, mtfZones);
    const mtfZone = mtfRisk ? mtfRisk.zone : null;
    const isHighMtf = Boolean(mtfZone && HIGH_RISK_MTF_ZONES.has(mtfZone));
    const mtfEscalated = Boolean(isHighMtf && (!prev || !HIGH_RISK_MTF_ZONES.has(prev.mtfZone)));

    // 2. Circuit / Price Band & 3. Series / GSM / F&O Category Changes
    const sec = secMap.get(sym) || null;
    const currBand = sec ? sec.band : null;
    const currBandPct = sec ? sec.bandPct : null;
    const currSeries = sec ? sec.series : null;
    const currRemarks = sec ? sec.remarks : null;
    const isFno = fnoSet.has(sym);

    const circuitChange =
      prev && prev.band != null && currBand != null && prev.band !== currBand
        ? `${prev.band}% -> ${currBand}%`.replace(/No Band%/g, 'No Band')
        : null;
    const fnoChange =
      prev && typeof prev.isFno === 'boolean' && prev.isFno !== isFno
        ? isFno
          ? 'Added to F&O'
          : 'Removed from F&O'
        : null;
    const seriesChange =
      prev && prev.series && currSeries && prev.series !== currSeries
        ? `${prev.series} -> ${currSeries}`
        : null;
    const remarksChange =
      prev && prev.remarks != null && currRemarks != null && prev.remarks !== currRemarks
        ? `${prev.remarks} -> ${currRemarks}`
        : null;
    const regAnns = regAnnById.get(cid) || [];

    // 4. Close Near 9EMA
    const emaInfo = computeEma9Proximity(ohlcvById.get(cid), today, nearEmaPct);
    const close = emaInfo.close != null ? emaInfo.close : m.close;
    const ttl = ttlStateById.get(cid) || null;
    const ageDays = ttl && ttl.addedDate && today ? daysBetween(ttl.addedDate, today) : null;
    const removalDue = Boolean(ageDays != null && ageDays >= 10 && emaInfo.belowEma9);

    const alertTags = [];
    if (circuitChange) alertTags.push(`Circuit: ${circuitChange}`);
    if (fnoChange) alertTags.push(fnoChange);
    if (seriesChange) alertTags.push(`Series: ${seriesChange}`);
    if (remarksChange) alertTags.push(`Surv: ${remarksChange}`);
    if (regAnns.length) alertTags.push(`Reg Filing (${regAnns.length})`);
    if (isHighMtf) alertTags.push(`MTF ${mtfZone.replace('_', ' ')}`);
    if (emaInfo.nearEma9)
      alertTags.push(`Near 9EMA (${emaInfo.distPct > 0 ? '+' : ''}${emaInfo.distPct}%)`);
    if (removalDue) alertTags.push('Exit Watch (>=10d & <9EMA)');

    nextSnapshot[cid] = {
      band: currBand,
      bandPct: currBandPct,
      series: currSeries,
      remarks: currRemarks,
      isFno,
      mtfZone,
      updatedAt: today,
    };

    rows.push({
      companyId: cid,
      symbol: sym,
      name: m.name || sym,
      mcapCr: m.mcapCr ?? null,
      close,
      ret1d: m.ret1d ?? null,
      ageDays,
      ema9: emaInfo.ema9,
      ema9DistPct: emaInfo.distPct,
      nearEma9: emaInfo.nearEma9,
      belowEma9: emaInfo.belowEma9,
      removalDue,
      band: currBand,
      bandPct: currBandPct,
      circuitChange,
      series: currSeries,
      seriesChange,
      remarks: currRemarks,
      remarksChange,
      isFno,
      fnoChange,
      regAnns,
      mtfRisk,
      mtfZone,
      isHighMtf,
      mtfEscalated,
      alertTags,
    });
  }

  const alerts = rows.filter((r) => r.alertTags.length > 0);
  // Sort alerts: structural/category/circuit changes first, then high MTF, then near 9EMA
  alerts.sort((a, b) => {
    const score = (r) =>
      (r.circuitChange ? 100 : 0) +
      (r.fnoChange || r.seriesChange || r.remarksChange || r.regAnns.length ? 80 : 0) +
      (r.isHighMtf ? 40 : 0) +
      (r.nearEma9 ? 20 : 0) +
      (r.removalDue ? 10 : 0);
    return score(b) - score(a) || (b.ret1d || 0) - (a.ret1d || 0);
  });

  // Sort full table by absolute proximity to 9EMA or 1D return
  rows.sort((a, b) => (b.ret1d ?? -999) - (a.ret1d ?? -999));

  const summary = {
    total: rows.length,
    alertsCount: alerts.length,
    mtfHighRiskCount: rows.filter((r) => r.isHighMtf).length,
    circuitChangesCount: rows.filter((r) => r.circuitChange).length,
    categoryChangesCount: rows.filter(
      (r) => r.fnoChange || r.seriesChange || r.remarksChange || r.regAnns.length
    ).length,
    nearEma9Count: rows.filter((r) => r.nearEma9).length,
    belowEma9Count: rows.filter((r) => r.belowEma9).length,
    removalDueCount: rows.filter((r) => r.removalDue).length,
    mtfAsOfDate: mtfZones && mtfZones.asOfDate ? mtfZones.asOfDate : null,
  };

  return { rows, alerts, summary, nextSnapshot };
}

function fmtNum(v, suffix = '') {
  return v != null && Number.isFinite(v) ? `${v}${suffix}` : '—';
}

function mtfCellHtml(r) {
  if (!r.mtfRisk) return '<span style="color:#6b7280">—</span>';
  const z = r.mtfRisk.zone;
  const color =
    z === 'DOUBLE_CROWD' || z === 'EXTREME_MTF'
      ? '#b91c1c'
      : z === 'FUEL_SPARK' || z === 'ELEVATED'
        ? '#b45309'
        : '#374151';
  const bg =
    z === 'DOUBLE_CROWD' || z === 'EXTREME_MTF'
      ? '#fee2e2'
      : z === 'FUEL_SPARK' || z === 'ELEVATED'
        ? '#fef3c7'
        : '#f3f4f6';
  const flags = (r.mtfRisk.flags || []).slice(0, 3).join(', ');
  return (
    `<span style="display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700;color:${color};background:${bg}">${esc(z.replace('_', ' '))} ${fmtNum(r.mtfRisk.mtfPctMcap, '%')}</span>` +
    (flags ? `<div style="font-size:10px;color:#6b7280;margin-top:2px">${esc(flags)}</div>` : '')
  );
}

function categoryCellHtml(r) {
  const parts = [];
  if (r.isFno)
    parts.push(
      '<span style="background:#dbeafe;color:#1d4ed8;padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700">F&O</span>'
    );
  if (r.series && r.series !== 'EQ') {
    parts.push(
      `<span style="background:#fef3c7;color:#92400e;padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700">${esc(r.series)}</span>`
    );
  }
  if (r.remarks && r.remarks !== '-') {
    parts.push(
      `<span style="background:#fee2e2;color:#b91c1c;padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700">${esc(r.remarks)}</span>`
    );
  }
  if (r.fnoChange)
    parts.push(
      `<div style="font-size:10px;color:#b91c1c;font-weight:700">${esc(r.fnoChange)}</div>`
    );
  if (r.seriesChange)
    parts.push(
      `<div style="font-size:10px;color:#b45309;font-weight:700">Series: ${esc(r.seriesChange)}</div>`
    );
  if (r.remarksChange)
    parts.push(
      `<div style="font-size:10px;color:#b91c1c;font-weight:700">${esc(r.remarksChange)}</div>`
    );
  for (const a of r.regAnns || []) {
    parts.push(
      `<div style="font-size:10px;color:#7c3aed">${esc(a.date)}: ${esc(a.title.slice(0, 60))}</div>`
    );
  }
  return parts.length ? parts.join(' ') : '<span style="color:#6b7280">EQ</span>';
}

function renderRowsHtml(rows) {
  return rows
    .map((r) => {
      const retColor = r.ret1d > 0 ? '#15803d' : r.ret1d < 0 ? '#b91c1c' : '#374151';
      const emaColor = r.belowEma9 ? '#b91c1c' : r.nearEma9 ? '#0369a1' : '#15803d';
      const circuitText = r.circuitChange
        ? `<strong style="color:#b91c1c">${esc(r.circuitChange)}</strong>`
        : r.band
          ? esc(r.band === 'No Band' ? 'No Band' : `${r.band}%`)
          : '—';
      const tagsHtml = r.alertTags.length
        ? r.alertTags
            .map(
              (t) =>
                `<span style="display:inline-block;margin:1px 2px;padding:1px 5px;border-radius:3px;font-size:10px;background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1">${esc(t)}</span>`
            )
            .join('')
        : '—';
      return `<tr style="border-bottom:1px solid #e5e7eb">
        <td style="padding:7px 8px"><strong><a href="https://www.stockscans.in/company/${esc(r.companyId)}" style="color:#0f172a;text-decoration:none">${esc(r.symbol)}</a></strong><div style="font-size:10px;color:#6b7280">${r.ageDays != null ? `${r.ageDays}d` : ''}</div></td>
        <td style="padding:7px 8px;text-align:right">${fmtNum(r.close)}</td>
        <td style="padding:7px 8px;text-align:right;color:${retColor};font-weight:600">${r.ret1d != null ? `${r.ret1d > 0 ? '+' : ''}${r.ret1d}%` : '—'}</td>
        <td style="padding:7px 8px;text-align:right;color:${emaColor};font-weight:600">${fmtNum(r.ema9)}${r.ema9DistPct != null ? `<div style="font-size:10px">${r.ema9DistPct > 0 ? '+' : ''}${r.ema9DistPct}%</div>` : ''}</td>
        <td style="padding:7px 8px;text-align:center">${circuitText}</td>
        <td style="padding:7px 8px">${categoryCellHtml(r)}</td>
        <td style="padding:7px 8px">${mtfCellHtml(r)}</td>
        <td style="padding:7px 8px">${tagsHtml}</td>
      </tr>`;
    })
    .join('');
}

/**
 * Build Gmail-safe HTML body for the daily Momentum Watchlist email.
 * @param {ReturnType<typeof evaluateWatchlistDaily>} report
 * @param {{today: string, secListDate?: string|null}} opts
 * @returns {string}
 */
function buildMomentumWatchlistEmailHtml(report, { today, secListDate = null } = {}) {
  const s = report.summary;
  const kpi = (label, val, color = '#0f172a') =>
    `<td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;text-align:center">
      <div style="font-size:11px;color:#64748b">${esc(label)}</div>
      <div style="font-size:18px;font-weight:700;color:${color}">${val}</div>
    </td>`;

  const tableHeader = `<thead>
    <tr style="background:#f1f5f9;text-align:left;font-size:11px;color:#475569">
      <th style="padding:7px 8px">Stock</th>
      <th style="padding:7px 8px;text-align:right">Close</th>
      <th style="padding:7px 8px;text-align:right">1D %</th>
      <th style="padding:7px 8px;text-align:right">9EMA (Dist)</th>
      <th style="padding:7px 8px;text-align:center">Circuit</th>
      <th style="padding:7px 8px">Category / Surv</th>
      <th style="padding:7px 8px">MTF Risk</th>
      <th style="padding:7px 8px">Signals</th>
    </tr>
  </thead>`;

  return `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;margin:0;padding:16px;background:#ffffff">
  <div style="max-width:980px;margin:0 auto">
    <h2 style="margin:0 0 4px">Momentum Watchlist Daily Monitor — ${esc(today)}</h2>
    <p style="margin:0 0 14px;font-size:12px;color:#64748b">
      Watchlist: <strong>Momentum</strong> (Daily Gainers + Volume Rocketing · Retention: 10d min, exit only if &lt; 9EMA)
      · MTF as-of: <strong>${esc(s.mtfAsOfDate || 'N/A')}</strong>
      · NSE SecList: <strong>${esc(secListDate || 'N/A')}</strong>
    </p>
    <table style="width:100%;border-collapse:separate;border-spacing:6px;margin-bottom:16px">
      <tr>
        ${kpi('Watchlist', s.total)}
        ${kpi('Alerts Today', s.alertsCount, '#0369a1')}
        ${kpi('MTF High-Risk', s.mtfHighRiskCount, '#b91c1c')}
        ${kpi('Circuit Δ', s.circuitChangesCount, '#b45309')}
        ${kpi('Category Δ', s.categoryChangesCount, '#7c3aed')}
        ${kpi('Near 9EMA (±2%)', s.nearEma9Count, '#0369a1')}
        ${kpi('Exit Watch (<9EMA)', s.removalDueCount, '#b91c1c')}
      </tr>
    </table>

    <h3 style="margin:18px 0 8px;font-size:15px">1. Actionable Signals &amp; Changes (${report.alerts.length})</h3>
    ${
      report.alerts.length
        ? `<table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px">${tableHeader}<tbody>${renderRowsHtml(report.alerts)}</tbody></table>`
        : '<p style="font-size:12px;color:#64748b">No alerts triggered today.</p>'
    }

    <h3 style="margin:18px 0 8px;font-size:15px">2. Full Momentum Watchlist (${report.rows.length})</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px">${tableHeader}<tbody>${renderRowsHtml(report.rows)}</tbody></table>
  </div>
</body>
</html>`;
}

module.exports = {
  parseWatchlistTableRows,
  computeEma9Proximity,
  extractRegulatoryAnnouncements,
  evaluateWatchlistDaily,
  buildMomentumWatchlistEmailHtml,
  EMA_PERIOD,
  HIGH_RISK_MTF_ZONES,
};
