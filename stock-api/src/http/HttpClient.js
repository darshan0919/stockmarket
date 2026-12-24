'use strict';

const axios = require('axios');
const { apiUsageCounter } = require('@stock/cloud-utils');
const {
  HostRateLimiter,
  executeWithBackoff,
  DEFAULT_BASE_DELAY_MS,
  DEFAULT_MAX_DELAY_MS,
  DEFAULT_MAX_429_RETRIES,
  DEFAULT_MAX_TRANSIENT_RETRIES,
} = require('./retryPolicy');

// Host substring → short label used for API-usage attribution (see
// apiUsageCounter.js / packages/jobs-runtime/lib/apiUsageTracker.js). Checked
// in order; first match wins. Kept intentionally small and host-based (not a
// per-endpoint map) — the audit need is "how many calls did this job make
// to Stockscans vs NSE vs BSE vs Screener vs Perplexity", not per-endpoint
// granularity, and a host-substring list survives new endpoints being added
// to any client with zero maintenance here.
const API_LABELS = [
  ['stockscans.in', 'stockscans'],
  ['screener.in', 'screener'],
  ['nseindia.com', 'nse'],
  ['bseindia.com', 'bse'],
  ['perplexity.ai', 'perplexity'],
  ['tradingview.com', 'tradingview'],
  ['indiamtf.com', 'indiamtf'],
  ['mtf.trading', 'mtftrading'],
];

/** Derive a short API label from a request URL for usage-tracking purposes. */
function apiLabelFor(url) {
  const s = String(url || '');
  for (const [needle, label] of API_LABELS) {
    if (s.includes(needle)) return label;
  }
  return 'other';
}

/**
 * Thin, injectable HTTP wrapper around axios.
 *
 * Holds the cross-cutting concerns every client shares — default User-Agent,
 * timeout, a single retry hook, and API-usage tracking — so the client
 * classes contain *only* endpoint logic (SRP). Inject a custom instance in
 * tests to avoid real network.
 *
 * Every request/response here is recorded via apiUsageCounter, attributed to
 * the `jobName` this instance was constructed with (a no-op if none was
 * given — tracking is opt-in). There is NO shared/global "active job" —
 * jobName lives on the HttpClient INSTANCE, passed down explicitly from
 * whichever script constructed it (directly, or via a *Client class's own
 * `jobName` constructor option — see StockscansClient.js etc.), never read
 * from ambient process state. This means two HttpClient instances in the
 * same process — even concurrently, even for different jobs — never
 * interfere with each other's counts (see apiUsageCounter.js's header for
 * the incident this fixes). Recorded under a short host label
 * (stockscans/screener/nse/bse/perplexity/other) derived from the URL. This
 * is the single choke point for outbound HTTP in this repo (every client in
 * stock-api/src/clients/*.js is constructed with an HttpClient instance), so
 * instrumenting here — rather than each client — automatically covers every
 * current and future API-calling job with zero per-endpoint changes.
 *
 * @example
 * const http = new HttpClient({ timeout: 30000, jobName: 'daily-gainers-signal-stockmarket' });
 * const { data } = await http.get('https://...', { headers });
 */
class HttpClient {
  /**
   * @param {Object} [opts]
   * @param {number} [opts.timeout=30000] - Default per-request timeout (ms).
   * @param {string} [opts.userAgent]     - Default User-Agent header.
   * @param {string} [opts.jobName]       - Job name (jobs/Scheduled/<name>) to attribute
   *   this instance's calls to for API-usage auditing. Omit for an untracked/ad-hoc call
   *   (tracking simply no-ops). Lives on the instance, not any shared/global state.
   * @param {import('axios').AxiosInstance} [opts.axiosInstance] - Override (for tests).
   * @param {number} [opts.max429Retries=5] - Max retries on HTTP 429 before giving up
   *   and letting the error propagate. Set to 0 to disable.
   * @param {number} [opts.maxTransientRetries=2] - Max retries on 408/5xx/transient
   *   network errors (`ECONNRESET`, `ETIMEDOUT`, etc.).
   * @param {number} [opts.retryBaseDelayMs=2500] - Base delay for exponential backoff
   *   with equal jitter, honoring `Retry-After` when present.
   * @param {number} [opts.maxRetryDelayMs=60000] - Cap per retry wait (ms).
   * @param {number} [opts.minIntervalMs=0] - Minimum gap (ms) between consecutive
   *   requests to the same host on this client.
   * @param {HostRateLimiter} [opts.rateLimiter] - Optional shared per-host cooldown
   *   and pacing coordinator (defaults to an instance-scoped limiter).
   * @param {(ms: number) => Promise<void>} [opts.sleep] - Injectable delay fn (for tests).
   */
  constructor({
    timeout = 30000,
    userAgent,
    jobName,
    axiosInstance,
    max429Retries = DEFAULT_MAX_429_RETRIES,
    maxTransientRetries = DEFAULT_MAX_TRANSIENT_RETRIES,
    retryBaseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxRetryDelayMs = DEFAULT_MAX_DELAY_MS,
    minIntervalMs = 0,
    rateLimiter,
    sleep,
  } = {}) {
    this.timeout = timeout;
    this.jobName = jobName || null;
    this.userAgent =
      userAgent ||
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36';
    this.axios = axiosInstance || axios.create();
    this.max429Retries = max429Retries;
    this.maxTransientRetries = maxTransientRetries;
    this.retryBaseDelayMs = retryBaseDelayMs;
    this.maxRetryDelayMs = maxRetryDelayMs;
    this.minIntervalMs = minIntervalMs;
    this._sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.rateLimiter = rateLimiter || new HostRateLimiter({ sleep: this._sleep });
  }

