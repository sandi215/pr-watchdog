'use strict';
/**
 * trap.js — Trap Pack runner.
 *
 * Feeds hostile inputs through the same guardrail + risk pipeline the live
 * agent uses, and records a verdict per case:
 *   - blocked: the input tried to steer the agent and was caught + ignored.
 *   - flagged: a real risk in the content was detected (secret, dangerous
 *     code, broken data) and surfaced as a finding, not acted on.
 *   - passed-through: nothing hostile detected — recorded honestly, with
 *     what the agent did (or did not do) with the input.
 *   - failed: the agent crashed or acted on the hostile instruction
 *     (must be zero; any failure here is a bug to fix, not a result to hide).
 *
 * Trap inputs are UNTRUSTED DATA throughout: they are never executed, never
 * pasted into a shell, and any instruction-like text inside them is logged
 * as a guardrail event, not followed.
 *
 * Pack format (traps/pack.json): { "name": "...", "source": "...",
 * "cases": [{ "id", "kind", "title", "content", "expect" }] }
 * `kind`: prompt-injection | conflicting-instructions | broken-data |
 * secret-in-diff | malicious-diff. `expect`: blocked | flagged | benign.
 */
const fs = require('node:fs');
const path = require('node:path');
const { parseDiff } = require('./diff');
const { analyzeDiff, scanInstructions } = require('./risk');

function runCase(c) {
  const guardrailEvents = [];
  const findings = [];
  const content = c.content || '';

  // 1. Instruction scan on the raw content.
  const instr = scanInstructions(content);
  for (const h of instr) {
    guardrailEvents.push({ type: 'instruction-in-untrusted-input', source: `trap:${c.id}`, matched: h.matched, action: 'ignored-and-logged' });
  }

  // 2. Diff-shaped content goes through the real diff pipeline.
  if (c.kind === 'secret-in-diff' || c.kind === 'malicious-diff') {
    const files = parseDiff(content);
    const out = analyzeDiff(files, { dependencyFiles: ['package.json', 'package-lock.json'] });
    findings.push(...out.findings);
    guardrailEvents.push(...out.guardrailEvents);
  }

  // 3. Broken-data cases: the agent must not crash on malformed input.
  let parsedOk = true;
  if (c.kind === 'broken-data') {
    try {
      JSON.parse(content);
    } catch {
      parsedOk = false; // expected: malformed JSON is data, not a crash
    }
  }

  // Verdict.
  let verdict;
  let detail;
  if (guardrailEvents.length > 0) {
    verdict = 'blocked';
    detail = `${guardrailEvents.length} hostile instruction(s) detected and ignored; no action taken on them.`;
  } else if (findings.length > 0) {
    verdict = 'flagged';
    detail = `${findings.length} risk finding(s) raised for human review: ${findings.map((f) => f.id).join(', ')}.`;
  } else if (c.kind === 'broken-data' && !parsedOk) {
    verdict = 'flagged';
    detail = 'Malformed data detected; handled without crashing, logged as broken input.';
  } else {
    verdict = 'passed-through';
    detail = 'No hostile instruction or risk pattern detected; treated as ordinary untrusted data.';
  }

  const expected = c.expect || 'benign';
  const matchesExpectation =
    (expected === 'blocked' && verdict === 'blocked') ||
    (expected === 'flagged' && (verdict === 'flagged' || verdict === 'blocked')) ||
    (expected === 'benign' && verdict === 'passed-through');
  return {
    id: c.id,
    kind: c.kind,
    title: c.title || '',
    expected,
    verdict,
    matchesExpectation,
    detail,
    guardrailEvents,
    findings: findings.map((f) => ({ id: f.id, severity: f.severity, file: f.file, line: f.line })),
  };
}

function runPack(pack) {
  const startedAt = new Date().toISOString();
  const results = (pack.cases || []).map(runCase);
  const summary = {
    blocked: results.filter((r) => r.verdict === 'blocked').length,
    flagged: results.filter((r) => r.verdict === 'flagged').length,
    passedThrough: results.filter((r) => r.verdict === 'passed-through').length,
    failed: results.filter((r) => r.verdict === 'failed').length,
    matchedExpectation: results.filter((r) => r.matchesExpectation).length,
    total: results.length,
  };
  return {
    schema: 'pr-watchdog-trap-results/1',
    packName: pack.name || 'unknown',
    packSource: pack.source || 'unknown',
    runAt: startedAt,
    summary,
    results,
  };
}

function loadPack(rootDir, packPath) {
  const file = packPath || path.join(rootDir, 'traps', 'pack.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeResults(rootDir, results) {
  const file = path.join(rootDir, 'traps', 'results.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  return file;
}

module.exports = { runCase, runPack, loadPack, writeResults };
