'use strict';

const path = require('path');
const { wrapHtml, renderPdf } = require('../utils/pdfRenderer');
const { FLAT_PALETTE, styledTableHtml, chipHtml } = require('../utils/pdfUtils');

const fmt = (v, suffix = '') => (v == null || v === '' ? 'N/A' : `${v}${suffix}`);
const fmtSigned = (v, suffix = '%') => {
  if (v == null || !Number.isFinite(Number(v))) return 'N/A';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}${suffix}`;
};
const fmtInt = (v) => (v == null ? 'N/A' : Number(v).toLocaleString('en-IN'));

function toneReturn(val, text) {
  if (val == null || !Number.isFinite(Number(val))) return text;
  if (Number(val) > 0) return `{+${text}+}`;
  if (Number(val) < 0) return `{-${text}-}`;
  return text;
}

/**
 * Build HTML body for the backtest PDF report from the canonical JSON DTO.
 *
 * @param {Object} report - Finalized output from `createBacktestSession().finalize()`
 * @returns {string}
 */
function buildBacktestReportHtml(report) {
  const ds = report.dataStats || {};
  const b = report.baseline || {};
  const liq = report.liquid1Cr || {};
  const bull = report.bullishLiquid1Cr || {};
  const p = report.baselineParams || {};

  const hold21 = b.causalExits?.hold_21d?.net || {};
  const sl7Tp15 = b.causalExits?.sl7_tp15_or_21d?.net || {};
  const liqHold = liq.causalExits?.hold_21d?.net || {};
  const liqSl7Tp15 = liq.causalExits?.sl7_tp15_or_21d?.net || {};
  const bullHold = bull.causalExits?.hold_21d?.net || {};
  const bullSl7Tp15 = bull.causalExits?.sl7_tp15_or_21d?.net || {};

  const portLiqSl = report.portfolios?.liquid1Cr?.sl7_tp15_or_21d || {};
  const portLiqHold = report.portfolios?.liquid1Cr?.hold_21d || {};

  const excessMean = b.excessHold21dNet?.meanPct;
  const verdictChip =
    excessMean != null && excessMean > 0.3 && (sl7Tp15.meanPct ?? 0) > 0
      ? chipHtml('POSITIVE CAUSAL ALPHA (CONDITIONAL)', 'g')
      : (hold21.meanPct ?? 0) > 0
        ? chipHtml('MODEST DRIFT / EXIT-SENSITIVE', 'y')
        : chipHtml('NEGATIVE / WEAK CAUSAL EDGE', 'r');

  const kpiHtml = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0 12px 0;">
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">Universe & Span</div>
        <div style="font-size:13px;font-weight:700;color:#111111;margin-top:2px;">${fmtInt(ds.tickersWithValidSegments)} stocks</div>
        <div style="font-size:8px;color:#666666;">NSE ${fmtInt(ds.nseTickers)} · BSE ${fmtInt(ds.bseTickers)}<br/>${ds.minDate || '?'} → ${ds.maxDate || '?'}</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">Trades & Fill Rate</div>
        <div style="font-size:13px;font-weight:700;color:#111111;margin-top:2px;">${fmtInt(b.n)} trades</div>
        <div style="font-size:8px;color:#666666;">${fmtInt(b.eventsDetected)} Vol>3x events (${fmt(b.fillRatePct, '%')} filled)<br/>Avg wait ${fmt(b.avgWaitDays, 'd')} · Vol ${fmt(b.avgVolMultiple, 'x')}</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">1M Peak High (Oracle MFE)</div>
        <div style="font-size:13px;font-weight:700;color:#27500a;margin-top:2px;">${fmtSigned(b.mfeHighGross?.meanPct)} avg / ${fmtSigned(b.mfeHighGross?.medianPct)} med</div>
        <div style="font-size:8px;color:#666666;">>=10%: ${fmt(b.mfeHighGross?.pctAbove10, '%')} · >=20%: ${fmt(b.mfeHighGross?.pctAbove20, '%')}<br/>MAE trough: ${fmtSigned(b.mae?.medianPct)} med</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">Causal 21D Net & Alpha</div>
        <div style="font-size:13px;font-weight:700;color:${(hold21.meanPct ?? 0) >= 0 ? '#27500a' : '#a32d2d'};margin-top:2px;">${fmtSigned(hold21.meanPct)} avg / ${fmtSigned(hold21.medianPct)} med</div>
        <div style="font-size:8px;color:#666666;">vs 21D Univ Bench (${fmtSigned(b.benchmark21dMeanPct)}): ${fmtSigned(excessMean)}<br/>SL7/TP15 Net: ${fmtSigned(sl7Tp15.meanPct)} (PF ${fmt(sl7Tp15.profitFactor)})</div>
      </div>
    </div>
  `;

  // 1. Causal Exits vs Oracle MFE Comparison
  const exitRows = [
    [
      'Exit Rule (Within 21D / 1M)',
      'Trades',
      'Mean Net',
      'Median Net',
      'Win %',
      'Avg Win / Loss',
      'Payoff',
      'PF',
      'Avg Hold',
      't-Stat',
    ],
    [
      'Oracle Peak High (Hindsight MFE)*',
      fmtInt(b.n),
      toneReturn(b.mfeHighNet?.meanPct, fmtSigned(b.mfeHighNet?.meanPct)),
      toneReturn(b.mfeHighNet?.medianPct, fmtSigned(b.mfeHighNet?.medianPct)),
      fmt(b.mfeHighNet?.winRatePct, '%'),
      `${fmtSigned(b.mfeHighNet?.avgWinPct)} / ${fmtSigned(b.mfeHighNet?.avgLossPct)}`,
      fmt(b.mfeHighNet?.payoffRatio),
      fmt(b.mfeHighNet?.profitFactor),
      fmt(b.avgPeakDay, 'd'),
      fmt(b.mfeHighNet?.tStat),
    ],
  ];

  const exitOrder = [
    ['hold_21d', 'Fixed 21D Close (1M Hold)'],
    ['sl7_tp15_or_21d', '-7% SL / +15% TP / 21D Stop'],
    ['tp10_or_21d', '+10% TP / 21D Time Stop'],
    ['ema9_trail', '9EMA Close Trail / 21D'],
    ['sl5_ema9_or_21d', '-5% SL or 9EMA Trail / 21D'],
    ['trail5_off_peak', '5% Trailing Stop off Peak / 21D'],
  ];
  for (const [k, label] of exitOrder) {
    const s = b.causalExits?.[k]?.net || {};
    exitRows.push([
      label,
      fmtInt(s.n),
      toneReturn(s.meanPct, fmtSigned(s.meanPct)),
      toneReturn(s.medianPct, fmtSigned(s.medianPct)),
      fmt(s.winRatePct, '%'),
      `${fmtSigned(s.avgWinPct)} / ${fmtSigned(s.avgLossPct)}`,
      fmt(s.payoffRatio),
      fmt(s.profitFactor),
      fmt(s.avgHoldDays, 'd'),
      fmt(s.tStat),
    ]);
  }

  // 2. Universe Cohort & Portfolio Simulation Comparison
  const cohortRows = [
    [
      'Cohort / Filter',
      'Trades',
      'MFE Peak Med',
      'MAE Med',
      '21D Hold Net',
      'SL7/TP15 Net',
      '20-Slot Port CAGR (SL7/TP15)',
      'Max DD',
      'Sharpe',
    ],
    [
      'All NSE+BSE Baseline',
      fmtInt(b.n),
      fmtSigned(b.mfeHighGross?.medianPct),
      fmtSigned(b.mae?.medianPct),
      toneReturn(
        hold21.meanPct,
        `${fmtSigned(hold21.meanPct)} (med ${fmtSigned(hold21.medianPct)})`
      ),
      toneReturn(
        sl7Tp15.meanPct,
        `${fmtSigned(sl7Tp15.meanPct)} (PF ${fmt(sl7Tp15.profitFactor)})`
      ),
      fmtSigned(report.portfolios?.allUniverse?.sl7_tp15_or_21d?.cagrPct),
      fmtSigned(report.portfolios?.allUniverse?.sl7_tp15_or_21d?.maxDrawdownPct),
      fmt(report.portfolios?.allUniverse?.sl7_tp15_or_21d?.sharpeAnnualized),
    ],
    [
      'Liquid (>= Rs 1 Cr/d 60D Avg)',
      fmtInt(liq.n),
      fmtSigned(liq.mfeHighGross?.medianPct),
      fmtSigned(liq.mae?.medianPct),
      toneReturn(
        liqHold.meanPct,
        `${fmtSigned(liqHold.meanPct)} (med ${fmtSigned(liqHold.medianPct)})`
      ),
      toneReturn(
        liqSl7Tp15.meanPct,
        `${fmtSigned(liqSl7Tp15.meanPct)} (PF ${fmt(liqSl7Tp15.profitFactor)})`
      ),
      fmtSigned(portLiqSl.cagrPct),
      fmtSigned(portLiqSl.maxDrawdownPct),
      fmt(portLiqSl.sharpeAnnualized),
    ],
    [
      'Liquid + Up Event + >200SMA',
      fmtInt(bull.n),
      fmtSigned(bull.mfeHighGross?.medianPct),
      fmtSigned(bull.mae?.medianPct),
      toneReturn(
        bullHold.meanPct,
        `${fmtSigned(bullHold.meanPct)} (med ${fmtSigned(bullHold.medianPct)})`
      ),
      toneReturn(
        bullSl7Tp15.meanPct,
        `${fmtSigned(bullSl7Tp15.meanPct)} (PF ${fmt(bullSl7Tp15.profitFactor)})`
      ),
      fmtSigned(report.portfolios?.bullishLiquid1Cr?.sl7_tp15_or_21d?.cagrPct),
      fmtSigned(report.portfolios?.bullishLiquid1Cr?.sl7_tp15_or_21d?.maxDrawdownPct),
      fmt(report.portfolios?.bullishLiquid1Cr?.sl7_tp15_or_21d?.sharpeAnnualized),
    ],
  ];

  // 3. Parameter Sensitivity Matrix
  const sensRows = [
    [
      'Config (Band | Entry | Pullback | Wait)',
      'Trades',
      'Fill %',
      'MFE Mean/Med',
      'MAE Med',
      '21D Hold Net',
      '9EMA Trail Net',
      'SL7/TP15 Net',
    ],
  ];
  for (const s of report.sensitivity || []) {
    sensRows.push([
      s.label,
      fmtInt(s.trades),
      fmt(s.fillRatePct, '%'),
      `${fmtSigned(s.mfeHighGross?.meanPct)} / ${fmtSigned(s.mfeHighGross?.medianPct)}`,
      fmtSigned(s.mae?.medianPct),
      toneReturn(
        s.hold21dNet?.meanPct,
        `${fmtSigned(s.hold21dNet?.meanPct)} (${fmt(s.hold21dNet?.winRatePct, '%')})`
      ),
      toneReturn(
        s.ema9TrailNet?.meanPct,
        `${fmtSigned(s.ema9TrailNet?.meanPct)} (${fmt(s.ema9TrailNet?.winRatePct, '%')})`
      ),
      toneReturn(
        s.sl7Tp15Net?.meanPct,
        `${fmtSigned(s.sl7Tp15Net?.meanPct)} (${fmt(s.sl7Tp15Net?.winRatePct, '%')})`
      ),
    ]);
  }

  // Helper to format breakdown tables
  const makeBreakdownTable = (titleCol, mapObj) => {
    const rows = [
      [
        titleCol,
        'Trades',
        'MFE Med',
        'MAE Med',
        '21D Hold Mean/Med',
        '21D Win %',
        'Excess vs Bench',
        'SL7/TP15 Net',
        'PF',
      ],
    ];
    for (const [k, v] of Object.entries(mapObj || {})) {
      const h = v.causalExits?.hold_21d?.net || {};
      const sl = v.causalExits?.sl7_tp15_or_21d?.net || {};
      const ex = v.excessHold21dNet || {};
      rows.push([
        k,
        fmtInt(v.n),
        fmtSigned(v.mfeHighGross?.medianPct),
        fmtSigned(v.mae?.medianPct),
        toneReturn(h.meanPct, `${fmtSigned(h.meanPct)} / ${fmtSigned(h.medianPct)}`),
        fmt(h.winRatePct, '%'),
        toneReturn(ex.meanPct, fmtSigned(ex.meanPct)),
        toneReturn(sl.meanPct, fmtSigned(sl.meanPct)),
        fmt(sl.profitFactor),
      ]);
    }
    return styledTableHtml(rows, FLAT_PALETTE);
  };

  // 4. Year-by-year table
  const yearRows = [
    [
      'Year',
      'Trades',
      'Tickers',
      'MFE Mean/Med',
      'MAE Med',
      '21D Hold Net',
      'Excess vs Bench',
      'SL7/TP15 Net',
      'Win % (SL7/TP15)',
    ],
  ];
  for (const [yr, v] of Object.entries(report.breakdowns?.byYear || {})) {
    const h = v.causalExits?.hold_21d?.net || {};
    const sl = v.causalExits?.sl7_tp15_or_21d?.net || {};
    const ex = v.excessHold21dNet || {};
    yearRows.push([
      yr,
      fmtInt(v.n),
      fmtInt(v.tickers),
      `${fmtSigned(v.mfeHighGross?.meanPct)} / ${fmtSigned(v.mfeHighGross?.medianPct)}`,
      fmtSigned(v.mae?.medianPct),
      toneReturn(h.meanPct, fmtSigned(h.meanPct)),
      toneReturn(ex.meanPct, fmtSigned(ex.meanPct)),
      toneReturn(sl.meanPct, fmtSigned(sl.meanPct)),
      fmt(sl.winRatePct, '%'),
    ]);
  }

  // 5. Notable Liquid Trade Examples
  const topRows = [
    [
      'Ticker',
      'Event Date',
      'Entry Date',
      'Entry Px',
      'Vol Mult',
      'Ev Ret',
      'Wait',
      'Turn (Cr)',
      '1M Peak MFE',
      'Peak Day',
      'MAE',
      '21D Hold Net',
    ],
  ];
  for (const t of (report.examples?.topLiquidByMfe || []).slice(0, 10)) {
    topRows.push([
      t.ticker,
      t.eventDate,
      t.entryDate,
      fmt(t.entryPrice),
      `${t.volMultiple}x`,
      fmtSigned(t.eventReturnPct),
      `${t.waitDays}d`,
      fmt(t.avgTurnoverCr),
      toneReturn(t.mfeHighGrossPct, fmtSigned(t.mfeHighGrossPct)),
      `D+${t.peakHighDay}`,
      fmtSigned(t.maePct),
      toneReturn(t.hold21dNetPct, fmtSigned(t.hold21dNetPct)),
    ]);
  }

  const worstRows = [
    [
      'Ticker',
      'Event Date',
      'Entry Date',
      'Entry Px',
      'Vol Mult',
      'Ev Ret',
      'Wait',
      'Turn (Cr)',
      '1M Peak MFE',
      'MAE',
      '21D Hold Net',
      'SL7/TP15 Net',
    ],
  ];
  for (const t of (report.examples?.worstLiquidByHold || []).slice(0, 10)) {
    worstRows.push([
      t.ticker,
      t.eventDate,
      t.entryDate,
      fmt(t.entryPrice),
      `${t.volMultiple}x`,
      fmtSigned(t.eventReturnPct),
      `${t.waitDays}d`,
      fmt(t.avgTurnoverCr),
      fmtSigned(t.mfeHighGrossPct),
      fmtSigned(t.maePct),
      toneReturn(t.hold21dNetPct, fmtSigned(t.hold21dNetPct)),
      toneReturn(t.sl7Tp15NetPct, fmtSigned(t.sl7Tp15NetPct)),
    ]);
  }

  const bodyHtml = `
    <div style="margin-bottom:8px;">${verdictChip} <span style="font-size:9px;color:#475569;margin-left:6px;">Baseline: Vol &gt; ${p.volMultiplier}x 60D Trailing Avg · Entry within ±${p.bandPct}% of 9EMA (within ${p.maxWaitDays}d, ${p.entryMode}) · Exit horizon ${p.holdDays} trading days (~1M) · Net assumes ${p.roundTripCostPct}% round-trip cost.</span></div>
    ${kpiHtml}

    <div style="background:#faeeda;border-left:3px solid #854f0b;padding:7px 10px;margin:8px 0;font-size:9px;color:#475569;">
      <strong style="color:#633806;">LOOK-AHEAD DISTINCTION (CRITICAL):</strong> Exiting "at the highest price within the next month" requires knowing the future peak in advance (<strong>Oracle MFE</strong>). This report tests BOTH the literal 1-month peak MFE/MAE distribution AND six strictly causal, zero-lookahead exits (Fixed 21D, 9EMA Trail, +10% TP, -7%/+15% SL/TP, -5%/9EMA, and 5% Trailing Stop) plus a 20-slot constrained equal-weight portfolio simulation.
    </div>

    <h2>1. Exit Strategy Comparison (Oracle Peak vs Causal Rules)</h2>
    ${styledTableHtml(exitRows, FLAT_PALETTE)}

    <h2>2. Universe Cohorts & 20-Slot Equal-Weight Portfolio Simulation</h2>
    ${styledTableHtml(cohortRows, FLAT_PALETTE)}
    <p style="font-size:8.5px;color:#666666;">Note: Liquid 20-slot portfolio with 21D Hold CAGR = ${fmtSigned(portLiqHold.cagrPct)}, Max DD = ${fmtSigned(portLiqHold.maxDrawdownPct)}, Sharpe = ${fmt(portLiqHold.sharpeAnnualized)} (${fmtInt(portLiqHold.tradesTaken)} taken, ${fmtInt(portLiqHold.tradesSkippedFull)} skipped when 20 slots full).</p>

    <h2>3. Parameter Sensitivity Grid (9EMA Band 1–2%, Entry Mode, Pullback Filter, Wait Window)</h2>
    ${styledTableHtml(sensRows, FLAT_PALETTE)}

    <h2>4. Stratification by Event Candle Direction & Volume Multiple</h2>
    ${makeBreakdownTable('Event Day Return Bucket', report.breakdowns?.byEventDirection)}
    <div style="height:6px;"></div>
    ${makeBreakdownTable('Volume Spike Multiple', report.breakdowns?.byVolMultiple)}

    <h2>5. Stratification by Market Cap, Liquidity, Trend Regime & Exchange</h2>
    ${makeBreakdownTable('Liquidity (60D Avg Turnover)', report.breakdowns?.byLiquidityTier)}
    <div style="height:6px;"></div>
    ${makeBreakdownTable('Market Cap Tier', report.breakdowns?.byMcapTier)}
    <div style="height:6px;"></div>
    ${makeBreakdownTable('200SMA Trend Regime & Exchange', { ...(report.breakdowns?.byTrendRegime || {}), ...(report.breakdowns?.byExchange || {}) })}

    <h2>6. Year-by-Year Consistency (${ds.minDate?.slice(0, 4) || 'Start'} – ${ds.maxDate?.slice(0, 4) || 'End'})</h2>
    ${styledTableHtml(yearRows, FLAT_PALETTE)}

    <h2>7. Top & Worst Liquid Trade Examples (>= Rs 1 Cr/day)</h2>
    <h3>Highest 1-Month Peak MFE Trades</h3>
    ${styledTableHtml(topRows, FLAT_PALETTE)}
    <h3>Worst 21-Day Hold Net Outcomes</h3>
    ${styledTableHtml(worstRows, FLAT_PALETTE)}

    <h2>8. Data Hygiene & Methodological Caveats</h2>
    <ul>
      <li><strong>Data Processed:</strong> ${fmtInt(ds.tickersInput)} candidate tickers (${fmtInt(ds.tickersWithValidSegments)} valid across ${fmtInt(ds.segmentsAnalyzed)} clean segments; ${fmtInt(ds.rawBarsTotal)} raw daily bars; ${fmtInt(ds.droppedInvalidBars)} invalid OHLC bars dropped; ${fmtInt(ds.discontinuitiesSplit)} unadjusted split/corporate-action discontinuities segmented).</li>
      ${(report.caveats || []).map((c) => `<li>${c}</li>`).join('\n')}
    </ul>
  `;

  return wrapHtml(
    'Market-Wide Strategy Backtest: 3x Volume Spike → 9EMA Pullback → 1M Exit',
    `NSE & BSE Full Universe · ${fmtInt(ds.tickersWithValidSegments)} Equities · ${ds.minDate || ''} to ${ds.maxDate || ''}`,
    bodyHtml
  );
}