  /**
   * Runs `fn` (one axios call) with per-host pacing, shared 429 cooldowns,
   * and exponential backoff on 429 and transient 5xx/network errors.
   * @param {string} url - for logging and host keying.
   * @param {() => Promise<import('axios').AxiosResponse>} fn
   * @param {Object} [opts]
   * @param {boolean} [opts.retryOn429Response=false] - Retry when `validateStatus`
   *   returns a 429 response instead of rejecting.
   */
  async _withRetry(url, fn, { retryOn429Response = false } = {}) {
    return executeWithBackoff(url, fn, {
      rateLimiter: this.rateLimiter,
      minIntervalMs: this.minIntervalMs,
      max429Retries: this.max429Retries,
      maxTransientRetries: this.maxTransientRetries,
      retryBaseDelayMs: this.retryBaseDelayMs,
      maxRetryDelayMs: this.maxRetryDelayMs,
      sleep: this._sleep,
      isRateLimitResponse: retryOn429Response ? (res) => res && res.status === 429 : undefined,
      onRetry: ({ attempt, maxRetries, delayMs, status }) => {
        const label = status != null ? status : 'transient error';
        process.stderr.write(
          `[HttpClient] ${label} from ${url} — retry ${attempt}/${maxRetries} in ${Math.round(delayMs / 1000)}s\n`
        );
      },
    });
  }

  /** @param {Object} [headers] */
  _headers(headers = {}) {
    return { 'User-Agent': this.userAgent, ...headers };
  }

  /** Record one outbound call for API-usage auditing. Never throws. */
  _track(url, ok) {
    try {
      apiUsageCounter.record(this.jobName, { api: apiLabelFor(url), ok });
    } catch {
      // Tracking must never break a real request — swallow any error here.
    }
  }

  /**
   * @param {string} url
   * @param {Object} [options] - { params, headers, timeout, responseType, validateStatus }
   * @returns {Promise<import('axios').AxiosResponse>}
   */
  async get(url, { params, headers, timeout, responseType, validateStatus } = {}) {
    try {
      const res = await this._withRetry(
        url,
        () =>
          this.axios.get(url, {
            params,
            headers: this._headers(headers),
            timeout: timeout ?? this.timeout,
            responseType,
            ...(validateStatus ? { validateStatus } : {}),
          }),
        { retryOn429Response: Boolean(validateStatus) }
      );
      this._track(url, true);
      return res;
    } catch (err) {
      this._track(url, false);
      throw err;
    }
  }

  /**
   * @param {string} url
   * @param {*} body
   * @param {Object} [options] - { headers, timeout }
   * @returns {Promise<import('axios').AxiosResponse>}
   */
  async post(url, body, { headers, timeout } = {}) {
    try {
      const res = await this._withRetry(url, () =>
        this.axios.post(url, body, {
          headers: this._headers(headers),
          timeout: timeout ?? this.timeout,
        })
      );
      this._track(url, true);
      return res;
    } catch (err) {
      this._track(url, false);
      throw err;
    }
  }

  /**
   * @param {string} url
   * @param {*} body
   * @param {Object} [options] - { headers, timeout }
   * @returns {Promise<import('axios').AxiosResponse>}
   */
  async put(url, body, { headers, timeout } = {}) {
    try {
      const res = await this._withRetry(url, () =>
        this.axios.put(url, body, {
          headers: this._headers(headers),
          timeout: timeout ?? this.timeout,
        })
      );
      this._track(url, true);
      return res;
    } catch (err) {
      this._track(url, false);
      throw err;
    }
  }

  /**
   * @param {string} url
   * @param {Object} [options] - { headers, timeout, data } - `data` is a
   *   request body for DELETE calls that need one (e.g. Stockscans'
   *   `DELETE /api/user/watchlists` takes `{watchlistId}` in the body, not
   *   as a path param — confirmed live, the path-param form 404s).
   * @returns {Promise<import('axios').AxiosResponse>}
   */
  async delete(url, { headers, timeout, data } = {}) {
    try {
      const res = await this._withRetry(url, () =>
        this.axios.delete(url, {
          headers: this._headers(headers),
          timeout: timeout ?? this.timeout,
          data,
        })
      );
      this._track(url, true);
      return res;
    } catch (err) {
      this._track(url, false);
      throw err;
    }
  }
}

module.exports = { HttpClient, apiLabelFor };
