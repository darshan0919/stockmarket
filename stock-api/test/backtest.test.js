'use strict';

const {
  ema,
  sma,
  atr,
  normalizeOhlcvRows,
  sanitizeToCleanSegments,
  summarizeReturns,
  simulatePortfolio,
  createBacktestSession,
  createStopLossSweepSession,
  createClubbedBacktestSession,
  scoreCatalystRecord,
  matchCatalystsToTrade,
  parseNseBhavcopyCsv,
  parseBseBhavcopyCsv,
  strategies: { volumeSpikeEmaPullback },
  buildBacktestReportHtml,
} = require('../src/backtest');
const zlib = require('zlib');
const { unzipFirstText } = require('../src/utils/zipExtract');

describe('backtest/indicators', () => {
  test('ema matches SMA-seeded standard formula', () => {
    const vals = [10, 11, 12, 13, 14, 15, 16, 17, 18, 20];
    const res = ema(vals, 9);
    expect(res.slice(0, 8).every((v) => v === null)).toBe(true);
    // SMA of first 9 elements [10..18] = 14
    expect(res[8]).toBeCloseTo(14, 6);
    // EMA[9] = 20 * 0.2 + 14 * 0.8 = 15.2
    expect(res[9]).toBeCloseTo(15.2, 6);
  });

  test('sma with excludeCurrent=true computes strictly trailing average (zero look-ahead)', () => {
    const vols = [100, 100, 100, 1000];
    const res = sma(vols, 3, true);
    expect(res).toEqual([null, null, null, 100]);
  });

  test('atr computes positive Wilder ATR after warmup', () => {
    const candles = Array.from({ length: 20 }, (_, i) => ({
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 102 + i,
    }));
    const res = atr(candles, 14);
    expect(res[13]).toBeNull();
    expect(res[14]).toBeGreaterThan(0);
  });
});

describe('backtest/dataHygiene', () => {
  test('normalizes tuples, deduplicates dates, drops invalid bars, and splits on unadjusted discontinuities', () => {
    const rows = [];
    // Segment 1: 100 clean bars around price 100
    for (let i = 0; i < 100; i++) {
      const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      rows.push([d, 100, 102, 98, 100, 1000]);
    }
    // Duplicate & invalid bar
    rows.push(['2024-01-05', 100, 103, 99, 101, 2000]);
    rows.push(['2024-06-01', 0, 10, 0, 0, 100]);

    // Segment 2: sudden 1:5 unadjusted split (100 -> 20)
    for (let i = 0; i < 100; i++) {
      const d = new Date(Date.UTC(2024, 5, 10 + i)).toISOString().slice(0, 10);
      rows.push([d, 20, 21, 19, 20, 5000]);
    }

    const norm = normalizeOhlcvRows(rows);
    expect(norm.droppedInvalid).toBe(1);
    expect(norm.duplicatesRemoved).toBe(1);

    const { segments, stats } = sanitizeToCleanSegments(rows, { minSegmentBars: 90 });
    expect(stats.discontinuities).toBe(1);
    expect(segments).toHaveLength(2);
    expect(segments[0]).toHaveLength(100);
    expect(segments[1]).toHaveLength(100);
  });
});

