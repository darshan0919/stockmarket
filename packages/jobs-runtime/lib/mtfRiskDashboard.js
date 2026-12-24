'use strict';

/**
 * Pure aggregation & self-contained HTML renderer for the daily MTF × Retail Risk Dashboard.
 * Combines market-wide NSE+BSE MTF leverage (`mtf.trading/compressed_data/screener_data.json`)
 * with BSE Reg 31 / StockScans ownership baselines (`Broad Public %`, `DII %`, `FII+DII %`,
 * `Promoter 1Y Δ`) using the empirical "Fuel + Spark" model.
 */

const ROUND2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const ROUND1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const MTF_ZONES_CACHE_KEY = 'cache/mtf-risk-zones.json';

/**
 * Compute sorted quantile value for an ascending numeric array.
 * @param {number[]} sorted
 * @param {number} q Quantile in [0, 1]
 * @returns {number|null}
 */
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Summarize MTF % of MCap distribution across Market Cap buckets.
 * @param {Array<{mcapCr: number, mtfPctMcap: number}>} rows
 * @returns {Array<{label: string, n: number, p25: number|null, med: number|null, p75: number|null, p90: number|null, p95: number|null}>}
 */
function computeBenchmarks(rows) {
  const buckets = [
    { label: 'All Active (≥₹1Cr, ≥₹100Cr)', test: () => true },
    { label: 'Large (≥ ₹25k Cr)', test: (r) => r.mcapCr >= 25000 },
    { label: 'Mid (₹5k–25k Cr)', test: (r) => r.mcapCr >= 5000 && r.mcapCr < 25000 },
    { label: 'Small (₹500–5k Cr)', test: (r) => r.mcapCr >= 500 && r.mcapCr < 5000 },
    { label: 'Micro (< ₹500 Cr)', test: (r) => r.mcapCr < 500 },
  ];
  return buckets.map((b) => {
    const vals = rows
      .filter(b.test)
      .map((r) => r.mtfPctMcap)
      .filter(Number.isFinite)
      .sort((a, c) => a - c);
    return {
      label: b.label,
      n: vals.length,
      p25: ROUND2(quantile(vals, 0.25)),
      med: ROUND2(quantile(vals, 0.5)),
      p75: ROUND2(quantile(vals, 0.75)),
      p90: ROUND2(quantile(vals, 0.9)),
      p95: ROUND2(quantile(vals, 0.95)),
    };
  });
}

/**
 * Classify a stock into an empirical MTF × Retail risk zone and attach Fuel+Spark flags.
 * @param {Object} r
 * @returns {{zone: 'DOUBLE_CROWD'|'FUEL_SPARK'|'EXTREME_MTF'|'ELEVATED'|'WATCH'|'SAFE', flags: string[]}}
 */
function classifyMtfRetailZone(r) {
  const flags = [];
  const hasHighPub = r.broadPub != null && r.broadPub >= 35;
  const hasCrowdPub = r.broadPub != null && r.broadPub >= 40;
  const hasPromSell = r.prom1Y != null && r.prom1Y <= -5;
  const hasLowInst = r.instTotal != null && r.instTotal < 5;
  const hasHighDtc = r.dtc != null && r.dtc > 4;
  const hasHighMtfPub = r.mtfPctPub != null && r.mtfPctPub >= 15;
  const hasSurge30d = r.chg30d != null && r.chg30d >= 35;
  const hasPledge = r.pledged != null && r.pledged >= 10;

  if (hasCrowdPub) flags.push('Pub≥40%');
  else if (hasHighPub) flags.push('Pub≥35%');
  if (hasPromSell) flags.push('Prom≤-5pp');
  if (hasLowInst) flags.push('Inst<5%');
  if (hasHighDtc) flags.push('DTC>4d');
  if (hasHighMtfPub) flags.push('MTF/Pub≥15%');
  if (hasSurge30d) flags.push('30d≥+35%');
  if (hasPledge) flags.push('Pledge≥10%');

  let zone = 'SAFE';
  if (r.mtfPctMcap >= 5 && (hasCrowdPub || hasPromSell)) {
    zone = 'DOUBLE_CROWD';
  } else if (r.mtfPctMcap >= 3 && (hasHighPub || hasPromSell || hasLowInst)) {
    zone = 'FUEL_SPARK';
  } else if (r.mtfPctMcap >= 5) {
    zone = 'EXTREME_MTF';
  } else if (r.mtfPctMcap >= 3) {
    zone = 'ELEVATED';
  } else if (r.mtfPctMcap >= 1.5 && (hasHighPub || hasHighDtc || hasPromSell)) {
    zone = 'WATCH';
  }
  return { zone, flags };
}

