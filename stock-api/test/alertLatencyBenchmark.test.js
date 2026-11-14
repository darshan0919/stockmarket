'use strict';

const {
  decodeQuotedPrintable,
  parseStockscansAlertEmail,
  formatImapDate,
} = require('../src/clients/GmailAlertFetcher');
const {
  extractTelegramText,
  parseTelegramMessages,
  parseTelegramHtmlExport,
} = require('../src/clients/TelegramAlertParser');
const {
  computeMetricStats,
  calculatePercentile,
  formatDmy,
  formatYmdNoDash,
} = require('../src/analyzers/alertLatencyBenchmark');

describe('GmailAlertFetcher Unit Tests', () => {
  test('decodeQuotedPrintable decodes hex chars and soft line breaks', () => {
    const encoded = 'Hello=20World=21=\r\nNext line';
    const decoded = decodeQuotedPrintable(encoded);
    expect(decoded).toBe('Hello World!Next line');
  });

  test('parseStockscansAlertEmail extracts single announcement card', () => {
    const raw = `Date: Sat, 7 Nov 2026 14:43:31 +0530
Subject: Your announcement alerts

<div class="announcementWrapper">
  <a class="stockInfoWrapper" href="https://www.stockscans.in/company/NSE:SPECTRUM/consolidated">
    <div class="stockName">Spectrum Electrical Industries Ltd</div>
  </a>
  <div class="announcementTitle">Submission Of Unaudited Financial Results</div>
  <div class="announcementDescription">Quarter and Half Year ended Sep 30</div>
  <a href="https://assets.stockscans.in/docs/test_spectrum_123.pdf">Link</a>
</div>`;

    const parsed = parseStockscansAlertEmail(raw, 'msg_001');
    expect(parsed.length).toBe(1);
    expect(parsed[0].alertId).toBe('msg_001');
    expect(parsed[0].companyId).toBe('NSE:SPECTRUM');
    expect(parsed[0].exchange).toBe('NSE');
    expect(parsed[0].symbol).toBe('SPECTRUM');
    expect(parsed[0].companyName).toBe('Spectrum Electrical Industries Ltd');
    expect(parsed[0].title).toBe('Submission Of Unaudited Financial Results');
    expect(parsed[0].description).toBe('Quarter and Half Year ended Sep 30');
    expect(parsed[0].ssDocKey).toBe('test_spectrum_123.pdf');
    expect(parsed[0].alertDateStr).toBe('Sat, 7 Nov 2026 14:43:31 +0530');
    expect(parsed[0].alertEpoch).toBe(new Date('Sat, 7 Nov 2026 14:43:31 +0530').getTime());
    expect(parsed[0].channel).toBe('email');
  });

  test('parseStockscansAlertEmail extracts multiple cards in single email', () => {
    const raw = `Date: Sat, 7 Nov 2026 08:01:39 +0530
Subject: Your announcement alerts

<div class="announcementWrapper">
  <a class="stockInfoWrapper" href="https://www.stockscans.in/company/NSE:COMPANYA/consolidated">
    <div class="stockName">Company A</div>
  </a>
  <div class="announcementTitle">Press Release</div>
  <div class="announcementDescription">Desc A</div>
  <a href="https://assets.stockscans.in/docs/doc_a.pdf"></a>
</div>
<div class="announcementWrapper">
  <a class="stockInfoWrapper" href="https://www.stockscans.in/company/BSE:500112/consolidated">
    <div class="stockName">Company B</div>
  </a>
  <div class="announcementTitle">Earnings Call</div>
  <div class="announcementDescription">Desc B</div>
  <a href="https://assets.stockscans.in/docs/doc_b.pdf"></a>
</div>`;

    const parsed = parseStockscansAlertEmail(raw, 'msg_002');
    expect(parsed.length).toBe(2);
    expect(parsed[0].companyId).toBe('NSE:COMPANYA');
    expect(parsed[0].ssDocKey).toBe('doc_a.pdf');
    expect(parsed[1].companyId).toBe('BSE:500112');
    expect(parsed[1].ssDocKey).toBe('doc_b.pdf');
  });

  test('parseStockscansAlertEmail handles empty or malformed input gracefully', () => {
    expect(parseStockscansAlertEmail('')).toEqual([]);
    expect(parseStockscansAlertEmail(null)).toEqual([]);
    expect(parseStockscansAlertEmail('<div>Random noise</div>')).toEqual([]);
  });

  test('formatImapDate formats Date correctly', () => {
    const d = new Date(2026, 10, 7); // Nov 7, 2026
    expect(formatImapDate(d)).toBe('07-Nov-2026');
  });
});

