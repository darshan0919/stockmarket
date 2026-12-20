'use strict';

/**
 * apiCapture.js — Sanitized API & UI discovery store built on Data Ecosystem v2 (`events` collection).
 *
 * Persists deduplicated endpoint signatures (`type: 'api_capture'`) into `events-YYYY.json`
 * via `lib/db.js`, auto-redacting secrets (tokens, cookies, CSRF headers, JWTs), normalizing
 * dynamic path parameters, inferring/merging request & response JSON schemas, and generating
 * `docs/<provider>-api-schemas.md` drafts with JSDoc `@typedef` skeletons.
 */

const crypto = require('crypto');
const db = require('./db');
const { nowIstIso } = require('./ist');

const todayIst = () => nowIstIso().slice(0, 10);

const CREATOR = 'api-discovery';
const RECORD_TYPE = 'api_capture';

const SENSITIVE_HEADER_RE =
  /^(authorization|lystauthorization|proxy-authorization|cookie|set-cookie|x-csrf-token|x-xsrf-token|x-api-key|x-auth-token|x-access-token|x-session-id|api-key)$/i;

const SENSITIVE_KEY_RE =
  /^(token|auth|auth_?token|access_?token|refresh_?token|id_?token|secret|password|passwd|api_?key|session|session_?id|csrf|xsrf|cookie|sig|signature)$/i;

const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const BEARER_RE = /^Bearer\s+.+/i;

const MAX_SCHEMA_DEPTH = 5;
const MAX_SCHEMA_KEYS = 40;
const MAX_SAMPLE_CHARS = 1600;
const MAX_UI_TRIGGERS = 10;

/**
 * @typedef {Object} UiTrigger
 * @property {string} [pageUrl]
 * @property {string} [action]
 * @property {string} [selector]
 * @property {string} [text]
 */

/**
 * @typedef {Object} RawApiCapture
 * @property {string} url
 * @property {string} [method]
 * @property {number} [status]
 * @property {Record<string, string>|Array<{name: string, value: string}>} [requestHeaders]
 * @property {Record<string, string>|Array<{name: string, value: string}>} [responseHeaders]
 * @property {unknown} [requestBody]
 * @property {unknown} [responseBody]
 * @property {string} [mimeType]
 * @property {UiTrigger} [uiTrigger]
 * @property {string} [capturedAt]
 */

/**
 * @typedef {Object} ApiCaptureRecord
 * @property {string} id
 * @property {'api_capture'} type
 * @property {string} creator
 * @property {string} date
 * @property {string} host
 * @property {string} method
 * @property {string} normalizedPath
 * @property {string|null} operationName
 * @property {string} endpointKey
 * @property {string} summary
 * @property {string|null} goal
 * @property {string[]} authHeaders
 * @property {string[]} queryParams
 * @property {number[]} statusCodes
 * @property {Record<string, unknown>|null} requestSchema
 * @property {Record<string, unknown>|null} responseSchema
 * @property {unknown} requestSample
 * @property {unknown} responseSample
 * @property {UiTrigger[]} uiTriggers
 * @property {string[]} exampleUrls
 * @property {number} hitCount
 * @property {string} creationTime
 * @property {string} modifiedTime
 */

/**
 * Redact sensitive strings such as Bearer tokens or JWTs.
 *
 * @param {unknown} val
 * @returns {unknown}
 */
function redactStringValue(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (BEARER_RE.test(trimmed)) return 'Bearer <REDACTED>';
  if (JWT_RE.test(trimmed)) return '<REDACTED_JWT>';
  return val;
}

/**
 * Normalize headers from an object or HAR `{name, value}[]` array, redacting sensitive values
 * while retaining the header names needed for client integration.
 *
 * @param {Record<string, string>|Array<{name: string, value: string}>|null|undefined} headers
 * @returns {{ sanitized: Record<string, string>, authHeaders: string[] }}
 */
