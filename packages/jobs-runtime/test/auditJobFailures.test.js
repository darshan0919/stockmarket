'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

let tmpRoot;
let tmpJobsDir;
let db;
let audit;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v2db-auditfail-'));
  tmpJobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2jobs-audit-'));
  process.env.DATA_V2_DIR = tmpRoot;
  jest.resetModules();
  db = require('../lib/db');
  audit = require('../scripts/auditJobFailures');
});

afterEach(() => {
  delete process.env.DATA_V2_DIR;
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.rmSync(tmpJobsDir, { recursive: true, force: true });
});

describe('auditJobFailures', () => {
  test('normalizeErrorPattern strips volatile URLs, dates, hex hashes, and integers', () => {
    const p = audit.normalizeErrorPattern(
      '429 from https://www.stockscans.in/api/scans/run on 2026-12-08 id abc123def456 after 3 retries'
    );
    expect(p).toBe('<N> from <URL> on <DATE> id <HEX> after <N> retries');
  });

  test('buildAuditPacket aggregates failures, API outages, delivery issues, scheduled coverage, and pending proposals', () => {
    const today = new Date().toISOString().slice(0, 10);

    // Seed events
    db.appendEvents(
      [
        {
          creator: 'daily-volume-rocketing-signal-stockmarket',
          type: 'job_failure',
          date: today,
          job: 'daily-volume-rocketing-signal-stockmarket',
          stage: 'scanner',
          status: 'failed',
          headline: 'scanner: HTTP 429',
          errorMessage: '429 from https://www.stockscans.in/api/scans/stock/run after 3 retries',
          emailSent: true,
          emailStatus: 'sent',
        },
        {
          creator: 'daily-deals-digest',
          type: 'api_usage_summary',
          date: today,
          job: 'daily-deals-digest',
          byApi: { stockscans: { count: 1, ok: 0, failed: 1 } },
          totalCalls: 1,
        },
        {
          creator: 'weekly-gainers-digest',
          type: 'delivery_summary',
          date: today,
          job: 'weekly-gainers-digest',
          sent: 0,
          skipped: 1,
          error: 0,
          total: 1,
          bySkipReason: { 'GOOGLE_APP_PASSWORD not set': 1 },
        },
      ],
      { creator: 'test-seed' }
    );

    // Seed two mock scheduled jobs: one compliant, one missing coverage
    fs.mkdirSync(path.join(tmpJobsDir, 'daily-volume-rocketing-signal-stockmarket'));
    fs.writeFileSync(
      path.join(tmpJobsDir, 'daily-volume-rocketing-signal-stockmarket', 'SKILL.md'),
      'Use yarn job-report-email --status failed and python scripts/metrics/track_invocation.py'
    );
    fs.mkdirSync(path.join(tmpJobsDir, 'silent-broken-job'));
    fs.writeFileSync(
      path.join(tmpJobsDir, 'silent-broken-job', 'SKILL.md'),
      'Run something without email or tracking.'
    );

    // Seed one pending proposal
    fs.mkdirSync(path.join(tmpRoot, '_proposals'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, '_proposals', '2026-12-08-fix-429.md'),
      '---\nid: prop_fix_429\nstatus: pending\ntarget: packages/jobs-runtime/gainersScanner.js\n---\n# Fix 429\n'
    );

    const packet = audit.buildAuditPacket({ days: 7, jobsDir: tmpJobsDir });
    expect(packet.counts.jobFailureEvents).toBe(1);
    expect(packet.failureClusters).toHaveLength(1);
    expect(packet.failureClusters[0].job).toBe('daily-volume-rocketing-signal-stockmarket');
    expect(packet.apiFailureClusters).toHaveLength(1);
    expect(packet.apiFailureClusters[0].totalOutageRuns).toBe(1);
    expect(packet.deliveryIssues).toHaveLength(1);
    expect(packet.deliveryIssues[0].reasons).toEqual({ 'GOOGLE_APP_PASSWORD not set': 1 });
    expect(packet.scheduledJobsAudit.missingFailureEmail).toEqual(['silent-broken-job']);
    expect(packet.scheduledJobsAudit.missingTokenTracking).toEqual(['silent-broken-job']);
    expect(packet.scheduledJobsAudit.silentScheduledJobs).toEqual(['silent-broken-job']);
    expect(packet.pendingProposals).toHaveLength(1);
    expect(packet.pendingProposals[0].id).toBe('prop_fix_429');

    // Verify commitLedger persists state cleanly
    const ledgerFile = audit.commitLedger(packet);
    expect(fs.existsSync(ledgerFile)).toBe(true);
    const saved = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(saved.audits).toHaveLength(1);
    expect(saved.lastAuditAt).toBeTruthy();
  });
});
