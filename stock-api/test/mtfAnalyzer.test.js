'use strict';

const { parseNseMtfCsv } = require('../src/clients/NseClient');
const { parseBseMtfCsv } = require('../src/clients/BseClient');
const { MtfTradingClient, parseMtfTradingPayload } = require('../src/clients/MtfTradingClient');
const {
  mergeMtfSeries,
  classifyMtfRisk,
  computeMtfMetrics,
  analyzeMtfSymbol,
} = require('../src/analyzers/mtfAnalyzer');

test('parseNseMtfCsv parses valid rows including commas in name', () => {
  const csv = [
    'Symbol,Name,Qty Fin by all the members(No.of Shares),Amt Fin by all the members(Rs. In Lakhs)',
    'IVALUE,IVALUE INFOSOLUTIONS LTD,1859819,5427.81',
    'ACME,ACME, INDIA LTD,1000,25.50',
    'BAD,MISSING',
  ].join('\n');
  const rows = parseNseMtfCsv(csv);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual({
    symbol: 'IVALUE',
    name: 'IVALUE INFOSOLUTIONS LTD',
    qty: 1859819,
    amtLakhs: 5427.81,
    amtCr: 54.28,
  });
  expect(rows[1].symbol).toBe('ACME');
  expect(rows[1].name).toBe('ACME, INDIA LTD');
});

test('parseBseMtfCsv parses headerless rows and skips malformed/HTML lines', () => {
  const csv = [
    'IVALUE INFOSOLUTIONS LIMITED,INE056801025,29844,87.75',
    'FOO, BAR LTD,INE000000001,100,1.23',
    'Name,ISIN,Qty,Amount',
  ].join('\n');
  const rows = parseBseMtfCsv(csv);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual({
    name: 'IVALUE INFOSOLUTIONS LIMITED',
    isin: 'INE056801025',
    qty: 29844,
    amtLakhs: 87.75,
    amtCr: 0.88,
  });
  expect(rows[1].isin).toBe('INE000000001');
});

test('MtfTradingClient parses positional payloads and returns null on 404', async () => {
  const payload = {
    fields: ['date', 'amount_financed', 'qty_financed', 'avg_price', 'close'],
    data: [
      ['2026-12-11', 5427.81, 1859819, 0, 286.03],
      ['2026-12-10', 4726.04, 1620148, 0, 291.57],
    ],
  };
  expect(parseMtfTradingPayload(payload).map((r) => r.date)).toEqual(['2026-12-10', '2026-12-11']);

  const http = {
    get: async (url) => {
      if (url.includes('NSE_IVALUE.json')) return { data: payload };
      const err = new Error('not found');
      err.response = { status: 404 };
      throw err;
    },
  };
  const client = new MtfTradingClient({ http });
  const rows = await client.getStockSeries('nse', 'IVALUE-BE');
  expect(rows).toHaveLength(2);
  expect(await client.getStockSeries('NSE', 'UNKNOWN')).toBeNull();
});

test('mergeMtfSeries holds partial-exchange dates out of combined series', () => {
  const { series, pendingDates } = mergeMtfSeries({
    nseHistory: [{ date: '2026-12-15', amtLakhs: 3609.32, qty: 1232960, close: 298.71 }],
    bseHistory: [{ date: '2026-12-15', amtLakhs: 100.17, qty: 33916, close: 298.71 }],
    officialDays: [
      {
        date: '2026-12-16',
        nse: { amtLakhs: 3577.54, qty: 1225108 },
        bse: { amtLakhs: 115.33, qty: 39205 },
        close: 286.37,
      },
      {
        date: '2026-12-17',
        nse: null,
        bse: { amtLakhs: 120, qty: 40000 },
        close: 293.74,
      },
    ],
  });
  expect(series).toHaveLength(2);
  expect(series[1]).toMatchObject({
    date: '2026-12-16',
    totalCr: 36.93,
    totalQty: 1264313,
    source: 'exchange',
  });
  expect(pendingDates).toEqual([
    {
      date: '2026-12-17',
      nsePublished: false,
      bsePublished: true,
      nseCr: null,
      bseCr: 1.2,
      nseQty: null,
      bseQty: 40000,
      close: 293.74,
    },
  ]);
});

