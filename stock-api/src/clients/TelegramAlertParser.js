'use strict';

/**
 * @fileoverview Telegram Alert Parser for Stockscans alert exports.
 *
 * Parses exported Telegram chat files (HTML format or JSON format) containing Stockscans alert messages,
 * extracting canonical company tickers via companyMaster, announcement titles, document keys,
 * and message timestamps down to the second.
 *
 * @module clients/TelegramAlertParser
 */

const fs = require('fs');
const path = require('path');
const { resolveCompanyIdentity } = require('../../../packages/jobs-runtime/lib/companyMaster');

/**
 * Extract plain text from Telegram message text structure (which can be a string
 * or an array of mixed strings and entity objects).
 *
 * @param {string|Array<string|Object>} text
 * @returns {string}
 */
function extractTelegramText(text) {
  if (!text) return '';
  if (typeof text === 'string') return text;
  if (Array.isArray(text)) {
    return text
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && item.text) return item.text;
        return '';
      })
      .join('');
  }
  return '';
}

/**
 * Parse an array of Telegram messages (from JSON export) into normalized alert announcement records.
 *
 * @param {Array<Object>} messages - Array of Telegram message objects
 * @returns {Array<import('./GmailAlertFetcher').ParsedAlertAnnouncement>}
 */
function parseTelegramMessages(messages = []) {
  const alerts = [];

  for (const msg of messages) {
    if (!msg || msg.type !== 'message') continue;

    const rawText = extractTelegramText(msg.text);
    if (!rawText) continue;

    // Resolve timestamp
    let epochMs = null;
    const dateStr = msg.date || '';

    if (msg.date_unixtime) {
      epochMs = Number(msg.date_unixtime) * 1000;
    } else if (msg.date) {
      epochMs = new Date(msg.date.includes('+') ? msg.date : `${msg.date}+05:30`).getTime();
    }

    // Match ticker pattern (e.g. NSE:XYZ or BSE:123456)
    const tickerMatch = rawText.match(/\b(NSE|BSE):([A-Za-z0-9_.\-]+)\b/i);
    const docMatch = rawText.match(
      /https?:\/\/(?:assets\.stockscans\.in\/docs|stockscans-assets\.s3\.ap-south-1\.amazonaws\.com\/company-docs)\/([a-zA-Z0-9_.\-]+\.pdf)/i
    );

    // Extract title (first line or text after ticker)
    const lines = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let title = lines[0] || '';
    if (tickerMatch) {
      title = title.replace(tickerMatch[0], '').replace(/^[\s\-:]+/, '');
    }

    if (tickerMatch) {
      const exchange = tickerMatch[1].toUpperCase();
      const symbol = tickerMatch[2].trim();

      alerts.push({
        alertId: `tg_${msg.id || Date.now()}`,
        companyId: `${exchange}:${symbol}`,
        exchange,
        symbol,
        companyName: symbol,
        title: title || rawText.slice(0, 100),
        description: rawText,
        ssDocKey: docMatch ? docMatch[1].trim() : '',
        alertDateStr: dateStr,
        alertEpoch: epochMs,
        emailSubject: 'Telegram Alert',
        channel: 'telegram',
      });
    }
  }

  return alerts;
}

/**
 * Parse a Telegram chat HTML export (messages.html) into normalized alert announcement records.
 *
 * @param {string} htmlContent - HTML export file content
 * @returns {Array<import('./GmailAlertFetcher').ParsedAlertAnnouncement>}
 */
