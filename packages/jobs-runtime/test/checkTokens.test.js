'use strict';

const { decodeJwtExpiry, formatRemaining, runTokenChecks } = require('../scripts/checkTokens');

function makeJwt(payload) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${hdr}.${body}.sig`;
}

describe('checkTokens', () => {
  describe('decodeJwtExpiry', () => {
    it('decodes valid future JWT exp claim', () => {
      const futureSec = Math.floor(Date.now() / 1000) + 3600;
      const decoded = decodeJwtExpiry(makeJwt({ exp: futureSec }));
      expect(decoded).not.toBeNull();
      expect(decoded.isExpired).toBe(false);
      expect(decoded.expMs).toBe(futureSec * 1000);
    });

    it('detects expired JWT exp claim', () => {
      const pastSec = Math.floor(Date.now() / 1000) - 600;
      const decoded = decodeJwtExpiry(makeJwt({ exp: pastSec }));
      expect(decoded).not.toBeNull();
      expect(decoded.isExpired).toBe(true);
    });

    it('returns null for non-JWT or missing exp', () => {
      expect(decodeJwtExpiry(null)).toBeNull();
      expect(decodeJwtExpiry('not-a-jwt')).toBeNull();
      expect(decodeJwtExpiry(makeJwt({ sub: '123' }))).toBeNull();
    });
  });

  describe('formatRemaining', () => {
    it('formats future and past expiries cleanly', () => {
      const now = 1_700_000_000_000;
      expect(formatRemaining(now + 90 * 60000, now)).toBe('expires in 1h 30m');
      expect(formatRemaining(now - 2 * 86400000, now)).toBe('expired 2d 0h ago');
    });
  });

  describe('runTokenChecks', () => {
    it('returns ok=true when all configured tokens are valid and skips unset ones', async () => {
      const { ok, results } = await runTokenChecks([
        async () => ({ name: 'Stockscans', envVar: 'STOCKSCANS_AUTH_TOKEN', status: 'valid' }),
        async () => ({ name: 'Twitter', envVar: 'TWITTER_AUTH_TOKEN', status: 'not_configured' }),
      ]);
      expect(ok).toBe(true);
      expect(results).toHaveLength(2);
    });

    it('returns ok=false when any configured token is expired or errored', async () => {
      const { ok } = await runTokenChecks([
        async () => ({ name: 'Stockscans', envVar: 'STOCKSCANS_AUTH_TOKEN', status: 'valid' }),
        async () => ({
          name: 'Learnyst (soic)',
          envVar: 'LEARNYST_SOIC_AUTH_TOKEN',
          status: 'expired',
        }),
      ]);
      expect(ok).toBe(false);
    });
  });
});
