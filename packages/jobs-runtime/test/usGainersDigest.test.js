'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  PERIODS,
  usTradingDate,
  countBy,
  updateStreaks,
  countTableHtml,
  topGainersTableHtml,
  main,
} = require('../usGainersDigest');

const row = (symbol, change1D, industry, sector = 'Tech', mcapUsd = 2e9) => ({
  ticker: `NASDAQ:${symbol}`,
  symbol,
  exchange: 'NASDAQ',
  name: `${symbol} Inc`,
  price: 10,
  change1D,
  perf1W: change1D * 2,
  mcapUsd,
  sector,
  industry,
});

describe('usTradingDate', () => {
  test('uses US/Eastern, not UTC/IST (Saturday 03:00 IST run is still Friday in New York)', () => {
    expect(usTradingDate(new Date('2026-11-06T21:30:00Z'))).toBe('2026-11-06'); // Sat 03:00 IST
    expect(usTradingDate(new Date('2026-11-07T02:00:00Z'))).toBe('2026-11-06'); // 9pm ET Friday
  });
});

describe('countBy', () => {
  test('sorts by count desc then name; skips empty keys', () => {
    const rows = [row('A', 1, 'X'), row('B', 1, 'Y'), row('C', 1, 'Y'), row('D', 1, null)];
    expect(countBy(rows, 'industry')).toEqual([
      { name: 'Y', count: 2 },
      { name: 'X', count: 1 },
    ]);
  });
});

describe('updateStreaks', () => {
  const counts = (o) => Object.entries(o).map(([name, count]) => ({ name, count }));
  test('first run starts streaks at 1; second day increments; dropped names reset', () => {
    const day1 = updateStreaks(null, {
      industries: counts({ A: 5, B: 3 }),
      sectors: counts({ S: 8 }),
      isoDate: '2026-11-04',
    });
    expect(day1.updated).toBe(true);
    expect(day1.cache.industryStreaks).toEqual({ A: 1, B: 1 });
    const day2 = updateStreaks(day1.cache, {
      industries: counts({ A: 4, C: 2 }),
      sectors: counts({ S: 6 }),
      isoDate: '2026-11-05',
    });
    expect(day2.cache.industryStreaks).toEqual({ A: 2, C: 1 });
    expect(day2.cache.industryStreakScores).toEqual({ A: 9, C: 2 });
  });
  test('same data date is a no-op unless forced', () => {
    const args = { industries: counts({ A: 1 }), sectors: counts({ S: 1 }), isoDate: '2026-11-04' };
    const first = updateStreaks(null, args);
    expect(updateStreaks(first.cache, args).updated).toBe(false);
    expect(updateStreaks(first.cache, { ...args, force: true }).cache.industryStreaks.A).toBe(2);
  });
  test('only the top 5 get a streak', () => {
    const six = counts({ a: 6, b: 5, c: 4, d: 3, e: 2, f: 1 });
    const { cache } = updateStreaks(null, { industries: six, sectors: six, isoDate: 'd' });
    expect(Object.keys(cache.industryStreaks)).toHaveLength(5);
  });
});

describe('HTML builders', () => {
  test('countTableHtml escapes names and defaults streak to 1', () => {
    const html = countTableHtml('T', [{ name: 'R&D', count: 3 }], {}, {});
    expect(html).toContain('R&amp;D');
    expect(html).toContain('>1<');
  });
  test('topGainersTableHtml shows RS vs benchmark, TradingView link, mcap in $B', () => {
    const html = topGainersTableHtml(
      [row('APP', 31.85, 'Packaged Software', 'Tech', 1.2e11)],
      PERIODS.daily,
      -4.4
    );
    expect(html).toContain('https://www.tradingview.com/symbols/NASDAQ-APP/');
    expect(html).toContain('+31.85%');
    expect(html).toContain('+36.25%'); // 31.85 - (-4.4)
    expect(html).toContain('120.0');
  });
  test('missing benchmark shows "-" for RS; empty rows render nothing', () => {
    expect(topGainersTableHtml([row('A', 5, 'X')], PERIODS.daily, null)).toContain('>-<');
    expect(topGainersTableHtml([], PERIODS.daily, 1)).toBe('');
  });
});

describe('main (injected client, no email)', () => {
  let log;
  let tmpRoot;
  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'usgd-'));
    jest.spyOn(require('../lib/db'), 'cachePath').mockImplementation((n) => path.join(tmpRoot, n));
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test('daily run builds index gains from the injected rows and passes period sort to the client', async () => {
    const scanUS = jest
      .fn()
      .mockResolvedValue([
        row('A', 30, 'Software'),
        row('B', 20, 'Software'),
        row('C', 10, 'Biotech'),
      ]);
    const client = {
      scanUS,
      getBenchmarkReturns: jest
        .fn()
        .mockResolvedValue({ ticker: 'AMEX:SPY', change1D: -1, perf1W: 2 }),
    };
    const out = await main({ period: 'daily', jobName: 't', noEmail: true, client });
    expect(scanUS).toHaveBeenCalledWith(expect.objectContaining({ sortBy: 'change', limit: 100 }));
    expect(out.totalGainers).toBe(3);
    expect(out.indexGains[0].industry).toBe('Software');
    expect(out.email.reason).toBe('--no-email');
    expect(log).toHaveBeenCalled();
  });

  test('empty scan sets a failing exit code and sends nothing', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const client = {
      scanUS: jest.fn().mockResolvedValue([]),
      getBenchmarkReturns: jest.fn().mockResolvedValue(null),
    };
    const prev = process.exitCode;
    expect(await main({ period: 'weekly', jobName: 't', noEmail: false, client })).toBeNull();
    expect(process.exitCode).toBe(1);
    process.exitCode = prev;
    expect(err).toHaveBeenCalled();
  });

  test('rejects an unknown period', async () => {
    await expect(main({ period: 'monthly', jobName: 't' })).rejects.toThrow(/--period/);
  });
});
