'use strict';

const { parseFiiDii } = require('../src/clients/NseClient');
const {
  parseScannerResponse,
  parsePerformanceResponse,
  parseUsScanResponse,
  US_SCAN_COLUMNS,
  PERF_COLUMNS,
  MACRO_TICKERS,
  TradingViewClient,
} = require('../src/clients/TradingViewClient');

describe('parseFiiDii', () => {
  const rows = [
    {
      buyValue: '15626.53',
      category: 'DII',
      date: '09-Oct-2026',
      netValue: '4743.26',
      sellValue: '10883.27',
    },
    {
      buyValue: '10373.99',
      category: 'FII/FPI',
      date: '09-Oct-2026',
      netValue: '-3568.9',
      sellValue: '13942.89',
    },
  ];
  test('normalises strings to numbers and ISO date', () => {
    expect(parseFiiDii(rows)).toEqual({
      date: '2026-10-09',
      fii: { buy: 10373.99, sell: 13942.89, net: -3568.9 },
      dii: { buy: 15626.53, sell: 10883.27, net: 4743.26 },
    });
  });
  test('returns null for malformed / incomplete payloads', () => {
    expect(parseFiiDii(null)).toBeNull();
    expect(parseFiiDii([rows[0]])).toBeNull();
  });
});

describe('TradingView parser + client', () => {
  const payload = {
    totalCount: 2,
    data: [
      { s: 'TVC:US10Y', d: ['US10Y', 5.253, 0.34, 'United States 10 Year Government Bonds Yield'] },
      { s: 'BAD:X', d: ['X', null, null, 'no price'] },
    ],
  };
  test('parseScannerResponse skips rows without a numeric price', () => {
    const q = parseScannerResponse(payload);
    expect(Object.keys(q)).toEqual(['TVC:US10Y']);
    expect(q['TVC:US10Y'].price).toBe(5.253);
  });
  test('getMacroSnapshot maps names and returns null for missing tickers', async () => {
    const http = { post: jest.fn().mockResolvedValue({ data: payload }) };
    const snap = await new TradingViewClient({ http }).getMacroSnapshot();
    expect(snap.us10y.price).toBe(5.253);
    expect(snap.brent).toBeNull();
    expect(Object.keys(snap)).toEqual(Object.keys(MACRO_TICKERS));
  });
});

describe('TradingView getPerformance', () => {
  const payload = {
    totalCount: 2,
    data: [
      {
        s: 'MCX:COPPER1!',
        d: [
          'COPPER1!',
          1411.25,
          -0.39,
          3.0,
          7.1,
          11.3,
          40.9,
          1409.4,
          1392.5,
          1354.7,
          'Copper Futures',
        ],
      },
      { s: 'BAD:Y', d: ['Y', null, null, null, null, null, null, null, null, null, 'no price'] },
    ],
  };
  test('parsePerformanceResponse maps positional columns and drops priceless rows', () => {
    const q = parsePerformanceResponse(payload);
    expect(Object.keys(q)).toEqual(['MCX:COPPER1!']);
    expect(q['MCX:COPPER1!']).toMatchObject({
      price: 1411.25,
      perf3M: 7.1,
      sma50: 1392.5,
      sma100: 1354.7,
    });
  });
  test('getPerformance posts PERF_COLUMNS to the global scanner', async () => {
    const http = { post: jest.fn().mockResolvedValue({ data: payload }) };
    const q = await new TradingViewClient({ http }).getPerformance(['MCX:COPPER1!']);
    expect(http.post.mock.calls[0][1].columns).toEqual([...PERF_COLUMNS]);
    expect(q['MCX:COPPER1!'].perf1Y).toBe(40.9);
  });
});

describe('TradingViewClient US scan', () => {
  test('parseUsScanResponse maps positional columns and keeps response order', () => {
    const data = {
      data: [
        {
          s: 'NASDAQ:APP',
          d: [
            'APP',
            'AppLovin Corporation',
            358.31,
            31.85,
            38.8,
            1.19e11,
            'Technology Services',
            'Packaged Software',
          ],
        },
        { s: 'NYSE:XYZ', d: ['XYZ', '', 10, null, 'bad', 2e9, null, ''] },
        { s: 'NYSE:NOSYM', d: [null, 'x'] },
      ],
    };
    const out = parseUsScanResponse(data);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      ticker: 'NASDAQ:APP',
      symbol: 'APP',
      exchange: 'NASDAQ',
      name: 'AppLovin Corporation',
      price: 358.31,
      change1D: 31.85,
      perf1W: 38.8,
      mcapUsd: 1.19e11,
      sector: 'Technology Services',
      industry: 'Packaged Software',
    });
    expect(out[1]).toMatchObject({
      name: 'XYZ',
      change1D: null,
      perf1W: null,
      sector: null,
      industry: null,
    });
  });

  test('parseUsScanResponse tolerates empty / malformed payloads', () => {
    expect(parseUsScanResponse(null)).toEqual([]);
    expect(parseUsScanResponse({})).toEqual([]);
  });

  test('scanUS posts to the america route with filters, sort and range', async () => {
    const post = jest.fn().mockResolvedValue({ data: { data: [] } });
    const c = new TradingViewClient({ http: { post } });
    await c.scanUS({ minMarketCapUsd: 5e9, sortBy: 'Perf.W', limit: 25 });
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('https://scanner.tradingview.com/america/scan');
    expect(body.columns).toEqual(US_SCAN_COLUMNS);
    expect(body.sort).toEqual({ sortBy: 'Perf.W', sortOrder: 'desc' });
    expect(body.range).toEqual([0, 25]);
    expect(body.filter).toEqual(
      expect.arrayContaining([
        { left: 'market_cap_basic', operation: 'greater', right: 5e9 },
        { left: 'Perf.W', operation: 'greater', right: 0 },
        { left: 'is_primary', operation: 'equal', right: true },
      ])
    );
  });

  test('getBenchmarkReturns returns numbers or null when the ticker is missing', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ data: { data: [{ s: 'AMEX:SPY', d: ['SPY', -4.4, -4.65] }] } })
      .mockResolvedValueOnce({ data: { data: [] } });
    const c = new TradingViewClient({ http: { post } });
    expect(await c.getBenchmarkReturns()).toEqual({
      ticker: 'AMEX:SPY',
      change1D: -4.4,
      perf1W: -4.65,
    });
    expect(await c.getBenchmarkReturns()).toBeNull();
  });
});
