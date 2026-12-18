#!/usr/bin/env node
'use strict';

/**
 * auditJobFailures.js — deterministic weekly reliability & failure audit engine.
 *
 * Mirrors `reviewInsights.js`'s bounded-delta ledger pattern (`data/_meta/failure-audit-ledger.json`):
 * aggregates all operational failures, API-failure spikes, email-delivery skips/errors,
 * cache/calibration regressions, cursor staleness (`cursorHealth.js`), and scheduled-job
 * silent misses/coverage gaps since the last committed audit (default: last 7 days).
 *
 * Pure read-only unless `--commit` is passed (which advances the ledger).
 *
 * Usage:
 *   yarn audit-job-failures [--days 7] [--commit]
 */

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const ist = require('../lib/ist');
const { argValue, hasFlag } = require('../lib/env');
const cursorHealth = require('../cursorHealth');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SCHEDULED_JOBS_DIR = path.join(REPO_ROOT, 'jobs', 'Scheduled');
const DEFAULT_LOOKBACK_DAYS = 7;

function ledgerPath() {
  return path.join(db.dataRoot(), '_meta', 'failure-audit-ledger.json');
}

function loadLedger() {
  try {
    return JSON.parse(fs.readFileSync(ledgerPath(), 'utf8'));
  } catch (_) {
    return { lastAuditAt: null, audits: [] };
  }
}

function saveLedger(ledger) {
  const p = ledgerPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(ledger, null, 2));
}

/**
 * Normalize volatile tokens (UUIDs, dates, numbers, URLs) out of an error
 * message so repeated occurrences of the same root failure cluster together.
 *
 * @param {string} msg
 * @returns {string}
 */
