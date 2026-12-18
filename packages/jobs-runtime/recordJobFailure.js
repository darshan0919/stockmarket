#!/usr/bin/env node
'use strict';

/**
 * recordJobFailure.js — CLI entry point (`yarn record-job-failure`) to record
 * a job failure event (`type: 'job_failure'` in `events-YYYY.json`) and
 * optionally send the failure email.
 *
 * Usage:
 *   yarn record-job-failure --job <name> --error "<msg>" [--stage <stage>]
 *     [--status failed|partial] [--title "<title>"] [--no-email] [--date YYYY-MM-DD]
 */

const { argValue, hasFlag, loadEnv } = require('./lib/env');
const { resolveJobName } = require('./lib/scriptJobName');
const { notifyAndRecordFailure, recordJobFailure } = require('./lib/jobFailureTracker');

async function main(argv = process.argv) {
  loadEnv(argValue('--env-file', argv));
  const jobName = resolveJobName('', argv);
  if (!jobName) {
    throw new Error('--job <name> (or STOCKMARKET_JOB_NAME) is required');
  }
  const errorMessage = argValue('--error', argv) || 'Unspecified failure';
  const stage = argValue('--stage', argv) || 'orchestration';
  const status = argValue('--status', argv) === 'partial' ? 'partial' : 'failed';
  const title = argValue('--title', argv) || undefined;
  const date = argValue('--date', argv) || undefined;
  const noEmail = hasFlag('--no-email', argv);

  if (noEmail) {
    const res = recordJobFailure({
      jobName,
      stage,
      status,
      error: errorMessage,
      title,
      date,
      emailStatus: 'not_attempted',
    });
    console.log(JSON.stringify(res, null, 2));
    return res;
  }

  const res = await notifyAndRecordFailure({
    jobName,
    stage,
    status,
    error: errorMessage,
    title,
    date,
  });
  console.log(JSON.stringify(res, null, 2));
  return res;
}

if (require.main === module) {
  main().catch((err) => {
    console.error('recordJobFailure failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