test('classifyMtfRisk flags CRITICAL overhang and NO_DATA properly', () => {
  expect(classifyMtfRisk({ totalCr: null }).riskBand).toBe('NO_DATA');
  const crit = classifyMtfRisk({
    totalCr: 395.86,
    daysToUnwind: 1.52,
    vsPeak60Pct: 0,
    q60dPct: 188.3,
    ret60dPct: 57.6,
    caFlag: false,
  });
  expect(crit.riskBand).toBe('CRITICAL');
  expect(crit.riskFlags).toContain('large-book>=100Cr');
  expect(crit.riskFlags).toContain('near-60d-mtf-peak');

  const highDays = classifyMtfRisk({
    totalCr: 24.02,
    daysToUnwind: 17.66,
    vsPeak60Pct: -4.8,
    q60dPct: 55.1,
    ret60dPct: -13.1,
    caFlag: false,
  });
  expect(highDays.riskBand).toBe('CRITICAL');
  expect(highDays.riskFlags).toContain('high-days-to-unwind>=5d');
});

test('computeMtfMetrics detects CA discontinuity and calculates daysToUnwind', () => {
  const series = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    nseCr: 100,
    bseCr: 0,
    totalCr: 100,
    nseQty: 100000 + i * 1000,
    bseQty: 0,
    totalQty: 100000 + i * 1000,
    close: 100,
    source: 'mtf.trading',
  }));
  const candles = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    close: i === 24 ? 50 : 100,
    high: 105,
    prevClose: i === 24 ? 50 : 100, // mismatch vs prior close 100 triggers caFlag
    totalTradedValue: 25e7, // ₹25 Cr/day
  }));
  const summary = computeMtfMetrics('TEST', series, candles);
  expect(summary.daysToUnwind).toBe(4);
  expect(summary.caFlag).toBe(true);
  expect(summary.riskFlags).toContain('ca-discontinuity-in-10d');
});

test('analyzeMtfSymbol orchestrates clients offline with dailyCache reuse', async () => {
  let nseCalls = 0;
  const mtfTrading = {
    getStockSeries: async (ex) =>
      ex === 'NSE'
        ? [{ date: '2026-12-15', amtLakhs: 1000, qty: 10000, close: 100 }]
        : [{ date: '2026-12-15', amtLakhs: 100, qty: 1000, close: 100 }],
  };
  const nse = {
    getHistoricalOhlcv: async () => [
      { date: '2026-12-15', close: 100, high: 102, prevClose: 99, totalTradedValue: 10e7 },
      { date: '2026-12-16', close: 105, high: 106, prevClose: 100, totalTradedValue: 10e7 },
    ],
    getDailyMtf: async () => {
      nseCalls += 1;
      return [{ symbol: 'FOO', name: 'Foo Ltd', qty: 11000, amtLakhs: 1100, amtCr: 11 }];
    },
  };
  const bse = {
    getDailyMtf: async () => [{ name: 'Foo Ltd', isin: 'INE000000001', qty: 1200, amtLakhs: 120 }],
  };
  const dailyCache = new Map();
  const indexCache = { 'NSE:FOO': { isin: 'INE000000001' } };
  const r1 = await analyzeMtfSymbol('FOO', {
    mtfTrading,
    nse,
    bse,
    extraDates: ['2026-12-16'],
    indexCache,
    dailyCache,
  });
  await analyzeMtfSymbol('FOO', {
    mtfTrading,
    nse,
    bse,
    extraDates: ['2026-12-16'],
    indexCache,
    dailyCache,
  });
  expect(nseCalls).toBe(1);
  expect(r1.summary.totalCr).toBe(12.2);
  expect(r1.summary.totalQty).toBe(12200);
  expect(r1.summary.daysToUnwind).toBe(1.22);
});
