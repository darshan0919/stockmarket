'use strict';

const {
  parseWatchlistTableRows,
  computeEma9Proximity,
  extractRegulatoryAnnouncements,
  evaluateWatchlistDaily,
  buildMomentumWatchlistEmailHtml,
} = require('../lib/momentumWatchlistMonitor');

function makeBars(closes, startDate = '2026-12-01') {
  const base = Date.parse(`${startDate}T00:00:00Z`);
  return closes.map((c, idx) => {
    const d = new Date(base + idx * 86400000).toISOString().slice(0, 10);
    return [d, c, c, c, c, 10000];
  });
}

describe('momentumWatchlistMonitor', () => {
  test('parseWatchlistTableRows extracts companyId, name, close, returns', () => {
    const resp = {
      table: [
        ['companyId', 'Name', 'Market Capitalization', 'Close Price', 'Returns 1D'],
        ['NSE:AAA', 'AAA Ltd', 1500, 125.5, 4.2],
      ],
    };
    expect(parseWatchlistTableRows(resp)).toEqual([
      {
        companyId: 'NSE:AAA',
        name: 'AAA Ltd',
        mcapCr: 1500,
        close: 125.5,
        ret1d: 4.2,
        ret1w: null,
        ret1m: null,
      },
    ]);
  });

  test('computeEma9Proximity detects near 9EMA and below 9EMA', () => {
    const flat = makeBars([100, 100, 100, 100, 100, 100, 100, 100, 100, 101]);
    const r = computeEma9Proximity(flat, '2026-12-20', 2);
    expect(r.close).toBe(101);
    expect(r.ema9).toBe(100.2);
    expect(r.nearEma9).toBe(true);
    expect(r.belowEma9).toBe(false);
  });

  test('extractRegulatoryAnnouncements filters ASM/FnO/Circuit filings', () => {
    const map = extractRegulatoryAnnouncements(
      [
        {
          companyId: 'NSE:AAA',
          title: 'Inclusion in Long Term ASM Stage I',
          announcementDate: '2026-12-23',
        },
        { companyId: 'NSE:AAA', title: 'Board meeting outcome', announcementDate: '2026-12-23' },
        { companyId: 'NSE:BBB', title: 'Old ASM notice', announcementDate: '2026-12-10' },
      ],
      '2026-12-21'
    );
    expect(map.get('NSE:AAA')).toHaveLength(1);
    expect(map.has('NSE:BBB')).toBe(false);
  });

  test('evaluateWatchlistDaily detects MTF risk, circuit change, FnO/series change, and 9EMA', () => {
    const members = [
      { companyId: 'NSE:AAA', name: 'AAA Ltd', mcapCr: 2000, close: 100, ret1d: 5.0 },
      { companyId: 'NSE:BBB', name: 'BBB Ltd', mcapCr: 5000, close: 90, ret1d: -3.0 },
    ];
    const prevSnapshot = {
      'NSE:AAA': {
        band: '20',
        bandPct: 20,
        series: 'EQ',
        remarks: '-',
        isFno: false,
        mtfZone: 'SAFE',
      },
      'NSE:BBB': {
        band: '20',
        bandPct: 20,
        series: 'EQ',
        remarks: '-',
        isFno: true,
        mtfZone: 'SAFE',
      },
    };
    const secMap = new Map([
      ['AAA', { symbol: 'AAA', series: 'BE', band: '10', bandPct: 10, remarks: 'GSM STAGE - 0' }],
      ['BBB', { symbol: 'BBB', series: 'EQ', band: '20', bandPct: 20, remarks: '-' }],
    ]);
    const fnoSet = new Set(['AAA']); // AAA added to F&O, BBB removed from F&O
    const mtfZones = {
      asOfDate: '2026-12-23',
      zonesBySymbol: {
        AAA: { zone: 'DOUBLE_CROWD', mtfPctMcap: 6.2, flags: ['Pub>=40%'] },
      },
    };
    const ohlcvById = new Map([
      ['NSE:AAA', makeBars([95, 96, 97, 98, 99, 100, 101, 102, 103, 101])],
      ['NSE:BBB', makeBars([100, 100, 100, 100, 100, 100, 100, 100, 100, 90])],
    ]);
    const ttlStateById = new Map([['NSE:BBB', { addedDate: '2026-12-10', active: true }]]);

    const report = evaluateWatchlistDaily({
      members,
      prevSnapshot,
      secMap,
      fnoSet,
      mtfZones,
      ohlcvById,
      regAnnById: new Map(),
      ttlStateById,
      today: '2026-12-23',
      nearEmaPct: 2,
    });

    expect(report.summary.circuitChangesCount).toBe(1);
    expect(report.summary.categoryChangesCount).toBe(2);
    expect(report.summary.mtfHighRiskCount).toBe(1);
    expect(report.summary.removalDueCount).toBe(1);

    const aaa = report.rows.find((r) => r.companyId === 'NSE:AAA');
    expect(aaa.circuitChange).toBe('20% -> 10%');
    expect(aaa.fnoChange).toBe('Added to F&O');
    expect(aaa.seriesChange).toBe('EQ -> BE');
    expect(aaa.mtfEscalated).toBe(true);

    const bbb = report.rows.find((r) => r.companyId === 'NSE:BBB');
    expect(bbb.fnoChange).toBe('Removed from F&O');
    expect(bbb.removalDue).toBe(true);

    const html = buildMomentumWatchlistEmailHtml(report, {
      today: '2026-12-23',
      secListDate: '2026-12-23',
    });
    expect(html).toContain('Momentum Watchlist Daily Monitor');
    expect(html).toContain('20% -&gt; 10%');
    expect(html).toContain('Added to F&amp;O');
    expect(html).toContain('DOUBLE CROWD');
  });
});