function redactHeaders(headers) {
  const sanitized = {};
  const authHeaders = [];
  if (!headers) return { sanitized, authHeaders };

  const entries = Array.isArray(headers)
    ? headers.map((h) => [h && h.name, h && h.value])
    : Object.entries(headers);

  for (const [rawKey, rawVal] of entries) {
    if (!rawKey) continue;
    const key = String(rawKey).trim();
    const lower = key.toLowerCase();
    const valStr = rawVal == null ? '' : String(rawVal);

    if (
      SENSITIVE_HEADER_RE.test(lower) ||
      BEARER_RE.test(valStr.trim()) ||
      JWT_RE.test(valStr.trim())
    ) {
      sanitized[key] = '<REDACTED>';
      if (!authHeaders.includes(lower)) authHeaders.push(lower);
    } else {
      sanitized[key] = valStr;
    }
  }
  return { sanitized, authHeaders };
}

/**
 * Deeply sanitize any JSON-like value by redacting secret keys, Bearer strings, and JWTs.
 *
 * @param {unknown} value
 * @param {number} [depth=0]
 * @returns {unknown}
 */
function redactPayload(value, depth = 0) {
  if (value == null) return value;
  if (depth > 8) return '<TRUNCATED>';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (
      (trimmed.startsWith('{') || trimmed.startsWith('[')) &&
      depth === 0 &&
      trimmed.length <= 200000
    ) {
      try {
        return redactPayload(JSON.parse(trimmed), depth + 1);
      } catch {
        return redactStringValue(value);
      }
    }
    return redactStringValue(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '<REDACTED>';
      } else {
        out[k] = redactPayload(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

/**
 * Normalize dynamic path segments (numeric IDs, UUIDs, long hex tokens) into placeholders.
 *
 * @param {string} pathname
 * @returns {string}
 */
function normalizePath(pathname) {
  if (!pathname) return '/';
  const parts = String(pathname)
    .split('/')
    .map((seg) => {
      if (!seg) return '';
      if (/^\d+$/.test(seg)) return ':id';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) {
        return ':uuid';
      }
      if (/^[0-9a-f]{16,}$/i.test(seg)) return ':hash';
      return seg;
    });
  const joined = parts.join('/');
  return joined.startsWith('/') ? joined : `/${joined}`;
}

/**
 * Redact sensitive query parameters and extract unique parameter names.
 *
 * @param {URL} urlObj
 * @returns {{ sanitizedUrl: string, queryParams: string[] }}
 */
function sanitizeUrl(urlObj) {
  const clone = new URL(urlObj.toString());
  const queryParams = [];
  for (const [k, v] of clone.searchParams.entries()) {
    if (!queryParams.includes(k)) queryParams.push(k);
    if (SENSITIVE_KEY_RE.test(k) || JWT_RE.test(v) || BEARER_RE.test(v)) {
      clone.searchParams.set(k, '<REDACTED>');
    }
  }
  return { sanitizedUrl: clone.toString(), queryParams };
}

/**
 * Extract GraphQL operationName when a request payload looks like GraphQL.
 *
 * @param {unknown} body
 * @returns {string|null}
 */
function extractOperationName(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (typeof body.operationName === 'string' && body.operationName.trim()) {
    return body.operationName.trim();
  }
  if (typeof body.query === 'string') {
    const m = body.query.match(/\b(?:query|mutation|subscription)\s+([A-Za-z0-9_]+)/);
    if (m) return m[1];
  }
  return null;
}

/**
 * Infer a compact structural schema for a JSON-like value.
 *
 * @param {unknown} value
 * @param {number} [depth=0]
 * @returns {Record<string, unknown>}
 */
function inferSchema(value, depth = 0) {
  if (value === null) return { type: 'null' };
  if (value === undefined) return { type: 'undefined' };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: 'array', items: { type: 'unknown' } };
    if (depth >= MAX_SCHEMA_DEPTH) return { type: 'array', items: { type: 'any' } };
    let merged = inferSchema(value[0], depth + 1);
    for (let i = 1; i < Math.min(value.length, 5); i++) {
      merged = mergeSchemas(merged, inferSchema(value[i], depth + 1));
    }
    return { type: 'array', items: merged };
  }
  if (typeof value === 'object') {
    if (depth >= MAX_SCHEMA_DEPTH) return { type: 'object' };
    const properties = {};
    const keys = Object.keys(value).slice(0, MAX_SCHEMA_KEYS);
    for (const k of keys) {
      properties[k] = inferSchema(value[k], depth + 1);
    }
    return { type: 'object', properties };
  }
  if (typeof value === 'number') {
    return { type: Number.isInteger(value) ? 'integer' : 'number' };
  }
  if (typeof value === 'boolean') return { type: 'boolean' };
  return { type: 'string' };
}

