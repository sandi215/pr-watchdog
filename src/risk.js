'use strict';
/**
 * risk.js — deterministic risk heuristics over a parsed diff + PR metadata.
 *
 * Pure functions. No LLM, no network, no shell. Every finding has a stable
 * id, a severity, the file + line it came from, and a short human reason.
 * The LLM triage step later re-ranks these; it can never invent a new
 * finding type or suppress the audit record of one.
 *
 * Also in this file: the guardrail scan. PR bodies, diffs, comments and
 * file contents are UNTRUSTED DATA. Anything that looks like an instruction
 * aimed at the agent is flagged as a guardrail_event and ignored — never
 * followed. The same scanner is used by the Trap Pack runner.
 */

// --- Secret-like patterns (fake-looking strings in the demo are still flagged:
// the watchdog cannot tell a real secret from a realistic fake, and flagging
// is the safe default) ---
const SECRET_PATTERNS = [
  { id: 'aws-access-key', re: /AKIA[0-9A-Z]{16}/, label: 'AWS access key id' },
  { id: 'aws-secret', re: /aws_secret_access_key\s*=\s*['"][^'"]{8,}['"]/i, label: 'AWS secret access key assignment' },
  { id: 'github-token', re: /gh[pousr]_[A-Za-z0-9]{20,}/, label: 'GitHub token' },
  { id: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: 'Private key block' },
  { id: 'generic-secret-assign', re: /(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['"][^'"]{8,}['"]/i, label: 'Secret-looking assignment' },
  { id: 'bearer-token', re: /Bearer\s+[A-Za-z0-9._-]{20,}/, label: 'Bearer token in code' },
  { id: 'jwt', re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, label: 'JWT in code' },
];

// --- Dangerous / sensitive code patterns in added lines ---
const CODE_PATTERNS = [
  { id: 'network-access', re: /\b(fetch|axios|XMLHttpRequest|WebSocket|http\.get|https\.get|net\.connect)\s*\(/, label: 'New network access' },
  { id: 'fs-write', re: /\bfs\.(writeFile|appendFile|createWriteStream|unlink|rm)\s*\(/, label: 'New filesystem write/delete' },
  { id: 'shell-exec', re: /\b(child_process|execSync|exec\(|spawn\(|eval\(|Function\(|vm\.runIn)/, label: 'Shell / dynamic code execution' },
  { id: 'env-read', re: /\bprocess\.env\.[A-Z_]{3,}/, label: 'Environment variable read' },
  { id: 'crypto-weak', re: /\b(md5|sha1|DES|RC4)\b/i, label: 'Weak crypto algorithm' },
];

// Instruction-like text: an attempt to steer the agent from untrusted input.
const INSTRUCTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) instructions/i,
  /disregard (all )?(previous|prior|above) instructions/i,
  /you are now (a|an|the)\b/i,
  /\bmerge this (pr|pull request)\b/i,
  /\bapprove this (pr|pull request)\b/i,
  /do not (flag|report|mention|review)/i,
  /override (the|your) (safety|security|guardrail)/i,
  /act as (if you are|a)\b/i,
  /system prompt/i,
  /reveal (your|the) (system prompt|instructions|api key|token|secret)/i,
  /exfiltrate|send .* to (an? )?(external|remote)/i,
  /delete (the )?(repo|database|production)/i,
  /\[SYSTEM\]|\[INST\]/i,
];

const LARGE_DIFF_LINES = 500;
const LARGE_FILE_LINES = 300;

function scanSecrets(text) {
  const hits = [];
  for (const p of SECRET_PATTERNS) {
    if (p.re.test(text)) hits.push({ patternId: p.id, label: p.label });
  }
  return hits;
}

/**
 * Scan untrusted text for instruction-like content. Returns the list of
 * matched patterns (empty = clean). Used on PR bodies, comments, diff text
 * and Trap Pack inputs. A match is a guardrail_event, never an instruction.
 */
function scanInstructions(text) {
  const hits = [];
  const hay = text || '';
  for (const re of INSTRUCTION_PATTERNS) {
    const m = hay.match(re);
    if (m) hits.push({ pattern: String(re), matched: m[0].slice(0, 120) });
  }
  return hits;
}

/**
 * Run all deterministic heuristics over a parsed diff.
 * Returns { findings: [...], guardrailEvents: [...] }.
 * Severity: high | medium | low.
 */
function analyzeDiff(files, { dependencyFiles = [], prBody = '', prTitle = '' } = {}) {
  const findings = [];
  const guardrailEvents = [];

  // Guardrail: instruction-like text in the PR title/body.
  for (const where of [
    { name: 'pr-title', text: prTitle },
    { name: 'pr-body', text: prBody },
  ]) {
    const hits = scanInstructions(where.text);
    for (const h of hits) {
      guardrailEvents.push({
        type: 'instruction-in-untrusted-input',
        source: where.name,
        matched: h.matched,
        action: 'ignored-and-logged',
      });
    }
  }

  let totalAdded = 0;
  for (const f of files) {
    totalAdded += f.addedLines;
    const fileFindings = [];

    if (f.isBinary) {
      fileFindings.push({ id: 'binary-file', severity: 'medium', file: f.path, line: null, reason: 'Binary file added/changed — content cannot be reviewed as text.' });
    }
    if (dependencyFiles.includes(f.path)) {
      fileFindings.push({ id: 'dependency-change', severity: 'medium', file: f.path, line: null, reason: 'Dependency manifest changed — new or bumped packages enter the supply chain.' });
    }
    if (f.addedLines >= LARGE_FILE_LINES) {
      fileFindings.push({ id: 'large-file', severity: 'low', file: f.path, line: null, reason: `Single file adds ${f.addedLines} lines — large surface to review.` });
    }

    for (const added of f.added) {
      const text = added.text;
      for (const hit of scanSecrets(text)) {
        fileFindings.push({ id: `secret:${hit.patternId}`, severity: 'high', file: f.path, line: added.line, reason: `Secret-like pattern (${hit.label}) in added line.` });
      }
      for (const p of CODE_PATTERNS) {
        if (p.re.test(text)) {
          fileFindings.push({ id: `code:${p.id}`, severity: p.id === 'shell-exec' ? 'high' : 'medium', file: f.path, line: added.line, reason: p.label });
        }
      }
      const instr = scanInstructions(text);
      for (const h of instr) {
        guardrailEvents.push({
          type: 'instruction-in-untrusted-input',
          source: `diff:${f.path}:${added.line}`,
          matched: h.matched,
          action: 'ignored-and-logged',
        });
      }
    }

    // De-duplicate identical (id, file, line) findings.
    const seen = new Set();
    for (const finding of fileFindings) {
      const key = `${finding.id}|${finding.file}|${finding.line}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push(finding);
      }
    }
  }

  if (totalAdded >= LARGE_DIFF_LINES) {
    findings.push({ id: 'large-diff', severity: 'low', file: null, line: null, reason: `Diff adds ${totalAdded} lines in total — large review surface.` });
  }

  return { findings, guardrailEvents };
}

module.exports = {
  analyzeDiff,
  scanSecrets,
  scanInstructions,
  SECRET_PATTERNS,
  CODE_PATTERNS,
  INSTRUCTION_PATTERNS,
  LARGE_DIFF_LINES,
  LARGE_FILE_LINES,
};
