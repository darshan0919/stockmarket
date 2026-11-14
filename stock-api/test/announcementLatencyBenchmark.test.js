'use strict';

const {
  parseIstTimestamp,
  formatIst,
  normalizeAnnouncementText,
  calculateTextSimilarity,
  matchAnnouncementRow,
  runAnnouncementLatencyBenchmark,
  renderBenchmarkMarkdown,
  generateStockscansFeedbackText,
} = require('../src/analyzers/announcementLatencyBenchmark');

const { stockscans, nse, bse } = require('../src');

describe('announcementLatencyBenchmark', () => {
  describe('parseIstTimestamp', () => {
    it('parses Stockscans ISO string with microseconds', () => {
      const ms = parseIstTimestamp('2026-11-06T19:31:46.816620');
      expect(ms).not.toBeNull();
      const d = new Date(ms);
      // UTC representation of 19:31:46.816 IST (IST is UTC+5:30) is 14:01:46.816Z
      expect(d.toISOString()).toBe('2026-11-06T14:01:46.816Z');
    });

    it('parses NSE DD-Mon-YYYY format', () => {
      const ms = parseIstTimestamp('06-Nov-2026 19:10:58');
      expect(ms).not.toBeNull();
      const d = new Date(ms);
      expect(d.toISOString()).toBe('2026-11-06T13:40:58.000Z');
    });

    it('parses NSE YYYY-MM-DD HH:mm:ss sort_date format', () => {
      const ms = parseIstTimestamp('2026-11-06 19:10:58');
      expect(ms).not.toBeNull();
      const d = new Date(ms);
      expect(d.toISOString()).toBe('2026-11-06T13:40:58.000Z');
    });

    it('parses BSE ISO string with milliseconds', () => {
      const ms = parseIstTimestamp('2026-11-06T19:17:12.89');
      expect(ms).not.toBeNull();
      const d = new Date(ms);
      expect(d.toISOString()).toBe('2026-11-06T13:47:12.890Z');
    });

    it('formats IST date strings properly with formatIst', () => {
      const ms = parseIstTimestamp('2026-11-06T19:31:46.816620');
      const formatted = formatIst(ms);
      expect(formatted).toContain('2026-11-06 19:31:46 IST');
      expect(formatIst(null)).toBe('N/A');
    });

    it('returns null for empty or invalid inputs', () => {
      expect(parseIstTimestamp(null)).toBeNull();
      expect(parseIstTimestamp('')).toBeNull();
      expect(parseIstTimestamp('invalid-date-string')).toBeNull();
    });
  });

  describe('normalizeAnnouncementText & calculateTextSimilarity', () => {
    it('strips regulation boilerplate from announcement subjects', () => {
      const raw = 'Announcement under Regulation 30 (LODR)-Analyst / Investor Meet - Intimation';
      const clean = normalizeAnnouncementText(raw);
      expect(clean).toContain('analyst investor meet intimation');
      expect(clean).not.toContain('regulation 30');
    });

    it('returns 1.0 for identical or normalized identical strings', () => {
      const score = calculateTextSimilarity(
        'Announcement under Regulation 30 (LODR)-Credit Rating',
        'Credit Rating'
      );
      expect(score).toBeGreaterThanOrEqual(0.9);
    });

    it('detects high overlap when descriptions share key phrases', () => {
      const a = 'CLSA India Forum institutional investors meeting scheduled in Mumbai';
      const b = 'The Company executives will be participating in the CLSA India Forum in Mumbai';
      const score = calculateTextSimilarity(a, b);
      expect(score).toBeGreaterThanOrEqual(0.4);
    });

    it('returns 0 for unrelated text', () => {
      const score = calculateTextSimilarity(
        'Board meeting outcome for dividend',
        'Resignation of statutory auditor'
      );
      expect(score).toBeLessThan(0.3);
    });
  });

  describe('matchAnnouncementRow', () => {
    const ssRow = {
      date: '2026-11-06',
      title: 'Announcement under Regulation 30 (LODR)-Analyst / Investor Meet - Intimation',
      description: 'CLSA India Forum scheduled to be held on November 16 2026 at Mumbai',
      createdAt: '2026-11-06T19:31:46.816620',
    };

    const nseRows = [
      {
        sort_date: '2026-11-06 19:10:58',
        exchdisstime: '06-Nov-2026 19:10:58',
        desc: 'Analysts/Institutional Investor Meet/Con. Call Updates',
        attchmntText: 'Company executives will be participating in the CLSA India Forum at Mumbai',
      },
      {
        sort_date: '2026-11-05 10:00:00',
        exchdisstime: '05-Nov-2026 10:00:00',
        desc: 'Unrelated announcement',
        attchmntText: 'Unrelated text',
      },
    ];

    const bseRows = [
      {
        DissemDT: '2026-11-06T19:17:12.89',
        DT_TM: '2026-11-06T19:17:12.89',
        NEWSSUB: 'Announcement under Regulation 30 (LODR)-Analyst / Investor Meet - Intimation',
        MORE: 'CLSA India Forum scheduled to be held on November 16 2026 at Mumbai',
      },
      {
        DissemDT: '2026-11-05T12:00:00',
        DT_TM: '2026-11-05T12:00:00',
        NEWSSUB: 'Credit rating intimation',
        MORE: 'Rating reaffirmed',
      },
    ];

    it('successfully matches both NSE and BSE rows on date and content', () => {
      const { nseMatch, bseMatch, nseConfidence, bseConfidence } = matchAnnouncementRow(
        ssRow,
        nseRows,
        bseRows
      );
      expect(nseMatch).not.toBeNull();
      expect(nseMatch.sort_date).toBe('2026-11-06 19:10:58');
      expect(nseConfidence).toBeGreaterThanOrEqual(0.3);

      expect(bseMatch).not.toBeNull();
      expect(bseMatch.DissemDT).toBe('2026-11-06T19:17:12.89');
      expect(bseConfidence).toBeGreaterThanOrEqual(0.8);
    });

    it('does not match filings across different dates', () => {
      const differentDaySsRow = {
        date: '2026-11-01',
        title: 'Announcement under Regulation 30 (LODR)-Analyst / Investor Meet - Intimation',
        description: 'CLSA India Forum scheduled to be held on November 16 2026 at Mumbai',
      };
      const { nseMatch, bseMatch } = matchAnnouncementRow(differentDaySsRow, nseRows, bseRows);
      expect(nseMatch).toBeNull();
      expect(bseMatch).toBeNull();
    });
  });

  describe('runAnnouncementLatencyBenchmark (with mocks)', () => {
    let origAnnouncements;
    let origNseAnns;
    let origBseAnns;

    beforeEach(() => {
      origAnnouncements = stockscans.announcements;
      origNseAnns = nse.getCorporateAnnouncements;
      origBseAnns = bse.getAnnouncements;
    });

    afterEach(() => {
      stockscans.announcements = origAnnouncements;
      nse.getCorporateAnnouncements = origNseAnns;
      bse.getAnnouncements = origBseAnns;
    });

    it('runs benchmark, computes lag metrics, and identifies fastest source', async () => {
      // Mock Stockscans
      stockscans.announcements = jest.fn().mockResolvedValue({
        companyAnnouncements: [
          {
            date: '2026-11-06',
            title: 'Analyst Meet Intimation',
            description: 'Participating in CLSA investor forum',
            createdAt: '2026-11-06T19:30:00.000',
            ssUrl: 'doc1.pdf',
          },
          {
            date: '2026-11-05',
            title: 'Credit Rating Upgrade',
            description: 'CRISIL AAA reaffirmed',
            createdAt: '2026-11-05T15:20:00.000',
            ssUrl: 'doc2.pdf',
          },
        ],
      });

      // Mock NSE
      nse.getCorporateAnnouncements = jest.fn().mockResolvedValue([
        {
          sort_date: '2026-11-06 19:10:00',
          exchdisstime: '06-Nov-2026 19:10:00',
          desc: 'Analyst Meet Intimation',
          attchmntText: 'Participating in CLSA investor forum',
        },
        {
          sort_date: '2026-11-05 15:15:00',
          exchdisstime: '05-Nov-2026 15:15:00',
          desc: 'Credit Rating',
          attchmntText: 'CRISIL AAA reaffirmed',
        },
      ]);

      // Mock BSE
      bse.getAnnouncements = jest.fn().mockResolvedValue([
        {
          DissemDT: '2026-11-06T19:15:00.00',
          DT_TM: '2026-11-06T19:15:00.00',
          NEWSSUB: 'Analyst Meet Intimation',
          MORE: 'Participating in CLSA investor forum',
        },
        {
          DissemDT: '2026-11-05T15:10:00.00',
          DT_TM: '2026-11-05T15:10:00.00',
          NEWSSUB: 'Credit Rating',
          MORE: 'CRISIL AAA reaffirmed',
        },
      ]);

      const result = await runAnnouncementLatencyBenchmark({
        companies: ['RELIANCE'],
        limit: 10,
        days: 10,
      });

      expect(result.summary.totalAnnouncementsSampled).toBe(2);
      expect(result.samples).toHaveLength(2);

      const sample1 = result.samples[0]; // 2026-11-06
      // SS: 19:30:00, NSE: 19:10:00 (1200s), BSE: 19:15:00 (900s)
      // Fastest was NSE (19:10:00), lag = 1200s
      expect(sample1.lagFromNseSeconds).toBe(1200);
      expect(sample1.lagFromBseSeconds).toBe(900);
      expect(sample1.lagFromFastestExchangeSeconds).toBe(1200);
      expect(sample1.fastestSource).toBe('NSE');

      const sample2 = result.samples[1]; // 2026-11-05
      // SS: 15:20:00, NSE: 15:15:00 (300s), BSE: 15:10:00 (600s)
      // Fastest was BSE (15:10:00), lag = 600s
      expect(sample2.lagFromNseSeconds).toBe(300);
      expect(sample2.lagFromBseSeconds).toBe(600);
      expect(sample2.lagFromFastestExchangeSeconds).toBe(600);
      expect(sample2.fastestSource).toBe('BSE');

      expect(result.summary.speedComparison.nseFastestCount).toBe(1);
      expect(result.summary.speedComparison.bseFastestCount).toBe(1);
      expect(result.summary.speedComparison.stockscansFastestCount).toBe(0);

      // Renders markdown and feedback text without error
      const feedback = generateStockscansFeedbackText(result.summary, result.samples);
      expect(feedback).toContain('Feedback on Real-Time Corporate Filings & Alerts Latency');
      expect(feedback).toContain('RELIANCE');

      const md = renderBenchmarkMarkdown(result);
      expect(md).toContain('Corporate Announcements Multi-Source Latency Benchmark');
      expect(md).toContain('Feedback on Real-Time Corporate Filings & Alerts Latency');
      expect(md).toContain('RELIANCE');
    });
  });
});