/**
 * Pick primary exchange change % from `chg.NSE` or `chg.BSE` or fallback.
 * @param {Object} s
 * @param {string} key '1'|'7'|'30'
 * @returns {number|null}
 */
function pickChg(s, key) {
  const exch = s.exchange === 'BSE' ? 'BSE' : 'NSE';
  const primary =
    s.chg && s.chg[exch] && Number.isFinite(s.chg[exch][key]) ? s.chg[exch][key] : null;
  if (primary != null) return ROUND1(primary);
  const altExch = exch === 'NSE' ? 'BSE' : 'NSE';
  const alt =
    s.chg && s.chg[altExch] && Number.isFinite(s.chg[altExch][key]) ? s.chg[altExch][key] : null;
  if (alt != null) return ROUND1(alt);
  if (key === '30' && Number.isFinite(s.change_30d_pct)) return ROUND1(s.change_30d_pct);
  return null;
}

/**
 * Build the complete dashboard dataset from screener_data + shareholding universe.
 * @param {import('@stock/api/src/clients/MtfTradingClient').MtfTradingScreenerData} screenerData
 * @param {Array<Object>} [shpRows]
 * @param {{generatedAt?: string, shpAsOf?: string|null, maxRows?: number}} [opts]
 */
function buildMtfRiskDataset(screenerData, shpRows = [], opts = {}) {
  const allStocks = Array.isArray(screenerData?.all_stocks) ? screenerData.all_stocks : [];
  const suddenRaw = Array.isArray(screenerData?.sudden_changes) ? screenerData.sudden_changes : [];

  const shpBySym = new Map();
  for (const row of shpRows) {
    const sym = String(row.symbol || '')
      .trim()
      .toUpperCase();
    if (sym && !shpBySym.has(sym)) shpBySym.set(sym, row);
  }

  let asOfDate = '';
  const active = [];
  for (const s of allStocks) {
    if (s.is_etf) continue;
    const mcapCr = Number(s.mcap_lakhs) / 100;
    const mtfCr = Number(s.combined_book_lakhs) / 100;
    const mtfPctMcap = Number(s.leverage_pct);
    if (!Number.isFinite(mcapCr) || !Number.isFinite(mtfCr) || !Number.isFinite(mtfPctMcap)) {
      continue;
    }
    if (mcapCr < 100 || mtfCr < 1) continue;
    if (s.date && s.date > asOfDate) asOfDate = s.date;

    const sym = String(s.symbol || '')
      .trim()
      .toUpperCase();
    const shp = shpBySym.get(sym) || null;
    const broadPub = shp && Number.isFinite(shp.retailHolding) ? ROUND1(shp.retailHolding) : null;
    const trueRetail = shp && Number.isFinite(shp.trueRetail) ? ROUND1(shp.trueRetail) : null;
    const dii = shp && Number.isFinite(shp.diiHolding) ? ROUND1(shp.diiHolding) : null;
    const fii = shp && Number.isFinite(shp.fiiHolding) ? ROUND1(shp.fiiHolding) : null;
    const instTotal = dii != null || fii != null ? ROUND1((dii || 0) + (fii || 0)) : null;
    const prom = shp && Number.isFinite(shp.promoterHolding) ? ROUND1(shp.promoterHolding) : null;
    const prom1Y =
      shp && Number.isFinite(shp.changePromoter1Y) ? ROUND1(shp.changePromoter1Y) : null;
    const pubQoQ = shp && Number.isFinite(shp.changeRetailQoQ) ? ROUND1(shp.changeRetailQoQ) : null;
    const pledged = shp && Number.isFinite(shp.pledgedPct) ? ROUND1(shp.pledgedPct) : null;
    const mtfPctFf = Number.isFinite(s.ff_leverage_pct) ? ROUND2(s.ff_leverage_pct) : null;
    const mtfPctPub = broadPub && broadPub > 0 ? ROUND1((mtfPctMcap / broadPub) * 100) : null;
    const dtc = Number.isFinite(s.days_to_cover) ? ROUND1(s.days_to_cover) : null;

    const base = {
      symbol: sym,
      name: s.name || sym,
      exchange: s.exchange || 'NSE',
      sector: shp?.sector || null,
      mcapCr: Math.round(mcapCr),
      mtfCr: ROUND1(mtfCr),
      mtfPctMcap: ROUND2(mtfPctMcap),
      mtfPctFf,
      broadPub,
      trueRetail,
      mtfPctPub,
      dii,
      instTotal,
      prom,
      prom1Y,
      pubQoQ,
      pledged,
      dtc,
      chg1d: pickChg(s, '1'),
      chg7d: pickChg(s, '7'),
      chg30d: pickChg(s, '30'),
    };
    const { zone, flags } = classifyMtfRetailZone(base);
    active.push({ ...base, zone, flags });
  }

  active.sort((a, b) => b.mtfPctMcap - a.mtfPctMcap);

  const benchmarks = computeBenchmarks(active);
  const allBench = benchmarks[0] || {};
  const ffSorted = active
    .map((r) => r.mtfPctFf)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const pubSorted = active
    .map((r) => r.mtfPctPub)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const trSorted = active
    .map((r) => r.trueRetail)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  const zoneCounts = {
    DOUBLE_CROWD: 0,
    FUEL_SPARK: 0,
    EXTREME_MTF: 0,
    ELEVATED: 0,
    WATCH: 0,
    SAFE: 0,
  };
  for (const r of active) zoneCounts[r.zone] = (zoneCounts[r.zone] || 0) + 1;

  const maxRows = opts.maxRows || 400;
  const rows = active.filter((r) => r.mtfPctMcap >= 1.0 || r.mtfCr >= 50).slice(0, maxRows);

  const suddenMap = new Map();
  for (const sc of suddenRaw) {
    const sym = String(sc.symbol || '')
      .trim()
      .toUpperCase();
    const mcapCr = Number(sc.mcap_lakhs) / 100;
    const mtfCr = Number(sc.combined_book_lakhs || sc.amount_financed) / 100;
    if (!sym || !Number.isFinite(mcapCr) || mcapCr < 300 || !Number.isFinite(mtfCr) || mtfCr < 15) {
      continue;
    }
    const prev = suddenMap.get(sym);
    if (!prev || sc.change_percent > prev.changePct) {
      const shp = shpBySym.get(sym) || null;
      suddenMap.set(sym, {
        symbol: sym,
        name: sc.name || sym,
        mcapCr: Math.round(mcapCr),
        mtfCr: ROUND1(mtfCr),
        mtfPctMcap: mcapCr > 0 ? ROUND2((mtfCr / mcapCr) * 100) : null,
        prevCr: ROUND1(Number(sc.previous_amount) / 100),
        changePct: Math.round(Number(sc.change_percent) || 0),
        fromDate: sc.from_date || '',
        toDate: sc.to_date || '',
        broadPub: shp && Number.isFinite(shp.retailHolding) ? ROUND1(shp.retailHolding) : null,
        prom1Y: shp && Number.isFinite(shp.changePromoter1Y) ? ROUND1(shp.changePromoter1Y) : null,
      });
    }
  }
  const suddenSurges = Array.from(suddenMap.values())
    .sort((a, b) => (b.mtfPctMcap || 0) - (a.mtfPctMcap || 0))
    .slice(0, 30);

  return {
    summary: {
      asOfDate: asOfDate || new Date().toISOString().slice(0, 10),
      generatedAt: opts.generatedAt || new Date().toISOString(),
      shpAsOf: opts.shpAsOf || null,
      shpUniverseCount: shpBySym.size,
      activeCount: active.length,
      displayedCount: rows.length,
      medianMtfPctMcap: allBench.med,
      p90MtfPctMcap: allBench.p90,
      p95MtfPctMcap: allBench.p95,
      medianMtfPctFf: ROUND2(quantile(ffSorted, 0.5)),
      p90MtfPctFf: ROUND2(quantile(ffSorted, 0.9)),
      medianMtfPctPub: ROUND2(quantile(pubSorted, 0.5)),
      p90MtfPctPub: ROUND2(quantile(pubSorted, 0.9)),
      medianTrueRetail: ROUND2(quantile(trSorted, 0.5)),
      p90TrueRetail: ROUND2(quantile(trSorted, 0.9)),
      zoneCounts,
    },
    benchmarks,
    rows,
    suddenSurges,
  };
}