/**
 * Merge two inferred schemas so optional/union fields observed across calls are preserved.
 *
 * @param {Record<string, unknown>|null} a
 * @param {Record<string, unknown>|null} b
 * @returns {Record<string, unknown>|null}
 */
function mergeSchemas(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  if (a.type === 'unknown') return b;
  if (b.type === 'unknown') return a;

  if (a.type === 'object' && b.type === 'object') {
    const propsA = a.properties || {};
    const propsB = b.properties || {};
    const allKeys = [...new Set([...Object.keys(propsA), ...Object.keys(propsB)])].slice(
      0,
      MAX_SCHEMA_KEYS
    );
    const properties = {};
    for (const k of allKeys) {
      if (k in propsA && k in propsB) {
        properties[k] = mergeSchemas(propsA[k], propsB[k]);
      } else {
        const existing = propsA[k] || propsB[k];
        properties[k] = { ...existing, optional: true };
      }
    }
    return { type: 'object', properties };
  }

  if (a.type === 'array' && b.type === 'array') {
    return { type: 'array', items: mergeSchemas(a.items, b.items) };
  }

  if (a.type === b.type) {
    return a.optional || b.optional ? { ...a, optional: true } : a;
  }

  const types = new Set([
    ...(Array.isArray(a.oneOfTypes) ? a.oneOfTypes : [a.type]),
    ...(Array.isArray(b.oneOfTypes) ? b.oneOfTypes : [b.type]),
  ]);
  if (types.has('integer') && types.has('number')) types.delete('integer');
  const list = [...types].filter(Boolean);
  if (list.length === 1) return { type: list[0] };
  return { type: list.join('|'), oneOfTypes: list };
}

/**
 * Truncate a sanitized sample payload so stored event records stay compact.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
function compactSample(value) {
  if (value == null) return null;
  const json = typeof value === 'string' ? value : JSON.stringify(value);
  if (json.length <= MAX_SAMPLE_CHARS) return value;
  return `${json.slice(0, MAX_SAMPLE_CHARS)}... [truncated ${json.length - MAX_SAMPLE_CHARS} chars]`;
}

/**
 * Build a stable signature key for grouping captures of the same logical endpoint.
 *
 * @param {{ host: string, method: string, normalizedPath: string, operationName?: string|null }} parts
 * @returns {string}
 */
function endpointSignature({ host, method, normalizedPath, operationName }) {
  const op = operationName ? `#${operationName}` : '';
  return `${String(method || 'GET').toUpperCase()} ${host}${normalizedPath}${op}`;
}

/**
 * Merge a UI trigger into an existing array without duplicating identical entries.
 *
 * @param {UiTrigger[]} existing
 * @param {UiTrigger|null|undefined} nextTrigger
 * @returns {UiTrigger[]}
 */
function mergeUiTriggers(existing, nextTrigger) {
  const list = Array.isArray(existing) ? [...existing] : [];
  if (!nextTrigger || typeof nextTrigger !== 'object') return list;
  const normalized = {
    pageUrl: nextTrigger.pageUrl ? String(nextTrigger.pageUrl).slice(0, 200) : null,
    action: nextTrigger.action ? String(nextTrigger.action).slice(0, 60) : null,
    selector: nextTrigger.selector ? String(nextTrigger.selector).slice(0, 120) : null,
    text: nextTrigger.text ? String(nextTrigger.text).slice(0, 120) : null,
  };
  if (!normalized.pageUrl && !normalized.action && !normalized.text && !normalized.selector) {
    return list;
  }
  const key = JSON.stringify(normalized);
  if (!list.some((t) => JSON.stringify(t) === key) && list.length < MAX_UI_TRIGGERS) {
    list.push(normalized);
  }
  return list;
}

