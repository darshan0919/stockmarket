'use strict';

/**
 * jobFailureTracker.js — canonical capture and error-email notification for
 * scheduled job and script failures.
 *
 * Persists `type: 'job_failure'` records into the `events` collection via
 * `lib/db.js` (per `docs/DATA_RULES.md` §2 — a new event `type`, never a new
 * collection) and renders/sends a structured failure email via
 * `lib/jobReportEmail.js` + `sendHtmlEmail()`.
 */

const { sendHtmlEmail } = require('@stock/cloud-utils');
const db = require('./db');
const ist = require('./ist');
const { loadEnv, argValue } = require('./env');
const { resolveJobName } = require('./scriptJobName');
const { buildJobReport } = require('./jobReportEmail');
const apiUsageTracker = require('./apiUsageTracker');

const MAX_ERROR_MESSAGE_LEN = 1000;
const MAX_ERROR_STACK_LEN = 1500;

/**
 * @typedef {Object} JobFailureContext
 * @property {string[]} [argv] - CLI arguments passed to the failing process.
 * @property {number} [exitCode] - Process exit code if known.
 * @property {Object} [apiSummary] - In-flight API usage counts at failure time.
 */

/**
 * @typedef {Object} JobFailureRecord
 * @property {string} id
 * @property {string} creator
 * @property {string} type
 * @property {string} date
 * @property {string} job
 * @property {string} stage
 * @property {'failed'|'partial'} status
 * @property {string} headline
 * @property {string} errorMessage
 * @property {string|null} errorStack
 * @property {boolean} emailSent
 * @property {'sent'|'skipped'|'error'|'not_attempted'} emailStatus
 * @property {string|null} emailReason
 * @property {JobFailureContext|undefined} [context]
 */

/**
 * Extract normalized message and bounded stack from an Error or thrown value.
 *
 * @param {unknown} error
 * @returns {{ message: string, stack: string|null, shortMessage: string }}
 */
function normalizeError(error) {
  let rawMessage = '';
  let rawStack = null;
  if (error instanceof Error) {
    rawMessage = error.message || error.name || 'Unknown error';
    rawStack = error.stack ? String(error.stack) : null;
  } else if (error && typeof error === 'object') {
    rawMessage = error.message ? String(error.message) : JSON.stringify(error);
    rawStack = error.stack ? String(error.stack) : null;
  } else {
    rawMessage = String(error == null ? 'Unknown error' : error);
  }
  const message = rawMessage.trim().slice(0, MAX_ERROR_MESSAGE_LEN) || 'Unknown error';
  const stack = rawStack ? rawStack.trim().slice(0, MAX_ERROR_STACK_LEN) : null;
  const shortMessage = message.split(/\r?\n/)[0].slice(0, 140);
  return { message, stack, shortMessage };
}

/**
 * Resolve current IST calendar date as YYYY-MM-DD.
 *
 * @param {string} [explicitDate]
 * @returns {string}
 */
function resolveRunDate(explicitDate) {
  if (explicitDate && /^\d{4}-\d{2}-\d{2}$/.test(explicitDate)) return explicitDate;
  return ist.nowIstIso().slice(0, 10);
}

/**
 * Persist a `job_failure` event record via `db.appendEvents()`.
 *
 * @param {Object} opts
 * @param {string} opts.jobName - Canonical scheduled job or script name.
 * @param {string} [opts.stage='execution'] - Failing stage (auth, scanner, email, etc.).
 * @param {'failed'|'partial'} [opts.status='failed']
 * @param {unknown} opts.error - Error object or message.
 * @param {string} [opts.title] - Optional short headline override.
 * @param {'sent'|'skipped'|'error'|'not_attempted'} [opts.emailStatus='not_attempted']
 * @param {string|null} [opts.emailReason=null]
 * @param {JobFailureContext} [opts.context]
 * @param {string} [opts.date] - YYYY-MM-DD run date (defaults to IST today).
 * @returns {{ record: JobFailureRecord, stats: Object|null, dbError?: string }}
 */
function recordJobFailure({
  jobName,
  stage = 'execution',
  status = 'failed',
  error,
  title,
  emailStatus = 'not_attempted',
  emailReason = null,
  context,
  date,
} = {}) {
  const job = String(jobName || '').trim() || resolveJobName('unknown-job');
  const runDate = resolveRunDate(date);
  const { message, stack, shortMessage } = normalizeError(error);
  const cleanStatus = status === 'partial' ? 'partial' : 'failed';
  const headline = (title || `${stage}: ${shortMessage}`).slice(0, 180);

  /** @type {JobFailureRecord} */
  const record = {
    creator: job,
    type: 'job_failure',
    date: runDate,
    job,
    stage: String(stage || 'execution'),
    status: cleanStatus,
    headline,
    errorMessage: message,
    errorStack: stack,
    emailSent: emailStatus === 'sent',
    emailStatus,
    emailReason: emailReason || null,
    ...(context && Object.keys(context).length ? { context } : {}),
  };

  try {
    const stats = db.appendEvents([record], { creator: job });
    return { record, stats };
  } catch (dbErr) {
    return { record, stats: null, dbError: dbErr.message };
  }
}

/**
 * Format a concise Markdown error body for `buildJobReport`.
 *
 * @param {Object} opts
 * @param {string} opts.stage
 * @param {string} opts.message
 * @param {string|null} opts.stack
 * @param {JobFailureContext} [opts.context]
 * @returns {string}
 */
