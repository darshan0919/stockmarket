'use strict';
/**
 * renderUnifiedDashboard.js — Compiles the Institutional Shareholding Trends
 * and Monthly Business Updates into ONE self-contained interactive web application.
 *
 * Designed for Vercel deployment & offline local viewing:
 *  - 100% self-contained HTML + CSS + JS (zero CDN dependencies)
 *  - High-density institutional typography & responsive layout
 *  - Tab 1: 🏛️ Institutional Flows & Shareholding Triggers
 *  - Tab 2: 📊 Monthly & Quarterly Sales Tracker
 *  - Strict alignment across headers and cells (numbers right, text left, badges centered)
 *  - Median score used consistently across all aggregations
 */

const fs = require('fs');
const path = require('path');
const { findByTicker } = require('../lib/companyMaster');

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

function renderUnifiedDashboard({ shareholdingDto, monthlyDto }) {
  const sh = shareholdingDto || {
    summary: {},
    topStocks: [],
    sectorTrends: [],
    industryTrends: [],
  };
  const rawMo = monthlyDto || { summary: {}, companies: [] };

  const shSummary = sh.summary || {};
  const moSummary = rawMo.summary || {};

  // Enrich monthly companies with full master data, proper latest values, and prior year baseline
  const enrichedMonthly = (rawMo.companies || []).map((c) => {
    const ticker = c.companyId.replace(/^(NSE|BSE):/i, '');
    const meta = findByTicker(ticker) || {};
    const companyName = meta.companyName || meta.cleanName || c.name || ticker;
    const sector = meta.sector || 'Other';
    const industry = meta.industry || '';

    const latestVal = c.latestValue != null ? c.latestValue : c.currentValue;
    let priorVal = c.priorYearValue != null ? c.priorYearValue : null;

    if (priorVal == null && c.series && Array.isArray(c.series)) {
      const parts = (c.latestPeriod || '').split('-');
      if (parts.length === 2) {
        const priorPeriod = `${Number(parts[0]) - 1}-${parts[1]}`;
        const priorEntry = c.series.find((s) => s.period === priorPeriod);
        if (priorEntry && priorEntry.value != null) {
          priorVal = priorEntry.value;
        }
      }
    }
    if (
      priorVal == null &&
      latestVal != null &&
      typeof c.yoyPct === 'number' &&
      c.yoyPct !== -100
    ) {
      priorVal = Math.round((latestVal / (1 + c.yoyPct / 100)) * 100) / 100;
    }

    let docUrl = c.docUrl || null;
    if (!docUrl && c.series && c.series.length) {
      const lastDoc = c.series[c.series.length - 1];
      if (lastDoc && lastDoc.ssUrl) {
        docUrl = `https://www.stockscans.in/document/${lastDoc.ssUrl}`;
      }
    }

    return {
      ...c,
      companyName,
      symbol: ticker,
      sector,
      industry,
      currentValue: latestVal,
      latestValue: latestVal,
      priorYearValue: priorVal,
      docUrl,
    };
  });

  const mo = {
    ...rawMo,
    companies: enrichedMonthly,
  };

  const monthlySectors = [...new Set(enrichedMonthly.map((c) => c.sector).filter(Boolean))].sort();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Triggers — Institutional Flows &amp; Business Updates</title>
<style>
:root {
  --bg: #f8fafc;
  --surface: #ffffff;
  --border: #e2e8f0;
  --border-dark: #cbd5e1;
  --text-main: #0f172a;
  --text-muted: #64748b;
  --primary: #0c447c;
  --primary-light: #e6f1fb;
  --green: #15803d;
  --green-bg: #dcfce7;
  --red: #b91c1c;
  --red-bg: #fee2e2;
  --amber: #b45309;
  --amber-bg: #fef3c7;
  --blue: #1d4ed8;
  --blue-bg: #dbeafe;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  font-size: 13px;
  line-height: 1.45;
  background: var(--bg);
  color: var(--text-main);
  padding: 16px;
  font-feature-settings: 'tnum';
  font-variant-numeric: tabular-nums;
}
.app-container {
  max-width: 1480px;
  margin: 0 auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0,0,0,0.05);
  overflow: hidden;
}
header.main-header {
  background: #0f172a;
  color: #fff;
  padding: 16px 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.brand-title {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
  display: flex;
  align-items: center;
  gap: 8px;
}
.brand-subtitle {
  font-size: 11px;
  color: #94a3b8;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  margin-top: 2px;
}
.header-meta {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}
.meta-badge {
  font-size: 11px;
  background: rgba(255,255,255,0.1);
  padding: 4px 10px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
/* Main Tabs */
.nav-tabs {
  display: flex;
  background: #f1f5f9;
  border-bottom: 2px solid var(--border);
  padding: 0 16px;
}
.nav-tab {
  padding: 12px 20px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  border: none;
  background: none;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  transition: all 0.15s ease;
}
.nav-tab:hover {
  color: var(--primary);
}
.nav-tab.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
  background: #fff;
}
.tab-content {
  display: none;
  padding: 20px 24px;
}
.tab-content.active {
  display: block;
}
/* KPIs */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
  margin-bottom: 20px;
}
.kpi-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 12px 16px;
  border-left: 4px solid var(--primary);
}
.kpi-card.green { border-left-color: var(--green); }
.kpi-card.amber { border-left-color: var(--amber); }
.kpi-card.blue { border-left-color: var(--blue); }
.kpi-title {
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  font-family: ui-monospace, monospace;
  font-weight: 600;
}
.kpi-val {
  font-size: 19px;
  font-weight: 700;
  margin-top: 4px;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.kpi-sub {
  font-size: 11px;
  color: var(--text-muted);
  margin-top: 2px;
}
/* Sub controls & filters */
.control-bar {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 16px;
  background: #f8fafc;
  padding: 10px 14px;
  border-radius: 6px;
  border: 1px solid var(--border);
}
.search-input {
  flex: 1;
  min-width: 220px;
  height: 36px;
  padding: 0 12px;
  font-size: 13px;
  border: 1px solid var(--border-dark);
  border-radius: 4px;
  background: #fff;
  color: var(--text-main);
}
.select-input {
  height: 36px;
  padding: 0 12px;
  font-size: 13px;
  border: 1px solid var(--border-dark);
  border-radius: 4px;
  background: #fff;
  color: var(--text-main);
}
.sub-nav {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.sub-nav-btn {
  padding: 7px 16px;
  font-size: 12px;
  font-weight: 600;
  border-radius: 20px;
  border: 1px solid var(--border);
  background: #fff;
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.15s ease;
}
.sub-nav-btn:hover {
  border-color: var(--border-dark);
  color: var(--primary);
}
.sub-nav-btn.active {
  background: var(--primary);
  color: #fff;
  border-color: var(--primary);
}
/* Tables */
.table-wrapper {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: #fff;
  max-height: 75vh;
}
table.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  text-align: left;
}
table.data-table th {
  position: sticky;
  top: 0;
  z-index: 10;
  background: #f1f5f9;
  color: #334155;
  font-weight: 700;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 10px 12px;
  border-bottom: 2px solid var(--border-dark);
  white-space: nowrap;
  user-select: none;
}
table.data-table th.sortable {
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
table.data-table th.sortable:hover {
  background: #e2e8f0;
  color: var(--primary);
}
table.data-table th.sortable::after {
  content: ' ↕';
  font-size: 10px;
  color: #94a3b8;
  opacity: 0.45;
  display: inline-block;
  margin-left: 4px;
  font-weight: 400;
}
table.data-table th.sortable:hover::after {
  opacity: 0.9;
  color: var(--primary);
}
table.data-table th.sorted-asc {
  background: #e0f2fe !important;
  color: var(--primary) !important;
}
table.data-table th.sorted-asc::after {
  content: ' ▲' !important;
  font-size: 10px;
  color: var(--primary) !important;
  opacity: 1 !important;
}
table.data-table th.sorted-desc {
  background: #e0f2fe !important;
  color: var(--primary) !important;
}
table.data-table th.sorted-desc::after {
  content: ' ▼' !important;
  font-size: 10px;
  color: var(--primary) !important;
  opacity: 1 !important;
}
table.data-table td {
  padding: 9px 12px;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
table.data-table tr:hover td {
  background: #f8fafc;
}
table.data-table th.num,
table.data-table td.num {
  text-align: right;
}
table.data-table th.center,
table.data-table td.center {
  text-align: center;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
/* Chips & Badges */
.chip {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  font-family: ui-monospace, monospace;
  vertical-align: middle;
}
.chip-green { background: var(--green-bg); color: var(--green); }
.chip-red { background: var(--red-bg); color: var(--red); }
.chip-blue { background: var(--blue-bg); color: var(--blue); }
.chip-amber { background: var(--amber-bg); color: var(--amber); }
.chip-gray { background: #f1f5f9; color: #475569; }
.score-badge {
  display: inline-block;
  font-size: 12px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 4px;
  min-width: 44px;
  text-align: right;
}
.score-high { background: #dcfce7; color: #15803d; }
.score-med { background: #e0f2fe; color: #0369a1; }
.score-low { background: #fee2e2; color: #b91c1c; }
/* Breakdown Bars */
.ownership-bar {
  display: flex;
  height: 7px;
  width: 120px;
  border-radius: 3px;
  overflow: hidden;
  background: #e2e8f0;
  margin: 3px 0 2px 0;
}
.bar-promoter { background: #1e3a8a; }
.bar-fii { background: #2563eb; }
.bar-dii { background: #059669; }
.bar-retail { background: #f97316; }
/* Sector Cards Grid */
.sector-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
  margin-top: 16px;
}
.sector-card {
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 14px 16px;
  background: #fff;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.sector-card:hover {
  box-shadow: 0 4px 6px -1px rgba(0,0,0,0.06);
}
.sector-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  border-bottom: 1px solid #f1f5f9;
  padding-bottom: 6px;
}
.sector-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--primary);
}
.sector-stats {
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: var(--text-muted);
  margin-bottom: 10px;
  flex-wrap: wrap;
}
.sector-top-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sector-top-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  background: #f8fafc;
  padding: 5px 8px;
  border-radius: 4px;
}
a.stock-link {
  color: var(--primary);
  text-decoration: none;
  font-weight: 600;
}
a.stock-link:hover {
  text-decoration: underline;
}
.legend-bar {
  display: flex;
  gap: 12px;
  font-size: 11px;
  align-items: center;
  color: var(--text-muted);
  margin-left: auto;
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 4px;
}
.legend-color {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
footer.main-footer {
  padding: 16px 24px;
  background: #f8fafc;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--text-muted);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
</head>
<body>

<div class="app-container">
  <!-- Header -->
  <header class="main-header">
    <div>
      <div class="brand-title">
        <span>🏛️ Market Triggers Dashboard</span>
      </div>
      <div class="brand-subtitle">
        Institutional Flows · Shareholding Scores · Monthly &amp; Quarterly Business Updates
      </div>
    </div>
    <div class="header-meta">
      <div class="meta-badge">📅 Updated: ${esc(sh.asOf || new Date().toISOString().slice(0, 10))}</div>
      <div class="meta-badge">🏢 Universe: ${esc(shSummary.totalTracked || 0)} Companies (≥₹300 Cr)</div>
    </div>
  </header>

  <!-- Top Navigation Tabs -->
  <nav class="nav-tabs">
    <button class="nav-tab active" onclick="switchMainTab('shareholding')">
      🏛️ Institutional Flows &amp; Shareholding Triggers
    </button>
    <button class="nav-tab" onclick="switchMainTab('monthly')">
      📊 Monthly &amp; Quarterly Sales Tracker
    </button>
  </nav>

  <!-- TAB 1: INSTITUTIONAL SHAREHOLDING -->
  <div id="tab-shareholding" class="tab-content active">
    <!-- Top KPIs -->
    <div class="kpi-grid">
      <div class="kpi-card green">
        <div class="kpi-title">Top Sector (by Median Score)</div>
        <div class="kpi-val">${esc(shSummary.topSector || '—')}</div>
        <div class="kpi-sub">Median Score: ${fmtNum(shSummary.topSectorMedianScore || shSummary.topSectorAvgScore, 1)}</div>
      </div>
      <div class="kpi-card green">
        <div class="kpi-title">Top Industry (by Median Score)</div>
        <div class="kpi-val">${esc(shSummary.topIndustry || '—')}</div>
        <div class="kpi-sub">Median Score: ${fmtNum(shSummary.topIndustryMedianScore || shSummary.topIndustryAvgScore, 1)}</div>
      </div>
      <div class="kpi-card blue">
        <div class="kpi-title">Top Stock Accumulation</div>
        <div class="kpi-val" style="font-size:17px;">${esc(shSummary.topStockGainer || '—')}</div>
        <div class="kpi-sub">Highest Inflow Score: ${fmtNum(shSummary.topStockScore, 1)}</div>
      </div>
      <div class="kpi-card amber">
        <div class="kpi-title">Institutional Breadth</div>
        <div class="kpi-val">${esc(shSummary.accumulatingCount || 0)} <span style="font-size:13px; font-weight:normal; color:#64748b;">/ ${esc(shSummary.totalTracked || 0)}</span></div>
        <div class="kpi-sub">Net Accumulating Companies (Score &gt; 25)</div>
      </div>
    </div>

    <!-- Sub-navigation Pills -->
    <div class="sub-nav">
      <button class="sub-nav-btn active" onclick="switchShSubView('stocks')">🏆 Top Stock Gainers</button>
      <button class="sub-nav-btn" onclick="switchShSubView('sectors')">🌐 Sector Flow Trends</button>
      <button class="sub-nav-btn" onclick="switchShSubView('industries')">🏭 Industry Flow Trends</button>
    </div>

    <!-- View A: Top Stock Gainers Table -->
    <div id="sh-view-stocks">
      <div class="control-bar">
        <input type="search" id="sh-search" class="search-input" placeholder="Search by ticker or company name..." oninput="filterStocksTable()">
        <select id="sh-filter-sector" class="select-input" onchange="filterStocksTable()">
          <option value="">All Sectors</option>
          ${(sh.sectorTrends || []).map((s) => `<option value="${esc(s.sector)}">${esc(s.sector)} (${s.companiesCount})</option>`).join('')}
        </select>
        <select id="sh-filter-mcap" class="select-input" onchange="filterStocksTable()">
          <option value="">All Market Caps</option>
          <option value="Large Cap">Large Cap (≥₹20k Cr)</option>
          <option value="Mid Cap">Mid Cap (₹5k-₹20k Cr)</option>
          <option value="Small Cap">Small Cap (₹500-₹5k Cr)</option>
          <option value="Micro Cap">Micro Cap (₹300-₹500 Cr)</option>
        </select>
        <div class="legend-bar">
          <span>Ownership:</span>
          <span class="legend-item"><span class="legend-color" style="background:#1e3a8a;"></span>Promoter</span>
          <span class="legend-item"><span class="legend-color" style="background:#2563eb;"></span>FII</span>
          <span class="legend-item"><span class="legend-color" style="background:#059669;"></span>DII</span>
          <span class="legend-item"><span class="legend-color" style="background:#f97316;"></span>Retail</span>
        </div>
      </div>

      <div class="table-wrapper">
        <table class="data-table" id="stocks-table">
          <thead>
            <tr>
              <th class="center sortable" style="width:44px;" onclick="sortStocks('rank')">#</th>
              <th class="sortable" onclick="sortStocks('symbol')">Stock</th>
              <th class="num sortable" onclick="sortStocks('mcap')">Mcap (₹ Cr)</th>
              <th class="sortable" onclick="sortStocks('sector')">Sector / Industry</th>
              <th class="num sortable" onclick="sortStocks('score')">Score</th>
              <th class="num sortable" onclick="sortStocks('netSmart')">Smart Money Δ (QoQ)</th>
              <th class="num sortable" onclick="sortStocks('promoterChg')">Promoter Δ (QoQ)</th>
              <th class="num sortable" onclick="sortStocks('fiiChg')">FII Δ (QoQ)</th>
              <th class="num sortable" onclick="sortStocks('diiChg')">DII Δ (QoQ)</th>
              <th class="sortable" onclick="sortStocks('ownership')">Ownership Breakdown</th>
              <th class="num sortable" onclick="sortStocks('ret1w')">1W Return</th>
            </tr>
          </thead>
          <tbody id="stocks-tbody">
            <!-- Populated via client JS -->
          </tbody>
        </table>
      </div>
    </div>

    <!-- View B: Sector Flow Trends -->
    <div id="sh-view-sectors" style="display:none;">
      <div class="table-wrapper">
        <table class="data-table" id="sectors-table">
          <thead>
            <tr>
              <th class="center sortable" style="width:44px;" onclick="sortSector('rank')">#</th>
              <th class="sortable" onclick="sortSector('sector')">Sector</th>
              <th class="num sortable" onclick="sortSector('companies')">Companies</th>
              <th class="num sortable" onclick="sortSector('medianScore')">Median Score</th>
              <th class="num sortable" onclick="sortSector('totalMcap')">Total Mcap (₹ Cr)</th>
              <th class="num sortable" onclick="sortSector('netSmart')">Smart Money Shift (QoQ)</th>
              <th class="num sortable" onclick="sortSector('promoterChg')">Promoter Δ (QoQ)</th>
              <th class="num sortable" onclick="sortSector('fiiChg')">FII Δ (QoQ)</th>
              <th class="num sortable" onclick="sortSector('diiChg')">DII Δ (QoQ)</th>
              <th class="sortable" onclick="sortSector('topStock')">Top Accumulation Stock</th>
            </tr>
          </thead>
          <tbody id="sectors-tbody">
            <!-- Populated via client JS -->
          </tbody>
        </table>
      </div>

      <!-- Sector Cards Grid for Top Gainers Detail -->
      <div class="sector-grid" id="sectors-grid">
        ${(sh.sectorTrends || [])
          .map(
            (sec) => `
          <div class="sector-card">
            <div class="sector-header">
              <div class="sector-title">${esc(sec.sector)}</div>
              <span class="chip ${sec.medianScore >= 25 ? 'chip-green' : sec.medianScore < 0 ? 'chip-red' : 'chip-blue'}">
                Median Score: ${fmtNum(sec.medianScore, 1)}
              </span>
            </div>
            <div class="sector-stats">
              <span>🏢 ${sec.companiesCount} companies</span>
              <span>💰 ₹${fmtNum(sec.totalMarketCapCr)} Cr Mcap</span>
              <span class="${sec.netSmartMoneyChange >= 0 ? 'chip chip-green' : 'chip chip-red'}">
                Smart Money: ${sec.netSmartMoneyChange >= 0 ? '+' : ''}${fmtNum(sec.netSmartMoneyChange, 2)}%
              </span>
            </div>
            <div style="font-size:11px; font-weight:600; color:#64748b; margin-bottom:4px; text-transform:uppercase;">Top Accumulating Stocks:</div>
            <div class="sector-top-list">
              ${(sec.topGainers || [])
                .map(
                  (g) => `
                <div class="sector-top-item">
                  <a class="stock-link" href="https://www.stockscans.in/company/${esc(g.companyId)}" target="_blank" rel="noopener">${esc(g.companyName)}</a>
                  <span class="chip chip-green">Score ${fmtNum(g.score, 1)} (FII ${fmtPct(g.changeFiiQoQ)}, DII ${fmtPct(g.changeDiiQoQ)})</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>

    <!-- View C: Industry Flow Trends -->
    <div id="sh-view-industries" style="display:none;">
      <div class="table-wrapper">
        <table class="data-table" id="industries-table">
          <thead>
            <tr>
              <th class="center sortable" style="width:44px;" onclick="sortIndustry('rank')">#</th>
              <th class="sortable" onclick="sortIndustry('industry')">Industry</th>
              <th class="sortable" onclick="sortIndustry('sector')">Parent Sector</th>
              <th class="num sortable" onclick="sortIndustry('stocks')">Stocks</th>
              <th class="num sortable" onclick="sortIndustry('medianScore')">Median Score</th>
              <th class="num sortable" onclick="sortIndustry('totalMcap')">Total Mcap (₹ Cr)</th>
              <th class="num sortable" onclick="sortIndustry('netSmart')">Smart Money Δ (QoQ)</th>
              <th class="sortable" onclick="sortIndustry('topStock')">Top Industry Pick</th>
            </tr>
          </thead>
          <tbody id="industries-tbody">
            <!-- Populated via client JS -->
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- TAB 2: MONTHLY & QUARTERLY BUSINESS UPDATES -->
  <div id="tab-monthly" class="tab-content">
    <div class="kpi-grid">
      <div class="kpi-card blue">
        <div class="kpi-title">Companies Monitored</div>
        <div class="kpi-val">${esc(moSummary.companies || enrichedMonthly.length)}</div>
        <div class="kpi-sub">Monthly &amp; Quarterly Filers</div>
      </div>
      <div class="kpi-card green">
        <div class="kpi-title">Latest Period Reported</div>
        <div class="kpi-val">${esc(moSummary.latestPeriod || 'Latest')}</div>
        <div class="kpi-sub">Business &amp; Sales Filings</div>
      </div>
      <div class="kpi-card amber">
        <div class="kpi-title">12-Month History Coverage</div>
        <div class="kpi-val">${esc(moSummary.companiesWith12m || 0)}</div>
        <div class="kpi-sub">Full Annual Base Available</div>
      </div>
    </div>

    <div class="control-bar">
      <input type="search" id="mo-search" class="search-input" placeholder="Search sales filings by ticker or company name..." oninput="filterMonthlyTable()">
      <select id="mo-filter-sector" class="select-input" onchange="filterMonthlyTable()">
        <option value="">All Sectors (${monthlySectors.length})</option>
        ${monthlySectors.map((sec) => `<option value="${esc(sec)}">${esc(sec)}</option>`).join('')}
      </select>
      <select id="mo-filter-type" class="select-input" onchange="filterMonthlyTable()">
        <option value="">All Filer Types</option>
        <option value="monthly">Monthly Filers Only</option>
        <option value="quarterly">Quarterly Filers Only</option>
      </select>
    </div>

    <div class="table-wrapper">
      <table class="data-table" id="monthly-table">
        <thead>
          <tr>
            <th class="center sortable" style="width:44px;" onclick="sortMonthly('rank')">#</th>
            <th class="sortable" onclick="sortMonthly('company')">Company</th>
            <th class="sortable" onclick="sortMonthly('sector')">Sector</th>
            <th class="center sortable" onclick="sortMonthly('cadence')">Cadence</th>
            <th class="sortable" onclick="sortMonthly('metric')">Metric &amp; Unit</th>
            <th class="center sortable" onclick="sortMonthly('period')">Period</th>
            <th class="num sortable" onclick="sortMonthly('current')">Reported Level</th>
            <th class="num sortable" onclick="sortMonthly('prior')">Prior Year</th>
            <th class="num sortable" onclick="sortMonthly('yoy')">YoY Growth</th>
            <th class="num sortable" onclick="sortMonthly('qoq')">QoQ Growth</th>
            <th class="center sortable" style="width:70px;" onclick="sortMonthly('filing')">Filing</th>
          </tr>
        </thead>
        <tbody id="monthly-tbody">
          <!-- Populated via client JS -->
        </tbody>
      </table>
    </div>
  </div>

  <!-- Footer -->
  <footer class="main-footer">
    <div>
      <strong>Institutional Flow Trends &amp; Business Updates</strong> · Monitored via Stockscans &amp; Exchange XBRL filings.
    </div>
    <div>
      Scoring Formula: 80% Relative Change (Promoter 5x, FII 3x, DII 2x, Retail -1x) + 20% Absolute Holdings + Multi-Quarter Retail Exit Streak Bonus (Ranked by Median Score)
    </div>
  </footer>
</div>

<script>
window.__SH_DTO__ = ${JSON.stringify(sh).replace(/</g, '\\u003c')};
window.__MO_DTO__ = ${JSON.stringify(mo).replace(/</g, '\\u003c')};
window.__DTO__ = window.__MO_DTO__;

// Helper to update active sort column header classes
function updateSortHeaders(tableId, activeCol, isAsc) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const ths = table.querySelectorAll('thead th');
  ths.forEach((th) => {
    const onclickAttr = th.getAttribute('onclick') || '';
    if (onclickAttr.includes("'" + activeCol + "'")) {
      th.classList.remove('sorted-asc', 'sorted-desc');
      th.classList.add(isAsc ? 'sorted-asc' : 'sorted-desc');
    } else if (onclickAttr.includes('sort')) {
      th.classList.remove('sorted-asc', 'sorted-desc');
    }
  });
}

// 1. STOCKS STATE & SORTING
let allStocks = window.__SH_DTO__.topStocks || [];
let filteredStocks = [...allStocks];
let sortCol = 'score';
let sortAsc = false;

function sortStocks(col) {
  if (sortCol === col) {
    sortAsc = !sortAsc;
  } else {
    sortCol = col;
    sortAsc = (col === 'symbol' || col === 'sector');
  }

  filteredStocks.sort((a, b) => {
    let va = a[col];
    let vb = b[col];

    if (col === 'rank') { va = a.score; vb = b.score; }
    else if (col === 'symbol') { va = a.companyName || a.symbol; vb = b.companyName || b.symbol; }
    else if (col === 'mcap') { va = a.marketCapCr; vb = b.marketCapCr; }
    else if (col === 'sector') { va = (a.sector || '') + ' ' + (a.industry || ''); vb = (b.sector || '') + ' ' + (b.industry || ''); }
    else if (col === 'score') { va = a.score; vb = b.score; }
    else if (col === 'netSmart') { va = a.netSmartMoneyChange; vb = b.netSmartMoneyChange; }
    else if (col === 'promoterChg') { va = a.changePromoterQoQ; vb = b.changePromoterQoQ; }
    else if (col === 'fiiChg') { va = a.changeFiiQoQ; vb = b.changeFiiQoQ; }
    else if (col === 'diiChg') { va = a.changeDiiQoQ; vb = b.changeDiiQoQ; }
    else if (col === 'retailChg') { va = a.changeRetailQoQ; vb = b.changeRetailQoQ; }
    else if (col === 'retailStreak') { va = a.consecutiveRetailDrops; vb = b.consecutiveRetailDrops; }
    else if (col === 'ownership') {
      va = (a.promoterHolding || 0) + (a.fiiHolding || 0) + (a.diiHolding || 0);
      vb = (b.promoterHolding || 0) + (b.fiiHolding || 0) + (b.diiHolding || 0);
    }
    else if (col === 'ret1w') { va = a.returns1W; vb = b.returns1W; }

    if (typeof va === 'string') {
      return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return sortAsc ? (Number(va) || 0) - (Number(vb) || 0) : (Number(vb) || 0) - (Number(va) || 0);
  });

  updateSortHeaders('stocks-table', sortCol, sortAsc);
  renderStocksTable();
}

function renderStocksTable() {
  const tbody = document.getElementById('stocks-tbody');
  if (!tbody) return;

  tbody.innerHTML = filteredStocks.map((s, idx) => {
    const prom = s.promoterHolding || 0;
    const fii = s.fiiHolding || 0;
    const dii = s.diiHolding || 0;
    const ret = s.retailHolding || 0;

    const promChg = s.changePromoterQoQ || 0;
    const fiiChg = s.changeFiiQoQ || 0;
    const diiChg = s.changeDiiQoQ || 0;
    const retChg = s.changeRetailQoQ || 0;

    const scoreClass = s.score >= 50 ? 'score-high' : s.score >= 10 ? 'score-med' : 'score-low';

    return \`<tr>
      <td class="center mono" style="color:#64748b;">\${idx + 1}</td>
      <td>
        <a class="stock-link" href="https://www.stockscans.in/company/\${encodeURIComponent(s.companyId)}" target="_blank" rel="noopener">\${s.companyName}</a>
        <div style="font-size:10.5px; color:#64748b;">
          \${s.symbol} · <span class="chip chip-gray" style="font-size:9.5px; padding:1px 4px;">\${s.mcapCategory || ''}</span>
          \${s.consecutiveRetailDrops >= 2 ? \`<span class="chip chip-green" style="font-size:9.5px; padding:1px 5px; margin-left:4px;" title="\${s.consecutiveRetailDrops} consecutive quarters of retail decline (+\${s.retailStreakBonus || 0} pts streak bonus)">🔻 \${s.consecutiveRetailDrops}Q Retail Exit</span>\` : ''}
        </div>
      </td>
      <td class="num mono">₹\${Number(s.marketCapCr || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
      <td>
        <div style="font-weight:500;">\${s.sector || '—'}</div>
        <div style="font-size:10.5px; color:#64748b;">\${s.industry || ''}</div>
      </td>
      <td class="num"><span class="score-badge \${scoreClass}">\${Number(s.score || 0).toFixed(1)}</span></td>
      <td class="num mono">
        <span class="chip \${s.netSmartMoneyChange >= 0 ? 'chip-green' : 'chip-red'}">
          \${s.netSmartMoneyChange >= 0 ? '+' : ''}\${Number(s.netSmartMoneyChange || 0).toFixed(2)}%
        </span>
        \${s.consecutiveRetailDrops >= 2 ? \`<div style="font-size:9.5px; color:#15803d; font-weight:700; margin-top:2px;">+\${s.consecutiveRetailDrops}Q streak</div>\` : ''}
      </td>
      <td class="num mono" style="color:\${promChg > 0 ? '#15803d' : promChg < 0 ? '#b91c1c' : '#64748b'}; font-weight:600;">
        \${promChg > 0 ? '+' : ''}\${promChg.toFixed(2)}%
      </td>
      <td class="num mono" style="color:\${fiiChg > 0 ? '#15803d' : fiiChg < 0 ? '#b91c1c' : '#64748b'}; font-weight:600;">
        \${fiiChg > 0 ? '+' : ''}\${fiiChg.toFixed(2)}%
      </td>
      <td class="num mono" style="color:\${diiChg > 0 ? '#15803d' : diiChg < 0 ? '#b91c1c' : '#64748b'}; font-weight:600;">
        \${diiChg > 0 ? '+' : ''}\${diiChg.toFixed(2)}%
      </td>
      <td>
        <div class="ownership-bar" title="Promoter: \${prom}% | FII: \${fii}% | DII: \${dii}% | Retail: \${ret}%">
          <div class="bar-promoter" style="width:\${prom}%;"></div>
          <div class="bar-fii" style="width:\${fii}%;"></div>
          <div class="bar-dii" style="width:\${dii}%;"></div>
          <div class="bar-retail" style="width:\${ret}%;"></div>
        </div>
        <div style="font-size:9.5px; color:#64748b; margin-top:2px;">P:\${prom.toFixed(0)}% F:\${fii.toFixed(0)}% D:\${dii.toFixed(0)}% R:\${ret.toFixed(0)}%</div>
      </td>
      <td class="num mono" style="color:\${s.returns1W >= 0 ? '#15803d' : '#b91c1c'}; font-weight:600;">
        \${s.returns1W >= 0 ? '+' : ''}\${Number(s.returns1W || 0).toFixed(1)}%
      </td>
    </tr>\`;
  }).join('');
}

function filterStocksTable() {
  const query = (document.getElementById('sh-search').value || '').toLowerCase().trim();
  const sector = document.getElementById('sh-filter-sector').value;
  const mcap = document.getElementById('sh-filter-mcap').value;

  filteredStocks = allStocks.filter(s => {
    if (query && !s.companyName.toLowerCase().includes(query) && !s.symbol.toLowerCase().includes(query)) {
      return false;
    }
    if (sector && s.sector !== sector) return false;
    if (mcap && s.mcapCategory !== mcap) return false;
    return true;
  });

  renderStocksTable();
}

// 2. SECTOR TRENDS STATE & SORTING
let allSectors = (window.__SH_DTO__ && window.__SH_DTO__.sectorTrends) ? [...window.__SH_DTO__.sectorTrends] : [];
let secSortCol = 'medianScore';
let secSortAsc = false;

function sortSector(col) {
  if (secSortCol === col) {
    secSortAsc = !secSortAsc;
  } else {
    secSortCol = col;
    secSortAsc = (col === 'sector' || col === 'topStock');
  }

  allSectors.sort((a, b) => {
    let va = a[col];
    let vb = b[col];

    if (col === 'rank') { va = a.medianScore; vb = b.medianScore; }
    else if (col === 'sector') { va = a.sector; vb = b.sector; }
    else if (col === 'companies') { va = a.companiesCount; vb = b.companiesCount; }
    else if (col === 'medianScore') { va = a.medianScore; vb = b.medianScore; }
    else if (col === 'totalMcap') { va = a.totalMarketCapCr; vb = b.totalMarketCapCr; }
    else if (col === 'netSmart') { va = a.netSmartMoneyChange; vb = b.netSmartMoneyChange; }
    else if (col === 'promoterChg') { va = a.netPromoterChange; vb = b.netPromoterChange; }
    else if (col === 'fiiChg') { va = a.netFiiChange; vb = b.netFiiChange; }
    else if (col === 'diiChg') { va = a.netDiiChange; vb = b.netDiiChange; }
    else if (col === 'retailChg') { va = a.netRetailChange; vb = b.netRetailChange; }
    else if (col === 'topStock') {
      va = (a.topGainers && a.topGainers[0] && a.topGainers[0].companyName) || '';
      vb = (b.topGainers && b.topGainers[0] && b.topGainers[0].companyName) || '';
    }

    if (typeof va === 'string') {
      return secSortAsc ? (va || '').localeCompare(vb || '') : (vb || '').localeCompare(va || '');
    }
    return secSortAsc ? (Number(va) || 0) - (Number(vb) || 0) : (Number(vb) || 0) - (Number(va) || 0);
  });

  updateSortHeaders('sectors-table', secSortCol, secSortAsc);
  renderSectorsTable();
}

function renderSectorsTable() {
  const tbody = document.getElementById('sectors-tbody');
  if (!tbody) return;

  tbody.innerHTML = allSectors.map((sec, idx) => \`
    <tr>
      <td class="center mono" style="color:#64748b;">\${idx + 1}</td>
      <td><strong>\${sec.sector}</strong></td>
      <td class="num mono">\${sec.companiesCount}</td>
      <td class="num">
        <span class="score-badge \${sec.medianScore >= 25 ? 'score-high' : sec.medianScore < 0 ? 'score-low' : 'score-med'}">
          \${Number(sec.medianScore || 0).toFixed(1)}
        </span>
      </td>
      <td class="num mono">₹\${Number(sec.totalMarketCapCr || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
      <td class="num mono">
        <span class="chip \${sec.netSmartMoneyChange >= 0 ? 'chip-green' : 'chip-red'}">
          \${sec.netSmartMoneyChange >= 0 ? '+' : ''}\${Number(sec.netSmartMoneyChange || 0).toFixed(2)}%
        </span>
      </td>
      <td class="num mono" style="color:\${sec.netPromoterChange >= 0 ? '#15803d' : '#b91c1c'};">\${sec.netPromoterChange >= 0 ? '+' : ''}\${Number(sec.netPromoterChange || 0).toFixed(2)}%</td>
      <td class="num mono" style="color:\${sec.netFiiChange >= 0 ? '#15803d' : '#b91c1c'};">\${sec.netFiiChange >= 0 ? '+' : ''}\${Number(sec.netFiiChange || 0).toFixed(2)}%</td>
      <td class="num mono" style="color:\${sec.netDiiChange >= 0 ? '#15803d' : '#b91c1c'};">\${sec.netDiiChange >= 0 ? '+' : ''}\${Number(sec.netDiiChange || 0).toFixed(2)}%</td>
      <td>
        \${sec.topGainers && sec.topGainers[0] ? \`<a class="stock-link" href="https://www.stockscans.in/company/\${encodeURIComponent(sec.topGainers[0].companyId)}" target="_blank" rel="noopener">\${sec.topGainers[0].companyName}</a>\` : '—'}
      </td>
    </tr>
  \`).join('');
}

// 3. INDUSTRY TRENDS STATE & SORTING
let allIndustries = (window.__SH_DTO__ && window.__SH_DTO__.industryTrends) ? [...window.__SH_DTO__.industryTrends] : [];
let indSortCol = 'medianScore';
let indSortAsc = false;

function sortIndustry(col) {
  if (indSortCol === col) {
    indSortAsc = !indSortAsc;
  } else {
    indSortCol = col;
    indSortAsc = (col === 'industry' || col === 'sector' || col === 'topStock');
  }

  allIndustries.sort((a, b) => {
    let va = a[col];
    let vb = b[col];

    if (col === 'rank') { va = a.medianScore; vb = b.medianScore; }
    else if (col === 'industry') { va = a.industry; vb = b.industry; }
    else if (col === 'sector') { va = a.sector; vb = b.sector; }
    else if (col === 'stocks') { va = a.companiesCount; vb = b.companiesCount; }
    else if (col === 'medianScore') { va = a.medianScore; vb = b.medianScore; }
    else if (col === 'totalMcap') { va = a.totalMarketCapCr; vb = b.totalMarketCapCr; }
    else if (col === 'netSmart') { va = a.netSmartMoneyChange; vb = b.netSmartMoneyChange; }
    else if (col === 'topStock') {
      va = (a.topGainers && a.topGainers[0] && a.topGainers[0].companyName) || '';
      vb = (b.topGainers && b.topGainers[0] && b.topGainers[0].companyName) || '';
    }

    if (typeof va === 'string') {
      return indSortAsc ? (va || '').localeCompare(vb || '') : (vb || '').localeCompare(va || '');
    }
    return indSortAsc ? (Number(va) || 0) - (Number(vb) || 0) : (Number(vb) || 0) - (Number(va) || 0);
  });

  updateSortHeaders('industries-table', indSortCol, indSortAsc);
  renderIndustriesTable();
}

function renderIndustriesTable() {
  const tbody = document.getElementById('industries-tbody');
  if (!tbody) return;

  tbody.innerHTML = allIndustries.map((ind, idx) => \`
    <tr>
      <td class="center mono" style="color:#64748b;">\${idx + 1}</td>
      <td><strong>\${ind.industry}</strong></td>
      <td><div style="font-size:11px; color:#64748b;">\${ind.sector}</div></td>
      <td class="num mono">\${ind.companiesCount}</td>
      <td class="num">
        <span class="score-badge \${ind.medianScore >= 25 ? 'score-high' : ind.medianScore < 0 ? 'score-low' : 'score-med'}">
          \${Number(ind.medianScore || 0).toFixed(1)}
        </span>
      </td>
      <td class="num mono">₹\${Number(ind.totalMarketCapCr || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
      <td class="num mono">
        <span class="chip \${ind.netSmartMoneyChange >= 0 ? 'chip-green' : 'chip-red'}">
          \${ind.netSmartMoneyChange >= 0 ? '+' : ''}\${Number(ind.netSmartMoneyChange || 0).toFixed(2)}%
        </span>
      </td>
      <td>
        \${ind.topGainers && ind.topGainers[0] ? \`<a class="stock-link" href="https://www.stockscans.in/company/\${encodeURIComponent(ind.topGainers[0].companyId)}" target="_blank" rel="noopener">\${ind.topGainers[0].companyName}</a>\` : '—'}
      </td>
    </tr>
  \`).join('');
}

// 4. MONTHLY & QUARTERLY UPDATES STATE & SORTING
let allMonthly = (window.__MO_DTO__ && window.__MO_DTO__.companies) ? [...window.__MO_DTO__.companies] : [];
let filteredMonthly = [...allMonthly];
let moSortCol = 'current';
let moSortAsc = false;

function sortMonthly(col) {
  if (moSortCol === col) {
    moSortAsc = !moSortAsc;
  } else {
    moSortCol = col;
    moSortAsc = (col === 'company' || col === 'sector' || col === 'metric' || col === 'period');
  }

  filteredMonthly.sort((a, b) => {
    let va = a[col];
    let vb = b[col];

    if (col === 'rank') { va = a.currentValue; vb = b.currentValue; }
    else if (col === 'company') { va = a.companyName || a.companyId; vb = b.companyName || b.companyId; }
    else if (col === 'sector') { va = a.sector; vb = b.sector; }
    else if (col === 'cadence') { va = a.isMonthly ? 1 : 0; vb = b.isMonthly ? 1 : 0; }
    else if (col === 'metric') { va = (a.metricName || '') + ' ' + (a.unit || ''); vb = (b.metricName || '') + ' ' + (b.unit || ''); }
    else if (col === 'period') { va = a.latestPeriod; vb = b.latestPeriod; }
    else if (col === 'current') { va = a.currentValue; vb = b.currentValue; }
    else if (col === 'prior') { va = a.priorYearValue; vb = b.priorYearValue; }
    else if (col === 'yoy') { va = a.yoyPct; vb = b.yoyPct; }
    else if (col === 'qoq') { va = a.qoqPct; vb = b.qoqPct; }
    else if (col === 'filing') { va = a.docUrl ? 1 : 0; vb = b.docUrl ? 1 : 0; }

    if (typeof va === 'string') {
      return moSortAsc ? (va || '').localeCompare(vb || '') : (vb || '').localeCompare(va || '');
    }
    return moSortAsc ? (Number(va) || 0) - (Number(vb) || 0) : (Number(vb) || 0) - (Number(va) || 0);
  });

  updateSortHeaders('monthly-table', moSortCol, moSortAsc);
  renderMonthlyTable();
}

function renderMonthlyTable() {
  const tbody = document.getElementById('monthly-tbody');
  if (!tbody) return;

  if (filteredMonthly.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" class="center" style="padding:24px; color:#64748b;">No matching monthly or quarterly business updates found.</td></tr>';
    return;
  }

  tbody.innerHTML = filteredMonthly.map((c, idx) => {
    const yoy = c.yoyPct;
    const qoq = c.qoqPct;

    return \`<tr>
      <td class="center mono" style="color:#64748b;">\${idx + 1}</td>
      <td>
        <a class="stock-link" href="https://www.stockscans.in/company/\${encodeURIComponent(c.companyId)}" target="_blank" rel="noopener">\${c.companyName}</a>
        <div style="font-size:10.5px; color:#64748b;">\${c.symbol || c.companyId.replace(/^(NSE|BSE):/i, '')}</div>
      </td>
      <td>
        <div style="font-weight:500;">\${c.sector || 'Other'}</div>
        <div style="font-size:10.5px; color:#64748b;">\${c.industry || ''}</div>
      </td>
      <td class="center"><span class="chip \${c.isMonthly ? 'chip-blue' : 'chip-amber'}">\${c.isMonthly ? 'Monthly' : 'Quarterly'}</span></td>
      <td>
        <div style="font-weight:500;">\${c.metricName || 'Sales'}</div>
        <div style="font-size:10.5px; color:#64748b;">\${c.unit || 'units'}</div>
      </td>
      <td class="center mono" style="font-weight:600;">\${c.latestPeriod || '—'}</td>
      <td class="num mono" style="font-weight:700;">\${c.currentValue != null ? Number(c.currentValue).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—'}</td>
      <td class="num mono text-muted" style="color:#64748b;">\${c.priorYearValue != null ? Number(c.priorYearValue).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—'}</td>
      <td class="num mono">
        \${yoy != null ? \`<span class="chip \${yoy >= 0 ? 'chip-green' : 'chip-red'}">\${yoy >= 0 ? '+' : ''}\${yoy.toFixed(1)}%</span>\` : '<span style="color:#94a3b8;">—</span>'}
      </td>
      <td class="num mono">
        \${qoq != null ? \`<span class="chip \${qoq >= 0 ? 'chip-green' : 'chip-red'}">\${qoq >= 0 ? '+' : ''}\${qoq.toFixed(1)}%</span>\` : '<span style="color:#94a3b8;">—</span>'}
      </td>
      <td class="center">
        \${c.docUrl ? \`<a class="stock-link chip chip-gray" href="\${c.docUrl}" target="_blank" rel="noopener">Filing ↗</a>\` : '—'}
      </td>
    </tr>\`;
  }).join('');
}

function filterMonthlyTable() {
  const query = (document.getElementById('mo-search').value || '').toLowerCase().trim();
  const sector = document.getElementById('mo-filter-sector').value;
  const type = document.getElementById('mo-filter-type').value;

  filteredMonthly = allMonthly.filter(c => {
    const name = (c.companyName || '').toLowerCase();
    const id = (c.companyId || '').toLowerCase();
    const sym = (c.symbol || '').toLowerCase();
    if (query && !name.includes(query) && !id.includes(query) && !sym.includes(query)) return false;
    if (sector && c.sector !== sector) return false;
    if (type === 'monthly' && !c.isMonthly) return false;
    if (type === 'quarterly' && c.isMonthly) return false;
    return true;
  });

  renderMonthlyTable();
}

function switchMainTab(tab) {
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

  if (tab === 'shareholding') {
    document.querySelector('.nav-tabs button:nth-child(1)').classList.add('active');
    document.getElementById('tab-shareholding').classList.add('active');
  } else {
    document.querySelector('.nav-tabs button:nth-child(2)').classList.add('active');
    document.getElementById('tab-monthly').classList.add('active');
    renderMonthlyTable();
    updateSortHeaders('monthly-table', moSortCol, moSortAsc);
  }
}

function switchShSubView(view) {
  document.querySelectorAll('.sub-nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('sh-view-stocks').style.display = 'none';
  document.getElementById('sh-view-sectors').style.display = 'none';
  document.getElementById('sh-view-industries').style.display = 'none';

  if (view === 'stocks') {
    event.target.classList.add('active');
    document.getElementById('sh-view-stocks').style.display = 'block';
  } else if (view === 'sectors') {
    event.target.classList.add('active');
    document.getElementById('sh-view-sectors').style.display = 'block';
    renderSectorsTable();
    updateSortHeaders('sectors-table', secSortCol, secSortAsc);
  } else if (view === 'industries') {
    event.target.classList.add('active');
    document.getElementById('sh-view-industries').style.display = 'block';
    renderIndustriesTable();
    updateSortHeaders('industries-table', indSortCol, indSortAsc);
  }
}

// Initial render
document.addEventListener('DOMContentLoaded', () => {
  renderStocksTable();
  updateSortHeaders('stocks-table', sortCol, sortAsc);
  renderSectorsTable();
  updateSortHeaders('sectors-table', secSortCol, secSortAsc);
  renderIndustriesTable();
  updateSortHeaders('industries-table', indSortCol, indSortAsc);
});
</script>
</body>
</html>`;
}

function renderUnifiedDashboardToFile({ shareholdingDto, monthlyDto, outPath }) {
  const html = renderUnifiedDashboard({ shareholdingDto, monthlyDto });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf8');
  return { path: outPath, bytes: Buffer.byteLength(html) };
}

module.exports = {
  renderUnifiedDashboard,
  renderUnifiedDashboardToFile,
};