describe('backtest/strategies/volumeSpikeEmaPullback', () => {
  function buildSyntheticSeries({
    spikeIdx = 65,
    pullbackOffset = 2,
    peakOffset = 10,
    peakPrice = 130,
  } = {}) {
    const candles = [];
    // 65 stable bars: close=100, vol=1000 => avgVol60=1000, ema9=100
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      let open = 100;
      let high = 101;
      let low = 99;
      let close = 100;
      let vol = 1000;

      if (i === spikeIdx) {
        // Huge 5x volume breakout well above 9EMA
        open = 102;
        high = 112;
        low = 101;
        close = 110;
        vol = 5000;
      } else if (i > spikeIdx && i < spikeIdx + pullbackOffset) {
        open = 110;
        high = 111;
        low = 108;
        close = 109;
        vol = 1200;
      } else if (i === spikeIdx + pullbackOffset) {
        // Pullback right onto 9EMA (~101-102)
        open = 105;
        high = 106;
        low = 100;
        close = 101.5;
        vol = 900;
      } else if (i > spikeIdx + pullbackOffset) {
        const daysAfterEntry = i - (spikeIdx + pullbackOffset);
        if (daysAfterEntry === peakOffset) {
          open = 115;
          high = peakPrice;
          low = 114;
          close = 122;
        } else {
          open = 104;
          high = 108;
          low = 103;
          close = 106;
        }
      }

      candles.push({ date: d, open, high, low, close, volume: vol });
    }
    return candles;
  }

  test('detects >3x trailing 60D volume event, enters on 9EMA pullback, and measures 1M MFE + causal exits', () => {
    const candles = buildSyntheticSeries({
      spikeIdx: 65,
      pullbackOffset: 2,
      peakOffset: 10,
      peakPrice: 130,
    });
    const res = volumeSpikeEmaPullback.runOnSegment(
      candles,
      { ticker: 'NSE:TEST', exchange: 'NSE', mcapCr: 5000 },
      {
        bandPct: 2.0,
        entryMode: 'close_band',
        pullbackMode: 'from_above',
        maxWaitDays: 10,
        holdDays: 21,
      }
    );

    expect(res.eventsCount).toBe(1);
    expect(res.trades).toHaveLength(1);
    const tr = res.trades[0];
    expect(tr.volMultiple).toBeCloseTo(5.0, 2);
    expect(tr.waitDays).toBe(2);
    expect(tr.entryPrice).toBeCloseTo(101.5, 2);
    expect(tr.peakHighPrice).toBe(130);
    expect(tr.peakHighDay).toBe(10);
    expect(tr.mfeHighGrossPct).toBeCloseTo((130 / 101.5 - 1) * 100, 1);
    expect(tr.exits.sl7_tp15_or_21d.reason).toBe('tp15');
    expect(tr.exits.sl7_tp15_or_21d.grossPct).toBeCloseTo(15, 1);
    expect(tr.exits.hold_21d.grossPct).toBeCloseTo((106 / 101.5 - 1) * 100, 1);
  });

  test('expires signal when price never pulls back within band inside maxWaitDays', () => {
    const candles = buildSyntheticSeries({ spikeIdx: 65, pullbackOffset: 2 });
    // Keep price permanently elevated >15% above 9EMA after spike
    for (let i = 66; i < 95; i++) {
      candles[i].open = 130 + i * 0.5;
      candles[i].high = 132 + i * 0.5;
      candles[i].low = 129 + i * 0.5;
      candles[i].close = 131 + i * 0.5;
    }
    const res = volumeSpikeEmaPullback.runOnSegment(
      candles,
      { ticker: 'NSE:RUNAWAY' },
      { bandPct: 1.5, maxWaitDays: 5, holdDays: 21 }
    );
    expect(res.eventsCount).toBe(1);
    expect(res.expiredCount).toBe(1);
    expect(res.trades).toHaveLength(0);
  });

  test('intraday_touch mode fills causally at upper 9EMA band when price dips intraday', () => {
    const candles = buildSyntheticSeries({ spikeIdx: 65, pullbackOffset: 2 });
    // Day 67: opens above upper band (106), dips low to 101, closes at 105
    candles[67].open = 106;
    candles[67].high = 107;
    candles[67].low = 101;
    candles[67].close = 105;

    const res = volumeSpikeEmaPullback.runOnSegment(
      candles,
      { ticker: 'NSE:TOUCH' },
      {
        bandPct: 2.0,
        entryMode: 'intraday_touch',
        pullbackMode: 'from_above',
        maxWaitDays: 10,
        holdDays: 21,
      }
    );
    expect(res.trades).toHaveLength(1);
    expect(res.trades[0].waitDays).toBe(2);
    // Entry price should be refEma * 1.02 (below open=106, above low=101)
    expect(res.trades[0].entryPrice).toBeGreaterThan(101);
    expect(res.trades[0].entryPrice).toBeLessThan(106);
  });
});

