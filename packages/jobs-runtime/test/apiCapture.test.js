'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

let tmpRoot;
let apiCapture;
let db;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'api-cap-'));
  process.env.DATA_V2_DIR = tmpRoot;
  jest.resetModules();
  db = require('../lib/db');
  apiCapture = require('../lib/apiCapture');
});

afterEach(() => {
  delete process.env.DATA_V2_DIR;
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('redaction and normalization', () => {
  test('redacts sensitive headers while keeping header names', () => {
    const { sanitized, authHeaders } = apiCapture.redactHeaders({
      Authorization: 'Bearer secret.jwt.token',
      lystauthorization: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.aaaabbbbcccc.ddddeeeeffff',
      'Content-Type': 'application/json',
      Cookie: 'sid=abc',
    });

    expect(sanitized.Authorization).toBe('<REDACTED>');
    expect(sanitized.lystauthorization).toBe('<REDACTED>');
    expect(sanitized.Cookie).toBe('<REDACTED>');
    expect(sanitized['Content-Type']).toBe('application/json');
    expect(authHeaders).toEqual(['authorization', 'lystauthorization', 'cookie']);
  });

  test('redacts sensitive JSON keys, Bearer strings, and JWTs recursively', () => {
    const out = apiCapture.redactPayload({
      token: 'secret-value',
      nested: {
        jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload_123456.signature_123',
        password: 'pw',
        courseId: '189631',
      },
    });

    expect(out.token).toBe('<REDACTED>');
    expect(out.nested.jwt).toBe('<REDACTED_JWT>');
    expect(out.nested.password).toBe('<REDACTED>');
    expect(out.nested.courseId).toBe('189631');
  });

  test('normalizes numeric IDs, UUIDs, and hex hashes in paths', () => {
    expect(apiCapture.normalizePath('/learner/v17/courses/193297/lessons/4768154')).toBe(
      '/learner/v17/courses/:id/lessons/:id'
    );
    expect(apiCapture.normalizePath('/v1/items/550e8400-e29b-41d4-a716-446655440000/details')).toBe(
      '/v1/items/:uuid/details'
    );
    expect(apiCapture.normalizePath('/v6/schools/eb5ba4dd2e7b49e5878996195f493ae8/file')).toBe(
      '/v6/schools/:hash/file'
    );
  });

  test('extracts GraphQL operationName', () => {
    expect(
      apiCapture.extractOperationName({
        operationName: 'ShowBundleCourses',
        query: 'query ShowBundleCourses { id }',
      })
    ).toBe('ShowBundleCourses');
  });
});

describe('schema inference and merging', () => {
  test('marks fields present in only one observation as optional', () => {
    const s1 = apiCapture.inferSchema({ id: 1, title: 'Intro', tags: ['a'] });
    const s2 = apiCapture.inferSchema({ id: 2, title: 'Next', subtitle: 'Sub', tags: [] });
    const merged = apiCapture.mergeSchemas(s1, s2);

    expect(merged.properties.id.type).toBe('integer');
    expect(merged.properties.id.optional).toBeUndefined();
    expect(merged.properties.subtitle.optional).toBe(true);
    expect(merged.properties.tags.items.type).toBe('string');
  });
});

describe('HAR parsing and DB persistence', () => {
  test('parses HAR entries, skips static assets, persists deduped records via db.js, and generates schema doc', () => {
    const har = {
      log: {
        entries: [
          {
            startedDateTime: '2026-12-20T04:00:00.000Z',
            _resourceType: 'image',
            request: { url: 'https://learn.chartitude.com/logo.png', method: 'GET', headers: [] },
            response: { status: 200, headers: [], content: { mimeType: 'image/png' } },
          },
          {
            startedDateTime: '2026-12-20T04:01:00.000Z',
            _resourceType: 'xhr',
            request: {
              url: 'https://apig.learnyst.com/learner/v17/courses/193297?token=secret123',
              method: 'GET',
              headers: [{ name: 'lystauthorization', value: 'Bearer secret-abc' }],
            },
            response: {
              status: 200,
              headers: [{ name: 'content-type', value: 'application/json' }],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({ courseId: 193297, lessons: [{ id: 1, title: 'Entry' }] }),
              },
            },
          },
        ],
      },
    };

    const parsed = apiCapture.parseHarEntries(har);
    expect(parsed).toHaveLength(1);

    const res1 = apiCapture.saveApiCaptures(parsed, { goal: 'Discover Chartitude modules' });
    expect(res1.saved).toBe(1);
    expect(res1.inserted).toBe(1);

    // Re-saving same logical endpoint updates rather than duplicating
    const res2 = apiCapture.saveApiCaptures(parsed, { goal: 'Discover Chartitude modules' });
    expect(res2.saved).toBe(1);
    expect(res2.inserted).toBe(0);
    expect(res2.updated).toBe(1);

    const stored = apiCapture.listApiCaptures({ host: 'apig.learnyst.com' });
    expect(stored).toHaveLength(1);
    expect(stored[0].normalizedPath).toBe('/learner/v17/courses/:id');
    expect(stored[0].authHeaders).toEqual(['lystauthorization']);
    expect(stored[0].exampleUrls[0]).toContain('token=%3CREDACTED%3E');
    expect(stored[0].hitCount).toBe(2);

    const events = db.find('events', { type: 'api_capture' });
    expect(events).toHaveLength(1);

    const doc = apiCapture.generateSchemaDoc({ host: 'apig.learnyst.com', captures: stored });
    expect(doc).toContain('# apig API Schemas');
    expect(doc).toContain('/learner/v17/courses/:id');
    expect(doc).toContain('lystauthorization');
  });
});

describe('native-host handlers and extension id matching', () => {
  test('ping, commit, list, and deterministic extensionId match manifest key', () => {
    const handlers = require('../../../tools/api-discovery-extension/native-host/handlers');
    const install = require('../../../tools/api-discovery-extension/native-host/install');
    const extManifest = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../../../tools/api-discovery-extension/manifest.json'),
        'utf8'
      )
    );

    const extId = install.extensionIdFromKey(extManifest.key);
    expect(extId).toMatch(/^[a-p]{32}$/);

    expect(handlers.safeHandle({ type: 'ping' }).ok).toBe(true);

    const commitRes = handlers.safeHandle({
      type: 'commit',
      goal: 'Test host commit',
      captures: [
        {
          url: 'https://api.example.com/v1/items/42',
          method: 'GET',
          status: 200,
          responseBody: { id: 42, name: 'Test' },
        },
      ],
    });
    expect(commitRes.ok).toBe(true);
    expect(commitRes.saved).toBe(1);

    const listRes = handlers.safeHandle({ type: 'list', host: 'api.example.com' });
    expect(listRes.ok).toBe(true);
    expect(listRes.count).toBe(1);

    const badRes = handlers.safeHandle({ type: 'unknown_cmd' });
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toMatch(/unknown message type/);
  });
});
