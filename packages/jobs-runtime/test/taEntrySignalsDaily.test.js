'use strict';

const {
  normalizeCandles,
  selectCandidatesFromLedger,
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

  test('selectCandidatesFromLedger separates market regime signals from E0/E1/E2 companies', () => {
    const { activeMarketSignals, candidateIds, sourceByTicker } = selectCandidatesFromLedger([
      { entityType: 'market', signalId: 'M2-weak-breadth' },
      { entityType: 'company', entityId: 'NSE:ABC', signalId: 'E1-base-breakout' },
      { entityType: 'company', entityId: 'NSE:ABC', signalId: 'E2-pullback' },
      { entityType: 'company', entityId: 'NSE:XYZ', signalId: 'V1-valuation-stretch' },
    ]);
    expect(activeMarketSignals).toEqual(['M2-weak-breadth']);
    expect([...candidateIds]).toEqual(['NSE:ABC']);
    expect(sourceByTicker.get('NSE:ABC')).toEqual(['E1-base-breakout', 'E2-pullback']);
  });

  test('bucketResults sorts ENTER by activeTactics desc then tighter SL first', () => {
    const buckets = bucketResults([
      { companyId: 'NSE:A', verdict: 'ENTER', activeTactics: ['E1'], gate4: { slPct: 6.0 } },
      { companyId: 'NSE:B', verdict: 'ENTER', activeTactics: ['E1', 'E4'], gate4: { slPct: 5.5 } },
      { companyId: 'NSE:C', verdict: 'ENTER', activeTactics: ['E1'], gate4: { slPct: 3.2 } },
      { companyId: 'NSE:D', verdict: 'PILOT', activeTactics: ['E6'], gate4: { slPct: 2.1 } },
    ]);
    expect(buckets.ENTER.map((r) => r.companyId)).toEqual(['NSE:B', 'NSE:C', 'NSE:A']);
    expect(buckets.PILOT.map((r) => r.companyId)).toEqual(['NSE:D']);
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

  test('formatTaEntryEmail renders subject and escaped HTML with playbook guardrails', () => {
    const buckets = bucketResults([
      {
        companyId: 'NSE:TEST',
        verdict: 'ENTER',
        activeTactics: ['E1', 'E4'],
        close: 250,
        gate1: { rsi14: 64 },
        gate2: { vduRatio: 0.62 },
        gate4: { slPrice: 240, slPct: 4.0, positionSizePct: 20, extEma21Pct: 3.5 },
      },
    ]);
    const email = formatTaEntryEmail({
      asOfDate: '2026-12-20',
      regime: { gate: 'YELLOW', note: 'Cautious regime' },
      buckets,
      evaluated: 10,
      universeLabel: 'signal-ledger',
    });
    expect(email.subject).toContain('YELLOW');
    expect(email.subject).toContain('ENTER 1');
    expect(email.html).toContain('NSE:TEST');
    expect(email.html).toContain('Day-3 time stop');
  });
});