function normalizeErrorPattern(msg) {
  return String(msg || 'Unknown error')
    .split(/\r?\n/)[0]
    .replace(/https?:\/\/[^\s)]+/g, '<URL>')
    .replace(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.+-Z]+)?\b/g, '<DATE>')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<HEX>')
    .replace(/\b\d+\b/g, '<N>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/**
 * Determine ISO timestamp floor for the audit window.
 *
 * @param {Object} opts
 * @param {number} [opts.days]
 * @param {string|null} [opts.lastAuditAt]
 * @param {number} [opts.nowMs]
 * @returns {{ sinceIso: string, sinceDate: string, sinceMs: number }}
 */
function resolveWindow({ days, lastAuditAt, nowMs = Date.now() } = {}) {
  const explicitDays = Number.isFinite(days) && days > 0 ? days : null;
  const fallbackMs = nowMs - (explicitDays || DEFAULT_LOOKBACK_DAYS) * 86400000;
  let sinceMs = fallbackMs;
  if (!explicitDays && lastAuditAt) {
    const parsed = Date.parse(lastAuditAt);
    if (Number.isFinite(parsed)) {
      // Never skip more than 30 days back even if ledger is old.
      sinceMs = Math.max(parsed, nowMs - 30 * 86400000);
    }
  }
  const sinceIso = new Date(sinceMs).toISOString();
  const sinceDate = ist.istDate(new Date(sinceMs)).toISOString().slice(0, 10);
  return { sinceIso, sinceDate, sinceMs };
}

/**
 * Cluster `job_failure` events by (job, stage, normalizedPattern).
 *
 * @param {Array<Object>} failureEvents
 * @returns {Array<Object>}
 */
function clusterJobFailures(failureEvents) {
  const groups = new Map();
  for (const ev of failureEvents) {
    const job = ev.job || ev.creator || 'unknown-job';
    const stage = ev.stage || 'execution';
    const pattern = normalizeErrorPattern(ev.errorMessage || ev.headline || '');
    const key = `${job}::${stage}::${pattern}`;
    const ts = ev.creationTime || ev.date || '';
    if (!groups.has(key)) {
      groups.set(key, {
        job,
        stage,
        pattern,
        count: 0,
        emailSentCount: 0,
        emailFailedOrSkippedCount: 0,
        firstSeen: ts,
        lastSeen: ts,
        sampleError: ev.errorMessage || ev.headline || '',
        sampleIds: [],
      });
    }
    const g = groups.get(key);
    g.count += 1;
    if (ev.emailSent || ev.emailStatus === 'sent') g.emailSentCount += 1;
    else g.emailFailedOrSkippedCount += 1;
    if (ts && (!g.firstSeen || ts < g.firstSeen)) g.firstSeen = ts;
    if (ts && (!g.lastSeen || ts > g.lastSeen)) g.lastSeen = ts;
    if (ev.id && g.sampleIds.length < 5) g.sampleIds.push(ev.id);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.job.localeCompare(b.job));
}

/**
 * Aggregate `api_usage_summary` failures per (job, api).
 *
 * @param {Array<Object>} apiEvents
 * @returns {Array<Object>}
 */
function summarizeApiFailures(apiEvents) {
  const byJobApi = new Map();
  for (const ev of apiEvents) {
    const job = ev.job || ev.creator || 'unknown-job';
    for (const [api, counts] of Object.entries(ev.byApi || {})) {
      const failed = Number(counts?.failed || 0);
      const count = Number(counts?.count || 0);
      const ok = Number(counts?.ok || 0);
      if (failed <= 0) continue;
      const key = `${job}::${api}`;
      if (!byJobApi.has(key)) {
        byJobApi.set(key, {
          job,
          api,
          runsWithFailures: 0,
          totalOutageRuns: 0,
          totalCalls: 0,
          failedCalls: 0,
          dates: [],
        });
      }
      const g = byJobApi.get(key);
      g.runsWithFailures += 1;
      if (ok === 0 && failed > 0) g.totalOutageRuns += 1;
      g.totalCalls += count;
      g.failedCalls += failed;
      if (ev.date && !g.dates.includes(ev.date)) g.dates.push(ev.date);
    }
  }
  return [...byJobApi.values()].sort(
    (a, b) => b.totalOutageRuns - a.totalOutageRuns || b.failedCalls - a.failedCalls
  );
}

/**
 * Aggregate `delivery_summary` skipped/error outcomes.
 *
 * @param {Array<Object>} deliveryEvents
 * @returns {Array<Object>}
 */
function summarizeDeliveryIssues(deliveryEvents) {
  const byJob = new Map();
  for (const ev of deliveryEvents) {
    const skipped = Number(ev.skipped || 0);
    const error = Number(ev.error || 0);
    if (skipped === 0 && error === 0) continue;
    const job = ev.job || ev.creator || 'unknown-job';
    if (!byJob.has(job)) {
      byJob.set(job, { job, skipped: 0, error: 0, reasons: {}, dates: [] });
    }
    const g = byJob.get(job);
    g.skipped += skipped;
    g.error += error;
    for (const [reason, cnt] of Object.entries(ev.bySkipReason || {})) {
      g.reasons[reason] = (g.reasons[reason] || 0) + Number(cnt || 0);
    }
    if (ev.date && !g.dates.includes(ev.date)) g.dates.push(ev.date);
  }
  return [...byJob.values()].sort((a, b) => b.error + b.skipped - (a.error + a.skipped));
}

/**
 * Summarize cache-usage and extraction-quality anomalies.
 *
 * @param {Array<Object>} cacheEvents
 * @param {Array<Object>} calEvents
 * @returns {{ lowCacheHitJobs: Array<Object>, calibrationAnomalies: Array<Object> }}
 */
function summarizeQualityAndCache(cacheEvents, calEvents) {
  const lowCacheHitJobs = [];
  for (const ev of cacheEvents) {
    const job = ev.job || ev.creator || 'unknown-job';
    for (const [cacheName, stats] of Object.entries(ev.byCache || {})) {
      const hits = Number(stats?.hits || 0);
      const misses = Number(stats?.misses || 0);
      const total = hits + misses;
      const hitRate = total > 0 ? hits / total : null;
      if (total >= 10 && hitRate < 0.25) {
        lowCacheHitJobs.push({
          job,
          date: ev.date,
          cache: cacheName,
          hits,
          misses,
          hitRate: Math.round(hitRate * 100) / 100,
        });
      }
    }
  }

  const calibrationAnomalies = [];
  for (const ev of calEvents) {
    const rejFail = Number(ev.rejectFail || ev.reject_fail || 0);
    const rejTrunc = Number(ev.rejectTruncatedSource || ev.reject_truncated_source || 0);
    if (rejFail > 0 || rejTrunc > 0) {
      calibrationAnomalies.push({
        job: ev.job || ev.creator || 'unknown-job',
        date: ev.date,
        profile: ev.profile || null,
        rejectFail: rejFail,
        rejectTruncatedSource: rejTrunc,
      });
    }
  }

  return { lowCacheHitJobs, calibrationAnomalies };
}

/**
 * Audit all scheduled job SKILL.md definitions for failure-email coverage,
 * invocation tracking, and whether each scheduled job actually ran in window.
 *
 * @param {Object} opts
 * @param {string} [opts.jobsDir]
 * @param {Set<string>} [opts.seenJobs]
 * @returns {{ totalJobs: number, missingFailureEmail: string[], missingTokenTracking: string[], silentScheduledJobs: string[] }}
 */
function auditScheduledJobs({ jobsDir = SCHEDULED_JOBS_DIR, seenJobs = new Set() } = {}) {
  if (!fs.existsSync(jobsDir)) {
    return {
      totalJobs: 0,
      missingFailureEmail: [],
      missingTokenTracking: [],
      silentScheduledJobs: [],
    };
  }
  const jobDirs = fs
    .readdirSync(jobsDir)
    .filter((f) => fs.statSync(path.join(jobsDir, f)).isDirectory())
    .sort();

  const missingFailureEmail = [];
  const missingTokenTracking = [];
  const silentScheduledJobs = [];

  for (const job of jobDirs) {
    const skillPath = path.join(jobsDir, job, 'SKILL.md');
    const txt = fs.existsSync(skillPath) ? fs.readFileSync(skillPath, 'utf8') : '';
    const hasFailureEmail = txt.includes('job-report-email') || txt.includes('record-job-failure');
    if (!hasFailureEmail) missingFailureEmail.push(job);
    if (!txt.includes('track_invocation.py') && !txt.includes('recordTokenUsage')) {
      missingTokenTracking.push(job);
    }
    if (!seenJobs.has(job)) {
      silentScheduledJobs.push(job);
    }
  }

  return {
    totalJobs: jobDirs.length,
    missingFailureEmail,
    missingTokenTracking,
    silentScheduledJobs,
  };
}

/**
 * List existing pending proposals under `data/_proposals/` so the weekly
 * audit does not emit duplicate proposals for already-pending issues.
 *
 * @param {string} [dataRootDir]
 * @returns {Array<{ file: string, id: string|null, target: string|null, status: string }>}
 */
function listPendingProposals(dataRootDir = db.dataRoot()) {
  const dir = path.join(dataRootDir, '_proposals');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    const raw = fs.readFileSync(path.join(dir, name), 'utf8');
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const block = fm ? fm[1] : raw.slice(0, 600);
    const statusMatch = block.match(/^status:\s*(\S+)/m);
    const status = statusMatch ? statusMatch[1].trim() : 'unknown';
    if (status !== 'pending') continue;
    const idMatch = block.match(/^id:\s*(\S+)/m);
    const targetMatch = block.match(/^target:\s*(.+)$/m);
    out.push({
      file: `_proposals/${name}`,
      id: idMatch ? idMatch[1].trim() : null,
      target: targetMatch ? targetMatch[1].trim() : null,
      status,
    });
  }
  return out;
}

