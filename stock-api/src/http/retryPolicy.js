'use strict';

/**
 * Shared HTTP retry, exponential backoff + jitter, Retry-After parsing,
 * and per-host rate-limit cooldown / pacing helpers.
 *
 * Used across all outbound HTTP transports in stock-api (`HttpClient`,
 * `NseSession`, `NseMcpSession`, `bseHttp`) so every provider gets consistent
 * 429 + transient 5xx/network backoff and shared cooldowns without duplicating
 * retry loops.
 */

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const TRANSIENT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENETUNREACH',
  'ECONNREFUSED',
  'ERR_NETWORK',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
]);

const DEFAULT_MAX_DELAY_MS = 60000;
const DEFAULT_BASE_DELAY_MS = 2500;
const DEFAULT_MAX_429_RETRIES = 5;
const DEFAULT_MAX_TRANSIENT_RETRIES = 2;

/** @param {number} ms */
function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extract hostname key from a URL for per-host pacing and cooldowns.
 *
 * @param {string} url
 * @returns {string}
 */
function hostFor(url) {
  try {
    return new URL(String(url)).host || 'default';
  } catch {
    return 'default';
  }
}

/**
 * Parse a `Retry-After` header (seconds or HTTP-date) from either a plain
 * object (axios) or a Fetch `Headers` instance into milliseconds.
 *
 * @param {Object|Headers|undefined|null} headers
 * @param {number} [now=Date.now()]
 * @param {number} [maxCapMs=120000]
 * @returns {number|null}
 */
function parseRetryAfterMs(headers, now = Date.now(), maxCapMs = 120000) {
  if (!headers) return null;
  const raw =
    typeof headers.get === 'function'
      ? headers.get('retry-after')
      : (headers['retry-after'] ?? headers['Retry-After']);
  if (raw == null || raw === '') return null;
  const asSeconds = Number(raw);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(Math.round(asSeconds * 1000), maxCapMs);
  }
  const asDate = Date.parse(String(raw));
  if (!Number.isNaN(asDate)) {
    return Math.min(Math.max(asDate - now, 0), maxCapMs);
  }
  return null;
}

/**
 * Extract HTTP status from an axios-style or fetch-style error.
 *
 * @param {unknown} err
 * @returns {number|undefined}
 */
function getErrorStatus(err) {
  if (!err || typeof err !== 'object') return undefined;
  if (err.response && typeof err.response.status === 'number') return err.response.status;
  if (typeof err.status === 'number') return err.status;
  return undefined;
}

/**
 * Extract response headers from an axios-style or fetch-style error.
 *
 * @param {unknown} err
 * @returns {Object|Headers|undefined}
 */
function getErrorHeaders(err) {
  if (!err || typeof err !== 'object') return undefined;
  return (err.response && err.response.headers) || err.headers;
}

/**
 * Classify whether an error is retryable (rate-limit 429, 408/5xx, or a known
 * transient network/timeout error). Synthetic errors without HTTP status or
 * transient network codes are NOT retried so unit tests and programming errors
 * fail fast.
 *
 * @param {unknown} err
 * @returns {{ retryable: boolean, isRateLimit: boolean, status: number|undefined }}
 */
function isRetryableHttpError(err) {
  const status = getErrorStatus(err);
  if (status !== undefined) {
    return {
      retryable: RETRYABLE_HTTP_STATUSES.has(status),
      isRateLimit: status === 429,
      status,
    };
  }
  const code = err && typeof err === 'object' ? err.code || err.cause?.code : undefined;
  const isAbort = Boolean(err && typeof err === 'object' && err.name === 'AbortError');
  const retryable = Boolean((code && TRANSIENT_ERROR_CODES.has(String(code))) || isAbort);
  return { retryable, isRateLimit: false, status: undefined };
}

