'use strict';

const {
  computeIndexGains,
  indexGainsTableHtml,
  extractStockscansGainers,
  weightedReturn,
} = require('../lib/indexGains');

const g = (name, returnPct, mcap, industry) => ({ name, returnPct, mcap, industry });

describe('weightedReturn', () => {
  test('weights by market cap', () => {
    expect(weightedReturn([g('a', 10, 300), g('b', 20, 100)])).toBeCloseTo(12.5, 10);
  });
  test('falls back to equal weights when no usable mcap', () => {
    expect(weightedReturn([g('a', 10, null), g('b', 20, 0)])).toBeCloseTo(15, 10);
  });
});

describe('computeIndexGains', () => {
  test('top N is by RETURN (not market cap) within the industry', () => {
    const rows = [
      g('bigcap-low', 5, 1_000_000, 'Tech'),
      g('small-high', 30, 10, 'Tech'),
      g('mid', 20, 10, 'Tech'),
    ];
    const [tech] = computeIndexGains(rows);
    expect(tech.gains[1]).toBeCloseTo(30, 10);
    expect(tech.gains[3]).toBeCloseTo((5 * 1_000_000 + 30 * 10 + 20 * 10) / 1_000_020, 6);
    expect(tech.members).toBe(3);
  });

  test('only the top-100 gainers form the universe (rest of the industry is excluded)', () => {
    const rows = [];
    for (let i = 0; i < 100; i++) rows.push(g(`hi${i}`, 50 - i * 0.1, 100, 'A'));
    rows.push(g('laggard', 1, 1e9, 'B')); // 101st by return -> excluded entirely
    const res = computeIndexGains(rows);
    expect(res.map((r) => r.industry)).toEqual(['A']);
    expect(res[0].members).toBe(100);
  });

  test('N larger than members repeats the all-members value', () => {
    const [r] = computeIndexGains([g('x', 10, 5, 'Solo')]);
    expect([r.gains[1], r.gains[3], r.gains[5], r.gains[10]]).toEqual([10, 10, 10, 10]);
  });

  test('sorts industries by the sort level desc, then members desc', () => {
    const rows = [
      g('a', 10, 1, 'Low'),
      g('b', 40, 1, 'High'),
      g('c', 10, 1, 'Low2'),
      g('d', 10, 1, 'Low2'),
    ];
    expect(computeIndexGains(rows).map((r) => r.industry)).toEqual(['High', 'Low2', 'Low']);
  });

  test('ignores rows without finite return or industry; tolerates null/empty input', () => {
    const rows = [
      g('a', null, 1, 'X'),
      g('b', NaN, 1, 'X'),
      g('c', 5, 1, null),
      g('d', 5, 1, '  '),
    ];
    expect(computeIndexGains(rows)).toEqual([]);
    expect(computeIndexGains(null)).toEqual([]);
    expect(computeIndexGains([])).toEqual([]);
  });

  test('ties on return break by market cap desc deterministically', () => {
    const [r] = computeIndexGains([g('small', 10, 1, 'T'), g('big', 10, 100, 'T')], {
      levels: [1],
    });
    expect(r.gains[1]).toBe(10);
  });

  test('negative returns are kept (weak days)', () => {
    const [r] = computeIndexGains([g('a', -1, 10, 'T'), g('b', -3, 10, 'T')]);
    expect(r.gains[1]).toBe(-1);
    expect(r.gains[3]).toBeCloseTo(-2, 10);
  });
});

describe('indexGainsTableHtml', () => {
  test('empty input renders nothing', () => {
    expect(indexGainsTableHtml([])).toBe('');
    expect(indexGainsTableHtml(null)).toBe('');
  });
  test('renders headers, signed percents, greys N > members, escapes industry', () => {
    const html = indexGainsTableHtml(computeIndexGains([g('a', 12.345, 5, 'R&D <x>')]));
    expect(html).toContain('Top 10');
    expect(html).toContain('+12.35%');
    expect(html).toContain('R&amp;D &lt;x&gt;');
    expect(html).toContain('color:#aaa'); // top3/5/10 > 1 member
  });
  test('honours limit and custom industry renderer', () => {
    const res = computeIndexGains([g('a', 3, 1, 'I1'), g('b', 2, 1, 'I2'), g('c', 1, 1, 'I3')]);
    const html = indexGainsTableHtml(res, { limit: 2, renderIndustry: (n) => `<b>${n}</b>` });
    expect(html).toContain('<b>I1</b>');
    expect(html).not.toContain('I3');
  });
});

describe('extractStockscansGainers', () => {
  const header = ['companyId', 'Name', 'Sector', 'Market Capitalization', 'Returns 1D'];
  test('maps columns case-insensitively; Sector doubles as industry', () => {
    const out = extractStockscansGainers(
      header,
      [['NSE:ABC', 'Abc Ltd', 'Banks', '1500.5', '6.2']],
      'returns 1d'
    );
    expect(out).toEqual([
      {
        companyId: 'NSE:ABC',
        name: 'Abc Ltd',
        returnPct: 6.2,
        mcap: 1500.5,
        industry: 'Banks',
        sector: 'Banks',
      },
    ]);
  });
  test('missing return column yields null returns instead of throwing', () => {
    const out = extractStockscansGainers(
      header,
      [['NSE:ABC', 'Abc', 'Banks', '1', '2']],
      'Returns 1W'
    );
    expect(out[0].returnPct).toBeNull();
  });
  test('blank/non-numeric cells become null', () => {
    const out = extractStockscansGainers(header, [['NSE:A', 'A', 'S', '', 'n/a']], 'Returns 1D');
    expect(out[0].mcap).toBeNull();
    expect(out[0].returnPct).toBeNull();
  });
});
