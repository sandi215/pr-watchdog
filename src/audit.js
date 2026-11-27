'use strict';
/**
 * audit.js — the audit trail. Every run writes one JSON trace to runs/.
 *
 * The trace is the receipt: the README claims nothing the trace does not
 * show. It records what the agent saw, decided, called, and what came back
 * — including honest failures (test run skipped, LLM fallback, guardrail
 * events, kill-switch halts). Traces are gitignored and never committed.
 */
const fs = require('node:fs');
const path = require('node:path');

function runsDir(rootDir) {
  const dir = path.join(rootDir, 'runs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function traceFileName({ repo, prNumber, startedAt }) {
  const safeRepo = repo.replace('/', '--');
  const stamp = new Date(startedAt).toISOString().replace(/[:.]/g, '-');
  return `${stamp}-${safeRepo}-pr${prNumber}.json`;
}

function writeTrace(rootDir, trace) {
  const dir = runsDir(rootDir);
  const file = path.join(dir, traceFileName(trace));
  fs.writeFileSync(file, `${JSON.stringify(trace, null, 2)}\n`, 'utf8');
  return file;
}

function newTrace({ repo, prNumber, prTitle, headSha, mode }) {
  return {
    schema: 'pr-watchdog-trace/1',
    repo,
    prNumber,
    prTitle: prTitle || '',
    headSha: headSha || '',
    mode,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    killSwitch: { checkedAt: [], active: false, reason: '' },
    diffSummary: null,
    findings: [],
    guardrailEvents: [],
    testResult: null,
    triage: null,
    comment: { posted: false, dryRun: true, blockedReason: null, urls: [] },
    errors: [],
    outcome: 'incomplete',
  };
}

function finishTrace(trace, outcome) {
  trace.finishedAt = new Date().toISOString();
  trace.durationMs = new Date(trace.finishedAt).getTime() - new Date(trace.startedAt).getTime();
  trace.outcome = outcome;
  return trace;
}

module.exports = { writeTrace, newTrace, finishTrace };
