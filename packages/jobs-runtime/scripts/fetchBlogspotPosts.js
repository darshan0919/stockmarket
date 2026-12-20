#!/usr/bin/env node
'use strict';

/**
 * fetchBlogspotPosts.js — Fetch full public Blogspot archive via `BlogspotClient`
 * and persist as a single JSONL cache store (`data/cache/blogspot/<slug>.jsonl`)
 * via `@stock/cloud-utils` `StorageService`.
 *
 * Usage:
 *   yarn blogspot:fetch --blog stockbee [--label "Episodic pivots"] [--max-pages N]
 */

const { BlogspotClient } = require('@stock/api');
const { StorageService } = require('@stock/cloud-utils');
const { argValue, hasFlag } = require('../lib/env');

async function main() {
  const argv = process.argv.slice(2);
  if (hasFlag('--help', argv) || hasFlag('-h', argv)) {
    console.log(
      'Usage: yarn blogspot:fetch --blog <subdomain-or-url> [--label "<label>"] [--max-pages N]'
    );
    return;
  }

  const blog = argValue('--blog', argv) || 'stockbee';
  const label = argValue('--label', argv) || null;
  const maxPagesRaw = argValue('--max-pages', argv);
  const maxPages = maxPagesRaw ? Number(maxPagesRaw) : null;

  const slug = String(blog)
    .replace(/^https?:\/\//i, '')
    .replace(/\.blogspot\.com.*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  const labelSuffix = label
    ? `_${label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`
    : '';
  const relPath = `cache/blogspot/${slug}${labelSuffix}.jsonl`;

  const client = new BlogspotClient(blog, { jobName: 'blogspot-fetch', delayMs: 250 });
  const res = await client.fetchAll({
    label,
    maxResults: 150,
    maxPages,
    onProgress: ({ page, fetched, total }) => {
      console.log(`  page ${page}: ${fetched}/${total || '?'} posts fetched`);
    },
  });

  // Deduplicate by Blogger entry ID (keep first/newest occurrence)
  const seen = new Set();
  const unique = [];
  for (const p of res.posts) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    unique.push(p);
  }

  const jsonl = unique.map((p) => JSON.stringify(p)).join('\n') + (unique.length ? '\n' : '');
  await StorageService.saveContent(relPath, jsonl);

  const totalChars = unique.reduce((acc, p) => acc + (p.chars || 0), 0);
  const dates = unique
    .map((p) => (p.publishedAt || '').slice(0, 10))
    .filter(Boolean)
    .sort();
  console.log(
    JSON.stringify(
      {
        blog: res.blogTitle || blog,
        label,
        totalReported: res.totalResults,
        savedPosts: unique.length,
        totalChars,
        dateRange: dates.length ? [dates[0], dates[dates.length - 1]] : [],
        labelsFound: res.labels.length,
        file: `data/${relPath}`,
      },
      null,
      2
    )
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`fetchBlogspotPosts failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { main };