/**
 * Build the complete bounded failure & reliability audit packet.
 *
 * @param {Object} [opts]
 * @param {number} [opts.days]
 * @param {number} [opts.nowMs]
 * @param {string} [opts.jobsDir]
 * @returns {Object}
 */
function buildAuditPacket({ days, nowMs = Date.now(), jobsDir = SCHEDULED_JOBS_DIR } = {}) {
  const ledger = loadLedger();
  const { sinceIso, sinceDate, sinceMs } = resolveWindow({
    days,
    lastAuditAt: ledger.lastAuditAt,
    nowMs,
  });

  const allRecentEvents = db.find('events', { since: sinceDate });
  const inWindow = (ev) => {
    const t = Date.parse(ev.creationTime || ev.modifiedTime || `${ev.date}T00:00:00+05:30`);
    return Number.isFinite(t) ? t >= sinceMs : ev.date >= sinceDate;
  };
  const windowEvents = allRecentEvents.filter(inWindow);

  const failureEvents = windowEvents.filter((e) => e.type === 'job_failure');
  const apiEvents = windowEvents.filter((e) => e.type === 'api_usage_summary');
  const tokenEvents = windowEvents.filter((e) => e.type === 'token_usage_summary');
  const deliveryEvents = windowEvents.filter((e) => e.type === 'delivery_summary');
  const cacheEvents = windowEvents.filter((e) => e.type === 'cache_usage_summary');
  const calEvents = windowEvents.filter((e) => e.type === 'calibration_summary');

  const seenJobs = new Set();
  for (const ev of [...failureEvents, ...apiEvents, ...tokenEvents, ...deliveryEvents]) {
    if (ev.job) seenJobs.add(ev.job);
    if (ev.creator) seenJobs.add(ev.creator);
  }

  const cursorNowMs = ist.istDate(new Date(nowMs)).getTime();
  const cursors = cursorHealth
    .listCursorFiles()
    .flatMap((f) => cursorHealth.checkOne(f, { nowMs: cursorNowMs }));
  const pendingWindows = cursorHealth
    .checkPendingWindows({ nowMs: cursorNowMs })
    .filter((p) => p.status !== 'ok');
  const staleOrBrokenCursors = cursors.filter((c) => c.status !== 'ok');

  const failureClusters = clusterJobFailures(failureEvents);
  const apiFailureClusters = summarizeApiFailures(apiEvents);
  const deliveryIssues = summarizeDeliveryIssues(deliveryEvents);
  const { lowCacheHitJobs, calibrationAnomalies } = summarizeQualityAndCache(
    cacheEvents,
    calEvents
  );
  const scheduledAudit = auditScheduledJobs({ jobsDir, seenJobs });
  const pendingProposals = listPendingProposals(db.dataRoot());

  const issueCount =
    failureClusters.length +
    apiFailureClusters.filter((a) => a.totalOutageRuns > 0 || a.failedCalls >= 3).length +
    deliveryIssues.length +
    staleOrBrokenCursors.length +
    pendingWindows.length +
    scheduledAudit.missingFailureEmail.length;

  return {
    generatedAt: ist.nowIstIso(new Date(nowMs)),
    window: { sinceIso, sinceDate, lastAuditAt: ledger.lastAuditAt },
    counts: {
      eventsScanned: windowEvents.length,
      jobFailureEvents: failureEvents.length,
      failureClusters: failureClusters.length,
      apiFailureClusters: apiFailureClusters.length,
      deliveryIssueJobs: deliveryIssues.length,
      staleOrBrokenCursors: staleOrBrokenCursors.length,
      uncommittedPendingWindows: pendingWindows.length,
      actionableIssuesEstimate: issueCount,
    },
    failureClusters,
    apiFailureClusters,
    deliveryIssues,
    cacheAndCalibration: { lowCacheHitJobs, calibrationAnomalies },
    cursorHealth: {
      staleOrBroken: staleOrBrokenCursors,
      pendingWindows,
    },
    scheduledJobsAudit: scheduledAudit,
    pendingProposals,
  };
}

