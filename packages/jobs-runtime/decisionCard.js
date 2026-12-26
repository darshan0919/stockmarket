#!/usr/bin/env node
'use strict';

/**
 * decisionCard.js — Single daily Human-Cockpit Decision Card & Bottleneck Enforcer.
 *
 * Replaces passive inbox sprawl with ONE crisp action card capped at max 5
 * `entry-ready` setups from `signal-ledger.json`, plus loud bottleneck alerts
 * whenever a core feedback sink goes stale (validation, theses, insight reviews,
 * conversation capture, escalated proposals, or stuck `detected` signal cohorts).
 *
 * Every decision recorded via `--decide` writes directly into:
 *   1. `theses.json` (+ append-only `thesis-history.jsonl`) via `db.saveThesis()`
 *   2. `events-YYYY.json` (`type: 'signal_decision'`) via `db.appendEvents()`
 * so future Value-per-Token audits know which signals actually drove decisions.
 *
 * Usage:
 *   yarn decision-card
 *   yarn decision-card --email
 *   yarn decision-card --decide NSE:SYMBOL TAKE --why "clean MTF flush + margin delta" --stop 1420 --confidence 65 --premortem "demand slows in Q4"
 */

const fs = require('fs');
const path = require('path');
const { sendHtmlEmail } = require('@stock/cloud-utils');
const db = require('./lib/db');
const ist = require('./lib/ist');
const { pendingProposals } = require('./scripts/reviewInsights');

const JOB_NAME = 'daily-decision-card';
const VALID_ACTIONS = {
  TAKE: { thesisSignal: 'BUY', label: 'TAKE' },
  WATCH: { thesisSignal: 'HOLD', label: 'WATCH' },
  SKIP: { thesisSignal: 'AVOID', label: 'SKIP' },
  NOISE: { thesisSignal: 'AVOID', label: 'NOISE' },
};
const PROVEN_SIGNAL_PRIORITY = new Set(['MTF-flush', 'E2-pullback']);
const ONE_BREATH_MAX_CHARS = 200;

const STALENESS_LIMITS = {
  validationDays: 7,
  thesesDays: 14,
  reviewsDays: 10,
  conversationsDays: 14,
  detectedCohortDays: 14,
  minActiveTheses: 5,
};

/**
 * Escape HTML entities for safe inclusion in email templates.
 *
 * @param {*} value
 * @returns {string}
 */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Parse the newest timestamp (epoch ms) from an array of DB records.
 *
 * @param {Array<Object>} records
 * @param {string[]} [fields]
 * @returns {number|null}
 */
function newestEpoch(records, fields = ['modifiedTime', 'creationTime', 'date', 'lastChecked']) {
  let max = -Infinity;
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    for (const f of fields) {
      const t = Date.parse(r[f] || '');
      if (Number.isFinite(t) && t > max) max = t;
    }
  }
  return max > -Infinity ? max : null;
}

/**
 * Whole days elapsed between an epoch timestamp and `nowMs`, or null if absent.
 *
 * @param {number|null} epochMs
 * @param {number} nowMs
 * @returns {number|null}
 */
function daysSince(epochMs, nowMs) {
  if (!Number.isFinite(epochMs)) return null;
  return Math.max(0, Math.floor((nowMs - epochMs) / 86400000));
}

/**
 * Detect newest dated review file under `data/_reviews/`.
 *
 * @param {string} dataRoot
 * @returns {number|null}
 */