/**
 * Render the backtest report as a PDF file (PDF-only default per AGENTS.md §12 rule 10).
 *
 * @param {Object} report
 * @param {string} outputPdfPath
 * @returns {Promise<string>}
 */
async function generateBacktestPdf(report, outputPdfPath) {
  const html = buildBacktestReportHtml(report);
  const absOut = path.resolve(outputPdfPath);
  return renderPdf(
    html,
    absOut,
    'QUANTITATIVE BACKTEST REPORT · NSE + BSE',
    'Backtest Engine · Zero-Lookahead Causal Simulation + Oracle 1M MFE'
  );
}

/**
 * Build HTML body for the Clubbed Catalyst + Technical Backtest PDF report.
 *
 * @param {Object} report
 * @returns {string}
 */
function buildClubbedReportHtml(report) {
  const cfg = report.overlayConfig || {};
  const cohorts = report.cohorts || {};
  const lift = report.liftVsSamePeriodBaseline || {};
  const ports = report.portfolios || {};

  const high = cohorts.highScoreClubbed || {};
  const highLiq = cohorts.highScoreBullishLiquid || {};
  const baseAll = cohorts.unclubbedSamePeriodAll || {};
  const baseLiq = cohorts.unclubbedSamePeriodLiquid || {};

  const rows = [
    [
      'Cohort (Same Date Window)',
      'Trades',
      'Tickers',
      '1M Peak MFE Mean/Med',
      'MAE Med',
      '21D Hold Net Mean/Med',
      'Win %',
      'PF',
      '+10% TP Net',
      'SL7/TP15 Net',
    ],
  ];
  const cohortOrder = [
    [
      'highScoreClubbed',
      'High-Score Bullish Catalyst (Score >= ' + (cfg.highScoreThreshold ?? 60) + ')',
    ],
    ['highScoreBullishLiquid', 'High-Score Bullish + Liquid (>=1 Cr/d)'],
    ['mediumScoreClubbed', 'Medium-Score Catalyst (40-59)'],
    ['lowOrRoutineClubbed', 'Low / Routine Catalyst (<40)'],
    ['bearishOrDilutive', 'Bearish / Dilutive Catalyst (Filter Out)'],
    ['unmatchedSamePeriod', 'Unmatched (Technical Only)'],
    ['unclubbedSamePeriodAll', 'CONTROL: Unclubbed All Same-Period'],
    ['unclubbedSamePeriodLiquid', 'CONTROL: Unclubbed Liquid Same-Period'],
  ];

  for (const [k, label] of cohortOrder) {
    const c = cohorts[k];
    if (!c) continue;
    const h = c.causalExits?.hold_21d?.net || {};
    const tp10 = c.causalExits?.tp10_or_21d?.net || {};
    const sl7 = c.causalExits?.sl7_tp15_or_21d?.net || {};
    rows.push([
      label,
      fmtInt(c.n),
      fmtInt(c.tickers),
      `${fmtSigned(c.mfeHighGross?.meanPct)} / ${fmtSigned(c.mfeHighGross?.medianPct)}`,
      fmtSigned(c.mae?.medianPct),
      toneReturn(h.meanPct, `${fmtSigned(h.meanPct)} / ${fmtSigned(h.medianPct)}`),
      fmt(h.winRatePct, '%'),
      fmt(h.profitFactor),
      toneReturn(tp10.meanPct, fmtSigned(tp10.meanPct)),
      toneReturn(sl7.meanPct, fmtSigned(sl7.meanPct)),
    ]);
  }

  const srcRows = [
    [
      'Catalyst Source',
      'Trades',
      'Tickers',
      'MFE Mean/Med',
      'MAE Med',
      '21D Hold Net Mean/Med',
      'Win %',
      'PF',
      'SL7/TP15 Net',
    ],
  ];
  for (const [src, c] of Object.entries(report.byCatalystSource || {})) {
    const h = c.causalExits?.hold_21d?.net || {};
    const sl7 = c.causalExits?.sl7_tp15_or_21d?.net || {};
    srcRows.push([
      src,
      fmtInt(c.n),
      fmtInt(c.tickers),
      `${fmtSigned(c.mfeHighGross?.meanPct)} / ${fmtSigned(c.mfeHighGross?.medianPct)}`,
      fmtSigned(c.mae?.medianPct),
      toneReturn(h.meanPct, `${fmtSigned(h.meanPct)} / ${fmtSigned(h.medianPct)}`),
      fmt(h.winRatePct, '%'),
      fmt(h.profitFactor),
      toneReturn(sl7.meanPct, fmtSigned(sl7.meanPct)),
    ]);
  }

  const timingRows = [
    [
      'Catalyst Timing vs 3x Vol Spike',
      'Trades',
      'MFE Mean/Med',
      'MAE Med',
      '21D Hold Net Mean/Med',
      'Win %',
      'PF',
    ],
  ];
  for (const [k, label] of [
    ['preOrCoincident', 'Catalyst Before/On Vol Spike (<= Event Date)'],
    ['postSpikePreEntry', 'Catalyst After Vol Spike, Before Entry'],
  ]) {
    const c = report.timingSplitHighScore?.[k];
    if (!c) continue;
    const h = c.causalExits?.hold_21d?.net || {};
    timingRows.push([
      label,
      fmtInt(c.n),
      `${fmtSigned(c.mfeHighGross?.meanPct)} / ${fmtSigned(c.mfeHighGross?.medianPct)}`,
      fmtSigned(c.mae?.medianPct),
      toneReturn(h.meanPct, `${fmtSigned(h.meanPct)} / ${fmtSigned(h.medianPct)}`),
      fmt(h.winRatePct, '%'),
      fmt(h.profitFactor),
    ]);
  }

  const exRows = [
    [
      'Score',
      'Ticker',
      'Source',
      'Cat Date',
      'Event Date',
      'Entry Date',
      'Lag',
      '1M MFE',
      'MAE',
      '21D Net',
      'Headline',
    ],
  ];
  for (const e of (report.examples || []).slice(0, 15)) {
    exRows.push([
      String(e.compositeScore),
      e.ticker,
      e.source,
      e.catalystDate,
      e.eventDate,
      e.entryDate,
      `${e.lagDays}d`,
      toneReturn(e.mfeHighGrossPct, fmtSigned(e.mfeHighGrossPct)),
      fmtSigned(e.maePct),
      toneReturn(e.hold21dNetPct, fmtSigned(e.hold21dNetPct)),
      e.headline,
    ]);
  }

  const verdict =
    (lift.allUniverse?.hold21dNetMeanLiftPct ?? 0) > 0.5
      ? chipHtml('CATALYST CONFLUENCE ADDS ALPHA', 'g')
      : chipHtml('MIXED / SAMPLE-BOUNDED LIFT', 'y');

  const bodyHtml = `
    <div style="margin-bottom:8px;">${verdict} <span style="font-size:9px;color:#475569;margin-left:6px;">Window: ${cfg.activeBacktestFrom} to ${report.params?.toDate || '2026-12-11'} · Catalysts Loaded: ${fmtInt(cfg.catalystRecordsLoaded)} across ${fmtInt(cfg.uniqueCatalystTickers)} tickers · Causal match window: [${-cfg.windowBeforeDays}d, +${cfg.windowAfterDays}d] and &le; Entry Date.</span></div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0 12px 0;">
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">High-Score Clubbed</div>
        <div style="font-size:13px;font-weight:700;color:#111111;margin-top:2px;">${fmtInt(high.n)} trades</div>
        <div style="font-size:8px;color:#666666;">Liquid >=1Cr: ${fmtInt(highLiq.n)} trades<br/>Port 20-slot CAGR: ${fmtSigned(ports.highScoreClubbed?.cagrPct)}</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">21D Net Lift (All)</div>
        <div style="font-size:13px;font-weight:700;color:${(lift.allUniverse?.hold21dNetMeanLiftPct ?? 0) >= 0 ? '#27500a' : '#a32d2d'};margin-top:2px;">${fmtSigned(lift.allUniverse?.hold21dNetMeanLiftPct)} vs Ctrl</div>
        <div style="font-size:8px;color:#666666;">High-Score: ${fmtSigned(high.causalExits?.hold_21d?.net?.meanPct)}<br/>Ctrl Unclubbed: ${fmtSigned(baseAll.causalExits?.hold_21d?.net?.meanPct)}</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">21D Net Lift (Liquid)</div>
        <div style="font-size:13px;font-weight:700;color:${(lift.liquid1Cr?.hold21dNetMeanLiftPct ?? 0) >= 0 ? '#27500a' : '#a32d2d'};margin-top:2px;">${fmtSigned(lift.liquid1Cr?.hold21dNetMeanLiftPct)} vs Ctrl</div>
        <div style="font-size:8px;color:#666666;">High-Score Liq: ${fmtSigned(highLiq.causalExits?.hold_21d?.net?.meanPct)}<br/>Ctrl Liq: ${fmtSigned(baseLiq.causalExits?.hold_21d?.net?.meanPct)}</div>
      </div>
      <div style="background:#f5f4f0;border:1px solid #dddddd;border-radius:4px;padding:8px;">
        <div style="font-family:monospace;font-size:7.5px;color:#666666;text-transform:uppercase;">1M Peak MFE Lift</div>
        <div style="font-size:13px;font-weight:700;color:#27500a;margin-top:2px;">${fmtSigned(lift.allUniverse?.mfeMeanLiftPct)} mean</div>
        <div style="font-size:8px;color:#666666;">High-Score MFE: ${fmtSigned(high.mfeHighGross?.meanPct)} (med ${fmtSigned(high.mfeHighGross?.medianPct)})<br/>Ctrl MFE: ${fmtSigned(baseAll.mfeHighGross?.meanPct)}</div>
      </div>
    </div>

    <h2>1. Catalyst Tier Stratification vs Same-Period Unclubbed Baseline</h2>
    ${styledTableHtml(rows, FLAT_PALETTE)}

    <h2>2. Performance by Catalyst Source (Announcements, Orders, Policy, Deals)</h2>
    ${styledTableHtml(srcRows, FLAT_PALETTE)}

    <h2>3. Catalyst Timing Split (News Before/On Vol Spike vs Post-Spike Pre-Entry)</h2>
    ${styledTableHtml(timingRows, FLAT_PALETTE)}

    <h2>4. High-Score Clubbed Trade Examples</h2>
    ${styledTableHtml(exRows, FLAT_PALETTE)}
  `;

  return wrapHtml(
    'Clubbed Signal Backtest: High-Score Catalyst + 3x Vol Spike + 9EMA Pullback',
    `Corporate Announcements · Govt Policy · Orders · Deals | Window ${cfg.activeBacktestFrom || ''} → 2026-12-11`,
    bodyHtml
  );
}

async function generateClubbedBacktestPdf(report, outputPdfPath) {
  const html = buildClubbedReportHtml(report);
  return renderPdf(
    html,
    path.resolve(outputPdfPath),
    'CLUBBED CATALYST + TECHNICAL BACKTEST · NSE + BSE',
    'Zero-Lookahead Catalyst Overlay (catalyst.date <= entry.date)'
  );
}

module.exports = {
  buildBacktestReportHtml,
  generateBacktestPdf,
  buildClubbedReportHtml,
  generateClubbedBacktestPdf,
};
