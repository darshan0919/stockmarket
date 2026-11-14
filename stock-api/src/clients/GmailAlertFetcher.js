'use strict';

/**
 * @fileoverview Gmail Alert Fetcher for Stockscans real-time notification emails.
 *
 * Connects to Gmail over IMAP/TLS using application credentials and extracts
 * real-time announcement alert emails from notifications@stockscans.in.
 * Parses MIME and HTML bodies to retrieve exact company symbols, announcement titles,
 * document keys, and RFC 2822 reception timestamps down to the second.
 *
 * @module clients/GmailAlertFetcher
 */

const tls = require('tls');

/**
 * @typedef {Object} ParsedAlertAnnouncement
 * @property {string} alertId - IMAP Message ID or internal sequence ID
 * @property {string} companyId - Canonical identifier (e.g. 'NSE:SPECTRUM', 'BSE:500112')
 * @property {string} exchange - 'NSE' or 'BSE'
 * @property {string} symbol - Ticker symbol or scrip code
 * @property {string} companyName - Full corporate entity name
 * @property {string} title - Announcement title / subject
 * @property {string} description - Announcement body / description excerpt
 * @property {string} ssDocKey - Stockscans asset document filename/key (e.g. 'xyz123.pdf')
 * @property {string} alertDateStr - Raw RFC 2822 email Date header string
 * @property {number|null} alertEpoch - Email arrival timestamp in epoch milliseconds
 * @property {string} emailSubject - Email subject line
 * @property {string} channel - Always 'email'
 */

/**
 * Decode quoted-printable encoded email text.
 * @param {string} str
 * @returns {string}
 */
