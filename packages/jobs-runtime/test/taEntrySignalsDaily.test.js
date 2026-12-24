'use strict';

const {
  normalizeCandles,
  deriveSectorStatus,
  expectedTradingDate,
  ensureOhlcvFresh,
  selectCandidatesFromLedger,
  refreshCatalystFilings,
  renderDashboardHtml,
  bucketResults,
  formatTaEntryEmail,
} = require('../taEntrySignalsDaily');

describe('taEntrySignalsDaily', () => {
  test('normalizeCandles handles 7-element ohlcv-corpus rows and sorts ascending', () => {
    const out = normalizeCandles([
      ['2026-12-11', 100, 105, 99, 104, 1000, 'n'],
      ['2026-12-10', 98, 101, 97, 100, 900, 'n'],
    ]);
    expect(out).toEqual([
      ['2026-12-10', 98, 101, 97, 100, 900],
      ['2026-12-11', 100, 105, 99, 104, 1000],
    ]);
  });

  test('deriveSectorStatus prioritizes rollover and crowding over leading flags', () => {
    expect(deriveSectorStatus(['S1-sector-cluster', 'S2-sector-rs-rising'])).toBe('LEAD');
    expect(deriveSectorStatus(['S1-sector-cluster', 'S4-sector-lifecycle-crowding'])).toBe('CROWD');
    expect(deriveSectorStatus(['S2-sector-rs-rising', 'X4-sector-rs-rollover'])).toBe('ROLL');
    expect(deriveSectorStatus([])).toBe('NONE');
  });

  test('selectCandidatesFromLedger extracts market regime, E0/E1/E2 RS, and sector signals', () => {
    const {
      activeMarketSignals,
      candidateIds,
      sourceByTicker,
      rsByTicker,
      sectorSignalsByIndustry,
    } = selectCandidatesFromLedger([
      { entityType: 'market', signalId: 'M2-weak-breadth' },
      {
        entityType: 'company',
        entityId: 'NSE:ABC',
        signalId: 'E1-base-breakout',
        evidence: { rs: 96.4 },
      },
      { entityType: 'company', entityId: 'NSE:ABC', signalId: 'E2-pullback' },
      { entityType: 'company', entityId: 'NSE:XYZ', signalId: 'V1-valuation-stretch' },
      { entityType: 'sector', entityId: 'Tyres and Tubes', signalId: 'S2-sector-rs-rising' },
    ]);
    expect(activeMarketSignals).toEqual(['M2-weak-breadth']);
    expect([...candidateIds]).toEqual(['NSE:ABC']);
    expect(sourceByTicker.get('NSE:ABC')).toEqual(['E1-base-breakout', 'E2-pullback']);
    expect(rsByTicker.get('NSE:ABC')).toBe(96.4);
    expect(sectorSignalsByIndustry.get('tyres and tubes')).toEqual(['S2-sector-rs-rising']);
  });

  test('bucketResults sorts by tactics desc, sector LEAD, RS desc, then tighter SL', () => {
    const buckets = bucketResults([
      {
        companyId: 'NSE:ROLL',
        verdict: 'ENTER',
        activeTactics: ['E1'],
        sectorStatus: 'ROLL',
        rs: 99,
        gate4: { slPct: 3.0 },
      },
      {
        companyId: 'NSE:LEAD_HI',
        verdict: 'ENTER',
        activeTactics: ['E1'],
        sectorStatus: 'LEAD',
        rs: 97,
        gate4: { slPct: 5.0 },
      },
      {
        companyId: 'NSE:LEAD_LO',
        verdict: 'ENTER',
        activeTactics: ['E1'],
        sectorStatus: 'LEAD',
        rs: 92,
        gate4: { slPct: 4.0 },
      },
      {
        companyId: 'NSE:TWO_TACTICS',
        verdict: 'ENTER',
        activeTactics: ['E1', 'E4'],
        sectorStatus: 'NONE',
        rs: 90,
        gate4: { slPct: 5.5 },
      },
    ]);
    expect(buckets.ENTER.map((r) => r.companyId)).toEqual([
      'NSE:TWO_TACTICS',
      'NSE:LEAD_HI',
      'NSE:LEAD_LO',
      'NSE:ROLL',
    ]);
  });

  test('formatTaEntryEmail returns null when zero actionable setups exist', () => {
    const empty = bucketResults([{ companyId: 'NSE:Z', verdict: 'AVOID', activeTactics: [] }]);
    expect(
      formatTaEntryEmail({
        asOfDate: '2026-12-20',
        regime: { gate: 'GREEN', note: 'OK' },
        buckets: empty,
        evaluated: 1,
        universeLabel: 'test',
      })
    ).toBeNull();
  });

  test('expectedTradingDate returns previous Friday on weekends and Monday pre-close', () => {
    expect(expectedTradingDate(new Date('2026-12-19T12:00:00Z'))).toBe('2026-12-18'); // Sat
    expect(expectedTradingDate(new Date('2026-12-20T12:00:00Z'))).toBe('2026-12-18'); // Sun
    expect(expectedTradingDate(new Date('2026-12-21T07:30:00Z'))).toBe('2026-12-18'); // Mon pre-close
    expect(expectedTradingDate(new Date('2026-12-21T19:40:00Z'))).toBe('2026-12-21'); // Mon post-close
  });

  test('ensureOhlcvFresh triggers syncFn when corpus directory is missing', async () => {
    const syncFn = jest.fn().mockResolvedValue(undefined);
    const res = await ensureOhlcvFresh({
      nowDate: new Date('2026-12-21T07:30:00Z'),
      corpusDir: '/tmp/nonexistent-ohlcv-dir-test',
      syncFn,
    });
    expect(syncFn).toHaveBeenCalledTimes(1);
    expect(res.refreshed).toBe(true);
    expect(res.expectedDate).toBe('2026-12-18');
  });

  test('refreshCatalystFilings keeps only STRONG/SUPPORTING filings strictly after cutoff', async () => {
    const rows = [
      { companyId: 'NSE:ALICON', catalyst: { date: '2026-12-01', label: 'Cached', summary: 'x' } },
      { companyId: 'NSE:CLEAN', catalyst: { date: '2026-12-15', label: 'Cached', summary: 'y' } },
    ];
    const stats = await refreshCatalystFilings(rows, {
      fetchFn: async () => [
        {
          companyId: 'NSE:ALICON',
          date: '2026-12-08',
          title: 'Award of Order',
          description: 'Receipt of work order worth Rs 250 Cr from OEM.',
        },
        {
          companyId: 'NSE:ALICON',
          date: '2026-12-09',
          title: 'Closure of Trading Window',
          description: 'Trading window shall remain closed for designated persons.',
        },
        {
          companyId: 'NSE:ALICON',
          date: '2026-11-20',
          title: 'Award of Order',
          description: 'Old order before cutoff.',
        },
        {
          companyId: 'NSE:CLEAN',
          date: '2026-12-10',
          title: 'Award of Order',
          description: 'Older order.',
        },
      ],
    });
    expect(stats.checked).toBe(2);
    expect(stats.withNewFilings).toBe(1);
    expect(stats.filteredOutRoutine).toBe(1);
    expect(stats.tickersToRefresh).toEqual(['NSE:ALICON']);
    expect(rows[0].newFilings).toHaveLength(1);
    expect(rows[0].newFilings[0].title).toBe('Award of Order');
    expect(rows[0].newFilings[0].strength).toBe('STRONG');
    expect(rows[1].newFilings).toHaveLength(0);
  });

  test('formatTaEntryEmail renders compact badge, dashboard link, and no auto-open <details>', () => {
    const buckets = bucketResults([
      {
        companyId: 'NSE:TEST',
        verdict: 'ENTER',
        triggeredCodes: ['E1', 'E4'],
        rs: 96.8,
        sectorStatus: 'LEAD',
        sectorSignals: ['S1-sector-cluster', 'S2-sector-rs-rising'],
        ledgerSignals: ['E1-base-breakout', 'DG', 'MG'],
        catalyst: {
          label: 'Rerating Catalysts',
          date: '2026-12-16',
          summary: 'New ₹500 Cr order win + margin expansion guided.',
        },
        newFilings: [{ date: '2026-12-19', title: 'New Order Win', description: '₹200 Cr' }],
        close: 250,
        metrics: { rsi14: 64.2 },
        baseQuality: { vduRatio: 0.62 },
        risk: { suggestedStop: 240, slPct: 4.0, maxPosPctFor1PctRisk: 25 },
      },
    ]);
    const email = formatTaEntryEmail({
      asOfDate: '2026-12-20',
      regime: { gate: 'YELLOW', note: 'Cautious regime' },
      buckets,
      evaluated: 10,
      universeLabel: 'signal-ledger + DG/WG/VR',
      dashboardUrl: 'https://ta-entry.vercel.app',
    });
    expect(email.subject).toContain('YELLOW');
    expect(email.subject).toContain('ENTER 1');
    expect(email.html).toContain('https://www.stockscans.in/company/NSE%3ATEST');
    expect(email.html).toContain('https://ta-entry.vercel.app');
    expect(email.html).toContain('+1 New');
    expect(email.html).not.toContain('<details>');
    expect(email.html).toContain('Leading (Cluster + RS↑)');
    expect(email.html).toContain('₹240.0 (4%)');
    expect(email.html).toContain('Day-3 time stop');

    const dash = renderDashboardHtml({
      asOfDate: '2026-12-20',
      regime: { gate: 'YELLOW', note: 'Cautious' },
      buckets,
      evaluated: 10,
      universeLabel: 'test',
      filingStats: { checked: 1, withNewFilings: 1 },
    });
    expect(dash).toContain('TA Entry Signals Dashboard');
    expect(dash).toContain('detail-row');
    expect(dash).toContain('Needs refresh');
    expect(dash).not.toContain('New Order Win');
  });
});
