#!/usr/bin/env node
'use strict';

/**
 * brain-health-check.js — Zero-LLM audit of the repo's plain-text "Company Brain" (docs/).
 * Inspired by @bigaiguy's "How to Build a Company Brain with AI Agents" (2026-12-25):
 *   - Stale pages (>90d since last mtime)
 *   - Orphan pages (docs/*.md not linked from docs/README.md "start-here" map)
 *   - Broken relative ./ links in docs/README.md
 *   - Deprecated model contradictions (gemini-2.5/2.0/1.5 outside migration tables)
 *   - Potential secret leaks (API keys / tokens / passwords)
 *
 * Read-only: proposes issues for owner review; never edits or deletes files.
 *
 * Usage:
 *   yarn brain:check
 *   yarn brain:check --json
 *   yarn brain:check --stale-days 60
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_STALE_DAYS = 90;
const DEPRECATED_MODEL_RE = /\bgemini-(?:2\.5|2\.0|1\.5)(?:-[a-z0-9.-]+)?\b/i;
const SECRET_PATTERNS = [
  { name: 'google_api_key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: 'openai_or_anthropic_key', re: /\bsk-(?:proj-|ant-)?[0-9A-Za-z_-]{20,}\b/ },
  { name: 'github_pat', re: /\bgh[pousr]_[0-9A-Za-z]{30,}\b/ },
  { name: 'slack_token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
];
const AUDIT_LINE_RE = /deprecated|migrat|audit|supersed|retired|replaced|history|→|->/i;

function parseArgs(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  let staleDays = DEFAULT_STALE_DAYS;
  const idx = argv.indexOf('--stale-days');
  if (idx !== -1 && argv[idx + 1]) {
    const n = Number(argv[idx + 1]);
    if (Number.isFinite(n) && n > 0) staleDays = n;
  }
  return { json, staleDays };
}

function checkBrain({ docsDir, staleDays = DEFAULT_STALE_DAYS, nowMs = Date.now() }) {
  const entries = fs
    .readdirSync(docsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => d.name)
    .sort();

  const readmePath = path.join(docsDir, 'README.md');
  const readmeText = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';

  const staleDocs = [];
  const unlinkedDocs = [];
  const brokenReadmeLinks = [];
  const deprecatedModelRefs = [];
  const potentialSecrets = [];

  for (const name of entries) {
    const full = path.join(docsDir, name);
    const stat = fs.statSync(full);
    const ageDays = Math.floor((nowMs - stat.mtimeMs) / 86400000);
    if (ageDays > staleDays) {
      staleDocs.push({ file: `docs/${name}`, ageDays });
    }
    if (name !== 'README.md' && readmeText && !readmeText.includes(name)) {
      unlinkedDocs.push(`docs/${name}`);
    }

    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (DEPRECATED_MODEL_RE.test(line) && !AUDIT_LINE_RE.test(line)) {
        deprecatedModelRefs.push({
          file: `docs/${name}`,
          line: i + 1,
          match: line.match(DEPRECATED_MODEL_RE)[0],
        });
      }
      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(line)) {
          potentialSecrets.push({ file: `docs/${name}`, line: i + 1, pattern: pat.name });
        }
      }
    }
  }

  // Verify relative ./xxx.md links inside docs/README.md
  if (readmeText) {
    const linkRe = /\]\((\.\/[^)#\s]+\.md)\)/g;
    let m;
    while ((m = linkRe.exec(readmeText)) !== null) {
      const rel = m[1];
      if (!fs.existsSync(path.resolve(docsDir, rel))) {
        brokenReadmeLinks.push(rel);
      }
    }
  }

  staleDocs.sort((a, b) => b.ageDays - a.ageDays);

  return {
    totalDocs: entries.length,
    staleDaysThreshold: staleDays,
    summary: {
      staleCount: staleDocs.length,
      unlinkedCount: unlinkedDocs.length,
      brokenReadmeLinkCount: brokenReadmeLinks.length,
      deprecatedModelRefCount: deprecatedModelRefs.length,
      potentialSecretCount: potentialSecrets.length,
    },
    staleDocs,
    unlinkedDocs,
    brokenReadmeLinks: [...new Set(brokenReadmeLinks)],
    deprecatedModelRefs,
    potentialSecrets,
  };
}

function formatText(report) {
  const s = report.summary;
  const out = [
    `Brain Health Check (${report.totalDocs} top-level docs/*.md, stale > ${report.staleDaysThreshold}d)`,
    `  Stale: ${s.staleCount} | Unlinked in README: ${s.unlinkedCount} | Broken README links: ${s.brokenReadmeLinkCount} | Deprecated model refs: ${s.deprecatedModelRefCount} | Potential secrets: ${s.potentialSecretCount}`,
  ];
  if (report.potentialSecrets.length) {
    out.push('\nPotential secrets (fix immediately):');
    for (const x of report.potentialSecrets) out.push(`  - ${x.file}:${x.line} (${x.pattern})`);
  }
  if (report.brokenReadmeLinks.length) {
    out.push('\nBroken README links:');
    for (const l of report.brokenReadmeLinks) out.push(`  - ${l}`);
  }
  if (report.deprecatedModelRefs.length) {
    out.push('\nDeprecated model references (non-audit lines):');
    for (const d of report.deprecatedModelRefs) out.push(`  - ${d.file}:${d.line} (${d.match})`);
  }
  if (report.unlinkedDocs.length) {
    out.push('\nUnlinked in docs/README.md:');
    for (const u of report.unlinkedDocs) out.push(`  - ${u}`);
  }
  if (report.staleDocs.length) {
    out.push(`\nStale docs (>${report.staleDaysThreshold}d):`);
    for (const d of report.staleDocs) out.push(`  - ${d.ageDays}d  ${d.file}`);
  }
  return out.join('\n');
}

function main() {
  const { json, staleDays } = parseArgs();
  const docsDir = path.resolve(__dirname, '..', 'docs');
  const report = checkBrain({ docsDir, staleDays });
  console.log(json ? JSON.stringify(report, null, 2) : formatText(report));
}

if (require.main === module) {
  main();
}

module.exports = { checkBrain, parseArgs, formatText };