function commitLedger(packet, nowMs = Date.now()) {
  const ledger = loadLedger();
  const iso = new Date(nowMs).toISOString();
  ledger.lastAuditAt = iso;
  ledger.audits = Array.isArray(ledger.audits) ? ledger.audits : [];
  ledger.audits.push({
    at: iso,
    counts: packet.counts,
  });
  // Keep last 52 weekly audit summaries in ledger metadata
  if (ledger.audits.length > 52) ledger.audits = ledger.audits.slice(-52);
  saveLedger(ledger);
  return ledgerPath();
}

async function main(argv = process.argv) {
  const daysArg = argValue('--days', argv);
  const days = daysArg ? Number(daysArg) : undefined;
  const packet = buildAuditPacket({ days });
  if (hasFlag('--commit', argv)) {
    const p = commitLedger(packet);
    packet.committedLedger = p;
  }
  process.stdout.write(JSON.stringify(packet, null, 2) + '\n');
  return packet;
}

if (require.main === module) {
  const { runMainWithFailureReport } = require('../lib/jobFailureTracker');
  runMainWithFailureReport('weekly-job-failure-audit', async () => {
    await main();
  });
}

module.exports = {
  normalizeErrorPattern,
  resolveWindow,
  clusterJobFailures,
  summarizeApiFailures,
  summarizeDeliveryIssues,
  summarizeQualityAndCache,
  auditScheduledJobs,
  listPendingProposals,
  buildAuditPacket,
  commitLedger,
  main,
};
