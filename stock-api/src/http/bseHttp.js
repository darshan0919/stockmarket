'use strict';

// BSE returns malformed response headers that break axios/https' parser; undici's
// fetch tolerates them. Node 18+ exposes a global fetch backed by undici, so we use
// that and fall back to the undici package if a global isn't present.
let _fetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
if (!_fetch) {
  // eslint-disable-next-line global-require
  _fetch = require('undici').fetch;
}

const { HostRateLimiter, executeWithBackoff, defaultSleep } = require('./retryPolicy');

const BSE_API_URL = 'https://api.bseindia.com/BseIndiaAPI/api';
const BSE_REQUEST_TIMEOUT_MS = 12000;
const bseRateLimiter = new HostRateLimiter();

const BSE_BROWSER_HEADERS = {
  Referer: 'https://www.bseindia.com/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
};

/**
 * Build a BSE API URL with query params.
 * @param {string} path - Path under BSE_API_URL (e.g. 'SecurityPosition/w').
 * @param {Record<string, string|number>} [params]
 * @returns {string}
 */
function buildBseUrl(path, params = {}) {
  const url = new URL(`${BSE_API_URL}/${path.replace(/^\//, '')}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

async function bseFetchWithBackoff(
  url,
  {
    headers = BSE_BROWSER_HEADERS,
    timeout = BSE_REQUEST_TIMEOUT_MS,
    fetchFn = _fetch,
    rateLimiter = bseRateLimiter,
    minIntervalMs = 200,
    max429Retries = 4,
    maxTransientRetries = 2,
    retryBaseDelayMs = 2000,
    maxRetryDelayMs = 60000,
    sleep = defaultSleep,
    errorPrefix = 'BSE request',
  } = {}
) {
  return executeWithBackoff(
    url,
    async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const response = await fetchFn(url, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        const data = await response.text();
        if (!response.ok) {
          const err = new Error(`${errorPrefix} failed with status ${response.status}`);
          err.status = response.status;
          err.headers = response.headers;
          throw err;
        }
        return { data, status: response.status };
      } finally {
        clearTimeout(timer);
      }
    },
    {
      rateLimiter,
      minIntervalMs,
      max429Retries,
      maxTransientRetries,
      retryBaseDelayMs,
      maxRetryDelayMs,
      sleep,
      onRetry: ({ attempt, maxRetries, delayMs, status }) => {
        const label = status != null ? status : 'transient error';
        process.stderr.write(
          `[bseHttp] ${label} from ${url} — retry ${attempt}/${maxRetries} in ${Math.round(delayMs / 1000)}s\n`
        );
      },
    }
  );
}

/**
 * GET text from the BSE API.
 * @param {string} path
 * @param {Object} [options] - { params, timeout, minIntervalMs, max429Retries, maxTransientRetries, retryBaseDelayMs, sleep, fetchFn, rateLimiter }
 * @returns {Promise<{ data: string, status: number }>}
 */
async function bseGetText(path, options = {}) {
  const { params = {}, ...rest } = options;
  const url = buildBseUrl(path, params);
  return bseFetchWithBackoff(url, { ...rest, errorPrefix: 'BSE request' });
}

/**
 * GET JSON from the BSE API.
 * @param {string} path
 * @param {Object} [options]
 * @returns {Promise<*>}
 */
async function bseGetJson(path, options = {}) {
  const { data } = await bseGetText(path, options);
  return JSON.parse(data);
}

const BSE_XBRL_FILES_URL = 'https://www.bseindia.com/XBRLFILES/';

/**
 * GET a raw XBRL/iXBRL file from BSE's XBRLFILES store (needs browser UA + Referer).
 * @param {string} fileName - `XMLName`/`Consol_XMLName` value from BSE result rows.
 * @param {Object} [options] - { timeout }
 * @returns {Promise<string>}
 */
async function bseGetXbrlFile(fileName, options = {}) {
  const { timeout = 30000, ...rest } = options;
  const name = String(fileName);
  let url;
  if (/^https?:/i.test(name)) url = name;
  else if (name.startsWith('/')) url = `https://www.bseindia.com${name}`;
  else if (/^XBRL/i.test(name)) url = `https://www.bseindia.com/${name}`;
  else url = `${BSE_XBRL_FILES_URL}${name}`;
  const { data } = await bseFetchWithBackoff(url, {
    ...rest,
    timeout,
    headers: { ...BSE_BROWSER_HEADERS, Accept: '*/*' },
    errorPrefix: 'BSE XBRL file request',
  });
  return data;
}

module.exports = {
  BSE_XBRL_FILES_URL,
  bseGetXbrlFile,
  BSE_API_URL,
  BSE_REQUEST_TIMEOUT_MS,
  BSE_BROWSER_HEADERS,
  bseRateLimiter,
  bseFetchWithBackoff,
  buildBseUrl,
  bseGetText,
  bseGetJson,
};
