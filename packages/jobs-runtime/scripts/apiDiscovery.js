#!/usr/bin/env node
'use strict';

/**
 * apiDiscovery.js — CLI facade for ingesting, querying, and documenting captured API traffic.
 *
 * Usage:
 *   yarn api-discovery ingest <file.har|file.json> [--goal "<capture goal>"]
 *   yarn api-discovery list [--host <host>] [--date <YYYY-MM-DD>] [--json]
 *   yarn api-discovery doc --host <host> [--out <path>]
 */

const fs = require('fs');
const path = require('path');
const { loadEnv, argValue, hasFlag } = require('../lib/env');
const db = require('../lib/db');
const {
  parseHarEntries,
  saveApiCaptures,
  listApiCaptures,
  generateSchemaDoc,
} = require('../lib/apiCapture');

/**
 * Merge stored captures for a host across multiple dates so doc generation gets one unified view.
 *
 * @param {Array<Object>} records
 * @returns {Array<Object>}
 */
function mergeCapturesByEndpoint(records) {
  const { mergeSchemas } = require('../lib/apiCapture');
  const byKey = new Map();
  for (const r of records) {
    const key = r.summary || `${r.method} ${r.host}${r.normalizedPath}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...r });
      continue;
    }
    byKey.set(key, {
      ...prev,
      goal: r.goal || prev.goal,
      authHeaders: [...new Set([...(prev.authHeaders || []), ...(r.authHeaders || [])])],
      queryParams: [...new Set([...(prev.queryParams || []), ...(r.queryParams || [])])],
      statusCodes: [...new Set([...(prev.statusCodes || []), ...(r.statusCodes || [])])],
      requestSchema: mergeSchemas(prev.requestSchema, r.requestSchema),
      responseSchema: mergeSchemas(prev.responseSchema, r.responseSchema),
      uiTriggers: [...(prev.uiTriggers || []), ...(r.uiTriggers || [])].slice(0, 10),
      exampleUrls: [...new Set([...(prev.exampleUrls || []), ...(r.exampleUrls || [])])].slice(
        0,
        5
      ),
      hitCount: (prev.hitCount || 1) + (r.hitCount || 1),
    });
  }
  return [...byKey.values()];
}

function main() {
  const argv = process.argv.slice(2);
  loadEnv(argValue('--env-file', argv));
  const cmd = argv[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      [
        'Usage:',
        '  yarn api-discovery ingest <file.har|file.json> [--goal "..."]',
        '  yarn api-discovery list [--host <host>] [--date <YYYY-MM-DD>] [--json]',
        '  yarn api-discovery doc --host <host> [--out <path>]',
      ].join('\n')
    );
    return;
  }

  if (cmd === 'ingest') {
    const inputPath = argv[1];
    if (!inputPath || inputPath.startsWith('--')) {
      throw new Error('ingest requires <file.har|file.json>');
    }
    const resolved = path.resolve(process.cwd(), inputPath);
    const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    const captures =
      raw && raw.log && Array.isArray(raw.log.entries)
        ? parseHarEntries(raw)
        : Array.isArray(raw)
          ? raw
          : Array.isArray(raw.captures)
            ? raw.captures
            : [];
    const goal = argValue('--goal', argv) || raw.goal || null;
    const result = saveApiCaptures(captures, { goal });
    console.log(
      JSON.stringify(
        {
          saved: result.saved,
          inserted: result.inserted,
          updated: result.updated,
          hosts: result.hosts,
          touchedFiles: db.touchedFiles(),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'list') {
    const host = argValue('--host', argv) || undefined;
    const date = argValue('--date', argv) || undefined;
    const records = listApiCaptures({ host, date });
    if (hasFlag('--json', argv)) {
      console.log(JSON.stringify(records, null, 2));
      return;
    }
    const byHost = {};
    for (const r of records) {
      byHost[r.host] = (byHost[r.host] || 0) + 1;
    }
    console.log(
      `API captures: ${records.length} endpoint record(s) across ${Object.keys(byHost).length} host(s).`
    );
    for (const r of records) {
      console.log(
        `  [${r.date}] ${r.method.padEnd(6)} ${r.host}${r.normalizedPath}` +
          (r.operationName ? ` (${r.operationName})` : '') +
          ` | hits=${r.hitCount || 1}`
      );
    }
    return;
  }

  if (cmd === 'doc') {
    const host = argValue('--host', argv);
    if (!host) throw new Error('doc requires --host <domain>');
    const records = mergeCapturesByEndpoint(listApiCaptures({ host }));
    if (records.length === 0) {
      throw new Error(`No API captures found in DB for host '${host}'`);
    }
    const md = generateSchemaDoc({ host, captures: records });
    const outPath = argValue('--out', argv);
    if (outPath) {
      const resolvedOut = path.resolve(process.cwd(), outPath);
      fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
      fs.writeFileSync(resolvedOut, md, 'utf8');
      console.log(`Wrote ${resolvedOut} (${records.length} endpoints)`);
    } else {
      console.log(md);
    }
    return;
  }

  throw new Error(`Unknown command '${cmd}'. Run with --help for usage.`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`apiDiscovery failed: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { main, mergeCapturesByEndpoint };
