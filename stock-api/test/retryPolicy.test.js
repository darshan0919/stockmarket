'use strict';

const {
  parseRetryAfterMs,
  isRetryableHttpError,
  computeBackoffDelayMs,
  HostRateLimiter,
  executeWithBackoff,
} = require('../src/http/retryPolicy');
const { HttpClient } = require('../src/http/HttpClient');
const { NseSession } = require('../src/http/nseSession');
const { bseGetText } = require('../src/http/bseHttp');
const { NseMcpSession } = require('../src/http/nseMcpSession');

describe('retryPolicy helpers', () => {
  test('parseRetryAfterMs parses seconds, HTTP-date, Fetch Headers, and caps at maxCapMs', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(parseRetryAfterMs({ 'retry-after': '7' }, now)).toBe(7000);
    expect(parseRetryAfterMs({ 'Retry-After': '300' }, now, 60000)).toBe(60000);
    expect(parseRetryAfterMs({ 'retry-after': 'Thu, 10 Dec 2026 00:00:15 GMT' }, now)).toBe(15000);
    expect(parseRetryAfterMs(new Headers({ 'Retry-After': '12' }), now)).toBe(12000);
    expect(parseRetryAfterMs({}, now)).toBeNull();
  });

  test('isRetryableHttpError classifies 429, 5xx, transient network codes, and excludes 400/401/403/404 and plain Errors', () => {
    expect(isRetryableHttpError({ response: { status: 429 } })).toEqual({
      retryable: true,
      isRateLimit: true,
      status: 429,
    });
    expect(isRetryableHttpError({ response: { status: 503 } })).toEqual({
      retryable: true,
      isRateLimit: false,
      status: 503,
    });
    expect(isRetryableHttpError({ code: 'ECONNRESET' })).toEqual({
      retryable: true,
      isRateLimit: false,
      status: undefined,
    });
    expect(isRetryableHttpError({ response: { status: 403 } }).retryable).toBe(false);
    expect(isRetryableHttpError(new Error('boom')).retryable).toBe(false);
  });

  test('computeBackoffDelayMs respects exponential backoff, jitter, Retry-After floor, and max cap', () => {
    expect(
      computeBackoffDelayMs({
        attempt: 0,
        baseDelayMs: 2000,
        maxDelayMs: 60000,
        random: () => 0,
      })
    ).toBe(1000);
    expect(
      computeBackoffDelayMs({
        attempt: 2,
        baseDelayMs: 2000,
        maxDelayMs: 60000,
        random: () => 1,
      })
    ).toBe(8000);
    expect(
      computeBackoffDelayMs({
        attempt: 0,
        baseDelayMs: 2000,
        maxDelayMs: 60000,
        retryAfterMs: 15000,
        random: () => 0,
      })
    ).toBe(15000);
  });

  test('HostRateLimiter enforces shared cooldown and minIntervalMs spacing', async () => {
    let clock = 1000;
    const sleeps = [];
    const limiter = new HostRateLimiter({
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    await limiter.waitTurn('www.stockscans.in', { minIntervalMs: 200 });
    await limiter.waitTurn('www.stockscans.in', { minIntervalMs: 200 });
    expect(sleeps).toEqual([200]);

    limiter.noteRateLimit('www.stockscans.in', 5000);
    await limiter.waitTurn('www.stockscans.in', { minIntervalMs: 200 });
    expect(sleeps[1]).toBe(5000);
  });

  test('executeWithBackoff separates 429 and transient retry budgets', async () => {
    const waits = [];
    let calls = 0;
    const out = await executeWithBackoff(
      'https://www.stockscans.in/api/test',
      async () => {
        calls += 1;
        if (calls === 1) {
          const e = new Error('rate limited');
          e.response = { status: 429, headers: { 'retry-after': '4' } };
          throw e;
        }
        if (calls === 2) {
          const e = new Error('reset');
          e.code = 'ECONNRESET';
          throw e;
        }
        return 'ok';
      },
      {
        max429Retries: 2,
        maxTransientRetries: 1,
        retryBaseDelayMs: 1000,
        sleep: async (ms) => waits.push(ms),
        random: () => 0,
      }
    );
    expect(out).toBe('ok');
    expect(calls).toBe(3);
    expect(waits[0]).toBe(4000);
    expect(waits[1]).toBe(500);
  });
});

describe('Transport integrations with rate-limit backoff', () => {
  test('HttpClient retries 429 responses even when validateStatus returns true', async () => {
    const waits = [];
    let calls = 0;
    const http = new HttpClient({
      minIntervalMs: 0,
      max429Retries: 2,
      retryBaseDelayMs: 1000,
      sleep: async (ms) => waits.push(ms),
      axiosInstance: {
        get: async () => {
          calls += 1;
          if (calls === 1)
            return { status: 429, headers: { 'retry-after': '3' }, data: 'slow down' };
          return { status: 200, headers: {}, data: 'ok' };
        },
      },
    });

    const res = await http.get('https://www.screener.in/company/INFY/', {
      validateStatus: () => true,
    });
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
    expect(waits).toEqual([3000]);
  });

  test('NseSession retries 429 with backoff without clearing session cookies unnecessarily', async () => {
    const waits = [];
    let apiCalls = 0;
    const session = new NseSession({
      minIntervalMs: 0,
      max429Retries: 2,
      retryBaseDelayMs: 1000,
      sleep: async (ms) => waits.push(ms),
      axiosInstance: {
        get: async (url) => {
          if (url === NseSession.HOME_URL) {
            return { headers: { 'set-cookie': ['nsit=abc; Path=/'] }, data: '' };
          }
          apiCalls += 1;
          if (apiCalls === 1) {
            const err = new Error('429');
            err.response = { status: 429, headers: { 'retry-after': '2' } };
            throw err;
          }
          return { data: { ok: true } };
        },
      },
    });

    const res = await session.get('/quote-equity?symbol=INFY');
    expect(res.data).toEqual({ ok: true });
    expect(apiCalls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  test('bseGetText retries 429 honoring Retry-After and gives up immediately on 404', async () => {
    const waits = [];
    let calls = 0;
    const res = await bseGetText('SecurityPosition/w', {
      minIntervalMs: 0,
      sleep: async (ms) => waits.push(ms),
      rateLimiter: new HostRateLimiter({ sleep: async (ms) => waits.push(ms) }),
      fetchFn: async () => {
        calls += 1;
        if (calls === 1) {
          return {
            ok: false,
            status: 429,
            headers: new Headers({ 'Retry-After': '3' }),
            text: async () => 'Too Many Requests',
          };
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => '{"ok":1}' };
      },
    });
    expect(res.data).toBe('{"ok":1}');
    expect(calls).toBe(2);
    expect(waits).toEqual([3000]);

    let notFoundCalls = 0;
    await expect(
      bseGetText('Missing/w', {
        minIntervalMs: 0,
        sleep: async () => {},
        rateLimiter: new HostRateLimiter({ sleep: async () => {} }),
        fetchFn: async () => {
          notFoundCalls += 1;
          return { ok: false, status: 404, headers: new Headers(), text: async () => 'Not found' };
        },
      })
    ).rejects.toThrow('status 404');
    expect(notFoundCalls).toBe(1);
  });

  test('NseMcpSession retries 429 on callTool', async () => {
    const waits = [];
    let postCount = 0;
    const session = new NseMcpSession({
      minIntervalMs: 0,
      max429Retries: 2,
      retryBaseDelayMs: 1000,
      sleep: async (ms) => waits.push(ms),
      axiosInstance: {
        post: async () => {
          postCount += 1;
          if (postCount === 1) {
            return { headers: { 'mcp-session-id': 's1' }, data: {} };
          }
          if (postCount === 2) {
            const err = new Error('429');
            err.response = { status: 429, headers: { 'retry-after': '5' } };
            throw err;
          }
          return {
            headers: {},
            data: 'data:{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"{\\"ok\\":true}"}]}}\n',
          };
        },
      },
    });

    const out = await session.callTool(NseMcpSession.CMMKT_URL, 'ping', {});
    expect(out).toEqual({ ok: true });
    expect(waits).toEqual([5000]);
  });
});