/**
 * Convert a single raw capture into a normalized, secret-free record fragment.
 *
 * @param {RawApiCapture} raw
 * @returns {Omit<ApiCaptureRecord, 'id'|'creationTime'|'modifiedTime'>|null}
 */
function normalizeRawCapture(raw) {
  if (!raw || !raw.url) return null;
  let urlObj;
  try {
    urlObj = new URL(raw.url);
  } catch {
    return null;
  }

  const host = urlObj.host.toLowerCase();
  const method = String(raw.method || 'GET').toUpperCase();
  const normalizedPath = normalizePath(urlObj.pathname);
  const { sanitizedUrl, queryParams } = sanitizeUrl(urlObj);

  const reqHdr = redactHeaders(raw.requestHeaders);
  const cleanReqBody = redactPayload(raw.requestBody);
  const cleanResBody = redactPayload(raw.responseBody);
  const operationName = extractOperationName(cleanReqBody);
  const signature = endpointSignature({ host, method, normalizedPath, operationName });
  const endpointKey = crypto.createHash('sha1').update(signature).digest('hex').slice(0, 12);
  const date =
    raw.capturedAt && /^\d{4}-\d{2}-\d{2}/.test(String(raw.capturedAt))
      ? String(raw.capturedAt).slice(0, 10)
      : todayIst();

  return {
    type: RECORD_TYPE,
    creator: CREATOR,
    date,
    host,
    method,
    normalizedPath,
    operationName,
    endpointKey,
    summary: signature,
    goal: null,
    authHeaders: reqHdr.authHeaders,
    queryParams,
    statusCodes: typeof raw.status === 'number' ? [raw.status] : [],
    requestSchema: cleanReqBody != null && cleanReqBody !== '' ? inferSchema(cleanReqBody) : null,
    responseSchema: cleanResBody != null && cleanResBody !== '' ? inferSchema(cleanResBody) : null,
    requestSample: compactSample(cleanReqBody),
    responseSample: compactSample(cleanResBody),
    uiTriggers: mergeUiTriggers([], raw.uiTrigger),
    exampleUrls: [sanitizedUrl],
    hitCount: 1,
  };
}

/**
 * Convert Chrome DevTools HAR JSON into `RawApiCapture[]`.
 *
 * @param {Object} harJson
 * @returns {RawApiCapture[]}
 */
function parseHarEntries(harJson) {
  const entries =
    harJson && harJson.log && Array.isArray(harJson.log.entries) ? harJson.log.entries : [];
  const out = [];
  for (const e of entries) {
    if (!e || !e.request || !e.request.url) continue;
    const req = e.request;
    const res = e.response || {};
    const mime = (res.content && res.content.mimeType) || '';
    const resourceType = e._resourceType || '';
    if (
      resourceType &&
      !['xhr', 'fetch', 'document', 'other'].includes(String(resourceType).toLowerCase())
    ) {
      continue;
    }
    if (/\.(png|jpe?g|gif|svg|webp|woff2?|ttf|css|ico)(\?|$)/i.test(req.url)) continue;

    out.push({
      url: req.url,
      method: req.method,
      status: res.status,
      requestHeaders: req.headers,
      responseHeaders: res.headers,
      requestBody: req.postData ? req.postData.text : null,
      responseBody: res.content ? res.content.text : null,
      mimeType: mime,
      capturedAt: e.startedDateTime,
    });
  }
  return out;
}

/**
 * Persist a batch of raw API captures into `events-YYYY.json` via `lib/db.js`,
 * deduplicating/merging schemas with any existing capture for the same endpoint on that date.
 *
 * @param {RawApiCapture[]} rawCaptures
 * @param {Object} [options]
 * @param {string|null} [options.goal=null]
 * @returns {{ saved: number, inserted: number, updated: number, hosts: string[], records: ApiCaptureRecord[] }}
 */
