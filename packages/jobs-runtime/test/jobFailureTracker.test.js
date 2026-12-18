'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

let tmpRoot;
let db;
let jobFailureTracker;
let deliveryCounter;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'v2db-jobfail-'));
  process.env.DATA_V2_DIR = tmpRoot;
  jest.resetModules();
  db = require('../lib/db');
  jobFailureTracker = require('../lib/jobFailureTracker');
  deliveryCounter = require('@stock/cloud-utils').deliveryUsageCounter;
  deliveryCounter.reset();
});

afterEach(() => {
  deliveryCounter.reset();
  delete process.env.DATA_V2_DIR;
  delete process.env.STOCKMARKET_DISABLE_FAILURE_EMAIL;
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('jobFailureTracker', () => {
  test('normalizeError handles Error objects, plain objects, and strings', () => {
    const err = new Error('HTTP 429 from Stockscans\nline 2');
    const res = jobFailureTracker.normalizeError(err);
    expect(res.message).toContain('HTTP 429 from Stockscans');
    expect(res.shortMessage).toBe('HTTP 429 from Stockscans');
    expect(res.stack).toContain('Error: HTTP 429');

    expect(jobFailureTracker.normalizeError('boom').message).toBe('boom');
    expect(jobFailureTracker.normalizeError({ message: 'bad' }).message).toBe('bad');
  });

  test('recordJobFailure persists a job_failure event with canonical envelope and is idempotent on retries', () => {
    const first = jobFailureTracker.recordJobFailure({
      jobName: 'daily-volume-rocketing-signal-stockmarket',
      stage: 'scanner',
      error: new Error('429 Too Many Requests'),
      emailStatus: 'sent',
      date: '2026-12-08',
    });
    expect(first.stats.inserted).toBe(1);

    // Same failure on same date upserts rather than duplicating
    const second = jobFailureTracker.recordJobFailure({
      jobName: 'daily-volume-rocketing-signal-stockmarket',
      stage: 'scanner',
      error: new Error('429 Too Many Requests'),
      emailStatus: 'sent',
      date: '2026-12-08',
    });
    expect(second.stats.inserted).toBe(0);

    // Different error on same job & date creates a distinct event
    const third = jobFailureTracker.recordJobFailure({
      jobName: 'daily-volume-rocketing-signal-stockmarket',
      stage: 'auth',
      error: new Error('Token expired'),
      emailStatus: 'sent',
      date: '2026-12-08',
    });
    expect(third.stats.inserted).toBe(1);

    const events = db.find('events', { type: 'job_failure' });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      creator: 'daily-volume-rocketing-signal-stockmarket',
      job: 'daily-volume-rocketing-signal-stockmarket',
      type: 'job_failure',
      date: '2026-12-08',
    });
  });

  test('notifyAndRecordFailure records failure event and suppresses duplicate reporting on same Error', async () => {
    const err = new Error('Scanner crashed');
    const first = await jobFailureTracker.notifyAndRecordFailure({
      jobName: 'daily-gainers-signal-stockmarket',
      stage: 'scanner',
      error: err,
      sendEmail: false,
      date: '2026-12-08',
    });
    expect(first.alreadyReported).toBeUndefined();
    expect(first.failure.stats.inserted).toBe(1);
    expect(err._failureReported).toBe(true);

    const second = await jobFailureTracker.notifyAndRecordFailure({
      jobName: 'daily-gainers-signal-stockmarket',
      stage: 'scanner',
      error: err,
      sendEmail: false,
      date: '2026-12-08',
    });
    expect(second.alreadyReported).toBe(true);
    expect(db.find('events', { type: 'job_failure' })).toHaveLength(1);
  });

  test('runMainWithFailureReport catches errors, records failure event, and sets exitCode = 1', async () => {
    const prevCode = process.exitCode;
    await jobFailureTracker.runMainWithFailureReport(
      'daily-volume-rocketing-signal-stockmarket',
      async () => {
        throw new Error('Upstream scan failed');
      },
      { stage: 'scanner', sendEmail: false, argv: ['node', 'test.js', '--date', '2026-12-08'] }
    );
    expect(process.exitCode).toBe(1);
    process.exitCode = prevCode;

    const events = db.find('events', { type: 'job_failure' });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      job: 'daily-volume-rocketing-signal-stockmarket',
      stage: 'scanner',
      errorMessage: 'Upstream scan failed',
      context: { argv: ['--date', '2026-12-08'], exitCode: 1 },
    });
  });
});
