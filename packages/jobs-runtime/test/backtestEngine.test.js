'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

describe('packages/jobs-runtime backtestEngine & ohlcvCorpus', () => {
  let tmpDir;
  let origDataDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backtest-test-'));
    origDataDir = process.env.DATA_V2_DIR;
    process.env.DATA_V2_DIR = tmpDir;
    jest.resetModules();
  });

  afterEach(() => {
    if (origDataDir === undefined) delete process.env.DATA_V2_DIR;
    else process.env.DATA_V2_DIR = origDataDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('fetchFullHistory paginates backwards via before and deduplicates chronologically', async () => {
    const { fetchFullHistory } = require('../lib/ohlcvCorpus');
    const mockClient = {
      ohlcv: jest
        .fn()
        .mockResolvedValueOnce({
          hasMore: true,
          prices: [
            ['2024-02-01', 10, 11, 9, 10, 100],
            ['2024-02-02', 11, 12, 10, 11, 120],
          ],
        })
        .mockResolvedValueOnce({
          hasMore: false,
          prices: [
            ['2024-01-30', 9, 10, 8, 9, 80],
            ['2024-02-01', 10, 11, 9, 10, 100],
          ],
        }),
    };

    const rows = await fetchFullHistory(mockClient, 'NSE:TEST');
    expect(mockClient.ohlcv).toHaveBeenCalledTimes(2);
    expect(mockClient.ohlcv).toHaveBeenNthCalledWith(2, 'NSE:TEST', {
      tf: '1D',
      before: '2024-02-01',
    });
    expect(rows.map((r) => r[0])).toEqual(['2024-01-30', '2024-02-01', '2024-02-02']);
  });

  test('syncOhlcvCorpus & streamOhlcvCorpus round-trip sharded cache and runBacktest persists DTO', async () => {
    const { StorageService } = require('@stock/cloud-utils');
    const { shardForTicker, streamOhlcvCorpus, loadOrRecoverIndex } = require('../lib/ohlcvCorpus');
    const { runBacktest } = require('../backtestEngine');

    const prices = [];
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10);
      const isSpike = i === 65;
      const isPullback = i === 67;
      prices.push([
        d,
        100,
        isSpike ? 112 : i > 67 ? 116 : 101,
        99,
        isSpike ? 110 : isPullback ? 101.5 : 103,
        isSpike ? 500000 : 100000,
      ]);
    }

    await StorageService.saveJson('ohlcv-corpus/universe.json', {
      updatedAt: new Date().toISOString(),
      count: 1,
      nseCount: 1,
      bseCount: 0,
      tickers: [{ ticker: 'NSE:SYNTH', exchange: 'NSE', mcapCr: 15000 }],
    });

    const corpusDir = path.join(tmpDir, 'ohlcv-corpus');
    fs.mkdirSync(corpusDir, { recursive: true });
    const shard = shardForTicker('NSE:SYNTH');
    fs.writeFileSync(
      path.join(corpusDir, shard),
      JSON.stringify({ ticker: 'NSE:SYNTH', exchange: 'NSE', mcapCr: 15000, prices }) + '\n'
    );

    const recovered = await loadOrRecoverIndex();
    expect(recovered.tickers['NSE:SYNTH'].bars).toBe(120);

    const streamed = [];
    await streamOhlcvCorpus({ onTicker: (e) => streamed.push(e) });
    expect(streamed).toHaveLength(1);
    expect(streamed[0].rawCandles).toHaveLength(120);

    const out = await runBacktest({ mode: 'run', noPdf: true, dryRun: false });
    expect(out.dataStats.tickersWithValidSegments).toBe(1);
    expect(out.baseline.n).toBe(1);
    expect(out.filesTouched.db).toContain('reports.json');
  });

  test('syncBhavcopyCorpus deduplicates dual-listed BSE rows by ISIN and keeps BSE-only stocks', async () => {
    const { syncBhavcopyCorpus, streamOhlcvCorpus } = require('../lib/ohlcvCorpus');
    const mockNse = {
      getEquityBhavcopy: jest.fn(async (dt) =>
        dt === '2026-12-11'
          ? {
              date: dt,
              format: 'udiff',
              csvText:
                'TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal\n' +
                '2026-12-11,2026-12-11,CM,NSE,STK,1,INE002A01018,RELIANCE,EQ,,,,,REL,1270,1290,1265,1284,1284,1275,,,0,,1000000,1284000000',
            }
          : null
      ),
    };
    const mockBse = {
      getEquityBhavcopy: jest.fn(async (dt) =>
        dt === '2026-12-11'
          ? {
              date: dt,
              format: 'udiff',
              csvText:
                'TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,XpryDt,FininstrmActlXpryDt,StrkPric,OptnTp,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,LastPric,PrvsClsgPric,UndrlygPric,SttlmPric,OpnIntrst,ChngInOpnIntrst,TtlTradgVol,TtlTrfVal\n' +
                '2026-12-11,2026-12-11,CM,BSE,STK,500325,INE002A01018,RELIANCE,A,,,,,REL,1270,1290,1265,1284,1284,1275,,,0,,50000,64200000\n' +
                '2026-12-11,2026-12-11,CM,BSE,STK,599999,INE999A01099,BSEONLY,B,,,,,BSE ONLY CO,200,210,195,205,205,200,,,0,,10000,2050000',
            }
          : null
      ),
    };

    const stats = await syncBhavcopyCorpus({
      nseClient: mockNse,
      bseClient: mockBse,
      nseFromDate: '2026-12-11',
      bseFromDate: '2026-12-11',
      toDate: '2026-12-11',
      concurrency: 2,
    });
    expect(stats.nseTickers).toBe(1);
    expect(stats.bseTickers).toBe(1);

    const streamed = [];
    await streamOhlcvCorpus({ onTicker: (e) => streamed.push(e) });
    expect(streamed.map((s) => s.ticker).sort()).toEqual(['BSE:BSEONLY', 'NSE:RELIANCE']);
  });
});