/**
 * Compute equal-jitter exponential backoff delay in milliseconds, honoring any
 * server-supplied `Retry-After` floor up to `maxDelayMs`.
 *
 * @param {Object} [opts]
 * @param {number} [opts.attempt=0] - Zero-based retry attempt index.
 * @param {number} [opts.baseDelayMs=2500]
 * @param {number} [opts.maxDelayMs=60000]
 * @param {number|null} [opts.retryAfterMs=null]
 * @param {() => number} [opts.random=Math.random]
 * @returns {number}
 */
function computeBackoffDelayMs({
  attempt = 0,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
  retryAfterMs = null,
  random = Math.random,
} = {}) {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
  const jittered = Math.round(exp * 0.5 + random() * (exp * 0.5));
  const floor = retryAfterMs != null && Number.isFinite(retryAfterMs) ? retryAfterMs : 0;
  return Math.min(maxDelayMs, Math.max(jittered, floor));
}

/**
 * Per-host cooldown and request-spacing coordinator. Prevents concurrent
 * callers (e.g. `mapWithConcurrency`) from hitting a rate-limited host at the
 * same millisecond once any caller sees a 429 or Retry-After.
 */
class HostRateLimiter {
  /**
   * @param {Object} [opts]
   * @param {(ms: number) => Promise<void>} [opts.sleep]
   * @param {() => number} [opts.now]
   */
  constructor({ sleep = defaultSleep, now = Date.now } = {}) {
    this._sleep = sleep;
    this._now = now;
    /** @type {Map<string, number>} */
    this._cooldownUntil = new Map();
    /** @type {Map<string, number>} */
    this._lastStartAt = new Map();
    /** @type {Map<string, Promise<void>>} */
    this._queues = new Map();
  }

  /**
   * Wait for any active host cooldown and enforce `minIntervalMs` spacing
   * between consecutive request starts for `host`.
   *
   * @param {string} host
   * @param {Object} [opts]
   * @param {number} [opts.minIntervalMs=0]
   * @param {(ms: number) => Promise<void>} [opts.sleep]
   * @returns {Promise<void>}
   */
  waitTurn(host, { minIntervalMs = 0, sleep = this._sleep } = {}) {
    const key = host || 'default';
    const prev = this._queues.get(key) || Promise.resolve();
    const next = prev.then(async () => {
      const now = this._now();
      const cooldownUntil = this._cooldownUntil.get(key) || 0;
      const lastStart = this._lastStartAt.get(key) || 0;
      const spacingUntil = minIntervalMs > 0 && lastStart > 0 ? lastStart + minIntervalMs : 0;
      const waitMs = Math.max(0, cooldownUntil - now, spacingUntil - now);
      if (waitMs > 0) {
        await sleep(waitMs);
      }
      if (cooldownUntil > 0 && now + waitMs >= cooldownUntil) {
        this._cooldownUntil.delete(key);
      }
      this._lastStartAt.set(key, this._now());
    });
    // Keep queue alive even if a caller rejects later.
    this._queues.set(
      key,
      next.catch(() => {})
    );
    return next;
  }

  /**
   * Extend the shared cooldown for `host` after a 429 / Retry-After response.
   *
   * @param {string} host
   * @param {number} delayMs
   */
  noteRateLimit(host, delayMs) {
    if (!Number.isFinite(delayMs) || delayMs <= 0) return;
    const key = host || 'default';
    const until = this._now() + delayMs;
    const prev = this._cooldownUntil.get(key) || 0;
    if (until > prev) this._cooldownUntil.set(key, until);
  }

  /** Clear cooldown and spacing state (primarily for tests). */
  reset() {
    this._cooldownUntil.clear();
    this._lastStartAt.clear();
    this._queues.clear();
  }
}

