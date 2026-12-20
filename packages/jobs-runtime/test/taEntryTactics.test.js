'use strict';

const { sma, rsi, evaluateRegimeGate, evaluateFullEntry } = require('../lib/taEntryTactics');

/** Build deterministic ascending daily candles `[date, open, high, low, close, vol]`. */
function makeCandles(count, fn) {
  const out = [];
  const start = Date.parse('2025-01-01T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const d = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const { o, h, l, c, v } = fn(i);
    out.push([d, o, h, l, c, v]);
  }
  return out;
}

describe('taEntryTactics helpers', () => {
  test('sma computes rolling averages with leading nulls', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });

  test('rsi returns 100 on pure uptrend and leading nulls', () => {
    const vals = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
    const r = rsi(vals, 14);
    expect(r[13]).toBeNull();
    expect(r[19]).toBeCloseTo(100, 1);
  });

  test('evaluateRegimeGate maps M4->RED, M3/M2->YELLOW, else GREEN', () => {
    expect(evaluateRegimeGate(['M4-deep-correction']).gate).toBe('RED');
    expect(evaluateRegimeGate(['M3-weak-macro']).gate).toBe('YELLOW');
    expect(evaluateRegimeGate(['M2-weak-breadth']).gate).toBe('YELLOW');
    expect(evaluateRegimeGate([]).gate).toBe('GREEN');
  });
});

describe('evaluateFullEntry E1-E6 and risk math', () => {
  test('returns ok:false when fewer than 30 candles are supplied', () => {
    const res = evaluateFullEntry(
      makeCandles(10, () => ({ o: 100, h: 101, l: 99, c: 100, v: 1000 }))
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Insufficient candles/);
  });

  test('detects E4 Momentum Burst / EP on >=4% expansion with >=2x volume', () => {
    const candles = makeCandles(220, (i) => {
      if (i < 219) {
        const base = 100 + i * 0.05;
        return { o: base, h: base + 1, l: base - 1, c: base, v: 100000 };
      }
      // Pure expansion bar above prior high/EMA21: +6% close near high, 3x avg volume
      return { o: 112.5, h: 118, l: 112, c: 117.6, v: 300000 };
    });

    const res = evaluateFullEntry(candles, { rs: 92 }, []);
    expect(res.ok).toBe(true);
    expect(res.triggeredCodes).toContain('E4');
    const e4 = res.tactics.find((t) => t.code === 'E4');
    expect(e4.evidence.dayMovePct).toBeGreaterThanOrEqual(4);
    expect(e4.evidence.volRatio).toBeGreaterThanOrEqual(2);
    expect(e4.evidence.priorPriceNeglect).toBe(true);
    expect(e4.suggestedStop).toBe(112);
    expect(res.risk.hardCapPass).toBe(true);
    expect(res.risk.maxPosPctFor1PctRisk).toBeGreaterThan(0);
    expect(res.verdict).toBe('ENTER');
  });

  test('detects E3 Shakeout (undercut & reclaim) and E5 Gap-Up Continuation', () => {
    const candles = makeCandles(220, (i) => {
      const base = 100 + i * 0.2;
      if (i === 219) {
        // Undercuts recent lows/EMA21 and snaps back to close near high
        return { o: base - 1, h: base + 3, l: base - 6, c: base + 2.5, v: 150000 };
      }
      return { o: base, h: base + 1, l: base - 1, c: base, v: 100000 };
    });
    const res = evaluateFullEntry(candles, {}, []);
    expect(res.ok).toBe(true);
    expect(res.triggeredCodes).toContain('E3');

    const gapCandles = makeCandles(220, (i) => {
      const base = 100 + i * 0.2;
      if (i === 219) {
        // Opens +4% above prior high and holds
        return { o: base + 5, h: base + 8, l: base + 4.5, c: base + 7.5, v: 250000 };
      }
      return { o: base, h: base + 1, l: base - 1, c: base, v: 100000 };
    });
    const gapRes = evaluateFullEntry(gapCandles, {}, []);
    expect(gapRes.triggeredCodes).toContain('E5');
  });

  test('enforces RED regime stand-aside verdict even when tactic triggers', () => {
    const candles = makeCandles(220, (i) => {
      const base = 100 + i * 0.05;
      if (i === 219) return { o: 111.5, h: 118, l: 111, c: 117.6, v: 300000 };
      return { o: base, h: base + 1, l: base - 1, c: base, v: 100000 };
    });
    const res = evaluateFullEntry(candles, {}, ['M4-deep-correction']);
    expect(res.regime.gate).toBe('RED');
    expect(res.verdict).toBe('STAND-ASIDE-REGIME');
  });

  test('detects E6 Pilot / Anticipation on tight low-volume coil near rising EMA 21', () => {
    const candles = makeCandles(220, (i) => {
      if (i < 210) {
        const base = 100 + i * 0.25;
        return { o: base, h: base + 1.5, l: base - 1.5, c: base, v: 200000 };
      }
      // Last 10 days tight coil hugging rising EMA 21 from above with dry volume (0.4x)
      return { o: 152.5, h: 153.5, l: 152.0, c: 152.8, v: 80000 };
    });
    const res = evaluateFullEntry(candles, {}, []);
    expect(res.baseQuality.vduPass).toBe(true);
    expect(res.triggeredCodes).toContain('E6');
    expect(res.risk.primaryTactic).toBe('E6');
    expect(res.verdict).toBe('PILOT');
  });
});