function parseTelegramHtmlExport(htmlContent) {
  if (!htmlContent || typeof htmlContent !== 'string') return [];

  const blocks = htmlContent.split(
    /<div class="message default clearfix[^"]*"\s+id="message(\d+)">/
  );
  const alerts = [];

  for (let i = 1; i < blocks.length; i += 2) {
    const msgId = blocks[i];
    const block = blocks[i + 1];

    if (!block.includes('Announcement alerts') && !block.includes('Watchlist announcements')) {
      continue;
    }

    const dateMatch = block.match(/class="pull_right date details" title="([^"]+)"/);
    const dateStr = dateMatch ? dateMatch[1].trim() : null;
    let epochMs = null;
    if (dateStr) {
      const cleanDate = dateStr.replace(',', '');
      epochMs = new Date(`${cleanDate} +05:30`).getTime();
      if (Number.isNaN(epochMs)) epochMs = null;
    }

    const textMatch = block.match(/<div class="text">([\s\S]*?)<\/div>/);
    if (!textMatch) continue;
    const textContent = textMatch[1];

    // Find all View document links
    const linkRegex = /<a href="([^"]+)">View document<\/a>/g;
    let lastIndex = 0;
    let linkMatch;

    while ((linkMatch = linkRegex.exec(textContent)) !== null) {
      const docUrl = linkMatch[1].trim();
      const segment = textContent.slice(lastIndex, linkMatch.index);
      lastIndex = linkRegex.lastIndex;

      // The last <strong> before this link is the company name
      const strongMatches = [...segment.matchAll(/<strong>([^<]+)<\/strong>/g)];
      if (strongMatches.length === 0) continue;

      const lastStrong = strongMatches[strongMatches.length - 1];
      const companyName = lastStrong[1].replace(/&amp;/g, '&').trim();

      // Everything after </strong> up to the link is the announcement title
      const afterStrong = segment.slice(lastStrong.index + lastStrong[0].length);
      const title = afterStrong
        .replace(/^<br\s*\/?>+/i, '')
        .replace(/<br\s*\/?>+$/i, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const docKeyMatch = docUrl.match(/([a-zA-Z0-9_\-]+\.pdf)/);
      const ssDocKey = docKeyMatch ? docKeyMatch[1] : '';

      // Resolve company identity through companyMaster
      const resolved = resolveCompanyIdentity({ companyName });
      const companyId = resolved?.companyId || null;
      const exchange = resolved?.companyId
        ? resolved.companyId.startsWith('BSE:')
          ? 'BSE'
          : 'NSE'
        : 'NSE';
      const symbol = resolved?.nseTicker || resolved?.bseTicker || companyName;

      alerts.push({
        alertId: `tg_${msgId}`,
        companyId: companyId || `NSE:${symbol}`,
        exchange,
        symbol,
        companyName,
        title: title || 'Corporate Announcement',
        description: title,
        ssDocKey,
        alertDateStr: dateStr,
        alertEpoch: epochMs,
        emailSubject: 'Telegram Alert',
        channel: 'telegram',
      });
    }
  }

  return alerts;
}

/**
 * Parse a Telegram chat export file (JSON or HTML) or directory containing messages.html / result.json.
 *
 * @param {string} targetPath - Path to Telegram export file or folder
 * @returns {Array<import('./GmailAlertFetcher').ParsedAlertAnnouncement>}
 */
function parseTelegramExportFile(targetPath) {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Telegram export path not found: ${targetPath}`);
  }

  let resolvedFile = targetPath;
  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    const htmlCandidate = path.join(targetPath, 'messages.html');
    const jsonCandidate = path.join(targetPath, 'result.json');
    if (fs.existsSync(htmlCandidate)) {
      resolvedFile = htmlCandidate;
    } else if (fs.existsSync(jsonCandidate)) {
      resolvedFile = jsonCandidate;
    } else {
      throw new Error(`No messages.html or result.json found in directory: ${targetPath}`);
    }
  }

  const raw = fs.readFileSync(resolvedFile, 'utf8');

  // HTML format
  if (
    resolvedFile.endsWith('.html') ||
    raw.includes('<!DOCTYPE html>') ||
    raw.includes('<div class="history">')
  ) {
    return parseTelegramHtmlExport(raw);
  }

  // JSON format
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse Telegram export at ${resolvedFile}: ${err.message}`);
  }

  const messages = Array.isArray(data) ? data : data.messages || [];
  return parseTelegramMessages(messages);
}

module.exports = {
  extractTelegramText,
  parseTelegramMessages,
  parseTelegramHtmlExport,
  parseTelegramExportFile,
};