describe('backtest/metrics & engine', () => {
  test('summarizeReturns computes exact mean, median, winRate, payoff, profitFactor', () => {
    const s = summarizeReturns([10, -5, 20, -5]);
    expect(s.n).toBe(4);
    expect(s.meanPct).toBe(5);
    expect(s.medianPct).toBe(2.5);
    expect(s.winRatePct).toBe(50);
    expect(s.avgWinPct).toBe(15);
    expect(s.avgLossPct).toBe(-5);
    expect(s.payoffRatio).toBe(3);
    expect(s.profitFactor).toBe(3);
  });

  test('simulatePortfolio enforces maxPositions slot limit and compounds equity', () => {
    const trades = [
      {
        ticker: 'A',
        entryDate: '2024-01-02',
        exitHorizonDate: '2024-01-31',
        volMultiple: 5,
        exits: { hold_21d: { netPct: 10, grossPct: 10.25, days: 21 } },
      },
      {
        ticker: 'B',
        entryDate: '2024-01-03',
        exitHorizonDate: '2024-02-01',
        volMultiple: 4,
        exits: { hold_21d: { netPct: 10, grossPct: 10.25, days: 21 } },
      },
    ];
    const p1 = simulatePortfolio(trades, 'hold_21d', { maxPositions: 1, initialCapital: 100000 });
    expect(p1.tradesTaken).toBe(1);
    expect(p1.tradesSkippedFull).toBe(1);
    expect(p1.finalCapital).toBe(110000);

    const p2 = simulatePortfolio(trades, 'hold_21d', { maxPositions: 2, initialCapital: 100000 });
    expect(p2.tradesTaken).toBe(2);
    expect(p2.tradesSkippedFull).toBe(0);
    expect(p2.finalCapital).toBe(110000);
  });

  test('createBacktestSession runs streaming session, sensitivity grid, and builds report HTML', () => {
    const session = createBacktestSession({
      sensitivityGrid: [
        {
          label: 'Band 1.0%',
          bandPct: 1.0,
          entryMode: 'close_band',
          pullbackMode: 'any',
          maxWaitDays: 15,
        },
        {
          label: 'Band 2.0%',
          bandPct: 2.0,
          entryMode: 'close_band',
          pullbackMode: 'any',
          maxWaitDays: 15,
        },
      ],
    });

    const rawCandles = [];
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      const isSpike = i === 65;
      const isPullback = i === 67;
      rawCandles.push([
        d,
        100,
        isSpike ? 112 : i > 67 ? 115 : 101,
        99,
        isSpike ? 110 : isPullback ? 101.5 : 103,
        isSpike ? 500000 : 100000,
      ]);
    }

    session.processTicker({ ticker: 'NSE:DEMO', exchange: 'NSE', mcapCr: 10000, rawCandles });
    const out = session.finalize();

    expect(out.dataStats.tickersWithValidSegments).toBe(1);
    expect(out.baseline.n).toBe(1);
    expect(out.sensitivity).toHaveLength(2);
    expect(out.breakdowns.byYear['2024'].n).toBe(1);

    const html = buildBacktestReportHtml(out);
    expect(html).toContain('Market-Wide Strategy Backtest');
    expect(html).toContain('NSE:DEMO');
  });

  test('createStopLossSweepSession evaluates fixed, ATR, and structural stops', () => {
    const slSess = createStopLossSweepSession({ minTurnoverCr: 0.5 });
    const rawCandles = [];
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      const isSpike = i === 65;
      const isPullback = i === 67;
      rawCandles.push([
        d,
        100,
        isSpike ? 112 : i > 67 ? 115 : 101,
        99,
        isSpike ? 110 : isPullback ? 101.5 : 103,
        isSpike ? 500000 : 100000,
      ]);
    }
    slSess.processTicker({ ticker: 'NSE:DEMO', rawCandles });
    const out = slSess.finalize();
    expect(out.cohorts.liquidAll.n).toBe(1);
    expect(out.cohorts.liquidAll.stops.some((s) => s.key === 'sl_10pct')).toBe(true);
    expect(out.cohorts.liquidAll.stops.some((s) => s.key === 'atr_2x')).toBe(true);
  });

  test('catalystOverlay scores announcements/policy signals, enforces zero look-ahead, and stratifies clubbed trades', () => {
    const bullNote = scoreCatalystRecord({
      ticker: 'NSE:DEMO',
      date: '2024-03-06',
      source: 'announcement_note',
      category: 'order_book',
      significance: 'high',
      epsImpact: { direction: 'up', confidence: 'high' },
      headline: 'Wins Rs 500 Cr order',
    });
    expect(bullNote.direction).toBe('bullish');
    expect(bullNote.baseScore).toBeGreaterThanOrEqual(80);

    const bearNote = scoreCatalystRecord({
      ticker: 'NSE:DEMO',
      date: '2024-03-06',
      source: 'announcement_note',
      significance: 'high',
      epsImpact: { direction: 'down' },
      headline: 'Plant shutdown penalty',
    });
    expect(bearNote.direction).toBe('bearish');

    const sess = createClubbedBacktestSession({
      catalystSignals: [
        {
          ticker: 'NSE:DEMO',
          date: '2024-03-05',
          source: 'policy_event',
          significance: 'high',
          direction: 'bullish',
          headline: 'Cabinet approves PLI scheme',
        },
        // Future catalyst AFTER entryDate must NOT match (zero look-ahead)
        {
          ticker: 'NSE:FUTURE',
          date: '2024-04-20',
          source: 'order_win',
          significance: 'high',
          direction: 'bullish',
          headline: 'Future order after entry',
        },
      ],
      highScoreThreshold: 60,
    });

    const mkCandles = () => {
      const rows = [];
      for (let i = 0; i < 120; i++) {
        const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
        const isSpike = i === 65; // 2024-03-06
        const isPullback = i === 67; // 2024-03-08
        rows.push([
          d,
          100,
          isSpike ? 112 : i > 67 ? 116 : 101,
          99,
          isSpike ? 110 : isPullback ? 101.5 : 104,
          isSpike ? 500000 : 100000,
        ]);
      }
      return rows;
    };

    sess.processTicker({ ticker: 'NSE:DEMO', rawCandles: mkCandles() });
    sess.processTicker({ ticker: 'NSE:FUTURE', rawCandles: mkCandles() });
    const out = sess.finalize();

    expect(out.cohorts.highScoreClubbed.n).toBe(1);
    expect(out.cohorts.highScoreClubbed.tickers).toBe(1);
    expect(out.cohorts.unmatchedSamePeriod.n).toBe(1); // NSE:FUTURE did NOT match future catalyst
    expect(typeof matchCatalystsToTrade).toBe('function');
  });
});

