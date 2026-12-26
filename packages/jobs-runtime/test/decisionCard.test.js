'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

let tmpRoot;
let db;
let dc;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-test-'));
  process.env.DATA_V2_DIR = tmpRoot;
  jest.resetModules();
  db = require('../lib/db');
  dc = require('../decisionCard');
});

afterEach(() => {
  delete process.env.DATA_V2_DIR;
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('decisionCard', () => {
  test('buildDecisionCard caps at 5 items, prioritizes proven setups, and flags stale sinks', () => {
    const ledger = {
      a: {
        companyId: 'NSE:OTHER1',
        signalId: 'E1-base-breakout',
        state: 'entry-ready',
        lastSeen: '2026-12-24',
      },
      b: {
        companyId: 'NSE:MTF1',
        signalId: 'MTF-flush',
        state: 'entry-ready',
        lastSeen: '2026-12-20',
      },
      c: {
        companyId: 'NSE:PB1',
        signalId: 'E2-pullback',
        state: 'entry-ready',
        lastSeen: '2026-12-21',
      },
      d: {
        companyId: 'NSE:OTHER2',
        signalId: 'E1-base-breakout',
        state: 'entry-ready',
        lastSeen: '2026-12-23',
      },
      e: {
        companyId: 'NSE:OTHER3',
        signalId: 'E1-base-breakout',
        state: 'entry-ready',
        lastSeen: '2026-12-22',
      },
      f: {
        companyId: 'NSE:OTHER4',
        signalId: 'E1-base-breakout',
        state: 'entry-ready',
        lastSeen: '2026-12-19',
      },
    };
    fs.writeFileSync(path.join(tmpRoot, 'signal-ledger.json'), JSON.stringify(ledger));

    const card = dc.buildDecisionCard({ maxItems: 5, nowIso: '2026-12-25T05:00:00Z' });
    expect(card.items.length).toBe(5);
    expect(card.items[0].companyId).toBe('NSE:PB1');
    expect(card.items[1].companyId).toBe('NSE:MTF1');
    expect(card.items[0].provenSetup).toBe(true);
    const codes = card.bottleneckAlerts.map((a) => a.code);
    expect(codes).toContain('VALIDATION_STALE');
    expect(codes).toContain('THESES_UNDERUSED');
    expect(codes).toContain('REVIEWS_STALE');
  });

  test('detectBottlenecks flags stuck detected signal cohorts (>=25 rows >14d old)', () => {
    const nowMs = Date.parse('2026-12-25T00:00:00Z');
    const signals = Array.from({ length: 30 }, (_, i) => ({
      companyId: `NSE:CO${i}`,
      signalId: 'F1-eps-growth',
      state: 'detected',
      lastChecked: '2026-10-29',
    }));
    const alerts = dc.detectBottlenecks({
      nowMs,
      validations: [],
      theses: [],
      conversations: [],
      signals,
      pendingPropSummary: { total: 0, escalated: 0 },
      lastReviewEpoch: null,
    });
    expect(alerts.some((a) => a.code === 'STALE_SIGNAL_COHORT')).toBe(true);
  });

  test('applyDecision persists thesis version + signal_decision event with book guardrails', () => {
    const r1 = dc.applyDecision({
      companyId: 'nse:tcs',
      action: 'take',
      note: 'clean pullback',
      why: 'margin inflection + delivery-backed accumulation',
      stop: '3420',
      confidence: 70,
      premortem: 'US BFS spend delays',
    });
    expect(r1).toEqual({
      companyId: 'NSE:TCS',
      action: 'TAKE',
      thesisSignal: 'BUY',
      version: 1,
      why: 'margin inflection + delivery-backed accumulation',
      stop: '3420',
      confidence: 70,
      premortem: 'US BFS spend delays',
    });
    const r2 = dc.applyDecision({ companyId: 'NSE:TCS', action: 'SKIP', note: 'valuation' });
    expect(r2.version).toBe(2);
    const saved = db.get('theses', 'NSE:TCS');
    expect(saved.signal).toBe('AVOID');
    expect(saved.lastDecisionConfidence).toBe(70);
    expect(saved.lastDecisionStop).toBe('3420');
    const events = db.find('events', { type: 'signal_decision' });
    expect(events.length).toBe(2);
    expect(events.map((e) => e.action).sort()).toEqual(['SKIP', 'TAKE']);
    const takeEvt = events.find((e) => e.action === 'TAKE');
    expect(takeEvt.confidence).toBe(70);
    expect(takeEvt.why).toBe('margin inflection + delivery-backed accumulation');
    expect(takeEvt.premortem).toBe('US BFS spend delays');
  });

  test('applyDecision enforces --why and --stop on TAKE and bounds --confidence', () => {
    expect(() => dc.applyDecision({ companyId: 'BAD', action: 'TAKE' })).toThrow(/EXCH:SYMBOL/);
    expect(() => dc.applyDecision({ companyId: 'NSE:TCS', action: 'MAYBE' })).toThrow(/Invalid/);
    expect(() => dc.applyDecision({ companyId: 'NSE:TCS', action: 'TAKE', stop: '100' })).toThrow(
      /--why/
    );
    expect(() =>
      dc.applyDecision({ companyId: 'NSE:TCS', action: 'TAKE', why: 'catalyst' })
    ).toThrow(/--stop/);
    expect(() =>
      dc.applyDecision({
        companyId: 'NSE:TCS',
        action: 'WATCH',
        confidence: 150,
      })
    ).toThrow(/--confidence/);
    const longWhy = 'a'.repeat(220);
    const res = dc.applyDecision({
      companyId: 'NSE:INFY',
      action: 'TAKE',
      why: longWhy,
      stop: '1500',
    });
    expect(res.styleNote).toMatch(/1-breath nudge/);
  });

  test('renderDecisionCardHtml escapes HTML in summaries and alerts', () => {
    const html = dc.renderDecisionCardHtml({
      date: '2026-12-25',
      stats: { cardCount: 1, entryReadyTotal: 1, activeTheses: 1, bottleneckCount: 1 },
      bottleneckAlerts: [
        {
          code: 'VALIDATION_STALE',
          severity: 'CRITICAL',
          message: '<script>x</script>',
          fixCommand: 'yarn x',
        },
      ],
      items: [
        {
          companyId: 'NSE:TCS',
          signalId: 'MTF-flush',
          since: '2026-12-20',
          provenSetup: true,
          currentThesis: 'NONE',
          latestReportSummary: '<b>bold</b>',
        },
      ],
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });
});