function saveApiCaptures(rawCaptures, { goal = null } = {}) {
  const normalized = (Array.isArray(rawCaptures) ? rawCaptures : [])
    .map(normalizeRawCapture)
    .filter(Boolean);

  if (normalized.length === 0) {
    return { saved: 0, inserted: 0, updated: 0, hosts: [], records: [] };
  }

  const existingAll = db.find('events', { type: RECORD_TYPE });
  const existingById = new Map(existingAll.map((r) => [r.id, r]));
  const batchById = new Map();

  for (const item of normalized) {
    const id = db.makeId('evt', CREATOR, item.host, item.date, item.endpointKey);
    const prev = batchById.get(id) || existingById.get(id) || null;

    if (!prev) {
      batchById.set(id, {
        ...item,
        id,
        goal: goal || item.goal,
      });
      continue;
    }

    let uiTriggers = Array.isArray(prev.uiTriggers) ? [...prev.uiTriggers] : [];
    for (const t of item.uiTriggers) {
      uiTriggers = mergeUiTriggers(uiTriggers, t);
    }

    const exampleUrls = [...new Set([...(prev.exampleUrls || []), ...item.exampleUrls])].slice(
      0,
      5
    );

    batchById.set(id, {
      ...prev,
      id,
      type: RECORD_TYPE,
      creator: CREATOR,
      date: item.date,
      goal: goal || prev.goal || null,
      authHeaders: [...new Set([...(prev.authHeaders || []), ...item.authHeaders])],
      queryParams: [...new Set([...(prev.queryParams || []), ...item.queryParams])],
      statusCodes: [...new Set([...(prev.statusCodes || []), ...item.statusCodes])],
      requestSchema: mergeSchemas(prev.requestSchema, item.requestSchema),
      responseSchema: mergeSchemas(prev.responseSchema, item.responseSchema),
      requestSample: prev.requestSample != null ? prev.requestSample : item.requestSample,
      responseSample: prev.responseSample != null ? prev.responseSample : item.responseSample,
      uiTriggers,
      exampleUrls,
      hitCount: (prev.hitCount || 1) + item.hitCount,
    });
  }

  const records = [...batchById.values()];
  const stats = db.appendEvents(records, { creator: CREATOR });
  const hosts = [...new Set(records.map((r) => r.host))];
  return {
    saved: records.length,
    inserted: stats.inserted,
    updated: stats.updated,
    hosts,
    records,
  };
}

/**
 * Query stored API captures from `events-YYYY.json` via `lib/db.js`.
 *
 * @param {Object} [filter]
 * @param {string} [filter.host]
 * @param {string} [filter.date]
 * @returns {ApiCaptureRecord[]}
 */
function listApiCaptures({ host, date } = {}) {
  const rows = db.find('events', { type: RECORD_TYPE });
  return rows.filter((r) => {
    if (host && String(r.host).toLowerCase() !== String(host).toLowerCase()) return false;
    if (date && r.date !== date) return false;
    return true;
  });
}

/**
 * Render an inferred schema into a compact JSDoc / TypeScript-like notation for docs.
 *
 * @param {Record<string, unknown>|null} schema
 * @param {number} [indent=0]
 * @returns {string}
 */
function formatSchemaTree(schema, indent = 0) {
  if (!schema) return 'null';
  const pad = '  '.repeat(indent);
  if (schema.type === 'object' && schema.properties) {
    const entries = Object.entries(schema.properties);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([k, v]) => {
      const opt = v && v.optional ? '?' : '';
      return `${pad}  ${k}${opt}: ${formatSchemaTree(v, indent + 1)}`;
    });
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  if (schema.type === 'array') {
    return `Array<${formatSchemaTree(schema.items || { type: 'unknown' }, indent)}>`;
  }
  return String(schema.type || 'unknown');
}

/**
 * Generate a Markdown API schema draft matching `docs/<provider>-api-schemas.md` conventions.
 *
 * @param {Object} params
 * @param {string} params.host
 * @param {ApiCaptureRecord[]} params.captures
 * @returns {string}
 */