describe('TelegramAlertParser Unit Tests', () => {
  test('extractTelegramText handles strings and entity objects', () => {
    expect(extractTelegramText('plain text')).toBe('plain text');
    expect(
      extractTelegramText([
        'Hello ',
        { type: 'bold', text: 'World' },
        ' from ',
        { type: 'link', text: 'Stockscans' },
      ])
    ).toBe('Hello World from Stockscans');
    expect(extractTelegramText(null)).toBe('');
  });

  test('parseTelegramMessages extracts ticker, title, doc link and timestamp', () => {
    const messages = [
      {
        id: 42,
        type: 'message',
        date: '2026-11-07T14:43:31',
        date_unixtime: '1794042811',
        text: 'NSE:SPECTRUM - Financial Results\nhttps://assets.stockscans.in/docs/spec_doc_99.pdf',
      },
    ];

    const alerts = parseTelegramMessages(messages);
    expect(alerts.length).toBe(1);
    expect(alerts[0].alertId).toBe('tg_42');
    expect(alerts[0].companyId).toBe('NSE:SPECTRUM');
    expect(alerts[0].symbol).toBe('SPECTRUM');
    expect(alerts[0].ssDocKey).toBe('spec_doc_99.pdf');
    expect(alerts[0].alertEpoch).toBe(1794042811000);
    expect(alerts[0].channel).toBe('telegram');
  });

  test('parseTelegramMessages ignores non-message or empty items', () => {
    const messages = [
      { id: 1, type: 'service' },
      { id: 2, type: 'message', text: '' },
      { id: 3, type: 'message', text: 'No ticker mentioned here' },
    ];
    const alerts = parseTelegramMessages(messages);
    expect(alerts).toEqual([]);
  });

  test('parseTelegramHtmlExport extracts announcement cards and dates from HTML export', () => {
    const html = `
<div class="message default clearfix" id="message1001">
  <div class="body">
    <div class="pull_right date details" title="7 November 2026, 22:17:05">22:17</div>
    <div class="text">
      <strong>🔔 Announcement alerts</strong><br><br>
      <strong>Scan: Real Time</strong> · 1 new<br><br>
      <strong>Panorama Studios International Ltd</strong><br>
      Board Meeting Intimation<br>
      <a href="https://assets.stockscans.in/docs/q2x0bs1neg20luqz2foeu1pq.pdf">View document</a>
    </div>
  </div>
</div>`;

    const alerts = parseTelegramHtmlExport(html);
    expect(alerts.length).toBe(1);
    expect(alerts[0].alertId).toBe('tg_1001');
    expect(alerts[0].companyId).toBe('NSE:PANORAMA');
    expect(alerts[0].companyName).toBe('Panorama Studios International Ltd');
    expect(alerts[0].title).toBe('Board Meeting Intimation');
    expect(alerts[0].ssDocKey).toBe('q2x0bs1neg20luqz2foeu1pq.pdf');
    expect(alerts[0].alertDateStr).toBe('7 November 2026, 22:17:05');
    expect(alerts[0].channel).toBe('telegram');
  });
});

describe('alertLatencyBenchmark Statistics & Formatting Tests', () => {
  test('calculatePercentile computes correct values', () => {
    const arr = [10, 20, 30, 40, 50];
    expect(calculatePercentile(arr, 0)).toBe(10);
    expect(calculatePercentile(arr, 50)).toBe(30);
    expect(calculatePercentile(arr, 100)).toBe(50);
    expect(calculatePercentile([], 50)).toBeNull();
  });

  test('computeMetricStats computes full distribution', () => {
    const data = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    const stats = computeMetricStats(data);
    expect(stats.count).toBe(10);
    expect(stats.min).toBe(100);
    expect(stats.max).toBe(1000);
    expect(stats.median).toBe(550);
    expect(stats.mean).toBe(550);
  });

  test('computeMetricStats handles empty array gracefully', () => {
    const stats = computeMetricStats([]);
    expect(stats.count).toBe(0);
    expect(stats.median).toBeNull();
    expect(stats.mean).toBeNull();
  });

  test('formatDmy formats date to DD-MM-YYYY', () => {
    const d = new Date(2026, 10, 7); // Nov 7, 2026
    expect(formatDmy(d)).toBe('07-11-2026');
  });

  test('formatYmdNoDash formats date to YYYYMMDD', () => {
    const d = new Date(2026, 10, 7); // Nov 7, 2026
    expect(formatYmdNoDash(d)).toBe('20261107');
  });
});
