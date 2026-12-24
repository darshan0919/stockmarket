'use strict';

const { aggregateWeeklyReports, formatWeeklyEmail } = require('../taEntryWeeklyDigest');

describe('taEntryWeeklyDigest', () => {
  test('aggregateWeeklyReports counts regime mix and ranks repeat ENTER/PILOT leaders', () => {
    const summary = aggregateWeeklyReports([
      {
        date: '2026-12-09',
        regime: { gate: 'YELLOW' },
        enter: [{ companyId: 'NSE:AAA', activeTactics: ['E1'], gate4: { slPct: 4.5 } }],
        pilot: [{ companyId: 'NSE:BBB', activeTactics: ['E6'], gate4: { slPct: 2.0 } }],
      },
      {
        date: '2026-12-10',
        regime: { gate: 'GREEN' },
        enter: [
          { companyId: 'NSE:AAA', activeTactics: ['E1', 'E4'], gate4: { slPct: 3.8 } },
          { companyId: 'NSE:CCC', activeTactics: ['E1'], gate4: { slPct: 5.0 } },
        ],
        pilot: [],
      },
    ]);
    expect(summary.days).toBe(2);
    expect(summary.regimeMix).toEqual({ GREEN: 1, YELLOW: 1, RED: 0 });
    expect(summary.repeats.map((r) => r.companyId)).toEqual(['NSE:AAA', 'NSE:CCC', 'NSE:BBB']);
    expect(summary.repeats[0].enterDays).toBe(2);
    expect(summary.repeats[0].latest.activeTactics).toEqual(['E1', 'E4']);
  });

  test('formatWeeklyEmail renders subject and table rows safely', () => {
    const summary = aggregateWeeklyReports([
      {
        date: '2026-12-11',
        regime: { gate: 'GREEN' },
        enter: [
          {
            companyId: 'NSE:TEST',
            activeTactics: ['E1'],
            close: 120,
            gate1: { rsi14: 61 },
            gate2: { vduRatio: 0.7 },
            gate4: { slPrice: 114, slPct: 5.0, positionSizePct: 20 },
          },
        ],
        pilot: [],
      },
    ]);
    const email = formatWeeklyEmail({
      asOfDate: '2026-12-11',
      sinceDate: '2026-12-04',
      source: 'live snapshot fallback',
      summary,
      currentRegime: { gate: 'GREEN', note: 'Constructive' },
    });
    expect(email.subject).toContain('TA Entry Weekly');
    expect(email.subject).toContain('GREEN');
    expect(email.html).toContain('https://www.stockscans.in/company/NSE%3ATEST');
    expect(email.html).toContain('>TEST<');
    expect(email.html).toContain('1E / 0P');
  });
});