function decodeQuotedPrintable(str) {
  if (!str) return '';
  return str
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Parse HTML content of a Stockscans notification email to extract announcement cards.
 *
 * @param {string} rawMessage - Raw message string (MIME text + HTML)
 * @param {string} alertId - Message identifier
 * @returns {Array<ParsedAlertAnnouncement>}
 */
function parseStockscansAlertEmail(rawMessage, alertId = '') {
  if (!rawMessage || typeof rawMessage !== 'string') return [];

  const dateMatch = rawMessage.match(/Date:\s*([^\r\n]+)/i);
  const subjectMatch = rawMessage.match(/Subject:\s*([^\r\n]+)/i);
  const alertDateStr = dateMatch ? dateMatch[1].trim() : '';
  const alertEpoch = alertDateStr ? new Date(alertDateStr).getTime() : null;
  const emailSubject = subjectMatch ? subjectMatch[1].trim() : '';

  const decoded = decodeQuotedPrintable(rawMessage);
  const announcements = [];

  // Each announcement is enclosed in class="announcementWrapper"
  const cardSplits = decoded.split(/class=["\x27]announcementWrapper["\x27]/i);
  for (let i = 1; i < cardSplits.length; i++) {
    const card = cardSplits[i];
    const companyMatch = card.match(/company\/(NSE|BSE):([A-Za-z0-9_.\-]+)/i);
    const stockNameMatch = card.match(/class=["\x27]stockName["\x27][^>]*>\s*([^<]+)\s*<\/div>/i);
    const titleMatch = card.match(
      /class=["\x27]announcementTitle["\x27][^>]*>\s*([^<]+)\s*<\/div>/i
    );
    const descMatch = card.match(
      /class=["\x27]announcementDescription["\x27][^>]*>\s*([^<]+)\s*<\/div>/i
    );
    const docMatch = card.match(/https:\/\/assets\.stockscans\.in\/docs\/([a-zA-Z0-9_.\-]+)/i);

    if (companyMatch) {
      const exchange = companyMatch[1].toUpperCase();
      const symbol = companyMatch[2].trim();
      const companyName = stockNameMatch ? stockNameMatch[1].trim() : symbol;
      const title = titleMatch ? titleMatch[1].trim() : '';
      const description = descMatch ? descMatch[1].trim() : '';
      const ssDocKey = docMatch ? docMatch[1].trim() : '';

      announcements.push({
        alertId: String(alertId),
        companyId: `${exchange}:${symbol}`,
        exchange,
        symbol,
        companyName,
        title,
        description,
        ssDocKey,
        alertDateStr,
        alertEpoch: Number.isNaN(alertEpoch) ? null : alertEpoch,
        emailSubject,
        channel: 'email',
      });
    }
  }

  return announcements;
}

/**
 * Format Date object to IMAP date string format (e.g. "01-Nov-2026").
 * @param {Date} d
 * @returns {string}
 */
function formatImapDate(d) {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const day = String(d.getDate()).padStart(2, '0');
  const mon = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${mon}-${year}`;
}

/**
 * Client for fetching Stockscans announcement alerts from Gmail via IMAP over TLS.
 */
class GmailAlertFetcher {
  /**
   * @param {Object} [options]
   * @param {string} [options.user] - Gmail address (default: djplearner@gmail.com)
   * @param {string} [options.password] - Gmail App Password (default: process.env.GOOGLE_APP_PASSWORD)
   * @param {string} [options.host='imap.gmail.com']
   * @param {number} [options.port=993]
   */
  constructor(options = {}) {
    this.user = options.user || process.env.GMAIL_USER || 'djplearner@gmail.com';
    this.password = options.password || process.env.GOOGLE_APP_PASSWORD || '';
    this.host = options.host || 'imap.gmail.com';
    this.port = options.port || 993;
  }

  /**
   * Fetch announcement alert emails from Gmail.
   *
   * @param {Object} [queryOptions]
   * @param {number} [queryOptions.days=7] - Number of days to look back
   * @param {string} [queryOptions.sinceDate] - IMAP since date (e.g. "01-Nov-2026")
   * @param {number} [queryOptions.limit=50] - Maximum alert emails to fetch
   * @returns {Promise<Array<ParsedAlertAnnouncement>>}
   */
  async fetchAlerts(queryOptions = {}) {
    if (!this.password) {
      throw new Error(
        'GmailAlertFetcher requires GOOGLE_APP_PASSWORD in process.env or constructor options.'
      );
    }

    const limit = queryOptions.limit || 50;
    let sinceStr = queryOptions.sinceDate;
    if (!sinceStr) {
      const days = queryOptions.days || 7;
      const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      sinceStr = formatImapDate(d);
    }

    return new Promise((resolve, reject) => {
      const socket = tls.connect(this.port, this.host, { rejectUnauthorized: false });
      socket.setEncoding('utf8');

      let state = 'init';
      let buffer = '';
      let ids = [];
      let currentIdx = 0;
      const rawMessages = [];

      function sendNext() {
        if (currentIdx >= ids.length) {
          state = 'logout';
          socket.write('a_out LOGOUT\r\n');
          return;
        }
        const id = ids[currentIdx];
        state = 'fetch_' + id;
        buffer = '';
        socket.write(
          `f_${id} FETCH ${id} (INTERNALDATE BODY.PEEK[HEADER.FIELDS (DATE SUBJECT)] BODY[TEXT])\r\n`
        );
      }

      socket.on('data', (chunk) => {
        buffer += chunk;

        if (state === 'init' && buffer.includes('* OK')) {
          buffer = '';
          state = 'login';
          socket.write(`a1 LOGIN "${this.user}" "${this.password}"\r\n`);
        } else if (state === 'login' && buffer.includes('a1 OK')) {
          buffer = '';
          state = 'select';
          socket.write(`a2 SELECT INBOX\r\n`);
        } else if (state === 'login' && (buffer.includes('a1 NO') || buffer.includes('a1 BAD'))) {
          socket.end();
          reject(new Error(`IMAP login failed: ${buffer.trim()}`));
        } else if (state === 'select' && buffer.includes('a2 OK')) {
          buffer = '';
          state = 'search';
          // Search for announcement alerts from notifications@stockscans.in
          socket.write(
            `a3 SEARCH FROM "notifications@stockscans.in" SUBJECT "announcement" SINCE ${sinceStr}\r\n`
          );
        } else if (state === 'search' && buffer.includes('a3 OK')) {
          const match = buffer.match(/\* SEARCH ([\d\s]+)\r\n/);
          const allIds = match ? match[1].trim().split(/\s+/).filter(Boolean) : [];
          ids = allIds.slice(-limit);
          buffer = '';
          if (ids.length === 0) {
            state = 'logout';
            socket.write('a_out LOGOUT\r\n');
          } else {
            sendNext();
          }
        } else if (state.startsWith('fetch_')) {
          const currentId = ids[currentIdx];
          if (buffer.includes(`f_${currentId} OK`)) {
            rawMessages.push({ id: currentId, raw: buffer });
            currentIdx++;
            sendNext();
          }
        } else if (state === 'logout' && buffer.includes('a_out OK')) {
          socket.end();
          const allAlerts = rawMessages.flatMap((msg) =>
            parseStockscansAlertEmail(msg.raw, msg.id)
          );
          resolve(allAlerts);
        }
      });

      socket.on('error', (err) => {
        socket.destroy();
        reject(err);
      });

      // Timeout safety after 60 seconds
      socket.setTimeout(60000, () => {
        socket.destroy();
        reject(new Error('IMAP fetch operation timed out after 60 seconds.'));
      });
    });
  }
}

module.exports = {
  GmailAlertFetcher,
  parseStockscansAlertEmail,
  decodeQuotedPrintable,
  formatImapDate,
};
