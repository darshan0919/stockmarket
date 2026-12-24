'use strict';

const {
  classifyMtfRetailZone,
  buildMtfRiskDataset,
  renderMtfRiskHtml,
  saveMtfRiskZones,
  loadMtfRiskZones,
  getMtfRiskForTicker,
} = require('../lib/mtfRiskDashboard');
const { loadScreenerWithCache } = require('../mtfRiskDaily');
const {
  dateWindows,
  selectHorizonFilings,
  loadXbrlShareholdingWithCache,
} = require('../lib/mtfRiskXbrlShp');

describe('mtfRiskDashboard', () => {
  test('classifyMtfRetailZone classifies DOUBLE_CROWD, FUEL_SPARK, and SAFE', () => {
    const dc = classifyMtfRetailZone({
      mtfPctMcap: 7.59,
      broadPub: 58.0,
      prom1Y: -7.2,
      instTotal: 3.9,
      dtc: 1.8,
      mtfPctPub: 13.1,
      chg30d: 10,
      pledged: 0,
    });
    expect(dc.zone).toBe('DOUBLE_CROWD');
    expect(dc.flags).toEqual(expect.arrayContaining(['Pub≥40%', 'Prom≤-5pp', 'Inst<5%']));

    const fs = classifyMtfRetailZone({
      mtfPctMcap: 3.39,
      broadPub: 37.0,
      prom1Y: -2.0,
      instTotal: 4.1,
      dtc: 1.4,
      mtfPctPub: 9.2,
      chg30d: 40,
      pledged: 12,
    });
    expect(fs.zone).toBe('FUEL_SPARK');
    expect(fs.flags).toEqual(
      expect.arrayContaining(['Pub≥35%', 'Inst<5%', '30d≥+35%', 'Pledge≥10%'])
    );

    const safe = classifyMtfRetailZone({
      mtfPctMcap: 0.4,
      broadPub: 20.0,
      prom1Y: 0.5,
      instTotal: 25.0,
      dtc: 0.5,
      mtfPctPub: 2.0,
      chg30d: -5,
      pledged: 0,
    });
    expect(safe.zone).toBe('SAFE');
  });

  test('buildMtfRiskDataset filters ETFs/micro-MTF, joins shareholding, and renders HTML', () => {
    const screenerData = {
      all_stocks: [
        {
          symbol: 'RATNAVEER',
          name: 'Ratnaveer Precision',
          exchange: 'NSE',
          date: '2026-12-21',
          mcap_lakhs: 346800,
          combined_book_lakhs: 26300,
          leverage_pct: 7.59,
          ff_leverage_pct: 13.9,
          days_to_cover: 1.8,
          chg: { NSE: { 1: -1.2, 7: 4.5, 30: 12.1 } },
          is_etf: false,
        },
        {
          symbol: 'NIFTYBEES',
          name: 'Nifty ETF',
          exchange: 'NSE',
          date: '2026-12-21',
          mcap_lakhs: 500000,
          combined_book_lakhs: 10000,
          leverage_pct: 2.0,
          is_etf: true,
        },
      ],
      sudden_changes: [
        {
          symbol: 'RATNAVEER',
          name: 'Ratnaveer Precision',
          exchange: 'NSE',
          amount_financed: 26300,
          previous_amount: 10000,
          change_percent: 163,
          from_date: '2026-12-01',
          to_date: '2026-12-21',
          mcap_lakhs: 346800,
          combined_book_lakhs: 26300,
        },
      ],
    };
    const shpRows = [
      {
        symbol: 'RATNAVEER',
        sector: 'Industrial Products',
        retailHolding: 58.0,
        trueRetail: 19.5,
        diiHolding: 1.2,
        fiiHolding: 2.7,
        promoterHolding: 38.1,
        changePromoter1Y: -6.5,
        changeRetailQoQ: 2.1,
        pledgedPct: 0,
      },
    ];

    const ds = buildMtfRiskDataset(screenerData, shpRows, {
      generatedAt: '2026-12-23T10:30:00.000Z',
      shpAsOf: '2026-12-16',
    });
    expect(ds.summary.activeCount).toBe(1);
    expect(ds.summary.zoneCounts.DOUBLE_CROWD).toBe(1);
    expect(ds.rows[0].mtfPctPub).toBe(13.1);
    expect(ds.suddenSurges[0].symbol).toBe('RATNAVEER');

    const html = renderMtfRiskHtml(ds);
    expect(html).toContain('India MTF × Retail Risk Tracker');
    expect(html).toContain('TRUE RETAIL ≤2L');
    expect(html).toContain('MTF % PUBLIC ▼');
    expect(html).toContain("sortKey: 'mtfPctPub'");
    expect(ds.summary.medianMtfPctFf).toBe(13.9);
    expect(ds.summary.medianTrueRetail).toBe(19.5);
    expect(ds.summary.p90MtfPctPub).toBe(13.1);
    expect(html).toContain('RATNAVEER');
    expect(html).not.toContain('NIFTYBEES');
  });

  test('loadScreenerWithCache returns cached data without calling client on same day', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const fakeStorage = {
      map: new Map([
        [
          'cache/mtf-risk-screener-latest.json',
          {
            fetchedDate: today,
            asOfDate: '2026-12-21',
            data: { all_stocks: [{ symbol: 'ABC', date: '2026-12-21' }], sudden_changes: [] },
          },
        ],
      ]),
      readJson(k) {
        return this.map.get(k) || null;
      },
      async saveJson(k, v) {
        this.map.set(k, v);
      },
    };
    const mockClient = {
      getScreenerData: jest.fn(),
    };
    const res = await loadScreenerWithCache(fakeStorage, { mtfClient: mockClient });
    expect(res.cacheHit).toBe(true);
    expect(res.asOfDate).toBe('2026-12-21');
    expect(mockClient.getScreenerData).not.toHaveBeenCalled();

    mockClient.getScreenerData.mockResolvedValue({
      all_stocks: [{ symbol: 'XYZ', date: '2026-12-22' }],
      sudden_changes: [],
    });
    const forced = await loadScreenerWithCache(fakeStorage, { force: true, mtfClient: mockClient });
    expect(forced.cacheHit).toBe(false);
    expect(mockClient.getScreenerData).toHaveBeenCalledTimes(1);
    expect(forced.asOfDate).toBe('2026-12-22');
  });

  test('saveMtfRiskZones, loadMtfRiskZones, and getMtfRiskForTicker round-trip non-SAFE zones', async () => {
    const store = new Map();
    const fakeStorage = {
      readJson: (k) => store.get(k) || null,
      saveJson: async (k, v) => {
        store.set(k, v);
      },
    };
    const dataset = {
      summary: { asOfDate: '2026-12-21', generatedAt: '2026-12-23T10:30:00Z' },
      rows: [
        {
          symbol: 'TFCILTD',
          zone: 'DOUBLE_CROWD',
          mtfPctMcap: 10.55,
          mtfCr: 763,
          broadPub: 86.4,
          prom1Y: 0,
          dtc: 6.5,
          flags: ['Pub≥40%'],
        },
        {
          symbol: 'INFY',
          zone: 'SAFE',
          mtfPctMcap: 0.1,
          mtfCr: 50,
          broadPub: 15,
          prom1Y: 0,
          dtc: 0.2,
          flags: [],
        },
      ],
    };
    await saveMtfRiskZones(fakeStorage, dataset);
    const loaded = loadMtfRiskZones(fakeStorage);
    expect(loaded.asOfDate).toBe('2026-12-21');
    expect(getMtfRiskForTicker('NSE:TFCILTD', loaded)).toMatchObject({
      zone: 'DOUBLE_CROWD',
      mtfPctMcap: 10.55,
      asOfDate: '2026-12-21',
    });
    expect(getMtfRiskForTicker('NSE:INFY', loaded)).toBeNull();
  });

  test('mtfRiskXbrlShp splits date windows, selects 1Y horizon, and caches XML filings', async () => {
    const wins = dateWindows('2025-01-01', '2026-06-30', 175);
    expect(wins.length).toBeGreaterThanOrEqual(3);

    const h = selectHorizonFilings([
      { url: '/f3.xml', xbrldate: '2026-10-15T10:00:00' },
      { url: '/f2.xml', xbrldate: '2026-07-15T10:00:00' },
      { url: '/f1.xml', xbrldate: '2025-10-18T10:00:00' },
    ]);
    expect(h.latest.url).toBe('/f3.xml');
    expect(h.prevQ.url).toBe('/f2.xml');
    expect(h.yearAgo.url).toBe('/f1.xml');

    const shpXml = (prom, pub, ret) => `<xbrli:xbrl>
      <in-capmkt:DateOfReport contextRef="OneD">2026-09-30</in-capmkt:DateOfReport>
      <in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="ShareholdingPattern_ContextI" unitRef="pure">1</in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares>
      <in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="ShareholdingOfPromoterAndPromoterGroup_ContextI" unitRef="pure">${prom}</in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares>
      <in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="PublicShareholding_ContextI" unitRef="pure">${pub}</in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares>
      <in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="ResidentIndividualShareholdersHoldingNominalShareCapitalUpToRsTwoLakh_ContextI" unitRef="pure">${ret}</in-capmkt:ShareholdingAsAPercentageOfTotalNumberOfShares>
    </xbrli:xbrl>`;

    const store = new Map();
    const fakeStorage = {
      readJson: (k) => store.get(k) || null,
      saveJson: async (k, v) => {
        store.set(k, v);
      },
    };
    const mockBse = {
      getXbrlFilings: jest.fn(async () => [
        { scripcode: 500325, xbrlurl: '/XBRL1/rel_new.xml', xbrldate: '2026-10-15T10:00:00' },
        { scripcode: 500325, xbrlurl: '/XBRL1/rel_1y.xml', xbrldate: '2025-10-15T10:00:00' },
      ]),
      fetchXbrlFile: jest.fn(async (u) =>
        u.includes('new') ? shpXml(0.5, 0.5, 0.12) : shpXml(0.54, 0.46, 0.1)
      ),
    };

    const mockNse = { getShareholdingFilings: jest.fn(async () => []) };

    const first = await loadXbrlShareholdingWithCache(fakeStorage, ['RELIANCE'], {
      today: '2026-12-23',
      bseClient: mockBse,
      nseClient: mockNse,
      log: () => {},
    });
    expect(first.fetchedCount).toBe(2);
    expect(first.rows[0].trueRetail).toBe(12);
    expect(first.rows[0].changePromoter1Y).toBe(-4);

    const second = await loadXbrlShareholdingWithCache(fakeStorage, ['RELIANCE'], {
      today: '2026-12-23',
      bseClient: mockBse,
      nseClient: mockNse,
      log: () => {},
    });
    expect(second.cacheHit).toBe(true);
    expect(mockBse.fetchXbrlFile).toHaveBeenCalledTimes(2);
  });
});