describe('backtest/bhavcopyParser & zipExtract', () => {
  test('parses NSE UDiFF and Legacy Bhavcopies excluding non-equity series', () => {
    const udiff = [
      'TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal',
      '2026-12-11,2026-12-11,CM,NSE,STK,1,IN0020200104,SGBJUN28,GB,,,,,GOLDBOND,100,101,99,100,100,100,,,0,,10,1000',
      '2026-12-11,2026-12-11,CM,NSE,STK,2,INE002A01018,RELIANCE,EQ,,,,,"RELIANCE, LTD",1274,1291,1269,1284.7,1284,1278,,,0,,13572546,17411160955',
    ].join('\n');

    const rowsUdiff = parseNseBhavcopyCsv(udiff, '2026-12-11', 'udiff');
    expect(rowsUdiff).toHaveLength(1);
    expect(rowsUdiff[0]).toMatchObject({
      symbol: 'RELIANCE',
      isin: 'INE002A01018',
      series: 'EQ',
      close: 1284.7,
      volume: 13572546,
    });

    const legacy = [
      'SYMBOL,SERIES,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,TOTTRDQTY,TOTTRDVAL,TIMESTAMP,TOTALTRADES,ISIN,',
      'GS2026,GS,100,100,100,100,100,100,10,1000,11-DEC-2023,1,IN001,',
      'INFY,EQ,1450,1480,1440,1475,1475,1450,5000000,7300000000,11-DEC-2023,10000,INE009A01021,',
    ].join('\n');
    const rowsLeg = parseNseBhavcopyCsv(legacy, '2023-12-11', 'legacy');
    expect(rowsLeg).toHaveLength(1);
    expect(rowsLeg[0].symbol).toBe('INFY');
  });

  test('parses BSE UDiFF and Legacy Bhavcopies excluding debt/ETF groups', () => {
    const bseUdiff = [
      'TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal',
      '2026-12-11,2026-12-11,CM,BSE,STK,500002,INE117A01022,ABB,A,,,,,ABB INDIA,7343,7422,7288,7359.5,7359,7384,,,0,,3005,22099082',
      '2026-12-11,2026-12-11,CM,BSE,STK,999999,INE999999999,BOND,F,,,,,DEBT,100,100,100,100,100,100,,,0,,10,1000',
    ].join('\n');
    const r1 = parseBseBhavcopyCsv(bseUdiff, '2026-12-11', 'udiff');
    expect(r1).toHaveLength(1);
    expect(r1[0]).toMatchObject({ scripCode: '500002', symbol: 'ABB', close: 7359.5 });

    const bseLeg = [
      'SC_CODE,SC_NAME,SC_GROUP,SC_TYPE,OPEN,HIGH,LOW,CLOSE,LAST,PREVCLOSE,NO_TRADES,NO_OF_SHRS,NET_TURNOV,TDCLOINDI',
      '526921,21ST CEN.MGM,B ,Q,63.00,63.05,58.30,60.90,62.00,60.05,308,130594,8004453.00,',
      '900001,BOND        ,F ,B,100,100,100,100,100,100,1,10,1000,',
    ].join('\n');
    const r2 = parseBseBhavcopyCsv(bseLeg, '2007-12-11', 'legacy');
    expect(r2).toHaveLength(1);
    expect(r2[0].scripCode).toBe('526921');
  });

  test('unzipFirstText extracts deflated single-entry ZIP buffer', () => {
    const content = Buffer.from('SYMBOL,CLOSE\nINFY,1500\n', 'utf8');
    const comp = zlib.deflateRawSync(content);
    const name = Buffer.from('test.csv', 'utf8');
    // Minimal ZIP: Local File Header + payload + Central Directory + EOCD
    const lfh = Buffer.alloc(30 + name.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8); // deflate
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(content.length, 22);
    lfh.writeUInt16LE(name.length, 26);
    name.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + name.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(content.length, 24);
    cdh.writeUInt16LE(name.length, 28);
    cdh.writeUInt32LE(0, 42); // local header offset
    name.copy(cdh, 46);

    const cdOffset = lfh.length + comp.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const zipBuf = Buffer.concat([lfh, comp, cdh, eocd]);
    expect(unzipFirstText(zipBuf)).toBe('SYMBOL,CLOSE\nINFY,1500\n');
  });
});