function formatFailureMarkdown({ stage, message, stack, context }) {
  const lines = [
    `**Stage:** \`${stage}\``,
    `**Time (IST):** ${ist.nowIstIso()}`,
    `**Error:** ${message}`,
  ];
  if (context && Array.isArray(context.argv) && context.argv.length) {
    lines.push(`**Command:** \`${context.argv.join(' ')}\``);
  }
  if (context && context.apiSummary && context.apiSummary.total > 0) {
    lines.push(`**API calls before failure:** ${context.apiSummary.total}`);
  }
  if (stack) {
    lines.push('', '### Stack Trace', '```', stack, '```');
  }
  return lines.join('\n');
}

/**
 * Determine whether failure emailing is enabled for the current process.
 * Tests must never accidentally fire live Gmail alerts.
 *
 * @param {boolean} [sendEmail]
 * @returns {boolean}
 */
function shouldSendFailureEmail(sendEmail = true) {
  if (!sendEmail) return false;
  if (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return false;
  if (process.env.STOCKMARKET_DISABLE_FAILURE_EMAIL === '1') return false;
  return true;
}

/**
 * Send a structured error email via `sendHtmlEmail()` and persist a `job_failure`
 * event record in `events-YYYY.json`, then flush in-process telemetry.
 * Safe to call from any catch handler; idempotent on the same Error instance.
 *
 * @param {Object} opts
 * @param {string} opts.jobName
 * @param {string} [opts.stage='execution']
 * @param {'failed'|'partial'} [opts.status='failed']
 * @param {unknown} opts.error
 * @param {string} [opts.title]
 * @param {string} [opts.body]
 * @param {JobFailureContext} [opts.context]
 * @param {boolean} [opts.sendEmail=true]
 * @param {string} [opts.to]
 * @param {string} [opts.date]
 * @param {string} [opts.envFile]
 * @returns {Promise<{ alreadyReported?: boolean, email: Object, failure: Object }>}
 */
async function notifyAndRecordFailure({
  jobName,
  stage = 'execution',
  status = 'failed',
  error,
  title,
  body,
  context,
  sendEmail = true,
  to,
  date,
  envFile,
} = {}) {
  if (error && typeof error === 'object' && error._failureReported) {
    return {
      alreadyReported: true,
      email: { status: 'skipped', reason: 'already reported' },
      failure: null,
    };
  }

  const job = String(jobName || '').trim() || resolveJobName('unknown-job');
  const runDate = resolveRunDate(date);

  try {
    loadEnv(envFile || argValue('--env-file'));
  } catch (_) {
    /* best-effort env load */
  }

  const { message, stack, shortMessage } = normalizeError(error);
  const reportTitle = title || `${stage} failed: ${shortMessage}`;
  const apiSummary = apiUsageTracker.getSummary(job);
  const mergedContext = {
    ...(context || {}),
    ...(apiSummary && apiSummary.total > 0 ? { apiSummary } : {}),
  };

  let emailResult = { status: 'skipped', reason: 'disabled in current environment' };
  if (shouldSendFailureEmail(sendEmail)) {
    const mdBody =
      body ||
      formatFailureMarkdown({
        stage,
        message,
        stack,
        context: mergedContext,
      });
    try {
      const { subject, html } = buildJobReport({
        job,
        status: status === 'partial' ? 'partial' : 'failed',
        title: reportTitle,
        body: mdBody,
        date: runDate,
      });
      emailResult = await sendHtmlEmail({
        subject,
        htmlBody: html,
        to: to || process.env.DEALS_DIGEST_TO || undefined,
        jobName: job,
      });
    } catch (mailErr) {
      emailResult = { status: 'error', error: mailErr.message };
    }
  }

  const failure = recordJobFailure({
    jobName: job,
    stage,
    status,
    error,
    title: reportTitle,
    emailStatus: emailResult.status || 'not_attempted',
    emailReason: emailResult.reason || emailResult.error || null,
    context: mergedContext,
    date: runDate,
  });

  try {
    apiUsageTracker.flush(job, { date: runDate });
  } catch (_) {
    /* best-effort telemetry flush */
  }

  if (error && typeof error === 'object') {
    error._failureReported = true;
  }
  process.stderr.write(
    `[failure-reported] job=${job} stage=${stage} email=${emailResult.status}\n`
  );
  return { email: emailResult, failure };
}

/**
 * Wrap a standalone job script's `main()` execution so uncaught errors always
 * trigger `notifyAndRecordFailure()` and set `process.exitCode = 1`.
 *
 * @param {string} defaultJobName
 * @param {(jobName: string) => Promise<unknown>} fn
 * @param {Object} [opts]
 * @param {string} [opts.stage='script']
 * @param {(err: unknown) => string} [opts.resolveTitle]
 * @param {boolean} [opts.sendEmail=true]
 * @param {string[]} [opts.argv=process.argv]
 * @returns {Promise<unknown>}
 */
async function runMainWithFailureReport(
  defaultJobName,
  fn,
  { stage = 'script', resolveTitle, sendEmail = true, argv = process.argv } = {}
) {
  loadEnv(argValue('--env-file', argv));
  const jobName = resolveJobName(defaultJobName, argv);
  try {
    return await fn(jobName);
  } catch (err) {
    console.error(`[${jobName}] failed:`, err && err.message ? err.message : err);
    await notifyAndRecordFailure({
      jobName,
      stage,
      error: err,
      title: typeof resolveTitle === 'function' ? resolveTitle(err) : undefined,
      context: { argv: argv.slice(2), exitCode: 1 },
      sendEmail,
    });
    process.exitCode = 1;
    return undefined;
  } finally {
    try {
      apiUsageTracker.flush(jobName);
    } catch (_) {
      /* best-effort flush */
    }
  }
}

module.exports = {
  normalizeError,
  resolveRunDate,
  recordJobFailure,
  formatFailureMarkdown,
  shouldSendFailureEmail,
  notifyAndRecordFailure,
  runMainWithFailureReport,
};
