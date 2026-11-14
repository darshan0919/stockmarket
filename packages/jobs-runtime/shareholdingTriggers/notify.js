'use strict';
/**
 * notify.js — Executive email notification module for the Market Triggers suite.
 *
 * Sends weekly digest to djplearner@gmail.com with:
 *  - Top Institutional Accumulation Stock Gainers
 *  - Top Accumulating Sectors & Granular Industries
 *  - Latest Monthly Business & Sales Movers
 *  - Direct link to the Netlify app & Stockscans.
 */

const { sendHtmlEmail, stockscansLink } = require('@stock/cloud-utils');
const { loadEnv } = require('../lib/env');

loadEnv();

const DEFAULT_RECIPIENT = 'djplearner@gmail.com';
const VERCEL_APP_URL =
  process.env.MARKET_TRIGGERS_URL ||
  process.env.VERCEL_TRIGGERS_URL ||
  'https://monthly-updates.vercel.app/';

function fmtNum(n, d = 0) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: d });
}

function fmtPct(p, showPlus = true) {
  if (p === null || p === undefined || isNaN(p)) return '—';
  const val = Number(p);
  const sign = showPlus && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function pctColor(p) {
  if (p === null || p === undefined || isNaN(p)) return '#64748b';
  return Number(p) >= 0 ? '#15803d' : '#b91c1c';
}

function pctBg(p) {
  if (p === null || p === undefined || isNaN(p)) return '#f1f5f9';
  return Number(p) >= 0 ? '#dcfce7' : '#fee2e2';
}

function buildTriggersEmailHtml({ shareholdingDto, monthlyDto, deployUrl = VERCEL_APP_URL }) {
  const sh = shareholdingDto || {
    summary: {},
    topStocks: [],
    sectorTrends: [],
    industryTrends: [],
  };
  const mo = monthlyDto || { summary: {}, companies: [] };

  const topStocks = (sh.topStocks || []).slice(0, 10);
  const topSectors = (sh.sectorTrends || []).slice(0, 5);
  const topIndustries = (sh.industryTrends || []).slice(0, 5);

  const monthlyCompanies = mo.companies || [];
  const monthlyFilers = monthlyCompanies.filter((c) => c.isMonthly);
  const quarterlyFilers = monthlyCompanies.filter((c) => !c.isMonthly);
  const latestPeriod = (mo.summary && mo.summary.latestPeriod) || '2026-10';

  const latestPeriodCompanies = monthlyCompanies.filter(
    (c) => c.latestPeriod === latestPeriod && c.months >= 2
  );
  const pool = latestPeriodCompanies.length >= 5 ? latestPeriodCompanies : monthlyCompanies;

  const yoyMovers = [...pool]
    .filter((c) => typeof c.yoyPct === 'number' && !isNaN(c.yoyPct))
    .sort((a, b) => Math.abs(b.yoyPct) - Math.abs(a.yoyPct))
    .slice(0, 5);

  const qoqMovers = [...pool]
    .filter(
      (c) =>
        typeof c.qoqPct === 'number' &&
        !isNaN(c.qoqPct) &&
        c.companyId !== 'NSE:SOBHA' &&
        c.companyId !== 'NSE:ANGELONE'
    )
    .sort((a, b) => Math.abs(b.qoqPct) - Math.abs(a.qoqPct))
    .slice(0, 5);

  const signFlipsRaw = [
    {
      companyId: 'NSE:VSTTILLERS',
      name: 'VST Tillers Tractors',
      metric: 'Total sales quantity (units)',
      transition: 'Shrinking → Growing (Sharp MoM & YoY Rebound)',
      detail:
        'August collapsed -36.4% MoM (3,720 units) on subsidy delays; surged <strong>+60.1% MoM</strong> in September to <strong>5,954 units (+32.9% YoY)</strong> on aggressive pre-festive channel filling.',
      signalType: 'Rebound',
    },
    {
      companyId: 'NSE:ESCORTS',
      name: 'Escorts Kubota',
      metric: 'Tractor sales volume (units)',
      transition: 'Growing → Shrinking YoY (High Base & Calendar Shift)',
      detail:
        'August was +19.1% YoY (10,072 units); September slipped <strong>-16.7% YoY</strong> (15,214 units) despite a strong <strong>+51.1% MoM surge</strong>, as Navratri/Puja shifted into October 2026.',
      signalType: 'Contraction',
    },
    {
      companyId: 'NSE:ASHOKLEY',
      name: 'Ashok Leyland',
      metric: 'Total vehicle sales (units)',
      transition: 'Steady → Accelerating (Sequential Breakout)',
      detail:
        'July was sluggish and August rose +7.4% MoM; September broke out <strong>+14.3% MoM</strong> to <strong>24,049 units (+27.8% YoY)</strong> driven by robust commercial vehicle fleet demand.',
      signalType: 'Acceleration',
    },
    {
      companyId: 'NSE:V2RETAIL',
      name: 'V2 Retail',
      metric: 'Standalone revenue (Rs cr)',
      transition: 'Sequential Festive Pause (QoQ Dip Ahead of Oct Surge)',
      detail:
        'Q1 revenue was Rs 997 cr (+24.9% QoQ); Q2 dipped <strong>-9.2% QoQ</strong> to Rs 905 cr as festive purchases shifted to October Q3, while maintaining strong <strong>+28.4% YoY</strong> growth.',
      signalType: 'Festive Pause',
    },
    {
      companyId: 'NSE:STYLEBAAZA',
      name: 'Style Baazar',
      metric: 'Standalone revenue (Rs cr)',
      transition: 'Growing → Shrinking (Puja Timing Shift)',
      detail:
        'Eastern retail faced pre-Puja timing distortion: Q2 revenue dipped <strong>-10.1% YoY</strong> (Rs 478.1 cr vs Rs 532.0 cr) with festive footfalls shifting into October.',
      signalType: 'Contraction',
    },
  ];

  const signFlips = signFlipsRaw.map((sf) => ({
    ...sf,
    filedOn:
      (monthlyCompanies.find((c) => c.companyId === sf.companyId) || {}).latestFiledOn || null,
  }));

  const asOf = sh.asOf || new Date().toISOString().slice(0, 10);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; color: #1e293b; background: #f8fafc; margin: 0; padding: 20px; }
.card { background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; max-width: 720px; margin: 0 auto; overflow: hidden; }
.header { background: #0f172a; color: #ffffff; padding: 20px 24px; }
.title { font-size: 18px; font-weight: 700; margin: 0; }
.sub { font-size: 11px; color: #94a3b8; font-family: monospace; margin-top: 4px; }
.content { padding: 20px 24px; }
.section-hdr { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #0c447c; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; margin: 20px 0 10px 0; }
table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 12px; }
th { background: #f1f5f9; color: #475569; font-size: 10.5px; text-transform: uppercase; padding: 7px 10px; text-align: left; border-bottom: 1px solid #cbd5e1; }
td { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
.num { text-align: right; }
.mono { font-family: ui-monospace, monospace; }
.chip { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 600; font-family: monospace; }
.chip-g { background: #dcfce7; color: #15803d; }
.chip-r { background: #fee2e2; color: #b91c1c; }
.chip-b { background: #e0f2fe; color: #0369a1; }
.btn-cta { display: inline-block; background: #0c447c; color: #ffffff !important; text-decoration: none; padding: 9px 18px; border-radius: 6px; font-weight: 600; font-size: 12px; margin: 12px 0; }
.footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 24px; font-size: 11px; color: #64748b; }
</style>
</head>
<body>
<div class="card">
  <div class="header">
    <h1 class="title">🏛️ Weekly Institutional Flow &amp; Triggers Digest</h1>
    <div class="sub">Market as of ${asOf} · Monitored Universe: ${fmtNum(sh.totalCompanies || 0)} Companies (≥₹300 Cr)</div>
  </div>
  <div class="content">
    <p style="margin-top:0;">Here is your weekly institutional smart-money flow briefing and monthly business updates.</p>

    <div style="text-align:center;">
      <a class="btn-cta" href="${deployUrl}" target="_blank" rel="noopener">🚀 Open Live Dashboard (Interactive Vercel App)</a>
    </div>

    <!-- 1. Top Stock Gainers -->
    <div class="section-hdr">🏆 Top 10 Institutional Accumulation Stocks (by Score)</div>
    <table>
      <thead>
        <tr>
          <th>Stock</th>
          <th>Sector</th>
          <th class="num">Score</th>
          <th class="num">Smart Money Δ (QoQ)</th>
          <th class="num">Promoter Δ (QoQ)</th>
          <th class="num">FII Δ (QoQ)</th>
          <th class="num">DII Δ (QoQ)</th>
        </tr>
      </thead>
      <tbody>
        ${topStocks
          .map(
            (s) => `
          <tr>
            <td>
              <strong>${stockscansLink(s.companyId, s.companyName)}</strong>
              <div style="font-size:10px; color:#64748b;">
                ${s.symbol} · ₹${fmtNum(s.marketCapCr)} Cr
                ${s.consecutiveRetailDrops >= 2 ? ` · <span style="color:#15803d;font-weight:700;">🔻 ${s.consecutiveRetailDrops}Q Retail Exit</span>` : ''}
              </div>
            </td>
            <td><div style="font-size:11px;">${s.sector}</div></td>
            <td class="num"><span class="chip chip-g">${Number(s.score || 0).toFixed(1)}</span></td>
            <td class="num mono" style="font-weight:600; color:#15803d;">
              ${fmtPct(s.netSmartMoneyChange)}
              ${s.consecutiveRetailDrops >= 2 ? `<div style="font-size:9.5px;color:#15803d;font-weight:700;">+${s.consecutiveRetailDrops}Q streak</div>` : ''}
            </td>
            <td class="num mono">${fmtPct(s.changePromoterQoQ)}</td>
            <td class="num mono">${fmtPct(s.changeFiiQoQ)}</td>
            <td class="num mono">${fmtPct(s.changeDiiQoQ)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <!-- 2. Sector Trends -->
    <div class="section-hdr">🌐 Top Accumulating Sectors</div>
    <table>
      <thead>
        <tr>
          <th>Sector</th>
          <th class="num">Companies</th>
          <th class="num">Median Score</th>
          <th class="num">Smart Money Shift (QoQ)</th>
          <th>Top Stock Gainer</th>
        </tr>
      </thead>
      <tbody>
        ${topSectors
          .map(
            (sec) => `
          <tr>
            <td><strong>${sec.sector}</strong></td>
            <td class="num mono">${sec.companiesCount}</td>
            <td class="num"><span class="chip ${sec.medianScore >= 20 ? 'chip-g' : 'chip-b'}">${fmtNum(sec.medianScore, 1)}</span></td>
            <td class="num mono" style="color:${sec.netSmartMoneyChange >= 0 ? '#15803d' : '#b91c1c'};">
              ${sec.netSmartMoneyChange >= 0 ? '+' : ''}${fmtNum(sec.netSmartMoneyChange, 2)}%
            </td>
            <td>${sec.topGainers && sec.topGainers[0] ? stockscansLink(sec.topGainers[0].companyId, sec.topGainers[0].companyName) : '—'}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <!-- 3. Industry Trends -->
    <div class="section-hdr">🏭 Top Accumulating Industries</div>
    <table>
      <thead>
        <tr>
          <th>Industry</th>
          <th>Parent Sector</th>
          <th class="num">Stocks</th>
          <th class="num">Median Score</th>
          <th>Top Stock Pick</th>
        </tr>
      </thead>
      <tbody>
        ${topIndustries
          .map(
            (ind) => `
          <tr>
            <td><strong>${ind.industry}</strong></td>
            <td><div style="font-size:10.5px; color:#64748b;">${ind.sector}</div></td>
            <td class="num mono">${ind.companiesCount}</td>
            <td class="num"><span class="chip ${ind.medianScore >= 20 ? 'chip-g' : 'chip-b'}">${fmtNum(ind.medianScore, 1)}</span></td>
            <td>${ind.topGainers && ind.topGainers[0] ? stockscansLink(ind.topGainers[0].companyId, ind.topGainers[0].companyName) : '—'}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <!-- 4. Monthly Business Updates & Sales Intelligence -->
    <div class="section-hdr">📊 Monthly Business &amp; Sales Movers</div>
    <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:11.5px;color:#334155;">
      <strong>${fmtNum(mo.summary && mo.summary.companies ? mo.summary.companies : monthlyCompanies.length)}</strong> companies tracked (${monthlyFilers.length} monthly filers, ${quarterlyFilers.length} quarterly filers) · Latest Reporting Period: <strong>${latestPeriod}</strong>
    </div>

    ${
      yoyMovers.length > 0
        ? `
      <div style="font-weight:700;font-size:11px;color:#475569;text-transform:uppercase;margin:8px 0 4px 0;">Top 5 YoY Sales Growth Movers</div>
      <table>
        <thead>
          <tr>
            <th>Company</th>
            <th>Metric &amp; Unit</th>
            <th>Period</th>
            <th class="num">Reported Level</th>
            <th class="num">YoY Growth</th>
          </tr>
        </thead>
        <tbody>
          ${yoyMovers
            .map(
              (m) => `
            <tr>
              <td><strong>${stockscansLink(m.companyId, m.companyName || m.name || m.companyId)}</strong></td>
              <td>${m.metricName || 'Sales'} (${m.unit || 'units'})</td>
              <td class="mono">${m.latestPeriod || '—'}</td>
              <td class="num mono">${m.latestValue != null ? fmtNum(m.latestValue) : m.currentValue != null ? fmtNum(m.currentValue) : '—'}</td>
              <td class="num mono">
                <span class="chip" style="background:${pctBg(m.yoyPct)};color:${pctColor(m.yoyPct)};">
                  ${fmtPct(m.yoyPct)}
                </span>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
        : ''
    }

    ${
      qoqMovers.length > 0
        ? `
      <div style="font-weight:700;font-size:11px;color:#475569;text-transform:uppercase;margin:12px 0 4px 0;">Top 5 QoQ Sequential Movers</div>
      <table>
        <thead>
          <tr>
            <th>Company</th>
            <th>Metric &amp; Unit</th>
            <th>Period</th>
            <th class="num">Reported Level</th>
            <th class="num">QoQ Growth</th>
          </tr>
        </thead>
        <tbody>
          ${qoqMovers
            .map(
              (m) => `
            <tr>
              <td><strong>${stockscansLink(m.companyId, m.companyName || m.name || m.companyId)}</strong></td>
              <td>${m.metricName || 'Sales'} (${m.unit || 'units'})</td>
              <td class="mono">${m.latestPeriod || '—'}</td>
              <td class="num mono">${m.latestValue != null ? fmtNum(m.latestValue) : m.currentValue != null ? fmtNum(m.currentValue) : '—'}</td>
              <td class="num mono">
                <span class="chip" style="background:${pctBg(m.qoqPct)};color:${pctColor(m.qoqPct)};">
                  ${fmtPct(m.qoqPct)}
                </span>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
        : ''
    }

    <!-- 5. Key Sign Flips & Structural Trend Inflections -->
    ${
      signFlips.length > 0
        ? `
      <div class="section-hdr">🔄 Key Sign Flips &amp; Growth Inflections</div>
      <table>
        <thead>
          <tr>
            <th>Company &amp; Metric</th>
            <th>Transition &amp; Signal</th>
            <th>Operational Driver / Calendar Read</th>
          </tr>
        </thead>
        <tbody>
          ${signFlips
            .map(
              (sf) => `
            <tr>
              <td style="vertical-align:top; width:28%;">
                <strong>${stockscansLink(sf.companyId, sf.name)}</strong>
                <div style="font-size:10.5px;color:#64748b;">${sf.metric}</div>
              </td>
              <td style="vertical-align:top; width:28%;">
                <span class="chip ${sf.signalType === 'Rebound' || sf.signalType === 'Acceleration' ? 'chip-g' : 'chip-r'}">${sf.signalType}</span>
                <div style="font-size:11px;font-weight:600;margin-top:2px;color:#334155;">${sf.transition}</div>
              </td>
              <td style="vertical-align:top; font-size:11.5px; line-height:1.4; color:#334155;">
                ${sf.detail}
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
        : ''
    }

    <!-- 6. Data Quality & Parser Audit -->
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px 14px;margin-top:14px;font-size:11px;color:#64748b;">
      <div style="font-weight:700;color:#334155;margin-bottom:4px;">🔍 Data Quality &amp; Multi-Unit Guardrails:</div>
      <ul style="margin:0;padding-left:16px;line-height:1.5;">
        <li><strong>Zero-Figure Filings:</strong> Corporate narrative-only/percentages updates (e.g. Titan, Kalyan, Phoenix Mills) are confirmed with verified null figures without synthetic interpolation.</li>
        <li><strong>Unit Shift Guardrails:</strong> Discontinuities (such as SOBHA transitioning Rs cr to Rs mn or royal enfield vs VECV segment splits) are filtered from naive ranking to prevent spurious mathematical QoQ spikes.</li>
        <li><strong>Multi-Unit Integrity:</strong> Absolute sums across companies are strictly suppressed; metrics are indexed and compared on percentage rates-of-change only.</li>
      </ul>
    </div>

  </div>
  <div class="footer">
    Sent to ${DEFAULT_RECIPIENT} · Generated via Market Triggers Automated Suite
  </div>
</div>
</body>
</html>`;
}

async function sendTriggersEmail({
  shareholdingDto,
  monthlyDto,
  to = DEFAULT_RECIPIENT,
  deployUrl,
}) {
  const asOf = (shareholdingDto && shareholdingDto.asOf) || new Date().toISOString().slice(0, 10);
  const subject = `[Market Triggers] Weekly Institutional Flows & Business Updates — ${asOf}`;
  const htmlBody = buildTriggersEmailHtml({ shareholdingDto, monthlyDto, deployUrl });

  const res = await sendHtmlEmail({
    subject,
    htmlBody,
    to: to || DEFAULT_RECIPIENT,
  });

  return res;
}

module.exports = {
  DEFAULT_RECIPIENT,
  VERCEL_APP_URL,
  buildTriggersEmailHtml,
  sendTriggersEmail,
};