function generateSchemaDoc({ host, captures }) {
  const provider = String(host || 'provider')
    .replace(/^www\./, '')
    .split('.')[0];
  const sorted = [...(captures || [])].sort((a, b) =>
    `${a.normalizedPath}${a.operationName || ''}`.localeCompare(
      `${b.normalizedPath}${b.operationName || ''}`
    )
  );

  const lines = [
    `# ${provider} API Schemas (Draft from Captured Traffic)`,
    '',
    `Host: \`${host}\` | Captured endpoints: **${sorted.length}** | Generated: ${todayIst()}`,
    '',
    '> All auth tokens/cookies were redacted at capture time. Review enums, pagination rules, and required vs optional fields before finalizing.',
    '',
    '## Endpoint Index',
    '',
    '| # | Method | Path | Operation | Auth Headers | Status | Hits |',
    '| ---: | --- | --- | --- | --- | --- | ---: |',
  ];

  sorted.forEach((c, idx) => {
    const auth = c.authHeaders && c.authHeaders.length ? c.authHeaders.join(', ') : 'none observed';
    const statuses = (c.statusCodes || []).join(', ') || '-';
    lines.push(
      `| ${idx + 1} | \`${c.method}\` | \`${c.normalizedPath}\` | ${c.operationName ? `\`${c.operationName}\`` : '-'} | ${auth} | ${statuses} | ${c.hitCount || 1} |`
    );
  });

  sorted.forEach((c, idx) => {
    lines.push(
      '',
      '---',
      '',
      `## ${idx + 1}. ${c.method} ${c.normalizedPath}${c.operationName ? ` (${c.operationName})` : ''}`
    );
    if (c.goal) lines.push('', `**Goal:** ${c.goal}`);
    lines.push(
      '',
      `- **Auth header names:** ${c.authHeaders && c.authHeaders.length ? c.authHeaders.map((h) => `\`${h}\``).join(', ') : 'None observed'}`,
      `- **Query params:** ${c.queryParams && c.queryParams.length ? c.queryParams.map((q) => `\`${q}\``).join(', ') : 'None'}`,
      `- **Example URL(s):** ${(c.exampleUrls || []).map((u) => `\`${u}\``).join(', ')}`
    );

    if (c.uiTriggers && c.uiTriggers.length) {
      lines.push(
        `- **UI triggers observed:** ${c.uiTriggers
          .map((t) =>
            [t.action, t.text ? `"${t.text}"` : t.selector, t.pageUrl].filter(Boolean).join(' @ ')
          )
          .join(' | ')}`
      );
    }

    if (c.requestSchema) {
      lines.push(
        '',
        '**Request Schema:**',
        '',
        '```text',
        formatSchemaTree(c.requestSchema),
        '```'
      );
    }
    if (c.requestSample != null) {
      lines.push(
        '',
        '**Sanitized Request Sample:**',
        '',
        '```json',
        typeof c.requestSample === 'string'
          ? c.requestSample
          : JSON.stringify(c.requestSample, null, 2),
        '```'
      );
    }
    if (c.responseSchema) {
      lines.push(
        '',
        '**Response Schema:**',
        '',
        '```text',
        formatSchemaTree(c.responseSchema),
        '```'
      );
    }
    if (c.responseSample != null) {
      lines.push(
        '',
        '**Sanitized Response Sample:**',
        '',
        '```json',
        typeof c.responseSample === 'string'
          ? c.responseSample
          : JSON.stringify(c.responseSample, null, 2),
        '```'
      );
    }
  });

  lines.push('');
  return lines.join('\n');
}

module.exports = {
  CREATOR,
  RECORD_TYPE,
  redactHeaders,
  redactPayload,
  normalizePath,
  sanitizeUrl,
  extractOperationName,
  inferSchema,
  mergeSchemas,
  endpointSignature,
  normalizeRawCapture,
  parseHarEntries,
  saveApiCaptures,
  listApiCaptures,
  formatSchemaTree,
  generateSchemaDoc,
};