/**
 * Execute `fn` with per-host pacing, shared cooldowns, and exponential backoff
 * on HTTP 429 and transient 5xx / network errors.
 *
 * @template T
 * @param {string} url
 * @param {() => Promise<T>} fn
 * @param {Object} [opts]
 * @param {HostRateLimiter} [opts.rateLimiter]
 * @param {number} [opts.minIntervalMs=0]
 * @param {number} [opts.max429Retries=5]
 * @param {number} [opts.maxTransientRetries=2]
 * @param {number} [opts.retryBaseDelayMs=2500]
 * @param {number} [opts.maxRetryDelayMs=60000]
 * @param {(ms: number) => Promise<void>} [opts.sleep=defaultSleep]
 * @param {() => number} [opts.random=Math.random]
 * @param {(res: T) => boolean} [opts.isRateLimitResponse]
 * @param {(info: { attempt: number, maxRetries: number, delayMs: number, status: number|undefined, url: string, isRateLimit: boolean }) => void} [opts.onRetry]
 * @returns {Promise<T>}
 */
async function executeWithBackoff(
  url,
  fn,
  {
    rateLimiter,
    minIntervalMs = 0,
    max429Retries = DEFAULT_MAX_429_RETRIES,
    maxTransientRetries = DEFAULT_MAX_TRANSIENT_RETRIES,
    retryBaseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxRetryDelayMs = DEFAULT_MAX_DELAY_MS,
    sleep = defaultSleep,
    random = Math.random,
    isRateLimitResponse,
    onRetry,
  } = {}
) {
  const host = hostFor(url);
  let rateLimitAttempts = 0;
  let transientAttempts = 0;

  for (;;) {
    if (rateLimiter) {
      await rateLimiter.waitTurn(host, { minIntervalMs, sleep });
    }

    try {
      const res = await fn();
      if (isRateLimitResponse && isRateLimitResponse(res)) {
        if (rateLimitAttempts >= max429Retries) return res;
        const retryAfterMs = parseRetryAfterMs(res && res.headers, Date.now(), maxRetryDelayMs);
        const delayMs = computeBackoffDelayMs({
          attempt: rateLimitAttempts,
          baseDelayMs: retryBaseDelayMs,
          maxDelayMs: maxRetryDelayMs,
          retryAfterMs,
          random,
        });
        if (onRetry) {
          onRetry({
            attempt: rateLimitAttempts + 1,
            maxRetries: max429Retries,
            delayMs,
            status: res && res.status,
            url,
            isRateLimit: true,
          });
        }
        if (rateLimiter) {
          rateLimiter.noteRateLimit(host, delayMs);
        } else {
          await sleep(delayMs);
        }
        rateLimitAttempts += 1;
        continue;
      }
      return res;
    } catch (err) {
      const { retryable, isRateLimit, status } = isRetryableHttpError(err);
      if (!retryable) throw err;

      const attempt = isRateLimit ? rateLimitAttempts : transientAttempts;
      const limit = isRateLimit ? max429Retries : maxTransientRetries;
      if (attempt >= limit) throw err;

      const retryAfterMs = parseRetryAfterMs(getErrorHeaders(err), Date.now(), maxRetryDelayMs);
      const delayMs = computeBackoffDelayMs({
        attempt,
        baseDelayMs: isRateLimit ? retryBaseDelayMs : Math.min(retryBaseDelayMs, 1500),
        maxDelayMs: maxRetryDelayMs,
        retryAfterMs,
        random,
      });

      if (onRetry) {
        onRetry({
          attempt: attempt + 1,
          maxRetries: limit,
          delayMs,
          status,
          url,
          isRateLimit,
        });
      }
      if (rateLimiter) {
        rateLimiter.noteRateLimit(host, delayMs);
      } else {
        await sleep(delayMs);
      }
      if (isRateLimit) rateLimitAttempts += 1;
      else transientAttempts += 1;
    }
  }
}

module.exports = {
  RETRYABLE_HTTP_STATUSES,
  TRANSIENT_ERROR_CODES,
  DEFAULT_MAX_DELAY_MS,
  DEFAULT_BASE_DELAY_MS,
  DEFAULT_MAX_429_RETRIES,
  DEFAULT_MAX_TRANSIENT_RETRIES,
  defaultSleep,
  hostFor,
  parseRetryAfterMs,
  getErrorStatus,
  getErrorHeaders,
  isRetryableHttpError,
  computeBackoffDelayMs,
  HostRateLimiter,
  executeWithBackoff,
};