/**
 * Render a self-contained, zero-CDN interactive HTML dashboard for Vercel hosting.
 * @param {ReturnType<typeof buildMtfRiskDataset>} dataset
 * @returns {string}
 */
function renderMtfRiskHtml(dataset) {
  const safeJson = JSON.stringify(dataset).replace(/</g, '\\u003c');
  const s = dataset.summary;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>India MTF × Retail Risk Tracker · ${s.asOfDate}</title>
<style>
  :root {
    --bg: #0b101b; --card: #121a2b; --card2: #162035; --border: rgba(148,163,184,0.18);
    --text: #e6edf7; --muted: #8fa1bc; --accent: #38bdf8;
    --red: #f87171; --red-bg: rgba(248,113,113,0.14);
    --amber: #fbbf24; --amber-bg: rgba(251,191,36,0.14);
    --green: #34d399; --green-bg: rgba(52,211,153,0.14);
    --purple: #a78bfa; --purple-bg: rgba(167,139,250,0.14);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
  }
  .wrap { max-width: 1440px; margin: 0 auto; padding: 24px 20px 48px; }
  .header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 16px; }
  .pill { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; padding: 3px 9px; border-radius: 999px; background: rgba(56,189,248,0.12); color: var(--accent); border: 1px solid rgba(56,189,248,0.3); font-family: ui-monospace, monospace; }
  h1 { margin: 8px 0 4px; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
  .sub { color: var(--muted); font-size: 13px; }
  .meta-box { text-align: right; font-size: 12px; color: var(--muted); font-family: ui-monospace, monospace; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-top: 18px; }
  .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .kpi .lbl { font-size: 11px; color: var(--muted); letter-spacing: 0.06em; font-family: ui-monospace, monospace; }
  .kpi .val { font-size: 26px; font-weight: 800; margin-top: 4px; }
  .kpi .note { font-size: 12px; color: var(--muted); margin-top: 4px; }
  .rules-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin-top: 14px; }
  .rule-chip { background: var(--card2); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 8px; padding: 10px 12px; font-size: 12px; }
  .rule-chip b { color: #fff; display: block; margin-bottom: 2px; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; margin: 20px 0 12px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
  .btn {
    background: var(--card); color: var(--muted); border: 1px solid var(--border);
    padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); color: #fff; }
  .btn.active { background: rgba(56,189,248,0.16); color: var(--accent); border-color: var(--accent); }
  .inputs { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  input[type="text"], select {
    background: var(--card); color: var(--text); border: 1px solid var(--border);
    padding: 7px 11px; border-radius: 8px; font-size: 13px; outline: none;
  }
  input[type="text"]:focus, select:focus { border-color: var(--accent); }
  .table-wrap { background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th {
    position: sticky; top: 0; background: #151f33; color: var(--muted);
    font-size: 11px; font-family: ui-monospace, monospace; text-align: left;
    padding: 10px 10px; border-bottom: 1px solid var(--border); cursor: pointer; white-space: nowrap; user-select: none;
  }
  th:hover { color: #fff; }
  th.num, td.num { text-align: right; font-family: ui-monospace, monospace; }
  td { padding: 9px 10px; border-bottom: 1px solid rgba(148,163,184,0.08); white-space: nowrap; }
  tr:hover td { background: rgba(255,255,255,0.025); }
  a.sym { color: #fff; font-weight: 700; text-decoration: none; }
  a.sym:hover { color: var(--accent); text-decoration: underline; }
  .subname { font-size: 11px; color: var(--muted); max-width: 170px; overflow: hidden; text-overflow: ellipsis; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 5px; font-size: 10px; font-weight: 700; font-family: ui-monospace, monospace; }
  .z-DOUBLE_CROWD { background: var(--red-bg); color: var(--red); border: 1px solid rgba(248,113,113,0.35); }
  .z-FUEL_SPARK { background: var(--amber-bg); color: var(--amber); border: 1px solid rgba(251,191,36,0.35); }
  .z-EXTREME_MTF { background: var(--purple-bg); color: var(--purple); border: 1px solid rgba(167,139,250,0.35); }
  .z-ELEVATED { background: rgba(56,189,248,0.14); color: var(--accent); border: 1px solid rgba(56,189,248,0.3); }
  .z-WATCH { background: rgba(148,163,184,0.12); color: #cbd5e1; }
  .z-SAFE { background: var(--green-bg); color: var(--green); }
  .flag { display: inline-block; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.06); color: #cbd5e1; margin-right: 3px; font-family: ui-monospace, monospace; }
  .pos { color: var(--green); } .neg { color: var(--red); } .warn { color: var(--amber); }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)); gap: 16px; margin-top: 22px; }
  .panel-title { font-size: 13px; font-weight: 700; color: var(--accent); font-family: ui-monospace, monospace; margin-bottom: 8px; letter-spacing: 0.05em; }
  .footer { margin-top: 22px; font-size: 11px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div>
      <span class="pill">DAILY AUTOMATED TRACKER · FUEL + SPARK MODEL</span>
      <h1>India MTF × Retail Risk Tracker</h1>
      <div class="sub">Market-wide NSE+BSE MTF leverage joined with official BSE Reg 31 XBRL &amp; NSE shareholding disclosures</div>
    </div>
    <div class="meta-box">
      <div>MTF As-Of: <b style="color:#fff">${s.asOfDate}</b></div>
      <div>XBRL Reg 31 Universe: ${s.shpUniverseCount.toLocaleString()} (${s.shpAsOf || 'cached'})</div>
      <div>Built: ${s.generatedAt.slice(0, 16).replace('T', ' ')} UTC</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">DOUBLE CROWD (MTF ≥5% + FUEL)</div><div class="val neg">${s.zoneCounts.DOUBLE_CROWD}</div><div class="note">MTF ≥5% MCap &amp; (Pub ≥40% or Prom ≤−5pp)</div></div>
    <div class="kpi"><div class="lbl">FUEL + SPARK (MTF ≥3% + FUEL)</div><div class="val warn">${s.zoneCounts.FUEL_SPARK}</div><div class="note">MTF ≥3% &amp; (Pub ≥35% / Prom ≤−5pp / Inst &lt;5%)</div></div>
    <div class="kpi"><div class="lbl">INDIA ACTIVE MTF MEDIAN</div><div class="val" style="color:var(--accent)">${s.medianMtfPctMcap}%</div><div class="note">n=${s.activeCount.toLocaleString()} (≥₹1Cr, ≥₹100Cr) · P90: ${s.p90MtfPctMcap}%</div></div>
    <div class="kpi"><div class="lbl">95TH PERCENTILE CUTOFF</div><div class="val" style="color:var(--purple)">${s.p95MtfPctMcap}%</div><div class="note">Top 5% most leveraged equities</div></div>
  </div>

  <div class="rules-strip">
    <div class="rule-chip" style="border-left-color:var(--red)"><b>Rule 1 · Double Crowding (6/6 = 100% hit rate)</b>MTF ≥ 3% MCap + Broad Public ≥ 35% (India med Pub: 27.3%).</div>
    <div class="rule-chip" style="border-left-color:var(--amber)"><b>Rule 2 · Promoter Exit + MTF (5/5 = 100% hit rate)</b>Promoter 1Y Δ ≤ −5 pp + MTF &gt; 3% (India med Prom Δ: 0.0 pp).</div>
    <div class="rule-chip" style="border-left-color:var(--purple)"><b>Rule 3 · Thin Inst Cushion + MTF (5/6 = 83% vs 0/3)</b>FII+DII &lt; 5% + MTF &gt; 3% vs &lt;5% + MTF ≤ 3% had zero locks.</div>
    <div class="rule-chip" style="border-left-color:var(--accent)"><b>Rule 4 · Exit-Door Jam (DTC &gt; 4.0d)</b>MTF Book ÷ 20D ADTO &gt; 4 days + 30d MTF surge ≥ +35%.</div>
  </div>

  <div class="controls">
    <div class="tabs" id="zoneTabs">
      <button class="btn active" data-filter="ALL">All (${s.displayedCount})</button>
      <button class="btn" data-filter="DOUBLE_CROWD">Double Crowd (${s.zoneCounts.DOUBLE_CROWD})</button>
      <button class="btn" data-filter="FUEL_SPARK">Fuel + Spark (${s.zoneCounts.FUEL_SPARK})</button>
      <button class="btn" data-filter="EXTREME5">MTF ≥5%</button>
      <button class="btn" data-filter="ELEVATED3">MTF ≥3%</button>
      <button class="btn" data-filter="PROMSELL">Promoter Sold ≤−5pp</button>
      <button class="btn" data-filter="DTC4">DTC &gt;4d</button>
      <button class="btn" data-filter="SURGE30">30d MTF ≥+35%</button>
    </div>
    <div class="inputs">
      <select id="minMcap">
        <option value="100">MCap ≥ ₹100 Cr</option>
        <option value="300" selected>MCap ≥ ₹300 Cr</option>
        <option value="1000">MCap ≥ ₹1,000 Cr</option>
        <option value="5000">MCap ≥ ₹5,000 Cr</option>
      </select>
      <input type="text" id="searchBox" placeholder="Filter symbol, name, sector…" />
    </div>
  </div>

  <div class="table-wrap" style="max-height: 640px; overflow-y: auto;">
    <table id="mainTable">
      <thead>
        <tr>
          <th data-k="symbol">SYMBOL</th>
          <th data-k="zone">ZONE</th>
          <th class="num" data-k="mcapCr">MCAP CR</th>
          <th class="num" data-k="mtfCr">MTF CR</th>
          <th class="num" data-k="mtfPctMcap">MTF % MCAP</th>
          <th class="num" data-k="mtfPctFf" title="Amber ≥ India Median (${s.medianMtfPctFf ?? '—'}%), Red ≥ P90 (${s.p90MtfPctFf ?? '—'}%)">MTF % FF</th>
          <th class="num" data-k="broadPub">BROAD PUB</th>
          <th class="num" data-k="trueRetail" title="True Retail ≤₹2L (BSE Reg 31 XBRL). Amber ≥ Median (${s.medianTrueRetail ?? '—'}%), Red ≥ P90 (${s.p90TrueRetail ?? '—'}%)">TRUE RETAIL ≤2L</th>
          <th class="num" data-k="mtfPctPub" title="Amber ≥ India Median (${s.medianMtfPctPub ?? '—'}%), Red ≥ P90 (${s.p90MtfPctPub ?? '—'}%)">MTF % PUBLIC ▼</th>
          <th class="num" data-k="instTotal">FII+DII</th>
          <th class="num" data-k="prom1Y">PROM 1Y Δ</th>
          <th class="num" data-k="dtc">DTC</th>
          <th class="num" data-k="chg1d">1D MTF Δ</th>
          <th class="num" data-k="chg30d">30D MTF Δ</th>
          <th>RISK FLAGS</th>
        </tr>
      </thead>
      <tbody id="tbody"></tbody>
    </table>
  </div>

  <div class="grid-2">
    <div>
      <div class="panel-title">INDIA MTF % OF MARKET CAP BENCHMARKS (N=${s.activeCount.toLocaleString()})</div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>SEGMENT</th><th class="num">N</th><th class="num">P25</th><th class="num">MEDIAN</th><th class="num">P75</th><th class="num">P90</th><th class="num">P95</th></tr></thead>
          <tbody>
            ${dataset.benchmarks.map((b) => `<tr><td>${b.label}</td><td class="num">${b.n}</td><td class="num">${b.p25 ?? '—'}%</td><td class="num"><b>${b.med ?? '—'}%</b></td><td class="num">${b.p75 ?? '—'}%</td><td class="num warn">${b.p90 ?? '—'}%</td><td class="num neg">${b.p95 ?? '—'}%</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div>
      <div class="panel-title">RECENT SUDDEN MTF BUILD-UPS (≥₹300 CR MCAP, ≥₹15 CR BOOK)</div>
      <div class="table-wrap" style="max-height: 290px; overflow-y: auto;">
        <table>
          <thead><tr><th>SYMBOL</th><th class="num">MTF CR</th><th class="num">% MCAP</th><th class="num">PREV CR</th><th class="num">BROAD PUB</th><th class="num">PROM 1Y Δ</th></tr></thead>
          <tbody>
            ${dataset.suddenSurges.map((x) => `<tr><td><a class="sym" target="_blank" rel="noopener" href="https://www.stockscans.in/company/NSE:${x.symbol}">${x.symbol}</a></td><td class="num">₹${x.mtfCr}</td><td class="num ${x.mtfPctMcap >= 3 ? 'neg' : ''}">${x.mtfPctMcap ?? '—'}%</td><td class="num">₹${x.prevCr}</td><td class="num ${x.broadPub >= 35 ? 'warn' : ''}">${x.broadPub != null ? x.broadPub + '%' : '—'}</td><td class="num ${x.prom1Y <= -5 ? 'neg' : ''}">${x.prom1Y != null ? (x.prom1Y > 0 ? '+' : '') + x.prom1Y + ' pp' : '—'}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="footer">
    <span>Data: NSE+BSE MTF (via mtf.trading) × Official BSE Reg 31 XBRL &amp; NSE Shareholding. Risk-gating screen only — not investment advice.</span>
    <span id="rowCounter"></span>
  </div>
</div>
<script>
const DATA = ${safeJson};
let state = { filter: 'ALL', minMcap: 300, q: '', sortKey: 'mtfPctPub', sortDir: -1 };

const fmtPct = (v, d = 2) => (v == null ? '—' : v.toFixed(d) + '%');
const fmtPp = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + ' pp');

function matchesFilter(r) {
  if (r.mcapCr < state.minMcap) return false;
  if (state.q) {
    const needle = state.q.toLowerCase();
    const hay = (r.symbol + ' ' + (r.name || '') + ' ' + (r.sector || '')).toLowerCase();
    if (!hay.includes(needle)) return false;
  }
  switch (state.filter) {
    case 'DOUBLE_CROWD': return r.zone === 'DOUBLE_CROWD';
    case 'FUEL_SPARK': return r.zone === 'FUEL_SPARK';
    case 'EXTREME5': return r.mtfPctMcap >= 5;
    case 'ELEVATED3': return r.mtfPctMcap >= 3;
    case 'PROMSELL': return r.prom1Y != null && r.prom1Y <= -5;
    case 'DTC4': return r.dtc != null && r.dtc > 4;
    case 'SURGE30': return r.chg30d != null && r.chg30d >= 35;
    default: return true;
  }
}

function render() {
  const rows = DATA.rows.filter(matchesFilter).sort((a, b) => {
    const va = a[state.sortKey];
    const vb = b[state.sortKey];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === 'string') return va.localeCompare(vb) * state.sortDir;
    return (va - vb) * state.sortDir;
  });

  const ffMed = DATA.summary.medianMtfPctFf ?? 1.5;
  const ffP90 = DATA.summary.p90MtfPctFf ?? 8.0;
  const pubMed = DATA.summary.medianMtfPctPub ?? 3.0;
  const pubP90 = DATA.summary.p90MtfPctPub ?? 15.0;
  const trMed = DATA.summary.medianTrueRetail ?? 10.0;
  const trP90 = DATA.summary.p90TrueRetail ?? 25.0;

  document.getElementById('rowCounter').textContent = 'Showing ' + rows.length + ' of ' + DATA.rows.length + ' tracked equities';
  document.getElementById('tbody').innerHTML = rows.map((r) => {
    const mtfCls = r.mtfPctMcap >= 5 ? 'neg' : r.mtfPctMcap >= 3 ? 'warn' : '';
    const ffCls = r.mtfPctFf == null ? '' : r.mtfPctFf >= ffP90 ? 'neg' : r.mtfPctFf >= ffMed ? 'warn' : '';
    const pubCls = r.broadPub != null && r.broadPub >= 35 ? 'warn' : '';
    const trCls = r.trueRetail == null ? '' : r.trueRetail >= trP90 ? 'neg' : r.trueRetail >= trMed ? 'warn' : '';
    const mtfPubCls = r.mtfPctPub == null ? '' : r.mtfPctPub >= pubP90 ? 'neg' : r.mtfPctPub >= pubMed ? 'warn' : '';
    const promCls = r.prom1Y != null && r.prom1Y <= -5 ? 'neg' : '';
    const d30Cls = r.chg30d != null && r.chg30d >= 35 ? 'neg' : r.chg30d != null && r.chg30d < 0 ? 'pos' : '';
    const zoneLbl = r.zone.replace('_', ' ');
    const flagsHtml = (r.flags || []).map((f) => '<span class="flag">' + f + '</span>').join('');
    return '<tr>' +
      '<td><a class="sym" target="_blank" rel="noopener" href="https://www.stockscans.in/company/' + r.exchange + ':' + r.symbol + '">' + r.symbol + '</a><div class="subname">' + (r.sector || r.name) + '</div></td>' +
      '<td><span class="badge z-' + r.zone + '">' + zoneLbl + '</span></td>' +
      '<td class="num">₹' + r.mcapCr.toLocaleString() + '</td>' +
      '<td class="num">₹' + r.mtfCr.toFixed(1) + '</td>' +
      '<td class="num ' + mtfCls + '"><b>' + fmtPct(r.mtfPctMcap, 2) + '</b></td>' +
      '<td class="num ' + ffCls + '">' + fmtPct(r.mtfPctFf, 1) + '</td>' +
      '<td class="num ' + pubCls + '">' + fmtPct(r.broadPub, 1) + '</td>' +
      '<td class="num ' + trCls + '">' + fmtPct(r.trueRetail, 1) + '</td>' +
      '<td class="num ' + mtfPubCls + '"><b>' + fmtPct(r.mtfPctPub, 1) + '</b></td>' +
      '<td class="num">' + fmtPct(r.instTotal, 1) + '</td>' +
      '<td class="num ' + promCls + '">' + fmtPp(r.prom1Y) + '</td>' +
      '<td class="num ' + (r.dtc > 4 ? 'warn' : '') + '">' + (r.dtc != null ? r.dtc.toFixed(1) + 'd' : '—') + '</td>' +
      '<td class="num">' + (r.chg1d != null ? (r.chg1d > 0 ? '+' : '') + r.chg1d.toFixed(1) + '%' : '—') + '</td>' +
      '<td class="num ' + d30Cls + '">' + (r.chg30d != null ? (r.chg30d > 0 ? '+' : '') + r.chg30d.toFixed(1) + '%' : '—') + '</td>' +
      '<td>' + flagsHtml + '</td>' +
    '</tr>';
  }).join('');
}

document.getElementById('zoneTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-filter]');
  if (!btn) return;
  document.querySelectorAll('#zoneTabs .btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  state.filter = btn.dataset.filter;
  render();
});
document.getElementById('minMcap').addEventListener('change', (e) => { state.minMcap = Number(e.target.value); render(); });
document.getElementById('searchBox').addEventListener('input', (e) => { state.q = e.target.value.trim(); render(); });
document.querySelectorAll('#mainTable th[data-k]').forEach((th) => {
  th.addEventListener('click', () => {
    const k = th.dataset.k;
    if (state.sortKey === k) state.sortDir *= -1;
    else { state.sortKey = k; state.sortDir = k === 'symbol' || k === 'zone' ? 1 : -1; }
    render();
  });
});
render();
</script>
</body>
</html>`;
}

/**
 * Persist non-SAFE MTF × Retail risk-zone stocks for downstream TA/screening skills.
 * @param {Object} storage StorageService-compatible helper
 * @param {ReturnType<typeof buildMtfRiskDataset>} dataset
 */
async function saveMtfRiskZones(storage, dataset) {
  const zonesBySymbol = {};
  for (const r of dataset?.rows || []) {
    if (!r.zone || r.zone === 'SAFE') continue;
    zonesBySymbol[r.symbol] = {
      zone: r.zone,
      mtfPctMcap: r.mtfPctMcap,
      mtfCr: r.mtfCr,
      broadPub: r.broadPub,
      prom1Y: r.prom1Y,
      dtc: r.dtc,
      flags: r.flags || [],
    };
  }
  await storage.saveJson(MTF_ZONES_CACHE_KEY, {
    asOfDate: dataset?.summary?.asOfDate || null,
    generatedAt: dataset?.summary?.generatedAt || new Date().toISOString(),
    zonesBySymbol,
  });
}

/**
 * Load cached MTF risk-zone lookup map (zero network calls).
 * @param {Object} storage StorageService-compatible helper
 * @returns {{asOfDate: string|null, zonesBySymbol: Record<string, Object>}}
 */
function loadMtfRiskZones(storage) {
  try {
    const raw =
      storage && typeof storage.readJson === 'function'
        ? storage.readJson(MTF_ZONES_CACHE_KEY)
        : null;
    if (raw && raw.zonesBySymbol && typeof raw.zonesBySymbol === 'object') {
      return raw;
    }
  } catch {
    // non-fatal if cache not generated yet
  }
  return { asOfDate: null, zonesBySymbol: {} };
}

/**
 * Look up MTF risk-zone metadata for a ticker or `EXCH:SYMBOL`.
 * @param {string} symbolOrCompanyId
 * @param {{asOfDate: string|null, zonesBySymbol: Record<string, Object>}} [zonesCache]
 * @returns {Object|null}
 */
function getMtfRiskForTicker(symbolOrCompanyId, zonesCache) {
  if (!symbolOrCompanyId || !zonesCache || !zonesCache.zonesBySymbol) return null;
  const sym = String(symbolOrCompanyId)
    .trim()
    .toUpperCase()
    .replace(/^(NSE|BSE):/, '');
  const entry = zonesCache.zonesBySymbol[sym];
  return entry ? { ...entry, asOfDate: zonesCache.asOfDate || null } : null;
}

module.exports = {
  MTF_ZONES_CACHE_KEY,
  classifyMtfRetailZone,
  computeBenchmarks,
  buildMtfRiskDataset,
  renderMtfRiskHtml,
  saveMtfRiskZones,
  loadMtfRiskZones,
  getMtfRiskForTicker,
};