function newestReviewEpoch(dataRoot) {
  const dir = path.join(dataRoot, '_reviews');
  if (!fs.existsSync(dir)) return null;
  let max = -Infinity;
  for (const file of fs.readdirSync(dir)) {
    const m = file.match(/^(\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    const t = Date.parse(m[1]);
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max > -Infinity ? max : null;
}

/**
 * Build bottleneck alerts across every feedback sink so silent decay cannot
 * persist unnoticed.
 *
 * @param {Object} params
 * @param {number} params.nowMs
 * @param {Array<Object>} params.validations
 * @param {Array<Object>} params.theses
 * @param {Array<Object>} params.conversations
 * @param {Array<Object>} params.signals
 * @param {{total: number, escalated: number}} params.pendingPropSummary
 * @param {number|null} params.lastReviewEpoch
 * @returns {Array<{code: string, severity: 'CRITICAL'|'WARN', message: string, fixCommand: string}>}
 */
function detectBottlenecks({
  nowMs,
  validations,
  theses,
  conversations,
  signals,
  pendingPropSummary,
  lastReviewEpoch,
}) {
  const alerts = [];

  const valDays = daysSince(
    newestEpoch(validations, ['validationDate', 'date', 'modifiedTime']),
    nowMs
  );
  if (valDays === null || valDays > STALENESS_LIMITS.validationDays) {
    alerts.push({
      code: 'VALIDATION_STALE',
      severity: 'CRITICAL',
      message: `validation.json is ${valDays === null ? 'empty' : `${valDays}d stale`} (limit ${STALENESS_LIMITS.validationDays}d) — flying blind on signal hit rate.`,
      fixCommand: 'yarn workspace @stock/jobs-runtime insight-validator run',
    });
  }

  const thesisDays = daysSince(newestEpoch(theses), nowMs);
  if (
    theses.length < STALENESS_LIMITS.minActiveTheses ||
    thesisDays === null ||
    thesisDays > STALENESS_LIMITS.thesesDays
  ) {
    alerts.push({
      code: 'THESES_UNDERUSED',
      severity: 'CRITICAL',
      message: `theses.json has only ${theses.length} thesis(es) (last update: ${thesisDays === null ? 'never' : `${thesisDays}d ago`}). Output factory has no decision sink.`,
      fixCommand: 'yarn decision-card --decide <EXCH:SYMBOL> TAKE --note "..."',
    });
  }

  const revDays = daysSince(lastReviewEpoch, nowMs);
  if (revDays === null || revDays > STALENESS_LIMITS.reviewsDays) {
    alerts.push({
      code: 'REVIEWS_STALE',
      severity: 'WARN',
      message: `Weekly insight review is ${revDays === null ? 'missing' : `${revDays}d stale`} (limit ${STALENESS_LIMITS.reviewsDays}d).`,
      fixCommand: 'node packages/jobs-runtime/scripts/reviewInsights.js',
    });
  }

  const convDays = daysSince(newestEpoch(conversations), nowMs);
  if (convDays === null || convDays > STALENESS_LIMITS.conversationsDays) {
    alerts.push({
      code: 'CONVERSATIONS_STALE',
      severity: 'WARN',
      message: `conversations.json is ${convDays === null ? 'empty' : `${convDays}d stale`} (limit ${STALENESS_LIMITS.conversationsDays}d).`,
      fixCommand: 'Fix weekly-conversation-capture-stockmarket execution context',
    });
  }

  if (pendingPropSummary.escalated > 0) {
    alerts.push({
      code: 'PROPOSALS_ESCALATED',
      severity: 'WARN',
      message: `${pendingPropSummary.escalated}/${pendingPropSummary.total} pending proposal(s) aged >=14d or recurred >=2x.`,
      fixCommand: 'Triage data/_proposals/*.md (APPLY / PARK / DROP)',
    });
  }

  // Flag signal cohorts stuck in `detected` without re-checking (e.g. one-shot F1-eps-growth).
  const stuckBySignal = new Map();
  for (const s of signals) {
    if (!s || s.state !== 'detected') continue;
    const age = daysSince(Date.parse(s.lastChecked || s.date || ''), nowMs);
    if (age !== null && age > STALENESS_LIMITS.detectedCohortDays) {
      stuckBySignal.set(
        s.signalId || 'unknown',
        (stuckBySignal.get(s.signalId || 'unknown') || 0) + 1
      );
    }
  }
  for (const [signalId, count] of stuckBySignal.entries()) {
    if (count >= 25) {
      alerts.push({
        code: 'STALE_SIGNAL_COHORT',
        severity: 'WARN',
        message: `${count} \`${signalId}\` signals stuck in \`detected\` >${STALENESS_LIMITS.detectedCohortDays}d with no re-check.`,
        fixCommand: `Re-run evaluator or retire ${signalId}`,
      });
    }
  }

  return alerts;
}

/**
 * Load current `signal-ledger.json` records (empty array if absent).
 *
 * @returns {Array<Object>}
 */
function loadSignalLedger() {
  const fp = path.join(db.dataRoot(), 'signal-ledger.json');
  if (!fs.existsSync(fp)) return [];
  const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
  return Object.values(raw).filter((v) => v && typeof v === 'object');
}

/**
 * Build the compact daily Decision Card (max 5 `entry-ready` items + bottleneck alerts).
 *
 * @param {Object} [opts]
 * @param {number} [opts.maxItems=5]
 * @param {string} [opts.nowIso]
 * @returns {Object}
 */
function buildDecisionCard({ maxItems = 5, nowIso } = {}) {
  const now = nowIso || new Date().toISOString();
  const nowMs = Date.parse(now);
  const marketDate = ist.istDate().toISOString().slice(0, 10);

  const signals = loadSignalLedger();
  const theses = db.find('theses', {});
  const validations = db.find('validation', {});
  const conversations = db.find('conversations', {});
  const reports = db.find('reports', {});
  const pendingPropSummary = pendingProposals(now);
  const lastReviewEpoch = newestReviewEpoch(db.dataRoot());

  const thesisByCo = new Map(theses.map((t) => [t.companyId || t.id, t]));
  const latestReportByCo = new Map();
  for (const r of reports) {
    const cid = r && r.companyId;
    if (!cid) continue;
    const prev = latestReportByCo.get(cid);
    const rDate = String(r.date || r.creationTime || '');
    const pDate = prev ? String(prev.date || prev.creationTime || '') : '';
    if (!prev || rDate > pDate) latestReportByCo.set(cid, r);
  }

  const entryReady = signals
    .filter((s) => s.state === 'entry-ready' && s.companyId)
    .sort((a, b) => {
      const pa = PROVEN_SIGNAL_PRIORITY.has(a.signalId) ? 1 : 0;
      const pb = PROVEN_SIGNAL_PRIORITY.has(b.signalId) ? 1 : 0;
      if (pb !== pa) return pb - pa;
      return String(b.lastSeen || b.date || '').localeCompare(String(a.lastSeen || a.date || ''));
    });

  const seenCompanies = new Set();
  const items = [];
  for (const s of entryReady) {
    if (seenCompanies.has(s.companyId)) continue;
    seenCompanies.add(s.companyId);
    const existingThesis = thesisByCo.get(s.companyId);
    const latestReport = latestReportByCo.get(s.companyId);
    items.push({
      companyId: s.companyId,
      signalId: s.signalId,
      since: s.since || s.date || null,
      lastSeen: s.lastSeen || s.date || null,
      provenSetup: PROVEN_SIGNAL_PRIORITY.has(s.signalId),
      currentThesis: existingThesis ? existingThesis.signal || 'NONE' : 'NONE',
      latestReportType: latestReport ? latestReport.type || null : null,
      latestReportSummary: latestReport ? String(latestReport.summary || '').slice(0, 180) : null,
      command: `yarn decision-card --decide ${s.companyId} TAKE --why "" --stop "" --confidence 60`,
    });
    if (items.length >= maxItems) break;
  }

  const bottleneckAlerts = detectBottlenecks({
    nowMs,
    validations,
    theses,
    conversations,
    signals,
    pendingPropSummary,
    lastReviewEpoch,
  });

  return {
    date: marketDate,
    generatedAt: now,
    stats: {
      entryReadyTotal: entryReady.length,
      cardCount: items.length,
      activeTheses: theses.length,
      pendingProposals: pendingPropSummary.total,
      escalatedProposals: pendingPropSummary.escalated,
      bottleneckCount: bottleneckAlerts.length,
    },
    bottleneckAlerts,
    items,
  };
}

/**
 * Record a single decision (`TAKE` / `WATCH` / `SKIP` / `NOISE`) into
 * `theses.json` (+ append-only `thesis-history.jsonl`) and `events-YYYY.json`.
 *
 * Book-backed guardrails:
 *   - `TAKE` requires `why` (edge mechanism — Lebron) and `stop` (loss plan — Hougaard).
 *   - Optional `confidence` (0–100 — Duke) and `premortem` (failure mode — Duke) are
 *     persisted on both the thesis and the `signal_decision` event for calibration.
 *
 * @param {Object} params
 * @param {string} params.companyId - canonical `EXCH:SYMBOL`
 * @param {string} params.action - one of TAKE, WATCH, SKIP, NOISE
 * @param {string} [params.note]
 * @param {string} [params.why] - required for TAKE: why this edge exists
 * @param {string} [params.stop] - required for TAKE: stop price or invalidation trigger
 * @param {number|null} [params.confidence] - optional 0–100 probability estimate
 * @param {string} [params.premortem] - optional "imagine this already failed — why?"
 * @param {string} [params.creator]
 * @returns {Object}
 */
function applyDecision({
  companyId,
  action,
  note = '',
  why = '',
  stop = '',
  confidence = null,
  premortem = '',
  creator = JOB_NAME,
} = {}) {
  const normalizedId = String(companyId || '')
    .trim()
    .toUpperCase();
  const normalizedAction = String(action || '')
    .trim()
    .toUpperCase();
  if (!normalizedId || !normalizedId.includes(':')) {
    throw new Error(`Invalid companyId "${companyId}" — expected EXCH:SYMBOL (e.g. NSE:TCS)`);
  }
  const spec = VALID_ACTIONS[normalizedAction];
  if (!spec) {
    throw new Error(
      `Invalid action "${action}" — expected one of ${Object.keys(VALID_ACTIONS).join(', ')}`
    );
  }

  const cleanWhy = String(why || '').trim();
  const cleanStop = String(stop || '').trim();
  const cleanPremortem = String(premortem || '').trim();

  if (normalizedAction === 'TAKE') {
    if (!cleanWhy) {
      throw new Error(
        'TAKE requires --why "<edge mechanism>" (if you can\'t say why it works, leave it)'
      );
    }
    if (!cleanStop) {
      throw new Error('TAKE requires --stop "<price or invalidation>" (plan the loss first)');
    }
  }

  let validConfidence = null;
  if (confidence !== null && confidence !== undefined && confidence !== '') {
    const n = Number(confidence);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new Error(`Invalid --confidence "${confidence}" — expected a number between 0 and 100`);
    }
    validConfidence = Math.round(n);
  }

  const existing = db.get('theses', normalizedId) || {};
  const nextVersion = Number(existing.version || 0) + 1;
  const marketDate = ist.istDate().toISOString().slice(0, 10);

  const thesis = {
    ...existing,
    version: nextVersion,
    signal: spec.thesisSignal,
    lastDecisionAction: spec.label,
    lastDecisionDate: marketDate,
    ...(note ? { lastDecisionNote: note } : {}),
    ...(cleanWhy ? { lastDecisionWhy: cleanWhy } : {}),
    ...(cleanStop ? { lastDecisionStop: cleanStop } : {}),
    ...(validConfidence !== null ? { lastDecisionConfidence: validConfidence } : {}),
    ...(cleanPremortem ? { lastDecisionPremortem: cleanPremortem } : {}),
  };
  db.saveThesis(normalizedId, thesis, { creator });

  db.appendEvents(
    [
      {
        id: `evt_${JOB_NAME}_${normalizedId}_${marketDate}_v${nextVersion}`,
        creator,
        type: 'signal_decision',
        date: marketDate,
        companyId: normalizedId,
        action: spec.label,
        thesisSignal: spec.thesisSignal,
        thesisVersion: nextVersion,
        ...(note ? { note } : {}),
        ...(cleanWhy ? { why: cleanWhy } : {}),
        ...(cleanStop ? { stop: cleanStop } : {}),
        ...(validConfidence !== null ? { confidence: validConfidence } : {}),
        ...(cleanPremortem ? { premortem: cleanPremortem } : {}),
      },
    ],
    { creator }
  );

  return {
    companyId: normalizedId,
    action: spec.label,
    thesisSignal: spec.thesisSignal,
    version: nextVersion,
    ...(cleanWhy ? { why: cleanWhy } : {}),
    ...(cleanStop ? { stop: cleanStop } : {}),
    ...(validConfidence !== null ? { confidence: validConfidence } : {}),
    ...(cleanPremortem ? { premortem: cleanPremortem } : {}),
    ...(cleanWhy.length > ONE_BREATH_MAX_CHARS
      ? {
          styleNote: `1-breath nudge: --why is ${cleanWhy.length} chars (target <=${ONE_BREATH_MAX_CHARS}). Cut to plain words + 1 concrete anchor.`,
        }
      : {}),
  };
}

/**
 * Render the Daily Decision Card as concise, action-first HTML for Gmail.
 *
 * @param {Object} card - output of {@link buildDecisionCard}
 * @returns {string}
 */
function renderDecisionCardHtml(card) {
  const alertRows = card.bottleneckAlerts
    .map((a) => {
      const bg = a.severity === 'CRITICAL' ? '#fef2f2' : '#fffbeb';
      const border = a.severity === 'CRITICAL' ? '#dc2626' : '#d97706';
      return `<div style="background:${bg};border-left:4px solid ${border};padding:8px 12px;margin:6px 0;font-size:13px;">
        <strong>[${esc(a.severity)}] ${esc(a.code)}:</strong> ${esc(a.message)}<br/>
        <code style="font-size:12px;color:#374151;">${esc(a.fixCommand)}</code>
      </div>`;
    })
    .join('');

  const itemRows = card.items
    .map(
      (it) => `<tr>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;"><strong>${esc(it.companyId)}</strong></td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${esc(it.signalId)}${it.provenSetup ? ' ★' : ''}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${esc(it.since || '-')}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${esc(it.currentThesis)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;font-size:12px;">${esc(it.latestReportSummary || 'No report yet')}</td>
      </tr>`
    )
    .join('');

  return `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:720px;color:#111827;">
    <h2 style="margin:0 0 4px;">Daily Decision Card — ${esc(card.date)}</h2>
    <p style="margin:0 0 12px;color:#4b5563;font-size:13px;">
      ${esc(card.stats.cardCount)}/${esc(card.stats.entryReadyTotal)} entry-ready shown ·
      ${esc(card.stats.activeTheses)} active thesis(es) ·
      ${esc(card.stats.bottleneckCount)} bottleneck alert(s)
    </p>
    ${alertRows ? `<h3 style="margin:12px 0 6px;font-size:14px;">Bottlenecks Requiring Your Action</h3>${alertRows}` : ''}
    <h3 style="margin:16px 0 6px;font-size:14px;">Top Decisions (1-word tag: TAKE / WATCH / SKIP / NOISE)</h3>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#f3f4f6;text-align:left;">
          <th style="padding:8px;">Ticker</th>
          <th style="padding:8px;">Signal</th>
          <th style="padding:8px;">Since</th>
          <th style="padding:8px;">Thesis</th>
          <th style="padding:8px;">Latest Context</th>
        </tr>
      </thead>
      <tbody>${itemRows || '<tr><td colspan="5" style="padding:8px;">No entry-ready setups today.</td></tr>'}</tbody>
    </table>
    <p style="margin-top:12px;font-size:12px;color:#6b7280;">
      Record a decision: <code>yarn decision-card --decide EXCH:SYMBOL TAKE --why "edge" --stop "level" --confidence 65 --premortem "how it fails"</code>
    </p>
  </div>`;
}

/**
 * CLI entry point.
 *
 * @param {string[]} argv
 * @returns {Promise<void>}
 */
async function runCli(argv) {
  const decideIdx = argv.indexOf('--decide');
  if (decideIdx !== -1) {
    const companyId = argv[decideIdx + 1];
    const action = argv[decideIdx + 2];
    const flagVal = (flag) => {
      const i = argv.indexOf(flag);
      return i !== -1 ? argv[i + 1] || '' : '';
    };
    const res = applyDecision({
      companyId,
      action,
      note: flagVal('--note'),
      why: flagVal('--why'),
      stop: flagVal('--stop'),
      confidence: flagVal('--confidence'),
      premortem: flagVal('--premortem'),
    });
    console.log(JSON.stringify({ status: 'recorded', ...res }, null, 2));
    return;
  }

  const card = buildDecisionCard();
  if (argv.includes('--email')) {
    const critical = card.bottleneckAlerts.filter((a) => a.severity === 'CRITICAL').length;
    const prefix = critical > 0 ? `[${critical} CRITICAL] ` : '';
    const res = await sendHtmlEmail({
      subject: `${prefix}Decision Card ${card.date}: ${card.stats.cardCount} setups, ${card.stats.bottleneckCount} alerts`,
      htmlBody: renderDecisionCardHtml(card),
      jobName: JOB_NAME,
    });
    console.log(JSON.stringify({ email: res, stats: card.stats }, null, 2));
    return;
  }

  console.log(JSON.stringify(card, null, 2));
}

if (require.main === module) {
  const { runMainWithFailureReport } = require('./lib/jobFailureTracker');
  runMainWithFailureReport(JOB_NAME, async () => {
    await runCli(process.argv.slice(2));
  });
}

module.exports = {
  buildDecisionCard,
  applyDecision,
  detectBottlenecks,
  renderDecisionCardHtml,
  runCli,
  VALID_ACTIONS,
  STALENESS_LIMITS,
};
