'use strict';

/**
 * Native messaging request handlers for `tools/api-discovery-extension`.
 * Pure request -> response; unit-testable without stdio.
 */

const {
  saveApiCaptures,
  listApiCaptures,
} = require('../../../packages/jobs-runtime/lib/apiCapture');

/**
 * Handle a single JSON message from the Chrome extension.
 *
 * @param {Object} msg
 * @returns {Object}
 */
function handle(msg) {
  switch (msg && msg.type) {
    case 'ping':
      return { ok: true, host: 'stockmarket-api-discovery', version: 1 };
    case 'commit': {
      if (!Array.isArray(msg.captures)) {
        throw new Error('commit needs { captures[] }');
      }
      const res = saveApiCaptures(msg.captures, { goal: msg.goal || null });
      return {
        ok: true,
        saved: res.saved,
        inserted: res.inserted,
        updated: res.updated,
        hosts: res.hosts,
      };
    }
    case 'list': {
      const records = listApiCaptures({ host: msg.host, date: msg.date });
      return { ok: true, count: records.length, records };
    }
    default:
      throw new Error(`unknown message type: ${msg && msg.type}`);
  }
}

/**
 * Exception-safe wrapper returning `{ ok: false, error }` on failure.
 *
 * @param {Object} msg
 * @returns {Object}
 */
function safeHandle(msg) {
  try {
    return handle(msg);
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = { handle, safeHandle };
